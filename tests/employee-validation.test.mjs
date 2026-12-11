import { test } from "node:test";
import assert from "node:assert/strict";
import { validateEmployeeInput } from "../app/lib/employee-validation.mjs";

const employee = { empno: " E-001 ", firstname: " Ada ", lastname: " Lovelace ", gender: "F", birthdate: "1990-01-01", hiredate: "2026-01-01" };
test("standalone employee input preserves master fields without auth account fields", () => {
  assert.deepEqual(validateEmployeeInput({ ...employee, email: "ignored@example.com", role: "superadmin", password: "ignored", account_status: "active" }), {
    value: { empno: "E-001", firstname: "Ada", lastname: "Lovelace", gender: "F", birthdate: "1990-01-01", hiredate: "2026-01-01", sepdate: null },
  });
});
test("employee aliases serialize without losing dates or names", () => {
  const result = validateEmployeeInput({ empno: "E-001", firstName: "Ada", lastName: "Lovelace", gender: "F", birthDate: "1990-01-01", serviceDate: "2026-01-01", separationDate: "2026-12-01" });
  assert.deepEqual(validateEmployeeInput(result.value), result);
});
test("employee fields and gender are required with strict limits", () => {
  const errors = validateEmployeeInput({}).errors;
  for (const key of ["empno", "firstname", "lastname", "gender", "birthdate", "hiredate"]) assert.ok(errors[key]);
  assert.ok(validateEmployeeInput({ ...employee, gender: "unknown" }).errors.gender);
});

test("malformed optional separation dates are rejected rather than silently cleared", () => {
  for (const sepdate of [123, false, [], {}]) {
    assert.ok(validateEmployeeInput({ ...employee, sepdate }).errors?.sepdate);
  }
  assert.equal(validateEmployeeInput({ ...employee, sepdate: null }).value?.sepdate, null);
});
