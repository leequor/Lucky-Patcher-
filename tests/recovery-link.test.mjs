import assert from "node:assert/strict";
import test from "node:test";
import { isRecoveryLink, verifyRecoverySession } from "../app/lib/recovery-link.mjs";

test("a normal signed-in visit cannot substitute for a recovery link", () => {
  assert.equal(isRecoveryLink("https://hope.example/reset-password"), false);
  assert.equal(isRecoveryLink("https://hope.example/reset-password#type=signup&access_token=example&refresh_token=example"), false);
  assert.equal(isRecoveryLink("https://hope.example/reset-password#type=recovery&access_token=example&refresh_token=example"), true);
  assert.equal(isRecoveryLink("https://hope.example/reset-password?error=access_denied#type=recovery&access_token=example&refresh_token=example"), false);
  assert.equal(isRecoveryLink("https://hope.example/reset-password#type=recovery&access_token=example"), false);
});

test("failed recovery initialization cannot reuse a previously signed-in session", async () => {
  const href = "https://hope.example/reset-password#type=recovery&access_token=recovery-token&refresh_token=example";
  let verified = 0;
  const auth = {
    getSession: async () => ({ data: { session: { access_token: "older-token", user: { id: "account-a" } } }, error: null }),
    getUser: async () => { verified++; return { data: { user: { id: "account-a" } }, error: null }; },
  };
  assert.equal(await verifyRecoverySession(href, auth), false);
  assert.equal(verified, 0);
  auth.getSession = async () => ({ data: { session: { access_token: "recovery-token", user: { id: "account-a" } } }, error: null });
  assert.equal(await verifyRecoverySession(href, auth), true);
  auth.getUser = async () => ({ data: { user: null }, error: { message: "Expired" } });
  assert.equal(await verifyRecoverySession(href, auth), false);
});
