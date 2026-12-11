import { getUserRights } from "../../lib/user-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const access = await getUserRights(request, {}, "Dashboard");
  if (access.response) return access.response;
  try {
    const { data, error } = await access.supabase.rpc("erp_dashboard_summary");
    if (error) {
      console.error("Could not load dashboard summary.", { code: error.code });
      return Response.json({ error: "The dashboard summary could not be loaded." }, { status: error.code === "42501" ? 403 : 500 });
    }
    return Response.json({ summary: data }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "We couldn't reach the server. Please try again." }, { status: 502 });
  }
}
