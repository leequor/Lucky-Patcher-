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
  const [sessionAttempt, setSessionAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();
    if (!supabase) {
      setError("The audit log is temporarily unavailable. Please contact your administrator.");
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    setError("");
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) {
        setError("Your session could not be loaded. Check your connection and retry.");
        setLoading(false);
        return;
      }
      if (!data.session) {
        router.replace("/login");
        return;
      }
      setAccessToken(data.session.access_token);
    }).catch(() => {
      if (active) {
        setError("Your session could not be loaded. Check your connection and retry.");
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [router, sessionAttempt]);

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
        <Link className="mt-4 inline-block text-sm font-semibold text-teal-800" href="/">Back to dashboard</Link>
      </main>
    );
  }

  const pageCount = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  return (
    <main className="erp-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-6xl">
        <header className="erp-page-header mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Audit log</h1>
            <p className="mt-2 text-sm text-slate-600">Review changes across the business and the accounts that made them.</p>
          </div>
        </header>
        <section className="erp-table-panel bg-white">
          <div className="erp-toolbar p-4">
            <form className="flex min-w-0 flex-wrap items-end gap-3" onSubmit={applyFilters}>
              <label className="grid min-w-0 gap-1 text-sm" htmlFor="audit-search">Search changes
              <input
                id="audit-search"
                aria-label="Search audit entries"
                type="search"
                maxLength={100}
                className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Search entity type or ID"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              </label>
              <label className="grid min-w-0 gap-1 text-sm" htmlFor="audit-entity">Entity type
              <input
                id="audit-entity"
                aria-label="Exact entity type"
                maxLength={50}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Entity type"
                value={entityInput}
                onChange={(event) => setEntityInput(event.target.value)}
              />
              </label>
              <label className="grid gap-1 text-sm" htmlFor="audit-action">Action
              <select
                id="audit-action"
                aria-label="Audit action"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={actionInput}
                onChange={(event) => setActionInput(event.target.value)}
              >
                <option value="">All actions</option>
                {Object.entries(AUDIT_ACTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              </label>
              <button className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold" type="submit">Filter</button>
            </form>
          </div>
          {loading ? (
            <p className="p-6 text-sm text-slate-600" role="status">Loading audit log...</p>
          ) : error ? (
            <div className="p-6">
              <p className="text-sm text-rose-700" role="alert">{error}</p>
              {!accessToken && <button className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold" type="button" onClick={() => setSessionAttempt((attempt) => attempt + 1)}>Retry</button>}
            </div>
          ) : entries.length === 0 ? (
            <p className="p-6 text-sm text-slate-600">No audit entries found.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Business changes, timestamps, actors and complete event details</caption>
                <thead className="text-slate-600">
                  <tr>
                    <th className="px-4 py-3" scope="col">Change</th>
                    <th className="px-4 py-3" scope="col">When</th>
                    <th className="px-4 py-3" scope="col">Made by</th>
                    <th className="px-4 py-3 text-right" scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <Fragment key={entry.id}>
                      <tr className="border-t border-slate-100" key={entry.id}>
                        <th className="max-w-xs break-words px-4 py-4 font-semibold" scope="row">
                          {AUDIT_ACTIONS[entry.action] || entry.action}
                          <span className="record-secondary mt-1 block text-sm font-normal text-slate-600">{entry.entityType}</span>
                        </th>
                        <td className="px-4 py-4 tabular-nums">
                          <time dateTime={entry.createdAt}>
                            {new Date(entry.createdAt).toLocaleDateString()}
                            <span className="record-secondary mt-1 block text-sm text-slate-600">{new Date(entry.createdAt).toLocaleTimeString()}</span>
                          </time>
                        </td>
                        <td className="max-w-xs break-words px-4 py-4">{entry.actorName || entry.actorId || "—"}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="row-actions flex justify-end">
                          <button className="font-semibold text-teal-800" aria-expanded={expanded === entry.id} aria-controls={`audit-details-${entry.id}`} aria-label={`${expanded === entry.id ? "Hide" : "View"} details for ${entry.entityType} ${entry.entityId}`} onClick={() => setExpanded(expanded === entry.id ? "" : entry.id)} type="button">
                            {expanded === entry.id ? "Hide details" : "View details"}
                          </button>
                          </div>
                        </td>
                      </tr>
                      {expanded === entry.id && (
                        <tr className="border-t border-slate-100 bg-slate-50" key={`${entry.id}-details`}>
                          <td id={`audit-details-${entry.id}`} className="p-5" colSpan={4}>
                            <dl className="record-secondary mb-5 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
                              <div><dt className="font-medium">Entity type</dt><dd className="break-words">{entry.entityType}</dd></div>
                              <div><dt className="font-medium">Entity ID</dt><dd className="break-all">{entry.entityId}</dd></div>
                              <div><dt className="font-medium">Action</dt><dd className="break-words">{entry.action}</dd></div>
                              <div><dt className="font-medium">Actor ID</dt><dd className="break-all">{entry.actorId || "—"}</dd></div>
                              <div><dt className="font-medium">Timestamp</dt><dd className="break-words">{entry.createdAt}</dd></div>
                            </dl>
                            <h2 className="mb-3 text-sm font-semibold text-slate-900">Recorded change</h2>
                            <pre className="overflow-x-auto whitespace-pre-wrap break-words text-sm text-slate-700">{JSON.stringify(entry.details, null, 2)}</pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm">
            <span>{total} entry/entries</span>
            <div className="flex flex-wrap gap-3">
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
