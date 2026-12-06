export const SALE_PAYMENT_METHODS = [
  "cash",
  "card",
  "bank_transfer",
  "check",
  "other",
];

export function isValidPaymentDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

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

  if (!isValidPaymentDate(paymentDate)) {
    errors.paymentDate = "Enter a valid payment date.";
  }
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(amountText)) {
    errors.amount = "Enter a positive amount with at most two decimal places.";
  } else if (Number(amountText) <= 0) {
    errors.amount = "Amount must be greater than zero.";
  } else if (!Number.isSafeInteger(Math.round(Number(amountText) * 100))) {
    errors.amount = "Amount is too large.";
  }
  if (!SALE_PAYMENT_METHODS.includes(method)) {
    errors.method = "Choose a payment method.";
  }
  if (reference.length > 100) {
    errors.reference = "Reference must be 100 characters or fewer.";
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    value: {
      paymentDate,
      amount: amountText,
      method,
      reference: reference || null,
    },
  };
}
