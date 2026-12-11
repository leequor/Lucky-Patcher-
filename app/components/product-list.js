
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatStamp } from "../lib/business-time.mjs";
import { DEFAULT_PAGE_SIZE } from "../lib/list-query.mjs";
import { validateProductStockInput } from "../lib/product-stock-validation.mjs";
import PriceHistory from "./price-history";
import ProductForm from "./product-form";
import { getSupabaseClient } from "./supabase-client";

function formatPrice(value) {
  if (value === null || value === undefined || value === "") {
    return "No price set";
  }

  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    return "Price unavailable";
  }

  return new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export default function ProductList() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [rights, setRights] = useState(null);
  const [searchInput, setSearchInput] = useState("");
  const [unitInput, setUnitInput] = useState("");
  const [filters, setFilters] = useState({ search: "", unit: "", status: "active" });
  const [page, setPage] = useState(1);
  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ active: 0, deleted: 0, all: 0 });
  const [activeForm, setActiveForm] = useState(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [expandedPriceProductId, setExpandedPriceProductId] = useState(null);
  const [actionError, setActionError] = useState("");
  const [isMutating, setIsMutating] = useState(false);
  const [stockEditor, setStockEditor] = useState(null);
  const [state, setState] = useState({ kind: "loading", message: "" });
  const archiveDialog = useRef(null);

  useLayoutEffect(() => {
    if (!pendingDelete) return;
    const element = archiveDialog.current;
    const opener = pendingDelete.opener;
    element.showModal();
    return () => {
      if (element.open) element.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [pendingDelete]);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();

    if (!supabase) {
      setState({
        kind: "error",
        message: "Products are temporarily unavailable. Please try again later or contact your administrator.",
      });
      return () => {
        active = false;
      };
    }

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setState({
            kind: "error",
            message: "We couldn't check your sign-in status. Please refresh.",
          });
          return;
        }
        if (!data.session) {
          router.replace("/login");
          return;
        }
        setAccessToken(data.session.access_token);
      })
      .catch(() => {
        if (active) {
          setState({
            kind: "error",
            message: "We couldn't check your sign-in status. Please refresh.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (!accessToken) return undefined;

    let active = true;

    async function checkAccess() {
      try {
        const response = await fetch("/api/products/access", {
          cache: "no-store",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const result = await response.json();

        if (!active) return;
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) {
          throw new Error(result.error || "Product access could not be checked.");
        }

        setRights({
          view: result.canViewProducts,
          add: result.canAddProducts,
          edit: result.canEditProducts,
          delete: result.canDeleteProducts,
          restore: result.canRestoreProducts,
          metadata: result.canSeeDeleted === true,
          prices: {
            view: result.canViewProductPrices,
            add: result.canAddProductPrices,
            edit: result.canEditProductPrices,
            delete: result.canDeleteProductPrices,
            restore: result.canRestoreProductPrices,
            metadata: result.canSeeDeleted === true,
          },
        });
        if (result.canViewProducts !== true) {
          setState({
            kind: "forbidden",
            message: "You do not have the Product view right.",
          });
        }
      } catch (error) {
        if (active) {
          setState({
            kind: "error",
            message: error.message || "Product access could not be checked.",
          });
        }
      }
    }

    checkAccess();
    return () => {
      active = false;
    };
  }, [accessToken, router]);

  useEffect(() => {
    if (!accessToken || rights?.view !== true) return undefined;

    const controller = new AbortController();
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(DEFAULT_PAGE_SIZE),
      search: filters.search,
      unit: filters.unit,
      status: filters.status,
    });

    async function loadProducts() {
      setState({ kind: "loading", message: "" });

      try {
        const response = await fetch(`/api/products?${params}`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        });
        const result = await response.json();
        if (controller.signal.aborted) return;

        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (response.status === 403) {
          setProducts([]);
          setTotal(0);
          setRights((current) => ({ ...current, view: false }));
          setState({ kind: "forbidden", message: result.error });
          return;
        }
        if (!response.ok) {
          throw new Error(result.error || "Products could not be loaded. Please try again.");
        }

        setProducts(result.products);
        setTotal(result.total);
        setCounts(result.counts);
        const lastPage = Math.max(1, Math.ceil(result.total / DEFAULT_PAGE_SIZE));
        if (page > lastPage) setPage(lastPage);
        setState({ kind: "ready", message: "" });
      } catch (error) {
        if (controller.signal.aborted || error.name === "AbortError") return;
        setProducts([]);
        setState({
          kind: "error",
          message: error.message || "Products could not be loaded. Please try again.",
        });
      }
    }

    loadProducts();
    return () => controller.abort();
  }, [accessToken, filters, page, reloadKey, rights?.view, router]);

  function applyFilters(event) {
    event.preventDefault();
    setPage(1);
    setNotice("");
    setActionError("");
    setFilters({
      search: searchInput.trim(),
      unit: unitInput.trim(),
      status: filters.status,
    });
  }

  async function confirmDelete() {
    if (!pendingDelete) return;

    setActionError("");
    setIsMutating(true);
    try {
      const response = await fetch(
        `/api/products/${encodeURIComponent(pendingDelete.id)}`,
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
      if (!response.ok) {
        setActionError(result.error || "Product could not be deleted.");
        return;
      }

      setPendingDelete(null);
      setNotice("Product archived. Its code, stock, prices and sales history are kept.");
      setReloadKey((current) => current + 1);
    } catch {
      setActionError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  async function restoreProduct(product) {
    setActionError("");
    setIsMutating(true);
    try {
      const response = await fetch(
        `/api/products/${encodeURIComponent(product.id)}/restore`,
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
      if (!response.ok) {
        setActionError(result.error || "Product could not be restored.");
        return;
      }

      setSearchInput(product.code);
      setUnitInput("");
      setFilters({ search: product.code, unit: "", status: "active" });
      setPage(1);
      setNotice(`Product ${product.code} restored to the active list. Its price history is unchanged.`);
      setReloadKey((current) => current + 1);
    } catch {
      setActionError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  async function saveStock(event) {
    event.preventDefault();
    if (isMutating || !stockEditor || stockEditor.stale || !rights?.metadata || !rights?.edit || stockEditor.product.is_deleted) return;
    const parsed = validateProductStockInput({ stockOnHand: stockEditor.stockOnHand, expectedVersion: stockEditor.product.stockVersion ?? null, reason: stockEditor.reason });
    if (parsed.error) { setStockEditor((current) => ({ ...current, error: parsed.error })); return; }
    setIsMutating(true);
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(stockEditor.product.id)}/stock`, {
        method: "PATCH", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify(parsed.value),
      });
      const result = await response.json();
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) { setStockEditor((current) => ({ ...current, error: result.error || "Stock count could not be saved.", stale: response.status === 409 || response.status >= 500 })); return; }
      if (result.stock?.productCode !== stockEditor.product.code || !Number.isSafeInteger(result.stock?.stockOnHand) || result.stock.stockOnHand < 0) {
        throw new Error("The count could not be confirmed.");
      }
      setStockEditor(null); setNotice("Stock count saved. Stocks left now reflects the recorded physical count.");
      setReloadKey((current) => current + 1);
    } catch {
      setStockEditor((current) => ({ ...current, error: "The stock count could not be confirmed. Reload the product before recording another count.", stale: true }));
    } finally { setIsMutating(false); }
  }

  const pageCount = Math.max(1, Math.ceil(total / DEFAULT_PAGE_SIZE));
  const hasActionColumn = Boolean(
    rights?.edit || rights?.delete || rights?.restore || rights?.prices?.view,
  );
  const columnCount = 4 + (rights?.metadata ? 1 : 0) + (hasActionColumn ? 1 : 0);

  return (
    <main className="erp-page min-h-screen bg-slate-100 px-4 py-6 text-slate-800 sm:px-8 lg:px-12">
      <div className="erp-page-content mx-auto max-w-7xl">
        <header className="erp-page-header mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link className="text-sm font-medium text-indigo-700 hover:text-indigo-900" href="/">
              &larr; Dashboard
            </Link>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
              Products
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Your product catalogue, with current prices and dated price history.
            </p>
          </div>
          {rights?.add && (
            <button
              className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700"
              onClick={() => {
                setNotice("");
                setStockEditor(null);
                setActiveForm({ mode: "add", product: null });
              }}
              disabled={isMutating}
              type="button"
            >
              Add product
            </button>
          )}
        </header>

        {state.kind === "forbidden" ? (
          <section
            className="rounded-xl border border-amber-200 bg-white p-6 shadow-sm"
            role="alert"
          >
            <h2 className="font-semibold text-slate-900">Product access denied</h2>
            <p className="mt-2 text-sm text-slate-600">
              {state.message || "You do not have the Product view right."}
            </p>
            <Link className="mt-4 inline-block text-sm font-semibold text-indigo-700" href="/">
              Return to dashboard
            </Link>
          </section>
        ) : (
          <>
            {notice && (
              <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
                {notice}
              </p>
            )}
            {actionError && !pendingDelete && (
              <p className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
                {actionError}
              </p>
            )}

            {activeForm && (
              <ProductForm
                key={`${activeForm.mode}:${activeForm.product?.id || "new"}:${Boolean(activeForm.product?.is_deleted)}`}
                accessToken={accessToken}
                product={activeForm.product}
                mode={activeForm.mode}
                rights={rights}
                onAuthExpired={() => router.replace("/login")}
                onCancel={() => setActiveForm(null)}
                onSuccess={(message, status) => {
                  setActiveForm(null);
                  setNotice(message);
                  if (status) { setSearchInput(activeForm.product.code); setUnitInput(""); setPage(1); setFilters({ search: activeForm.product.code, unit: "", status }); }
                  setReloadKey((current) => current + 1);
                }}
              />
            )}

            {stockEditor && <form className="mb-5 rounded-xl border border-slate-200 bg-white p-5" aria-label="Record product stock" onSubmit={saveStock}>
              <h2 className="font-semibold text-slate-900">Record stock count — {stockEditor.product.code}</h2>
              <p className="record-secondary mt-2 text-sm text-slate-600">Enter the units physically on hand. Uncounted stock stays unknown until you record a count.</p>
              <div className="mt-4 flex flex-wrap gap-4">
                <label className="text-sm font-medium" htmlFor="product-stock-count">Stocks left<input id="product-stock-count" name="stockOnHand" type="number" min="0" max="99999999999" step="1" required
                  className="mt-1 block rounded-lg border border-slate-300 px-3 py-2.5" value={stockEditor.stockOnHand} disabled={isMutating || stockEditor.stale}
                  onChange={(event) => setStockEditor((current) => ({ ...current, stockOnHand: event.target.value, error: "" }))} /></label>
                <label className="min-w-0 flex-1 text-sm font-medium" htmlFor="product-stock-reason">Count reason<input id="product-stock-reason" name="reason" type="text" maxLength={200} required
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5" value={stockEditor.reason} disabled={isMutating || stockEditor.stale}
                  onChange={(event) => setStockEditor((current) => ({ ...current, reason: event.target.value, error: "" }))} /></label>
              </div>
              {stockEditor.error && <p className="mt-3 text-sm text-rose-800" role="alert">{stockEditor.error}</p>}
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={isMutating || Boolean(stockEditor.stale)}>{isMutating ? "Saving count…" : "Save count"}</button>
                {stockEditor.stale && <button type="button" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold" onClick={() => { setStockEditor(null); setReloadKey((value) => value + 1); }}>Reload product</button>}
                <button type="button" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold" disabled={isMutating} onClick={() => setStockEditor(null)}>Cancel count</button>
              </div>
            </form>}

            <form
              className="erp-toolbar mb-5 flex flex-wrap items-end gap-3"
              onSubmit={applyFilters}
            >
              <label className="min-w-0 basis-full flex-1 text-sm font-medium text-slate-700 sm:basis-64">
                Search
                <input
                  autoComplete="off"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  maxLength={100}
                  onChange={(event) => {
                    setSearchInput(event.target.value);
                    setPage(1);
                    setFilters((current) => ({ ...current, search: event.target.value.trim() }));
                  }}
                  placeholder="Product code or description"
                  type="search"
                  value={searchInput}
                />
              </label>

              <label className="min-w-0 flex-1 basis-36 text-sm font-medium text-slate-700">
                Unit
                <input
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  maxLength={40}
                  onChange={(event) => setUnitInput(event.target.value)}
                  placeholder="Filter by unit"
                  value={unitInput}
                />
              </label>

              {rights?.metadata && <div className="flex flex-wrap gap-2" role="group" aria-label="Product status">
                {[["active", "Active", counts.active], ["deleted", "Deleted", counts.deleted], ["all", "All records", counts.all]].map(([status, label, count]) => <button
                  key={status} type="button" aria-pressed={filters.status === status} disabled={isMutating}
                  className={`rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${filters.status === status ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
                  onClick={() => {
                    setPage(1); setNotice(""); setActionError("");
                    setFilters({ search: searchInput.trim(), unit: unitInput.trim(), status });
                  }}
                >{label} ({count})</button>)}
              </div>}

              <button
                className="self-end rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                type="submit"
              >
                Apply filters
              </button>
            </form>
            {rights?.metadata && rights?.restore && <p className="record-secondary mb-4 text-sm text-slate-600">
              To restore a product, choose Deleted or All records, then Restore. Its code, stock, prices and sales history are kept. Individually deleted prices stay deleted until restored separately.
            </p>}

            {state.kind === "error" && (
              <p className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
                {state.message}
              </p>
            )}

            {pendingDelete && (
                <dialog
                  ref={archiveDialog}
                  aria-labelledby="delete-product-title"
                  aria-describedby="delete-product-description"
                  className="m-auto max-h-[90dvh] w-[min(28rem,95vw)] overflow-y-auto rounded-xl border border-slate-300 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/40"
                  onCancel={(event) => { event.preventDefault(); if (!isMutating) { setPendingDelete(null); setActionError(""); } }}
                >
                  <h2 id="delete-product-title" className="text-lg font-semibold text-slate-900">
                    Archive product
                  </h2>
                  <p id="delete-product-description" className="mt-2 text-sm text-slate-600">
                    Move <span className="font-medium">{pendingDelete.description}</span> to deleted records?
                    Its code, stock, prices and sales history will be kept. It will be unavailable for new sales until restored from Deleted records.
                  </p>
                  {actionError && (
                    <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
                      {actionError}
                    </p>
                  )}
                  <div className="mt-5 flex justify-end gap-3">
                    <button
                      autoFocus
                      className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      disabled={isMutating}
                      onClick={() => {
                        setPendingDelete(null);
                        setActionError("");
                      }}
                      type="button"
                    >
                      Cancel
                    </button>
                    <button
                      className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                      disabled={isMutating}
                      onClick={confirmDelete}
                      type="button"
                    >
                      {isMutating ? "Archiving..." : "Archive"}
                    </button>
                  </div>
                </dialog>
            )}

            <section className="erp-table-panel min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
                <h2 className="font-semibold text-slate-900">Product list</h2>
                <p className="text-sm text-slate-500">
                  {state.kind === "loading"
                    ? "Loading products..."
                    : `${total} ${total === 1 ? "product" : "products"}`}
                </p>
              </div>

              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Product list">
                <table className="min-w-[640px] w-full divide-y divide-slate-200 text-left text-sm">
                  <caption className="sr-only">Products, units and current prices</caption>
                  <thead className="text-xs text-slate-500">
                    <tr>
                      <th className="w-1/2 px-5 py-3 font-medium" scope="col">Product</th>
                      <th className="px-5 py-3 font-semibold" scope="col">Unit</th>
                      <th className="px-5 py-3 text-right font-semibold" scope="col">Current price</th>
                      <th className="px-5 py-3 text-right font-semibold" scope="col">Stocks left</th>
                      {rights?.metadata && <th className="px-5 py-3 font-semibold" scope="col">Status</th>}
                      {hasActionColumn && (
                        <th className="px-5 py-3 font-semibold" scope="col">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {products.map((product) => (
                      <Fragment key={product.id}>
                       <tr className={product.is_deleted ? "bg-slate-100 text-slate-500" : "hover:bg-slate-50"}>
                        <th className="px-5 py-4 text-left font-normal align-top" scope="row">
                          <p className="break-words text-sm font-medium text-slate-900">{product.description}</p>
                          <p className="record-secondary mt-1 text-xs text-slate-600">{product.code}</p>
                          {rights?.metadata && <details className="record-details mt-2">
                            <summary className="cursor-pointer text-sm font-medium text-slate-600">Change details<span className="sr-only"> for {product.description}</span></summary>
                            <dl className="record-secondary mt-3 text-sm text-slate-600">
                              <dt className="font-medium">Stamp</dt><dd className="break-words">{formatStamp(product.stamp)}</dd>
                            </dl>
                          </details>}
                        </th>
                        <td className="whitespace-nowrap px-5 py-4 text-slate-600">{product.unit}</td>
                         <td className="whitespace-nowrap px-5 py-4 text-right tabular-nums text-slate-700">
                           {formatPrice(product.current_price)}
                         </td>
                         <td className="whitespace-nowrap px-5 py-4 text-right tabular-nums text-slate-700">{product.stockOnHand === null || product.stockOnHand === undefined ? "Not counted" : Number.isSafeInteger(product.stockOnHand) && product.stockOnHand >= 0 ? new Intl.NumberFormat().format(product.stockOnHand) : "Unavailable"}</td>
                        {rights?.metadata && <td className="px-5 py-4">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                              product.deleted_at
                                ? "bg-rose-50 text-rose-700"
                                : String(product.status).toLowerCase() === "active"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {product.deleted_at ? "Deleted" : product.status}
                          </span>
                          {!product.is_deleted && /^RESTORE(?:D)?(?:\s|$)/i.test(product.stamp || "") && <p className="mt-2 text-xs font-medium text-emerald-700">Last action: RESTORED</p>}
                        </td>}
                        {hasActionColumn && (
                          <td className="px-5 py-4">
                            <div className="row-actions flex flex-wrap items-center gap-3">
                                {(rights?.edit && !product.is_deleted || rights?.metadata && (product.is_deleted ? rights?.restore : rights?.delete)) && (
                                <button
                                  className="font-medium text-indigo-700 hover:text-indigo-900"
                                  disabled={isMutating}
                                  onClick={() => {
                                    setNotice("");
                                    setStockEditor(null);
                                    setActiveForm({ mode: product.is_deleted || !rights.edit ? "status" : "edit", product });
                                  }}
                                  type="button"
                                >
                                  {product.is_deleted || !rights.edit ? "Change status" : "Edit"}
                                </button>
                              )}
                               {rights?.delete && !product.is_deleted && (
                                <button
                                  className="font-medium text-rose-700 hover:text-rose-900"
                                  disabled={isMutating}
                                  onClick={(event) => {
                                    setActionError("");
                                    setActiveForm(null);
                                    setStockEditor(null);
                                    setPendingDelete({ ...product, opener: event.currentTarget });
                                  }}
                                  type="button"
                                >
                                  Archive
                                </button>
                              )}
                               {rights?.metadata && rights?.edit && !product.is_deleted && <button type="button" disabled={isMutating}
                                 className="font-medium text-indigo-700 hover:text-indigo-900 disabled:opacity-50"
                                 onClick={() => { setActiveForm(null); setStockEditor({ product, stockOnHand: product.stockOnHand === null || product.stockOnHand === undefined ? "" : String(product.stockOnHand), reason: "", error: "", stale: false }); }}
                               >Record stock count</button>}
                               {rights?.restore && product.is_deleted && (
                                <button
                                  className="font-medium text-emerald-700 hover:text-emerald-900 disabled:opacity-50"
                                  disabled={isMutating}
                                  onClick={() => restoreProduct(product)}
                                  type="button"
                                >
                                  Restore
                                </button>
                              )}
                               {rights?.prices?.view && !product.is_deleted && (
                                <button
                                  className="font-medium text-indigo-700 hover:text-indigo-900"
                                  aria-expanded={expandedPriceProductId === product.id}
                                  onClick={() => {
                                    setExpandedPriceProductId((current) =>
                                      current === product.id ? null : product.id,
                                    );
                                  }}
                                  type="button"
                                >
                                  {expandedPriceProductId === product.id ? "Hide prices" : "Prices"}
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                       {expandedPriceProductId === product.id && !product.is_deleted && rights?.prices?.view && (
                        <tr>
                          <td className="px-4 py-4 sm:px-6" colSpan={columnCount}>
                            <PriceHistory
                              accessToken={accessToken}
                              product={product}
                              rights={rights.prices}
                              onAuthExpired={() => router.replace("/login")}
                              onPricesChanged={() => setReloadKey((current) => current + 1)}
                            />
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    ))}
                    {state.kind === "ready" && products.length === 0 && (
                      <tr>
                        <td
                          className="px-5 py-12 text-center text-slate-500"
                           colSpan={columnCount}
                        >
                          No products match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-4 sm:px-6">
                <p className="text-sm text-slate-500">
                  Page {page} of {pageCount}
                </p>
                <div className="flex gap-2">
                  <button
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={page <= 1 || state.kind === "loading"}
                    onClick={() => setPage((currentPage) => currentPage - 1)}
                    type="button"
                  >
                    Previous
                  </button>
                  <button
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={page >= pageCount || state.kind === "loading"}
                    onClick={() => setPage((currentPage) => currentPage + 1)}
                    type="button"
                  >
                    Next
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
