import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseReportParams } from "../app/lib/report-ranking.mjs";
import { aggregateBalances } from "../app/lib/report-ranking.mjs";

describe("report ranking parameters", () => {
  it("accepts a top-N limit and date range", () => {
    assert.deepEqual(
      parseReportParams(new URLSearchParams("limit=5&startDate=2026-01-01&endDate=2026-12-31")),
      { filters: { limit: 5, startDate: "2026-01-01", endDate: "2026-12-31" } },
    );
  });

  it("rejects invalid limits and date ranges", () => {
    assert.match(parseReportParams(new URLSearchParams("limit=101")).error, /Top N/);
    assert.match(
      parseReportParams(new URLSearchParams("startDate=2026-12-31&endDate=2026-01-01")).error,
      /Start date/,
    );
  });
});

describe("sale balance aggregation", () => {
  it("calculates per-sale and per-customer totals and balances", () => {
    const result = aggregateBalances(
      [
        { saleno: "S000001", custno: "C001", saledate: "2026-12-01", customer: { custname: "Acme" } },
        { saleno: "S000002", custno: "C001", saledate: "2026-12-02", customer: { custname: "Acme" } },
      ],
      [
        { saleno: "S000001", quantity: 2, unitprice: 50 },
        { saleno: "S000002", quantity: 1, unitprice: 75 },
      ],
      [
        { saleno: "S000001", amount: 40 },
        { saleno: "S000002", amount: 25 },
      ],
    );

    assert.equal(result.sales[0].total, 100);
    assert.equal(result.sales[0].paid, 40);
    assert.equal(result.sales[0].balance, 60);
    assert.equal(result.customers[0].total, 175);
    assert.equal(result.customers[0].paid, 65);
    assert.equal(result.customers[0].balance, 110);
  });
});
