import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  escapeEmployeeSearch,
  parseEmployeeListParams,
} from "../app/lib/employee-query.mjs";

describe("employee list query", () => {
  it("parses and trims list filters", () => {
    const params = new URLSearchParams({
      page: "2",
      pageSize: "20",
      search: " Admin ",
      status: "deleted",
    });
    assert.deepEqual(parseEmployeeListParams(params), {
      filters: { search: "Admin", status: "deleted", page: 2, pageSize: 20 },
    });
  });

  it("ignores legacy login-role filters for standalone employee records", () => {
    assert.deepEqual(parseEmployeeListParams(new URLSearchParams({ role: "admin" })), {
      filters: { search: "", status: "active", page: 1, pageSize: 20 },
    });
  });

  it("rejects invalid pagination", () => {
    assert.equal(
      parseEmployeeListParams(new URLSearchParams({ page: "0" })).error,
      "Page must be a positive integer.",
    );
  });

  it("escapes wildcard characters", () => {
    assert.equal(escapeEmployeeSearch("HR*100%"), "HR\\*100\\%");
  });
});
