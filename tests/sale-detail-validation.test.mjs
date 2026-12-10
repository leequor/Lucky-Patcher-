import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateSaleDetailInput } from "../app/lib/sale-detail-validation.mjs";

describe("sale detail validation", () => {
  it("accepts a product and exact fractional quantity", () => {
    assert.deepEqual(
      validateSaleDetailInput({ productCode: "DM9001", quantity: "0.250000" }),
      { value: { productCode: "DM9001", quantity: "0.25" } },
    );
  });

  it("rejects missing products and invalid quantities", () => {
    const result = validateSaleDetailInput({ productCode: "", quantity: "0" });
    assert.ok(result.errors.productCode);
    assert.ok(result.errors.quantity);
  });

  it("rejects imprecise numeric and unsupported quantity representations", () => {
    for (const quantity of [0.1, "1e2", ".5", "01.5", "1.0000001", "100000000000", "0.000000"]) {
      assert.ok(validateSaleDetailInput({ productCode: "DM9001", quantity }).errors.quantity, String(quantity));
    }
  });
});
