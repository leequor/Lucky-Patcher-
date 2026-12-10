import { getReport } from "./report-definitions.mjs";
import { parseReportParams } from "./report-ranking.mjs";

export function parseReportQuery(params) {
  const report = getReport(params.get("report"));
  if (!report) return { error: "Choose a valid report." };
  for (const key of ["report", "limit", "startDate", "endDate", "employeeId", "page", "pageSize"]) {
    if (params.getAll(key).length > 1) return { error: `Submit only one ${key} filter.` };
  }
  const parsed = parseReportParams(params);
  if (parsed.error) return parsed;
  const rawPage = params.get("page") ?? "1";
  const rawPageSize = params.get("pageSize") ?? "100";
  if (!/^\d+$/.test(rawPage) || !/^\d+$/.test(rawPageSize)) {
    return { error: "Choose a valid report page." };
  }
  const page = Number(rawPage);
  const pageSize = Number(rawPageSize);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || pageSize < 1 || pageSize > 100) {
    return { error: "Choose a valid report page (1–100000) and page size (1–100)." };
  }
  const employeeId = params.get("employeeId") || "";
  if (employeeId && !/^[A-Za-z0-9_-]{1,20}$/.test(employeeId)) {
    return { error: "Choose a valid employee." };
  }
  if (report.employee && !employeeId) return { error: "Select an employee to view job history." };
  return { report, filters: { ...parsed.filters, employeeId, page, pageSize } };
}

export function parseReportEmployeeOptions(params) {
  if (["search", "page"].some((key) => params.getAll(key).length > 1)) return { error: "Submit each employee filter once." };
  const search = params.get("search") || "";
  const rawPage = params.get("page") ?? "1";
  if (search.length > 100 || /[\x00-\x1f\x7f]/.test(search)) {
    return { error: "Employee search must be at most 100 characters." };
  }
  if (!/^\d+$/.test(rawPage) || Number(rawPage) < 1 || Number(rawPage) > 100000) {
    return { error: "Choose a valid employee results page." };
  }
  return { search: search.trim(), page: Number(rawPage), pageSize: 50 };
}
