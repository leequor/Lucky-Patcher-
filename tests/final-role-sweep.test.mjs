import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { after } from "node:test";
import { buildAccessSession, hasSessionRight } from "../app/lib/rights-registry.mjs";

// Local contract tests: real permission functions and compiled handlers, synthetic
// transport only. This does not prove hosted RLS, Auth, mail or browser behavior.
const actorId = "11111111-1111-4111-8111-111111111111";
const targetId = "22222222-2222-4222-8222-222222222222";
const profile = (role, fields = {}) => ({ id: actorId, name: "Sweep", email: "sweep@example.test", role,
  account_status: "active", is_deleted: false, separation_date: null, password_setup_required: false, ...fields });
const switches = { customers: true, products: true, hr: true, sales: true, reports: true };
let state;
function reset(role = "user", options = {}) {
  state = { actor: profile(role), rights: [], modules: switches, calls: [],
    target: profile("user", { id: targetId, access_version: 7 }), ...options };
}
const client = {
  auth: { async getUser() { state.calls.push(["auth"]); return { data: { user: { id: state.actor.id } } }; } },
  from(table) {
    state.calls.push(["from", table]);
    const filters = [];
    const query = {};
    for (const method of ["select", "eq", "neq", "order", "range", "or"]) {
      query[method] = (...args) => { state.calls.push([method, table, ...args]); if (method === "eq") filters.push(args); return query; };
    }
    const result = () => {
      if (table === "users") return { data: state.actor };
      if (table === "erp_user_accounts") return { data: state.target };
      if (table === "user_modules") return { data: Object.entries(state.modules).map(([module_code, enabled]) => ({ module_code, enabled })) };
      assert.equal(table, "user_rights", `Unexpected transport query ${table}`);
      const rows = state.rights.map((right) => typeof right === "string" ? { right_code: right, is_deleted: false } : right);
      return { data: rows.filter((row) => filters.every(([key, value]) => key === "user_id" || row[key] === value)) };
    };
    query.maybeSingle = async () => result();
    query.then = (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
    return query;
  },
  async rpc(name, args) {
    state.calls.push(["rpc", name, args]);
    if (name === "erp_report_permissions") return { data: state.reportPermissions || {} };
    assert.equal(name, "erp_update_user", "No mail, account creation or business RPC is allowed in this sweep");
    return { data: { ...state.target, ...args.p_changes }, error: state.rpcError };
  },
};
const previousFactory = globalThis.__finalRoleClient;
globalThis.__finalRoleClient = () => client;
after(() => {
  if (previousFactory === undefined) delete globalThis.__finalRoleClient;
  else globalThis.__finalRoleClient = previousFactory;
});
const encoded = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const accessFile = new URL("../app/lib/user-access.js", import.meta.url);
const accessUrl = encoded((await readFile(accessFile, "utf8"))
  .replace('import { createClient } from "@supabase/supabase-js";', 'const createClient = () => globalThis.__finalRoleClient();\nconst process = { env: { NEXT_PUBLIC_SUPABASE_URL: "https://synthetic.invalid", NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-public-key" } };')
  .replace('"./rights-registry.mjs"', JSON.stringify(new URL("../app/lib/rights-registry.mjs", import.meta.url).href)));
const access = await import(accessUrl);
async function load(relative) {
  const file = new URL(relative, import.meta.url);
  const source = (await readFile(file, "utf8"))
    .replace(/from "(?:\.\.\/|\.\/)+lib\/user-access"|from "\.\/user-access"/, `from ${JSON.stringify(accessUrl)}`)
    .replace('import { createClient } from "@supabase/supabase-js";', 'const createClient = () => { throw new Error("External Auth is forbidden in this local sweep"); };')
    .replace(/from "(\.[^"]+\.mjs)"/g, (_match, path) => `from ${JSON.stringify(new URL(path, file).href)}`);
  return import(encoded(source));
}
const sessionRoute = await load("../app/api/session/route.js");
const users = await load("../app/api/users/route.js");
const user = await load("../app/api/users/[id]/route.js");
const employees = await load("../app/lib/employee-access.js");
const reports = await load("../app/lib/report-access.js");
const context = (id = targetId) => ({ params: Promise.resolve({ id }) });
const request = (method = "GET", body) => new Request("https://synthetic.invalid/api/users", {
  method, headers: { Authorization: "Bearer synthetic-session", "Content-Type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const updateCalls = () => state.calls.filter(([kind]) => kind === "rpc");

for (const role of ["user", "admin", "superadmin"]) {
  test(`${role}: inactive, deleted, separated and setup-required accounts cannot authorize handlers`, async () => {
    for (const fields of [{ account_status: "pending" }, { account_status: "blocked" }, { account_status: "disapproved" },
      { is_deleted: true }, { separation_date: "2000-01-01" }, { password_setup_required: true }]) {
      reset(role, { actor: profile(role, fields), rights: ["customers.view", "hr.jhView", "reports.topSales"] });
      const response = await users.GET(request());
      assert.equal(response.status, 403, JSON.stringify(fields));
      assert.deepEqual(state.calls, [["auth"], ["from", "users"], ["select", "users", "id,name,email,role,account_status,is_deleted,separation_date,password_setup_required"], ["eq", "users", "id", actorId]]);
      const visible = await sessionRoute.GET(request());
      assert.equal(visible.status, 200);
      assert.equal(visible.headers.get("cache-control"), "private, no-store");
      const session = await visible.json();
      assert.deepEqual(session.rights, []);
      assert.equal(session.canManageUsers, false);
      assert.ok(Object.values(session.modules).every((enabled) => !enabled));
    }
  });
}

test("ordinary user: current module switches and revoked grants override the same bearer token", async () => {
  reset("user", { rights: ["products.view", "products.price.edit"] });
  const codes = { view: "products.view", edit: "products.price.edit" };
  assert.deepEqual((await access.getUserRights(request(), codes, "Product")).rights, { view: true, edit: true });
  state.rights = ["products.view", { right_code: "products.price.edit", is_deleted: true }];
  assert.deepEqual((await access.getUserRights(request(), codes, "Product")).rights, { view: true, edit: false });
  state.rights = ["products.view", "products.price.edit"];
  state.modules = { ...switches, products: false };
  assert.equal((await access.authorizeUserRight(request(), codes, "Product", "edit")).response.status, 403);
  assert.ok(state.calls.some(([method, table, key, value]) => method === "eq" && table === "user_rights" && key === "is_deleted" && value === false));
});

test("ordinary HR reader cannot read or mutate account administration even with report rights", async () => {
  reset("user", { rights: ["hr.view", "hr.jhView", "reports.view", "reports.allEmployees"] });
  const operations = [() => users.GET(request()), () => users.POST(request("POST", { name: "Fake", email: "fake@example.test" })),
    () => user.GET(request(), context()), () => user.PATCH(request("PATCH", { role: "superadmin", expectedVersion: 7 }), context()),
    () => user.POST(request("POST", { action: "approve", expectedVersion: 7 }), context()),
    () => user.PUT(request("PUT", { action: "resend", expectedVersion: 7 }), context())];
  for (const operation of operations) assert.equal((await operation()).status, 403);
  assert.equal(state.calls.some(([method, table]) => method === "from" && table === "erp_user_accounts"), false);
  assert.deepEqual(updateCalls(), []);
});

test("employee view, salary history and report execution require independent grants", async () => {
  reset("user", { rights: ["hr.view", "reports.view", "reports.allEmployees"], reportPermissions: { "reports.view": true, "reports.allEmployees": true } });
  assert.equal((await employees.authorizeEmployeeRight(request(), "view")).profile.id, actorId);
  assert.equal((await employees.authorizeEmployeeRight(request(), "historyView")).response.status, 403);
  assert.deepEqual((await reports.getReportRights(request())).reports, ["employees-all"]);
  assert.equal((await reports.authorizeReport(request(), "employee-history")).response.status, 403);
  state.rights.push("hr.jhView");
  assert.equal((await employees.authorizeEmployeeRight(request(), "historyView")).profile.id, actorId);
  assert.equal((await reports.authorizeReport(request(), "employee-history")).response.status, 403, "Salary/history view must not grant a history report");
  state.reportPermissions = { "reports.view": false, "reports.allEmployees": true, "reports.empJobHistory": true };
  assert.deepEqual((await reports.getReportRights(request())).reports, [], "A report leaf cannot bypass disabled report view");
});

test("balances use top-sales permission without granting unrelated reports or HR history", async () => {
  reset("user", { rights: ["reports.view", "reports.topSales"], reportPermissions: { "reports.view": true, "reports.topSales": true } });
  for (const report of ["top-sales", "balances-all", "balances-unpaid"]) assert.equal((await reports.authorizeReport(request(), report)).supabase, client);
  assert.equal((await reports.authorizeReport(request(), "top-products")).response.status, 403);
  assert.equal((await employees.authorizeEmployeeRight(request(), "historyView")).response.status, 403);
});

test("admin cannot read or mutate admin/superadmin targets through any account method", async () => {
  for (const targetRole of ["admin", "superadmin"]) {
    reset("admin", { target: profile(targetRole, { id: targetId, access_version: 7 }) });
    for (const method of ["GET", "PATCH", "POST", "PUT"]) {
      const body = method === "PATCH" ? { name: "Changed", expectedVersion: 7 } : method === "POST" ? { action: "approve", expectedVersion: 7 } : { action: "resend", expectedVersion: 7 };
      assert.equal((await user[method](request(method, method === "GET" ? undefined : body), context())).status, 404);
    }
    assert.deepEqual(updateCalls(), []);
  }
});

test("admin cannot approve, disapprove, resend setup or escalate an ordinary target", async () => {
  reset("admin", { target: profile("user", { id: targetId, access_version: 7, account_status: "pending", password_setup_required: true, approved_at: "2026-12-10T00:00:00Z" }) });
  for (const action of ["approve", "disapprove"]) assert.equal((await user.POST(request("POST", { action, expectedVersion: 7 }), context())).status, 403);
  assert.equal((await user.PUT(request("PUT", { action: "resend", expectedVersion: 7 }), context())).status, 403);
  for (const role of ["admin", "superadmin"]) assert.equal((await user.PATCH(request("PATCH", { role, expectedVersion: 7 }), context())).status, 403);
  assert.equal((await user.PATCH(request("PATCH", { account_status: "active", expectedVersion: 7 }), context())).status, 403);
  assert.deepEqual(updateCalls(), []);
});

test("active managers retain role-derived operations; audit remains superadmin-only", () => {
  for (const role of ["admin", "superadmin"]) {
    const session = buildAccessSession(profile(role), [], {});
    for (const right of ["users.manage", "customers.view", "products.priceEdit", "employees.history.view", "sales.detailAdd", "reports.topSales", "employees.restore"]) assert.equal(hasSessionRight(session, right), true, `${role}:${right}`);
    assert.equal(hasSessionRight(session, "audit.view"), role === "superadmin");
    assert.equal(hasSessionRight(session, "salary.view"), false, "Unknown grants must fail closed");
    assert.equal(hasSessionRight(session, "unknown.restore"), false);
  }
});

test("superadmin self-demotion and self-disable fail before a mutation RPC", async () => {
  reset("superadmin", { target: profile("superadmin", { access_version: 7 }) });
  for (const change of [{ role: "admin" }, { role: "user" }, { account_status: "blocked" }, { account_status: "deleted" }, { account_status: "separated" }]) {
    assert.equal((await user.PATCH(request("PATCH", { ...change, expectedVersion: 7 }), context(actorId))).status, 403);
  }
  assert.deepEqual(updateCalls(), []);
});

test("superadmin role changes use the versioned RPC and preserve database rejection", async () => {
  reset("superadmin");
  assert.equal((await user.PATCH(request("PATCH", { role: "admin", expectedVersion: 7 }), context())).status, 200);
  assert.deepEqual(updateCalls(), [["rpc", "erp_update_user", { p_user_id: targetId, p_changes: { expectedVersion: 7, role: "admin" } }]]);
  state.rpcError = { code: "23514", message: "An active superadmin must remain." };
  assert.equal((await user.PATCH(request("PATCH", { role: "user", expectedVersion: 7 }), context())).status, 409);
  // Last-owner enforcement itself is SQL-owned and is not simulated as a proof here.
  state.rpcError = { code: "40001", message: "Reload before saving." };
  assert.equal((await user.PATCH(request("PATCH", { name: "Changed", expectedVersion: 7 }), context())).status, 409);
});
