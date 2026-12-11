"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatStamp } from "../lib/business-time.mjs";
import { JOB_PAGE_SIZE } from "../lib/job-query.mjs";
import JobForm from "./job-form";
import HrConfirmDialog from "./hr-confirm-dialog";
import { getSupabaseClient } from "./supabase-client";

export default function JobList() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [statusInput, setStatusInput] = useState("active");
  const [filters, setFilters] = useState({ search: "", status: "active" });
  const [isAdmin, setIsAdmin] = useState(false);
  const [page, setPage] = useState(1);
  const [jobs, setJobs] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState(null);
  const [rights, setRights] = useState(null);
  const [activeForm, setActiveForm] = useState(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [pendingAction, setPendingAction] = useState(null);
  const [actionError, setActionError] = useState("");
  const [isMutating, setIsMutating] = useState(false);
  const [state, setState] = useState({ kind: "loading", message: "" });

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();
    if (!supabase) {
      setState({ kind: "error", message: "Job access is not configured." });
      return undefined;
    }

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error || !data.session) {
        router.replace("/login");
        return;
      }
      setAccessToken(data.session.access_token);
    });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (!accessToken) return undefined;
    let active = true;

    fetch("/api/jobs/access", {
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
        if (!response.ok) throw new Error(result.error || "Job access could not be checked.");
        setRights({
          view: result.canViewJobs,
          add: result.canAddJobs,
          edit: result.canEditJobs,
          delete: result.canDeleteJobs,
          restore: result.canRestoreJobs,
        });
        if (!result.canViewJobs) {
          setState({ kind: "forbidden", message: "You do not have the Job view right." });
        }
      })
      .catch((error) => {
        if (active) setState({ kind: "error", message: error.message });
      });
    return () => {
      active = false;
    };
  }, [accessToken, router]);

  useEffect(() => {
    if (!accessToken || rights?.view !== true) return undefined;

    const controller = new AbortController();
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(JOB_PAGE_SIZE),
      search: filters.search,
      status: filters.status,
    });

    async function loadJobs() {
      setState({ kind: "loading", message: "" });
      setCounts(null);
      try {
        const response = await fetch(`/api/jobs?${params}`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        });
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error(result.error || "Jobs could not be loaded.");
        setJobs(result.jobs);
        setTotal(result.total);
        setCounts(result.counts ?? null);
        setIsAdmin(result.isAdmin === true);
        setState({ kind: "ready", message: "" });
      } catch (error) {
        if (!controller.signal.aborted && error.name !== "AbortError") {
          setState({ kind: "error", message: error.message });
        }
      }
    }

    loadJobs();
    return () => controller.abort();
  }, [accessToken, filters, page, reloadKey, rights?.view, router]);

  function applyFilters(event) {
    event.preventDefault();
    setPage(1);
    setNotice("");
    setActionError("");
    setFilters({ search: searchInput.trim(), status: statusInput });
  }

  async function confirmAction() {
    if (!pendingAction) return;
    setActionError("");
    setIsMutating(true);
    try {
      const isRestore = pendingAction.action === "restore";
      const endpoint = isRestore
        ? `/api/jobs/${encodeURIComponent(pendingAction.job.id)}/restore`
        : `/api/jobs/${encodeURIComponent(pendingAction.job.id)}`;
      const response = await fetch(endpoint, {
        method: isRestore ? "POST" : "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) {
        setActionError(result.error || "Job could not be updated.");
        return;
      }
      setPendingAction(null);
      setNotice(isRestore ? "Job restored. Related records stay unchanged." : "Job archived. Existing job history is preserved.");
      setReloadKey((current) => current + 1);
    } catch {
      setActionError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  if (state.kind === "forbidden") {
    return (
      <main className="erp-page mx-auto max-w-5xl px-5 py-10">
        <h1 className="mb-4 text-2xl font-semibold">Jobs</h1>
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
          {state.message}
        </p>
        <Link className="mt-4 inline-block text-sm font-semibold text-teal-800" href="/">
          Back to dashboard
        </Link>
      </main>
    );
  }

  const pageCount = Math.max(1, Math.ceil(total / JOB_PAGE_SIZE));

  return (
    <main className="erp-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-5xl">
        <header className="erp-page-header mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Jobs</h1>
            <p className="mt-2 text-sm text-slate-600">Roles used in current assignments and employment history.</p>
          </div>
          {rights?.add && (
            <button
              className="button-primary rounded-full px-4 py-2 text-sm font-semibold"
              onClick={() => setActiveForm({ mode: "add", job: null })}
              type="button"
            >
              Add job
            </button>
          )}
        </header>

        {notice && (
          <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {notice}
          </p>
        )}

        {activeForm && (
          <JobForm
            key={activeForm.job?.id || "new"}
            accessToken={accessToken}
            job={activeForm.job}
            mode={activeForm.mode}
            onAuthExpired={() => router.replace("/login")}
            onCancel={() => setActiveForm(null)}
            onSuccess={(message) => {
              setActiveForm(null);
              setNotice(message);
              setReloadKey((current) => current + 1);
            }}
          />
        )}

        <section className="erp-table-panel bg-white">
          <div className="erp-toolbar flex flex-wrap items-end justify-between gap-3 p-4">
            <form className="flex min-w-0 flex-wrap items-end gap-3" onSubmit={applyFilters}>
              <label className="grid min-w-0 gap-1 text-sm" htmlFor="job-search">Search jobs
              <input
                id="job-search"
                aria-label="Search jobs"
                type="search"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Title or code"
                value={searchInput}
                onChange={(event) => {
                  const search = event.target.value;
                  setSearchInput(search); setPage(1);
                  setFilters((current) => ({ ...current, search }));
                }}
              />
              </label>
              {isAdmin && <label className="grid gap-1 text-sm" htmlFor="job-status">Records<select
                id="job-status"
                aria-label="Filter job archive status"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={statusInput}
                onChange={(event) => setStatusInput(event.target.value)}
              >
                <option value="active">Active{counts ? ` (${counts.active})` : ""}</option>
                <option value="deleted">Archived{counts ? ` (${counts.deleted})` : ""}</option>
                <option value="all">All{counts ? ` (${counts.all})` : ""}</option>
              </select></label>}
              <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold" type="submit">
                Search
              </button>
            </form>
          </div>

          {state.kind === "loading" && <p className="p-6 text-sm text-slate-600">Loading jobs...</p>}
          {state.kind === "error" && <p className="p-6 text-sm text-rose-700">{state.message}</p>}
          {state.kind === "ready" && (
            <>
              {jobs.length === 0 ? (
                <p className="p-6 text-sm text-slate-600">No jobs found.</p>
              ) : (
                <div className="relative overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">Job titles, descriptions and available record actions</caption>
                    <thead className="text-slate-600">
                      <tr>
                        <th className="px-4 py-3" scope="col">Job</th>
                        <th className="px-4 py-3" scope="col">Description</th>
                        {isAdmin && <th className="px-4 py-3" scope="col">Record</th>}
                        <th className="px-4 py-3 text-right" scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jobs.map((job) => (
                        <tr className={`border-t border-slate-100${job.is_deleted ? " bg-slate-100" : ""}`} key={job.id}>
                          <th className="max-w-xs break-words px-4 py-4 font-semibold" scope="row">
                            {job.title}
                            <span className="record-secondary mt-1 block text-sm font-normal text-slate-600">{job.code}</span>
                          </th>
                          <td className="max-w-md break-words px-4 py-4 text-slate-600">{job.description || "—"}</td>
                          {isAdmin && <td className="px-4 py-4">
                            <span>{job.is_deleted ? "Archived" : "Active"}</span>
                            <details className="mt-2 max-w-xs">
                              <summary className="cursor-pointer text-sm text-slate-600">Record details</summary>
                              <dl className="record-secondary mt-3 space-y-1 break-words text-sm text-slate-600">
                                <div><dt className="font-medium">Stamp</dt><dd>{formatStamp(job.stamp)}</dd></div>
                              </dl>
                            </details>
                          </td>}
                          <td className="px-4 py-3 text-right">
                            <div className="row-actions flex flex-wrap justify-end gap-x-4 gap-y-2">
                            {job.is_deleted ? (
                              rights?.restore && (
                                <button
                                  className="text-sm font-semibold text-emerald-700"
                                  onClick={() => setPendingAction({ action: "restore", job })}
                                  type="button"
                                >
                                  Restore
                                </button>
                              )
                            ) : (
                              <>
                                {rights?.edit && (
                                  <button
                                    className="text-sm font-semibold text-teal-800"
                                    onClick={() => setActiveForm({ mode: "edit", job })}
                                    type="button"
                                  >
                                    Edit
                                  </button>
                                )}
                                {rights?.delete && (
                                  <button
                                    className="text-sm font-semibold text-rose-700"
                                    onClick={() => setPendingAction({ action: "delete", job })}
                                    type="button"
                                  >
                                    Archive
                                  </button>
                                )}
                              </>
                            )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm">
                <span>{total} job(s)</span>
                <div className="flex flex-wrap gap-3">
                  <button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} type="button">
                    Previous
                  </button>
                  <span>Page {page} of {pageCount}</span>
                  <button disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} type="button">
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {pendingAction && (
          <HrConfirmDialog title={pendingAction.action === "restore" ? "Restore job?" : "Archive job?"}
            description={`${pendingAction.job.title} (${pendingAction.job.code}). ${pendingAction.action === "restore" ? "Related records stay unchanged." : "Existing job history is preserved. This job is hidden from new assignments and can be restored."}`}
            action={pendingAction.action === "restore" ? "Restore" : "Archive"} busy={isMutating} error={actionError}
            onCancel={() => { setPendingAction(null); setActionError(""); }} onConfirm={confirmAction} />
        )}
      </div>
    </main>
  );
}
