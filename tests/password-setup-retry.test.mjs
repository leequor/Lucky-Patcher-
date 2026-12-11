import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Execute the real handler with synthetic session, Auth and RPC boundaries.
// Only the module wrapper is replaced; no network or database is contacted.
const source = (await readFile(new URL("../app/api/users/setup/route.js", import.meta.url), "utf8"))
  .replace('import { getUserSession } from "../../../lib/user-access";', "")
  .replace('import { createHash } from "node:crypto";', "")
  .replace(/^export /gm, "");
const token = "s".repeat(43);
const tokenHash = createHash("sha256").update(token).digest("hex");
const passwordA = "first-chosen-password";
const passwordB = "retry-chosen-password";

function scenario(options = {}) {
  const state = { installedPassword: "hidden-credential", passwordChanged: false, active: false, completions: 0, authCalls: [], ...options.state };
  let failures = options.completionFailures ?? 0;
  const supabase = { async rpc(name, args) {
    assert.deepEqual(args, { p_token_hash: tokenHash });
    if (name === "erp_check_password_setup") return {
      data: options.check ?? { valid: !state.active, passwordChanged: state.passwordChanged }, error: options.checkError,
    };
    assert.equal(name, "erp_complete_password_setup");
    state.completions++;
    if (failures-- > 0) return { error: { code: "40001" } };
    assert.equal(state.passwordChanged, true, "Auth must install a password before database completion");
    state.active = true;
    return { data: { id: "setup-user", account_status: "active" } };
  } };
  const access = async (_request, settings) => {
    assert.deepEqual(settings, { allowInactive: true });
    return options.denied ? { response: Response.json({ error: "Denied" }, { status: options.denied }) } : { supabase };
  };
  const auth = async (url, init) => {
    assert.equal(url, "https://auth.example.test/auth/v1/user");
    assert.equal(init.method, "PUT");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer verified-recovery");
    assert.equal(new Headers(init.headers).get("apikey"), "test-anon-key");
    assert.equal(init.cache, "no-store");
    const { password } = JSON.parse(init.body);
    state.authCalls.push(password);
    if (options.auth) return options.auth(password);
    if (password === state.installedPassword) return Response.json(options.samePasswordError ?? { [options.codeField || "code"]: "same_password" }, { status: 422 });
    state.installedPassword = password;
    state.passwordChanged = true;
    return Response.json({ id: "setup-user" });
  };
  const { POST } = new Function("getUserSession", "createHash", "fetch", "process", `${source}\nreturn { POST };`)(
    access, createHash, auth, { env: { NEXT_PUBLIC_SUPABASE_URL: "https://auth.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key" } },
  );
  return { state, submit: (password, extra = {}) => POST(new Request("https://erp.test/api/users/setup", {
    method: "POST", headers: { Authorization: "Bearer verified-recovery", "Content-Type": "application/json" },
    body: JSON.stringify({ token, password, ...extra }),
  })) };
}

test("setup retry after database failure activates with the password submitted on that retry", async () => {
  const { state, submit } = scenario({ completionFailures: 1 });
  assert.equal((await submit(passwordA)).status, 409);
  assert.equal(state.installedPassword, passwordA);
  assert.equal(state.active, false);
  const retry = await submit(passwordB);
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).profile.account_status, "active");
  assert.equal(state.installedPassword, passwordB, "Successful setup must use the password in the successful retry");
  assert.deepEqual(state.authCalls, [passwordA, passwordB]);
  assert.equal((await submit("used-link-password")).status, 403);
  assert.equal(state.installedPassword, passwordB, "A consumed setup link cannot change the installed password");
});

test("same-password retries require Auth equality confirmation and recorded setup progress", async () => {
  for (const codeField of ["code", "error_code"]) {
    const { state, submit } = scenario({ completionFailures: 1, codeField });
    assert.equal((await submit(passwordA)).status, 409);
    assert.equal((await submit(passwordA)).status, 200);
    assert.equal(state.active, true);
    assert.equal(state.installedPassword, passwordA);
    assert.deepEqual(state.authCalls, [passwordA, passwordA], "Even an unchanged password must be confirmed by Auth");
  }
  const fresh = scenario({ state: { installedPassword: passwordA } });
  assert.equal((await fresh.submit(passwordA)).status, 409);
  assert.equal(fresh.state.active, false);
  assert.equal(fresh.state.completions, 0, "Equality with a pre-setup password is not setup progress");
});

test("a rejected or unverifiable retry password never activates a previous password", async () => {
  for (const [status, code] of [[401, "same_password"], [403, "same_password"], [429, "same_password"], [500, "same_password"], [422, "weak_password"], [422, undefined]]) {
    const { state, submit } = scenario({ state: { installedPassword: passwordA, passwordChanged: true },
      auth: () => Response.json({ code, message: "private-provider-details" }, { status }) });
    const response = await submit(passwordB);
    assert.equal(response.status, 409);
    assert.doesNotMatch(JSON.stringify(await response.json()), /private-provider-details/);
    assert.equal(state.active, false);
    assert.equal(state.completions, 0);
    assert.equal(state.installedPassword, passwordA);
  }
  for (const auth of [() => { throw new Error("offline"); }, () => new Response("invalid JSON", { status: 422 })]) {
    const { state, submit } = scenario({ state: { installedPassword: passwordA, passwordChanged: true }, auth });
    assert.ok([409, 502].includes((await submit(passwordB)).status));
    assert.equal(state.active, false);
    assert.equal(state.completions, 0);
  }
});

test("same-password retry supports the actual unversioned Auth HTTP error shape", async () => {
  const samePasswordError = { code: 422, error_code: "same_password", msg: "New password should be different from the old password." };
  const { state, submit } = scenario({ completionFailures: 1, samePasswordError });
  assert.equal((await submit(passwordA)).status, 409);
  assert.equal((await submit(passwordA)).status, 200, "Numeric HTTP code must not hide the legacy machine error_code");
  assert.equal(state.active, true);
  assert.equal(state.installedPassword, passwordA);
  assert.equal(state.completions, 2);
  const fresh = scenario({ samePasswordError, state: { installedPassword: passwordA } });
  assert.equal((await fresh.submit(passwordA)).status, 409);
  assert.equal(fresh.state.active, false);
  assert.equal(fresh.state.completions, 0, "A legacy equality response still requires recorded setup progress");
});

test("setup authorization, token and input gates run before any Auth password change", async () => {
  for (const [options, extra, status] of [
    [{ denied: 401 }, {}, 401],
    [{ check: { valid: false, pending: true, passwordChanged: true } }, {}, 403],
    [{ checkError: { code: "42501" } }, {}, 403],
    [{}, { token: "invalid" }, 422],
    [{}, { password: "short" }, 422],
    [{}, { password: "a".repeat(129) }, 422],
    [{}, { role: "superadmin" }, 422],
  ]) {
    const { state, submit } = scenario(options);
    assert.equal((await submit(passwordA, extra)).status, status);
    assert.deepEqual(state.authCalls, []);
    assert.equal(state.completions, 0);
    assert.equal(state.active, false);
  }
});
