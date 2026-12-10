import { createHash } from "node:crypto";
import { getUserSession } from "../../../../lib/user-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const access = await getUserSession(request, { allowInactive: true });
  if (access.response) return access.response;
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return Response.json({ error: "This one-time setup link is invalid or expired." }, { status: 403 });
  try {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { data, error } = await access.supabase.rpc("erp_check_password_setup", { p_token_hash: tokenHash });
    if (!error && data?.pending) return Response.json({ pending: true, error: "Your setup link is still being prepared. Check again shortly." }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
    if (error || !data?.valid) return Response.json({ error: "This one-time setup link is invalid, expired, or already used." }, { status: 403 });
    return Response.json({ valid: true, passwordChanged: data.passwordChanged }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "The setup link could not be verified." }, { status: 502 });
  }
}
