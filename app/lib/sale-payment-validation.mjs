import { saleCents, saleMoney } from "./sale-money.mjs";
import { businessDate } from "./business-time.mjs";
import { hasUnexpectedSaleFields, isValidSaleDate } from "./sale-validation.mjs";

export const SALE_PAYMENT_METHODS = [
  "cash",
  "card",
  "bank_transfer",
  "check",
  "other",
];

export const isValidPaymentDate = isValidSaleDate;

export function validateSalePaymentInput(input) {
  const paymentDate =
    typeof input?.paymentDate === "string" ? input.paymentDate.trim() : "";
  const amountText =
    typeof input?.amount === "string"
      ? input.amount.trim()
      : typeof input?.amount === "number"
        ? String(input.amount)
        : "";
  const method =
    typeof input?.method === "string" ? input.method.trim().toLowerCase() : "";
  const reference =
    typeof input?.reference === "string" ? input.reference.trim() : "";
  const errors = {};
  const cents = saleCents(amountText);
  if (hasUnexpectedSaleFields(input, ["paymentDate", "amount", "method", "reference", "requestId"])) {
    errors.form = "Submit only payment date, amount, method, reference, and request ID.";
  }

  if (!isValidPaymentDate(paymentDate)) {
    errors.paymentDate = "Enter a valid payment date.";
  } else if (paymentDate > businessDate()) {
    errors.paymentDate = "Payment date cannot be in the future.";
  }
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(amountText)) {
    errors.amount = "Enter a positive amount with at most two decimal places.";
  } else if (cents === 0) {
    errors.amount = "Amount must be greater than zero.";
  } else if (cents === null) {
    errors.amount = "Amount is too large.";
  }
  if (!SALE_PAYMENT_METHODS.includes(method)) {
    errors.method = "Choose a payment method.";
  }
  if (reference.length > 100) {
    errors.reference = "Reference must be 100 characters or fewer.";
  } else if (input?.reference !== undefined && input.reference !== null && typeof input.reference !== "string") {
    errors.reference = "Enter a text reference.";
  }
  if (input?.requestId !== undefined && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.requestId)) {
    errors.form = "Use a valid payment request ID.";
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    value: {
      paymentDate,
      amount: saleMoney(cents),
      method,
      reference: reference || null,
      ...(input?.requestId ? { requestId: input.requestId } : {}),
    },
  };
}
