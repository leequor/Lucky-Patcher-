"use client";

import { useEffect, useState } from "react";
import { validateEmployeeJobHistoryInput } from "../lib/employee-job-history-validation.mjs";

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

  useEffect(() => {
    const controller = new AbortController();

    async function loadHistory() {
      setIsLoading(true);
      setLoadError("");
      try {
        const response = await fetch(
          `/api/employees/${encodeURIComponent(employee.id)}/history`,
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
  }, [accessToken, employee.id, onAuthExpired, reloadKey]);

  useEffect(() => {
    if (!isFormOpen) return;
    Promise.all([
      fetch("/api/jobs?status=active&page=1&pageSize=100", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }).then((response) => response.json()),
      fetch("/api/departments?status=active&page=1&pageSize=100", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }).then((response) => response.json()),
    ]).then(([jobResult, departmentResult]) => {
      setJobs(jobResult.jobs || []);
      setDepartments(departmentResult.departments || []);
    }).catch(() => {
      setFormError("Jobs and departments could not be loaded.");
    });
  }, [accessToken, isFormOpen]);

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

    const validation = validateEmployeeJobHistoryInput(formValues);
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
    } catch (error) {
      setFormError(error.message || "Job history could not be saved.");
    } finally {
      setIsMutating(false);
    }
  }

  async function deleteHistory() {
    if (!pendingDelete) return;
    setIsMutating(true);
    try {
      const response = await fetch(
        `/api/employees/${encodeURIComponent(employee.id)}/history/${encodeURIComponent(pendingDelete.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Job history could not be deleted.");
      setPendingDelete(null);
      setNotice("Job history deleted.");
      setReloadKey((current) => current + 1);
    } catch (error) {
      setFormError(error.message || "Job history could not be deleted.");
    } finally {
      setIsMutating(false);
    }
  }

  const inputClass =
    "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

  return (
    <section className="space-y-4 rounded-lg bg-slate-50 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900">Job history</h3>
          <p className="text-sm text-slate-600">
            Promotions and transfers with effective dates and salary.
          </p>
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
              value={formValues.effectiveDate}
            />
            {errors.effectiveDate && <span className="mt-1 block text-sm text-rose-700">{errors.effectiveDate}</span>}
          </label>
          <label className="text-sm font-medium text-slate-700" htmlFor="history-job">
            Job
            <select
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
              className={inputClass}
              id="history-department"
              name="departmentCode"
              onChange={(event) => setFormValues((current) => ({ ...current, departmentCode: event.target.value }))}
              value={formValues.departmentCode}
            >
              <option value="">No department</option>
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
              <option value="promotion">Promotion</option>
              <option value="transfer">Transfer</option>
              <option value="initial">Initial assignment</option>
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
              disabled={isMutating}
              type="submit"
            >
              {isMutating ? "Saving..." : editing ? "Save" : "Add"}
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
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:col-span-3" role="alert">
              {formError}
            </p>
          )}
        </form>
      )}

      {pendingDelete && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
          <p className="text-sm text-rose-900">
            Delete the job history row effective {pendingDelete.effectiveDate}?
          </p>
          <div className="flex gap-2">
            <button
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              disabled={isMutating}
              onClick={() => setPendingDelete(null)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="rounded-lg bg-rose-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={isMutating}
              onClick={deleteHistory}
              type="button"
            >
              {isMutating ? "Deleting..." : "Delete"}
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Effective date</th>
              <th className="px-4 py-3">Job</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3 text-right">Salary</th>
              {(rights?.historyEdit || rights?.historyDelete) && <th className="px-4 py-3">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr><td className="px-4 py-4 text-slate-600" colSpan="6">Loading job history...</td></tr>
            ) : history.length === 0 ? (
              <tr><td className="px-4 py-4 text-slate-600" colSpan="6">No job history found.</td></tr>
            ) : history.map((row) => (
              <tr key={row.id}>
                <td className="px-4 py-3">{row.effectiveDate}</td>
                <td className="px-4 py-3">{row.jobTitle || row.jobCode}</td>
                <td className="px-4 py-3">{row.departmentName || row.departmentCode || "-"}</td>
                <td className="px-4 py-3 capitalize">{row.action}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {Number(row.salary).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
                {(rights?.historyEdit || rights?.historyDelete) && (
                  <td className="px-4 py-3">
                    <div className="flex gap-3">
                      {rights.historyEdit && (
                        <button className="font-medium text-indigo-700" onClick={() => startEdit(row)} type="button">Edit</button>
                      )}
                      {rights.historyDelete && (
                        <button className="font-medium text-rose-700" onClick={() => setPendingDelete(row)} type="button">Delete</button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
