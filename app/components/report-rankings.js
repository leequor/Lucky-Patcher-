"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabaseClient } from "./supabase-client";

const REPORTS = [
  { id: "top-customers", label: "Top Customers" },
  { id: "top-products", label: "Top Products" },
  { id: "top-sales", label: "Top Sales" },
  { id: "balances-transactions", label: "Balance View - Transactions" },
  { id: "balances-customers", label: "Balance View - Customers" },
];

export default function ReportRankings() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [rights, setRights] = useState(null);
  const [report, setReport] = useState("top-customers");
  const [limit, setLimit] = useState("10");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [title, setTitle] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
      fetch("/api/customers/access", { headers: { Authorization: `Bearer ${accessToken}` } }),
      fetch("/api/products/access", { headers: { Authorization: `Bearer ${accessToken}` } }),
      fetch("/api/sales/access", { headers: { Authorization: `Bearer ${accessToken}` } }),
    ])
      .then(async ([customerResponse, productResponse, salesResponse]) => {
        if (!active) return;
        if ([customerResponse, productResponse, salesResponse].some((response) => response.status === 401)) {
          router.replace("/login");
          return;
        }
        const [customer, product, sales] = await Promise.all([
          customerResponse.json(),
          productResponse.json(),
          salesResponse.json(),
        ]);
        setRights({
          customers: customer.canViewCustomers === true,
          products: product.canViewProducts === true,
          sales: sales.canViewSales === true,
        });
      })
      .catch(() => {
        if (active) setError("Report access could not be checked.");
        setLoading(false);
      });
  }, [accessToken, router]);

  useEffect(() => {
    if (!accessToken || !rights) return;
    const allowed =
      (report === "top-customers" && rights.customers) ||
      (report === "top-products" && rights.products) ||
      (report === "top-sales" && rights.sales) ||
      (report.startsWith("balances") && rights.sales);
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
    const params = new URLSearchParams({ report, limit });
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    fetch(`/api/reports?${params}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then(async (response) => {
        const result = await response.json();
        if (!active) return;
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
  }, [accessToken, endDate, limit, report, rights, router, startDate]);

  function canChoose(id) {
    if (id === "top-customers") return rights?.customers;
    if (id === "top-products") return rights?.products;
    if (id.startsWith("balances")) return rights?.sales;
    return rights?.sales;
  }

  const headers =
    report === "top-customers"
      ? ["Rank", "Customer", "Sales", "Revenue"]
      : report === "top-products"
        ? ["Rank", "Product", "Quantity", "Revenue"]
        : report === "top-sales"
          ? ["Rank", "Transaction", "Customer", "Sale date", "Total"]
          : report === "balances-transactions"
            ? ["Rank", "Transaction", "Customer", "Sale date", "Total", "Paid", "Balance"]
            : ["Rank", "Customer", "Sales", "Total", "Paid", "Balance"];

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
          <div className="flex flex-wrap items-end gap-3 print:hidden">
            <label className="text-sm font-medium text-slate-700">
              Report
              <select className="mt-1 block rounded-lg border border-slate-300 px-3 py-2" onChange={(event) => setReport(event.target.value)} value={report}>
                {REPORTS.filter((item) => canChoose(item.id)).map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Top N
              <input className="mt-1 block w-24 rounded-lg border border-slate-300 px-3 py-2" max="100" min="1" onChange={(event) => setLimit(event.target.value)} type="number" value={limit} />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Start date
              <input className="mt-1 block rounded-lg border border-slate-300 px-3 py-2" onChange={(event) => setStartDate(event.target.value)} type="date" value={startDate} />
            </label>
            <label className="text-sm font-medium text-slate-700">
              End date
              <input className="mt-1 block rounded-lg border border-slate-300 px-3 py-2" onChange={(event) => setEndDate(event.target.value)} type="date" value={endDate} />
            </label>
            <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white" onClick={() => window.print()} type="button">
              Print / Save PDF
            </button>
          </div>
          {error && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</p>}
          {loading ? (
            <p className="mt-6 text-sm text-slate-600">Generating report...</p>
          ) : (
            <>
              <h2 className="mt-5 text-xl font-bold text-slate-900">{title}</h2>
              <p className="mt-1 text-sm text-slate-500">{rows.length} record(s) · Generated {new Date().toLocaleString()}</p>
              {rows.length === 0 ? (
                <p className="mt-5 text-sm text-slate-600">No records found.</p>
              ) : (
                <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>{headers.map((header) => <th className="px-3 py-2" key={header}>{header}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => (
                        <tr className="border-t border-slate-100" key={index}>
                          <td className="px-3 py-2 font-semibold">{index + 1}</td>
                          {report === "top-customers" && (
                            <>
                              <td className="px-3 py-2">{row.code} - {row.name}</td>
                              <td className="px-3 py-2">{row.saleCount}</td>
                              <td className="px-3 py-2">{row.revenue}</td>
                            </>
                          )}
                          {report === "top-products" && (
                            <>
                              <td className="px-3 py-2">{row.code} - {row.name}</td>
                              <td className="px-3 py-2">{row.quantity}</td>
                              <td className="px-3 py-2">{row.revenue}</td>
                            </>
                          )}
                          {report === "top-sales" && (
                            <>
                              <td className="px-3 py-2">{row.transaction}</td>
                              <td className="px-3 py-2">{row.customerCode} - {row.customerName}</td>
                              <td className="px-3 py-2">{row.saleDate}</td>
                              <td className="px-3 py-2">{row.total}</td>
                            </>
                          )}
                          {report === "balances-transactions" && (
                            <>
                              <td className="px-3 py-2">{row.transaction}</td>
                              <td className="px-3 py-2">{row.customerCode} - {row.customerName}</td>
                              <td className="px-3 py-2">{row.saleDate}</td>
                              <td className="px-3 py-2">{row.total}</td>
                              <td className="px-3 py-2">{row.paid}</td>
                              <td className="px-3 py-2 font-semibold">{row.balance}</td>
                            </>
                          )}
                          {report === "balances-customers" && (
                            <>
                              <td className="px-3 py-2">{row.customerCode} - {row.customerName}</td>
                              <td className="px-3 py-2">{row.saleCount}</td>
                              <td className="px-3 py-2">{row.total}</td>
                              <td className="px-3 py-2">{row.paid}</td>
                              <td className="px-3 py-2 font-semibold">{row.balance}</td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
