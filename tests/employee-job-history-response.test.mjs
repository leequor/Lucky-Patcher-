import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { employeeJobHistoryMutationResponse } from "../app/lib/employee-job-history-response.mjs";

describe("employee job history mutation responses", () => {
  it("confirms a write without returning protected history or salary data", async () => {
    const response = employeeJobHistoryMutationResponse(201);

    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { success: true });
  });
});
