import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseAuditParams } from "../app/lib/audit-query.mjs";

describe("audit log query", () => {
  it("defaults pagination and parses filters", () => {
    assert.deepEqual(
      parseAuditParams(new URLSearchParams("entityType=sale&action=update&page=2&pageSize=10")),
      {
        filters: {
          entityType: "sale",
          action: "update",
          search: "",
          page: 2,
          pageSize: 10,
        },
      },
    );
  });

  it("rejects invalid pagination and actions", () => {
    assert.match(parseAuditParams(new URLSearchParams("page=0")).error, /positive whole/);
    assert.match(parseAuditParams(new URLSearchParams("action=unknown")).error, /valid audit action/);
  });

  it("accepts access changes and setup-link audit events", () => {
    for (const action of ["access_update", "setup_link_issued", "setup_link_published"]) {
      assert.equal(parseAuditParams(new URLSearchParams({ action })).filters?.action, action);
    }
  });

  it("rejects unsafe page offsets and non-decimal page syntax", () => {
    for (const value of ["1e2", "0x10", "1.0", "9007199254740991"]) {
      assert.ok(parseAuditParams(new URLSearchParams({ page: value })).error, value);
    }
  });
});
