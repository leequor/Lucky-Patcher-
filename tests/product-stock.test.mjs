import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { validateProductStockInput } from "../app/lib/product-stock-validation.mjs";

test("stock counts require explicit whole units, a version and a reason without extra fields", () => {
  for (const input of [null, [], {}, { stockOnHand: null, expectedVersion: null, reason: "Count" },
    { stockOnHand: "-1", expectedVersion: null, reason: "Count" }, { stockOnHand: "1.5", expectedVersion: null, reason: "Count" },
    { stockOnHand: "1e3", expectedVersion: null, reason: "Count" }, { stockOnHand: 1, expectedVersion: null, reason: "Count" },
    { stockOnHand: "100000000000", expectedVersion: null, reason: "Count" }, { stockOnHand: "1", reason: "Count" },
    { stockOnHand: "1", expectedVersion: -1, reason: "Count" }, { stockOnHand: "1", expectedVersion: "0", reason: "Count" },
    { stockOnHand: "1", expectedVersion: Number.MAX_SAFE_INTEGER+1, reason: "Count" }, { stockOnHand: "1", expectedVersion: null, reason: "Count\nforged" },
    { stockOnHand: "1", expectedVersion: null, reason: " " }, { stockOnHand: "1", expectedVersion: null, reason: "a".repeat(201) },
    { stockOnHand: "1", expectedVersion: null, reason: "Count", is_deleted: false }]) assert.ok(validateProductStockInput(input).error);
  for (const stockOnHand of ["0", "1", "99999999999"]) {
    assert.deepEqual(validateProductStockInput({ stockOnHand, expectedVersion: null, reason: " Opening count " }).value,
      { stockOnHand, expectedVersion: null, reason: "Opening count" });
  }
});

const file = new URL("../app/api/products/[id]/stock/route.js", import.meta.url);
let source = await readFile(file, "utf8");
source = source.replace(/import \{ authorizeProductRight \} from "[^"]+";/, "const authorizeProductRight = (...args) => globalThis.__stockAccess(...args);")
  .replace(/from "(\.\.[^"]+\.mjs)"/g, (_match, path) => `from ${JSON.stringify(new URL(path, file).href)}`);
const { PATCH } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
let options, calls;
function setup(overrides = {}) {
  calls = []; options = { role: "admin", data: { productCode: "STOCK1", stockOnHand: 5, stockVersion: 1 }, ...overrides };
  globalThis.__stockAccess = async (_request, right) => {
    assert.equal(right, "edit");
    return options.denied ? { response: Response.json({ error: "Denied" }, { status: options.denied }) }
      : { profile: { role: options.role }, supabase: { async rpc(name, args) { calls.push([name, args]); return { data: options.data, error: options.error }; } } };
  };
}
const body = { stockOnHand: "5", expectedVersion: null, reason: "Opening physical count" };
const request = (input = body) => new Request("https://erp.test/api/products/STOCK1/stock", { method: "PATCH", body: JSON.stringify(input) });
const context = (id = "STOCK1") => ({ params: Promise.resolve({ id }) });
test("stock route gates before RPC and only posts the bounded audited count contract", async () => {
  setup({ denied: 401 }); assert.equal((await PATCH(request(), context())).status, 401); assert.deepEqual(calls, []);
  setup({ role: "user" }); assert.equal((await PATCH(request(), context())).status, 403); assert.deepEqual(calls, []);
  setup(); assert.equal((await PATCH(request(), context("x".repeat(21)))).status, 400); assert.deepEqual(calls, []);
  setup(); assert.equal((await PATCH(request({ ...body, quantity: 5 }), context())).status, 422); assert.deepEqual(calls, []);
  setup(); const response = await PATCH(request(), context());
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { stock: options.data });
  assert.deepEqual(calls, [["erp_set_product_stock", { p_prodcode: "STOCK1", p_on_hand: "5", p_expected_version: null, p_reason: body.reason }]]);
});
test("stock route returns conflicts for stale counts and never claims incomplete results succeeded", async () => {
  for (const [code, status] of [["40001", 409], ["23514", 409], ["22023", 422], ["42501", 403], ["P0002", 404], ["XX000", 502]]) {
    setup({ error: { code, message: "private-database-details" } });
    const response = await PATCH(request(), context()); assert.equal(response.status, status);
    assert.doesNotMatch(JSON.stringify(await response.json()), /private-database-details/);
  }
  for (const data of [null, { productCode: "STOCK1", stockOnHand: null, stockVersion: 1 },
    { productCode: "STOCK1", stockOnHand: 100000000000, stockVersion: 1 },
    { productCode: "OTHER", stockOnHand: 1, stockVersion: 1 }, { productCode: "STOCK1", stockOnHand: 1, stockVersion: null }]) {
    setup({ data }); assert.equal((await PATCH(request(), context())).status, 502);
  }
});
