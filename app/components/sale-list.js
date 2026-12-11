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
  const [counts, setCounts] = useState(null);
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
    setCounts(null);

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
        setPage((current) => Math.min(current, Math.max(1, Math.ceil((Number(salesResult.total) || 0) / SALE_PAGE_SIZE))));
        setCounts(salesResult.counts ?? null);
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
  const tableColumns = 6;
  const busy = isSubmitting || detailMutating || paymentMutating;
  const paymentSubmission = prepareSalePayment(paymentValues, paymentTotalsReady && !paymentLoading ? balanceAmount : null,
    sales.find((sale) => sale.id === expandedSaleId)?.saleDate, paymentAttempt);
  const paymentFieldErrors = { ...paymentErrors, ...(!paymentAttempt && paymentFormOpen ? paymentSubmission.errors : {}) };

  return (
    <main className="erp-page min-h-screen bg-slate-100 px-5 py-6 text-slate-800 sm:px-8 lg:px-12 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-indigo-600 [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-50 [&_select:focus-visible]:outline-2 [&_input:focus-visible]:outline-2 [&_a:focus-visible]:outline-2">
      <div className="erp-page-content mx-auto max-w-7xl">
        <header className="erp-page-header mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Sales</h1>
            <p className="mt-2 text-sm text-slate-600">Customer orders, line items and payments, kept together.</p>
          </div>
          {rights?.add && <button
            className="button-primary"
            onClick={() => {
              setNotice("");
              setFormError("");
              setErrors({});
              setFormValues({ ...EMPTY_SALE, saleDate: new Date().toISOString().slice(0, 10) });
              setEditingSale(null);
              setIsFormOpen(true);
            }}
            type="button"
          >New Sale</button>}
        </header>

        {notice && (
          <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
            {notice}
          </p>
        )}
        {formError && !isFormOpen && <p className="mb-4 rounded-lg bg-rose-50 p-3 text-rose-800" role="alert">{formError}</p>}
        {isFormOpen && (
          <section className="erp-editor-panel mb-6 rounded-xl border border-slate-200 bg-white p-5">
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
                      {salesperson.employeeNumber && salesperson.employeeNumber !== (salesperson.name || salesperson.id) && `${salesperson.employeeNumber} · `}{salesperson.name || salesperson.id}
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

        <section className="erp-table-panel sales-panel rounded-xl border border-slate-200 bg-white" aria-label="Sales records" aria-busy={state.kind === "loading"}>
          <div className="erp-toolbar flex flex-wrap items-center justify-between gap-3 p-4">
            <form className="flex min-w-0 flex-1 flex-wrap items-center gap-2" onSubmit={applySearch} role="search">
              <input
                className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm"
                type="search"
                aria-label="Search sales"
                placeholder="Transaction, customer, or salesperson"
                maxLength={100}
                value={searchInput}
                onChange={(event) => {
                  setSearchInput(event.target.value);
                  setPage(1);
                  setSearch(event.target.value.trim());
                }}
              />
              {rights?.metadata && <select
                aria-label="Sale status"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                onChange={(event) => setStatusInput(event.target.value)}
                value={statusInput}
              >
                <option value="active">Active{counts ? ` (${counts.active})` : ""}</option>
                <option value="deleted">Deleted{counts ? ` (${counts.deleted})` : ""}</option>
                <option value="all">All{counts ? ` (${counts.all})` : ""}</option>
              </select>}
              <button className="button-secondary" type="submit">
                Search
              </button>
            </form>
            {state.kind === "ready" && <p className="record-secondary text-sm" aria-live="polite">{total} {total === 1 ? "sale" : "sales"}</p>}
          </div>

          {state.kind === "loading" && (
            <p className="p-6 text-sm text-slate-600" role="status">Loading sales...</p>
          )}
          {state.kind === "error" && (
            <p className="p-6 text-sm text-rose-700" role="alert">{state.message}</p>
          )}
          {state.kind === "ready" && (
            <>
              {sales.length === 0 ? (
                <p className="p-6 text-sm text-slate-600">No sales found.</p>
              ) : (
                <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Sales list">
                  <table className="sales-table w-full text-left text-sm">
                    <caption className="sr-only">Sales by transaction and customer, with saved totals, payments and balance. View a sale for its record details and actions.</caption>
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3" scope="col">Sale / customer</th>
                        <th className="px-4 py-3 text-right" scope="col">Sale date</th>
                        <th className="num px-4 py-3 text-right" scope="col">Total</th>
                        <th className="num px-4 py-3 text-right" scope="col">Paid</th>
                        <th className="num px-4 py-3 text-right" scope="col">Balance</th>
                        <th className="px-4 py-3 text-right" scope="col">Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sales.map((sale) => (
                        <Fragment key={sale.id}>
                          <tr className={`border-t border-slate-100 ${sale.isDeleted ? "bg-amber-50" : ""}`} key={sale.id}>
                            <th className="min-w-[12rem] px-4 py-4" scope="row">
                              <span className="record-primary block font-semibold">{sale.transactionNumber}</span>
                              <span className="record-secondary mt-1 block font-normal text-slate-600">{sale.customerName || sale.customerCode}</span>
                            </th>
                            <td className="whitespace-nowrap px-4 py-4 text-right text-slate-600">{sale.saleDate}</td>
                            <td className="num whitespace-nowrap px-4 py-4 text-right tabular-nums">{sale.total}</td>
                            <td className="num whitespace-nowrap px-4 py-4 text-right tabular-nums text-slate-600">{sale.paid}</td>
                            <td className="num whitespace-nowrap px-4 py-4 text-right font-semibold tabular-nums">{sale.balance}</td>
                            <td className="px-4 py-4 text-right">
                              <button
                                className="button-secondary"
                                onClick={() => toggleDetails(sale)}
                                disabled={busy}
                                aria-expanded={expandedSaleId === sale.id}
                                aria-controls={expandedSaleId === sale.id ? `sale-${sale.id}-details` : undefined}
                                aria-label={`${expandedSaleId === sale.id ? "Hide" : "View"} sale ${sale.transactionNumber}`}
                                type="button"
                              >
                                {expandedSaleId === sale.id ? "Hide" : "View"}
                              </button>
                            </td>
                          </tr>
                          {expandedSaleId === sale.id && (
                            <tr className="border-t border-slate-100 bg-slate-50" key={`${sale.id}-details`} id={`sale-${sale.id}-details`}>
                              <td className="p-4" colSpan={tableColumns}>
                                <section className="sale-workspace space-y-6" aria-labelledby={`sale-${sale.id}-title`}>
                                  <header className="flex flex-wrap items-center justify-between gap-3">
                                    <h3 className="text-base font-semibold text-slate-900" id={`sale-${sale.id}-title`}>Sale {sale.transactionNumber}</h3>
                                    <div className="row-actions flex flex-wrap items-center gap-3">
                                      {!sale.isDeleted && !sale.isPaid && rights?.edit && <button type="button" disabled={busy} className="button-secondary" onClick={() => { setEditingSale(sale); setFormValues({ customerCode: sale.customerCode, salespersonId: sale.salespersonEmployeeNumber || sale.salespersonId, saleDate: sale.saleDate }); setErrors({}); setFormError(""); setIsFormOpen(true); }}>Edit</button>}
                                      {sale.isDeleted && rights?.restore && <button className="button-secondary" disabled={isSubmitting} onClick={() => restoreSale(sale)} type="button">Restore</button>}
                                      {!sale.isDeleted && !sale.isPaid && rights?.delete && <button className="font-semibold text-rose-700" disabled={isSubmitting} onClick={() => deleteSale(sale)} type="button">Delete</button>}
                                    </div>
                                  </header>
                                  <dl className="record-details grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                                    <div><dt className="record-secondary text-slate-600">Customer</dt><dd className="mt-1 break-words">{sale.customerName || sale.customerCode}<span className="record-secondary mt-1 block text-slate-600">{sale.customerCode}</span></dd></div>
                                    <div><dt className="record-secondary text-slate-600">Salesperson</dt><dd className="mt-1 break-words">{sale.salespersonName || sale.salespersonId}{sale.salespersonEmployeeNumber && sale.salespersonEmployeeNumber !== (sale.salespersonName || sale.salespersonId) && <span className="record-secondary mt-1 block text-slate-600">{sale.salespersonEmployeeNumber}</span>}</dd></div>
                                    <div><dt className="record-secondary text-slate-600">Sale date</dt><dd className="mt-1">{sale.saleDate}</dd></div>
                                    {rights?.metadata && <>
                                      <div><dt className="record-secondary text-slate-600">Record status</dt><dd className="mt-1">{sale.isDeleted ? "Deleted" : "Active"}</dd></div>
                                      <div><dt className="record-secondary text-slate-600">Last action / by</dt><dd className="mt-1 break-words">{sale.stampAction || "—"}<span className="record-secondary mt-1 block text-slate-600">{sale.stampActor || "—"}</span></dd></div>
                                      <div><dt className="record-secondary text-slate-600">Updated</dt><dd className="mt-1">{sale.stamp ? new Date(sale.stamp).toLocaleString() : "—"}</dd></div>
                                    </>}
                                  </dl>
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div>
                                    <h4 className="font-semibold text-slate-900">Sale line items</h4>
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
                                        min="1"
                                        max="99999999999"
                                        step="1"
                                        inputMode="numeric"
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
                                  <div className="erp-table-panel relative mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white" tabIndex={0} role="region" aria-label={`Line items for sale ${sale.transactionNumber}`}>
                                    <table className="w-full text-left text-sm">
                                      <caption className="sr-only">Line items for sale {sale.transactionNumber}</caption>
                                      <thead className="bg-slate-50 text-slate-600">
                                        <tr>
                                          <th className="px-3 py-2" scope="col">Product</th>
                                          <th className="num px-3 py-2 text-right" scope="col">Quantity</th>
                                          <th className="num px-3 py-2 text-right" scope="col">Unit price</th>
                                          <th className="num px-3 py-2 text-right" scope="col">Line total</th>
                                          <th className="px-3 py-2" scope="col">Actions</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {details.map((detail) => (
                                          <tr className="border-t border-slate-100" key={detail.id}>
                                            <th className="px-3 py-3" scope="row">
                                              <span className="record-primary block">{detail.productDescription || detail.productCode}</span>
                                              <span className="record-secondary mt-1 block font-normal text-slate-600">{detail.productCode}</span>
                                              {rights?.metadata && <details className="record-disclosure mt-2 font-normal">
                                                <summary className="cursor-pointer text-sm text-slate-600">{detail.isDeleted ? "Deleted" : "Active"} · Record details</summary>
                                                <dl className="record-details mt-3 grid gap-2 text-sm">
                                                  <div><dt className="record-secondary text-slate-600">Last action</dt><dd>{detail.stampAction || "—"}</dd></div>
                                                  <div><dt className="record-secondary text-slate-600">Changed by</dt><dd className="break-words">{detail.stampActor || "—"}</dd></div>
                                                  <div><dt className="record-secondary text-slate-600">Updated</dt><dd>{detail.stamp ? new Date(detail.stamp).toLocaleString() : "—"}</dd></div>
                                                </dl>
                                              </details>}
                                            </th>
                                            <td className="num whitespace-nowrap px-3 py-3 text-right tabular-nums">{detail.quantity}</td>
                                            <td className="num whitespace-nowrap px-3 py-3 text-right tabular-nums">{detail.unitPrice}</td>
                                            <td className="num whitespace-nowrap px-3 py-3 text-right tabular-nums">{detail.lineTotal}</td>
                                            {(
                                              <td className="px-3 py-2">
                                                <div className="row-actions flex flex-wrap items-center gap-3">
                                                {!detail.isDeleted && rights?.detailEdit && !sale.isDeleted && !sale.isPaid && (
                                                  <button
                                                    className="button-secondary"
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
                                                    className="button-secondary"
                                                    disabled={detailMutating}
                                                    onClick={() => restoreDetail(detail)}
                                                    type="button"
                                                  >
                                                    Restore
                                                  </button>
                                                )}
                                                </div>
                                              </td>
                                            )}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ))}
                                <div className="sale-payments mt-6 border-t border-slate-200 pt-6">
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                      <h4 className="font-semibold text-slate-900">Payments</h4>
                                      {(paymentLoading || !paymentTotalsReady) && <p className="mt-1 text-sm text-slate-600" role="status">{paymentLoading ? "Loading saved totals..." : "Saved totals are unavailable. Reload before paying."}</p>}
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
                                  {!paymentLoading && paymentTotalsReady && <dl className="sale-payment-totals mt-4 flex flex-wrap gap-x-8 gap-y-3 text-sm">
                                    <div><dt className="record-secondary text-slate-600">Sale total</dt><dd className="num mt-1 text-right tabular-nums">{saleTotal}</dd></div>
                                    <div><dt className="record-secondary text-slate-600">Paid</dt><dd className="num mt-1 text-right tabular-nums">{paidAmount}</dd></div>
                                    <div><dt className="record-secondary text-slate-600">Balance</dt><dd className="num mt-1 text-right font-semibold tabular-nums">{balanceAmount}</dd></div>
                                  </dl>}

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
                                    <div className="erp-table-panel relative mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white" tabIndex={0} role="region" aria-label={`Payments for sale ${sale.transactionNumber}`}>
                                      <table className="w-full text-left text-sm">
                                        <caption className="sr-only">Recorded payments for sale {sale.transactionNumber}</caption>
                                        <thead className="bg-slate-50 text-slate-600">
                                          <tr>
                                            <th className="px-3 py-2" scope="col">Receipt</th>
                                            <th className="px-3 py-2" scope="col">Date</th>
                                            <th className="num px-3 py-2 text-right" scope="col">Amount</th>
                                            <th className="px-3 py-2" scope="col">Method</th>
                                            <th className="px-3 py-2" scope="col">Reference</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {payments.map((payment) => (
                                            <tr className="border-t border-slate-100" key={payment.id}>
                                              <th className="px-3 py-2 font-semibold" scope="row">
                                                {payment.receiptNumber}
                                                {rights?.metadata && <details className="record-details mt-2 font-normal">
                                                  <summary className="cursor-pointer text-sm text-slate-600">{payment.isDeleted ? "Deleted" : "Active"} · Record details<span className="sr-only"> for receipt {payment.receiptNumber}</span></summary>
                                                  <dl className="record-secondary mt-3 grid gap-2 text-sm">
                                                    <div><dt>Last action</dt><dd>{payment.stampAction || "—"}</dd></div>
                                                    <div><dt>Changed by</dt><dd className="break-words">{payment.stampActor || "—"}</dd></div>
                                                    <div><dt>Timestamp</dt><dd className="break-words">{payment.stamp || "—"}</dd></div>
                                                  </dl>
                                                </details>}
                                              </th>
                                              <td className="px-3 py-2">{payment.paymentDate}</td>
                                              <td className="num whitespace-nowrap px-3 py-2 text-right tabular-nums">{payment.amount}</td>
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
                                </section>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-4 text-sm">
                <span className="record-secondary text-slate-600">{sales.length ? `${(page - 1) * SALE_PAGE_SIZE + 1}–${Math.min(page * SALE_PAGE_SIZE, total)} of ${total} sales` : "0 sales"}</span>
                <nav className="row-actions flex items-center gap-3" aria-label="Sales pages">
                  <button className="button-secondary" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} type="button">
                    Previous
                  </button>
                  <span>Page {page} of {pageCount}</span>
                  <button className="button-secondary" disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} type="button">
                    Next
                  </button>
                </nav>
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
