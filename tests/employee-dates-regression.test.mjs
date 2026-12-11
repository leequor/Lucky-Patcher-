import assert from "node:assert/strict";
import { test } from "node:test";
import { validateEmployeeInput } from "../app/lib/employee-validation.mjs";
import { validateEmployeeJobHistoryInput } from "../app/lib/employee-job-history-validation.mjs";

const profile = { empno: "E-001", firstname: "Ada", lastname: "Lovelace", gender: "F", birthdate: "1990-01-01" };

test("employee dates reject real calendar overflow, including the API snake case payload", () => {
  for (const serviceDate of ["2026-02-31", "2026-04-31", "0000-01-01", "2026-13-01"]) {
    assert.ok(validateEmployeeInput({ ...profile, serviceDate }).errors?.hiredate);
    assert.ok(validateEmployeeInput({ ...profile, service_date: serviceDate }).errors?.hiredate);
  }
  assert.equal(validateEmployeeInput({ ...profile, service_date: "2024-02-29" }).value?.hiredate, "2024-02-29");
});

test("service and separation dates survive form serialization and enforce order", () => {
  const first = validateEmployeeInput({ ...profile, serviceDate: "2026-01-01", separationDate: "2026-03-01" }, { editing: true });
  assert.equal(validateEmployeeInput(first.value).value?.sepdate, "2026-03-01");
  assert.ok(validateEmployeeInput({ ...profile, serviceDate: "2026-12-01", separationDate: "2026-11-30" }).errors?.sepdate);
  assert.ok(validateEmployeeInput({ ...profile, serviceDate: "2026-01-01", birthdate: "2026-01-01" }).errors?.birthdate);
});

test("legacy gender labels normalize to the existing employee form codes", () => {
  for (const [gender, expected] of [["male", "M"], ["Female", "F"], ["OTHER", "O"], ["M", "M"]]) {
    assert.equal(validateEmployeeInput({ ...profile, gender, serviceDate: "2026-01-01" }).value?.gender, expected);
  }
  assert.ok(validateEmployeeInput({ ...profile, gender: "unknown", serviceDate: "2026-01-01" }).errors?.gender);
});

test("salary validation respects reference numeric(10,2), with a department and calendar date", () => {
  const row = { effectiveDate: "2026-12-01", jobCode: "DEV", departmentCode: "ENG", action: "promotion", salary: "99999999.99" };
  assert.ok(validateEmployeeJobHistoryInput(row).value);
  assert.ok(validateEmployeeJobHistoryInput({ ...row, salary: "100000000" }).errors?.salary);
  assert.ok(validateEmployeeJobHistoryInput({ ...row, departmentCode: "" }).errors?.departmentCode);
  assert.ok(validateEmployeeJobHistoryInput({ ...row, effectiveDate: "0000-01-01" }).errors?.effectiveDate);
  assert.ok(validateEmployeeJobHistoryInput({ ...row, effectiveDate: "2026-01-01" }, { hiredate: "2026-01-02" }).errors?.effectiveDate);
  assert.ok(validateEmployeeJobHistoryInput(row, { hiredate: "2026-01-01", sepdate: "2026-12-01" }).errors?.effectiveDate);
  assert.ok(validateEmployeeJobHistoryInput(row, { hiredate: "2026-01-01", sepdate: "2026-12-02" }).value);
});
