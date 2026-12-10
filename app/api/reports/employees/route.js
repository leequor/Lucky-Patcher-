import { authorizeReport } from "../../../lib/report-access";
import { parseReportEmployeeOptions } from "../../../lib/report-query.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request) {
  const parsed = parseReportEmployeeOptions(new URL(request.url).searchParams);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 400, headers });
  const access = await authorizeReport(request, "employee-history");
  if (access.response) return access.response;
  try {
    const { data, error } = await access.supabase.rpc("erp_report_employee_options", {
      p_search: parsed.search, p_offset: (parsed.page - 1) * parsed.pageSize, p_limit: parsed.pageSize,
    });
    if (error || !data || !Array.isArray(data.rows)) {
      return Response.json({ error: "Employees could not be loaded." }, { status: error?.code === "42501" ? 403 : 503, headers });
    }
    return Response.json({ ...data, page: parsed.page, pageSize: parsed.pageSize }, { headers });
  } catch {
    return Response.json({ error: "Employees could not be loaded. Please try again." }, { status: 502, headers });
  }
}
