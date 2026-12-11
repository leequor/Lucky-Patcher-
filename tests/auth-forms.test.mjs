import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import * as recovery from "../app/lib/recovery-link.mjs";

const require = createRequire(import.meta.url);
const components = Object.fromEntries(await Promise.all(["register", "login", "reset-password"].map(async (name) => {
  const filename = `${name}-form.js`;
  const source = await readFile(new URL(`../app/components/${filename}`, import.meta.url), "utf8");
  const { code } = await transform(source, { filename, jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
  return [name, code];
})));
const recoveryHref = "https://erp.test/reset-password#type=recovery&access_token=recovery-session&refresh_token=recovery-refresh";
const setupToken = "s".repeat(43);
const setupHref = recoveryHref.replace("#", `?setup_token=${setupToken}#`);
const registration = { "first-name": " Ada ", "last-name": " Lovelace ", email: " ada@example.test ", password: "ignored-password", "confirm-password": "ignored-password" };
const pageSource = await readFile(new URL("../app/reset-password/page.js", import.meta.url), "utf8");
const { code: pageCode } = await transform(pageSource, { filename: "page.js", jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
const passwordPage = { exports: {} };
new Function("require", "module", "exports", pageCode)(
  (id) => id === "../components/auth-frame" ? "AuthFrame" : id === "../components/reset-password-form" ? "ResetPasswordForm" : require(id), passwordPage, passwordPage.exports,
);

function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return node?.props ? [node, ...nodes(node.props.children)] : [];
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join("");
  return node?.props ? text(node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
}

// Run the compiled component's real handlers and markup. Only hook scheduling,
// browser globals and the external auth/HTTP boundary are supplied by the test.
async function mount(name, options = {}) {
  let cursor = 0, mounted = false, resets = 0;
  const state = [], effects = [], requests = [], authCalls = [], redirects = [];
  const session = { access_token: "recovery-session", user: { id: "user-1" } };
  const auth = {
    getSession: async () => ({ data: { session: options.session === undefined ? session : options.session }, error: null }),
    getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }),
    signUp: async () => { authCalls.push("signUp"); return { data: { user: { identities: [{}] }, session: null }, error: null }; },
    signInWithPassword: async (input) => { authCalls.push(["signInWithPassword", input]); return { error: null }; },
    updateUser: async (input) => { authCalls.push(["updateUser", input]); return { error: null }; },
    signOut: async () => { authCalls.push("signOut"); return { error: null }; },
    ...options.auth,
  };
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], (value) => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
    },
    useEffect(effect) { if (!mounted) effects.push(effect); },
  };
  const dependencies = {
    react: hooks,
    "next/link": "a",
    "next/navigation": { useRouter: () => ({ replace: (url) => redirects.push(url), refresh() {} }) },
    "./supabase-client": { getSupabaseClient: () => options.unconfigured ? null : { auth } },
    "../lib/recovery-link.mjs": recovery,
    "../lib/auth-storage.mjs": { rememberSession: (value) => authCalls.push(["rememberSession", value]) },
  };
  const module = { exports: {} };
  const fetch = async (url, init = {}) => {
    requests.push([String(url), init]);
    if (!options.fetch) throw new Error("Unexpected HTTP request");
    return options.fetch(String(url), init);
  };
  class FormData { constructor(form) { this.fields = form.fields; } get(key) { return this.fields[key] ?? null; } }
  const window = { location: { href: options.href || recoveryHref, assign: (url) => redirects.push(url) } };
  new Function("require", "module", "exports", "fetch", "FormData", "window", components[name])(
    (id) => Object.hasOwn(dependencies, id) ? dependencies[id] : require(id), module, module.exports, fetch, FormData, window,
  );
  const ui = {
    requests, authCalls, redirects,
    setHref(href) { window.location.href = href; },
    get resets() { return resets; },
    render() { cursor = 0; const tree = module.exports.default({ isInitialSetup: new URL(options.href || recoveryHref).searchParams.has("setup_token") }); mounted = true; return tree; },
    find(predicate) { return nodes(ui.render()).find(predicate); },
    async submit(fields) {
      const form = ui.find((node) => node.type === "form");
      assert.ok(form, "A validated password link must render a form before submission");
      await form.props.onSubmit({ preventDefault() {}, currentTarget: { fields, reset() { resets++; } } });
    },
  };
  ui.initialTree = ui.render();
  effects.forEach((effect) => effect());
  await new Promise(setImmediate);
  return ui;
}

test("registration collects names and email without asking for a password", async () => {
  const ui = await mount("register");
  const inputs = nodes(ui.render()).filter((node) => node.type === "input");
  assert.deepEqual(inputs.map(({ props }) => props.name), ["first-name", "last-name", "email"]);
  for (const input of inputs.slice(0, 2)) assert.equal(input.props.maxLength, 50);
});

test("registration explains confirmation, approval, initial setup and later sign-in before its fields", async () => {
  const ui = await mount("register");
  const markup = nodes(ui.render());
  const guidance = markup.find((node) => node.type === "p" && /password here/.test(text(node)));
  assert.ok(guidance, "Explain why there is no registration password");
  assert.ok(markup.indexOf(guidance) < markup.findIndex((node) => node.type === "input"), "Setup guidance precedes registration fields");
  assert.match(text(guidance), /confirm your email.*Superadmin approval.*password setup email.*choose your password.*same email and password after signing out/s);
  assert.deepEqual(ui.requests, []);
  assert.deepEqual(ui.authCalls, []);
});

test("login directs users without an initial password to their Superadmin and keeps normal recovery available", async () => {
  const ui = await mount("login");
  const markup = nodes(ui.render());
  const guidance = markup.find((node) => node.type === "p" && /haven.t set a password/.test(text(node)));
  assert.ok(guidance, "New users need initial-setup guidance");
  assert.ok(markup.indexOf(guidance) < markup.findIndex((node) => node.type === "input"));
  assert.match(text(guidance), /Superadmin.*password setup email/s);
  assert.match(text(guidance), /same email and password after signing out/);
  assert.equal(nodes(guidance).some((node) => node.type === "a"), false, "Initial setup does not direct users to Forgot password");
  assert.ok(ui.find((node) => node.type === "a" && node.props.href === "/forgot-password"), "Existing password recovery remains available");
  assert.deepEqual(ui.requests, []);
  assert.deepEqual(ui.authCalls, []);
});

test("existing login still submits the chosen password, remembers the device and routes home", async () => {
  const ui = await mount("login");
  await ui.submit({ email: " ada@example.test ", password: "existing-password" });
  assert.deepEqual(ui.authCalls, [["rememberSession", true], ["signInWithPassword", { email: "ada@example.test", password: "existing-password" }]]);
  assert.deepEqual(ui.redirects, ["/"]);
  assert.deepEqual(ui.requests, []);
});

test("registration posts only trimmed names and email and shows the neutral API message", async () => {
  const message = "If the address can be registered, email verification instructions have been sent.";
  const ui = await mount("register", { unconfigured: true, fetch: () => Response.json({ message }, { status: 202 }) });
  await ui.submit(registration);
  assert.equal(ui.requests.length, 1);
  const [url, init] = ui.requests[0];
  assert.equal(url, "/api/register");
  assert.equal(init.method, "POST");
  assert.equal(new Headers(init.headers).get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(init.body), { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test" });
  assert.equal(ui.find((node) => node.props.role === "status").props.children, message);
  assert.deepEqual(ui.authCalls, []);
  assert.equal(ui.resets, 1);
});

test("registration rejects blank and overlong names before sending and preserves names within the combined limit", async () => {
  for (const field of ["first-name", "last-name"]) {
    for (const value of [" ", "a".repeat(51)]) {
      const ui = await mount("register");
      await ui.submit({ ...registration, [field]: value });
      assert.equal(ui.requests.length, 0);
      assert.deepEqual(ui.authCalls, []);
      assert.match(text(ui.find((node) => node.props.role === "alert")), /50/);
    }
  }
  const rejected = await mount("register");
  await rejected.submit({ ...registration, "first-name": "a".repeat(50), "last-name": "b".repeat(50) });
  assert.equal(rejected.requests.length, 0, "A 101-character combined name must not be silently truncated");
  assert.match(text(rejected.find((node) => node.props.role === "alert")), /combined.*100.*space/i);
  assert.equal(rejected.resets, 0);
  const ui = await mount("register", { fetch: () => Response.json({ message: "Check your email." }, { status: 202 }) });
  await ui.submit({ ...registration, "first-name": "a".repeat(50), "last-name": "b".repeat(49) });
  assert.equal(ui.requests.length, 1);
  assert.deepEqual(JSON.parse(ui.requests[0][1].body), { firstName: "a".repeat(50), lastName: "b".repeat(49), email: "ada@example.test" });
});

test("registration preserves entered values and allows retry after API or network failure", async () => {
  for (const [fetch, message] of [
    [() => Response.json({ error: "Registration email delivery is restricted. Ask the system operator to configure a custom SMTP sender in Supabase Auth before trying again." }, { status: 503 }), /custom SMTP sender/],
    [() => Response.json({ error: "The registration email limit was reached. Wait before trying again." }, { status: 429 }), /email limit.*Wait/],
    [() => Response.json({ error: "Registration is temporarily unavailable." }, { status: 503 }), /temporarily unavailable/],
    [() => { throw new Error("offline"); }, /Check your connection/],
  ]) {
    const ui = await mount("register", { fetch });
    await ui.submit(registration);
    assert.match(text(ui.find((node) => node.props.role === "alert")), message);
    assert.equal(ui.find((node) => node.type === "button" && node.props.type === "submit").props.disabled, false);
    assert.equal(ui.resets, 0);
    assert.equal(ui.requests.length, 1, "Provider failures never trigger an automatic retry");
    assert.deepEqual(ui.authCalls, [], "The form only uses the server registration contract");
  }
});

test("initial setup verifies the one-time token using the recovery bearer before showing the form", async () => {
  const ui = await mount("reset-password", { href: setupHref, fetch: () => Response.json({ valid: true, passwordChanged: false }) });
  assert.equal(ui.requests.length, 1);
  const [url, init] = ui.requests[0];
  assert.equal(url, `/api/users/setup/verify?token=${setupToken}`);
  assert.equal(init.method || "GET", "GET");
  assert.equal(new Headers(init.headers).get("authorization"), "Bearer recovery-session");
  assert.equal(init.cache, "no-store");
  assert.ok(ui.find((node) => node.type === "form"));
  for (const input of nodes(ui.render()).filter((node) => node.props.autoComplete === "new-password")) {
    assert.equal(input.props.minLength, 8);
    assert.equal(input.props.maxLength, 128);
  }
});

test("pending setup manually rechecks with its original verified bearer after the fragment is consumed", async () => {
  const pendingMessage = "Your setup link is still being prepared. Check again shortly.";
  const latestMessage = "Your setup link is still being prepared. Please check again.";
  let sessionChecks = 0, userChecks = 0, verificationRequests = 0, finishVerification;
  const ui = await mount("reset-password", { href: setupHref, auth: {
    getSession: async () => {
      sessionChecks++;
      return { data: { session: { access_token: "recovery-session", user: { id: "user-1" } } }, error: null };
    },
    getUser: async (bearer) => {
      userChecks++;
      assert.equal(bearer, "recovery-session");
      return { data: { user: { id: "user-1" } }, error: null };
    },
  }, fetch: (url, init) => {
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer recovery-session");
    assert.equal(init.cache, "no-store");
    if (!url.includes("/verify")) return Response.json({ profile: { account_status: "active" } });
    assert.equal(url, `/api/users/setup/verify?token=${setupToken}`);
    assert.equal(init.method || "GET", "GET");
    verificationRequests++;
    if (verificationRequests < 3) return Response.json({ pending: true, error: verificationRequests === 1 ? pendingMessage : latestMessage }, { status: 409 });
    return new Promise((resolve) => { finishVerification = resolve; });
  } });
  const retry = () => ui.find((node) => node.type === "button" && text(node) === "Check setup link again");
  assert.ok(retry(), "A pending setup response offers a manual recheck");
  assert.equal(text(ui.find((node) => node.props.role === "status")), pendingMessage);
  assert.equal(ui.find((node) => node.type === "form" || node.type === "input"), undefined);
  assert.equal(ui.find((node) => node.type === "a" && node.props.href === "/forgot-password"), undefined);
  assert.equal(verificationRequests, 1, "No automatic retry runs");
  ui.setHref("https://erp.test/reset-password");
  await retry().props.onClick();
  assert.equal(text(ui.find((node) => node.props.role === "status")), latestMessage);
  assert.equal(ui.find((node) => node.type === "form"), undefined);
  assert.equal(verificationRequests, 2);
  const checking = retry().props.onClick();
  assert.equal(ui.find((node) => node.type === "form"), undefined);
  assert.match(text(ui.find((node) => node.props.role === "status")), /Checking/);
  assert.equal(retry(), undefined);
  finishVerification(Response.json({ valid: true }));
  await checking;
  assert.ok(ui.find((node) => node.type === "form"));
  assert.equal(ui.find((node) => node.props.role === "status" || node.props.role === "alert"), undefined, "Successful recheck clears the pending notice");
  assert.deepEqual([sessionChecks, userChecks, verificationRequests], [1, 1, 3]);
  await ui.submit({ password: "new-password", "confirm-password": "new-password" });
  assert.deepEqual(JSON.parse(ui.requests.at(-1)[1].body), { token: setupToken, password: "new-password" });
  assert.deepEqual(ui.authCalls, ["signOut"]);
});

test("a denied pending-setup recheck shows the latest error and never opens the password form", async () => {
  for (const [status, result] of [
    [403, { error: "This setup link has expired." }],
    [200, { valid: false, error: "This setup link was already used." }],
    [502, { valid: true, error: "The setup link could not be verified." }],
  ]) {
    let requests = 0;
    const ui = await mount("reset-password", { href: setupHref, fetch: () => ++requests === 1
      ? Response.json({ pending: true, error: "Your setup link is still being prepared." }, { status: 409 })
      : Response.json(result, { status }) });
    const retry = ui.find((node) => node.type === "button" && text(node) === "Check setup link again");
    assert.ok(retry, "Only a server-pending setup response offers a recheck");
    ui.setHref(setupHref.split("#")[0]);
    await retry.props.onClick();
    assert.equal(ui.find((node) => node.type === "form" || node.type === "input"), undefined);
    assert.equal(text(ui.find((node) => node.props.role === "alert")), result.error);
    assert.equal(ui.find((node) => node.type === "button" && text(node) === "Check setup link again"), undefined);
    assert.equal(ui.requests.length, 2);
    assert.deepEqual(ui.authCalls, []);
    assert.deepEqual(ui.redirects, []);
  }
});

test("a rejected, unverifiable or empty setup token cannot open the password form", async () => {
  for (const [href, fetch] of [
    [setupHref, () => Response.json({ error: "This one-time setup link is invalid, expired, or already used." }, { status: 403 })],
    [setupHref, () => Response.json({ valid: false })],
    [setupHref, () => { throw new Error("offline"); }],
    [setupHref.replace(setupToken, ""), () => Response.json({ error: "Invalid setup link." }, { status: 403 })],
  ]) {
    const ui = await mount("reset-password", { href, fetch });
    assert.equal(ui.find((node) => node.type === "form"), undefined);
    assert.equal(ui.find((node) => node.type === "button" && text(node) === "Check setup link again"), undefined);
    assert.ok(ui.find((node) => node.props.role === "alert"));
    assert.deepEqual(ui.authCalls, []);
  }
});

test("setup still rejects absent recovery credentials, stale sessions and mismatched verified users", async () => {
  for (const options of [
    { href: `https://erp.test/reset-password?setup_token=${setupToken}` },
    { href: setupHref, session: { access_token: "older-session", user: { id: "user-1" } } },
    { href: setupHref, auth: { getUser: async () => ({ data: { user: { id: "user-2" } }, error: null }) } },
  ]) {
    const ui = await mount("reset-password", options);
    assert.equal(ui.find((node) => node.type === "form"), undefined);
    assert.equal(ui.find((node) => node.type === "button" && text(node) === "Check setup link again"), undefined);
    assert.equal(ui.requests.length, 0);
    assert.deepEqual(ui.authCalls, []);
  }
});

test("setup enforces 8–128 passwords and confirmation before posting", async () => {
  for (const [password, confirmation] of [["a".repeat(7), "a".repeat(7)], ["a".repeat(129), "a".repeat(129)], ["a".repeat(8), "different"]]) {
    const ui = await mount("reset-password", { href: setupHref, fetch: () => Response.json({ valid: true, passwordChanged: false }) });
    await ui.submit({ password, "confirm-password": confirmation });
    assert.equal(ui.requests.some(([url]) => url === "/api/users/setup"), false);
    assert.deepEqual(ui.authCalls, []);
    assert.ok(ui.find((node) => node.props.role === "alert"));
  }
});

test("setup posts its token and boundary passwords, then signs out and returns to login", async () => {
  for (const length of [8, 128]) {
    const ui = await mount("reset-password", { href: setupHref, fetch: (url) => url.includes("/verify")
      ? Response.json({ valid: true, passwordChanged: false })
      : Response.json({ profile: { account_status: "active" }, message: "Password set. Your account is active." }) });
    const password = "a".repeat(length);
    await ui.submit({ password, "confirm-password": password });
    assert.equal(ui.requests.length, 2);
    const [url, init] = ui.requests[1];
    assert.equal(url, "/api/users/setup");
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer recovery-session");
    assert.equal(new Headers(init.headers).get("content-type"), "application/json");
    assert.deepEqual(JSON.parse(init.body), { token: setupToken, password });
    assert.deepEqual(ui.authCalls, ["signOut"]);
    assert.ok(ui.redirects.includes("/login"));
  }
});

test("setup POST failure never falls back to a direct password change or signs out", async () => {
  const message = "This one-time setup link is invalid, expired, or already used.";
  const ui = await mount("reset-password", { href: setupHref, fetch: (url) => url.includes("/verify")
    ? Response.json({ valid: true, passwordChanged: false })
    : Response.json({ error: message }, { status: 403 }) });
  await ui.submit({ password: "new-password", "confirm-password": "new-password" });
  assert.equal(text(ui.find((node) => node.props.role === "alert")), message);
  assert.deepEqual(ui.authCalls, []);
  assert.deepEqual(ui.redirects, []);
});

test("setup retains its verified bearer after Supabase consumes the recovery fragment", async () => {
  const ui = await mount("reset-password", { href: setupHref, fetch: (url, init) => {
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer recovery-session");
    return url.includes("/verify") ? Response.json({ valid: true }) : Response.json({ profile: { account_status: "active" } });
  } });
  ui.setHref(setupHref.split("#")[0]);
  await ui.submit({ password: "new-password", "confirm-password": "new-password" });
  assert.deepEqual(ui.authCalls, ["signOut"]);
  assert.ok(ui.redirects.includes("/login"));
});

test("normal recovery keeps session validation and the direct update/sign-out flow", async () => {
  const ui = await mount("reset-password");
  await ui.submit({ password: "abcdef", "confirm-password": "abcdef" });
  assert.deepEqual(ui.authCalls, [["updateUser", { password: "abcdef" }], "signOut"]);
  assert.equal(ui.requests.length, 0);
  assert.ok(ui.redirects.includes("/login"));
  for (const href of ["https://erp.test/reset-password", recoveryHref.replace("type=recovery", "type=signup"), recoveryHref.replace("#", "?error=access_denied#")]) {
    const invalid = await mount("reset-password", { href });
    assert.equal(invalid.find((node) => node.type === "form"), undefined);
    assert.deepEqual(invalid.authCalls, []);
  }
});

test("password page metadata and heading distinguish initial setup by query presence", async () => {
  assert.equal(typeof passwordPage.exports.generateMetadata, "function", "The document title must follow the setup query");
  for (const [query, heading, description] of [
    [{}, "Reset password", /new password/],
    [{ other: "setup_token" }, "Reset password", /new password/],
    [{ setup_token: setupToken }, "Set password", /approved registration/],
    [{ setup_token: "" }, "Set password", /approved registration/],
    [{ setup_token: ["bad", setupToken] }, "Set password", /approved registration/],
  ]) {
    const searchParams = Promise.resolve(query);
    const tree = await passwordPage.exports.default({ searchParams });
    assert.equal(tree.props.title, heading);
    assert.match(tree.props.description, description);
    assert.equal(tree.props.children.props.isInitialSetup, heading === "Set password");
    assert.deepEqual(await passwordPage.exports.generateMetadata({ searchParams }), { title: `${heading} | Hope Inc. ERP` });
  }
});

test("setup and recovery keep their own checking, submit and submitting copy", async () => {
  for (const [href, checking, action, submitting] of [
    [setupHref, "Checking your setup link...", "Set password", "Setting password..."],
    [recoveryHref, "Checking your reset link...", "Reset password", "Updating password..."],
  ]) {
    let finish;
    const ui = await mount("reset-password", { href, fetch: (url) => url.includes("/verify") ? Response.json({ valid: true }) : new Promise((resolve) => { finish = resolve; }), auth: {
      updateUser: () => new Promise((resolve) => { finish = resolve; }),
    } });
    assert.equal(text(ui.initialTree), checking);
    const submitButton = () => ui.find((node) => node.type === "button" && node.props.type === "submit");
    assert.equal(text(submitButton()), action);
    const pending = ui.submit({ password: "new-password", "confirm-password": "new-password" });
    assert.equal(text(submitButton()), submitting);
    assert.equal(submitButton().props.disabled, true);
    finish(href === setupHref ? Response.json({ profile: { account_status: "active" } }) : { error: null });
    await pending;
  }
});

test("invalid and unavailable setup links use setup guidance without sending users to recovery", async () => {
  for (const options of [
    { href: setupHref.replace(setupToken, "") },
    { href: setupHref.split("#")[0] },
    { href: setupHref, unconfigured: true },
    { href: setupHref, fetch: () => Response.json({ valid: false }) },
    { href: setupHref, fetch: () => { throw new Error("offline"); } },
  ]) {
    const ui = await mount("reset-password", options);
    assert.equal(ui.find((node) => node.type === "form"), undefined);
    const message = text(ui.find((node) => node.props.role === "alert"));
    assert.match(message, /setup/i);
    assert.doesNotMatch(message, /reset/i);
    assert.equal(ui.find((node) => node.type === "a" && node.props.href === "/forgot-password"), undefined);
    assert.equal(text(ui.find((node) => node.type === "a" && node.props.href === "/login")), "Back to sign in");
  }
  const recovery = await mount("reset-password", { href: recoveryHref.split("#")[0] });
  assert.match(text(recovery.find((node) => node.props.role === "alert")), /reset link/);
  assert.equal(text(recovery.find((node) => node.type === "a" && node.props.href === "/forgot-password")), "Request a new reset link");
});

test("setup submission and session-ending fallback errors keep set-password wording", async () => {
  for (const [fetch, auth, message] of [
    [(url) => url.includes("/verify") ? Response.json({ valid: true }) : Response.json({}, { status: 503 }), {}, /couldn't set your password.*setup link/],
    [(url) => { if (url.includes("/verify")) return Response.json({ valid: true }); throw new Error("offline"); }, {}, /couldn't set your password.*connection/],
    [() => Response.json({ valid: true }), { signOut: async () => ({ error: new Error("offline") }) }, /password was set.*couldn't end this session/],
  ]) {
    const ui = await mount("reset-password", { href: setupHref, fetch, auth });
    await ui.submit({ password: "new-password", "confirm-password": "new-password" });
    assert.match(text(ui.find((node) => node.props.role === "alert")), message);
    assert.deepEqual(ui.redirects, []);
  }
});
