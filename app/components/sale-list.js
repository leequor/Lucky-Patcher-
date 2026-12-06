"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { SALE_PAGE_SIZE } from "../lib/sale-query.mjs";
import { validateSaleDetailInput } from "../lib/sale-detail-validation.mjs";
import {
  SALE_PAYMENT_METHODS,
  validateSalePaymentInput,
} from "../lib/sale-payment-validation.mjs";
import { validateSaleInput } from "../lib/sale-validation.mjs";
import { getSupabaseClient } from "./supabase-client";

const EMPTY_SALE = {
  customerCode: "",
  salespersonId: "",
  saleDate: new Date().toISOString().slice(0, 10),
};

const EMPTY_DETAIL = {
  productCode: "",
  quantity: "1",
};

const EMPTY_PAYMENT = {
  paymentDate: new Date().toISOString().slice(0, 10),
  amount: "",
  method: "cash",
  reference: "",
};

export default function SaleList() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [rights, setRights] = useState(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusInput, setStatusInput] = useState("active");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [sales, setSales] = useState([]);
  const [total, setTotal] = useState(0);
  const [customers, setCustomers] = useState([]);
  const [salespersons, setSalespersons] = useState([]);
  const [products, setProducts] = useState([]);
  const [expandedSaleId, setExpandedSaleId] = useState("");
  const [details, setDetails] = useState([]);
  const [detailFormOpen, setDetailFormOpen] = useState(false);
  const [detailEditing, setDetailEditing] = useState(null);
  const [detailValues, setDetailValues] = useState(EMPTY_DETAIL);
  const [detailErrors, setDetailErrors] = useState({});
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailMutating, setDetailMutating] = useState(false);
  const [payments, setPayments] = useState([]);
  const [saleTotal, setSaleTotal] = useState("0.00");
  const [paidAmount, setPaidAmount] = useState("0.00");
  const [balanceAmount, setBalanceAmount] = useState("0.00");
  const [paymentFormOpen, setPaymentFormOpen] = useState(false);
  const [paymentValues, setPaymentValues] = useState(EMPTY_PAYMENT);
  const [paymentErrors, setPaymentErrors] = useState({});
  const [paymentError, setPaymentError] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentMutating, setPaymentMutating] = useState(false);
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
          delete: result.canDeleteSales,
          restore: result.canRestoreSales,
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
      fetch(`/api/sales?search=${encodeURIComponent(search)}&status=${encodeURIComponent(status)}&page=${page}&pageSize=${SALE_PAGE_SIZE}`, {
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
        setProducts(optionsResult.products || []);
        setState({ kind: "ready", message: "" });
      })
      .catch((error) => {
        if (active) setState({ kind: "error", message: error.message });
      });

    return () => {
      active = false;
    };
  }, [accessToken, page, reloadKey, rights?.view, router, search, status]);

  function applySearch(event) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
    setStatus(statusInput);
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

  async function toggleDetails(sale) {
    if (expandedSaleId === sale.id) {
      setExpandedSaleId("");
      setDetailFormOpen(false);
      return;
    }
    setExpandedSaleId(sale.id);
    setDetailFormOpen(false);
    setDetailEditing(null);
    setDetailValues(EMPTY_DETAIL);
    setDetailErrors({});
    setDetailError("");
    setPaymentFormOpen(false);
    setPaymentValues(EMPTY_PAYMENT);
    setPaymentErrors({});
    setPaymentError("");
    await loadDetails(sale.id, sale.isDeleted ? "deleted" : "active");
    await loadPayments(sale.id);
  }

  async function loadDetails(saleId, detailStatus = "active") {
    setDetailLoading(true);
    setDetailError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(saleId)}/details?status=${encodeURIComponent(detailStatus)}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Sale details could not be loaded.");
      setDetails(result.details);
    } catch (error) {
      setDetails([]);
      setDetailError(error.message || "Sale details could not be loaded.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function loadPayments(saleId) {
    setPaymentLoading(true);
    setPaymentError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(saleId)}/payments`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Payments could not be loaded.");
      setPayments(result.payments);
      setSaleTotal(result.total);
      setPaidAmount(result.paid);
      setBalanceAmount(result.balance);
    } catch (error) {
      setPayments([]);
      setSaleTotal("0.00");
      setPaidAmount("0.00");
      setBalanceAmount("0.00");
      setPaymentError(error.message || "Payments could not be loaded.");
    } finally {
      setPaymentLoading(false);
    }
  }

  function startAddPayment() {
    setPaymentValues({
      ...EMPTY_PAYMENT,
      paymentDate: sales.find((sale) => sale.id === expandedSaleId)?.saleDate || EMPTY_PAYMENT.paymentDate,
      amount: "",
    });
    setPaymentErrors({});
    setPaymentError("");
    setPaymentFormOpen(true);
  }

  async function submitPayment(event) {
    event.preventDefault();
    setPaymentErrors({});
    setPaymentError("");
    const validation = validateSalePaymentInput(paymentValues);
    if (validation.errors) {
      setPaymentErrors(validation.errors);
      return;
    }

    setPaymentMutating(true);
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(expandedSaleId)}/payments`, {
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
        setPaymentErrors(result.errors || {});
        setPaymentError(result.errors ? "" : result.error);
        return;
      }
      if (!response.ok) throw new Error(result.error || "Payment could not be recorded.");
      setPaymentFormOpen(false);
      setPaymentValues(EMPTY_PAYMENT);
      await loadPayments(expandedSaleId);
      setNotice("Sale payment recorded.");
    } catch (error) {
      setPaymentError(error.message || "Payment could not be recorded.");
    } finally {
      setPaymentMutating(false);
    }
  }

  function startAddDetail() {
    setDetailEditing(null);
    setDetailValues(EMPTY_DETAIL);
    setDetailErrors({});
    setDetailError("");
    setDetailFormOpen(true);
  }

  function startEditDetail(detail) {
    setDetailEditing(detail);
    setDetailValues({
      productCode: detail.productCode,
      quantity: String(detail.quantity),
    });
    setDetailErrors({});
    setDetailError("");
    setDetailFormOpen(true);
  }

  async function submitDetail(event) {
    event.preventDefault();
    setDetailErrors({});
    setDetailError("");
    const validation = validateSaleDetailInput(detailValues);
    if (validation.errors) {
      setDetailErrors(validation.errors);
      return;
    }

    setDetailMutating(true);
    const endpoint = detailEditing
      ? `/api/sales/${encodeURIComponent(expandedSaleId)}/details/${encodeURIComponent(detailEditing.id)}`
      : `/api/sales/${encodeURIComponent(expandedSaleId)}/details`;
    try {
      const response = await fetch(endpoint, {
        method: detailEditing ? "PATCH" : "POST",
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
        setDetailErrors(result.errors || {});
        setDetailError(result.errors ? "" : result.error);
        return;
      }
      if (!response.ok) throw new Error(result.error || "Line item could not be saved.");
      const wasEditing = Boolean(detailEditing);
      setDetailEditing(null);
      setDetailValues(EMPTY_DETAIL);
      setDetailFormOpen(false);
      await loadDetails(expandedSaleId, "active");
      setNotice(wasEditing ? "Sale line item updated." : "Sale line item added.");
    } catch (error) {
      setDetailError(error.message || "Line item could not be saved.");
    } finally {
      setDetailMutating(false);
    }
  }

  async function deleteSale(sale) {
    if (!window.confirm(`Move sale ${sale.transactionNumber} to deleted records?`)) return;
    setIsSubmitting(true);
    setFormError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(sale.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Sale could not be deleted.");
      setNotice("Sale moved to deleted records.");
      setReloadKey((current) => current + 1);
    } catch (error) {
      setFormError(error.message || "Sale could not be deleted.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function restoreSale(sale) {
    setIsSubmitting(true);
    setFormError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(sale.id)}/restore`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Sale could not be restored.");
      setNotice("Sale restored.");
      setReloadKey((current) => current + 1);
    } catch (error) {
      setFormError(error.message || "Sale could not be restored.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function restoreDetail(detail) {
    setDetailMutating(true);
    setDetailError("");
    try {
      const response = await fetch(
        `/api/sales/${encodeURIComponent(expandedSaleId)}/details/${encodeURIComponent(detail.id)}/restore`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Line item could not be restored.");
      await loadDetails(expandedSaleId, "deleted");
      setNotice("Sale line item restored.");
    } catch (error) {
      setDetailError(error.message || "Line item could not be restored.");
    } finally {
      setDetailMutating(false);
    }
  }

  async function deleteDetail(detail) {
    setDetailMutating(true);
    setDetailError("");
    try {
      const response = await fetch(
        `/api/sales/${encodeURIComponent(expandedSaleId)}/details/${encodeURIComponent(detail.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Line item could not be deleted.");
      await loadDetails(expandedSaleId, "active");
      setNotice("Sale line item deleted.");
    } catch (error) {
      setDetailError(error.message || "Line item could not be deleted.");
    } finally {
      setDetailMutating(false);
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
              <select
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                onChange={(event) => setStatusInput(event.target.value)}
                value={statusInput}
              >
                <option value="active">Active</option>
                <option value="deleted">Deleted</option>
                <option value="all">All</option>
              </select>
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
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Updated</th>
                        <th className="px-4 py-3">Details</th>
                        <th className="px-4 py-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sales.map((sale) => (
                        <Fragment key={sale.id}>
                          <tr className="border-t border-slate-100" key={sale.id}>
                            <td className="px-4 py-3 font-semibold">{sale.transactionNumber}</td>
                            <td className="px-4 py-3">{sale.customerName || sale.customerCode}</td>
                            <td className="px-4 py-3">{sale.salespersonName || sale.salespersonId}</td>
                            <td className="px-4 py-3">{sale.saleDate}</td>
                            <td className="px-4 py-3">{sale.isDeleted ? "Deleted" : "Active"}</td>
                            <td className="px-4 py-3">{sale.stamp ? new Date(sale.stamp).toLocaleString() : "-"}</td>
                            <td className="px-4 py-3">
                              <button
                                className="font-semibold text-indigo-700"
                                onClick={() => toggleDetails(sale)}
                                type="button"
                              >
                                {expandedSaleId === sale.id ? "Hide" : "View"}
                              </button>
                            </td>
                            <td className="px-4 py-3">
                              {!sale.isDeleted && rights?.delete && (
                                <button
                                  className="font-semibold text-rose-700"
                                  disabled={isSubmitting}
                                  onClick={() => deleteSale(sale)}
                                  type="button"
                                >
                                  Delete
                                </button>
                              )}
                              {sale.isDeleted && rights?.restore && (
                                <button
                                  className="font-semibold text-indigo-700"
                                  disabled={isSubmitting}
                                  onClick={() => restoreSale(sale)}
                                  type="button"
                                >
                                  Restore
                                </button>
                              )}
                            </td>
                          </tr>
                          {expandedSaleId === sale.id && (
                            <tr className="border-t border-slate-100 bg-slate-50" key={`${sale.id}-details`}>
                              <td className="p-4" colSpan={8}>
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div>
                                    <h3 className="font-semibold text-slate-900">Sale line items</h3>
                                    <p className="text-sm text-slate-600">Product, quantity, and sale-date price.</p>
                                  </div>
                                  {rights?.add && !sale.isDeleted && !detailFormOpen && (
                                    <button
                                      className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white"
                                      onClick={startAddDetail}
                                      type="button"
                                    >
                                      Add line item
                                    </button>
                                  )}
                                </div>

                                {detailError && (
                                  <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
                                    {detailError}
                                  </p>
                                )}

                                {detailFormOpen && !sale.isDeleted && (
                                  <form className="mt-4 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-3" noValidate onSubmit={submitDetail}>
                                    <label className="text-sm font-medium text-slate-700">
                                      Product
                                      <select
                                        className={inputClass}
                                        onChange={(event) => setDetailValues((current) => ({ ...current, productCode: event.target.value }))}
                                        value={detailValues.productCode}
                                      >
                                        <option value="">Select product</option>
                                        {products.map((product) => (
                                          <option key={product.code} value={product.code}>
                                            {product.code} - {product.description}
                                          </option>
                                        ))}
                                      </select>
                                      {detailErrors.productCode && (
                                        <span className="mt-1 block text-sm text-rose-700">{detailErrors.productCode}</span>
                                      )}
                                    </label>
                                    <label className="text-sm font-medium text-slate-700">
                                      Quantity
                                      <input
                                        className={inputClass}
                                        min="1"
                                        onChange={(event) => setDetailValues((current) => ({ ...current, quantity: event.target.value }))}
                                        type="number"
                                        value={detailValues.quantity}
                                      />
                                      {detailErrors.quantity && (
                                        <span className="mt-1 block text-sm text-rose-700">{detailErrors.quantity}</span>
                                      )}
                                    </label>
                                    <div className="flex items-end justify-end gap-2">
                                      <button
                                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
                                        onClick={() => setDetailFormOpen(false)}
                                        type="button"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                                        disabled={detailMutating}
                                        type="submit"
                                      >
                                        {detailMutating ? "Saving..." : detailEditing ? "Update item" : "Add item"}
                                      </button>
                                    </div>
                                  </form>
                                )}

                                {detailLoading ? (
                                  <p className="mt-4 text-sm text-slate-600">Loading line items...</p>
                                ) : details.length === 0 ? (
                                  <p className="mt-4 text-sm text-slate-600">No line items found.</p>
                                ) : (
                                  <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                    <table className="w-full text-left text-sm">
                                      <thead className="bg-slate-50 text-slate-600">
                                        <tr>
                                          <th className="px-3 py-2">Product</th>
                                          <th className="px-3 py-2">Quantity</th>
                                          <th className="px-3 py-2">Unit price</th>
                                          <th className="px-3 py-2">Line total</th>
                                          {(rights?.delete || rights?.restore) && <th className="px-3 py-2">Actions</th>}
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {details.map((detail) => (
                                          <tr className="border-t border-slate-100" key={detail.id}>
                                            <td className="px-3 py-2">{detail.productCode} - {detail.productDescription}</td>
                                            <td className="px-3 py-2">{detail.quantity}</td>
                                            <td className="px-3 py-2">{detail.unitPrice}</td>
                                            <td className="px-3 py-2">{detail.lineTotal}</td>
                                            {(rights?.delete || rights?.restore) && (
                                              <td className="px-3 py-2">
                                                {!detail.isDeleted && rights?.add && (
                                                  <button
                                                    className="mr-3 font-semibold text-indigo-700"
                                                    onClick={() => startEditDetail(detail)}
                                                    type="button"
                                                  >
                                                    Edit
                                                  </button>
                                                )}
                                                {!detail.isDeleted && rights?.delete && (
                                                  <button
                                                    className="font-semibold text-rose-700"
                                                    disabled={detailMutating}
                                                    onClick={() => deleteDetail(detail)}
                                                    type="button"
                                                  >
                                                    Delete
                                                  </button>
                                                )}
                                                {detail.isDeleted && rights?.restore && (
                                                  <button
                                                    className="font-semibold text-indigo-700"
                                                    disabled={detailMutating}
                                                    onClick={() => restoreDetail(detail)}
                                                    type="button"
                                                  >
                                                    Restore
                                                  </button>
                                                )}
                                              </td>
                                            )}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                                <div className="mt-5 border-t border-slate-200 pt-4">
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                      <h3 className="font-semibold text-slate-900">Payments</h3>
                                      <p className="mt-1 text-sm text-slate-600">
                                        Total {saleTotal} · Paid {paidAmount} · Balance {balanceAmount}
                                      </p>
                                    </div>
                                    {rights?.add && !sale.isDeleted && !paymentFormOpen && (
                                      <button
                                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
                                        onClick={startAddPayment}
                                        type="button"
                                      >
                                        Record payment
                                      </button>
                                    )}
                                  </div>

                                  {paymentError && (
                                    <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
                                      {paymentError}
                                    </p>
                                  )}

                                  {paymentFormOpen && !sale.isDeleted && (
                                    <form className="mt-4 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4" noValidate onSubmit={submitPayment}>
                                      <label className="text-sm font-medium text-slate-700">
                                        Payment date
                                        <input
                                          className={inputClass}
                                          onChange={(event) => setPaymentValues((current) => ({ ...current, paymentDate: event.target.value }))}
                                          type="date"
                                          value={paymentValues.paymentDate}
                                        />
                                        {paymentErrors.paymentDate && (
                                          <span className="mt-1 block text-sm text-rose-700">{paymentErrors.paymentDate}</span>
                                        )}
                                      </label>
                                      <label className="text-sm font-medium text-slate-700">
                                        Amount
                                        <input
                                          className={inputClass}
                                          min="0.01"
                                          onChange={(event) => setPaymentValues((current) => ({ ...current, amount: event.target.value }))}
                                          step="0.01"
                                          type="number"
                                          value={paymentValues.amount}
                                        />
                                        {paymentErrors.amount && (
                                          <span className="mt-1 block text-sm text-rose-700">{paymentErrors.amount}</span>
                                        )}
                                      </label>
                                      <label className="text-sm font-medium text-slate-700">
                                        Method
                                        <select
                                          className={inputClass}
                                          onChange={(event) => setPaymentValues((current) => ({ ...current, method: event.target.value }))}
                                          value={paymentValues.method}
                                        >
                                          {SALE_PAYMENT_METHODS.map((method) => (
                                            <option key={method} value={method}>
                                              {method === "bank_transfer" ? "Bank transfer" : method.charAt(0).toUpperCase() + method.slice(1)}
                                            </option>
                                          ))}
                                        </select>
                                        {paymentErrors.method && (
                                          <span className="mt-1 block text-sm text-rose-700">{paymentErrors.method}</span>
                                        )}
                                      </label>
                                      <label className="text-sm font-medium text-slate-700">
                                        Reference
                                        <input
                                          className={inputClass}
                                          onChange={(event) => setPaymentValues((current) => ({ ...current, reference: event.target.value }))}
                                          value={paymentValues.reference}
                                        />
                                        {paymentErrors.reference && (
                                          <span className="mt-1 block text-sm text-rose-700">{paymentErrors.reference}</span>
                                        )}
                                      </label>
                                      <div className="flex items-end justify-end gap-2 sm:col-span-2 lg:col-span-4">
                                        <button
                                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
                                          onClick={() => setPaymentFormOpen(false)}
                                          type="button"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                                          disabled={paymentMutating}
                                          type="submit"
                                        >
                                          {paymentMutating ? "Saving..." : "Record payment"}
                                        </button>
                                      </div>
                                    </form>
                                  )}

                                  {paymentLoading ? (
                                    <p className="mt-4 text-sm text-slate-600">Loading payments...</p>
                                  ) : payments.length === 0 ? (
                                    <p className="mt-4 text-sm text-slate-600">No payments recorded.</p>
                                  ) : (
                                    <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                      <table className="w-full text-left text-sm">
                                        <thead className="bg-slate-50 text-slate-600">
                                          <tr>
                                            <th className="px-3 py-2">Date</th>
                                            <th className="px-3 py-2">Amount</th>
                                            <th className="px-3 py-2">Method</th>
                                            <th className="px-3 py-2">Reference</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {payments.map((payment) => (
                                            <tr className="border-t border-slate-100" key={payment.id}>
                                              <td className="px-3 py-2">{payment.paymentDate}</td>
                                              <td className="px-3 py-2">{payment.amount}</td>
                                              <td className="px-3 py-2">
                                                {payment.method === "bank_transfer"
                                                  ? "Bank transfer"
                                                  : payment.method.charAt(0).toUpperCase() + payment.method.slice(1)}
                                              </td>
                                              <td className="px-3 py-2">{payment.reference || "-"}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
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
