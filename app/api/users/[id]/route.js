import { getUserRights } from "../../../lib/user-access";
import { MODULE_KEYS, canonicalRight, canManageTarget } from "../../../lib/rights-registry.mjs";
import { isUserId, USER_FIELDS, validateUserChange, validateUserInput } from "../../../lib/user-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function targetAccess(request, params) {
  const access = await getUserRights(request, { manage: "users.manage" }, "User management");
  if (access.response) return access;
  if (!access.rights.manage) return { response: Response.json({ error: "Only active administrators can manage users." }, { status: 403 }) };
  const { id } = await params;
  if (!isUserId(id)) return { response: Response.json({ error: "Choose a valid account." }, { status: 400 }) };
  try {
    const { data, error } = await access.supabase.from("erp_user_accounts").select(USER_FIELDS).eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data || !canManageTarget(access.profile, data)) return { response: Response.json({ error: "Account not found or not manageable." }, { status: 404 }) };
    return { ...access, target: data };
  } catch {
    return { response: Response.json({ error: "The account could not be loaded." }, { status: 502 }) };
  }
}

export async function GET(request, { params }) {
  const access = await targetAccess(request, params);
  if (access.response) return access.response;
  try {
    const { data: rights, error: rightsError } = await access.supabase.from("user_rights").select("right_code").eq("user_id", access.target.id).eq("is_deleted", false);
    if (rightsError) throw rightsError;
    const { data: modules, error: modulesError } = await access.supabase.from("user_modules").select("module_code,enabled").eq("user_id", access.target.id);
    if (modulesError) throw modulesError;
    return Response.json({ user: access.target,
      rights: [...new Set((rights || []).map(({ right_code }) => canonicalRight(right_code)))],
      modules: { ...Object.fromEntries(MODULE_KEYS.map((key) => [key, false])), ...Object.fromEntries((modules || []).map(({ module_code, enabled }) => [module_code, enabled])) },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "The account's rights could not be loaded." }, { status: 502 });
  }
}

export async function PATCH(request, { params }) {
  const access = await targetAccess(request, params);
  if (access.response) return access.response;
  let input;
  try { input = await request.json(); } catch { return Response.json({ error: "Submit valid JSON." }, { status: 400 }); }
  const parsed = validateUserInput(input);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 422 });
  const forbidden = validateUserChange(access.profile, access.target, parsed.value);
  if (forbidden) return Response.json({ error: forbidden }, { status: 403 });
  if (parsed.value.email && parsed.value.email !== access.target.email) {
    if (Object.keys(parsed.value).some((key) => !["email", "expectedVersion"].includes(key))) return Response.json({ error: "Save the email separately from profile and rights changes." }, { status: 422 });
    const { updateAuthEmail } = await import("../../../lib/user-admin.js");
    return updateAuthEmail(access, parsed.value.email, parsed.value.expectedVersion);
  }
  delete parsed.value.email;
  try {
    const { data, error } = await access.supabase.rpc("erp_update_user", { p_user_id: access.target.id, p_changes: parsed.value });
    if (error) {
      const status = { "42501": 403, "40001": 409, "23514": 409, "23503": 409, "22023": 422 }[error.code] || 500;
      const message = status === 500 ? "The account could not be saved." : error.message;
      return Response.json({ error: message }, { status });
    }
    if (!data?.id) return Response.json({ error: "The account update could not be verified. Reload before retrying." }, { status: 502 });
    return Response.json({ user: data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "The account update could not be confirmed. Reload before retrying." }, { status: 502 });
  }
}

export async function POST(request, { params }) {
  const access = await targetAccess(request, params);
  if (access.response) return access.response;
  if (access.profile.role !== "superadmin") return Response.json({ error: "Only a superadmin can approve or disapprove accounts." }, { status: 403 });
  let input;
  try { input = await request.json(); } catch { return Response.json({ error: "Submit valid JSON." }, { status: 400 }); }
  if (input?.expectedVersion !== access.target.access_version || !Number.isSafeInteger(input.expectedVersion)) return Response.json({ error: "This account changed. Reload before continuing." }, { status: 409 });
  if (!input || Object.keys(input).some((key) => !["action", "expectedVersion"].includes(key)) || !["approve", "disapprove"].includes(input.action)) return Response.json({ error: "Choose approve or disapprove." }, { status: 422 });
  if (!["pending", "disapproved"].includes(access.target.account_status)) return Response.json({ error: "Only a pending or disapproved registration can receive an approval decision." }, { status: 409 });
  try {
    const { data, error } = await access.supabase.rpc("erp_update_user", {
      p_user_id: access.target.id,
      p_changes: input.action === "approve"
        ? { approved: true, expectedVersion: input.expectedVersion }
        : input.action === "disapprove"
          ? { account_status: "disapproved", expectedVersion: input.expectedVersion }
          : null,
    });
    if (!data || error) return Response.json({ error: error?.code === "40001" ? "This account changed. Reload before continuing." : "The approval could not be saved." }, { status: error?.code === "40001" ? 409 : 422 });
    if (input.action === "disapprove") return Response.json({ user: data, message: "Registration disapproved." });
    return sendSetupEmail(request, access, data);
  } catch {
    return Response.json({ error: "Approval could not be confirmed. Reload the account before retrying." }, { status: 502 });
  }
}

export async function PUT(request, { params }) {
  const access = await targetAccess(request, params);
  if (access.response) return access.response;
  if (access.profile.role !== "superadmin" || access.target.account_status !== "pending" || !access.target.password_setup_required || !access.target.approved_at) {
    return Response.json({ error: "Only a superadmin can resend an approved account's setup link." }, { status: 403 });
  }
  let input;
  try { input = await request.json(); } catch { return Response.json({ error: "Submit valid JSON." }, { status: 400 }); }
  if (!input || Object.keys(input).some((key) => !["action", "expectedVersion"].includes(key)) || input.action !== "resend") return Response.json({ error: "Choose the resend action." }, { status: 422 });
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion !== access.target.access_version) return Response.json({ error: "This account changed. Reload before sending a setup link." }, { status: 409 });
  return sendSetupEmail(request, access, access.target);
}

async function sendSetupEmail(request, access, user) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return Response.json({ error: "Password setup email is not configured.", approved: true, setupLinkSent: false }, { status: 503 });
  let reserved = false;
  try {
    const { createHash, randomBytes } = await import("node:crypto");
    const site = new URL(process.env.APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "");
    if (site.protocol !== "https:" && !(site.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname))) throw new Error("Invalid site origin");
    if (site.username || site.password || site.search || site.hash) throw new Error("Invalid site origin");
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { error: reserveError } = await access.supabase.rpc("erp_reserve_password_setup", {
      p_user_id: user.id, p_token_hash: tokenHash, p_email: user.email, p_expected_version: user.access_version,
    });
    if (reserveError) return Response.json({ error: reserveError.code === "55P03"
      ? "A setup email request is already pending. Ask the system operator to inspect delivery before resending."
      : "The setup request could not be reserved. Reload the account before trying again.", approved: true, setupLinkSent: false }, { status: 409 });
    reserved = true;
    const { createClient } = await import("@supabase/supabase-js");
    const auth = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const redirect = new URL("/reset-password", site.origin);
    redirect.searchParams.set("setup_token", token);
    const { error } = await auth.auth.resetPasswordForEmail(user.email, { redirectTo: redirect.toString() });
    if (error) {
      const senderRestricted = error.code === "email_address_not_authorized";
      const limited = error.status === 429 || ["over_email_send_rate_limit", "over_request_rate_limit"].includes(error.code);
      if (!senderRestricted && !limited && !(error.status >= 400 && error.status < 500 && error.status !== 408)) throw error;
      const { error: cancelError } = await access.supabase.rpc("erp_cancel_password_setup", { p_user_id: user.id, p_token_hash: tokenHash });
      if (cancelError) return Response.json({ error: "The mail request failed and its pending reservation could not be released. Ask the system operator to inspect it before resending.", approved: true, setupLinkSent: false }, { status: 502 });
      reserved = false;
      const message = senderRestricted
        ? "Account approved, but email delivery is restricted. Configure a custom SMTP sender in Supabase Auth before resending the setup link."
        : limited
          ? "Account approved, but the mail provider's email limit was reached. Wait before resending; repeated requests will not fix a missing SMTP sender."
          : "Account approved, but the mail provider could not send the setup email. Check Supabase Auth email delivery and SMTP settings before resending.";
      return Response.json({ error: message, approved: true, setupLinkSent: false }, { status: senderRestricted ? 503 : limited ? 429 : 502 });
    }
    const { error: publishError } = await access.supabase.rpc("erp_publish_password_setup", { p_user_id: user.id, p_token_hash: tokenHash });
    if (publishError) return Response.json({ error: "The mail request was accepted, but the setup link could not be issued because the account or request changed. Reload before resending.", approved: true, setupLinkSent: false }, { status: 409 });
    return Response.json({ user, approved: true, setupLinkSent: true, setupEmailStatus: "accepted", message: "Setup email request accepted; inbox delivery is not confirmed. Check inbox and spam. If it does not arrive, ask the system operator to check the mail sender." });
  } catch {
    return Response.json({ error: reserved
      ? "Account approval is saved, but setup email delivery is uncertain. Ask the system operator to inspect the pending request before resending."
      : "Account approval is saved, but setup email delivery could not be confirmed. Verify APP_URL and the Supabase redirect allowlist before resending.", approved: true, setupLinkSent: false }, { status: 502 });
  }
}
