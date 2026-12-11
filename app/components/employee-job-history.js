"use client";

import { useEffect, useState } from "react";
import { formatStamp } from "../lib/business-time.mjs";
import { validateEmployeeJobHistoryInput } from "../lib/employee-job-history-validation.mjs";
import HrConfirmDialog from "./hr-confirm-dialog";

const EMPTY_HISTORY = {
  effectiveDate: "",
  jobCode: "",
  departmentCode: "",
  action: "promotion",
  salary: "",
};

export default function EmployeeJobHistory({
  accessToken,
  employee,
  rights,
  onAuthExpired,
  onChanged,
}) {
  const [history, setHistory] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [formValues, setFormValues] = useState(EMPTY_HISTORY);
  const [editing, setEditing] = useState(null);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [status, setStatus] = useState("active");
  const [sourceDate, setSourceDate] = useState("");

  useEffect(() => {
    if (!rights?.historyView) { setIsLoading(false); return; }
    const controller = new AbortController();

    async function loadHistory() {
      setIsLoading(true);
      setLoadError("");
      try {
        const response = await fetch(
          `/api/employees/${encodeURIComponent(employee.id)}/history?status=${status}`,
          {
            cache: "no-store",
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: controller.signal,
          },
        );
        const result = await response.json();
        if (response.status === 401) {
          onAuthExpired();
          return;
        }
        if (!response.ok) throw new Error(result.error || "Job history could not be loaded.");
        setHistory(result.history);
        setIsAdmin(result.isAdmin === true);
        setSourceDate(result.sourceDate || "");
      } catch (error) {
        if (error.name !== "AbortError") {
          setLoadError(error.message || "Job history could not be loaded.");
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    loadHistory();
    return () => controller.abort();
  }, [accessToken, employee.id, onAuthExpired, reloadKey, rights?.historyView, status]);

  useEffect(() => {
    if (!isFormOpen) return;
    const controller = new AbortController();
    setOptionsLoading(true);
    fetch(`/api/employees/${encodeURIComponent(employee.id)}/history?options=1`, {
      headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json();
      if (response.status === 401) { onAuthExpired(); return; }
      if (!response.ok) throw new Error(result.error || "Jobs and departments could not be loaded.");
      setJobs(result.jobs || []); setDepartments(result.departments || []);
    }).catch((error) => { if (error.name !== "AbortError") setFormError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setOptionsLoading(false); });
    return () => controller.abort();
  }, [accessToken, employee.id, isFormOpen, onAuthExpired]);

  function startAdd() {
    setEditing(null);
    setFormValues(EMPTY_HISTORY);
    setErrors({});
    setFormError("");
    setNotice("");
    setIsFormOpen(true);
  }

  function startEdit(row) {
    setEditing(row);
    setFormValues({
      effectiveDate: row.effectiveDate,
      jobCode: row.jobCode,
      departmentCode: row.departmentCode || "",
      action: row.action,
      salary: String(row.salary),
    });
    setErrors({});
    setFormError("");
    setNotice("");
    setIsFormOpen(true);
  }

  async function submitHistory(event) {
    event.preventDefault();
    setErrors({});
    setFormError("");
    setNotice("");

    if (isMutating || optionsLoading) return;
    const validation = validateEmployeeJobHistoryInput(formValues, employee, { allowLegacy: editing?.action === "legacy" });
    if (validation.errors) {
      setErrors(validation.errors);
      return;
    }

    setIsMutating(true);
    const endpoint = editing
      ? `/api/employees/${encodeURIComponent(employee.id)}/history/${encodeURIComponent(editing.id)}`
      : `/api/employees/${encodeURIComponent(employee.id)}/history`;

    try {
      const response = await fetch(endpoint, {
        method: editing ? "PATCH" : "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(validation.value),
      });
      const result = await response.json();
      if (response.status === 401) {
        onAuthExpired();
        return;
      }
      if (response.status === 409 || response.status === 422) {
        setErrors(result.errors || {});
        setFormError(result.errors ? "" : result.error);
        return;
      }
      if (!response.ok) throw new Error(result.error || "Job history could not be saved.");

      setEditing(null);
      setFormValues(EMPTY_HISTORY);
      setIsFormOpen(false);
      setNotice(editing ? "Job history updated." : "Job history added.");
      setReloadKey((current) => current + 1);
      onChanged?.();
    } catch (error) {
      setFormError(error.message || "Job history could not be saved.");
    } finally {
      setIsMutating(false);
    }
  }

  async function deleteHistory() {
    if (!pendingDelete || isMutating) return;
    setDeleteError("");
    setIsMutating(true);
    try {
      const response = await fetch(
        `/api/employees/${encodeURIComponent(employee.id)}/history/${encodeURIComponent(pendingDelete.id)}${pendingDelete.is_deleted ? "/restore" : ""}`,
        {
          method: pendingDelete.is_deleted ? "POST" : "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      const result = await response.json();
      if (response.status === 401) { onAuthExpired(); return; }
      if (!response.ok) throw new Error(result.error || "Job history could not be deleted.");
      setPendingDelete(null);
      setNotice(pendingDelete.is_deleted ? "Job history restored." : "Job history deleted.");
      setReloadKey((current) => current + 1);
      onChanged?.();
    } catch (error) {
      setDeleteError(error.message || "Job history could not be deleted.");
    } finally {
      setIsMutating(false);
    }
  }

  const inputClass =
    "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";
  const canChangeHistory = rights?.historyEdit || rights?.historyDelete || rights?.historyRestore;
  const historyColumnCount = 6 + (isAdmin ? 2 : 0) + (canChangeHistory ? 1 : 0);

  return (
    <section className="space-y-4 rounded-lg bg-slate-50 p-4 sm:p-5">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="font-semibold text-slate-900">{employee.name || "Employee"} · {employee.empno || employee.id}</h3>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">Hire date</dt><dd>{employee.service_date || "—"}</dd></div>
          <div><dt className="text-slate-500">Employment</dt><dd className="capitalize">{employee.employment_status || "Unavailable"}{employee.separation_date && ` · Separation ${employee.separation_date}`}</dd></div>
          <div className="sm:col-span-2" aria-label="Current assignment">
            <dt className="text-slate-500">Current assignment</dt>
            <dd>{employee.current_job ? <>{employee.current_job.jobtitle || employee.current_job.jobcode} · {employee.current_job.deptname || employee.current_job.deptcode || "No department"}<span className="block text-slate-500">Effective {employee.current_job.effective_date}</span></> : "No current assignment"}</dd>
          </div>
        </dl>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900">Job history</h3>
          <p className="text-sm text-slate-600">
            Promotions, transfers and salary changes. Future rows apply on their effective date.
          </p>
          {sourceDate && <p className="text-xs text-slate-500">Assignments as of {sourceDate}.</p>}
        </div>
        {rights?.historyAdd && !isFormOpen && (
          <button
            className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white"
            onClick={startAdd}
            type="button"
          >
            Add job history
          </button>
        )}
      </div>

      {isAdmin && <label className="block text-sm" htmlFor={`history-status-${employee.id}`}>History records
        <select id={`history-status-${employee.id}`} className="ml-2 rounded-lg border px-3 py-2" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="active">Active</option><option value="deleted">Deleted</option><option value="all">All</option>
        </select>
      </label>}

      {notice && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">
          {notice}
        </p>
      )}
      {loadError && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
          {loadError}
        </p>
      )}

      {isFormOpen && (
        <form className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-3" noValidate onSubmit={submitHistory}>
          <label className="text-sm font-medium text-slate-700" htmlFor="history-effective-date">
            Effective date
            <input
              className={inputClass}
              id="history-effective-date"
              name="effectiveDate"
              onChange={(event) => setFormValues((current) => ({ ...current, effectiveDate: event.target.value }))}
              type="date"
              min={employee.service_date || undefined}
              aria-invalid={Boolean(errors.effectiveDate)}
              value={formValues.effectiveDate}
            />
            {errors.effectiveDate && <span className="mt-1 block text-sm text-rose-700">{errors.effectiveDate}</span>}
          </label>
          <label className="text-sm font-medium text-slate-700" htmlFor="history-job">
            Job
            <select
              disabled={optionsLoading || isMutating}
              aria-invalid={Boolean(errors.jobCode)}
              className={inputClass}
              id="history-job"
              name="jobCode"
              onChange={(event) => setFormValues((current) => ({ ...current, jobCode: event.target.value }))}
              value={formValues.jobCode}
            >
              <option value="">Select a job</option>
              {jobs.map((job) => (
                <option key={job.id} value={job.code}>{job.code} - {job.title}</option>
              ))}
            </select>
            {errors.jobCode && <span className="mt-1 block text-sm text-rose-700">{errors.jobCode}</span>}
          </label>
          <label className="text-sm font-medium text-slate-700" htmlFor="history-department">
            Department
            <select
              disabled={optionsLoading || isMutating}
              aria-invalid={Boolean(errors.departmentCode)}
              className={inputClass}
              id="history-department"
              name="departmentCode"
              onChange={(event) => setFormValues((current) => ({ ...current, departmentCode: event.target.value }))}
              value={formValues.departmentCode}
            >
              <option value="">Select a department</option>
              {departments.map((department) => (
                <option key={department.id} value={department.code}>{department.code} - {department.name}</option>
              ))}
            </select>
            {errors.departmentCode && <span className="mt-1 block text-sm text-rose-700">{errors.departmentCode}</span>}
          </label>
          <label className="text-sm font-medium text-slate-700" htmlFor="history-action">
            Action
            <select
              className={inputClass}
              id="history-action"
              name="action"
              onChange={(event) => setFormValues((current) => ({ ...current, action: event.target.value }))}
              value={formValues.action}
            >
              {editing?.action === "legacy" && <option value="legacy">Unspecified (imported)</option>}
              <option value="promotion">Promotion</option>
              <option value="transfer">Transfer</option>
              <option value="initial">Initial assignment</option>
              <option value="salary">Salary change</option>
            </select>
            {errors.action && <span className="mt-1 block text-sm text-rose-700">{errors.action}</span>}
          </label>
          <label className="text-sm font-medium text-slate-700" htmlFor="history-salary">
            Salary
            <input
              className={inputClass}
              id="history-salary"
              inputMode="decimal"
              name="salary"
              onChange={(event) => setFormValues((current) => ({ ...current, salary: event.target.value }))}
              value={formValues.salary}
            />
            {errors.salary && <span className="mt-1 block text-sm text-rose-700">{errors.salary}</span>}
          </label>
          <div className="flex items-end gap-2">
            <button
              className="rounded-lg bg-indigo-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={isMutating || optionsLoading || jobs.length === 0 || departments.length === 0}
              type="submit"
            >
              {optionsLoading ? "Loading options..." : isMutating ? "Saving..." : editing ? "Save" : "Add"}
            </button>
            <button
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700"
              onClick={() => {
                setEditing(null);
                setFormValues(EMPTY_HISTORY);
                setIsFormOpen(false);
                setErrors({});
                setFormError("");
              }}
              type="button"
            >
              Cancel
            </button>
          </div>
          {formError && (
            <p className="col-span-full rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
              {formError}
            </p>
          )}
        </form>
      )}

      {pendingDelete && (
        <HrConfirmDialog title={pendingDelete.is_deleted ? "Restore job history?" : "Delete job history?"} description={`Row effective ${pendingDelete.effectiveDate}. Current job will be recalculated.`}
          action={pendingDelete.is_deleted ? "Restore" : "Delete"} busy={isMutating} error={deleteError} onCancel={() => { setPendingDelete(null); setDeleteError(""); }} onConfirm={deleteHistory} />
      )}

      {!rights?.historyView && <p className="text-sm text-slate-600">Salary and history require the independent job history view right.</p>}
      {rights?.historyView && <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Effective date</th>
              <th className="px-4 py-3" scope="col">Assignment</th>
              <th className="px-4 py-3">Job</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3 text-right">Salary</th>
              {isAdmin && <><th className="px-4 py-3">Status</th><th className="px-4 py-3">Stamp</th></>}
              {canChangeHistory && <th className="px-4 py-3">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
               <tr><td className="px-4 py-4 text-slate-600" colSpan={historyColumnCount}>Loading job history...</td></tr>
            ) : history.length === 0 ? (
               <tr><td className="px-4 py-4 text-slate-600" colSpan={historyColumnCount}>No job history found.</td></tr>
            ) : history.map((row) => (
              <tr key={row.id} className={row.is_deleted ? "bg-slate-100" : ""}>
                <td className="px-4 py-3">{row.effectiveDate}</td>
                <td className="px-4 py-3 capitalize">{row.assignmentState || "Unavailable"}</td>
                <td className="px-4 py-3">{row.jobTitle || row.jobCode}</td>
                <td className="px-4 py-3">{row.departmentName || row.departmentCode || "-"}</td>
                <td className="px-4 py-3 capitalize">{row.action === "legacy" ? "Unspecified (imported)" : row.action}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {Number(row.salary).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
                {isAdmin && <><td className="px-4 py-3">{row.is_deleted ? "Deleted" : "Active"}</td><td className="px-4 py-3">{formatStamp(row.stamp)}</td></>}
                {canChangeHistory && (
                  <td className="px-4 py-3">
                    <div className="flex gap-3">
                      {row.is_deleted && rights.historyRestore && <button className="font-medium text-emerald-700" onClick={() => { setDeleteError(""); setPendingDelete(row); }} type="button">Restore</button>}
                      {!row.is_deleted && rights.historyEdit && (
                        <button className="font-medium text-indigo-700" onClick={() => startEdit(row)} type="button">Edit</button>
                      )}
                      {!row.is_deleted && rights.historyDelete && (
                        <button className="font-medium text-rose-700" onClick={() => setPendingDelete(row)} type="button">Delete</button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </section>
  );
}
