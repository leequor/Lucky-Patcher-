import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const id = "22222222-2222-4222-8222-222222222222";
const actor = { id: "11111111-1111-4111-8111-111111111111", role: "admin", account_status: "active" };
const target = { id, name: "Staff", email: "staff@example.test", role: "user", account_status: "pending", access_version: 3, is_deleted: false, separation_date: null };
const modules = { customers: false, products: false, hr: false, sales: false, reports: false };
const calls = [];
let options;
function setup(overrides = {}) {
  calls.length = 0;
  options = { actor, target, users: [target], ...overrides };
}
const supabase = {
  from(table) {
    calls.push(["from", table]);
    const query = {};
    for (const method of ["select", "order", "range", "eq", "neq", "or"]) query[method] = (...args) => { calls.push([method, ...args]); return query; };
    const result = () => table === "users" ? { data: { access_version: 0 } }
      : table === "user_rights" ? { data: [{ right_code: "products.price.edit" }] }
      : table === "user_modules" ? { data: [{ module_code: "products", enabled: true }] }
      : { data: options.users, count: options.users.length, error: options.queryError };
    query.then = (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
    query.maybeSingle = async () => ({ data: options.target, error: options.queryError });
    query.single = async () => result();
    return query;
  },
  async rpc(name, args) { calls.push(["rpc", name, args]); return { data: Object.hasOwn(options, "rpcData") ? options.rpcData : options.emptyRpc ? null : { ...target, ...args.p_changes, access_version: 4 }, error: options.rpcErrors?.[name] || options.rpcError }; },
};
globalThis.__erpApiAccess = async () => options.denied
  ? { response: Response.json({ error: "Denied" }, { status: options.denied }) }
  : { supabase, profile: options.actor, session: { profile: options.actor }, rights: { manage: options.manage !== false } };
globalThis.__erpSignup = () => ({ auth: { async signUp(input) {
  calls.push(["signup", { email: input.email, options: input.options }]);
  return options.signup || { data: { user: { id, identities: [{ id }] } }, error: null };
}, async resetPasswordForEmail(email, input) {
  calls.push(["setup-email", email, input]);
  if (options.emailThrows) throw new Error("private-transport-details");
  return { error: options.emailError || null };
} } });
async function route(relative) {
  const file = new URL(relative, import.meta.url);
  let source = await readFile(file, "utf8");
  source = source.replace(/import \{ getUserRights \} from "[^"]+";/, "const getUserRights = (...args) => globalThis.__erpApiAccess(...args);")
    .replace(/import \{ getUserSession \} from "[^"]+";/, "const getUserSession = (...args) => globalThis.__erpApiAccess(...args);")
    .replace('import { createClient } from "@supabase/supabase-js";', "const createClient = (...args) => globalThis.__erpSignup(...args);")
    .replace('const { createClient } = await import("@supabase/supabase-js");', "const createClient = (...args) => globalThis.__erpSignup(...args);")
    .replace(/from "(\.\.[^"]+\.mjs)"/g, (_match, path) => `from ${JSON.stringify(new URL(path, file).href)}`);
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}
const list = await route("../app/api/users/route.js");
const item = await route("../app/api/users/[id]/route.js");
const verify = await route("../app/api/users/setup/verify/route.js");
const complete = await route("../app/api/users/setup/route.js");
const context = { params: Promise.resolve({ id }) };
const request = (method = "GET", body, query = "") => new Request(`https://erp.test/api/users${query}`, { method, ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });

test("list authorizes before querying and hides superadmins for admin viewers", async () => {
  setup({ denied: 401 });
  assert.equal((await list.GET(request())).status, 401);
  assert.equal(calls.length, 0);
  setup({ manage: false });
  assert.equal((await list.GET(request())).status, 403);
  assert.equal(calls.length, 0);
  setup();
  const response = await list.GET(request("GET", undefined, "?status=pending&search=a%2Crole.eq.superadmin"));
  assert.equal(response.status, 200);
  assert.deepEqual(calls.find(([method]) => method === "neq"), ["neq", "role", "superadmin"]);
  assert.ok(calls.find(([method]) => method === "or")[1].includes('name.ilike."%a,role.eq.superadmin%"'));
  const result = await response.json();
  assert.equal(result.actor.role, "admin");
  assert.equal(result.users[0].id, id);
  setup();
  assert.equal((await list.GET(request("GET", undefined, "?page=1e2"))).status, 400);
  assert.equal(calls.length, 0);
});

test("HR employee rights never authorize account reads or mutations", async () => {
  const { buildAccessSession, hasSessionRight } = await import("../app/lib/rights-registry.mjs");
  const profile = { ...actor, role: "user" };
  const session = buildAccessSession(profile, ["employees.view", "employees.history.view"], { hr: true });
  assert.equal(hasSessionRight(session, "employees.view"), true);
  assert.equal(hasSessionRight(session, "users.manage"), false);
  const previousAccess = globalThis.__erpApiAccess;
  globalThis.__erpApiAccess = async (_request, codes) => ({ supabase, profile, session,
    rights: Object.fromEntries(Object.entries(codes).map(([key, code]) => [key, hasSessionRight(session, code)])),
  });
  try {
    for (const operation of [
      () => list.GET(request()),
      () => list.POST(request("POST", { name: "New Staff", email: "new@example.test", role: "user", rights: [], modules })),
      () => item.GET(request(), context),
      () => item.PATCH(request("PATCH", { name: "Changed", expectedVersion: 3 }), context),
      () => item.POST(request("POST", { action: "approve", expectedVersion: 3 }), context),
      () => item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context),
    ]) {
      setup();
      assert.equal((await operation()).status, 403);
      assert.deepEqual(calls, [], "Account operations must reject HR readers before querying or sending mail");
    }
  } finally { globalThis.__erpApiAccess = previousAccess; }
});

test("account details and patches reject inaccessible targets and malformed identifiers", async () => {
  setup({ target: { ...target, role: "superadmin" } });
  assert.equal((await item.GET(request(), context)).status, 404);
  setup();
  assert.equal((await item.GET(request(), { params: Promise.resolve({ id: "bad" }) })).status, 400);
  assert.equal(calls.length, 0);
  setup();
  const result = await (await item.GET(request(), context)).json();
  assert.deepEqual(result.rights, ["products.priceEdit"]);
  assert.deepEqual(result.modules, { ...modules, products: true });
});

test("patch uses one atomic RPC; escalation, unknown fields and missing modules never reach it", async () => {
  for (const body of [{ role: "admin", expectedVersion: 3 }, { salary: 5000, expectedVersion: 3 }, { rights: [], expectedVersion: 3 }]) {
    setup(); const response = await item.PATCH(request("PATCH", body), context);
    assert.ok([403, 422].includes(response.status));
    assert.equal(calls.filter(([method]) => method === "rpc").length, 0);
  }
  setup();
  const body = { rights: ["customers.add"], modules: { ...modules, customers: true }, expectedVersion: 3 };
  assert.equal((await item.PATCH(request("PATCH", body), context)).status, 200);
  assert.deepEqual(calls.filter(([method]) => method === "rpc"), [["rpc", "erp_update_user", { p_user_id: id, p_changes: body }]]);
  setup({ target: { ...target, account_status: "active" }, rpcError: { code: "40001", message: "This account changed. Reload before saving." } });
  assert.equal((await item.PATCH(request("PATCH", { account_status: "active", expectedVersion: 3 }), context)).status, 409);
  setup({ actor: { ...actor, id, role: "superadmin" }, target: { ...target, account_status: "active", role: "superadmin" } });
  assert.equal((await item.PATCH(request("PATCH", { role: "user", expectedVersion: 3 }), context)).status, 403);
});

test("creation never promotes through signup metadata and does not modify duplicate accounts", async () => {
  const body = { name: "New Staff", email: "new@example.test", role: "user", rights: [], modules };
  setup();
  assert.equal((await list.POST(request("POST", { ...body, role: "admin" }))).status, 403);
  assert.equal(calls.length, 0);
  for (const extra of [{ password: "test-password-long" }, { account_status: "active" }]) {
    setup();
    assert.equal((await list.POST(request("POST", { ...body, ...extra }))).status, 422);
    assert.equal(calls.length, 0);
  }
  setup();
  assert.equal((await list.POST(request("POST", body))).status, 201);
  assert.deepEqual(calls.find(([method]) => method === "signup"), ["signup", { email: body.email, options: { data: { name: body.name } } }]);
  assert.equal(calls.find(([method]) => method === "rpc")[2].p_changes.expectedVersion, 0);
  setup({ signup: { data: { user: { id, identities: [] } } } });
  assert.equal((await list.POST(request("POST", body))).status, 409);
  assert.equal(calls.filter(([method]) => method === "rpc").length, 0);
  setup({ rpcError: { code: "40001", message: "stale" } });
  const response = await list.POST(request("POST", body));
  assert.equal(response.status, 502);
  assert.deepEqual((await response.json()).registeredUserId, id);
});

test("pending accounts require superadmin approval and incomplete RPC results fail closed", async () => {
  setup();
  assert.equal((await item.PATCH(request("PATCH", { account_status: "active", expectedVersion: 3 }), context)).status, 403);
  assert.equal(calls.some(([method]) => method === "rpc"), false);
  assert.equal((await item.POST(request("POST", { action: "approve", expectedVersion: 3 }), context)).status, 403);
  setup({ actor: { ...actor, role: "superadmin" } });
  assert.equal((await item.POST(request("POST", { action: "disapprove", expectedVersion: 3 }), context)).status, 200);
  assert.deepEqual(calls.filter(([method]) => method === "rpc"), [["rpc", "erp_update_user", { p_user_id: id, p_changes: { account_status: "disapproved", expectedVersion: 3 } }]]);
  setup({ actor: { ...actor, role: "superadmin" } });
  assert.equal((await item.POST(request("POST", { action: "approve", expectedVersion: 2 }), context)).status, 409);
  assert.equal(calls.some(([method]) => method === "rpc"), false);
  setup({ emptyRpc: true });
  assert.equal((await item.PATCH(request("PATCH", { name: "Changed", expectedVersion: 3 }), context)).status, 502);
});

test("setup verification distinguishes a pending publication without exposing a password form grant", async () => {
  const link = () => new Request(`https://erp.test/api/users/setup/verify?token=${"s".repeat(43)}`);
  setup({ denied: 401 });
  assert.equal((await verify.GET(link())).status, 401);
  assert.equal(calls.length, 0);
  setup({ rpcData: { valid: false, pending: true, passwordChanged: false } });
  const pending = await verify.GET(link());
  assert.equal(pending.status, 409);
  assert.equal(pending.headers.get("cache-control"), "private, no-store");
  const body = await pending.json();
  assert.equal(body.pending, true);
  assert.equal(body.valid, undefined);
  assert.match(body.error, /being prepared.*Check again/i);
  setup({ rpcData: { valid: false, pending: true }, rpcError: { code: "42501" } });
  assert.equal((await verify.GET(link())).status, 403);
  setup({ rpcData: { valid: true, passwordChanged: false } });
  assert.deepEqual(await (await verify.GET(link())).json(), { valid: true, passwordChanged: false });
});

test("setup without installed-password progress submits the chosen password before completion", async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key" });
  const password = "fake-chosen-password-123";
  try {
    for (const providerStatus of [200, 403]) {
      setup({ rpcData: { valid: true, passwordChanged: false } });
      const providerCalls = [];
      globalThis.fetch = async (url, init) => {
        providerCalls.push([url, init]);
        assert.equal(calls.at(-1)[1], "erp_check_password_setup");
        assert.equal(calls.some(([method, name]) => method === "rpc" && name === "erp_complete_password_setup"), false);
        return Response.json({}, { status: providerStatus });
      };
      const response = await complete.POST(new Request("https://erp.test/api/users/setup", {
        method: "POST", headers: { Authorization: "Bearer verified-recovery", "Content-Type": "application/json" },
        body: JSON.stringify({ token: "s".repeat(43), password }),
      }));
      assert.equal(providerCalls.length, 1);
      const [url, init] = providerCalls[0];
      assert.equal(url, "https://example.supabase.co/auth/v1/user");
      assert.equal(init.method, "PUT");
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer verified-recovery");
      assert.deepEqual(JSON.parse(init.body), { password });
      assert.equal(response.status, providerStatus === 200 ? 200 : 409);
      assert.equal(calls.some(([method, name]) => method === "rpc" && name === "erp_complete_password_setup"), providerStatus === 200);
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
  }
});

test("approval remains saved when the setup mail provider rejects delivery", async () => {
  const before = { ...process.env };
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key", APP_URL: "https://erp.test" });
  try {
    for (const [code, status] of [["email_address_not_authorized", 503], ["over_email_send_rate_limit", 429], ["over_request_rate_limit", 429]]) {
      setup({ actor: { ...actor, role: "superadmin" }, emailError: { code, status: status === 429 ? 429 : 422, message: "private-provider-details" } });
      const response = await item.POST(request("POST", { action: "approve", expectedVersion: 3 }), context);
      assert.equal(response.status, status);
      const body = await response.json();
      assert.equal(body.approved, true, "The existing UI reloads saved approval on a mail failure");
      assert.equal(body.setupLinkSent, false);
      assert.doesNotMatch(JSON.stringify(body), /private-provider-details/);
      assert.equal(calls.filter(([method]) => method === "setup-email").length, 1, "No automatic email retry");
      assert.deepEqual(calls.filter(([method]) => method === "rpc").map(([, name]) => name), ["erp_update_user", "erp_reserve_password_setup", "erp_cancel_password_setup"]);
      const reservation = calls.find(([method, name]) => method === "rpc" && name === "erp_reserve_password_setup");
      assert.equal(reservation[2].p_expected_version, 4, "Reservation uses the saved approval version");
      assert.equal(calls.find(([method, name]) => method === "rpc" && name === "erp_cancel_password_setup")[2].p_token_hash, reservation[2].p_token_hash);
    }
  } finally {
    for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "APP_URL"]) {
      if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
    }
  }
});

test("setup resend reports sender configuration and rate limits without exposing provider errors", async () => {
  const before = { ...process.env };
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key", APP_URL: "https://erp.test" });
  try {
    for (const [code, status, message] of [
      ["email_address_not_authorized", 503, /custom SMTP/],
      ["over_email_send_rate_limit", 429, /email limit/],
      ["over_request_rate_limit", 429, /email limit/],
      ["email_address_invalid", 502, /mail provider/],
    ]) {
      setup({ actor: { ...actor, role: "superadmin" }, target: { ...target, approved_at: "2026-12-10T00:00:00Z", password_setup_required: true }, emailError: { code, status: status === 429 ? 429 : 422, message: "private-provider-details" } });
      const response = await item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context);
      assert.equal(response.status, status);
      const body = await response.json();
      assert.equal(body.approved, true);
      assert.equal(body.setupLinkSent, false);
      assert.match(body.error, message);
      assert.ok(!JSON.stringify(body).includes("private-provider-details"));
      assert.equal(calls.filter(([method]) => method === "setup-email").length, 1);
      assert.equal(calls.some(([method, name]) => method === "rpc" && name === "erp_publish_password_setup"), false, "A rejected resend must retain the existing setup hash");
      assert.equal(calls.find(([method, name]) => method === "rpc" && name === "erp_cancel_password_setup")[2].p_token_hash,
        calls.find(([method, name]) => method === "rpc" && name === "erp_reserve_password_setup")[2].p_token_hash);
    }
    setup({ actor: { ...actor, role: "superadmin" }, target: { ...target, approved_at: "2026-12-10T00:00:00Z", password_setup_required: true }, emailThrows: true });
    const uncertain = await item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context);
    assert.equal(uncertain.status, 502);
    assert.equal((await uncertain.json()).setupLinkSent, false);
    assert.equal(calls.some(([method, name]) => method === "rpc" && name === "erp_publish_password_setup"), false, "An uncertain dispatch must not replace the app setup hash");
    assert.equal(calls.some(([method, name]) => method === "rpc" && name === "erp_cancel_password_setup"), false, "Unknown outcomes retain the unresolved attempt");
    for (const status of [0, 408, 500, 502, 503, 504]) {
      setup({ actor: { ...actor, role: "superadmin" }, target: { ...target, approved_at: "2026-12-10T00:00:00Z", password_setup_required: true }, emailError: { status, message: "private-transport-details" } });
      const unknown = await item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context);
      assert.equal(unknown.status, 502);
      assert.match((await unknown.json()).error, /uncertain.*inspect.*pending/i);
      assert.equal(calls.some(([method, name]) => method === "rpc" && ["erp_cancel_password_setup", "erp_publish_password_setup"].includes(name)), false, "SDK-returned network/gateway errors retain the unresolved attempt");
    }
    setup({ actor: { ...actor, role: "superadmin" }, target: { ...target, approved_at: "2026-12-10T00:00:00Z", password_setup_required: true } });
    const response = await item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.setupEmailStatus, "accepted");
    assert.match(body.message, /accepted.*delivery.*not confirmed/i);
    assert.doesNotMatch(body.message, /was emailed/);
    const redirect = new URL(calls.find(([method]) => method === "setup-email")[2].redirectTo);
    assert.equal(redirect.origin, "https://erp.test");
    assert.equal(redirect.pathname, "/reset-password");
    assert.match(redirect.searchParams.get("setup_token"), /^[A-Za-z0-9_-]{43}$/);
    const reservation = calls.find(([method, name]) => method === "rpc" && name === "erp_reserve_password_setup");
    const publication = calls.find(([method, name]) => method === "rpc" && name === "erp_publish_password_setup");
    assert.equal(reservation[2].p_token_hash.length, 64);
    assert.equal(reservation[2].p_email, target.email);
    assert.equal(reservation[2].p_expected_version, 3);
    assert.equal(publication[2].p_token_hash, reservation[2].p_token_hash);
    assert.ok(calls.indexOf(reservation) < calls.findIndex(([method]) => method === "setup-email"));
    assert.ok(calls.findIndex(([method]) => method === "setup-email") < calls.indexOf(publication));
    setup({ actor: { ...actor, role: "superadmin" }, target: { ...target, approved_at: "2026-12-10T00:00:00Z", password_setup_required: true }, rpcErrors: { erp_publish_password_setup: { code: "23514" } } });
    const issueFailure = await item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context);
    assert.equal(issueFailure.status, 409);
    const failureBody = await issueFailure.json();
    assert.equal(failureBody.setupLinkSent, false);
    assert.match(failureBody.error, /accepted.*could not be issued/i);
    setup({ actor: { ...actor, role: "superadmin" }, target: { ...target, approved_at: "2026-12-10T00:00:00Z", password_setup_required: true }, rpcErrors: { erp_reserve_password_setup: { code: "40001" } } });
    assert.equal((await item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context)).status, 409);
    assert.equal(calls.some(([method]) => method === "setup-email"), false);
    setup({ actor: { ...actor, role: "superadmin" }, target: { ...target, approved_at: "2026-12-10T00:00:00Z", password_setup_required: true }, rpcErrors: { erp_reserve_password_setup: { code: "55P03" } } });
    const busy = await item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context);
    assert.equal(busy.status, 409);
    assert.match((await busy.json()).error, /already pending.*inspect delivery/i);
    assert.equal(calls.some(([method]) => method === "setup-email"), false);
    setup({ actor: { ...actor, role: "superadmin" }, target: { ...target, approved_at: "2026-12-10T00:00:00Z", password_setup_required: true }, emailError: { code: "over_email_send_rate_limit" }, rpcErrors: { erp_cancel_password_setup: { code: "42501" } } });
    const cancelFailure = await item.PUT(request("PUT", { action: "resend", expectedVersion: 3 }), context);
    assert.equal(cancelFailure.status, 502);
    assert.match((await cancelFailure.json()).error, /reservation could not be released/i);
    setup({ actor: { ...actor, role: "superadmin" } });
    const approval = await item.POST(request("POST", { action: "approve", expectedVersion: 3 }), context);
    assert.equal(approval.status, 200);
    const approved = await approval.json();
    assert.equal(approved.user.account_status, "pending", "Mail acceptance must not activate an account");
    assert.deepEqual(calls.find(([method, name]) => method === "rpc" && name === "erp_update_user")[2].p_changes, { approved: true, expectedVersion: 3 });
    assert.equal(calls.find(([method, name]) => method === "rpc" && name === "erp_reserve_password_setup")[2].p_expected_version, 4, "Reservation uses the newly approved version");
  } finally {
    for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "APP_URL"]) {
      if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
    }
  }
});
