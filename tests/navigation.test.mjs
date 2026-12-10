import assert from "node:assert/strict";
import test from "node:test";
import { availableWorkspaces } from "../app/lib/navigation.mjs";

test("workspace search only returns explicitly available modules", () => {
  const modules = { customers: true, products: true, users: "true", reports: false };
  assert.deepEqual(availableWorkspaces(modules, "  CUSTOMER ").map(({ id }) => id), ["customers"]);
  assert.deepEqual(availableWorkspaces(modules, "prices").map(({ id }) => id), ["products"]);
  assert.deepEqual(availableWorkspaces(modules, "user"), []);
  assert.deepEqual(availableWorkspaces(null), []);
});
