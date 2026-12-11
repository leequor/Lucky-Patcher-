import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import * as rights from "../app/lib/rights-registry.mjs";
import * as validation from "../app/lib/user-validation.mjs";
import * as businessTime from "../app/lib/business-time.mjs";

const require = createRequire(import.meta.url);
const source = await readFile(new URL("../app/components/user-management.js", import.meta.url), "utf8");
const { code } = await transform(source, { filename: "user-management.js", jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
const user = { id: "user-1", name: "Ada", email: "ada@example.test", role: "user", account_status: "active", access_version: 1 };

function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return node?.props ? [node, ...nodes(node.props.children)] : [];
}

// Exercise the real dialog components and handlers; only DOM, hook scheduling
// and the network boundary are supplied here. Real browser checks own layout.
function mount(kind, { connected = true, request = async () => ({}) } = {}) {
  let cursor = 0, mounted = false, tree, closed = false;
  const state = [], effects = [], cleanups = [], calls = [], saved = [];
  const opener = { isConnected: connected, focus: () => calls.push("focus opener") };
  const element = { open: false, showModal() { this.open = true; calls.push("show"); }, close() { this.open = false; calls.push("close"); } };
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], (value) => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
    },
    useRef(initial) { const index = cursor++; return state[index] ??= { current: initial }; },
    useEffect(effect) { if (!mounted) effects.push(effect); },
    useLayoutEffect(effect) { if (!mounted) effects.push(effect); },
  };
  const dependencies = { react: hooks, "next/link": "a", "next/navigation": {}, "./supabase-client": {}, "../lib/rights-registry.mjs": rights, "../lib/user-validation.mjs": validation, "../lib/business-time.mjs": businessTime };
  const module = { exports: {} };
  class FormData { get() { return user.email; } }
  new Function("require", "module", "exports", "FormData", `${code}\nmodule.exports.dialogs = { UserEditor, StatusConfirmation };`)(
    (id) => Object.hasOwn(dependencies, id) ? dependencies[id] : require(id), module, module.exports, FormData,
  );
  function unmount() { if (closed) return; closed = true; tree.props.ref.current = null; cleanups.forEach((cleanup) => cleanup?.()); }
  const props = { detail: { user, rights: [], modules: {} }, actor: { id: "owner", role: "superadmin" }, opener, change: { user, label: "Block", status: "blocked", opener }, request, onClose: unmount, onSaved: (...args) => { saved.push(args); unmount(); } };
  const ui = {
    calls, saved, element, opener, unmount,
    render() { cursor = 0; tree = module.exports.dialogs[kind](props); mounted = true; return tree; },
    cancel() { ui.render().props.onCancel({ preventDefault() { calls.push("prevent cancel"); } }); },
    async submit() { await nodes(ui.render()).find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} }); },
    button(label) { return nodes(ui.render()).find((node) => node.type === "button" && node.props.children === label); },
  };
  ui.render().props.ref.current = element;
  effects.forEach((effect) => cleanups.push(effect()));
  return ui;
}

test("a saved approval with failed email remains a warning after the list refreshes", async () => {
  const failure = Object.assign(new Error("SMTP sender required."), { approved: true });
  const ui = mount("StatusConfirmation", { request: async () => { throw failure; } });
  await ui.submit();
  assert.deepEqual(ui.saved, [[failure.message, true]]);
  assert.equal(ui.element.open, false);
});

for (const kind of ["UserEditor", "StatusConfirmation"]) {
  test(`${kind} closes before restoring its exact opener on Escape, Cancel and save`, async () => {
    for (const action of ["escape", "cancel", "save"]) {
      const ui = mount(kind);
      if (action === "escape") ui.cancel();
      else if (action === "cancel") ui.button("Cancel").props.onClick();
      else {
        await ui.submit();
        if (kind === "UserEditor") await ui.submit();
      }
      assert.equal(ui.element.open, false, action);
      assert.deepEqual(ui.calls.slice(-2), ["close", "focus opener"], action);
    }
  });

  test(`${kind} never focuses a detached opener and closes its captured dialog after refs clear`, () => {
    const ui = mount(kind, { connected: false });
    ui.unmount();
    assert.deepEqual(ui.calls, ["show", "close"]);
  });

  test(`${kind} keeps the modal open on Escape while a save is pending`, async () => {
    let resolve;
    const pending = new Promise((done) => { resolve = done; });
    const ui = mount(kind, { request: () => pending });
    if (kind === "UserEditor") await ui.submit();
    const save = ui.submit();
    ui.cancel();
    assert.equal(ui.element.open, true);
    assert.equal(ui.calls.includes("focus opener"), false);
    resolve({});
    await save;
    assert.deepEqual(ui.calls.slice(-2), ["close", "focus opener"]);
  });
}
