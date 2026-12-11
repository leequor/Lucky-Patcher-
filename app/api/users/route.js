import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { getUserRights } from "../../lib/user-access";
import { parseUserListParams, USER_FIELDS, validateUserInput } from "../../lib/user-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function manager(request) {
  const access = await getUserRights(request, { manage: "users.manage" }, "User management");
  if (access.response) return access;
  if (!access.rights.manage) return { response: Response.json({ error: "Only active administrators can manage users." }, { status: 403 }) };
  return access;
}

export async function GET(request) {
  const access = await manager(request);
  if (access.response) return access.response;
  const parsed = parseUserListParams(new URL(request.url).searchParams);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 400 });
  const { search, status, page, pageSize } = parsed.value;
  try {
    let query = access.supabase.from("erp_user_accounts").select(USER_FIELDS, { count: "exact" })
      .order("created_at", { ascending: false }).order("id").range((page - 1) * pageSize, page * pageSize - 1);
    if (access.profile.role !== "superadmin") query = query.neq("role", "superadmin");
    if (status !== "all") query = query.eq("account_status", status);
    // Quoted PostgREST values prevent search text from becoming filter syntax.
    if (search) {
      const pattern = JSON.stringify(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
      query = query.or(`name.ilike.${pattern},email.ilike.${pattern}`);
    }
    const { data, error, count } = await query;
    if (error) throw error;
    return Response.json({ users: data || [], total: count || 0, page, pageSize, actor: access.session.profile }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Users could not be loaded. Try again." }, { status: 502 });
  }
}

export async function POST(request) {
  const access = await manager(request);
  if (access.response) return access.response;
  let input;
  try { input = await request.json(); } catch { return Response.json({ error: "Submit valid JSON." }, { status: 400 }); }
  const parsed = validateUserInput(input, { creating: true });
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 422 });
  const { email, ...changes } = parsed.value;
  if (access.profile.role !== "superadmin" && changes.role !== "user") return Response.json({ error: "Only a superadmin can assign roles." }, { status: 403 });
  if (changes.role !== "user" && changes.rights) return Response.json({ error: "Administrator rights are determined by role." }, { status: 422 });
  let registered;
  try {
    // Separate public signup client keeps the administrator's session intact.
    const signup = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const initialCredential = randomBytes(36).toString("base64url");
    const { data, error } = await signup.auth.signUp({ email, password: initialCredential, options: { data: { name: changes.name } } });
    if (error || !data.user || data.user.identities?.length === 0) {
      const duplicate = data?.user?.identities?.length === 0 || ["email_exists", "user_already_exists"].includes(error?.code);
      return Response.json({ error: duplicate ? "This email is already registered. Search for its account instead." : "Registration failed. Check the account details and Auth configuration." }, { status: duplicate ? 409 : 400 });
    }
    registered = data.user.id;
    const { data: profile, error: readError } = await access.supabase.from("users").select("access_version").eq("id", registered).single();
    if (readError) throw readError;
    const { data: user, error: updateError } = await access.supabase.rpc("erp_update_user", {
      p_user_id: registered, p_changes: { ...changes, expectedVersion: profile.access_version },
    });
    if (updateError) throw updateError;
    return Response.json({ user, message: "Account created pending approval. Email verification and one-time password setup are sent separately." }, { status: 201 });
  } catch {
    return Response.json({ error: registered
      ? "The account was registered pending approval, but its settings could not be saved. Search for it and finish approval; do not register it again."
      : "Registration could not be confirmed. Search for the email before trying again.",
      ...(registered ? { registeredUserId: registered, pendingApproval: true } : {}),
    }, { status: 502 });
  }
}

