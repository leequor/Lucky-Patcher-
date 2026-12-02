"use client";

import { useState } from "react";
import { validateEmployeeInput } from "../lib/employee-validation.mjs";

function getValues(employee) {
  return employee
    ? {
        name: employee.name || "",
        email: employee.email || "",
        role: employee.role || "user",
        serviceDate: employee.service_date || "",
        separationDate: employee.separation_date || "",
        password: "",
      }
    : { name: "", email: "", role: "user", serviceDate: "", separationDate: "", password: "" };
}

export default function EmployeeForm({
  accessToken,
  employee,
  mode,
  onAuthExpired,
  onCancel,
  onSuccess,
}) {
  const [values, setValues] = useState(() => getValues(employee));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  function updateField(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
    setFormError("");
  }

  async function submitForm(event) {
    event.preventDefault();
    setErrors({});
    setFormError("");

    const isEditing = mode === "edit";
    const validation = validateEmployeeInput(values, { editing: isEditing });
    if (validation.errors) {
      setErrors(validation.errors);
      return;
    }

    setIsSubmitting(true);
    const endpoint = isEditing
      ? `/api/employees/${encodeURIComponent(employee.id)}`
      : "/api/employees";

    try {
      const response = await fetch(endpoint, {
        method: isEditing ? "PATCH" : "POST",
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
      if (response.status === 403) {
        setFormError(result.error || "You do not have permission to save this employee.");
        return;
      }
      if (response.status === 409 || response.status === 422) {
        setErrors(result.errors || {});
        setFormError(result.errors ? "" : result.error);
        return;
      }
      if (!response.ok) {
        setFormError(result.error || "Employee could not be saved.");
        return;
      }

      onSuccess(isEditing ? "Employee updated." : "Employee added.");
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass =
    "mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

  return (
    <section className="mb-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-900">
        {mode === "edit" ? "Edit employee" : "Add employee"}
      </h2>
      <form className="mt-5 grid gap-4 sm:grid-cols-2" noValidate onSubmit={submitForm}>
        <div>
          <label className="text-sm font-medium text-slate-700" htmlFor="employee-name">
            Name <span aria-hidden="true">*</span>
          </label>
          <input
            aria-invalid={Boolean(errors.name)}
            className={inputClass}
            id="employee-name"
            maxLength={100}
            name="name"
            onChange={updateField}
            required
            value={values.name}
          />
          {errors.name && <p className="mt-1 text-sm text-rose-700">{errors.name}</p>}
        </div>
        <div>
          <label className="text-sm font-medium text-slate-700" htmlFor="employee-email">
            Email <span aria-hidden="true">*</span>
          </label>
          <input
            aria-invalid={Boolean(errors.email)}
            className={inputClass}
            id="employee-email"
            maxLength={254}
            name="email"
            onChange={updateField}
            required
            type="email"
            value={values.email}
          />
          {errors.email && <p className="mt-1 text-sm text-rose-700">{errors.email}</p>}
        </div>
        <div>
          <label className="text-sm font-medium text-slate-700" htmlFor="employee-role">
            Role <span aria-hidden="true">*</span>
          </label>
          <select
            aria-invalid={Boolean(errors.role)}
            className={inputClass}
            id="employee-role"
            name="role"
            onChange={updateField}
            value={values.role}
          >
            <option value="user">User</option>
            <option value="admin">Admin</option>
            <option value="superadmin">Superadmin</option>
          </select>
          {errors.role && <p className="mt-1 text-sm text-rose-700">{errors.role}</p>}
        </div>
        <div>
          <label className="text-sm font-medium text-slate-700" htmlFor="employee-service-date">
            Service date
          </label>
          <input
            aria-invalid={Boolean(errors.serviceDate)}
            className={inputClass}
            id="employee-service-date"
            name="serviceDate"
            onChange={updateField}
            type="date"
            value={values.serviceDate}
          />
          {errors.serviceDate && (
            <p className="mt-1 text-sm text-rose-700">{errors.serviceDate}</p>
          )}
        </div>
        <div>
          <label className="text-sm font-medium text-slate-700" htmlFor="employee-separation-date">
            Separation date
          </label>
          <input
            aria-invalid={Boolean(errors.separationDate)}
            className={inputClass}
            id="employee-separation-date"
            name="separationDate"
            onChange={updateField}
            type="date"
            value={values.separationDate}
          />
          {errors.separationDate && (
            <p className="mt-1 text-sm text-rose-700">{errors.separationDate}</p>
          )}
        </div>
        {mode !== "edit" && (
          <div>
            <label className="text-sm font-medium text-slate-700" htmlFor="employee-password">
              Password <span aria-hidden="true">*</span>
            </label>
            <input
              aria-invalid={Boolean(errors.password)}
              className={inputClass}
              id="employee-password"
              minLength={6}
              name="password"
              onChange={updateField}
              required
              type="password"
              value={values.password}
            />
            {errors.password && (
              <p className="mt-1 text-sm text-rose-700">{errors.password}</p>
            )}
          </div>
        )}
        {formError && (
          <p className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:col-span-2" role="alert">
            {formError}
          </p>
        )}
        <div className="flex justify-end gap-3 sm:col-span-2">
          <button
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700"
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
          <button
            className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Saving..." : mode === "edit" ? "Save changes" : "Add employee"}
          </button>
        </div>
      </form>
    </section>
  );
}
