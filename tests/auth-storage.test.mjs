import assert from "node:assert/strict";
import test from "node:test";
import { authStorage, rememberSession } from "../app/lib/auth-storage.mjs";

test("remember-me choice persists the session in exactly one browser store", (context) => {
  const originalWindow = globalThis.window;
  const store = () => {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  };
  const localStorage = store();
  const sessionStorage = store();
  globalThis.window = { localStorage, sessionStorage };
  context.after(() => { if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow; });
  rememberSession(true);
  authStorage.setItem("session", "remembered");
  assert.equal(localStorage.getItem("session"), "remembered");
  assert.equal(sessionStorage.getItem("session"), null);
  rememberSession(false);
  authStorage.setItem("session", "this-browser-only");
  assert.equal(localStorage.getItem("session"), null);
  assert.equal(authStorage.getItem("session"), "this-browser-only");
  globalThis.window.sessionStorage = store();
  assert.equal(authStorage.getItem("session"), null, "closing the browser must not reveal an older remembered session");
  authStorage.setItem("session", "another-session");
  authStorage.removeItem("session");
  assert.equal(authStorage.getItem("session"), null);
});
