import { getUserSession } from "../../../lib/user-access";
import { createHash } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  const access = await getUserSession(request, { allowInactive: true });
  if (access.response) return access.response;
  let input;
  try { input = await request.json(); } catch { return Response.json({ error: "Submit a setup token and password." }, { status: 400 }); }
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !["token", "password"].includes(key)) || typeof input.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.token)
    || typeof input.password !== "string" || input.password.length < 8 || input.password.length > 128) return Response.json({ error: "Use a valid setup link and a password of 8–128 characters." }, { status: 422 });
  const tokenHash = createHash("sha256").update(input.token).digest("hex");
  try {
    const { data: check, error: checkError } = await access.supabase.rpc("erp_check_password_setup", { p_token_hash: tokenHash });
    if (checkError || !check?.valid) return Response.json({ error: "This one-time setup link is invalid, expired, or already used." }, { status: 403 });
    // Confirm this submission's password even when an earlier Auth update succeeded.
    // Use the caller's verified provider session, never a service-role reset.
    const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/user`, {
      method: "PUT", headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, Authorization: request.headers.get("authorization"), "Content-Type": "application/json" },
      body: JSON.stringify({ password: input.password }), cache: "no-store",
    });
    if (!response.ok) {
      const providerError = await response.json().catch(() => null);
      const errorCode = typeof providerError?.code === "string" ? providerError.code : providerError?.error_code;
      // Auth's same_password result confirms equality, but cannot establish setup progress.
      if (check.passwordChanged !== true || response.status !== 422 || errorCode !== "same_password") return Response.json({ error: "The password could not be set. The recovery session may have expired; request a new setup link." }, { status: 409 });
    }
    const { data, error } = await access.supabase.rpc("erp_complete_password_setup", { p_token_hash: tokenHash });
    if (error) return Response.json({ error: error.code === "42501" ? "This one-time setup link is invalid, expired, or already used." : "Password setup could not be completed." }, { status: error.code === "42501" ? 403 : 409 });
    return Response.json({ profile: data, message: "Password set. Your account is active." }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Password setup could not be confirmed. Sign in again before retrying." }, { status: 502 });
  }
}
