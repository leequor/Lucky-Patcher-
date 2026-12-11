import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { REPORTS, BALANCE_REPORTS } from "../app/lib/report-definitions.mjs";
import { parseReportQuery, parseReportEmployeeOptions } from "../app/lib/report-query.mjs";
import { formatReportMoney, formatReportStatus } from "../app/lib/report-format.mjs";
import { reportColumns, reportFilterSummary } from "../app/lib/report-presentation.mjs";
import { loadReportExport } from "../app/lib/report-export.mjs";

// Run the actual route/access functions with only their imports stubbed. This
// needs no Next server, Supabase installation, network or database process.
async function loadFunctions(path, dependencies, exports) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const body = source.replace(/^import .+;\r?$/gm, "").replace(/^export /gm, "");
  return Function(...Object.keys(dependencies), `${body}\nreturn { ${exports.join(", ")} };`)(...Object.values(dependencies));
}

const request = (query) => new Request(`https://erp.example/api/reports?${query}`);
const individualCodes = {
  "top-customers": "reports.topCustomers", products: "reports.productMaster", "top-products": "reports.topProducts",
  "employees-active": "reports.activeEmployees", "employees-all": "reports.allEmployees", "employee-history": "reports.empJobHistory", "top-sales": "reports.topSales",
};
const employeeId = "E901";

test("seven reference reports keep their IDs/codes and separate balances reuse Top Sales", async () => {
  const access = await loadFunctions("../app/lib/report-access.js", { getUserRights: async () => ({}) }, ["REPORT_RIGHT_CODES"]);
  assert.deepEqual(access.REPORT_RIGHT_CODES, individualCodes);
  assert.deepEqual(REPORTS.map(({ id }) => id).sort(), Object.keys(individualCodes).sort());
  assert.deepEqual(BALANCE_REPORTS.map(({ id }) => id), ["balances-transactions", "balances-customers"]);
});

test("calendar, top-N, employee and bounded pagination reject unsafe/ambiguous filters", () => {
  const valid = parseReportQuery(new URLSearchParams("report=top-products&limit=100&startDate=2024-02-29&endDate=2024-02-29"));
  assert.equal(valid.filters.startDate, valid.filters.endDate);
  assert.equal(valid.filters.limit, 100);
  assert.equal(valid.filters.pageSize, 100);
  for (const query of [
    "report=missing", "report=top-sales&report=products", "report=top-sales&limit=1&limit=2",
    "report=top-sales&limit=", "report=top-sales&limit=101", "report=top-sales&limit=0", "report=top-sales&limit=1.5", "report=top-sales&limit=1e1",
    "report=top-sales&startDate=2026-02-29", "report=top-sales&startDate=2026-04-31", "report=top-sales&endDate=2026-13-01",
    "report=top-sales&endDate=0000-01-01", "report=top-sales&startDate=2026-12-01&endDate=2026-01-01",
    "report=products&page=100001", "report=products&page=-1", "report=products&page=1e2", "report=products&pageSize=0", "report=products&pageSize=101",
    "report=employee-history", "report=employee-history&employeeId=invalid%20id", "report=employee-history&employeeId=%00bad",
    "report=employee-history&employeeId=11111111-1111-4111-8111-111111111111",
  ]) assert.ok(parseReportQuery(new URLSearchParams(query)).error, query);
  assert.equal(parseReportQuery(new URLSearchParams(`report=employee-history&employeeId=${employeeId}`)).filters.employeeId, employeeId);
  assert.equal(parseReportQuery(new URLSearchParams("report=employee-history&employeeId=E9001")).filters.employeeId, "E9001");
  assert.deepEqual(parseReportEmployeeOptions(new URLSearchParams("search=E9001&page=2")), { search: "E9001", page: 2, pageSize: 50 });
  for (const query of ["page=NaN", "page=100001", "search=a&search=b", "search=%00", `search=${"a".repeat(101)}`]) {
    assert.ok(parseReportEmployeeOptions(new URLSearchParams(query)).error, query);
  }
});

test("module-only, raw-module-only, and individual-only grants cannot authorize reports", async () => {
  let grants = {};
  const { getReportRights, authorizeReport } = await loadFunctions("../app/lib/report-access.js", {
    getUserRights: async () => ({ rights: { view: true }, supabase: { rpc: async (name) => {
      assert.equal(name, "erp_report_permissions"); return { data: grants, error: null };
    } } }),
  }, ["getReportRights", "authorizeReport"]);
  for (const insufficient of [{ "reports.view": true }, { "sales.view": true, "products.view": true, "employees.history.view": true }, { "reports.topCustomers": true }, { "reports.view": true, "reports.topCustomers": "true" }]) {
    grants = insufficient;
    assert.equal((await authorizeReport(request(""), "top-customers")).response.status, 403);
    assert.equal((await getReportRights(request(""))).canViewReports, false);
  }
  grants = { "reports.view": true, "reports.topCustomers": true };
  assert.deepEqual((await getReportRights(request(""))).reports, ["top-customers"]);
  assert.ok((await authorizeReport(request(""), "top-customers")).supabase);
  assert.equal((await authorizeReport(request(""), "products")).response.status, 403);
  assert.equal((await authorizeReport(request(""), "balances-customers")).response.status, 403);
  grants = { "reports.view": true, "reports.topSales": true };
  assert.ok((await authorizeReport(request(""), "balances-customers")).supabase);
  assert.ok((await authorizeReport(request(""), "balances-transactions")).supabase);
  grants = Object.fromEntries(["reports.view", ...Object.values(individualCodes)].map((code) => [code, true]));
  assert.equal((await getReportRights(request(""))).reports.length, 7);
});

test("authentication failures and unavailable permission RPC fail closed", async () => {
  const unauthenticated = await loadFunctions("../app/lib/report-access.js", {
    getUserRights: async () => ({ response: Response.json({ error: "Sign in." }, { status: 401 }) }),
  }, ["authorizeReport"]);
  assert.equal((await unauthenticated.authorizeReport(request(""), "products")).response.status, 401);
  const unavailable = await loadFunctions("../app/lib/report-access.js", {
    getUserRights: async () => ({ supabase: { rpc: async () => ({ error: { code: "42883", message: "private database message" } }) } }),
  }, ["getReportRights"]);
  const result = await unavailable.getReportRights(request(""));
  assert.equal(result.response.status, 503);
  assert.doesNotMatch(await result.response.text(), /private database message/);
});

test("every report calls one bounded projection RPC and preserves decimals/zero/missing data", async () => {
  for (const report of [...REPORTS, ...BALANCE_REPORTS]) {
    const calls = [];
    const payload = { rows: [{ unitPrice: "0.00", total: "12345678901234567890.10", salary: null }], total: 1, generatedAt: "2026-12-10T12:00:00Z", sourceDate: "2026-12-10" };
    const { GET } = await loadFunctions("../app/api/reports/route.js", {
      parseReportQuery,
      authorizeReport: async (_, id) => {
        assert.equal(id, report.id);
        return { supabase: { rpc: async (name, params) => { calls.push({ name, params }); return { data: payload }; } } };
      },
    }, ["GET"]);
    const response = await GET(request(`report=${report.id}&startDate=2026-12-01&endDate=2026-12-10&limit=5&page=2&pageSize=25${report.employee ? `&employeeId=${employeeId}` : ""}`));
    assert.equal(response.status, 200, report.id);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const result = await response.json();
    assert.equal(result.title, report.title);
    assert.equal(result.rows[0].unitPrice, "0.00");
    assert.equal(result.rows[0].total, "12345678901234567890.10");
    assert.deepEqual(calls, [{ name: "erp_report_data", params: {
      p_report: report.id, p_start_date: "2026-12-01", p_end_date: "2026-12-10", p_top_n: 5,
      p_employee_id: report.employee ? employeeId : null, p_offset: 25, p_page_size: 25,
    } }]);
  }
});

test("the report export route delegates a complete export to one snapshot RPC", async () => {
  const calls = [];
  const { GET } = await loadFunctions("../app/api/reports/route.js", {
    parseReportQuery,
    authorizeReport: async (_, id) => ({ supabase: { rpc: async (name, params) => {
      calls.push({ name, params });
      return { data: { rows: [{ code: "P1", unitPrice: "0.00" }], total: 1, generatedAt: "2026-12-11T12:00:00Z", sourceDate: "2026-12-11", salaryVisible: false } };
    } } }),
  }, ["GET"]);
  const response = await GET(request("report=products&export=all&startDate=2026-12-01&endDate=2026-12-10&limit=5&page=1&pageSize=100"));
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{ name: "erp_report_export", params: {
    p_report: "products", p_start_date: "2026-12-01", p_end_date: "2026-12-10", p_top_n: 5, p_employee_id: null,
  } }]);
  assert.deepEqual((await response.json()).rows, [{ code: "P1", unitPrice: "0.00" }]);
});

test("same-count delete and append cannot splice different database versions into one export", async () => {
  const before = Array.from({ length: 205 }, (_, i) => ({ code: `P${String(i).padStart(3, "0")}`, unitPrice: "0.10" }));
  let current = before.slice();
  const calls = [];
  const { GET } = await loadFunctions("../app/api/reports/route.js", {
    parseReportQuery,
    authorizeReport: async () => ({ supabase: { rpc: async (name, args) => {
      calls.push(name);
      const rows = name === "erp_report_export" ? current.slice() : current.slice(args.p_offset, args.p_offset + args.p_page_size);
      // Same total and no duplicate keys: the former client loop silently lost
      // P100 and printed the newly appended P205 instead after page one.
      current = [...before.slice(1), { code: "P205", unitPrice: "0.10" }];
      return { data: { rows, total: 205, sourceDate: "2026-12-11", generatedAt: "2026-12-11T12:00:00Z", salaryVisible: false } };
    } } }),
  }, ["GET"]);
  const complete = await loadReportExport({ query: { report: "products" }, token: "test", fetchImpl: (url) => GET(request(url.split("?")[1])) });
  assert.deepEqual(complete.rows, before, "Every row belongs to one database statement");
  assert.deepEqual(calls, ["erp_report_export"]);
});

test("export filters and incomplete payloads fail closed without falling back to paginated reads", async () => {
  let authorizations = 0;
  const denied = await loadFunctions("../app/api/reports/route.js", {
    parseReportQuery, authorizeReport: async () => { authorizations++; return { response: Response.json({}, { status: 403 }) }; },
  }, ["GET"]);
  for (const suffix of ["export=0", "export=all&export=all"]) {
    assert.equal((await denied.GET(request(`report=products&${suffix}`))).status, 400);
  }
  assert.equal(authorizations, 0);
  assert.equal((await denied.GET(request("report=products&export=all"))).status, 403);
  for (const [result, status] of [
    [{ error: { code: "42501" } }, 403], [{ error: { code: "54000" } }, 413],
    [{ error: { code: "42883" } }, 503], [{ data: { rows: [{}], total: 2 } }, 502],
    [{ data: { rows: [], total: 10000001 } }, 502],
  ]) {
    const calls = [];
    const { GET } = await loadFunctions("../app/api/reports/route.js", {
      parseReportQuery, authorizeReport: async () => ({ supabase: { rpc: async (name) => { calls.push(name); return result; } } }),
    }, ["GET"]);
    const response = await GET(request("report=products&export=all"));
    assert.equal(response.status, status);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.deepEqual(calls, ["erp_report_export"]);
  }
});

test("invalid filters/denied access never query report data, and RPC errors are contained", async () => {
  let accessCalls = 0;
  const denied = await loadFunctions("../app/api/reports/route.js", {
    parseReportQuery,
    authorizeReport: async () => { accessCalls++; return { response: Response.json({ error: "Denied." }, { status: 403 }) }; },
  }, ["GET"]);
  assert.equal((await denied.GET(request("report=top-sales&startDate=2026-02-30"))).status, 400);
  assert.equal(accessCalls, 0);
  assert.equal((await denied.GET(request("report=top-sales"))).status, 403);
  assert.equal(accessCalls, 1);
  for (const [rpcResult, status] of [[{ error: { code: "42501" } }, 403], [{ error: { code: "22023" } }, 400], [{ error: { code: "42883", message: "salary=999" } }, 503], [{ data: {} }, 502], [{ data: { rows: [], total: 0 } }, 200]]) {
    const { GET } = await loadFunctions("../app/api/reports/route.js", {
      parseReportQuery, authorizeReport: async () => ({ supabase: { rpc: async () => rpcResult } }),
    }, ["GET"]);
    const response = await GET(request("report=products"));
    assert.equal(response.status, status);
    assert.doesNotMatch(await response.text(), /salary=999/);
  }
});

test("employee selector uses only its report grant and a bounded, literal search RPC", async () => {
  const { GET } = await loadFunctions("../app/api/reports/employees/route.js", {
    parseReportEmployeeOptions,
    authorizeReport: async (_, id) => {
      assert.equal(id, "employee-history");
      return { supabase: { rpc: async (name, params) => {
        assert.equal(name, "erp_report_employee_options");
        assert.deepEqual(params, { p_search: "%_E9001", p_offset: 50, p_limit: 50 });
        return { data: { rows: [{ id: "E9001", code: "E9001", name: "Maria Santos" }], total: 51 } };
      } } };
    },
  }, ["GET"]);
  const response = await GET(request("search=%25_E9001&page=2"));
  const result = await response.json();
  assert.equal(result.page, 2);
  assert.equal(result.pageSize, 50);
  assert.deepEqual(Object.keys(result.rows[0]).sort(), ["code", "id", "name"]);
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("report presentation preserves zero/large cents, separated status and salary boundaries", () => {
  assert.equal(formatReportMoney("0.00"), "0.00");
  assert.equal(formatReportMoney(null), "-");
  assert.equal(formatReportMoney("12345678901234567890.10"), "12,345,678,901,234,567,890.10");
  assert.equal(formatReportMoney("0.005"), "0.01");
  assert.equal(formatReportMoney("-1.999"), "-2.00");
  assert.equal(formatReportMoney("NaN"), "-");
  assert.equal(formatReportStatus({ separationDate: "2026-01-01" }), "Separated");
  assert.equal(formatReportStatus({ separation_date: "2026-01-01" }), "Separated");
  assert.ok(!reportColumns("employee-history").some(({ key }) => key === "salary"));
  assert.ok(reportColumns("employee-history", true).some(({ key }) => key === "salary"));
  for (const report of [...REPORTS, ...BALANCE_REPORTS]) assert.ok(reportColumns(report.id).length > 0, report.id);
  assert.equal(reportFilterSummary(REPORTS[0], { startDate: "2026-01-01", endDate: "2026-12-31", limit: 5 }), "2026-01-01 to 2026-12-31 (inclusive) · Top 5");
});

test("SQL source keeps private projections, independent child sums and salary gating", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261210182000_report_projections.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ""), /GRANT SELECT|CREATE POLICY|SELECT \*/i);
  assert.match(sql, /REVOKE ALL ON public\.erp_report_employee_records, public\.erp_report_sale_totals\s+FROM PUBLIC, anon, authenticated/);
  assert.equal((sql.match(/SECURITY DEFINER SET search_path = ''/g) || []).length, 2);
  assert.equal((sql.match(/NOT COALESCE\(public\.erp_has_right\('reports.view'\), false\)/g) || []).length, 2);
  for (const code of Object.values(individualCodes)) assert.ok(sql.includes(`'${code}'`), code);
  assert.match(sql, /WHERE e\.is_deleted = false/);
  assert.match(sql, /OR e\.separation_date IS NULL/);
  const staffProjection = sql.slice(sql.indexOf("CREATE OR REPLACE VIEW public.erp_report_employee_records"), sql.indexOf("CREATE OR REPLACE VIEW public.erp_report_sale_totals"));
  assert.doesNotMatch(staffProjection, /public\.users|UNION|profile\.service_date/);
  assert.match(staffProjection, /e\.hiredate AS service_date, e\.sepdate AS separation_date/);
  assert.match(sql, /FROM public\.jobhistory AS h/);
  assert.match(sql, /WHERE h\.is_deleted = false AND h\.empno::text = v_employee\.employee_code/);
  assert.match(sql, /h\.effdate AS effective_date/);
  assert.match(sql, /e\.empno = COALESCE\(s\.salesperson_empno, u\.empno\) AND e\.is_deleted = false/);
  assert.match(sql, /erp_has_right\('employees.history.view'\)/);
  assert.match(sql, /CASE WHEN v_salary_visible THEN jsonb_build_object\('salary', p\.salary::text\) ELSE '\{\}'::jsonb END/);
  assert.match(sql, /SUM\(ROUND\(d\.quantity::numeric \* d\.unitprice, 2\)\) AS total/);
  assert.match(sql, /SUM\(ROUND\(d\.quantity::numeric \* d\.unitprice, 2\)\) AS revenue/);
  assert.match(sql, /SUM\(p\.amount\) AS paid/);
  assert.match(sql, /ph\.is_deleted = false AND ph\.effdate <= CURRENT_DATE/);
  assert.match(sql, /s\.saledate >= p_start_date/);
  assert.match(sql, /s\.saledate <= p_end_date/);

  const priceSql = await readFile(new URL("../supabase/migrations/20261210172100_catalogue_read_and_write.sql", import.meta.url), "utf8");
  assert.equal((priceSql.match(/public\.erp_has_right\('reports\.view'\)\s+AND\s+public\.erp_has_right\('reports\.productMaster'\)/g) || []).length, 2);

  const hrSql = await readFile(new URL("../supabase/migrations/20261210174000_hr_employment_history_guards.sql", import.meta.url), "utf8");
  for (const right of ["activeEmployees", "allEmployees", "empJobHistory"]) {
    assert.equal((hrSql.match(new RegExp(`public\\.erp_has_right\\('reports\\.view'\\)\\s+AND\\s+public\\.erp_has_right\\('reports\\.${right}'\\)`, "g")) || []).length, 2, right);
  }

  const dashboardSql = await readFile(new URL("../supabase/migrations/20261210185000_dashboard_summary.sql", import.meta.url), "utf8");
  assert.match(dashboardSql, /sum\(ROUND\(quantity::NUMERIC \* unitprice, 2\)\) AS total/i);
});
