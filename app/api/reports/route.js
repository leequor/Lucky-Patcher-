import { authorizeReport } from "../../lib/report-access";
import { parseReportQuery } from "../../lib/report-query.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request) {
  const parsed = parseReportQuery(new URL(request.url).searchParams);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 400, headers });
  const { report, filters } = parsed;
  const access = await authorizeReport(request, report.id);
  if (access.response) return access.response;
  try {
    const { data, error } = await access.supabase.rpc("erp_report_data", {
      p_report: report.id,
      p_start_date: filters.startDate || null,
      p_end_date: filters.endDate || null,
      p_top_n: filters.limit,
      p_employee_id: filters.employeeId || null,
      p_offset: (filters.page - 1) * filters.pageSize,
      p_page_size: filters.pageSize,
    });
    if (error) {
      const status = error.code === "42501" ? 403 : error.code === "22023" ? 400 : 503;
      return Response.json({ error: status === 403 ? "You do not have permission to view this report." : "Report could not be generated. Please try again." }, { status, headers });
    }
    if (!data || !Array.isArray(data.rows)) throw new Error("Invalid report response.");
    return Response.json({ ...data, report: report.id, title: report.title, filters }, { headers });
  } catch {
    return Response.json({ error: "Report could not be generated. Check your connection and try again." }, { status: 502, headers });
  }
}
