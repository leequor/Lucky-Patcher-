import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import * as validation from "../app/lib/customer-validation.mjs";
import * as query from "../app/lib/customer-query.mjs";
import * as businessTime from "../app/lib/business-time.mjs";
import { buildAccessSession, hasSessionRight } from "../app/lib/rights-registry.mjs";

const require = createRequire(import.meta.url);
const original = { id: "C000117", code: "C000117", name: "Original customer", address: "Original address", pay_terms: "COD" };
const replacement = { code: " C000117 ", name: "Different customer", address: "Different address", pay_terms: "Prepaid" };

async function route(path) {
  const file = new URL(`../app/api/customers/${path}route.js`, import.meta.url);
  let source = await readFile(file, "utf8");
  source = source.replace(/from "([^"]+)"/g, (_match, specifier) => specifier.endsWith("/customer-access")
    ? `from "data:text/javascript,export const authorizeCustomerRight = (...args) => globalThis.customerRecoveryAuthorize(...args)"`
    : `from "${new URL(specifier, file).href}"`);
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}
const [createRoute, restoreRoute] = await Promise.all([route(""), route("[id]/restore/")]);
function authorize(supabase, role = "admin") {
  const session = buildAccessSession({ role, account_status: "active" }, ["customers.view", "customers.add", "customers.restore"], { customers: true });
  globalThis.customerRecoveryAuthorize = async (_request, right) => hasSessionRight(session, `customers.${right}`)
    ? { supabase }
    : { response: Response.json({ error: "Customer permission required." }, { status: 403 }) };
}
const createRequest = () => new Request("https://erp.test/api/customers", { method: "POST", body: JSON.stringify(replacement) });

test("duplicate creation explains reserved deleted codes without replacing or restoring the original", async () => {
  const inserts = [];
  const database = {
    from(table) { assert.equal(table, "customer"); return this; },
    insert(value) { inserts.push(value); return this; },
    select() { return this; },
    async single() { return { data: null, error: { code: "23505", message: "private constraint details" } }; },
  };
  for (const role of ["admin", "user"]) {
    authorize(database, role);
    const response = await createRoute.POST(createRequest());
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.code, "customer_code_reserved");
    assert.match(body.error, /deleted.*reserved.*history/i);
    assert.match(body.error, /administrator.*restore/i);
    assert.ok(body.errors.code);
    assert.doesNotMatch(JSON.stringify(body), /private constraint|Original customer|is_deleted|stamp/);
  }
  assert.equal(inserts.length, 2);
  assert.deepEqual(inserts[0], { custno: "C000117", custname: "Different customer", address: "Different address", payterm: "Prepaid" });
});

test("the actual restore handler retains its own permission boundary and the original identity", async () => {
  const calls = [];
  const database = { async rpc(name, args) {
    calls.push([name, args]);
    return { data: { success: true, customer: original }, error: null };
  } };
  const request = () => new Request("https://erp.test/api/customers/C000117/restore", { method: "POST" });
  const params = { params: Promise.resolve({ id: "C000117" }) };
  authorize(database, "user");
  assert.equal((await restoreRoute.POST(request(), params)).status, 403);
  assert.deepEqual(calls, [], "An Add right cannot restore deleted customers");
  authorize(database);
  const response = await restoreRoute.POST(request(), params);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { customer: original });
  assert.deepEqual(calls, [["restore_customer", { p_customer_id: "C000117" }]]);
  authorize({ rpc: async () => ({ data: null, error: { code: "42501" } }) });
  assert.equal((await restoreRoute.POST(request(), params)).status, 403, "Database denial remains authoritative");
});

const components = Object.fromEntries(await Promise.all(["customer-form", "customer-list"].map(async (name) => {
  const filename = `${name}.js`;
  const source = await readFile(new URL(`../app/components/${filename}`, import.meta.url), "utf8");
  const { code } = await transform(source, { filename, jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
  return [name, code];
})));
function nodes(node) {
  return Array.isArray(node) ? node.flatMap(nodes) : node?.props ? [node, ...nodes(node.props.children)] : [];
}
function text(node) {
  return Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
}

// Exercise compiled components and actual handlers with only hook scheduling,
// auth and HTTP/DB boundaries supplied. No server, browser or hosted DB writes.
async function mount(name, props, fetch) {
  const state = [], dependencies = [], effects = [], requests = [];
  let cursor = 0, effectCursor = 0, dirty = true, tree;
  const router = { replace() { assert.fail("Unexpected login redirect"); } };
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], (value) => { state[index] = typeof value === "function" ? value(state[index]) : value; dirty = true; }];
    },
    useEffect(effect, deps) {
      const index = effectCursor++;
      if (!dependencies[index] || deps.some((value, i) => value !== dependencies[index][i])) effects.push(effect);
      dependencies[index] = deps;
    },
  };
  const imports = {
    react: hooks, "next/link": "a", "next/navigation": { useRouter: () => router },
    "../lib/customer-validation.mjs": validation, "../lib/customer-query.mjs": query,
    "../lib/business-time.mjs": businessTime,
    "./customer-form": "customer-form",
    "./supabase-client": { getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "synthetic-session" } }, error: null }) } }) },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "fetch", components[name])(
    (id) => Object.hasOwn(imports, id) ? imports[id] : require(id), module, module.exports,
    async (url, init = {}) => { requests.push([String(url), init]); return fetch(String(url), init); },
  );
  const ui = {
    requests,
    async flush() {
      for (let i = 0; i < 8; i++) {
        cursor = 0; effectCursor = 0; dirty = false;
        tree = module.exports.default(props);
        effects.splice(0).forEach((effect) => effect());
        await new Promise(setImmediate);
        if (!dirty) return;
      }
      assert.fail("Component did not settle");
    },
    find(predicate) { return nodes(tree).find(predicate); },
    get tree() { return tree; },
  };
  await ui.flush();
  return ui;
}

test("the real Add form displays recovery guidance and only offers an authorized read-only lookup", async () => {
  for (const canRecover of [true, false]) {
    const lookups = [];
    const ui = await mount("customer-form", {
      accessToken: "synthetic-session", mode: "add", onAuthExpired() {},
      onFindExisting: canRecover ? (code) => lookups.push(code) : undefined,
      onSuccess() { assert.fail("Duplicate creation must not succeed"); },
    }, async () => {
      authorize({ from() { return this; }, insert() { return this; }, select() { return this; }, single: async () => ({ data: null, error: { code: "23505" } }) });
      return createRoute.POST(createRequest());
    });
    for (const [name, value] of Object.entries(replacement)) {
      ui.find((node) => node.props.name === name).props.onChange({ target: { name, value } });
      await ui.flush();
    }
    await ui.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    await ui.flush();
    assert.match(text(ui.find((node) => node.props.role === "alert")), /deleted.*reserved.*history/i);
    const lookup = ui.find((node) => node.type === "button" && text(node) === "Find existing customer");
    assert.equal(Boolean(lookup), canRecover);
    assert.equal(ui.requests.length, 1, "No automatic lookup, retry or restore");
    assert.equal(ui.find((node) => node.props.name === "name").props.value, "Different customer");
    if (lookup) {
      lookup.props.onClick();
      assert.deepEqual(lookups, ["C000117"]);
      ui.find((node) => node.props.name === "code").props.onChange({ target: { name: "code", value: "C000118" } });
      await ui.flush();
      assert.equal(ui.find((node) => node.type === "button" && text(node) === "Find existing customer"), undefined);
    }
  }
});

test("customer recovery clears stale filters, reviews all records and restores only the original row", async () => {
  let restored = false;
  const writes = [];
  const ui = await mount("customer-list", {}, async (url, init) => {
    if (url.endsWith("/access")) return Response.json({ canViewCustomers: true, canAddCustomers: true, canEditCustomers: true, canDeleteCustomers: true, canRestoreCustomers: true, canSeeDeleted: true });
    if (init.method === "POST") {
      writes.push([url, init]); restored = true;
      return Response.json({ customer: original });
    }
    const params = new URL(url, "https://erp.test").searchParams;
    const found = params.get("search") === "C000117" && params.get("payTerms") === "" && (params.get("status") === "all" || restored);
    return Response.json({ customers: found ? [{ ...original, is_deleted: !restored }] : [], total: found ? 1 : 0, counts: { active: restored ? 1 : 0, deleted: restored ? 0 : 1, all: 1 } });
  });
  ui.find((node) => node.type === "input" && node.props.placeholder === "e.g. Net 30").props.onChange({ target: { value: "Net 30" } });
  await ui.flush();
  ui.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  await ui.flush();
  ui.find((node) => node.type === "button" && text(node) === "Add customer").props.onClick();
  await ui.flush();
  const form = ui.find((node) => node.type === "customer-form");
  assert.equal(typeof form.props.onFindExisting, "function");
  form.props.onFindExisting("C000117");
  await ui.flush();
  const params = new URL(ui.requests.at(-1)[0], "https://erp.test").searchParams;
  assert.deepEqual(Object.fromEntries(params), { page: "1", pageSize: "20", search: "C000117", status: "all", payTerms: "" });
  assert.equal(ui.find((node) => node.type === "customer-form"), undefined);
  assert.match(text(ui.tree), /Original customer/);
  assert.deepEqual(writes, [], "Finding the record is read-only");
  await ui.find((node) => node.type === "button" && text(node) === "Restore").props.onClick();
  await ui.flush();
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], "/api/customers/C000117/restore");
  assert.equal(writes[0][1].body, undefined, "Unsubmitted replacement details cannot overwrite history on restore");
  assert.equal(new URL(ui.requests.at(-1)[0], "https://erp.test").searchParams.get("status"), "active");
  assert.match(text(ui.tree), /Customer restored to the active list/);
});

test("ordinary customer editors receive no deleted-record recovery control", async () => {
  const ui = await mount("customer-list", {}, async (url) => url.endsWith("/access")
    ? Response.json({ canViewCustomers: true, canAddCustomers: true, canEditCustomers: true, canDeleteCustomers: true, canRestoreCustomers: false, canSeeDeleted: false })
    : Response.json({ customers: [], total: 0, counts: { active: 0 } }));
  ui.find((node) => node.type === "button" && text(node) === "Add customer").props.onClick();
  await ui.flush();
  assert.equal(ui.find((node) => node.type === "customer-form").props.onFindExisting, undefined);
  assert.equal(ui.requests.some(([url]) => new URL(url, "https://erp.test").searchParams.get("status") === "all"), false);
});
