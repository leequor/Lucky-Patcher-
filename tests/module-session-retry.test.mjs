import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import * as definitions from "../app/lib/report-definitions.mjs";
import * as query from "../app/lib/report-query.mjs";
import * as presentation from "../app/lib/report-presentation.mjs";
import * as validation from "../app/lib/user-validation.mjs";
import * as rights from "../app/lib/rights-registry.mjs";
import * as auditQuery from "../app/lib/audit-query.mjs";
import * as businessTime from "../app/lib/business-time.mjs";

const require = createRequire(import.meta.url);
const componentNames = ["report-list", "user-management", "audit-log-viewer"];
const compiled = Object.fromEntries(await Promise.all(componentNames.map(async (name) => {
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

// Real compiled effects/handlers; only hook scheduling, SDK and HTTP are supplied.
async function mount(name, options = {}) {
  let cursor = 0, dirty = true, tree, attempts = 0, authListener;
  const slots = [], effects = [], requests = [], redirects = [];
  const changed = (previous, next) => !previous || next.some((value, i) => !Object.is(value, previous[i]));
  const hooks = {
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[index].value, (value) => { slots[index].value = typeof value === "function" ? value(slots[index].value) : value; dirty = true; }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useCallback(callback, deps) {
      const index = cursor++;
      if (changed(slots[index]?.deps, deps)) slots[index] = { value: callback, deps };
      return slots[index].value;
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (changed(slots[index]?.deps, deps)) { slots[index] = { ...slots[index], deps }; effects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = effect(); }); }
    },
  };
  const session = { access_token: "synthetic-session" };
  const router = { replace: (url) => redirects.push(url) };
  const auth = {
    getSession: async () => { attempts++; return options.session ? options.session(attempts) : { data: { session }, error: null }; },
    onAuthStateChange: (listener) => {
      authListener = listener;
      if (Object.hasOwn(options, "initialSession")) queueMicrotask(() => listener("INITIAL_SESSION", options.initialSession));
      return { data: { subscription: { unsubscribe() {} } } };
    },
    signOut() { assert.fail("A read error must never sign out"); },
  };
  const imports = {
    react: hooks, "next/link": "a", "next/navigation": { useRouter: () => router },
    "./supabase-client": { getSupabaseClient: () => ({ auth }) },
    "../lib/report-definitions.mjs": definitions, "../lib/report-query.mjs": query,
    "../lib/report-presentation.mjs": presentation, "../lib/report-export.mjs": {}, "./report-print.css": {},
    "../lib/user-validation.mjs": validation, "../lib/rights-registry.mjs": rights,
    "../lib/audit-query.mjs": auditQuery,
    "../lib/business-time.mjs": businessTime,
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "fetch", compiled[name])(
    (id) => Object.hasOwn(imports, id) ? imports[id] : require(id), module, module.exports,
    async (url, init) => {
      requests.push([url, init]);
      if (options.fetch) return options.fetch(url, init);
      if (name === "audit-log-viewer") return Response.json(url === "/api/audit/access" ? { canViewAudit: true } : { entries: [], total: 0 });
      return Response.json(name === "report-list" ? { reports: [] } : { users: [], total: 0, actor: { id: "admin", role: "admin" } });
    },
  );
  const ui = {
    requests, redirects,
    get attempts() { return attempts; },
    async flush() {
      for (let i = 0; i < 10; i++) {
        if (dirty) { cursor = 0; dirty = false; tree = module.exports.default(); }
        effects.splice(0).forEach((effect) => effect());
        await new Promise(setImmediate);
        if (!dirty && effects.length === 0) return;
      }
      assert.fail("Component did not settle");
    },
    find(predicate) { return nodes(tree).find(predicate); },
    async retry() {
      const retry = ui.find((node) => node.type === "button" && /^Retry/.test(text(node)));
      assert.ok(retry, "Session errors must offer a working retry");
      retry.props.onClick(); await ui.flush();
    },
    emitSignedOut() { authListener?.("SIGNED_OUT", null); },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()); },
  };
  await ui.flush();
  return ui;
}

for (const name of componentNames) {
  test(`${name}: temporary SDK errors show retry, never use an error's cached session and retry the SDK`, async () => {
    for (const failure of [
      () => ({ data: { session: null }, error: { name: "AuthRetryableFetchError", status: 503 } }),
      () => ({ data: { session: { access_token: "unverified-cache" } }, error: { name: "AuthRetryableFetchError", status: 503 } }),
      () => { throw new Error("offline"); },
    ]) {
      const ui = await mount(name, { session: (attempt) => attempt === 1 ? failure() : { data: { session: { access_token: "synthetic-session" } }, error: null } });
      assert.deepEqual(ui.redirects, [], "A temporary read error is not proof of logout");
      assert.equal(ui.requests.length, 0, "No cached session may authorize data after a failed read");
      assert.match(text(ui.find((node) => node.props.role === "alert")), /session.*could not/i);
      await ui.retry();
      assert.equal(ui.attempts, 2);
      assert.equal(ui.requests.length, name === "audit-log-viewer" ? 2 : 1);
      assert.equal(ui.requests[0][1].headers.Authorization, "Bearer synthetic-session");
      assert.equal(ui.find((node) => node.props.role === "alert"), undefined);
      assert.deepEqual(ui.redirects, []);
      ui.unmount();
    }
  });

  test(`${name}: a genuinely absent SDK session still redirects before protected reads`, async () => {
    const ui = await mount(name, { session: () => ({ data: { session: null }, error: null }) });
    assert.deepEqual(ui.redirects, ["/login"]);
    assert.equal(ui.requests.length, 0);
    ui.unmount();
  });

  test(`${name}: API 401 still redirects without falling back to cached protected data`, async () => {
    const ui = await mount(name, { fetch: () => Response.json({ error: "Session revoked" }, { status: 401 }) });
    assert.deepEqual(ui.redirects, ["/login"]);
    assert.equal(ui.requests.length, 1);
    assert.equal(ui.find((node) => node.type === "table"), undefined);
    assert.equal(ui.attempts, 1, "A 401 cannot trigger an SDK retry that recovers old access");
    ui.unmount();
  });
}

test("user-management retains its existing signed-out event handling", async () => {
  const ui = await mount("user-management");
  ui.emitSignedOut();
  assert.deepEqual(ui.redirects, ["/login"]);
  ui.unmount();
});

test("user-management INITIAL_SESSION cannot turn a temporary session read failure into logout or cached access", async () => {
  for (const initialSession of [null, { access_token: "unverified-initial-session" }]) {
    const ui = await mount("user-management", {
      initialSession,
      session: (attempt) => attempt === 1
        ? { data: { session: null }, error: { name: "AuthRetryableFetchError", status: 503 } }
        : { data: { session: { access_token: "synthetic-session" } }, error: null },
    });
    assert.deepEqual(ui.redirects, [], "Uncertain initial recovery must leave the explicit session error retryable");
    assert.equal(ui.requests.length, 0, "An initial notification cannot authorize data after a failed read");
    assert.match(text(ui.find((node) => node.props.role === "alert")), /session.*could not/i);
    await ui.retry();
    assert.deepEqual(ui.redirects, []);
    assert.equal(ui.attempts, 2);
    assert.equal(ui.requests.length, 1);
    assert.equal(ui.requests[0][1].headers.Authorization, "Bearer synthetic-session");
    ui.emitSignedOut();
    assert.deepEqual(ui.redirects, ["/login"], "Confirmed sign-out must still redirect after retry");
    ui.unmount();
  }
});

test("audit-log-viewer checks access before fetching entries and retains explicit permission denial", async () => {
  const denied = await mount("audit-log-viewer", { fetch: () => Response.json({ canViewAudit: false }) });
  assert.deepEqual(denied.redirects, []);
  assert.deepEqual(denied.requests.map(([url]) => url), ["/api/audit/access"]);
  assert.match(text(denied.find((node) => node.type === "main")), /Only superadmin users/);
  denied.unmount();

  const revoked = await mount("audit-log-viewer", { fetch: (url) => url === "/api/audit/access"
    ? Response.json({ canViewAudit: true })
    : Response.json({ error: "Session revoked" }, { status: 401 }) });
  assert.equal(revoked.requests.length, 2);
  assert.equal(revoked.requests[0][0], "/api/audit/access");
  assert.match(revoked.requests[1][0], /^\/api\/audit\?/);
  assert.deepEqual(revoked.redirects, ["/login"]);
  assert.equal(revoked.find((node) => node.type === "table"), undefined);
  revoked.unmount();
});
