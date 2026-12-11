import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ACCOUNT_STATUSES, parseUserListParams, validateRegistrationInput, validateUserChange, validateUserInput } from "../app/lib/user-validation.mjs";
import { ACTION_RIGHTS, ALL_RIGHT_CODES, MODULE_KEYS, RIGHT_ALIASES, accountState, buildAccessSession, canManageTarget, hasSessionRight } from "../app/lib/rights-registry.mjs";

const actor = { id: "11111111-1111-4111-8111-111111111111", name: "Owner", email: "owner@example.test", role: "superadmin", account_status: "active", is_deleted: false, separation_date: null };
const staff = { ...actor, id: "22222222-2222-4222-8222-222222222222", role: "user" };
const modules = Object.fromEntries(MODULE_KEYS.map((key) => [key, true]));

test("36 exact action/report rights plus five views stay synchronized with SQL", async () => {
  assert.equal(Object.keys(ACTION_RIGHTS).length, 36);
  assert.equal(new Set(ALL_RIGHT_CODES).size, 41);
  const sql = await readFile(new URL("../supabase/migrations/20261210170000_identity_access.sql", import.meta.url), "utf8");
  const rightsInsert = sql.split("INSERT INTO public.erp_rights")[1].split("CREATE TABLE public.erp_right_aliases")[0];
  const sqlCodes = [...rightsInsert.matchAll(/\('([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual(sqlCodes.sort(), [...ALL_RIGHT_CODES].sort());
  for (const [alias, code] of Object.entries(RIGHT_ALIASES)) assert.ok(sql.includes(`('${alias}','${code}')`), `${alias} missing in SQL`);
});

test("inactive status, deletion and separation deny admin bypass and expose only safe account state", () => {
  for (const role of ["superadmin", "admin", "user"]) {
    for (const account_status of ACCOUNT_STATUSES.filter((status) => status !== "active")) {
      const session = buildAccessSession({ ...actor, role, account_status }, ALL_RIGHT_CODES, modules);
      assert.equal(session.canManageUsers, false);
      assert.deepEqual(session.rights, []);
      assert.ok(Object.values(session.modules).every((value) => value === false));
      assert.equal(hasSessionRight(session, "customers.add"), false);
    }
    for (const fields of [{ is_deleted: true }, { separation_date: "2000-01-01" }]) {
      assert.deepEqual(buildAccessSession({ ...actor, role, ...fields }, ALL_RIGHT_CODES, modules).rights, []);
    }
  }
  assert.equal(accountState({ ...actor, separation_date: "2999-01-01" }), "active");
  assert.deepEqual(buildAccessSession({ ...actor, role: "unknown" }, ALL_RIGHT_CODES, modules).rights, []);
  assert.deepEqual(buildAccessSession({ ...actor, password_setup_required: true }, ALL_RIGHT_CODES, modules).rights, []);
  const session = buildAccessSession({ ...actor, salary: 100, private_field: "private" });
  assert.deepEqual(Object.keys(session.profile), ["id", "name", "email", "role", "account_status"]);
  assert.equal(session.modules.audit, true);
  assert.equal(buildAccessSession({ ...actor, role: "admin" }).modules.audit, false);
});

test("ordinary access requires the module AND explicit right; aliases preserve action separation", () => {
  assert.equal(hasSessionRight(buildAccessSession(staff, ["customers.add"], {}), "customers.add"), false);
  const session = buildAccessSession(staff, ["customers.view", "customers.add", "products.price.edit", "employees.history.view"], modules);
  assert.equal(hasSessionRight(session, "customers.add"), true);
  assert.equal(hasSessionRight(session, "customers.delete"), false);
  assert.equal(hasSessionRight(session, "products.priceEdit"), true);
  assert.equal(hasSessionRight(session, "products.price.add"), false);
  assert.equal(hasSessionRight(session, "employees.history.view"), true);
  assert.equal(hasSessionRight(session, "employees.history.edit"), false);
  assert.equal(hasSessionRight(session, "customers.restore"), false);
  assert.equal(hasSessionRight(buildAccessSession(actor), "made.up"), false);
  assert.equal(session.modules.products, false, "action alone must not expose a module in navigation");
  for (const [alias, code] of Object.entries(RIGHT_ALIASES)) {
    const aliased = buildAccessSession(staff, [alias], modules);
    assert.equal(hasSessionRight(aliased, code), true, alias);
    assert.equal(hasSessionRight(aliased, alias), true, alias);
  }
});

test("hierarchy protects other admins, superadmins and self-demotion", () => {
  const admin = { ...actor, id: "33333333-3333-4333-8333-333333333333", role: "admin" };
  assert.equal(canManageTarget(admin, actor), false);
  assert.equal(canManageTarget(admin, admin), false);
  assert.equal(canManageTarget(admin, staff), true);
  assert.ok(validateUserChange(admin, staff, { role: "admin" }));
  assert.equal(validateUserChange(actor, staff, { role: "admin" }), null);
  assert.ok(validateUserChange(actor, actor, { role: "user" }));
  assert.ok(validateUserChange(actor, actor, { account_status: "blocked" }));
  assert.ok(validateUserChange(actor, { ...staff, is_deleted: true }, { account_status: "active" }));
});

test("strict user payloads reject mass assignment, coercion and incomplete access changes", () => {
  const base = { name: " Person ", role: "user", account_status: "active", expectedVersion: 0, rights: ["products.price.edit"], modules };
  assert.equal(validateUserInput(base).value.name, "Person");
  assert.deepEqual(validateUserInput(base).value.rights, ["products.priceEdit"]);
  assert.equal(validateUserInput({ email: "CHANGE@EXAMPLE.TEST", expectedVersion: 0 }).value.email, "change@example.test");
  for (const invalid of [null, [], { ...base, email: "invalid" }, { ...base, expectedVersion: "0" }, { ...base, expectedVersion: -1 }, { ...base, name: "\n" }, { ...base, role: "owner" }, { ...base, rights: ["users.manage"] }, { ...base, rights: "customers.add" }, { ...base, modules: { ...modules, hr: "true" } }, { ...base, modules: { ...modules, users: true } }, { ...base, modules: {} }, { name: "Name", rights: [], expectedVersion: 0 }, { expectedVersion: 0 }]) {
    assert.ok(validateUserInput(invalid).error, JSON.stringify(invalid));
  }
  const create = { name: "Person", email: "PERSON@EXAMPLE.TEST" };
  assert.equal(validateUserInput(create, { creating: true }).value.account_status, "pending");
  assert.equal(validateUserInput(create, { creating: true }).value.role, "user");
  assert.equal(validateUserInput(create, { creating: true }).value.email, "person@example.test");
  assert.ok(validateUserInput({ ...create, password: "ordinary-password" }, { creating: true }).error);
  assert.ok(validateUserInput({ ...create, account_status: "active" }, { creating: true }).error);
  for (const query of ["page=0", "page=2x", "page=1e2", "pageSize=100000", "status=anything", "role=admin", "search=" + "x".repeat(101)]) assert.ok(parseUserListParams(new URLSearchParams(query)).error, query);
  assert.equal(parseUserListParams(new URLSearchParams("status=pending&page=2")).value.page, 2);
});

test("self-registration accepts names/email only, uses 50-character names, and never sets a role", () => {
  const valid = validateRegistrationInput({ firstName: " Jane ", lastName: " Doe ", email: "JANE@EXAMPLE.TEST" });
  assert.deepEqual(valid.value, { firstName: "Jane", lastName: "Doe", name: "Jane Doe", email: "jane@example.test" });
  for (const input of [null, { firstName: "A", lastName: "B", email: "x@y.test", role: "superadmin" }, { firstName: "A", lastName: "B", email: "x@y.test", password: "secret" }, { firstName: " ", lastName: "B", email: "x@y.test" }, { firstName: "x".repeat(51), lastName: "B", email: "x@y.test" }, { firstName: "A", lastName: "B", email: "invalid" }]) assert.ok(validateRegistrationInput(input).error);
});

// Load the actual shared helper with only its external client factory substituted.
let source = await readFile(new URL("../app/lib/user-access.js", import.meta.url), "utf8");
source = source.replace('import { createClient } from "@supabase/supabase-js";', 'const createClient = (...args) => globalThis.__erpClient(...args);')
  .replace('"./rights-registry.mjs"', JSON.stringify(new URL("../app/lib/rights-registry.mjs", import.meta.url).href));
const { getUserRights, getUserSession, authorizeUserRight } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-public-key";
const request = new Request("https://erp.test/api/session", { headers: { Authorization: "Bearer test-session" } });
function clientFor(profile, { rights = [], switches = modules, authError = null, rightsError = null } = {}) {
  const calls = [];
  return { calls, auth: { getUser: async () => ({ data: { user: authError ? null : { id: profile.id } }, error: authError }) },
    from(table) { calls.push(table); const result = table === "users" ? { data: profile } : table === "user_rights" ? { data: rights.map((right_code) => ({ right_code })), error: rightsError } : { data: Object.entries(switches).map(([module_code, enabled]) => ({ module_code, enabled })) };
      const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => result, then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); } }; return query;
    },
  };
}

test("shared API helper rejects inactive admins before loading rights, but session can explain approval", async () => {
  const client = clientFor({ ...actor, account_status: "pending" });
  globalThis.__erpClient = () => client;
  assert.equal((await getUserRights(request, { view: "customers.view" }, "Customer")).response.status, 403);
  const allowed = await getUserSession(request, { allowInactive: true });
  assert.equal(allowed.session.profile.account_status, "pending");
  assert.equal(allowed.session.canManageUsers, false);
  assert.deepEqual(client.calls, ["users", "users"]);
});

test("shared helper retains rights-object API and rejects absent/expired sessions and disabled modules", async () => {
  globalThis.__erpClient = () => clientFor(staff, { rights: ["products.price.edit"], switches: modules });
  const result = await getUserRights(request, { edit: "products.price.edit", add: "products.price.add" }, "Product");
  assert.deepEqual(result.rights, { edit: true, add: false });
  assert.equal(result.profile.id, staff.id);
  assert.equal((await authorizeUserRight(request, { edit: "products.price.edit" }, "Product", "edit")).profile.id, staff.id);
  globalThis.__erpClient = () => clientFor(staff, { rights: ["products.price.edit"], switches: { products: false } });
  assert.equal((await authorizeUserRight(request, { edit: "products.price.edit" }, "Product", "edit")).response.status, 403);
  assert.equal((await getUserSession(new Request("https://erp.test"))).response.status, 401);
  globalThis.__erpClient = () => clientFor(staff, { authError: new Error("expired") });
  assert.equal((await getUserSession(request)).response.status, 401);
  globalThis.__erpClient = () => clientFor(staff, { rightsError: { code: "offline" } });
  assert.equal((await getUserSession(request)).response.status, 500);
  delete globalThis.__erpClient;
});

test("session route returns the safe integration contract for active and inactive profiles", async () => {
  const routeSource = (await readFile(new URL("../app/api/session/route.js", import.meta.url), "utf8"))
    .replace('import { getUserSession } from "../../lib/user-access";', `const getUserSession = (...args) => globalThis.__erpSessionRoute(...args);`);
  const route = await import(`data:text/javascript;base64,${Buffer.from(routeSource).toString("base64")}`);
  globalThis.__erpSessionRoute = getUserSession;
  for (const account_status of ["active", "pending", "blocked", "disapproved", "deleted", "separated"]) {
    globalThis.__erpClient = () => clientFor({ ...actor, account_status });
    const response = await route.GET(request);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const session = await response.json();
    assert.deepEqual(Object.keys(session), ["profile", "modules", "rights", "canManageUsers"]);
    assert.deepEqual(Object.keys(session.profile), ["id", "name", "email", "role", "account_status"]);
    assert.equal(session.profile.account_status, account_status);
    assert.equal(session.canManageUsers, account_status === "active");
    if (account_status !== "active") assert.deepEqual(session.rights, []);
  }
  delete globalThis.__erpSessionRoute;
  delete globalThis.__erpClient;
});
