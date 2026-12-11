import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import * as validation from "../app/lib/product-validation.mjs";

const require = createRequire(import.meta.url);
const source = await readFile(new URL("../app/components/product-form.js", import.meta.url), "utf8");
const { code } = await transform(source, { filename: "product-form.js", jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
const product = { id: "P000117", code: "P000117", description: "Original product", unit: "each", is_deleted: false, status: "Active" };
const nodes = (node) => Array.isArray(node) ? node.flatMap(nodes) : node?.props ? [node, ...nodes(node.props.children)] : [];
const text = (node) => Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";

function mount({ deleted = false, rights = { edit: true, delete: true, restore: true, metadata: true }, status = 200 } = {}) {
  let cursor = 0, tree;
  const state = [], requests = [], successes = [];
  const hooks = { useState(initial) {
    const index = cursor++;
    if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
    return [state[index], (value) => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
  } };
  const imports = { react: hooks, "../lib/product-validation.mjs": validation };
  const module = { exports: {} };
  const fetch = async (url, init) => { requests.push({ url, init }); return Response.json(status === 200 ? { product } : { error: "Status denied" }, { status }); };
  new Function("require", "module", "exports", "fetch", code)((id) => Object.hasOwn(imports, id) ? imports[id] : require(id), module, module.exports, fetch);
  const props = { product: { ...product, is_deleted: deleted, status: deleted ? "Deleted" : "Active" }, mode: "edit", accessToken: "synthetic-session", rights, onSuccess: (...args) => successes.push(args), onCancel() {}, onAuthExpired() {} };
  const ui = {
    requests, successes,
    render() { cursor = 0; return tree = module.exports.default(props); },
    find(predicate) { return nodes(ui.render()).find(predicate); },
    get tree() { return ui.render(); },
    async saveStatus(next) {
      const select = ui.find((node) => node.type === "select" && node.props.id === "product-status");
      assert.ok(select, "Edit product must expose its reversible lifecycle status");
      select.props.onChange({ target: { value: next } });
      const form = ui.find((node) => node.type === "form" && node.props["aria-label"] === "Product status");
      assert.ok(form, "Status changes use a separate explicit action");
      await form.props.onSubmit({ preventDefault() {} });
    },
  };
  ui.render();
  return ui;
}

test("product form archives through delete permission and never mass-assigns status via generic edit", async () => {
  const ui = mount();
  const select = ui.find((node) => node.props.id === "product-status");
  assert.ok(select);
  assert.deepEqual(nodes(select).filter((node) => node.type === "option").map((node) => node.props.value), ["active", "deleted"]);
  assert.equal(text(select).includes("RESTORED"), false);
  await ui.saveStatus("deleted");
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.requests[0].url, "/api/products/P000117");
  assert.equal(ui.requests[0].init.method, "DELETE");
  assert.equal(ui.requests[0].init.body, undefined);
  assert.match(ui.successes[0][0], /archived/i);
});

test("deleted-product status restores the original and keeps business-field editing disabled", async () => {
  const ui = mount({ deleted: true });
  for (const id of ["product-description", "product-unit"]) assert.equal(ui.find((node) => node.props.id === id).props.disabled, true);
  await ui.saveStatus("active");
  assert.equal(ui.requests[0].url, "/api/products/P000117/restore");
  assert.equal(ui.requests[0].init.method, "POST");
  assert.equal(ui.requests[0].init.body, undefined);
  assert.match(ui.successes[0][0], /restored/i);
});

test("generic edit rights alone cannot archive or restore through the product status form", async () => {
  for (const deleted of [false, true]) {
    const ui = mount({ deleted, rights: { edit: true, metadata: true } });
    const select = ui.find((node) => node.props.id === "product-status");
    assert.ok(select);
    assert.equal(nodes(select).find((node) => node.type === "option" && node.props.value === (deleted ? "active" : "deleted")).props.disabled, true);
    await ui.saveStatus(deleted ? "active" : "deleted");
    assert.deepEqual(ui.requests, []);
    assert.equal(ui.successes.length, 0);
    assert.match(text(ui.tree), /permission/i);
  }
});

test("status rejection never reports a successful archive or restore", async () => {
  const ui = mount({ status: 403 });
  await ui.saveStatus("deleted");
  assert.equal(ui.successes.length, 0);
  assert.match(text(ui.tree), /Status denied/);
});

test("RESTORED is never accepted as a mutable lifecycle status", async () => {
  const ui = mount();
  await ui.saveStatus("restored");
  assert.deepEqual(ui.requests, []);
  assert.equal(ui.successes.length, 0);
  assert.match(text(ui.tree), /Choose Active or Deleted/);
});
