import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidEffectiveDate, validatePriceInput } from "../app/lib/price-validation.mjs";
import { validateCustomerInput } from "../app/lib/customer-validation.mjs";
import { validateProductInput } from "../app/lib/product-validation.mjs";

test("price limits match NUMERIC(12,2) without silent rounding", () => {
  for (const amount of ["-0.01", "1.001", "10000000000", "1e3", "NaN", Infinity, null, true]) {
    assert.ok(validatePriceInput({ amount, effective_date: "2026-12-10" }).errors?.amount, String(amount));
  }
  for (const amount of ["0", "0.00", "9999999999.99", 12.5]) {
    assert.ok(validatePriceInput({ amount, effective_date: "2026-12-10" }).value, String(amount));
  }
});

test("legacy terms and units map without changing record identities", () => {
  for (const [code, label] of [["30D", "Net 30"], ["45D", "Net 45"], ["COD", "COD"], ["Net 15", "Net 15"]]) {
    assert.equal(validateCustomerInput({ code: "C0001", name: "Customer", address: "123 Main St", pay_terms: code }).value.pay_terms, label);
  }
  for (const [code, label] of [["pc", "piece"], ["ea", "each"], ["mtr", "meter"], ["metre", "meter"], ["pkg", "pack"], ["ltr", "liter"]]) {
    const product = validateProductInput({ code: "AD0001", description: "Product", unit: code }).value;
    assert.equal(product.unit, label);
    assert.equal(product.code, "AD0001");
  }
});

test("dates reject PostgreSQL-incompatible year zero and impossible days", () => {
  for (const date of ["0000-01-01", "2026-02-29", "2026-04-31", "2026-13-01", "2026-12-00", "infinity"]) {
    assert.equal(isValidEffectiveDate(date), false, date);
  }
  for (const date of ["0001-01-01", "2024-02-29", "9999-12-31"]) {
    assert.equal(isValidEffectiveDate(date), true, date);
  }
});
