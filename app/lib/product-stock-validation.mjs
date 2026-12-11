export function validateProductStockInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)
    || Object.keys(input).some((key) => !["stockOnHand", "expectedVersion", "reason"].includes(key))
    || typeof input.stockOnHand !== "string" || !/^(0|[1-9][0-9]{0,10})$/.test(input.stockOnHand)
    || !Object.hasOwn(input, "expectedVersion") || input.expectedVersion !== null && (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0)
    || typeof input.reason !== "string" || !input.reason.trim() || input.reason.trim().length > 200 || /[\u0000-\u001f\u007f]/.test(input.reason)) {
    return { error: "Enter a whole stock count from 0 to 99999999999, a count reason, and reload before changing stale counts." };
  }
  return { value: { stockOnHand: input.stockOnHand, expectedVersion: input.expectedVersion, reason: input.reason.trim() } };
}
