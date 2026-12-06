import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { escapeSaleSearch, parseSaleListParams } from "../app/lib/sale-query.mjs";

describe("sale list query", () => {
  it("defaults and parses search and pagination", () => {
    assert.deepEqual(
      parseSaleListParams(new URLSearchParams("search=S0001&page=2&pageSize=10")),
      {
        filters: { search: "S0001", status: "active", page: 2, pageSize: 10 },
      },
    );
  });

  it("rejects malformed pagination and overly long search", () => {
    assert.match(
      parseSaleListParams(new URLSearchParams("page=0")).error,
      /positive whole number/,
    );
    assert.match(
      parseSaleListParams(new URLSearchParams(`search=${"x".repeat(101)}`)).error,
      /100 characters/,
    );
  });

  it("escapes wildcard characters", () => {
    assert.equal(escapeSaleSearch("S%_\\*"), "S\\%_\\\\\\*");
  });
});
