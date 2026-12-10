"use client";

import { useState } from "react";
import { validateEmployeeInput } from "../lib/employee-validation.mjs";

export default function EmployeeForm({ accessToken, employee, mode, onAuthExpired, onCancel, onSuccess }) {
  const [values, setValues] = useState(() => ({
    empno: employee?.empno || "", firstname: employee?.firstname || "", lastname: employee?.lastname || "",
    birthdate: employee?.birthdate || "", gender: employee?.gender || "",
    hiredate: employee?.hiredate || "", sepdate: employee?.sepdate || "",
  }));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const editing = mode === "edit";

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const validation = validateEmployeeInput(values, { editing });
    setErrors(validation.errors || {});
    setFormError("");
    if (validation.errors) return;
    setBusy(true);
    try {
      const response = await fetch(editing ? `/api/employees/${encodeURIComponent(employee.id)}` : "/api/employees", {
        method: editing ? "PATCH" : "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(validation.value),
      });
      const result = await response.json();
      if (response.status === 401) { onAuthExpired(); return; }
      if (!response.ok) { setErrors(result.errors || {}); setFormError(result.error || "Employee could not be saved."); return; }
      onSuccess(editing ? "Employee updated." : "Employee added.");
    } catch { setFormError("Employee could not be saved. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  const inputClass = "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 focus:ring-2 focus:ring-indigo-500";
  return (
    <section className="mb-5 rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="employee-form-title">
      <h2 id="employee-form-title" className="text-lg font-semibold">{editing ? "Edit employee" : "Add employee"}</h2>
      <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate aria-busy={busy}>
        {[
          ["empno", "Employee number", "text", 20, true],
          ["firstname", "First name", "text", 100, true],
          ["lastname", "Last name", "text", 100, true],
          ["birthdate", "Birth date", "date", undefined, true],
          ["hiredate", "Hire date", "date", undefined, true],
          ...(!editing ? [["sepdate", "Separation date (optional)", "date"]] : []),
        ].map(([key, label, type, maxLength, required]) => (
          <label key={key} htmlFor={`employee-${key}`} className="text-sm font-medium">
            {label}{required ? " *" : ""}
            <input id={`employee-${key}`} name={key} type={type} maxLength={maxLength} required={required}
              readOnly={editing && key === "empno"} value={values[key]} disabled={busy} className={inputClass}
              aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `employee-${key}-error` : undefined}
              onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />
            {errors[key] && <span id={`employee-${key}-error`} className="mt-1 block text-rose-700">{errors[key]}</span>}
          </label>
        ))}
        <label htmlFor="employee-gender" className="text-sm font-medium">Gender
          <select id="employee-gender" className={inputClass} value={values.gender} disabled={busy} aria-invalid={Boolean(errors.gender)}
            onChange={(event) => setValues((current) => ({ ...current, gender: event.target.value }))}>
            <option value="">Choose gender</option><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option>
          </select>
          {errors.gender && <span className="text-rose-700">{errors.gender}</span>}
        </label>
        {editing && <p className="text-sm text-slate-600">Separation date: {values.sepdate || "None"}. Use Separate or Reinstate in the employee list.</p>}
        {formError && <p className="text-sm text-rose-700 sm:col-span-2" role="alert">{formError}</p>}
        <div className="flex justify-end gap-3 sm:col-span-2">
          <button className="rounded-lg border px-4 py-2" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-60" type="submit" disabled={busy}>{busy ? "Saving..." : "Save employee"}</button>
        </div>
      </form>
    </section>
  );
}
