"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { EMPLOYEE_PAGE_SIZE } from "../lib/employee-query.mjs";
import EmployeeForm from "./employee-form";
import { getSupabaseClient } from "./supabase-client";

export default function EmployeeList() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [roleInput, setRoleInput] = useState("all");
  const [filters, setFilters] = useState({ search: "", role: "all" });
  const [page, setPage] = useState(1);
  const [employees, setEmployees] = useState([]);
  const [total, setTotal] = useState(0);
  const [canView, setCanView] = useState(null);
  const [rights, setRights] = useState(null);
  const [activeForm, setActiveForm] = useState(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState({ kind: "loading", message: "" });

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
      role: filters.role,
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
    setFilters({ search: searchInput.trim(), role: roleInput });
  }

  if (state.kind === "forbidden") {
    return (
      <main className="mx-auto max-w-5xl px-5 py-10">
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
    <main className="min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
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
          <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {notice}
          </p>
        )}

        {activeForm && (
          <EmployeeForm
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
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Search employees"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              <select
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={roleInput}
                onChange={(event) => setRoleInput(event.target.value)}
              >
                <option value="all">All roles</option>
                <option value="superadmin">Superadmin</option>
                <option value="admin">Admin</option>
                <option value="user">User</option>
              </select>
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
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Email</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Joined</th>
                        {rights?.edit && <th className="px-4 py-3 text-right">Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {employees.map((employee) => (
                        <tr className="border-t border-slate-100" key={employee.id}>
                          <td className="px-4 py-3 font-semibold">{employee.name || "-"}</td>
                          <td className="px-4 py-3">{employee.email || "-"}</td>
                          <td className="px-4 py-3 capitalize">{employee.role}</td>
                          <td className="px-4 py-3 text-slate-600">
                            {employee.created_at
                              ? new Date(employee.created_at).toLocaleDateString()
                              : "-"}
                          </td>
                          {rights?.edit && (
                            <td className="px-4 py-3 text-right">
                              <button
                                className="text-sm font-semibold text-indigo-700"
                                onClick={() => setActiveForm({ mode: "edit", employee })}
                                type="button"
                              >
                                Edit
                              </button>
                            </td>
                          )}
                        </tr>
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
      </div>
    </main>
  );
}
