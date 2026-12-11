import { createClient } from "@supabase/supabase-js";

// Server routes only. Never import this module from a Client Component.
export async function updateAuthEmail(access, email, expectedVersion) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return Response.json({ error: "Changing an account email requires server-side SUPABASE_SERVICE_ROLE_KEY configuration." }, { status: 503 });
  try {
    const { error: prepareError } = await access.supabase.rpc("erp_prepare_email_change", { p_user_id: access.target.id, p_email: email, p_expected_version: expectedVersion });
    if (prepareError) return Response.json({ error: prepareError.code === "40001" ? "This account changed. Reload before editing." : "The email change is not authorized." }, { status: prepareError.code === "40001" ? 409 : 403 });
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { error } = await admin.auth.admin.updateUserById(access.target.id, { email, email_confirm: true });
    if (error) return Response.json({ error: "Supabase Auth could not update this email. Check whether the address is already in use." }, { status: 409 });
    const { data, error: readError } = await access.supabase.from("erp_user_accounts").select("id,name,email,role,account_status,access_version,approved_at,password_setup_required,empno,is_deleted,separation_date").eq("id", access.target.id).single();
    if (readError || data.email !== email) return Response.json({ error: "The email update could not be confirmed. Reload before retrying." }, { status: 502 });
    return Response.json({ user: data, message: "Account email updated. Any outstanding initial-setup link was invalidated." }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "The email change could not be confirmed. Reload the account before retrying." }, { status: 502 });
  }
}
