// Matches NUMERIC(12,2); every supported amount fits exactly in integer cents.
export const MAX_SALE_CENTS = 999_999_999_999;

export function saleCents(value) {
  const text = typeof value === "string" ? value.trim() : String(value);
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  if (whole.length > 10) return null;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= MAX_SALE_CENTS ? cents : null;
}

export function saleMoney(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_SALE_CENTS) {
    throw new RangeError("Amount is outside the supported range.");
  }
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
