"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatTimestamp } from "../lib/business-time.mjs";
import { getSupabaseClient } from "./supabase-client";
import { BALANCE_REPORTS, REPORTS, getReport } from "../lib/report-definitions.mjs";
import { parseReportQuery } from "../lib/report-query.mjs";
import { reportColumns, reportFilterSummary } from "../lib/report-presentation.mjs";
import { loadReportExport } from "../lib/report-export.mjs";
import "./report-print.css";

const initialFilters = { startDate: "", endDate: "", limit: "10", employeeId: "" };
const inputClass = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const buttonClass = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:cursor-not-allowed disabled:opacity-50";
const reportPurposes = {
  "top-customers": "See which customers generated the most sales in the selected period.",
  products: "Review the product catalogue with the price effective today.",
  "top-products": "Compare products by sales amount in the selected period.",
  "employees-active": "Review employees who have not separated from the company.",
  "employees-all": "Review all non-deleted employees, including separated staff.",
  "employee-history": "Review one employee’s dated jobs and departments.",
  "top-sales": "Compare sales transactions by amount in the selected period.",
  "balances-transactions": "Review each sales transaction’s total, payments and remaining balance.",
  "balances-customers": "Review sales totals, payments and remaining balances by customer.",
};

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
  const [printResult, setPrintResult] = useState(null);
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [printError, setPrintError] = useState("");
  const printRequest = useRef(null);
  const cancelPrint = useCallback(() => {
    printRequest.current?.abort();
    printRequest.current = null;
    setPrintResult(null);
    setPreparingPrint(false);
    setPrintError("");
  }, []);

  useEffect(() => {
    cancelPrint();
    return () => printRequest.current?.abort();
  }, [token, rights, query, cancelPrint]);

  useEffect(() => {
    if (!printResult) return;
    const controller = printRequest.current;
    const frame = window.requestAnimationFrame(() => {
      if (!controller || controller.signal.aborted || printRequest.current !== controller) return;
      try { window.print(); }
      catch {
        cancelPrint();
        setPrintError("The print dialog could not be opened. Retry Print / Save as PDF and allow printing in your browser.");
      }
    });
    window.addEventListener("afterprint", cancelPrint);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("afterprint", cancelPrint); };
  }, [printResult, cancelPrint]);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();
    if (!supabase) { setError("Report access is not configured."); return; }
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) { setError("Your session could not be checked. Check your connection and retry access."); return; }
      if (!data.session) { router.replace("/login"); return; }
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
  const unappliedFilters = result && ["startDate", "endDate", "limit", "employeeId"].some((key) => String(filters[key]) !== String(result.filters[key]));

  async function preparePrint() {
    if (!result || loading || error || unappliedFilters || printRequest.current) return;
    const controller = new AbortController();
    printRequest.current = controller;
    setPrintError("");
    setPrintResult(null);
    setPreparingPrint(true);
    try {
      const complete = await loadReportExport({ query: { ...result.filters, report: result.report }, token, signal: controller.signal });
      if (!controller.signal.aborted && printRequest.current === controller) setPrintResult(complete);
    } catch (failure) {
      if (controller.signal.aborted || printRequest.current !== controller) return;
      cancelPrint();
      setPrintError(failure.message || "Report preparation failed. Check your connection and retry Print / Save as PDF.");
    }
  }

  function chooseReport(id) {
    cancelPrint();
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
    cancelPrint();
    const next = { ...filters, report: reportId, page: 1 };
    const parsed = parseReportQuery(new URLSearchParams(next));
    if (parsed.error) { setError(parsed.error); return; }
    setQuery(next);
  }

  function changeFilter(name, value) { cancelPrint(); setFilters((current) => ({ ...current, [name]: value })); }

  return (
    <main className="erp-page report-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="erp-page-content mx-auto max-w-7xl">
        <header className="erp-page-header report-header mb-5 flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-2xl font-semibold text-slate-900">Reports</h1><p className="mt-1 text-sm text-slate-600">Sales, product and employee reports, ready to review or print.</p></div>
          <Link className="text-sm font-semibold text-indigo-700" href="/">Dashboard</Link>
        </header>
        {error && <p className="report-controls mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</p>}
        {rights === null ? (
          <div className="report-controls"><p role="status">{error ? "Report access is unavailable." : "Checking report access…"}</p>{error && <button className={`${buttonClass} mt-3`} type="button" onClick={() => setAccessAttempt((value) => value + 1)}>Retry access</button>}</div>
        ) : available.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6">No reports assigned to your account.</p>
        ) : (
          <section className="report-panel min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <form className="report-controls space-y-5" onSubmit={generate}>
              <div className="min-w-0">
                <label className="block max-w-xl text-sm font-medium">Report<select className={inputClass} value={reportId} onChange={(event) => chooseReport(event.target.value)}>{available.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
                <p className="record-secondary mt-2 max-w-2xl text-sm text-slate-600">{reportPurposes[reportId]}</p>
              </div>
              {(report?.ranking || report?.dates) && <fieldset className="erp-toolbar flex min-w-0 flex-wrap items-end gap-4">
                <legend className="mb-2 text-sm font-medium text-slate-700">Report filters</legend>
                <label className="min-w-0 basis-40 flex-1 text-sm font-medium">From date<input className={inputClass} type="date" min="0001-01-01" max={filters.endDate || "9999-12-31"} value={filters.startDate} onChange={(event) => changeFilter("startDate", event.target.value)} /></label>
                <label className="min-w-0 basis-40 flex-1 text-sm font-medium">To date<input className={inputClass} type="date" min={filters.startDate || "0001-01-01"} max="9999-12-31" value={filters.endDate} onChange={(event) => changeFilter("endDate", event.target.value)} /></label>
                {report?.ranking && <label className="w-24 text-sm font-medium">Top N<input className={inputClass} type="number" min="1" max="100" step="1" required value={filters.limit} onChange={(event) => changeFilter("limit", event.target.value)} /></label>}
              </fieldset>}
              {report?.employee && <fieldset className="mt-4 min-w-0 rounded-lg border border-slate-200 p-3">
                <legend className="px-1 text-sm font-semibold">Choose an employee</legend>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="min-w-0 basis-56 flex-1 text-sm">Find by employee no. or name<input className={inputClass} type="search" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                  <button type="button" className={buttonClass} disabled={optionsLoading} onClick={() => { setOptions(null); setOptionsQuery({ search, page: 1 }); }}>Find employees</button>
                  <label className="min-w-0 basis-64 flex-1 text-sm">Employee<select className={inputClass} value={filters.employeeId} required disabled={optionsLoading} onChange={(event) => { changeFilter("employeeId", event.target.value); setSelectedEmployee(options?.rows.find((employee) => employee.id === event.target.value) || null); }}>
                    <option value="">— Select an employee —</option>
                    {selectedEmployee && !options?.rows.some((employee) => employee.id === selectedEmployee.id) && <option value={selectedEmployee.id}>{selectedEmployee.code} — {selectedEmployee.name}</option>}
                    {(options?.rows || []).map((employee) => <option key={employee.id} value={employee.id}>{employee.code} — {employee.name}</option>)}
                  </select></label>
                </div>
                {optionsLoading && <p className="mt-2 text-sm" role="status">Loading employees…</p>}
                {optionsError && <p className="mt-2 text-sm text-rose-800" role="alert">{optionsError}</p>}
                {options && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm"><span>{options.total === 0 ? "No employees match this search." : `${options.total} employee(s) · Page ${options.page}`}</span><button className={buttonClass} type="button" disabled={optionsLoading || options.page <= 1} onClick={() => setOptionsQuery({ search: optionsQuery.search, page: options.page - 1 })}>Previous employees</button><button className={buttonClass} type="button" disabled={optionsLoading || options.page * options.pageSize >= options.total} onClick={() => setOptionsQuery({ search: optionsQuery.search, page: options.page + 1 })}>Next employees</button></div>}
              </fieldset>}
              <div className="erp-toolbar flex flex-wrap items-center gap-3">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" type="submit" disabled={loading || (report?.employee && !filters.employeeId)}>Generate report</button>
                <button className={buttonClass} type="button" disabled={!result || loading || Boolean(error) || preparingPrint || Boolean(unappliedFilters)} onClick={preparePrint}>Print / Save as PDF</button>
                {preparingPrint && <><span role="status" className="text-sm">Preparing all filtered records for printing…</span><button className={buttonClass} type="button" onClick={cancelPrint}>Cancel print preparation</button></>}
              </div>
              <p className="record-secondary text-xs text-slate-600">{unappliedFilters ? "Generate the report to apply your changes before printing." : "Print includes all filtered records. Choose “Save as PDF” in your browser’s print dialog."}</p>
              {printError && <p className="mt-3 text-sm text-rose-800" role="alert">{printError}</p>}
            </form>
            <div aria-live="polite" aria-busy={loading}>
              {loading ? <p className="report-controls mt-6 text-sm" role="status">Generating report…</p> : result ? (
                <ReportContent result={result} />
              ) : report?.employee && !error ? <p className="mt-6 text-sm text-slate-600">Select an employee and generate their job history report.</p> : null}
            </div>
            {result && !report?.ranking && <div className="report-controls mt-4 flex items-center justify-between gap-3">
              <button className={buttonClass} type="button" disabled={loading || result.filters.page <= 1} onClick={() => { cancelPrint(); setQuery({ ...query, page: result.filters.page - 1 }); }}>Previous page</button>
              <span className="text-xs text-slate-600">Print / PDF includes all filtered records.</span>
              <button className={buttonClass} type="button" disabled={loading || result.filters.page * result.filters.pageSize >= result.total} onClick={() => { cancelPrint(); setQuery({ ...query, page: result.filters.page + 1 }); }}>Next page</button>
            </div>}
          </section>
        )}
      </div>
      <div className="report-export">{printResult ? <ReportContent result={printResult} complete /> : <p>Use Print / Save as PDF in Reports to prepare all filtered records before printing.</p>}</div>
    </main>
  );
}

function ReportContent({ result, complete = false }) {
  const report = getReport(result.report);
  return <div className="report-print-area mt-6">
    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Hope Inc. ERP</p>
    <h2 className="mt-1 text-xl font-bold text-slate-900">{result.title}</h2>
    <p className="mt-2 text-sm text-slate-700">{reportFilterSummary(report, result.filters, result.employee)}</p>
    <p className="mt-1 text-xs text-slate-600">Generated {formatTimestamp(result.generatedAt)} · Source date {result.sourceDate} · {result.rows.length} of {result.total} records{complete ? " · All filtered records" : !report.ranking && ` · Page ${result.filters.page}`}</p>
    {report.employee && !result.salaryVisible && <p className="mt-2 text-sm text-slate-600">Salary requires the separate Employee Job History view right.</p>}
    {result.report === "employees-active" && <p className="mt-2 text-sm text-slate-600">Non-deleted employees with no separation date.</p>}
    {result.rows.length === 0 ? <p className="my-6 text-sm">No records found for these filters.</p> : <ReportTable result={result} />}
  </div>;
}

function ReportTable({ result }) {
  const columns = reportColumns(result.report, result.salaryVisible);
  const ranked = getReport(result.report).ranking;
  const numericColumns = ["unitPrice", "saleCount", "quantity", "revenue", "salary", "total", "paid", "balance"];
  return <div className="erp-table-panel report-table-wrap mt-5 min-w-0 overflow-x-auto rounded-lg border border-slate-200" tabIndex={0} role="region" aria-label={`${result.title} table`}>
    <table className="w-full text-left text-sm">
      <caption className="sr-only">{result.title}</caption>
      <thead className="text-slate-700"><tr>{ranked && <th className="px-3 py-3 text-right" scope="col">Rank</th>}{columns.map((column) => <th className={`whitespace-nowrap px-3 py-3 font-medium ${numericColumns.includes(column.key) ? "text-right" : ""}`} scope="col" key={column.key}>{column.label}</th>)}</tr></thead>
      <tbody>{result.rows.map((row, index) => <tr className="border-t border-slate-100" key={row.id || row.code || row.transaction || row.customerCode || index}>
        {ranked && <td className="px-3 py-3 text-right tabular-nums">{index + 1}</td>}
        {columns.map((column) => <td className={`px-3 py-3 ${numericColumns.includes(column.key) ? "whitespace-nowrap text-right tabular-nums" : "break-words"}`} key={column.key}>{column.format(row[column.key], row)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}
