"use client";

import { useEffect, useState } from "react";
import { formatStamp } from "../lib/business-time.mjs";
import { validatePriceInput } from "../lib/price-validation.mjs";

function formatAmount(value) {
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

const EMPTY_PRICE = { amount: "", effective_date: "" };

export default function PriceHistory({
  accessToken,
  product,
  rights,
  onAuthExpired,
  onPricesChanged,
}) {
  const [prices, setPrices] = useState([]);
  const [formValues, setFormValues] = useState(EMPTY_PRICE);
  const [editingPrice, setEditingPrice] = useState(null);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [status, setStatus] = useState("active");
  const [counts, setCounts] = useState({ active: 0, deleted: 0, all: 0 });

  useEffect(() => {
    const controller = new AbortController();

    async function loadPrices() {
      setIsLoading(true);
      setLoadError("");
      try {
        const response = await fetch(
          `/api/products/${encodeURIComponent(product.id)}/prices?status=${status}`,
          {
            cache: "no-store",
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: controller.signal,
          },
        );
        const result = await response.json();
        if (controller.signal.aborted) return;

        if (response.status === 401) {
          onAuthExpired();
          return;
        }
        if (!response.ok) {
          throw new Error(result.error || "Price history could not be loaded.");
        }
        setPrices(result.prices);
        setCounts(result.counts);
      } catch (error) {
        if (!controller.signal.aborted && error.name !== "AbortError") {
          setLoadError(error.message || "Price history could not be loaded.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    loadPrices();
    return () => controller.abort();
  }, [accessToken, onAuthExpired, product.id, reloadKey, status]);

  function startAdd() {
    setIsFormOpen(true);
    setEditingPrice(null);
    setFormValues(EMPTY_PRICE);
    setErrors({});
    setFormError("");
    setNotice("");
  }

  function startEdit(price) {
    setIsFormOpen(true);
    setEditingPrice(price);
    setFormValues({
      amount: String(price.amount),
      effective_date: price.effective_date,
    });
    setErrors({});
    setFormError("");
    setNotice("");
  }

  async function submitPrice(event) {
    event.preventDefault();
    setErrors({});
    setFormError("");
    setNotice("");

    const validation = validatePriceInput(formValues);
    if (validation.errors) {
      setErrors(validation.errors);
      return;
    }

    setIsMutating(true);
    const endpoint = editingPrice
      ? `/api/products/${encodeURIComponent(product.id)}/prices/${encodeURIComponent(editingPrice.id)}`
      : `/api/products/${encodeURIComponent(product.id)}/prices`;
    try {
      const response = await fetch(endpoint, {
        method: editingPrice ? "PATCH" : "POST",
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
        setFormError(result.error || "You do not have permission to change prices.");
        return;
      }
      if (response.status === 409 || response.status === 422) {
        setErrors(result.errors || {});
        setFormError(result.errors ? "" : result.error);
        return;
      }
      if (!response.ok) {
        setFormError(result.error || "Price could not be saved.");
        return;
      }

      setFormValues(EMPTY_PRICE);
      setEditingPrice(null);
      setIsFormOpen(false);
      setNotice(editingPrice ? "Price updated." : "Price added.");
      setReloadKey((current) => current + 1);
      onPricesChanged();
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  async function deletePrice() {
    if (!pendingDelete) return;
    setIsMutating(true);
    setFormError("");
    try {
      const response = await fetch(
        `/api/products/${encodeURIComponent(product.id)}/prices/${encodeURIComponent(pendingDelete.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      const result = await response.json();

      if (response.status === 401) {
        onAuthExpired();
        return;
      }
      if (!response.ok) {
        setFormError(result.error || "Price could not be deleted.");
        return;
      }

      setPendingDelete(null);
      setNotice("Price deleted.");
      setReloadKey((current) => current + 1);
      onPricesChanged();
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  async function restorePrice(price) {
    setIsMutating(true);
    setFormError("");
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(product.id)}/prices/${encodeURIComponent(price.id)}`, {
        method: "POST", headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json();
      if (response.status === 401) { onAuthExpired(); return; }
      if (!response.ok) { setFormError(result.error || "Price could not be restored."); return; }
      setNotice("Price restored.");
      setReloadKey((current) => current + 1);
      onPricesChanged();
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  const inputClass =
    "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";
  const showForm = isFormOpen && (editingPrice ? rights.edit : rights.add);
  const showActions = rights.edit || rights.delete || rights.restore;
  const columnCount = 2 + (rights.metadata ? 1 : 0) + (showActions ? 1 : 0);

  return (
    <section className="price-history min-w-0 space-y-4 rounded-lg bg-slate-50 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900">Price history</h3>
          <p className="record-secondary mt-1 text-sm text-slate-600">Dated prices for {product.description}.</p>
        </div>
        <dl className="text-right text-sm">
          <dt className="record-secondary text-slate-600">Current price as of today</dt>
          <dd className="mt-1 tabular-nums text-slate-900">{formatAmount(product.current_price)}</dd>
        </dl>
      </div>
      <div className="erp-toolbar flex flex-wrap items-end gap-3">
        {rights.metadata && <label className="text-sm font-medium">
          Price status
          <select className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2" value={status} onChange={(event) => {
            setStatus(event.target.value); setIsFormOpen(false); setPendingDelete(null);
          }}>
            <option value="active">Active ({counts.active})</option><option value="deleted">Deleted ({counts.deleted})</option><option value="all">All records ({counts.all})</option>
          </select>
        </label>}
        {rights.add && !product.is_deleted && !isFormOpen && (
          <button
            className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700"
            onClick={startAdd}
            type="button"
          >
            Add price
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

      {showForm && (
        <form className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-[1fr_1fr_auto]" noValidate onSubmit={submitPrice}>
          <label className="text-sm font-medium text-slate-700" htmlFor={`price-amount-${product.id}`}>
            Amount
            <input
              aria-describedby={errors.amount ? `price-amount-error-${product.id}` : undefined}
              aria-invalid={Boolean(errors.amount)}
              className={inputClass}
              id={`price-amount-${product.id}`}
              inputMode="decimal"
              maxLength={13}
              name="amount"
              onChange={(event) => {
                setFormValues((current) => ({ ...current, amount: event.target.value }));
                setErrors((current) => ({ ...current, amount: "" }));
              }}
              value={formValues.amount}
            />
            {errors.amount && (
              <span className="mt-1 block text-sm text-rose-700" id={`price-amount-error-${product.id}`}>
                {errors.amount}
              </span>
            )}
          </label>
          <label className="text-sm font-medium text-slate-700" htmlFor={`price-date-${product.id}`}>
            Effective date
            <input
              aria-describedby={errors.effective_date ? `price-date-error-${product.id}` : undefined}
              aria-invalid={Boolean(errors.effective_date)}
              className={inputClass}
              id={`price-date-${product.id}`}
              name="effective_date"
              min="0001-01-01"
              max="9999-12-31"
              onChange={(event) => {
                setFormValues((current) => ({ ...current, effective_date: event.target.value }));
                setErrors((current) => ({ ...current, effective_date: "" }));
              }}
              type="date"
              value={formValues.effective_date}
            />
            {errors.effective_date && (
              <span className="mt-1 block text-sm text-rose-700" id={`price-date-error-${product.id}`}>
                {errors.effective_date}
              </span>
            )}
          </label>
          <div className="flex items-end gap-2">
            <button
              className="rounded-lg bg-indigo-700 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              disabled={isMutating}
              type="submit"
            >
              {isMutating ? "Saving..." : editingPrice ? "Save" : "Add"}
            </button>
            <button
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              onClick={() => {
                setEditingPrice(null);
                setFormValues(EMPTY_PRICE);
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
      {formError && !showForm && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
          {formError}
        </p>
      )}

      {pendingDelete && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
          <p className="text-sm text-rose-900">
            Delete the {formatAmount(pendingDelete.amount)} price effective {pendingDelete.effective_date}?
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
              onClick={deletePrice}
              type="button"
            >
              {isMutating ? "Deleting..." : "Delete"}
            </button>
          </div>
        </div>
      )}

      <div className="erp-table-panel min-w-0 overflow-x-auto rounded-lg border border-slate-200 bg-white" tabIndex={0} role="region" aria-label={`Price history for ${product.description}`}>
        <table className="min-w-[420px] w-full divide-y divide-slate-200 text-left text-sm">
          <caption className="sr-only">Dated prices for {product.description}</caption>
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold" scope="col">Effective date</th>
              <th className="px-4 py-3 text-right font-semibold" scope="col">Amount</th>
              {rights.metadata && <th className="px-4 py-3 font-semibold" scope="col">Status</th>}
              {showActions && (
                <th className="px-4 py-3 font-semibold" scope="col">Actions</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {prices.map((price) => (
              <tr key={price.id} className={price.is_deleted ? "bg-slate-100 text-slate-500" : ""}>
                <th className="px-4 py-3 text-left font-normal text-slate-700" scope="row">
                  <span className="text-sm">{price.effective_date}</span>
                  {price.scheduled && <span className="ml-2 rounded-full bg-blue-50 px-2 py-1 text-xs text-blue-700">Scheduled</span>}
                  {rights.metadata && <details className="record-details mt-2">
                    <summary className="cursor-pointer text-sm font-medium text-slate-600">Change details<span className="sr-only"> for price effective {price.effective_date}</span></summary>
                    <dl className="record-secondary mt-3 text-sm text-slate-600">
                      <dt className="font-medium">Stamp</dt><dd className="break-words">{formatStamp(price.stamp)}</dd>
                    </dl>
                  </details>}
                </th>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-900">
                  {formatAmount(price.amount)}
                </td>
                {rights.metadata && <td className="px-4 py-3">{price.status}</td>}
                {showActions && (
                  <td className="px-4 py-3">
                    <div className="row-actions flex flex-wrap items-center gap-3">
                      {rights.edit && !price.is_deleted && (
                        <button
                          className="font-medium text-indigo-700 hover:text-indigo-900"
                          onClick={() => startEdit(price)}
                          type="button"
                        >
                          Edit
                        </button>
                      )}
                      {rights.delete && !price.is_deleted && (
                        <button
                          className="font-medium text-rose-700 hover:text-rose-900"
                          onClick={() => setPendingDelete(price)}
                          type="button"
                        >
                          Delete
                        </button>
                      )}
                      {rights.restore && price.is_deleted && <button
                        className="font-medium text-emerald-700 disabled:opacity-50" disabled={isMutating}
                        onClick={() => restorePrice(price)} type="button">Restore</button>}
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {!isLoading && !loadError && prices.length === 0 && (
              <tr>
                <td
                  className="px-4 py-8 text-center text-slate-500"
                  colSpan={columnCount}
                >
                  No prices have been recorded.
                </td>
              </tr>
            )}
            {isLoading && (
              <tr>
                <td
                  className="px-4 py-8 text-center text-slate-500"
                  colSpan={columnCount}
                >
                  Loading price history...
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
