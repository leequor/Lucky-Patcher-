import { parseReportQuery } from "./report-query.mjs";

export async function loadReportExport({ query, token, signal, fetchImpl = fetch }) {
  const parsed = parseReportQuery(new URLSearchParams({ ...query, page: 1, pageSize: 100 }));
  if (parsed.error) throw new Error(`${parsed.error} Generate the report again before printing.`);
  const { report, filters } = parsed;
  const params = new URLSearchParams({ ...filters, report: report.id, export: "all" });
  const seen = new Set();
  const changed = "Report results or access changed during preparation. Generate the report again and retry printing.";
  signal?.throwIfAborted();
  let response, data;
  try {
    response = await fetchImpl(`/api/reports?${params}`, {
      cache: "no-store", signal, headers: { Authorization: `Bearer ${token}` },
    });
    signal?.throwIfAborted();
    data = await response.json();
  } catch {
    signal?.throwIfAborted();
    throw new Error("Could not load the complete report. Check your connection and retry Print / Save as PDF.");
  }
  signal?.throwIfAborted();
  if (!response.ok) {
    if (response.status === 401) throw new Error("Your session expired. Sign in again, generate the report and retry printing.");
    if (response.status === 403) throw new Error("Report access was denied. Ask an administrator to review your rights, then generate the report again.");
    if (response.status === 413) throw new Error("The report is too large to export. Narrow its filters, generate the report again and retry printing.");
    throw new Error("Could not load the complete report. Retry Print / Save as PDF; if it fails again, generate the report again.");
  }
  if (!data || !Array.isArray(data.rows) || !Number.isSafeInteger(data.total) || data.total < 0 || data.total > 10000000) {
    throw new Error("The complete report could not be verified. Generate the report again; narrow its filters if it is too large.");
  }
  if (data.report !== report.id || Object.entries(filters).some(([key, value]) => data.filters?.[key] !== value)
    || data.rows.length !== data.total || report.employee && data.employee?.id !== filters.employeeId) throw new Error(changed);
  for (const row of data.rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error(changed);
    const key = row.id || row.code || row.transaction || row.customerCode;
    if (key && seen.has(key)) throw new Error(changed);
    if (key) seen.add(key);
  }
  return data;
}
