import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateSalePaymentInput } from "../app/lib/sale-payment-validation.mjs";

describe("sale payment validation", () => {
  it("accepts a payment date, amount, method, and optional reference", () => {
    assert.deepEqual(
      validateSalePaymentInput({
        paymentDate: "2026-12-06",
        amount: "1250.50",
        method: "card",
        reference: "POS-123",
      }),
      {
        value: {
          paymentDate: "2026-12-06",
          amount: "1250.50",
          method: "card",
          reference: "POS-123",
        },
      },
    );
  });

  it("rejects invalid dates, amounts, and methods", () => {
    const result = validateSalePaymentInput({
      paymentDate: "2026-02-30",
      amount: "-1",
      method: "unknown",
      reference: "",
    });
    assert.ok(result.errors.paymentDate);
    assert.ok(result.errors.amount);
    assert.ok(result.errors.method);
  });
});
