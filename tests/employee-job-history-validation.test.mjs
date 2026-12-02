import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateEmployeeJobHistoryInput } from "../app/lib/employee-job-history-validation.mjs";

describe("employee job history validation", () => {
  it("accepts a promotion with an effective date and salary", () => {
    assert.deepEqual(
      validateEmployeeJobHistoryInput({
        effectiveDate: "2026-12-01",
        jobCode: "DEV",
        departmentCode: "ENG",
        action: "promotion",
        salary: "75000.50",
      }),
      {
        value: {
          effectiveDate: "2026-12-01",
          jobCode: "DEV",
          departmentCode: "ENG",
          action: "promotion",
          salary: "75000.50",
        },
      },
    );
  });

  it("rejects invalid dates, actions, jobs, and salaries", () => {
    const result = validateEmployeeJobHistoryInput({
      effectiveDate: "2026-02-30",
      jobCode: "",
      departmentCode: "",
      action: "other",
      salary: "-1",
    });
    assert.ok(result.errors.effectiveDate);
    assert.ok(result.errors.jobCode);
    assert.ok(result.errors.action);
    assert.ok(result.errors.salary);
  });
});
