import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { isRecoveryLink, verifyRecoverySession } from "../app/lib/recovery-link.mjs";

// Real component handlers, recovery verification and client factory. Only React
// scheduling, browser storage and provider transport are synthetic; no network.
const { parse } = createRequire(import.meta.url)("next/dist/compiled/babel/parser");
const source = await readFile(new URL("../app/components/reset-password-form.js", import.meta.url), "utf8");
const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
const component = ast.program.body.find((node) => node.type === "ExportDefaultDeclaration").declaration;
const markup = component.body.body.find((node) => node.type === "VariableDeclaration" && node.declarations[0].id.name === "isSetup");
const body = source.slice(component.body.start + 1, markup.start);
const factory = (await readFile(new URL("../app/components/supabase-client.js", import.meta.url), "utf8"))
  .replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
const originalHref = "https://synthetic.invalid/reset-password#type=recovery&access_token=account-A&refresh_token=refresh-A";

async function mount(options = {}) {
  let shared = { access_token: "account-A", user: { id: "A" } }, cursor = 0, mounted = false, current;
  const slots = [], effects = [], updates = [], signouts = [], clients = [], requests = [], redirects = [], historyCalls = [];
  const createClient = (_url, _key, settings) => {
    const isolated = settings.auth.persistSession === false;
    let own = null;
    const session = () => isolated ? own : shared;
    const client = { auth: {
      async setSession(tokens) {
        assert.deepEqual(tokens, { access_token: "account-A", refresh_token: "refresh-A" });
        if (options.installError) return { data: { session: null }, error: new Error("synthetic expired recovery") };
        own = { access_token: tokens.access_token, user: { id: "A" } };
        return { data: { session: own }, error: null };
      },
      async getSession() { return { data: { session: session() }, error: null }; },
      async getUser(token) { return { data: { user: { id: token === "account-A" ? "A" : "B" } }, error: null }; },
      async updateUser() { updates.push(session()?.user.id); return { error: options.updateError || null }; },
      async signOut() {
        signouts.push(session()?.user.id);
        if (options.signOutError) return { error: new Error("synthetic signout failed") };
        if (isolated) own = null; else shared = null;
        return { error: null };
      },
    } };
    clients.push({ settings, isolated });
    return client;
  };
  const { getSupabaseClient } = new Function("createClient", "authStorage", "process", `${factory}\nreturn { getSupabaseClient };`)(
    createClient, {}, { env: { NEXT_PUBLIC_SUPABASE_URL: "https://synthetic.invalid", NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-public-key" } },
  );
  const window = { location: { href: options.setup ? originalHref.replace("#", `?setup_token=${"s".repeat(43)}#`) : originalHref,
    assign: (url) => redirects.push(url) } };
  const historyState = { nextRouterState: "preserved" };
  window.history = { state: historyState, replaceState(nextState, title, url) {
    assert.equal(nextState, historyState); assert.equal(title, "");
    historyCalls.push(url); window.location.href = new URL(url, window.location.href).href;
  } };
  class FormData { constructor(form) { this.fields = form.fields; } get(key) { return this.fields[key]; } }
  const renderComponent = new Function("useRouter", "useState", "useEffect", "getSupabaseClient", "isRecoveryLink", "verifyRecoverySession", "window", "FormData", "fetch", `
    const minimumPasswordLength = 6, setupMinimumPasswordLength = 8, maximumSetupPasswordLength = 128;
    const invalidLinkMessage = "Invalid recovery link";
    const isInitialSetup = ${Boolean(options.setup)};
    function getRecoveryAccessToken(href) { return new URLSearchParams(new URL(href).hash.slice(1)).get("access_token"); }
    ${body}
    return { handleSubmit, linkIsValid, notice, isCheckingLink };`);
  const render = () => {
    cursor = 0;
    current = renderComponent(() => ({ replace: (url) => redirects.push(url), refresh() {} }),
      (initial) => { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], (value) => { slots[index] = typeof value === "function" ? value(slots[index]) : value; }]; },
      (effect) => { if (!mounted) effects.push(effect); }, getSupabaseClient, isRecoveryLink, verifyRecoverySession, window, FormData,
      async (url, init) => {
        requests.push([url, init]);
        assert.equal(new Headers(init.headers).get("authorization"), "Bearer account-A");
        return url.includes("/verify") ? Response.json({ valid: true }) : options.setupResponse ? options.setupResponse() : Response.json({ profile: { account_status: "active" } });
      });
    mounted = true;
    return current;
  };
  render(); effects.forEach((effect) => effect());
  await new Promise(setImmediate); render();
  return { updates, signouts, clients, requests, redirects, historyCalls, render,
    switchToB() { shared = { access_token: "account-B", user: { id: "B" } }; },
    get href() { return window.location.href; },
    get sharedAccount() { return shared?.user.id; },
    async submit() { const ui = render(); assert.equal(ui.linkIsValid, true); await ui.handleSubmit({ preventDefault() {}, currentTarget: { fields: { password: "synthetic-password", "confirm-password": "synthetic-password" } } }); render(); },
  };
}

test("normal A recovery stays bound to A after another tab signs in as B", async () => {
  const ui = await mount();
  assert.equal(ui.render().linkIsValid, true);
  assert.equal(new URL(ui.href).hash, "", "Recovery tokens must leave the address before the password form opens");
  assert.deepEqual(ui.historyCalls, ["/reset-password"]);
  ui.switchToB(); await ui.submit();
  assert.deepEqual(ui.updates, ["A"], "A's recovery must never update the current B account");
  assert.deepEqual(ui.signouts, ["A"], "Recovery must not sign out B");
  assert.equal(ui.sharedAccount, "B");
  assert.ok(ui.redirects.includes("/login"));
  assert.deepEqual(ui.clients[0].settings.auth, { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
});

test("a rejected bound password update neither signs out nor redirects B", async () => {
  const ui = await mount({ updateError: new Error("synthetic provider rejection") });
  ui.switchToB(); await ui.submit();
  assert.deepEqual(ui.updates, ["A"]); assert.deepEqual(ui.signouts, []);
  assert.deepEqual(ui.redirects, []); assert.equal(ui.sharedAccount, "B");
  assert.match(ui.render().notice.message, /couldn't update your password/);
});

test("bound recovery signout failure reports the changed password without redirecting", async () => {
  const ui = await mount({ signOutError: true });
  ui.switchToB(); await ui.submit();
  assert.deepEqual(ui.updates, ["A"]); assert.deepEqual(ui.signouts, ["A"]);
  assert.deepEqual(ui.redirects, []); assert.equal(ui.sharedAccount, "B");
  assert.match(ui.render().notice.message, /password was changed.*couldn't end this session/);
});

test("setup keeps its original bearer and manual retry, then signs out only A", async () => {
  let attempt = 0;
  const ui = await mount({ setup: true, setupResponse: () => ++attempt === 1
    ? Response.json({ error: "Synthetic setup conflict" }, { status: 409 })
    : Response.json({ profile: { account_status: "active" } }) });
  assert.equal(new URL(ui.href).hash, "");
  assert.equal(new URL(ui.href).searchParams.get("setup_token"), "s".repeat(43), "Fragment cleanup preserves the original path/query");
  ui.switchToB(); await ui.submit();
  assert.deepEqual(ui.signouts, []); assert.match(ui.render().notice.message, /setup conflict/);
  await ui.submit();
  assert.deepEqual(ui.updates, []); assert.deepEqual(ui.signouts, ["A"]); assert.equal(ui.sharedAccount, "B");
  assert.equal(ui.requests.length, 3); assert.ok(ui.redirects.includes("/login"));
});

test("an uninstalled or expired original recovery cannot expose the password form", async () => {
  const ui = await mount({ installError: true });
  assert.equal(ui.render().linkIsValid, false);
  assert.deepEqual(ui.updates, []); assert.deepEqual(ui.signouts, []);
});

test("same-account persisted A stays outside isolated signout and recovery returns to login", async () => {
  const ui = await mount();
  await ui.submit();
  assert.deepEqual(ui.updates, ["A"]); assert.deepEqual(ui.signouts, ["A"]);
  assert.equal(ui.sharedAccount, "A", "The isolated client never clears another client's browser storage");
  assert.ok(ui.redirects.includes("/login"));
});
