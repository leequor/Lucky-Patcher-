import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// Import the real route handlers without Next/Supabase packages or a server.
// Only the authorization boundary is replaced; all validation/response helpers
// are the actual modules. Tests run serially because the stub is process-local.
async function route(path) {
  const url = new URL(`../app/api/${path}/route.js`, import.meta.url);
  let source = await readFile(url, "utf8");
  source = source.replace(/from "([^"]+)"/g, (match, specifier) => {
    if (/\/(customer|product)-access$/.test(specifier)) {
      const stub = ["authorizeCustomerRight", "authorizeProductRight", "authorizeProductPriceRight"]
        .map((name) => `export const ${name} = (...args) => globalThis.catalogueAuthorize(...args);`).join("\n");
      return `from "data:text/javascript;base64,${Buffer.from(stub).toString("base64")}"`;
    }
    return `from "${new URL(specifier, url).href}"`;
  });
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

function request(path, method = "GET", body) {
  return new Request(`http://localhost/api/${path}`, {
    method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
}

function stubDatabase(result) {
  const calls = [];
  const query = {};
  for (const method of ["from", "insert", "update", "eq", "select"]) {
    query[method] = (...args) => { calls.push([method, ...args]); return query; };
  }
  query.single = query.maybeSingle = async () => result;
  query.rpc = async (...args) => { calls.push(["rpc", ...args]); return result; };
  globalThis.catalogueAuthorize = async (_request, right) => { calls.push(["right", right]); return { supabase: query }; };
  return calls;
}

test("catalogue lists retain pagination/filter shape and use the protected projection", async () => {
  for (const entity of ["customers", "products"]) {
    const module = await route(entity);
    const record = { id: "A", code: "A", name: "A" };
    const counts = { active: 1, deleted: 0, all: 1 };
    const calls = stubDatabase({ data: { records: [record], total: 1, counts }, error: null });
    const response = await module.GET(request(`${entity}?status=all&search=A%2CB&pageSize=2`));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { [entity]: [record], total: 1, counts, page: 1, pageSize: 2 });
    assert.deepEqual(calls[0], ["right", "view"]);
    assert.deepEqual(calls[1], ["rpc", "erp_catalogue_list", {
      p_entity: entity === "customers" ? "customer" : "product", p_search: "A,B", p_filter: "", p_status: "all", p_page: 1, p_page_size: 2,
    }]);
    stubDatabase({ data: null, error: { code: "42501" } });
    assert.equal((await module.GET(request(`${entity}?status=all`))).status, 403);
    const invalidPageCalls = stubDatabase({ data: null, error: null });
    assert.equal((await module.GET(request(`${entity}?page=2147483648`))).status, 400);
    assert.equal(invalidPageCalls.length, 0);
  }
});

test("authentication rejection stops the actual handlers before database work", async () => {
  for (const entity of ["customers", "products", "products/[id]/prices", "products/[id]/prices/[priceId]"]) {
    const module = await route(entity);
    for (const [method, handler] of Object.entries(module).filter(([, value]) => typeof value === "function")) {
      globalThis.catalogueAuthorize = async () => ({ response: Response.json({ error: "Sign in" }, { status: 401 }) });
      const response = await handler(request(entity, method, method === "GET" || method === "DELETE" ? undefined : {}), { params: Promise.resolve({ id: "P", priceId: "2026-01-01" }) });
      assert.equal(response.status, 401, `${entity} ${method}`);
    }
  }
});

test("catalogue edits cannot rename identities and return no lifecycle metadata", async () => {
  for (const entity of ["customers", "products"]) {
    const module = await route(`${entity}/[id]`);
    const input = entity === "customers" ? { code: "A", name: "Example", address: "123 Main St", pay_terms: "COD" } : { code: "A", description: "Example", unit: "each" };
    const calls = stubDatabase({ data: { id: "A", code: "A" }, error: null });
    const renamed = await module.PATCH(request(entity, "PATCH", { ...input, code: "B" }), { params: Promise.resolve({ id: "A" }) });
    assert.equal(renamed.status, 422);
    assert.equal(calls.some(([method]) => method === "update"), false);
    const response = await module.PATCH(request(entity, "PATCH", input), { params: Promise.resolve({ id: "A" }) });
    assert.equal(response.status, 200);
    const selected = calls.find(([method]) => method === "select")[1];
    assert.doesNotMatch(selected, /stamp|is_deleted|deleted_at/);
    const body = await response.json();
    assert.equal("current_price" in body[entity === "customers" ? "customer" : "product"], false);
  }
});

test("customer create and edit reject missing required fields before database writes", async () => {
  const valid = { code: "A", name: "Example", address: "123 Main St", pay_terms: "COD" };
  for (const [path, method] of [["customers", "POST"], ["customers/[id]", "PATCH"]]) {
    const module = await route(path);
    for (const field of ["address", "pay_terms"]) {
      for (const value of [undefined, null, "", "  "]) {
        const calls = stubDatabase({ data: { id: "A" }, error: null });
        const response = await module[method](request("customers/A", method, { ...valid, [field]: value }), { params: Promise.resolve({ id: "A" }) });
        assert.equal(response.status, 422, `${method} ${field}: ${String(value)}`);
        assert.ok((await response.json()).errors[field]);
        assert.equal(calls.some(([operation]) => operation === "insert" || operation === "update"), false);
      }
    }
  }
});

test("price mutations reject invalid values before RPC and preserve exact decimal text", async () => {
  const module = await route("products/[id]/prices");
  const calls = stubDatabase({ data: { effdate: "2026-12-10", unitprice: "9999999999.99" }, error: null });
  for (const [amount, effective_date] of [["-1", "2026-12-10"], ["1.001", "2026-12-10"], ["1", "0000-01-01"], ["1", "2026-02-30"]]) {
    const response = await module.POST(request("products/A/prices", "POST", { amount, effective_date }), { params: Promise.resolve({ id: "A" }) });
    assert.equal(response.status, 422);
  }
  assert.equal(calls.some(([method]) => method === "rpc"), false);
  const response = await module.POST(request("products/A/prices", "POST", { amount: "9999999999.99", effective_date: "2026-12-10" }), { params: Promise.resolve({ id: "A" }) });
  assert.equal(response.status, 201);
  assert.deepEqual(calls.at(-1), ["rpc", "erp_catalogue_price_write", {
    p_action: "add", p_prodcode: "A", p_amount: "9999999999.99", p_effective_date: "2026-12-10",
  }]);
  assert.deepEqual(await response.json(), { price: { id: "2026-12-10", effective_date: "2026-12-10", amount: "9999999999.99" } });
});

test("price duplicate/parent/permission errors are actionable and restores use their own action", async () => {
  const module = await route("products/[id]/prices/[priceId]");
  const params = { params: Promise.resolve({ id: "A", priceId: "2026-12-10" }) };
  for (const [code, status] of [["23505", 409], ["23503", 409], ["42501", 403]]) {
    stubDatabase({ data: null, error: { code } });
    assert.equal((await module.DELETE(request("products/A/prices/2026-12-10", "DELETE"), params)).status, status);
  }
  const calls = stubDatabase({ data: { effdate: "2026-12-10", unitprice: 0 }, error: null });
  assert.equal((await module.POST(request("products/A/prices/2026-12-10", "POST"), params)).status, 200);
  assert.deepEqual(calls.at(-1), ["rpc", "erp_catalogue_price_write", { p_action: "restore", p_prodcode: "A", p_price_id: "2026-12-10" }]);
  stubDatabase({ data: null, error: { code: "23505" } });
  const collision = await module.POST(request("products/A/prices/2026-12-10", "POST"), params);
  assert.equal(collision.status, 409);
  assert.match((await collision.json()).error, /effective date/);
  stubDatabase({ data: null, error: { code: "42501" } });
  assert.equal((await module.POST(request("products/A/prices/2026-12-10", "POST"), params)).status, 403);
});

test("price history forwards deleted filtering and missing parents do not look empty", async () => {
  const module = await route("products/[id]/prices");
  const calls = stubDatabase({ data: { records: [], total: 0 }, error: null });
  const params = { params: Promise.resolve({ id: "A" }) };
  assert.equal((await module.GET(request("products/A/prices?status=deleted"), params)).status, 200);
  assert.deepEqual(calls.at(-1), ["rpc", "erp_catalogue_list", { p_entity: "price", p_parent: "A", p_status: "deleted" }]);
  stubDatabase({ data: null, error: { code: "P0002" } });
  assert.equal((await module.GET(request("products/A/prices"), params)).status, 404);
});
