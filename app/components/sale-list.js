"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { SALE_PAGE_SIZE } from "../lib/sale-query.mjs";
import { validateSaleDetailInput } from "../lib/sale-detail-validation.mjs";
import { SALE_PAYMENT_METHODS } from "../lib/sale-payment-validation.mjs";
import { prepareSalePayment, readSalePaymentAttempt, salePaymentOutcome } from "../lib/sale-payment-attempt.mjs";
import { validateSaleInput } from "../lib/sale-validation.mjs";
import { saleCents } from "../lib/sale-money.mjs";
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
  const activeSaleRef = useRef("");
  const [detailStatus, setDetailStatus] = useState("active");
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
  const [paymentAttempt, setPaymentAttempt] = useState(null);
  const paymentAttemptsRef = useRef(new Map());
  const [paymentErrors, setPaymentErrors] = useState({});
  const [paymentError, setPaymentError] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentTotalsReady, setPaymentTotalsReady] = useState(false);
  const [paymentMutating, setPaymentMutating] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSale, setEditingSale] = useState(null);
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
          edit: result.canEditSales,
          delete: result.canDeleteSales,
          restore: result.canRestoreSales,
          detailView: result.canViewDetails,
          detailAdd: result.canAddDetails,
          detailEdit: result.canEditDetails,
          detailDelete: result.canDeleteDetails,
          metadata: result.canSeeDeleted,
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
    setState({ kind: "loading", message: "" });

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
      setFormError(validation.errors.form || "");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(editingSale ? `/api/sales/${encodeURIComponent(editingSale.id)}` : "/api/sales", {
        method: editingSale ? "PATCH" : "POST",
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
        setFormError(result.errors?.form || (result.errors ? "" : result.error));
        return;
      }
      if (!response.ok) {
        throw new Error(result.error || "Sale could not be created.");
      }

      setFormValues(EMPTY_SALE);
      setIsFormOpen(false);
      setNotice(`Sale ${result.sale.transactionNumber} ${editingSale ? "updated" : "created"}. Saved total ${result.sale.total}.`);
      setEditingSale(null);
      if (expandedSaleId === result.sale.id) {
        await loadDetails(expandedSaleId, detailStatus);
        await loadPayments(expandedSaleId);
      }
      setReloadKey((current) => current + 1);
    } catch (error) {
      setFormError(error.message || "Sale could not be created.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function toggleDetails(sale) {
    if (expandedSaleId === sale.id) {
      activeSaleRef.current = "";
      setExpandedSaleId("");
      setDetailFormOpen(false);
      return;
    }
    setExpandedSaleId(sale.id);
    activeSaleRef.current = sale.id;
    setDetailStatus("active");
    setDetails([]);
    setPayments([]);
    setPaymentLoading(true);
    setPaymentTotalsReady(false);
    setDetailFormOpen(false);
    setDetailEditing(null);
    setDetailValues(EMPTY_DETAIL);
    setDetailErrors({});
    setDetailError("");
    setPaymentFormOpen(false);
    setPaymentAttempt(getPaymentAttempt(sale.id));
    setPaymentValues(EMPTY_PAYMENT);
    setPaymentErrors({});
    setPaymentError("");
    if (rights?.detailView) await loadDetails(sale.id, "active");
    await loadPayments(sale.id);
  }

  async function loadDetails(saleId, detailStatus = "active") {
    if (!rights?.detailView) return;
    setDetailLoading(true);
    setDetailError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(saleId)}/details?status=${encodeURIComponent(detailStatus)}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (activeSaleRef.current !== saleId) return;
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Sale details could not be loaded.");
      setDetails(result.details);
    } catch (error) {
      if (activeSaleRef.current !== saleId) return;
      setDetails([]);
      setDetailError(error.message || "Sale details could not be loaded.");
    } finally {
      if (activeSaleRef.current === saleId) setDetailLoading(false);
    }
  }

  async function loadPayments(saleId) {
    setPaymentLoading(true);
    setPaymentTotalsReady(false);
    setPaymentError("");
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(saleId)}/payments`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (activeSaleRef.current !== saleId) return;
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Payments could not be loaded.");
      setPayments(result.payments);
      setSaleTotal(result.total);
      setPaidAmount(result.paid);
      setBalanceAmount(result.balance);
      setPaymentTotalsReady(true);
      setSales((current) => current.map((sale) => sale.id === saleId ? result.sale : sale));
    } catch (error) {
      if (activeSaleRef.current !== saleId) return;
      setPayments([]);
      setSaleTotal("0.00");
      setPaidAmount("0.00");
      setBalanceAmount("0.00");
      setPaymentError(error.message || "Payments could not be loaded.");
    } finally {
      if (activeSaleRef.current === saleId) setPaymentLoading(false);
    }
  }

  function getPaymentAttempt(saleId) {
    if (paymentAttemptsRef.current.has(saleId)) return paymentAttemptsRef.current.get(saleId);
    let attempt;
    try { attempt = readSalePaymentAttempt(sessionStorage.getItem(`hope-sale-payment:${saleId}`)); } catch { /* Keep in-memory attempts if storage is unavailable. */ }
    if (attempt) paymentAttemptsRef.current.set(saleId, attempt);
    return attempt || null;
  }

  function rememberPaymentAttempt(saleId, attempt) {
    paymentAttemptsRef.current.set(saleId, attempt);
    try {
      if (attempt) sessionStorage.setItem(`hope-sale-payment:${saleId}`, JSON.stringify(attempt));
      else sessionStorage.removeItem(`hope-sale-payment:${saleId}`);
    } catch { /* The in-memory attempt still retains its exact payload. */ }
    if (activeSaleRef.current === saleId) setPaymentAttempt(attempt);
  }

  function startAddPayment() {
    const pending = getPaymentAttempt(expandedSaleId);
    setPaymentAttempt(pending);
    setPaymentValues(pending ? { ...pending, reference: pending.reference || "" } : {
      ...EMPTY_PAYMENT,
      paymentDate: new Date().toISOString().slice(0, 10),
    });
    setPaymentErrors({});
    setPaymentError("");
    setPaymentFormOpen(true);
  }

  function changePaymentValue(name, value) {
    if (paymentMutating || getPaymentAttempt(expandedSaleId)) return;
    setPaymentValues((current) => ({ ...current, [name]: value }));
    setPaymentErrors({});
    setPaymentError("");
  }

  async function submitPayment(event) {
    event.preventDefault();
    if (paymentMutating || !rights?.add) return;
    setPaymentErrors({});
    setPaymentError("");
    const saleId = expandedSaleId;
    const pending = getPaymentAttempt(saleId);
    const validation = prepareSalePayment(paymentValues, paymentTotalsReady && !paymentLoading ? balanceAmount : null,
      sales.find((sale) => sale.id === saleId)?.saleDate, pending);
    if (validation.errors) {
      setPaymentErrors(validation.errors);
      setPaymentError(validation.errors.form || "");
      return;
    }
    if (!pending && !window.confirm(`Record payment ${validation.value.amount} against ${saleId}? Payments lock the sale and cannot be edited.`)) return;

    setPaymentMutating(true);
    const attempt = pending || Object.freeze({ ...validation.value, requestId: crypto.randomUUID() });
    rememberPaymentAttempt(saleId, attempt);
    setPaymentValues({ ...attempt, reference: attempt.reference || "" });
    try {
      const response = await fetch(`/api/sales/${encodeURIComponent(saleId)}/payments`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(attempt),
      });
      const result = await response.json();
      const outcome = salePaymentOutcome(response, result);
      if (outcome !== "uncertain") rememberPaymentAttempt(saleId, null);
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (outcome === "rejected") {
        setPaymentErrors(result.errors || {});
        setPaymentError(result.errors?.form || (result.errors ? "" : result.error));
        return;
      }
      if (outcome !== "confirmed") throw new Error(result?.error || "The payment result could not be confirmed.");
      setPaymentFormOpen(false);
      setPaymentValues(EMPTY_PAYMENT);
      await loadPayments(saleId);
      setReloadKey((current) => current + 1);
      setNotice(`Payment saved. Receipt ${result.receiptNumber}${result.replayed ? " (previously recorded)" : ""}.`);
    } catch (error) {
      setPaymentError(`${error.message || "Payment could not be recorded."} Retry the unchanged payment to check its receipt.`);
    } finally {
      setPaymentMutating(false);
    }
  }

  async function startDetail(detail = null) {
    setDetailEditing(detail);
    setDetailValues(detail ? {
      productCode: detail.productCode,
      quantity: String(detail.quantity),
    } : EMPTY_DETAIL);
    setDetailErrors({});
    setDetailError("");
    const sale = sales.find((row) => row.id === expandedSaleId);
    setDetailMutating(true);
    try {
      const response = await fetch(`/api/sales/options?saleDate=${encodeURIComponent(sale.saleDate)}`, {
        cache: "no-store", headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Sale-date prices could not be loaded.");
      setProducts(result.products || []);
      setDetailFormOpen(true);
    } catch (error) { setDetailError(error.message); }
    finally { setDetailMutating(false); }
  }

  async function submitDetail(event) {
    event.preventDefault();
    setDetailErrors({});
    setDetailError("");
    const validation = validateSaleDetailInput(detailValues);
    if (validation.errors) {
      setDetailErrors(validation.errors);
      setDetailError(validation.errors.form || "");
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
        setDetailError(result.errors?.form || (result.errors ? "" : result.error));
        return;
      }
      if (!response.ok) throw new Error(result.error || "Line item could not be saved.");
      const wasEditing = Boolean(detailEditing);
      setDetailEditing(null);
      setDetailValues(EMPTY_DETAIL);
      setDetailFormOpen(false);
      await loadDetails(expandedSaleId, detailStatus);
      await loadPayments(expandedSaleId);
      setReloadKey((current) => current + 1);
      setNotice(wasEditing ? "Sale line item updated." : "Sale line item added.");
    } catch (error) {
      setDetailError(error.message || "Line item could not be saved.");
    } finally {
      setDetailMutating(false);
    }
  }

  async function deleteSale(sale) {
    if (!window.confirm(`Delete sale ${sale.transactionNumber}? Active line items and payments must be cleared first.`)) return;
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
      activeSaleRef.current = "";
      setExpandedSaleId("");
      setReloadKey((current) => current + 1);
    } catch (error) {
      setFormError(error.message || "Sale could not be deleted.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function restoreSale(sale) {
    if (!window.confirm(`Restore sale ${sale.transactionNumber}? Individually deleted line items stay deleted.`)) return;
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
      activeSaleRef.current = "";
      setExpandedSaleId("");
      setReloadKey((current) => current + 1);
    } catch (error) {
      setFormError(error.message || "Sale could not be restored.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function restoreDetail(detail) {
    if (!window.confirm(`Restore ${detail.productCode} using the price effective on the sale date?`)) return;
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
      await loadDetails(expandedSaleId, detailStatus);
      await loadPayments(expandedSaleId);
      setReloadKey((current) => current + 1);
      setNotice("Sale line item restored.");
    } catch (error) {
      setDetailError(error.message || "Line item could not be restored.");
    } finally {
      setDetailMutating(false);
    }
  }

  async function deleteDetail(detail) {
    if (!window.confirm(`Delete line ${detail.productCode} from this sale?`)) return;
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
      await loadDetails(expandedSaleId, detailStatus);
      await loadPayments(expandedSaleId);
      setReloadKey((current) => current + 1);
      setNotice("Sale line item deleted.");
    } catch (error) {
      setDetailError(error.message || "Line item could not be deleted.");
    } finally {
      setDetailMutating(false);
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

  const pageCount = Math.max(1, Math.ceil(total / SALE_PAGE_SIZE));
  const inputClass =
    "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600";
  const tableColumns = rights?.metadata ? 11 : 9;
  const busy = isSubmitting || detailMutating || paymentMutating;
  const paymentSubmission = prepareSalePayment(paymentValues, paymentTotalsReady && !paymentLoading ? balanceAmount : null,
    sales.find((sale) => sale.id === expandedSaleId)?.saleDate, paymentAttempt);
  const paymentFieldErrors = { ...paymentErrors, ...(!paymentAttempt && paymentFormOpen ? paymentSubmission.errors : {}) };

  return (
    <main className="erp-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-indigo-600 [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-50 [&_select:focus-visible]:outline-2 [&_input:focus-visible]:outline-2 [&_a:focus-visible]:outline-2">
      <div className="erp-page-content mx-auto max-w-7xl">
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
        {formError && !isFormOpen && <p className="mb-4 rounded-lg bg-rose-50 p-3 text-rose-800" role="alert">{formError}</p>}
        {rights?.add && (
          <div className="mb-4 flex justify-end">
            <button
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
              onClick={() => {
                setNotice("");
                setFormError("");
                setErrors({});
                setFormValues({ ...EMPTY_SALE, saleDate: new Date().toISOString().slice(0, 10) });
                setEditingSale(null);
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
            <h2 className="text-lg font-semibold text-slate-900">{editingSale ? `Edit ${editingSale.transactionNumber}` : "New Sale"}</h2>
            <p className="mt-1 text-sm text-slate-600">Transaction numbers and prices are generated. Changing an unpaid sale date reprices its active lines. Payments lock the header and line items.</p>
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
                  max={new Date().toISOString().slice(0, 10)}
                  disabled={Boolean(editingSale?.hasActiveDetails) && !rights?.detailEdit}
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
                  {isSubmitting ? "Saving..." : editingSale ? "Save changes" : "Create Sale"}
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-4">
            <form className="flex flex-wrap gap-2" onSubmit={applySearch}>
              <input
                className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm"
                aria-label="Search sales"
                placeholder="Transaction, customer, or salesperson"
                maxLength={100}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              {rights?.metadata && <select
                aria-label="Sale status"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                onChange={(event) => setStatusInput(event.target.value)}
                value={statusInput}
              >
                <option value="active">Active</option>
                <option value="deleted">Deleted</option>
                <option value="all">All</option>
              </select>}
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
                        <th className="px-4 py-3">Total</th>
                        <th className="px-4 py-3">Paid</th>
                        <th className="px-4 py-3">Balance</th>
                        {rights?.metadata && <th className="px-4 py-3">Status</th>}
                        {rights?.metadata && <th className="px-4 py-3">Updated</th>}
                        <th className="px-4 py-3">Details</th>
                        <th className="px-4 py-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sales.map((sale) => (
                        <Fragment key={sale.id}>
                          <tr className={`border-t border-slate-100 ${sale.isDeleted ? "bg-amber-50" : ""}`} key={sale.id}>
                            <td className="px-4 py-3 font-semibold">{sale.transactionNumber}</td>
                            <td className="px-4 py-3">{sale.customerName || sale.customerCode}</td>
                            <td className="px-4 py-3">{sale.salespersonName || sale.salespersonId}</td>
                            <td className="px-4 py-3">{sale.saleDate}</td>
                            <td className="px-4 py-3 tabular-nums">{sale.total}</td>
                            <td className="px-4 py-3 tabular-nums">{sale.paid}</td>
                            <td className="px-4 py-3 font-semibold tabular-nums">{sale.balance}</td>
                            {rights?.metadata && <td className="px-4 py-3">{sale.isDeleted ? "Deleted" : "Active"}</td>}
                            {rights?.metadata && <td className="px-4 py-3">{sale.stampAction || ""} {sale.stampActor || ""} {sale.stamp ? new Date(sale.stamp).toLocaleString() : "-"}</td>}
                            <td className="px-4 py-3">
                              <button
                                className="font-semibold text-indigo-700"
                                onClick={() => toggleDetails(sale)}
                                disabled={busy}
                                aria-expanded={expandedSaleId === sale.id}
                                type="button"
                              >
                                {expandedSaleId === sale.id ? "Hide" : "View"}
                              </button>
                            </td>
                            <td className="px-4 py-3">
                              {!sale.isDeleted && !sale.isPaid && rights?.edit && <button type="button" disabled={busy} className="mr-3 font-semibold text-indigo-700" onClick={() => { setEditingSale(sale); setFormValues({ customerCode: sale.customerCode, salespersonId: sale.salespersonEmployeeNumber || sale.salespersonId, saleDate: sale.saleDate }); setErrors({}); setFormError(""); setIsFormOpen(true); }}>Edit</button>}
                              {!sale.isDeleted && !sale.isPaid && rights?.delete && (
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
                              <td className="p-4" colSpan={tableColumns}>
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div>
                                    <h3 className="font-semibold text-slate-900">Sale line items</h3>
                                    <p className="text-sm text-slate-600">Product, quantity, and sale-date price.</p>
                                  </div>
                                  {rights?.detailView && rights?.metadata && <label className="text-sm">Line status <select aria-label="Line-item status" className="ml-2 rounded-lg border border-slate-300 p-2" disabled={busy || detailLoading} value={detailStatus} onChange={(event) => { setDetailStatus(event.target.value); loadDetails(sale.id, event.target.value); }}><option value="active">Active</option><option value="deleted">Deleted</option><option value="all">All</option></select></label>}
                                  {rights?.detailView && rights?.detailAdd && !sale.isDeleted && !sale.isPaid && !detailFormOpen && (
                                    <button
                                      className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white"
                                      onClick={() => startDetail()}
                                      disabled={busy}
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

                                {sale.isPaid && <p className="mt-3 text-sm text-slate-600">Payments have been recorded. The header and line items are locked.</p>}
                                {!rights?.detailView && <p className="mt-3 text-sm text-slate-600">Sale Detail view access is required to see line items.</p>}
                                {detailFormOpen && !sale.isDeleted && !sale.isPaid && (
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
                                      {detailValues.productCode && <span className="mt-1 block text-xs text-slate-600">
                                        {detailEditing?.productCode === detailValues.productCode
                                          ? `Saved unit price: ${detailEditing.unitPrice}`
                                          : products.find((product) => product.code === detailValues.productCode)?.unitPrice != null
                                            ? `Unit price on ${sale.saleDate}: ${products.find((product) => product.code === detailValues.productCode).unitPrice}`
                                            : "No price applies on this sale date. Choose a priced product."}
                                      </span>}
                                    </label>
                                    <label className="text-sm font-medium text-slate-700">
                                      Quantity
                                      <input
                                        className={inputClass}
                                        min="0.000001"
                                        max="99999999999.999999"
                                        step="0.000001"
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

                                {rights?.detailView && (detailLoading ? (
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
                                          {rights?.metadata && <th className="px-3 py-2">Status / updated</th>}
                                          <th className="px-3 py-2">Actions</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {details.map((detail) => (
                                          <tr className="border-t border-slate-100" key={detail.id}>
                                            <td className="px-3 py-2">{detail.productCode} - {detail.productDescription}</td>
                                            <td className="px-3 py-2">{detail.quantity}</td>
                                            <td className="px-3 py-2">{detail.unitPrice}</td>
                                            <td className="px-3 py-2">{detail.lineTotal}</td>
                                            {rights?.metadata && <td className="px-3 py-2">{detail.isDeleted ? "Deleted" : "Active"} · {detail.stampAction || ""} {detail.stampActor || ""} {detail.stamp ? new Date(detail.stamp).toLocaleString() : "-"}</td>}
                                            {(
                                              <td className="px-3 py-2">
                                                {!detail.isDeleted && rights?.detailEdit && !sale.isDeleted && !sale.isPaid && (
                                                  <button
                                                    className="mr-3 font-semibold text-indigo-700"
                                                    onClick={() => startDetail(detail)}
                                                    disabled={busy}
                                                    type="button"
                                                  >
                                                    Edit
                                                  </button>
                                                )}
                                                {!detail.isDeleted && rights?.detailDelete && !sale.isDeleted && !sale.isPaid && (
                                                  <button
                                                    className="font-semibold text-rose-700"
                                                    disabled={detailMutating}
                                                    onClick={() => deleteDetail(detail)}
                                                    type="button"
                                                  >
                                                    Delete
                                                  </button>
                                                )}
                                                {detail.isDeleted && rights?.restore && !sale.isDeleted && !sale.isPaid && (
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
                                ))}
                                <div className="mt-5 border-t border-slate-200 pt-4">
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                      <h3 className="font-semibold text-slate-900">Payments</h3>
                                      <p className="mt-1 text-sm text-slate-600">
                                        {paymentLoading ? "Loading saved totals..." : !paymentTotalsReady ? "Saved totals are unavailable. Reload before paying." : `Total ${saleTotal} · Paid ${paidAmount} · Balance ${balanceAmount}`}
                                      </p>
                                    </div>
                                    {rights?.add && !sale.isDeleted && !paymentFormOpen && (paymentAttempt || (paymentTotalsReady && !paymentLoading && saleCents(balanceAmount) > 0)) && (
                                      <button
                                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
                                        onClick={startAddPayment}
                                        disabled={busy}
                                        type="button"
                                      >
                                        {paymentAttempt ? "Retry payment" : "Record payment"}
                                      </button>
                                    )}
                                  </div>

                                  {paymentError && (
                                    <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
                                      {paymentError}
                                    </p>
                                  )}
                                  {paymentAttempt && <p className="mt-3 text-sm text-amber-800" role="status">This payment is unconfirmed. Its fields are locked until the server confirms a receipt or rejects it. Retry uses the original payment, even if the balance is now zero.</p>}

                                  {paymentFormOpen && !sale.isDeleted && (
                                    <form className="mt-4 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4" noValidate onSubmit={submitPayment}>
                                      <label className="text-sm font-medium text-slate-700">
                                        Payment date
                                        <input
                                          className={inputClass}
                                          disabled={Boolean(paymentAttempt) || paymentMutating}
                                          onChange={(event) => changePaymentValue("paymentDate", event.target.value)}
                                          type="date"
                                          min={sale.saleDate}
                                          max={new Date().toISOString().slice(0, 10)}
                                          value={paymentValues.paymentDate}
                                        />
                                        {paymentFieldErrors.paymentDate && (
                                          <span className="mt-1 block text-sm text-rose-700">{paymentFieldErrors.paymentDate}</span>
                                        )}
                                      </label>
                                      <label className="text-sm font-medium text-slate-700">
                                        Amount
                                        <input
                                          className={inputClass}
                                          min="0.01"
                                          max={paymentAttempt ? undefined : balanceAmount}
                                          disabled={Boolean(paymentAttempt) || paymentMutating}
                                          onChange={(event) => changePaymentValue("amount", event.target.value)}
                                          step="0.01"
                                          type="number"
                                          value={paymentValues.amount}
                                        />
                                        {paymentFieldErrors.amount && (
                                          <span className="mt-1 block text-sm text-rose-700">{paymentFieldErrors.amount}</span>
                                        )}
                                      </label>
                                      <label className="text-sm font-medium text-slate-700">
                                        Method
                                        <select
                                          className={inputClass}
                                          disabled={Boolean(paymentAttempt) || paymentMutating}
                                          onChange={(event) => changePaymentValue("method", event.target.value)}
                                          value={paymentValues.method}
                                        >
                                          {SALE_PAYMENT_METHODS.map((method) => (
                                            <option key={method} value={method}>
                                              {method === "bank_transfer" ? "Bank transfer" : method.charAt(0).toUpperCase() + method.slice(1)}
                                            </option>
                                          ))}
                                        </select>
                                        {paymentFieldErrors.method && (
                                          <span className="mt-1 block text-sm text-rose-700">{paymentFieldErrors.method}</span>
                                        )}
                                      </label>
                                      <label className="text-sm font-medium text-slate-700">
                                        Reference
                                        <input
                                          className={inputClass}
                                          disabled={Boolean(paymentAttempt) || paymentMutating}
                                          onChange={(event) => changePaymentValue("reference", event.target.value)}
                                          value={paymentValues.reference}
                                          maxLength={100}
                                        />
                                        {paymentFieldErrors.reference && (
                                          <span className="mt-1 block text-sm text-rose-700">{paymentFieldErrors.reference}</span>
                                        )}
                                      </label>
                                      {!paymentAttempt && paymentSubmission.remainingBalance !== undefined && <p className="text-sm text-slate-600 sm:col-span-2 lg:col-span-4" role="status">Remaining after payment: {paymentSubmission.remainingBalance}</p>}
                                      {paymentFieldErrors.form && <p className="text-sm text-rose-700 sm:col-span-2 lg:col-span-4" role="alert">{paymentFieldErrors.form}</p>}
                                      <div className="flex items-end justify-end gap-2 sm:col-span-2 lg:col-span-4">
                                        <button
                                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
                                          onClick={() => setPaymentFormOpen(false)}
                                          disabled={paymentMutating}
                                          type="button"
                                        >
                                          {paymentAttempt ? "Close" : "Cancel"}
                                        </button>
                                        <button
                                          className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                                          disabled={busy || Boolean(paymentSubmission.errors)}
                                          type="submit"
                                        >
                                          {paymentMutating ? "Saving..." : paymentAttempt ? "Retry payment" : "Record payment"}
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
                                            <th className="px-3 py-2">Receipt</th>
                                            <th className="px-3 py-2">Date</th>
                                            <th className="px-3 py-2">Amount</th>
                                            <th className="px-3 py-2">Method</th>
                                            <th className="px-3 py-2">Reference</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {payments.map((payment) => (
                                            <tr className="border-t border-slate-100" key={payment.id}>
                                              <td className="px-3 py-2 font-semibold">{payment.receiptNumber}</td>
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
