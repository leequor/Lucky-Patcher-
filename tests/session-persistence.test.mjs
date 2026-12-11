import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

// Behavioral checks execute the real shell effect; only React scheduling, the
// auth boundary and navigation are supplied. No browser credentials are used.
const source = await readFile(new URL("../app/components/app-shell.js", import.meta.url), "utf8");
const { parse } = createRequire(import.meta.url)("next/dist/compiled/babel/parser");
const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
const body = ast.program.body.find((node) => node.type === "ExportDefaultDeclaration").declaration.body.body;
const effects = body.filter((node) => node.expression?.callee?.name === "useEffect");
const authEffect = effects.find((node) => source.slice(node.start, node.end).includes("onAuthStateChange"));
const accessEffect = effects.find((node) => source.slice(node.start, node.end).includes('fetch("/api/session"'));
const tick = () => new Promise(setImmediate);
const session = { access_token: "synthetic-session", user: { id: "synthetic-user" } };
let userAccessSource = await readFile(new URL("../app/lib/user-access.js", import.meta.url), "utf8");
userAccessSource = userAccessSource.replace('import { createClient } from "@supabase/supabase-js";', "const createClient = (...args) => globalThis.__sessionClient(...args);")
  .replace('"./rights-registry.mjs"', JSON.stringify(new URL("../app/lib/rights-registry.mjs", import.meta.url).href));
const { getUserSession } = await import(`data:text/javascript;base64,${Buffer.from(userAccessSource).toString("base64")}`);
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://erp.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-public-key";

function shellEffect(effect, extra = {}) {
  let listener, cleanup;
  const pending = Promise.withResolvers();
  const state = {
    isPublic: false, pathname: "/customers", reload: 0, session: null, access: null, error: "", checking: true,
    redirects: [], AbortController,
    router: { replace: (path) => state.redirects.push(path) },
    getSupabaseClient: () => ({ auth: {
      onAuthStateChange(callback) { listener = callback; return { data: { subscription: { unsubscribe() { listener = null; } } } }; },
      getSession: () => pending.promise,
    } }),
    useEffect(callback) { cleanup = callback(); },
    ...extra,
  };
  for (const name of ["session", "access", "error", "checking"]) {
    state[`set${name[0].toUpperCase()}${name.slice(1)}`] = (value) => { state[name] = value; };
  }
  runInNewContext(source.slice(effect.start, effect.end), state);
  return { state, finish: pending.resolve, emit: (event, nextSession) => listener?.(event, nextSession), unmount: () => cleanup?.() };
}

test("transient initial refresh failure shows retry without redirecting or deleting the session", async () => {
  const ui = shellEffect(authEffect);
  // auth-js emits INITIAL_SESSION,null when its initial read fails, including
  // retryable refresh errors; getSession carries the error instead of absence.
  ui.emit("INITIAL_SESSION", null);
  ui.finish({ data: { session: null }, error: { name: "AuthRetryableFetchError", status: 503 } });
  await tick();
  assert.deepEqual(ui.state.redirects, [], "A temporary refresh failure must not navigate to login");
  assert.match(ui.state.error, /couldn't check your sign-in status/);
  assert.equal(ui.state.checking, false);
  ui.unmount();
});

test("a delayed session read cannot resurrect a session after SIGNED_OUT", async () => {
  const ui = shellEffect(authEffect, { session, access: { profile: { account_status: "active" } } });
  ui.emit("SIGNED_OUT", null);
  ui.finish({ data: { session }, error: null });
  await tick();
  assert.equal(ui.state.session, null, "A completed stale read must not restore signed-out access");
  assert.equal(ui.state.access, null);
  assert.deepEqual(ui.state.redirects, ["/login"]);
  ui.unmount();
});

test("a delayed initial notification or session read cannot overwrite TOKEN_REFRESHED", async () => {
  const ui = shellEffect(authEffect);
  const refreshed = { ...session, access_token: "synthetic-refreshed-session" };
  ui.emit("TOKEN_REFRESHED", refreshed);
  ui.emit("INITIAL_SESSION", null);
  ui.finish({ data: { session }, error: null });
  await tick();
  assert.equal(ui.state.session, refreshed);
  assert.deepEqual(ui.state.redirects, []);
  ui.unmount();
});

test("confirmed initial absence and SIGNED_OUT still send protected pages to login", async () => {
  const ui = shellEffect(authEffect);
  ui.finish({ data: { session: null }, error: null });
  await tick();
  assert.equal(ui.state.session, null);
  assert.deepEqual(ui.state.redirects, ["/login"]);
  ui.unmount();
});

test("session/profile/network failures block workspace access without pretending the user signed out", async () => {
  for (const fetch of [
    async () => Response.json({ error: "Access check unavailable" }, { status: 502 }),
    async () => Response.json({ error: "Profile unavailable" }, { status: 500 }),
    async () => { throw new TypeError("Network unavailable"); },
  ]) {
    const ui = shellEffect(accessEffect, { session, access: { profile: { account_status: "active" } }, fetch });
    await tick();
    assert.equal(ui.state.session, session);
    assert.equal(ui.state.access, null, "Unverified access must never leave protected content active");
    assert.ok(ui.state.error);
    assert.deepEqual(ui.state.redirects, []);
    ui.unmount();
  }
});

test("a confirmed invalid session redirects, and inactive account results grant no workspace access", async () => {
  const denied = shellEffect(accessEffect, { session, fetch: async () => Response.json({ error: "Session revoked" }, { status: 401 }) });
  await tick();
  assert.equal(denied.state.session, null);
  assert.equal(denied.state.access, null);
  assert.deepEqual(denied.state.redirects, ["/login"]);
  denied.unmount();
  for (const account_status of ["pending", "blocked", "deleted", "separated", "disapproved"]) {
    const access = { profile: { account_status }, modules: {}, rights: [], canManageUsers: false };
    const ui = shellEffect(accessEffect, { session, fetch: async () => Response.json(access) });
    await tick();
    assert.equal(ui.state.access.profile.account_status, account_status);
    assert.deepEqual(ui.state.access.rights, []);
    assert.equal(ui.state.checking, false);
    assert.deepEqual(ui.state.redirects, []);
    ui.unmount();
  }
});

test("retryable Supabase Auth errors are service failures, while rejected sessions remain 401", async (context) => {
  context.after(() => { delete globalThis.__sessionClient; });
  const request = new Request("https://erp.test/api/session", { headers: { Authorization: "Bearer synthetic-session" } });
  for (const [fetch, expected] of [
    [async () => { throw new TypeError("Synthetic network failure"); }, 503],
    [async () => Response.json({ message: "Synthetic outage" }, { status: 503 }), 503],
    [async () => new Response("Synthetic proxy response", { status: 502 }), 503],
    [async () => Response.json({ message: "Synthetic rate limit" }, { status: 429 }), 503],
    [async () => new Response("Synthetic invalid JSON", { status: 200 }), 503],
    [async () => Response.json({ error_code: "invalid_jwt", message: "Synthetic invalid session" }, { status: 401 }), 401],
    [async () => Response.json({ error_code: "session_not_found", message: "Synthetic revoked session" }, { status: 403 }), 401],
  ]) {
    // The installed SDK handles these fake HTTP responses exactly as it handles
    // the provider; its error class/status are not recreated in the test.
    globalThis.__sessionClient = (url, key, options) => createClient(url, key, { ...options, global: { ...options.global, fetch } });
    assert.equal((await getUserSession(request)).response.status, expected, "Transport outages must be retryable; genuine session rejection must not be bypassed");
  }
});
