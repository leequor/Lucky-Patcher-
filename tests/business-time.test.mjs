import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { accountState } from "../app/lib/rights-registry.mjs";
import { validateUserChange } from "../app/lib/user-validation.mjs";
import { validateSaleInput } from "../app/lib/sale-validation.mjs";
import { validateSalePaymentInput } from "../app/lib/sale-payment-validation.mjs";

test("sales, payments and account separation share the UTC+8 midnight boundary", (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-10T16:30:00Z") });
  const sale = { customerCode: "C1", salespersonId: "E1", saleDate: "2026-12-11" };
  assert.equal(validateSaleInput(sale).errors?.saleDate, undefined, "Local today is not a future sale date");
  assert.equal(validateSaleInput({ ...sale, saleDate: "2026-12-12" }).errors?.saleDate, "Sale date cannot be in the future.");
  const payment = { paymentDate: "2026-12-11", amount: "1.00", method: "cash" };
  assert.equal(validateSalePaymentInput(payment).errors?.paymentDate, undefined);
  assert.equal(validateSalePaymentInput({ ...payment, paymentDate: "2026-12-12" }).errors?.paymentDate, "Payment date cannot be in the future.");
  const actor = { id: "owner", role: "superadmin", account_status: "active" };
  const target = { id: "staff", role: "user", account_status: "blocked", separation_date: "2026-12-11" };
  assert.equal(accountState({ ...target, account_status: "active" }), "separated");
  assert.match(validateUserChange(actor, target, { account_status: "active" }), /end the separation/);
});

test("UTC+8 display preserves instants, historical stamp prefixes and date-only facts", async () => {
  const { businessDate, formatTimestamp, formatStamp } = await import("../app/lib/business-time.mjs");
  for (const [instant, date] of [["2026-12-10T15:59:59Z", "2026-12-10"], ["2026-12-10T16:00:00Z", "2026-12-11"], ["2026-12-31T16:00:00Z", "2027-01-01"]]) assert.equal(businessDate(instant), date);
  assert.equal(formatTimestamp("2026-12-10T16:30:00Z"), "2026-12-11 00:30:00 UTC+8");
  assert.equal(formatTimestamp("2026-12-11T00:30:00+08:00"), "2026-12-11 00:30:00 UTC+8");
  assert.equal(formatStamp("RESTORE actor-id 2026-12-10 16:30:00 UTC"), "RESTORE actor-id 2026-12-11 00:30:00 UTC+8");
  assert.equal(formatStamp("2026-12-10T16:30:00Z"), "2026-12-11 00:30:00 UTC+8");
  assert.equal(formatStamp("Legacy stamp without a timestamp"), "Legacy stamp without a timestamp");
  for (const value of [null, undefined, ""]) assert.equal(formatStamp(value), "—");
  assert.equal(formatStamp("2026-12-10"), "2026-12-10");
  assert.equal(formatTimestamp("not a timestamp"), "—");
});

test("the actual API client keeps the UTC+8 preference on selects, counts and RPC calls", async (context) => {
  context.after(() => { delete globalThis.__timeClient; });
  const source = (await readFile(new URL("../app/lib/user-access.js", import.meta.url), "utf8"))
    .replace('import { createClient } from "@supabase/supabase-js";', "const createClient = (...args) => globalThis.__timeClient(...args);")
    .replace('"./rights-registry.mjs"', JSON.stringify(new URL("../app/lib/rights-registry.mjs", import.meta.url).href));
  const { getUserSession } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
  const calls = [], id = "00000000-0000-4000-8000-000000000001";
  const profile = { id, name: "Fixture", role: "superadmin", account_status: "active", password_setup_required: false };
  globalThis.__timeClient = (url, key, options) => createClient(url, key, { ...options, global: { ...options.global, fetch: async (url, init) => {
    const path = new URL(url).pathname, headers = new Headers(init.headers);
    calls.push({ path, prefer: headers.get("prefer"), authorization: headers.get("authorization") });
    return Response.json(path === "/auth/v1/user" ? { id } : path.includes("/rpc/") ? { ok: true } : [profile], { headers: { "content-range": "0-0/1" } });
  } } });
  const env = { ...process.env };
  context.after(() => { process.env.NEXT_PUBLIC_SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY; });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://synthetic.invalid";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-public-key";
  const access = await getUserSession(new Request("https://erp.test/api/session", { headers: { Authorization: "Bearer synthetic-session" } }));
  assert.equal(access.response, undefined);
  assert.equal((await access.supabase.from("users").select("id", { count: "exact" })).error, null);
  assert.equal((await access.supabase.rpc("synthetic_read_only")).error, null);
  const rest = calls.filter(({ path }) => path.startsWith("/rest/"));
  assert.equal(rest.length, 3);
  for (const call of rest) { assert.match(call.prefer, /timezone=Asia\/Manila/); assert.equal(call.authorization, "Bearer synthetic-session"); }
  assert.ok(rest.some(({ prefer }) => prefer.includes("count=exact")));
});
