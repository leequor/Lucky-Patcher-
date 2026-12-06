"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabaseClient } from "./supabase-client";
import {
  formatReportMoney,
  formatReportStatus,
} from "../lib/report-format.mjs";

const REPORTS = [
  { id: "products", label: "Product Master List" },
  { id: "employees-active", label: "Active Employees" },
  { id: "employees-all", label: "All Employees" },
  { id: "employee-history", label: "Employee Job History" },
];

export default function ReportList() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [report, setReport] = useState("products");
  const [rights, setRights] = useState(null);
  const [title, setTitle] = useState("");
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setError("Report access is not configured.");
      setLoading(false);
      return undefined;
    }
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError || !data.session) {
        router.replace("/login");
        return;
      }
      setAccessToken(data.session.access_token);
    });
  }, [router]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    Promise.all([
      fetch("/api/products/access", { headers: { Authorization: `Bearer ${accessToken}` } }),
      fetch("/api/employees/access", { headers: { Authorization: `Bearer ${accessToken}` } }),
    ]).then(async ([productResponse, employeeResponse]) => {
      if (!active) return;
      if (productResponse.status === 401 || employeeResponse.status === 401) {
        router.replace("/login");
        return;
      }
      const product = await productResponse.json();
      const employee = await employeeResponse.json();
      setRights({
        products: product.canViewProducts === true,
        employees: employee.canViewEmployees === true,
        history: employee.canViewEmployeeHistory === true,
      });
      if (product.canViewProducts !== true && employee.canViewEmployees !== true && employee.canViewEmployeeHistory !== true) {
        setError("You do not have a right to view these reports.");
        setLoading(false);
      }
    }).catch(() => {
      if (active) {
        setError("Report access could not be checked.");
        setLoading(false);
      }
    });
  }, [accessToken, router]);

  useEffect(() => {
    if (!accessToken || !rights) return;
    const allowed =
      (report === "products" && rights.products) ||
      (report.startsWith("employees") && rights.employees) ||
      (report === "employee-history" && rights.history);
    if (!allowed) {
      setRows([]);
      setTitle("");
      setError("You do not have permission to view this report.");
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError("");
    fetch(`/api/reports?report=${encodeURIComponent(report)}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then(async (response) => {
        const result = await response.json();
        if (!active) return;
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error(result.error || "Report could not be generated.");
        setTitle(result.title);
        setRows(result.rows || []);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || "Report could not be generated.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken, report, rights, router]);

  function canChoose(id) {
    if (id === "products") return rights?.products;
    if (id === "employee-history") return rights?.history;
    return rights?.employees;
  }

  return (
    <main className="min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-6xl">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Management reports</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Reports</h1>
          </div>
          <Link className="text-sm font-semibold text-indigo-700" href="/">Dashboard</Link>
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:border-0 print:p-0 print:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
            <label className="text-sm font-medium text-slate-700">
              Report
              <select
                className="ml-2 rounded-lg border border-slate-300 px-3 py-2"
                onChange={(event) => setReport(event.target.value)}
                value={report}
              >
                {REPORTS.filter((item) => canChoose(item.id)).map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </label>
            <button
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
              onClick={() => window.print()}
              type="button"
            >
              Print / Save PDF
            </button>
          </div>

          {error && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</p>}
          {loading ? (
            <p className="mt-6 text-sm text-slate-600">Generating report...</p>
          ) : (
            <>
              <h2 className="mt-5 text-xl font-bold text-slate-900">{title}</h2>
              <p className="mt-1 text-sm text-slate-500">
                {rows.length} record(s) · Generated {new Date().toLocaleString()}
              </p>

              {rows.length === 0 ? (
                <p className="mt-5 text-sm text-slate-600">No records found.</p>
              ) : report === "products" ? (
                <ReportTable
                  headers={["Code", "Description", "Unit", "Unit price"]}
                  rows={rows.map((row) => [row.code, row.description, row.unit, formatReportMoney(row.unitPrice)])}
                />
              ) : report.startsWith("employees") ? (
                <ReportTable
                  headers={["Name", "Email", "Role", "Service date", "Status"]}
                  rows={rows.map((row) => [
                    row.name || "-",
                    row.email || "-",
                    row.role || "-",
                    row.service_date || "-",
                    formatReportStatus(row),
                  ])}
                />
              ) : (
                <ReportTable
                  headers={["Employee", "Effective date", "Job", "Department", "Action", "Salary"]}
                  rows={rows.map((row) => [
                    row.employeeName,
                    row.effectiveDate,
                    row.jobTitle || row.jobCode,
                    row.departmentName || row.departmentCode || "-",
                    row.action,
                    formatReportMoney(row.salary),
                  ])}
                />
              )}
            </>
          )}
        </section>
      </div>
      <style jsx>{`
        @media print {
          :global(body) { background: white !important; }
          :global(.print\\:hidden) { display: none !important; }
          :global(table) { page-break-inside: auto; }
          :global(tr) { page-break-inside: avoid; page-break-after: auto; }
        }
      `}</style>
    </main>
  );
}

function ReportTable({ headers, rows }) {
  return (
    <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-slate-600">
          <tr>{headers.map((header) => <th className="px-3 py-2" key={header}>{header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr className="border-t border-slate-100" key={index}>
              {row.map((cell, cellIndex) => <td className="px-3 py-2" key={cellIndex}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
