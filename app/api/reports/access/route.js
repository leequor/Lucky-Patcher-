import { getReportRights } from "../../../lib/report-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const access = await getReportRights(request);
  if (access.response) return access.response;
  return Response.json({ canViewReports: access.canViewReports, reports: access.reports }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
