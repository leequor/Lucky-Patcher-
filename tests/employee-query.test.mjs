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
      role: "admin",
      status: "deleted",
    });
    assert.deepEqual(parseEmployeeListParams(params), {
      filters: { search: "Admin", role: "admin", status: "deleted", page: 2, pageSize: 20 },
    });
  });

  it("rejects invalid pagination and role", () => {
    assert.equal(
      parseEmployeeListParams(new URLSearchParams({ page: "0" })).error,
      "Page must be a positive integer.",
    );
    assert.equal(
      parseEmployeeListParams(new URLSearchParams({ role: "guest" })).error,
      "Choose a valid employee role.",
    );
  });

  it("escapes wildcard characters", () => {
    assert.equal(escapeEmployeeSearch("HR*100%"), "HR\\*100\\%");
  });
});
