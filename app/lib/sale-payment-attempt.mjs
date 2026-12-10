import { saleCents, saleMoney } from "./sale-money.mjs";
import { validateSalePaymentInput } from "./sale-payment-validation.mjs";

export function readSalePaymentAttempt(saved) {
  try {
    const input = JSON.parse(saved);
    if (typeof input?.requestId !== "string") return null;
    const { value } = validateSalePaymentInput(input);
    return value ? Object.freeze(value) : null;
  } catch { return null; }
}

export function prepareSalePayment(values, balance, saleDate, attempt = null) {
  // A retry asks the server for the original outcome, even after a full payment.
  if (attempt) return { value: attempt, retry: true };
  const validation = validateSalePaymentInput(values);
  const errors = { ...validation.errors };
  const cents = saleCents(balance);
  if (cents === null) errors.form = "Reload saved totals before recording a payment.";
  if (values?.paymentDate && values.paymentDate < saleDate) {
    errors.paymentDate = "Payment date cannot be before the sale date.";
  }
  if (validation.value && cents !== null && saleCents(validation.value.amount) > cents) {
    errors.amount = `Payment cannot exceed the remaining balance of ${balance}.`;
  }
  if (Object.keys(errors).length) return { errors };
  return { value: validation.value, remainingBalance: saleMoney(cents - saleCents(validation.value.amount)) };
}

export function salePaymentOutcome(response, result) {
  if (response.ok && result?.success === true && typeof result.receiptNumber === "string" && result.receiptNumber.trim()) {
    return "confirmed";
  }
  // Auth/transport failures cannot settle an earlier uncertain request. The RPC
  // also explicitly asks deadlock/serialization retries to keep the same ID.
  if ([400, 404, 409, 422].includes(response.status) && typeof result?.error === "string" && result.error.trim()
    && !result.error.includes("same payment request ID")) return "rejected";
  return "uncertain";
}
