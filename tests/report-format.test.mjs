import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatReportMoney,
  formatReportStatus,
} from "../app/lib/report-format.mjs";

describe("report formatting", () => {
  it("formats report money and missing values", () => {
    assert.equal(formatReportMoney("1250.5"), "1,250.50");
    assert.equal(formatReportMoney(null), "-");
  });

  it("formats active and deleted employee status", () => {
    assert.equal(formatReportStatus({ is_deleted: false }), "Active");
    assert.equal(formatReportStatus({ is_deleted: true }), "Deleted");
  });
});
