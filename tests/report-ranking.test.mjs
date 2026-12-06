import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseReportParams } from "../app/lib/report-ranking.mjs";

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
