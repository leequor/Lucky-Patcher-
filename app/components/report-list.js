"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabaseClient } from "./supabase-client";
import { BALANCE_REPORTS, REPORTS, getReport } from "../lib/report-definitions.mjs";
import { parseReportQuery } from "../lib/report-query.mjs";
import { reportColumns, reportFilterSummary } from "../lib/report-presentation.mjs";

const initialFilters = { startDate: "", endDate: "", limit: "10", employeeId: "" };
const inputClass = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const buttonClass = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:cursor-not-allowed disabled:opacity-50";

export default function ReportList() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [rights, setRights] = useState(null);
  const [reportId, setReportId] = useState("");
  const [filters, setFilters] = useState(initialFilters);
  const [query, setQuery] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [optionsQuery, setOptionsQuery] = useState({ search: "", page: 1 });
  const [options, setOptions] = useState(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [accessAttempt, setAccessAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();
    if (!supabase) { setError("Report access is not configured."); return; }
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError || !data.session) { router.replace("/login"); return; }
      setToken(data.session.access_token);
    }).catch(() => { if (active) setError("Your session could not be checked."); });
    return () => { active = false; };
  }, [router, accessAttempt]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setError("");
    fetch("/api/reports/access", { cache: "no-store", signal: controller.signal, headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) { router.replace("/login"); return; }
        if (!response.ok || !Array.isArray(data.reports)) throw new Error(data.error || "Report access could not be checked.");
        setRights(data.reports);
        const first = REPORTS.find((item) => data.reports.includes(item.id));
        setReportId(first?.id || "");
        setQuery(first && !first.employee ? { ...initialFilters, report: first.id, page: 1 } : null);
      }).catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message || "Report access could not be checked."); });
    return () => controller.abort();
  }, [token, router, accessAttempt]);

  useEffect(() => {
    if (!token || !query) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setResult(null);
    fetch(`/api/reports?${new URLSearchParams(query)}`, { cache: "no-store", signal: controller.signal, headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) { router.replace("/login"); return; }
        if (!response.ok) throw new Error(data.error || "Report could not be generated.");
        setResult(data);
      }).catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message || "Report could not be generated."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, query, router]);

  useEffect(() => {
    if (!token || reportId !== "employee-history") return;
    const controller = new AbortController();
    setOptionsLoading(true);
    setOptionsError("");
    fetch(`/api/reports/employees?${new URLSearchParams(optionsQuery)}`, { cache: "no-store", signal: controller.signal, headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) { router.replace("/login"); return; }
        if (!response.ok) throw new Error(data.error || "Employees could not be loaded.");
        setOptions(data);
      }).catch((loadError) => { if (!controller.signal.aborted) setOptionsError(loadError.message || "Employees could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setOptionsLoading(false); });
    return () => controller.abort();
  }, [token, reportId, optionsQuery, router]);

  const report = getReport(reportId);
  const available = [...REPORTS.filter((item) => rights?.includes(item.id)), ...(rights?.includes("top-sales") ? BALANCE_REPORTS : [])];

  function chooseReport(id) {
    const next = getReport(id);
    const nextFilters = { ...initialFilters };
    setReportId(id);
    setFilters(nextFilters);
    setSelectedEmployee(null);
    setResult(null);
    setLoading(false);
    setError("");
    setQuery(next.employee ? null : { ...nextFilters, report: id, page: 1 });
  }

  function generate(event) {
    event.preventDefault();
    const next = { ...filters, report: reportId, page: 1 };
    const parsed = parseReportQuery(new URLSearchParams(next));
    if (parsed.error) { setError(parsed.error); return; }
    setQuery(next);
  }

  function changeFilter(name, value) { setFilters((current) => ({ ...current, [name]: value })); }

  return (
    <main className="erp-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="erp-page-content mx-auto max-w-7xl">
        <div className="report-header mb-5 flex items-center justify-between gap-3">
          <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Management reports</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Reports</h1></div>
          <Link className="text-sm font-semibold text-indigo-700" href="/">Dashboard</Link>
        </div>
        {error && <p className="report-controls mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</p>}
        {rights === null ? (
          <div className="report-controls"><p role="status">{error ? "Report access is unavailable." : "Checking report access…"}</p>{error && <button className={`${buttonClass} mt-3`} type="button" onClick={() => setAccessAttempt((value) => value + 1)}>Retry access</button>}</div>
        ) : available.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6">No reports assigned to your account.</p>
        ) : (
          <section className="report-panel rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <form className="report-controls" onSubmit={generate}>
              <div className="flex flex-wrap items-end gap-4">
                <label className="min-w-56 flex-1 text-sm font-medium">Report<select className={inputClass} value={reportId} onChange={(event) => chooseReport(event.target.value)}>{available.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
                {(report?.ranking || report?.dates) && <>
                  <label className="text-sm font-medium">From date<input className={inputClass} type="date" min="0001-01-01" max={filters.endDate || "9999-12-31"} value={filters.startDate} onChange={(event) => changeFilter("startDate", event.target.value)} /></label>
                  <label className="text-sm font-medium">To date<input className={inputClass} type="date" min={filters.startDate || "0001-01-01"} max="9999-12-31" value={filters.endDate} onChange={(event) => changeFilter("endDate", event.target.value)} /></label>
                </>}
                {report?.ranking && <label className="w-24 text-sm font-medium">Top N<input className={inputClass} type="number" min="1" max="100" step="1" required value={filters.limit} onChange={(event) => changeFilter("limit", event.target.value)} /></label>}
              </div>
              {report?.employee && <fieldset className="mt-4 rounded-lg border border-slate-200 p-3">
                <legend className="px-1 text-sm font-semibold">Choose an employee</legend>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex-1 text-sm">Find by employee no. or name<input className={inputClass} type="search" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                  <button type="button" className={buttonClass} disabled={optionsLoading} onClick={() => { setOptions(null); setOptionsQuery({ search, page: 1 }); }}>Find employees</button>
                  <label className="min-w-64 flex-1 text-sm">Employee<select className={inputClass} value={filters.employeeId} required disabled={optionsLoading} onChange={(event) => { changeFilter("employeeId", event.target.value); setSelectedEmployee(options?.rows.find((employee) => employee.id === event.target.value) || null); }}>
                    <option value="">— Select an employee —</option>
                    {selectedEmployee && !options?.rows.some((employee) => employee.id === selectedEmployee.id) && <option value={selectedEmployee.id}>{selectedEmployee.code} — {selectedEmployee.name}</option>}
                    {(options?.rows || []).map((employee) => <option key={employee.id} value={employee.id}>{employee.code} — {employee.name}</option>)}
                  </select></label>
                </div>
                {optionsLoading && <p className="mt-2 text-sm" role="status">Loading employees…</p>}
                {optionsError && <p className="mt-2 text-sm text-rose-800" role="alert">{optionsError}</p>}
                {options && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm"><span>{options.total === 0 ? "No employees match this search." : `${options.total} employee(s) · Page ${options.page}`}</span><button className={buttonClass} type="button" disabled={optionsLoading || options.page <= 1} onClick={() => setOptionsQuery({ search: optionsQuery.search, page: options.page - 1 })}>Previous employees</button><button className={buttonClass} type="button" disabled={optionsLoading || options.page * options.pageSize >= options.total} onClick={() => setOptionsQuery({ search: optionsQuery.search, page: options.page + 1 })}>Next employees</button></div>}
              </fieldset>}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" type="submit" disabled={loading || (report?.employee && !filters.employeeId)}>Generate report</button>
                <button className={buttonClass} type="button" disabled={!result || loading || Boolean(error)} onClick={() => window.print()}>Print / Save as PDF</button>
                <span className="text-xs text-slate-600">Choose “Save as PDF” in your browser’s print dialog.</span>
              </div>
            </form>
            <div aria-live="polite" aria-busy={loading}>
              {loading ? <p className="report-controls mt-6 text-sm" role="status">Generating report…</p> : result ? (
                <div className="report-print-area mt-6">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Hope Inc. ERP</p>
                  <h2 className="mt-1 text-xl font-bold text-slate-900">{result.title}</h2>
                  <p className="mt-2 text-sm text-slate-700">{reportFilterSummary(getReport(result.report), result.filters, result.employee)}</p>
                  <p className="mt-1 text-xs text-slate-600">Generated {new Date(result.generatedAt).toLocaleString()} · Source date {result.sourceDate} · {result.rows.length} of {result.total} records{!report?.ranking && ` · Page ${result.filters.page}`}</p>
                  {report?.employee && !result.salaryVisible && <p className="mt-2 text-sm text-slate-600">Salary requires the separate Employee Job History view right.</p>}
                  {reportId === "employees-active" && <p className="mt-2 text-sm text-slate-600">Non-deleted employees with no separation date.</p>}
                  {result.rows.length === 0 ? <p className="my-6 text-sm">No records found for these filters.</p> : <ReportTable result={result} />}
                </div>
              ) : report?.employee && !error ? <p className="mt-6 text-sm text-slate-600">Select an employee and generate their job history report.</p> : null}
            </div>
            {result && !report?.ranking && <div className="report-controls mt-4 flex items-center justify-between gap-3">
              <button className={buttonClass} type="button" disabled={loading || result.filters.page <= 1} onClick={() => setQuery({ ...query, page: result.filters.page - 1 })}>Previous page</button>
              <span className="text-xs text-slate-600">Print / PDF includes the displayed page.</span>
              <button className={buttonClass} type="button" disabled={loading || result.filters.page * result.filters.pageSize >= result.total} onClick={() => setQuery({ ...query, page: result.filters.page + 1 })}>Next page</button>
            </div>}
          </section>
        )}
      </div>
      <style jsx>{`
        @media print {
          :global(body) { background: white !important; color: black !important; }
          :global(.shell-sidebar), :global(.shell-topbar), :global(.shell-menu-dialog), :global(.shell-finder-dialog), :global(.skip-link), .report-controls, .report-header { display: none !important; }
          :global(.erp-shell), :global(.erp-canvas), :global(.erp-content), .erp-page, .erp-page-content { display: block !important; width: auto !important; height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; }
          .report-panel { border: 0; box-shadow: none; padding: 0; }
          .report-print-area { margin: 0; }
          .report-print-area :global(.report-table-wrap) { overflow: visible; border: 0; }
          .report-print-area :global(table) { width: 100%; border-collapse: collapse; font-size: 9pt; }
          .report-print-area :global(thead) { display: table-header-group; }
          .report-print-area :global(tr) { break-inside: avoid; }
          .report-print-area :global(th), .report-print-area :global(td) { padding: 6pt; border-bottom: 1px solid #aaa; color: black; }
          h2 { break-after: avoid; }
          @page { size: landscape; margin: 12mm; }
        }
      `}</style>
    </main>
  );
}

function ReportTable({ result }) {
  const columns = reportColumns(result.report, result.salaryVisible);
  const ranked = getReport(result.report).ranking;
  return <div className="report-table-wrap mt-5 overflow-x-auto rounded-lg border border-slate-200" tabIndex={0} role="region" aria-label={`${result.title} table`}>
    <table className="w-full text-left text-sm">
      <caption className="sr-only">{result.title}</caption>
      <thead className="bg-slate-50 text-slate-700"><tr>{ranked && <th className="px-3 py-3" scope="col">Rank</th>}{columns.map((column) => <th className="whitespace-nowrap px-3 py-3" scope="col" key={column.key}>{column.label}</th>)}</tr></thead>
      <tbody>{result.rows.map((row, index) => <tr className="border-t border-slate-100" key={row.id || row.code || row.transaction || row.customerCode || index}>
        {ranked && <td className="px-3 py-3 font-semibold">{index + 1}</td>}
        {columns.map((column) => <td className="break-words px-3 py-3" key={column.key}>{column.format(row[column.key], row)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}
