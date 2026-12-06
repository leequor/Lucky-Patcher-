import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateSaleDetailInput } from "../app/lib/sale-detail-validation.mjs";

describe("sale detail validation", () => {
  it("accepts a product and positive whole-number quantity", () => {
    assert.deepEqual(
      validateSaleDetailInput({ productCode: "DM9001", quantity: "2" }),
      { value: { productCode: "DM9001", quantity: "2" } },
    );
  });

  it("rejects missing products and invalid quantities", () => {
    const result = validateSaleDetailInput({ productCode: "", quantity: "0" });
    assert.ok(result.errors.productCode);
    assert.ok(result.errors.quantity);
  });
});
