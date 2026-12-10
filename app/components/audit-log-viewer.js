"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { AUDIT_ACTIONS, AUDIT_PAGE_SIZE } from "../lib/audit-query.mjs";
import { getSupabaseClient } from "./supabase-client";

export default function AuditLogViewer() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [canView, setCanView] = useState(null);
  const [entries, setEntries] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [entityInput, setEntityInput] = useState("");
  const [actionInput, setActionInput] = useState("");
  const [filters, setFilters] = useState({ search: "", entityType: "", action: "" });
  const [expanded, setExpanded] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setError("The audit log is temporarily unavailable. Please contact your administrator.");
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
    fetch("/api/audit/access", {
      cache: "no-store",
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then(async (response) => {
        const result = await response.json();
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error(result.error || "Audit access could not be checked.");
        setCanView(result.canViewAudit === true);
      })
      .catch((accessError) => {
        setCanView(false);
        setError(accessError.message);
        setLoading(false);
      });
  }, [accessToken, router]);

  useEffect(() => {
    if (!accessToken || canView !== true) return;
    let active = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(AUDIT_PAGE_SIZE),
      search: filters.search,
      entityType: filters.entityType,
      action: filters.action,
    });
    fetch(`/api/audit?${params}`, {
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
        if (!response.ok) throw new Error(result.error || "Audit log could not be loaded.");
        setEntries(result.entries);
        setTotal(result.total);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || "Audit log could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken, canView, filters, page, router]);

  function applyFilters(event) {
    event.preventDefault();
    setPage(1);
    setFilters({
      search: searchInput.trim(),
      entityType: entityInput.trim(),
      action: actionInput,
    });
  }

  if (canView === false) {
    return (
      <main className="erp-page mx-auto max-w-5xl px-5 py-10">
        <h1>Audit log</h1>
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
          {error || "Only superadmin users can view the audit log."}
        </p>
        <Link className="mt-4 inline-block text-sm font-semibold text-indigo-700" href="/">Back to dashboard</Link>
      </main>
    );
  }

  const pageCount = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  return (
    <main className="erp-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-6xl">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Audit log</h1>
            <p className="mt-2 text-sm text-slate-600">Review changes across the business and the accounts that made them.</p>
          </div>
          <Link className="text-sm font-semibold text-indigo-700" href="/">Dashboard</Link>
        </div>
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-4">
            <form className="flex flex-wrap gap-2" onSubmit={applyFilters}>
              <input
                aria-label="Search audit entries"
                type="search"
                maxLength={100}
                className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Search entity type or ID"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              <input
                aria-label="Exact entity type"
                maxLength={50}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Entity type"
                value={entityInput}
                onChange={(event) => setEntityInput(event.target.value)}
              />
              <select
                aria-label="Audit action"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={actionInput}
                onChange={(event) => setActionInput(event.target.value)}
              >
                <option value="">All actions</option>
                {Object.entries(AUDIT_ACTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <button className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold" type="submit">Filter</button>
            </form>
          </div>
          {loading ? (
            <p className="p-6 text-sm text-slate-600" role="status">Loading audit log...</p>
          ) : error ? (
            <p className="p-6 text-sm text-rose-700" role="alert">{error}</p>
          ) : entries.length === 0 ? (
            <p className="p-6 text-sm text-slate-600">No audit entries found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Entity</th>
                    <th className="px-4 py-3">Entity ID</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <Fragment key={entry.id}>
                      <tr className="border-t border-slate-100" key={entry.id}>
                        <td className="px-4 py-3">{new Date(entry.createdAt).toLocaleString()}</td>
                        <td className="px-4 py-3">{entry.entityType}</td>
                        <td className="px-4 py-3">{entry.entityId}</td>
                        <td className="px-4 py-3">{entry.action}</td>
                        <td className="px-4 py-3">{entry.actorName || entry.actorId || "-"}</td>
                        <td className="px-4 py-3">
                          <button className="font-semibold text-indigo-700" aria-expanded={expanded === entry.id} aria-label={`${expanded === entry.id ? "Hide" : "View"} details for ${entry.entityType} ${entry.entityId}`} onClick={() => setExpanded(expanded === entry.id ? "" : entry.id)} type="button">
                            {expanded === entry.id ? "Hide" : "View"}
                          </button>
                        </td>
                      </tr>
                      {expanded === entry.id && (
                        <tr className="border-t border-slate-100 bg-slate-50" key={`${entry.id}-details`}>
                          <td className="p-4" colSpan={6}>
                            <pre className="overflow-x-auto whitespace-pre-wrap text-xs text-slate-700">{JSON.stringify(entry.details, null, 2)}</pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
            <span>{total} entry/entries</span>
            <div className="flex gap-3">
              <button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} type="button">Previous</button>
              <span>Page {page} of {pageCount}</span>
              <button disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} type="button">Next</button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
