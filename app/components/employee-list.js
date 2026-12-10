"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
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
      try {
        const response = await fetch(`/api/employees?${params}`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        });
        const result = await response.json();
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error(result.error || "Employees could not be loaded.");
        setEmployees(result.employees);
        setTotal(result.total);
        setIsAdmin(result.isAdmin === true);
        setState({ kind: "ready", message: "" });
      } catch (error) {
        if (error.name !== "AbortError") {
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
      setNotice(isEmployment ? (pendingAction.action === "separate" ? "Employment separation saved." : "Employment reinstated.") : isRestore ? "Employee restored; separation date preserved." : "Employee moved to deleted records; employment dates preserved.");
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
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
          {state.message}
        </p>
        <Link className="mt-4 inline-block text-sm font-semibold text-indigo-700" href="/">
          Back to dashboard
        </Link>
      </main>
    );
  }

  const pageCount = Math.max(1, Math.ceil(total / EMPLOYEE_PAGE_SIZE));

  return (
    <main className="erp-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-5xl">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
              Human resources
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Employees</h1>
          </div>
          <Link className="text-sm font-semibold text-indigo-700" href="/">Dashboard</Link>
        </div>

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

        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <form className="flex flex-wrap gap-2" onSubmit={submitFilters}>
              <input
                aria-label="Search employees"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Search employees"
                value={searchInput}
                onChange={(event) => {
                  const search = event.target.value;
                  setSearchInput(search); setPage(1);
                  setFilters((current) => ({ ...current, search }));
                }}
              />
              {isAdmin && <select
                aria-label="Filter employee records by deletion status"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={statusInput}
                onChange={(event) => setStatusInput(event.target.value)}
              >
                <option value="active">Not deleted</option>
                <option value="deleted">Deleted</option>
                <option value="all">All records</option>
              </select>}
              <button
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
                type="submit"
              >
                Search
              </button>
            </form>
            {rights?.add && (
              <button
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
                onClick={() => setActiveForm({ mode: "add", employee: null })}
                type="button"
              >
                Add employee
              </button>
            )}
          </div>

          {state.kind === "loading" && <p className="p-6 text-sm text-slate-600">Loading employees...</p>}
          {state.kind === "error" && <p className="p-6 text-sm text-rose-700">{state.message}</p>}
          {state.kind === "ready" && (
            <>
              {employees.length === 0 ? (
                <p className="p-6 text-sm text-slate-600">No employees found.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Employee no.</th>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Gender / birth date</th>
                        <th className="px-4 py-3">Hire date</th>
                        <th className="px-4 py-3">Separation date</th>
                        <th className="px-4 py-3">Employment</th>
                        <th className="px-4 py-3">Current job / department</th>
                        {isAdmin && <><th className="px-4 py-3">Record status</th><th className="px-4 py-3">Stamp</th></>}
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {employees.map((employee) => (
                        <Fragment key={employee.id}>
                        <tr className={`border-t border-slate-100${employee.is_deleted ? " bg-slate-100" : ""}`}>
                          <td className="px-4 py-3 font-semibold">{employee.empno}</td>
                          <td className="px-4 py-3">{employee.name || "-"}</td>
                          <td className="px-4 py-3">{employee.gender} / {employee.birthdate || "—"}</td>
                          <td className="px-4 py-3 text-slate-600">
                            {employee.service_date || "-"}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {employee.separation_date || "-"}
                          </td>
                          <td className="px-4 py-3 capitalize">{employee.employment_status}</td>
                          <td className="px-4 py-3">{employee.current_job ? `${employee.current_job.jobtitle || employee.current_job.jobcode} / ${employee.current_job.deptname || employee.current_job.deptcode || "No department"}` : "—"}</td>
                          {isAdmin && <><td className="px-4 py-3">{employee.is_deleted ? "Deleted" : "Active"}</td><td className="px-4 py-3">{employee.stamp || "—"}</td></>}
                          <td className="px-4 py-3 text-right">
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
                                     className="mr-3 text-sm font-semibold text-slate-700"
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
                                  <button className="mr-3 text-sm font-semibold text-slate-700" type="button"
                                    onClick={() => { setActionError(""); setSeparationDate(""); setPendingAction({ action: employee.separation_date ? "reinstate" : "separate", employee }); }}>
                                    {employee.separation_date ? "Reinstate" : "Separate"}
                                  </button>
                                )}
                                {rights?.edit && (
                              <button
                                className="text-sm font-semibold text-indigo-700"
                                onClick={() => setActiveForm({ mode: "edit", employee })}
                                type="button"
                              >
                                Edit
                              </button>
                                )}
                                {rights?.delete && (
                                  <button
                                    className="ml-3 text-sm font-semibold text-rose-700"
                                    onClick={() => setPendingAction({ action: "delete", employee })}
                                    type="button"
                                  >
                                    Delete
                                  </button>
                                )}
                              </>
                            )}
                          </td>
                        </tr>
                        {expandedEmployee === employee.id && (
                          <tr className="border-t border-slate-100">
                            <td id={`employee-profile-${employee.id}`} className="p-4" colSpan={isAdmin ? 10 : 8}>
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
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
                <span>{total} employee(s)</span>
                <div className="flex gap-2">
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
          <HrConfirmDialog title={`${pendingAction.action[0].toUpperCase() + pendingAction.action.slice(1)} employee?`}
            description={`${pendingAction.employee.name || pendingAction.employee.email}. ${["delete", "restore"].includes(pendingAction.action) ? "Employment dates are preserved." : "This changes employment only."}`}
            action={pendingAction.action} busy={isMutating} error={actionError} onCancel={() => { setPendingAction(null); setActionError(""); }} onConfirm={confirmAction}>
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
