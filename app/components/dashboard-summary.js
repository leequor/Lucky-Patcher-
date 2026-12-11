"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatTimestamp } from "../lib/business-time.mjs";

const number = new Intl.NumberFormat("en-PH");
const amount = new Intl.NumberFormat("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function DashboardSummary({ session, modules }) {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!session?.access_token) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch("/api/dashboard", { cache: "no-store", headers: { Authorization: `Bearer ${session.access_token}` }, signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(result.error || "The summary could not be loaded.");
        setSummary(result.summary);
      }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [session?.access_token, reload]);

  const metrics = [
    { key: "revenue", label: "Sales amount · PHP", module: "sales", href: "/sales", format: amount },
    { key: "openSales", label: "Sales with a balance", module: "sales", href: "/sales", format: number },
    { key: "customers", label: "Active customers", module: "customers", href: "/customers", format: number },
    { key: "products", label: "Active products", module: "products", href: "/products", format: number },
  ].filter((metric) => modules?.[metric.module] === true);
  if (!metrics.length) return null;

  return <section className="dashboard-summary" aria-label="Business summary" aria-busy={loading}>
    <div className="summary-scope"><div><h2>Business at a glance</h2><p>All active records</p></div><button type="button" className="quiet-button" onClick={() => setReload((value) => value + 1)} disabled={loading}>Refresh summary</button></div>
    {error ? <p className="summary-error" role="alert">{error}{summary && " Showing the last loaded summary."}</p> : null}
    <div className="summary-metrics">{metrics.map((metric) => <Link key={metric.key} href={metric.href} prefetch={false} className={metric.key === "revenue" ? "summary-lead" : undefined}><span>{metric.label}</span><strong>{summary?.[metric.key] == null ? (loading ? "…" : "—") : metric.format.format(summary[metric.key])}</strong></Link>)}</div>
    {summary?.asOf && <p className="summary-updated">Updated {formatTimestamp(summary.asOf)}</p>}
  </section>;
}
