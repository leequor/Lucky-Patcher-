import { test } from "node:test";
import assert from "node:assert/strict";
import { saleCents, saleMoney, MAX_SALE_CENTS } from "../app/lib/sale-money.mjs";
import { validateSaleInput } from "../app/lib/sale-validation.mjs";
import { validateSaleDetailInput } from "../app/lib/sale-detail-validation.mjs";
import { validateSalePaymentInput } from "../app/lib/sale-payment-validation.mjs";
import { parseSaleListParams } from "../app/lib/sale-query.mjs";

const header = { customerCode: "C001", salespersonId: "7f4f8d9c-2e9d-4fc7-a4e8-6ca6da871c31", saleDate: "2026-12-01" };
const payment = { paymentDate: "2026-12-01", amount: "0.29", method: "cash", reference: "" };

test("cents preserve decimal inputs, boundary values and a penny balance", () => {
  assert.equal(saleCents("0.29"), 29); // 0.29 * 100 is not an exact binary float.
  assert.equal(saleCents("1.01"), 101);
  assert.equal(saleMoney(saleCents("0.10") + saleCents("0.20")), "0.30");
  assert.equal(saleMoney(saleCents("234.50") - saleCents("234.49")), "0.01");
  assert.equal(saleCents("9999999999.99"), MAX_SALE_CENTS);
  assert.equal(saleMoney(MAX_SALE_CENTS), "9999999999.99");
  for (const amount of ["10000000000", "90071992547409.91", "1.001", "1e3", "-1", "Infinity", "NaN", "01", "", null, true, {}]) {
    assert.equal(saleCents(amount), null, String(amount));
  }
  for (const amount of [-1, 0.1, MAX_SALE_CENTS + 1, NaN]) assert.throws(() => saleMoney(amount), RangeError);
});

test("header rejects forged state/total/identity and invalid foreign-key/date inputs", () => {
  for (const key of ["id", "transactionNumber", "saleno", "stamp", "isDeleted", "total", "paid", "balance"]) {
    assert.ok(validateSaleInput({ ...header, [key]: "forged" }).errors.form, key);
  }
  assert.ok(validateSaleInput({ ...header, salespersonId: "not/an/employee" }).errors.salespersonId);
  assert.equal(validateSaleInput({ ...header, salespersonId: "E-001" }).value.salespersonId, "E-001");
  assert.ok(validateSaleInput({ ...header, customerCode: "x".repeat(21) }).errors.customerCode);
  for (const date of ["2026-02-30", "0000-01-01", "9999-01-01", "2026-1-01", "2026-01-01T00:00:00Z"]) {
    assert.ok(validateSaleInput({ ...header, saleDate: date }).errors.saleDate, date);
  }
  assert.ok(validateSaleInput([]).errors.form);
});

test("details reject forged prices and fractional item quantities", () => {
  const detail = { productCode: "P001", quantity: "2" };
  for (const key of ["unitPrice", "unitprice", "lineTotal", "saleno", "is_deleted", "stamp"]) {
    assert.ok(validateSaleDetailInput({ ...detail, [key]: 1 }).errors.form, key);
  }
  for (const quantity of ["0", "-1", "1e2", "01.5", "1.2", "1.00001", "0.000001", "99999999999.999999", "1.0000001", "100000000000", 0.1, true, null]) {
    assert.ok(validateSaleDetailInput({ ...detail, quantity }).errors.quantity, String(quantity));
  }
  assert.equal(validateSaleDetailInput({ ...detail, quantity: "1" }).value.quantity, "1");
  assert.equal(validateSaleDetailInput({ ...detail, quantity: "99999999999" }).value.quantity, "99999999999");
});

test("payment validation preserves exact decimals and rejects precision, overflow, date and field forgery", () => {
  assert.equal(validateSalePaymentInput({ ...payment, amount: "1.1" }).value.amount, "1.10");
  for (const amount of ["0", "-0.01", "0.001", "10000000000", "1e2", "NaN"]) {
    assert.ok(validateSalePaymentInput({ ...payment, amount }).errors.amount, amount);
  }
  assert.ok(validateSalePaymentInput({ ...payment, paymentDate: "9999-01-01" }).errors.paymentDate);
  assert.ok(validateSalePaymentInput({ ...payment, receiptNumber: "OR-forged" }).errors.form);
  assert.ok(validateSalePaymentInput({ ...payment, requestId: "not-a-uuid" }).errors.form);
  assert.ok(validateSalePaymentInput({ ...payment, reference: {} }).errors.reference);
});

test("paging rejects unsafe integers, exponent syntax and SQL-injection-like statuses", () => {
  for (const query of ["page=9007199254740992", "page=21474837", "page=1e2", "pageSize=1e2", "pageSize=101", "status=all%27%20OR%20true"]) {
    assert.ok(parseSaleListParams(new URLSearchParams(query)).error, query);
  }
  assert.equal(parseSaleListParams(new URLSearchParams("search=C001%2Cis_deleted.eq.true&status=all")).filters.search, "C001,is_deleted.eq.true");
});
