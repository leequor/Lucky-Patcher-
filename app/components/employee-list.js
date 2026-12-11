"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { formatStamp } from "../lib/business-time.mjs";
import { EMPLOYEE_PAGE_SIZE } from "../lib/employee-query.mjs";
import EmployeeForm from "./employee-form";
import EmployeeJobHistory from "./employee-job-history";
import HrConfirmDialog from "./hr-confirm-dialog";
import { getSupabaseClient } from "./supabase-client";

export default function EmployeeList() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({ search: "", status: "active" });
  const [page, setPage] = useState(1);
  const [employees, setEmployees] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState(null);
  const [canView, setCanView] = useState(null);
  const [rights, setRights] = useState(null);
  const [activeForm, setActiveForm] = useState(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [statusInput, setStatusInput] = useState("active");
  const [pendingAction, setPendingAction] = useState(null);
  const [actionError, setActionError] = useState("");
  const [isMutating, setIsMutating] = useState(false);
  const [expandedEmployee, setExpandedEmployee] = useState(null);
  const [state, setState] = useState({ kind: "loading", message: "" });
  const [isAdmin, setIsAdmin] = useState(false);
  const [separationDate, setSeparationDate] = useState("");

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setState({ kind: "error", message: "Employee access is not configured." });
      return undefined;
    }

    let active = true;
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

    fetch("/api/employees/access", {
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
        if (!response.ok) throw new Error(result.error || "Employee access could not be checked.");
        setCanView(result.canViewEmployees === true);
        setRights({
          view: result.canViewEmployees,
          add: result.canAddEmployees,
          edit: result.canEditEmployees,
          delete: result.canDeleteEmployees,
          restore: result.canRestoreEmployees,
          historyView: result.canViewEmployeeHistory,
          historyAdd: result.canAddEmployeeHistory,
          historyEdit: result.canEditEmployeeHistory,
          historyDelete: result.canDeleteEmployeeHistory,
          historyRestore: result.canRestoreEmployeeHistory,
        });
        if (!result.canViewEmployees) {
          setState({ kind: "forbidden", message: "You do not have the Employee view right." });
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
    if (!accessToken || canView !== true) return undefined;

    const controller = new AbortController();
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(EMPLOYEE_PAGE_SIZE),
      search: filters.search,
      status: filters.status,
    });

    async function loadEmployees() {
      setState({ kind: "loading", message: "" });
      setCounts(null);
      try {
        const response = await fetch(`/api/employees?${params}`, {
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
        if (!response.ok) throw new Error(result.error || "Employees could not be loaded.");
        setEmployees(result.employees);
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

    loadEmployees();
    return () => controller.abort();
  }, [accessToken, canView, filters, page, reloadKey, router]);

  function submitFilters(event) {
    event.preventDefault();
    setPage(1);
    setFilters({ search: searchInput.trim(), status: statusInput });
  }

  async function confirmAction() {
    if (!pendingAction) return;
    setActionError("");
    setIsMutating(true);
    try {
      const isRestore = pendingAction.action === "restore";
      const isEmployment = ["separate", "reinstate"].includes(pendingAction.action);
      const endpoint = isEmployment
        ? `/api/employees/${encodeURIComponent(pendingAction.employee.id)}/employment`
        : isRestore
        ? `/api/employees/${encodeURIComponent(pendingAction.employee.id)}/restore`
        : `/api/employees/${encodeURIComponent(pendingAction.employee.id)}`;
      const response = await fetch(endpoint, {
        method: isRestore || isEmployment ? "POST" : "DELETE",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        ...(isEmployment ? { body: JSON.stringify({ action: pendingAction.action, separationDate }) } : {}),
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) {
        setActionError(result.error || "Employee could not be updated.");
        return;
      }
      setPendingAction(null);
      setNotice(isEmployment ? (pendingAction.action === "separate" ? "Employment separation saved." : "Employment reinstated.") : isRestore ? "Employee restored. Employment dates and related records stay unchanged." : "Employee archived. Employment dates, history and sales are preserved; login access stays unchanged.");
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
        <h1 className="mb-4 text-2xl font-semibold">Employees</h1>
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
          {state.message}
        </p>
        <Link className="mt-4 inline-block text-sm font-semibold text-teal-800" href="/">
          Back to dashboard
        </Link>
      </main>
    );
  }

  const pageCount = Math.max(1, Math.ceil(total / EMPLOYEE_PAGE_SIZE));

  return (
    <main className="erp-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-5xl">
        <header className="erp-page-header mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Employees</h1>
            <p className="mt-2 text-sm text-slate-600">Your people, their current assignments and employment records.</p>
          </div>
          {rights?.add && (
            <button
              className="button-primary rounded-full px-4 py-2 text-sm font-semibold"
              onClick={() => setActiveForm({ mode: "add", employee: null })}
              type="button"
            >
              Add employee
            </button>
          )}
        </header>

        {notice && (
          <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {notice}
          </p>
        )}

        {activeForm && (
          <EmployeeForm
            key={activeForm.employee?.id || "new"}
            accessToken={accessToken}
            employee={activeForm.employee}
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
            <form className="flex min-w-0 flex-wrap items-end gap-3" onSubmit={submitFilters}>
              <label className="grid min-w-0 gap-1 text-sm" htmlFor="employee-search">Search employees
              <input
                id="employee-search"
                aria-label="Search employees"
                type="search"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Name or employee number"
                value={searchInput}
                onChange={(event) => {
                  const search = event.target.value;
                  setSearchInput(search); setPage(1);
                  setFilters((current) => ({ ...current, search }));
                }}
              />
              </label>
              {isAdmin && <label className="grid gap-1 text-sm" htmlFor="employee-status">Records<select
                id="employee-status"
                aria-label="Filter employee records by archive status"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={statusInput}
                onChange={(event) => setStatusInput(event.target.value)}
              >
                <option value="active">Not archived{counts ? ` (${counts.active})` : ""}</option>
                <option value="deleted">Archived{counts ? ` (${counts.deleted})` : ""}</option>
                <option value="all">All records{counts ? ` (${counts.all})` : ""}</option>
              </select></label>}
              <button
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
                type="submit"
              >
                Search
              </button>
            </form>
          </div>

          {state.kind === "loading" && <p className="p-6 text-sm text-slate-600">Loading employees...</p>}
          {state.kind === "error" && <p className="p-6 text-sm text-rose-700">{state.message}</p>}
          {state.kind === "ready" && (
            <>
              {employees.length === 0 ? (
                <p className="p-6 text-sm text-slate-600">No employees found.</p>
              ) : (
                <div className="relative overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">Employees, current assignments, employment status and available actions</caption>
                    <thead className="text-slate-600">
                      <tr>
                        <th className="px-4 py-3" scope="col">Employee</th>
                        <th className="px-4 py-3" scope="col">Current assignment</th>
                        <th className="px-4 py-3" scope="col">Employment</th>
                        <th className="px-4 py-3 text-right" scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {employees.map((employee) => (
                        <Fragment key={employee.id}>
                        <tr className={`border-t border-slate-100${employee.is_deleted ? " bg-slate-100" : ""}`}>
                          <th className="max-w-xs break-words px-4 py-4 font-semibold" scope="row">
                            {employee.name || "—"}
                            <span className="record-secondary mt-1 block text-sm font-normal text-slate-600">{employee.empno}</span>
                            {isAdmin && <span className="record-secondary mt-1 block text-sm font-normal text-slate-600">Record: {employee.is_deleted ? "Archived" : "Active"}</span>}
                            <details className="mt-2 font-normal">
                              <summary className="cursor-pointer text-sm text-slate-600">Record details<span className="sr-only"> for {employee.empno}</span></summary>
                              <dl className="record-secondary mt-3 grid gap-2 text-sm text-slate-600">
                                <div><dt className="font-medium">Gender</dt><dd>{employee.gender || "—"}</dd></div>
                                <div><dt className="font-medium">Birth date</dt><dd>{employee.birthdate || "—"}</dd></div>
                                <div><dt className="font-medium">Hire date</dt><dd>{employee.service_date || "—"}</dd></div>
                                <div><dt className="font-medium">Separation date</dt><dd>{employee.separation_date || "—"}</dd></div>
                                {isAdmin && <div><dt className="font-medium">Stamp</dt><dd className="break-words">{formatStamp(employee.stamp)}</dd></div>}
                              </dl>
                            </details>
                          </th>
                          <td className="max-w-xs break-words px-4 py-4">
                            {employee.current_job ? <>
                              <span>{employee.current_job.jobtitle || employee.current_job.jobcode}</span>
                              <span className="record-secondary mt-1 block text-sm text-slate-600">{employee.current_job.deptname || employee.current_job.deptcode || "No department"}</span>
                            </> : <span className="text-slate-600">—</span>}
                          </td>
                          <td className="px-4 py-4 capitalize">{employee.employment_status}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="row-actions flex flex-wrap justify-end gap-x-4 gap-y-2">
                            {employee.is_deleted ? (
                              rights?.restore && (
                                <button
                                  className="text-sm font-semibold text-emerald-700"
                                  onClick={() => setPendingAction({ action: "restore", employee })}
                                  type="button"
                                >
                                  Restore
                                </button>
                              )
                            ) : (
                              <>
                                   <button
                                      className="text-sm font-semibold text-slate-700"
                                     aria-expanded={expandedEmployee === employee.id}
                                     aria-controls={`employee-profile-${employee.id}`}
                                    onClick={() =>
                                      setExpandedEmployee((current) =>
                                        current === employee.id ? null : employee.id,
                                      )
                                    }
                                    type="button"
                                  >
                                     {expandedEmployee === employee.id ? "Hide profile" : "View profile"}
                                   </button>
                                {rights?.edit && (
                                   <button className="text-sm font-semibold text-slate-700" type="button"
                                    onClick={() => { setActionError(""); setSeparationDate(""); setPendingAction({ action: employee.separation_date ? "reinstate" : "separate", employee }); }}>
                                    {employee.separation_date ? "Reinstate" : "Separate"}
                                  </button>
                                )}
                                {rights?.edit && (
                              <button
                                className="text-sm font-semibold text-teal-800"
                                onClick={() => setActiveForm({ mode: "edit", employee })}
                                type="button"
                              >
                                Edit
                              </button>
                                )}
                                {rights?.delete && (
                                  <button
                                    className="text-sm font-semibold text-rose-700"
                                    onClick={() => setPendingAction({ action: "delete", employee })}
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
                        {expandedEmployee === employee.id && (
                          <tr className="border-t border-slate-100">
                            <td id={`employee-profile-${employee.id}`} className="p-4" colSpan={4}>
                              <EmployeeJobHistory
                                accessToken={accessToken}
                                employee={employee}
                                onAuthExpired={() => router.replace("/login")}
                                rights={rights}
                                onChanged={() => setReloadKey((current) => current + 1)}
                              />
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
                <span>{total} employee(s)</span>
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
          <HrConfirmDialog title={`${pendingAction.action === "delete" ? "Archive" : pendingAction.action[0].toUpperCase() + pendingAction.action.slice(1)} employee?`}
            description={`${pendingAction.employee.name || pendingAction.employee.empno}. ${pendingAction.action === "delete" ? "Employment dates, job history and sales are preserved. Login access stays unchanged. You can restore this record later." : pendingAction.action === "restore" ? "Employment dates and related records stay unchanged." : "This changes employment only."}`}
            action={pendingAction.action === "delete" ? "Archive" : pendingAction.action} busy={isMutating} error={actionError} onCancel={() => { setPendingAction(null); setActionError(""); }} onConfirm={confirmAction}>
            {pendingAction.action === "separate" && <label className="mt-4 block text-sm" htmlFor="separation-action-date">Separation date
              <input id="separation-action-date" type="date" required min={pendingAction.employee.service_date || undefined} value={separationDate}
                className="mt-1 block w-full rounded-lg border px-3 py-2" disabled={isMutating} onChange={(event) => setSeparationDate(event.target.value)} />
            </label>}
          </HrConfirmDialog>
        )}
      </div>
    </main>
  );
}
