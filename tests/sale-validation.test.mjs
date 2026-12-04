import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateSaleInput } from "../app/lib/sale-validation.mjs";

describe("sale header validation", () => {
  it("accepts a customer, salesperson, and sale date", () => {
    assert.deepEqual(
      validateSaleInput({
        customerCode: "C001",
        salespersonId: "7f4f8d9c-2e9d-4fc7-a4e8-6ca6da871c31",
        saleDate: "2026-12-04",
      }),
      {
        value: {
          customerCode: "C001",
          salespersonId: "7f4f8d9c-2e9d-4fc7-a4e8-6ca6da871c31",
          saleDate: "2026-12-04",
        },
      },
    );
  });

  it("requires dropdown selections and a valid date", () => {
    const result = validateSaleInput({
      customerCode: "",
      salespersonId: "",
      saleDate: "2026-02-30",
    });

    assert.ok(result.errors.customerCode);
    assert.ok(result.errors.salespersonId);
    assert.ok(result.errors.saleDate);
  });
});
