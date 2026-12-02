import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateEmployeeInput } from "../app/lib/employee-validation.mjs";

describe("employee validation", () => {
  it("validates and normalizes add input", () => {
    assert.deepEqual(
      validateEmployeeInput({
        name: "  Ada Lovelace ",
        email: " ADA@EXAMPLE.COM ",
        role: " Admin ",
        password: "secret1",
      }),
      {
        value: {
          name: "Ada Lovelace",
          email: "ada@example.com",
          role: "admin",
          password: "secret1",
          service_date: null,
          separation_date: null,
        },
      },
    );
  });

  it("does not require a password when editing", () => {
    assert.deepEqual(
      validateEmployeeInput(
        { name: "Ada Lovelace", email: "ada@example.com", role: "user" },
        { editing: true },
      ),
      {
        value: {
          name: "Ada Lovelace",
          email: "ada@example.com",
          role: "user",
          service_date: null,
          separation_date: null,
        },
      },
    );
  });

  it("returns required-field errors", () => {
    const result = validateEmployeeInput({ name: "", email: "bad", role: "guest", password: "x" });
    assert.ok(result.errors.name);
    assert.ok(result.errors.email);
    assert.ok(result.errors.role);
    assert.ok(result.errors.password);
  });
});
