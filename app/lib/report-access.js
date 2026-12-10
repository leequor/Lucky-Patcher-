import { getUserRights } from "./user-access";

// These are the seven individual report rights in the supplied HTML reference.
export const REPORT_RIGHT_CODES = {
  "top-customers": "reports.topCustomers",
  products: "reports.productMaster",
  "top-products": "reports.topProducts",
  "employees-active": "reports.activeEmployees",
  "employees-all": "reports.allEmployees",
  "employee-history": "reports.empJobHistory",
  "top-sales": "reports.topSales",
};

export async function getReportRights(request) {
  const access = await getUserRights(request, { view: "reports.view" }, "Reports");
  if (access.response) return access;
  try {
    // SQL uses erp_has_right so inactive admins and direct RPC calls cannot bypass it.
    const { data, error } = await access.supabase.rpc("erp_report_permissions");
    if (error) throw error;
    const canViewReports = data?.["reports.view"] === true;
    const reports = Object.entries(REPORT_RIGHT_CODES)
      .filter(([, code]) => canViewReports && data?.[code] === true)
      .map(([id]) => id);
    return { supabase: access.supabase, canViewReports: reports.length > 0, reports };
  } catch {
    return { response: Response.json({ error: "Report access could not be checked." }, {
      status: 503, headers: { "Cache-Control": "private, no-store" },
    }) };
  }
}

export async function authorizeReport(request, report) {
  const access = await getReportRights(request);
  if (access.response) return access;
  const permissionReport = report.startsWith("balances-") ? "top-sales" : report;
  if (!access.reports.includes(permissionReport)) {
    return { response: Response.json({ error: "You do not have permission to view this report." }, {
      status: 403, headers: { "Cache-Control": "private, no-store" },
    }) };
  }
  return { supabase: access.supabase };
}
