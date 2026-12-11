import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const options = { error: null };
const calls = [];

globalThis.__registerSignup = (_url, _key, configuration) => ({
  auth: {
    async signUp(input) {
      calls.push({ input, configuration });
      if (options.throw) throw new Error("private-transport-details");
      return { data: null, error: options.error };
    },
  },
});

const file = new URL("../app/api/register/route.js", import.meta.url);
let source = await readFile(file, "utf8");
source = source
  .replace('import { createClient } from "@supabase/supabase-js";', "const createClient = (...args) => globalThis.__registerSignup(...args);")
  .replace(/from "(\.\.[^"]+\.mjs)"/, (_match, path) => `from ${JSON.stringify(new URL(path, file).href)}`);
const route = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);

const request = (input = { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test" }) => new Request("https://erp.test/api/register", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(input),
});

test("registration rejects names that would be truncated and preserves both names at the profile limit", async () => {
  const before = { ...process.env };
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key" });
  try {
    options.error = null;
    calls.length = 0;
    const input = { firstName: "a".repeat(50), lastName: "b".repeat(50), email: "names@example.test" };
    const rejected = await route.POST(request(input));
    assert.equal(rejected.status, 422, "A 101-character combined name must not be silently truncated");
    assert.match((await rejected.json()).error, /combined.*100.*space/i);
    assert.deepEqual(calls, [], "Invalid names must not create an Auth account or send mail");
    for (const [firstLength, lastLength] of [[50, 49], [49, 50]]) {
      const firstName = "a".repeat(firstLength), lastName = "b".repeat(lastLength);
      assert.equal((await route.POST(request({ ...input, firstName: ` ${firstName} `, lastName: ` ${lastName} ` }))).status, 202);
      assert.deepEqual(calls.at(-1).input.options.data, { name: `${firstName} ${lastName}`, first_name: firstName, last_name: lastName });
    }
  } finally {
    for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
      if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
    }
  }
});

test("registration keeps accepted requests and duplicates neutral without claiming delivery", async () => {
  const before = { ...process.env };
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key" });
  try {
    let accepted;
    for (const error of [null, { code: "email_exists" }, { code: "user_already_exists" }, { message: "User already registered" }]) {
      options.error = error;
      calls.length = 0;
      const response = await route.POST(request());
      assert.equal(response.status, 202);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const body = await response.json();
      accepted ??= body;
      assert.deepEqual(body, accepted, "Duplicate addresses receive the identical neutral response");
      assert.match(body.message, /request.*accepted/i);
      assert.match(body.message, /delivery.*not confirmed/i);
      assert.equal(calls.length, 1, "No automatic signup/email retry");
      assert.deepEqual(calls[0].configuration.auth, { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
      assert.match(calls[0].input.password, /^[A-Za-z0-9_-]{48}$/);
      assert.ok(!JSON.stringify(body).includes(calls[0].input.password));
    }
  } finally {
    for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
      if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
    }
  }
});

test("registration explains SMTP restrictions and provider throttling without leaking errors or retrying", async () => {
  const before = { ...process.env };
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key" });
  try {
    for (const [error, status, message] of [
      [{ code: "email_address_not_authorized", status: 422 }, 503, /custom SMTP/i],
      [{ code: "over_email_send_rate_limit" }, 429, /email limit/i],
      [{ code: "over_request_rate_limit" }, 429, /email limit/i],
      [{ status: 429 }, 429, /email limit/i],
      [{ code: "unexpected_failure", status: 500 }, 502, /could not be completed/i],
    ]) {
      options.error = { ...error, message: "private-provider-details" };
      calls.length = 0;
      const response = await route.POST(request());
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const body = await response.json();
      assert.match(body.error, message);
      assert.doesNotMatch(JSON.stringify(body), /private-provider-details/);
      assert.equal(body.message, undefined, "A rejected email request cannot claim acceptance");
      assert.equal(calls.length, 1, "No automatic signup/email retry");
    }

    options.throw = true;
    calls.length = 0;
    const uncertain = await route.POST(request());
    assert.equal(uncertain.status, 502);
    assert.equal(uncertain.headers.get("cache-control"), "no-store");
    const body = await uncertain.json();
    assert.match(body.error, /could not be confirmed.*check.*email/i);
    assert.doesNotMatch(JSON.stringify(body), /private-transport-details/);
    assert.equal(calls.length, 1);
  } finally {
    options.throw = false;
    for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
      if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
    }
  }
});
