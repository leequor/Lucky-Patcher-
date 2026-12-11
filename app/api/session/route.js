import { getUserSession } from "../../lib/user-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const access = await getUserSession(request, { allowInactive: true });
  if (access.response) return access.response;
  return Response.json(access.session, { headers: { "Cache-Control": "private, no-store" } });
}
