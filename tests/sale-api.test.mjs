import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Run the real route bodies and validation/RPC modules; inject only the external
// authorization/client boundary. No Next server, install, or database is needed.
const state = { calls: [], rights: [], authChecks: [], data: {}, error: null, throws: false };
globalThis[Symbol.for("sales-api-test")] = state;
const authUrl = `data:text/javascript,${encodeURIComponent(`
  export async function authorizeSalesRight(request, right) {
    const s = globalThis[Symbol.for("sales-api-test")]; s.authChecks.push(right);
    if (!s.rights.includes(right)) return { response: Response.json({error:"Forbidden"},{status:403}) };
    return {supabase: s.supabase};
  }
  export async function getUserRights() { return { supabase: globalThis[Symbol.for("sales-api-test")].supabase }; }
`)}`;
state.supabase = { async rpc(name, args) {
  state.calls.push({ name, args });
  if (state.throws) throw new Error("offline");
  return { data: state.data, error: state.error };
} };

async function actualModule(relative) {
  const url = new URL(relative, import.meta.url);
  const source = (await readFile(url, "utf8")).replace(/from "([.][^"]+)"/g, (_, path) => {
    if (path.endsWith("/sales-access") || path === "./user-access") return `from "${authUrl}"`;
    return `from "${new URL(path, url).href}"`;
  });
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

const header = { customerCode: "C001", salespersonId: "7f4f8d9c-2e9d-4fc7-a4e8-6ca6da871c31", saleDate: "2026-12-01" };
const payment = { paymentDate: "2026-12-01", amount: "0.29", method: "cash", reference: "", requestId: "7f4f8d9c-2e9d-4fc7-a4e8-6ca6da871c32" };
const ctx = { params: Promise.resolve({ id: "S000001", detailId: "7f4f8d9c-2e9d-4fc7-a4e8-6ca6da871c33" }) };
const request = (path, method = "GET", body) => new Request(`http://local.test/api/sales${path}`, {
  method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
});
function reset(rights = ["view", "add", "edit", "delete", "restore", "detailView", "detailAdd", "detailEdit", "detailDelete"]) {
  Object.assign(state, { calls: [], authChecks: [], rights, data: { success: true, sale: { total: "0.29" } }, error: null, throws: false });
}

test("API denies every write without its own action right before any RPC", async () => {
  for (const [path, method, body, right] of [
    ["/route.js", "POST", header, "add"], ["/[id]/route.js", "PATCH", header, "edit"],
    ["/[id]/route.js", "DELETE", undefined, "delete"], ["/[id]/restore/route.js", "POST", undefined, "restore"],
    ["/[id]/details/route.js", "POST", { productCode: "P001", quantity: "2" }, "detailAdd"],
    ["/[id]/details/[detailId]/route.js", "PATCH", { productCode: "P001", quantity: "2" }, "detailEdit"],
    ["/[id]/details/[detailId]/route.js", "DELETE", undefined, "detailDelete"],
    ["/[id]/details/[detailId]/restore/route.js", "POST", undefined, "restore"],
    ["/[id]/payments/route.js", "POST", payment, "add"],
  ]) {
    reset(["view"]);
    const module = await actualModule(`../app/api/sales${path}`);
    assert.equal((await module[method](request("/S000001", method, body), ctx)).status, 403, path);
    assert.deepEqual(state.authChecks, [right]);
    assert.equal(state.calls.length, 0);
  }
});

test("real create/update routes validate forged headers and dispatch one atomic RPC", async () => {
  reset(); const create = await actualModule("../app/api/sales/route.js");
  assert.equal((await create.POST(request("", "POST", { ...header, total: "0.01" }))).status, 422);
  assert.equal(state.calls.length, 0);
  assert.equal((await create.POST(new Request("http://local.test/api/sales", { method: "POST", body: "{" }))).status, 400);
  assert.equal((await create.POST(request("", "POST", header))).status, 201);
  assert.deepEqual(state.calls, [{ name: "erp_create_sale", args: { p_input: header } }]);
  reset(); const update = await actualModule("../app/api/sales/[id]/route.js");
  assert.equal((await update.PATCH(request("/S000001", "PATCH", header), ctx)).status, 200);
  assert.deepEqual(state.calls, [{ name: "erp_update_sale", args: { p_saleno: "S000001", p_input: header } }]);
});

test("real payment route refuses missing idempotency keys/forged totals, keeps exact amount and surfaces overpay", async () => {
  reset(); const module = await actualModule("../app/api/sales/[id]/payments/route.js");
  const { requestId, ...withoutId } = payment;
  assert.equal((await module.POST(request("/S000001/payments", "POST", withoutId), ctx)).status, 422);
  assert.equal((await module.POST(request("/S000001/payments", "POST", { ...payment, paid: "0.00" }), ctx)).status, 422);
  assert.equal(state.calls.length, 0);
  let response = await module.POST(request("/S000001/payments", "POST", payment), ctx);
  assert.equal(response.status, 201);
  assert.deepEqual(state.calls[0], { name: "erp_record_sale_payment", args: { p_saleno: "S000001", p_input: { ...payment, reference: null } } });
  state.error = { code: "23514", message: "Payment exceeds the remaining balance of 0.01." };
  response = await module.POST(request("/S000001/payments", "POST", payment), ctx);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /remaining balance of 0.01/);
  assert.equal(state.calls[1].args.p_input.requestId, requestId);
});

test("detail endpoints reject foreign ids, forged prices and invalid status before the transaction", async () => {
  reset(); const details = await actualModule("../app/api/sales/[id]/details/route.js");
  assert.equal((await details.POST(request("/S000001/details", "POST", { productCode: "P001", quantity: "2", unitPrice: "0.01" }), ctx)).status, 422);
  assert.equal((await details.GET(request("/S000001/details?status=unknown"), ctx)).status, 400);
  const detail = await actualModule("../app/api/sales/[id]/details/[detailId]/route.js");
  assert.equal((await detail.DELETE(request("/S000001/details/bad", "DELETE"), { params: { id: "S000001", detailId: "bad" } })).status, 400);
  assert.equal(state.calls.length, 0);
  assert.equal((await detail.PATCH(request("/S000001/details/id", "PATCH", { productCode: "P001", quantity: "2" }), ctx)).status, 200);
  assert.equal(state.authChecks.at(-1), "detailEdit");
  assert.equal(state.calls[0].args.p_action, "edit");
});

test("read routes keep literal search text, page boundaries and explicit snapshot scopes", async () => {
  reset(); const list = await actualModule("../app/api/sales/route.js");
  assert.equal((await list.GET(request("?page=9007199254740992"))).status, 400);
  assert.equal(state.calls.length, 0);
  const search = "C001,is_deleted.eq.true";
  assert.equal((await list.GET(request(`?search=${encodeURIComponent(search)}&status=all&page=2`))).status, 200);
  assert.deepEqual(state.calls[0].args, { p_search: search, p_status: "all", p_page: 2, p_page_size: 20 });
  const payments = await actualModule("../app/api/sales/[id]/payments/route.js");
  await payments.GET(request("/S000001/payments"), ctx);
  assert.deepEqual(state.calls.at(-1), { name: "erp_sale_snapshot", args: { p_saleno: "S000001", p_detail_status: "active" } });
});

test("create and edit reject fractional counted items before any database call", async () => {
  const create = await actualModule("../app/api/sales/[id]/details/route.js");
  const edit = await actualModule("../app/api/sales/[id]/details/[detailId]/route.js");
  for (const quantity of ["1.2", "1.00001", "0.000009", "0.5", "0", "-1", "1e2"]) {
    for (const [handler, method] of [[create.POST, "POST"], [edit.PATCH, "PATCH"]]) {
      reset();
      const response = await handler(request("/S000001/details", method, { productCode: "P001", quantity }), ctx);
      assert.equal(response.status, 422, quantity);
      assert.match((await response.json()).errors.quantity, /whole-number/);
      assert.equal(state.calls.length, 0, "Invalid quantity must never reach the mutation RPC");
    }
  }
});

test("access uses authoritative database rights even if legacy profile logic grants access", async () => {
  reset(); const access = await actualModule("../app/lib/sales-access.js");
  state.data = { rights: { view: true, add: false, detailEdit: false }, canSeeDeleted: false };
  assert.equal((await access.authorizeSalesRight(request(""), "add")).response.status, 403);
  state.data = { rights: { view: false, add: true }, canSeeDeleted: false };
  assert.equal((await access.authorizeSalesRight(request(""), "add")).response.status, 403);
  state.data = { rights: { view: true, add: true }, canSeeDeleted: false };
  assert.equal((await access.authorizeSalesRight(request(""), "add")).supabase, state.supabase);
});

test("RPC errors fail closed and do not leak internal errors or claim an empty save succeeded", async () => {
  reset(); const payments = await actualModule("../app/api/sales/[id]/payments/route.js");
  for (const [code, status] of [["42501", 403], ["P0002", 404], ["23505", 409], ["40P01", 409], ["40001", 409], ["22003", 422], ["XX000", 500]]) {
    state.error = { code, message: code === "P0002" ? "Sale was not found." : "secret-internal-detail" };
    const response = await payments.POST(request("/S000001/payments", "POST", payment), ctx);
    assert.equal(response.status, status);
    assert.doesNotMatch((await response.json()).error, /secret-internal-detail/);
  }
  state.error = null; state.data = null;
  assert.equal((await payments.POST(request("/S000001/payments", "POST", payment), ctx)).status, 502);
  state.throws = true;
  assert.equal((await payments.POST(request("/S000001/payments", "POST", payment), ctx)).status, 502);
});
