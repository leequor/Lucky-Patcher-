"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SALE_PAGE_SIZE } from "../lib/sale-query.mjs";
import { validateSaleInput } from "../lib/sale-validation.mjs";
import { getSupabaseClient } from "./supabase-client";

const EMPTY_SALE = {
  customerCode: "",
  salespersonId: "",
  saleDate: new Date().toISOString().slice(0, 10),
};

export default function SaleList() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [rights, setRights] = useState(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [sales, setSales] = useState([]);
  const [total, setTotal] = useState(0);
  const [customers, setCustomers] = useState([]);
  const [salespersons, setSalespersons] = useState([]);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formValues, setFormValues] = useState(EMPTY_SALE);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [state, setState] = useState({ kind: "loading", message: "" });

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();
    if (!supabase) {
      setState({ kind: "error", message: "Sales access is not configured." });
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

    fetch("/api/sales/access", {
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
        if (!response.ok) throw new Error(result.error || "Sales access could not be checked.");
        setRights({
          view: result.canViewSales,
          add: result.canAddSales,
        });
        if (!result.canViewSales) {
          setState({ kind: "forbidden", message: "You do not have the Sales view right." });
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
    let active = true;

    Promise.all([
      fetch(`/api/sales?search=${encodeURIComponent(search)}&page=${page}&pageSize=${SALE_PAGE_SIZE}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
      fetch("/api/sales/options", {
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    ])
      .then(async ([salesResponse, optionsResponse]) => {
        const salesResult = await salesResponse.json();
        const optionsResult = await optionsResponse.json();
        if (!active) return;
        if (salesResponse.status === 401 || optionsResponse.status === 401) {
          router.replace("/login");
          return;
        }
        if (!salesResponse.ok) throw new Error(salesResult.error || "Sales could not be loaded.");
        if (!optionsResponse.ok) throw new Error(optionsResult.error || "Sales options could not be loaded.");
        setSales(salesResult.sales);
        setTotal(salesResult.total);
        setCustomers(optionsResult.customers);
        setSalespersons(optionsResult.salespersons);
        setState({ kind: "ready", message: "" });
      })
      .catch((error) => {
        if (active) setState({ kind: "error", message: error.message });
      });

    return () => {
      active = false;
    };
  }, [accessToken, page, reloadKey, rights?.view, router, search]);

  function applySearch(event) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  async function submitSale(event) {
    event.preventDefault();
    setErrors({});
    setFormError("");
    setNotice("");

    const validation = validateSaleInput(formValues);
    if (validation.errors) {
      setErrors(validation.errors);
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/sales", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(validation.value),
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (response.status === 422 || response.status === 409) {
        setErrors(result.errors || {});
        setFormError(result.errors ? "" : result.error);
        return;
      }
      if (!response.ok) {
        throw new Error(result.error || "Sale could not be created.");
      }

      setFormValues(EMPTY_SALE);
      setIsFormOpen(false);
      setNotice(`Sale ${result.sale.transactionNumber} created.`);
      setReloadKey((current) => current + 1);
    } catch (error) {
      setFormError(error.message || "Sale could not be created.");
    } finally {
      setIsSubmitting(false);
    }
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

  const pageCount = Math.max(1, Math.ceil(total / SALE_PAGE_SIZE));
  const inputClass =
    "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900";

  return (
    <main className="min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-5xl">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Transactions</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Sales</h1>
          </div>
          <Link className="text-sm font-semibold text-indigo-700" href="/">Dashboard</Link>
        </div>

        {notice && (
          <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
            {notice}
          </p>
        )}

        {rights?.add && (
          <div className="mb-4 flex justify-end">
            <button
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
              onClick={() => {
                setNotice("");
                setFormError("");
                setErrors({});
                setFormValues(EMPTY_SALE);
                setIsFormOpen(true);
              }}
              type="button"
            >
              New Sale
            </button>
          </div>
        )}

        {isFormOpen && (
          <section className="mb-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">New Sale</h2>
            <form className="mt-4 grid gap-4 sm:grid-cols-3" noValidate onSubmit={submitSale}>
              <label className="text-sm font-medium text-slate-700">
                Customer
                <select
                  className={inputClass}
                  name="customerCode"
                  onChange={(event) =>
                    setFormValues((current) => ({ ...current, customerCode: event.target.value }))
                  }
                  value={formValues.customerCode}
                >
                  <option value="">Select customer</option>
                  {customers.map((customer) => (
                    <option key={customer.code} value={customer.code}>
                      {customer.code} - {customer.name}
                    </option>
                  ))}
                </select>
                {errors.customerCode && (
                  <span className="mt-1 block text-sm text-rose-700">{errors.customerCode}</span>
                )}
              </label>

              <label className="text-sm font-medium text-slate-700">
                Salesperson
                <select
                  className={inputClass}
                  name="salespersonId"
                  onChange={(event) =>
                    setFormValues((current) => ({ ...current, salespersonId: event.target.value }))
                  }
                  value={formValues.salespersonId}
                >
                  <option value="">Select salesperson</option>
                  {salespersons.map((salesperson) => (
                    <option key={salesperson.id} value={salesperson.id}>
                      {salesperson.name}
                    </option>
                  ))}
                </select>
                {errors.salespersonId && (
                  <span className="mt-1 block text-sm text-rose-700">{errors.salespersonId}</span>
                )}
              </label>

              <label className="text-sm font-medium text-slate-700">
                Sale date
                <input
                  className={inputClass}
                  name="saleDate"
                  type="date"
                  onChange={(event) =>
                    setFormValues((current) => ({ ...current, saleDate: event.target.value }))
                  }
                  value={formValues.saleDate}
                />
                {errors.saleDate && (
                  <span className="mt-1 block text-sm text-rose-700">{errors.saleDate}</span>
                )}
              </label>

              {formError && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:col-span-3" role="alert">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-3 sm:col-span-3">
                <button
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"
                  onClick={() => setIsFormOpen(false)}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                  disabled={isSubmitting}
                  type="submit"
                >
                  {isSubmitting ? "Saving..." : "Create Sale"}
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-4">
            <form className="flex gap-2" onSubmit={applySearch}>
              <input
                className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Search transaction or customer code"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              <button className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold" type="submit">
                Search
              </button>
            </form>
          </div>

          {state.kind === "loading" && (
            <p className="p-6 text-sm text-slate-600">Loading sales...</p>
          )}
          {state.kind === "error" && (
            <p className="p-6 text-sm text-rose-700">{state.message}</p>
          )}
          {state.kind === "ready" && (
            <>
              {sales.length === 0 ? (
                <p className="p-6 text-sm text-slate-600">No sales found.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Transaction</th>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Salesperson</th>
                        <th className="px-4 py-3">Sale date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sales.map((sale) => (
                        <tr className="border-t border-slate-100" key={sale.id}>
                          <td className="px-4 py-3 font-semibold">{sale.transactionNumber}</td>
                          <td className="px-4 py-3">{sale.customerName || sale.customerCode}</td>
                          <td className="px-4 py-3">{sale.salespersonName || sale.salespersonId}</td>
                          <td className="px-4 py-3">{sale.saleDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
                <span>{total} sale(s)</span>
                <div className="flex gap-3">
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
