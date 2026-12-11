import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import { buildAccessSession, hasSessionRight } from "../app/lib/rights-registry.mjs";
import * as stockValidation from "../app/lib/product-stock-validation.mjs";
import * as businessTime from "../app/lib/business-time.mjs";

const require = createRequire(import.meta.url);
const source = await readFile(new URL("../app/components/product-list.js", import.meta.url), "utf8");
const { code } = await transform(source, { filename: "product-list.js", jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
const deleted = { id: "P000117", code: "P000117", description: "Original product", unit: "each", current_price: null, is_deleted: true, deleted_at: true, status: "Deleted", stamp: "DELETE actor 2026-12-10 12:00:00 UTC" };
const restored = { ...deleted, is_deleted: false, deleted_at: null, status: "Active", stamp: "RESTORE actor 2026-12-11 12:00:00 UTC" };
const nodes = (node) => Array.isArray(node) ? node.flatMap(nodes) : node?.props ? [node, ...nodes(node.props.children)] : [];
const text = (node) => Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";

// Execute the actual compiled component. React scheduling and external
// auth/HTTP are synthetic; the component's handlers and markup are not copied.
async function mount({ product = deleted, admin = true, restoreStatus = 200, stockStatus = 200, archiveRequest } = {}) {
  let cursor = 0, dirty = true, tree;
  const slots = [], effects = [], requests = [], dialogCalls = [];
  const opener = { isConnected: true, focus() { dialogCalls.push("focus opener"); } };
  const dialogElement = { open: false, showModal() { this.open = true; dialogCalls.push("show modal"); }, close() { this.open = false; dialogCalls.push("close modal"); } };
  let saved = { ...product };
  const router = { replace() {} };
  const hooks = {
    Fragment: require("react").Fragment,
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[index].value, (value) => { slots[index].value = typeof value === "function" ? value(slots[index].value) : value; dirty = true; }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useLayoutEffect(effect, deps) { hooks.useEffect(effect, deps); },
    useEffect(effect, deps) {
      const index = cursor++;
      if (!slots[index] || deps.some((value, i) => !Object.is(value, slots[index].deps[i]))) {
        slots[index] = { ...slots[index], deps };
        effects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = effect(); });
      }
    },
  };
  const imports = {
    react: hooks, "next/link": "a", "next/navigation": { useRouter: () => router },
    "../lib/list-query.mjs": { DEFAULT_PAGE_SIZE: 20 }, "./price-history": "price-history", "./product-form": "product-form",
    "../lib/product-stock-validation.mjs": stockValidation,
    "../lib/business-time.mjs": businessTime,
    "./supabase-client": { getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "synthetic-session" } }, error: null }) } }) },
  };
  const fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (String(url).endsWith("/access")) return Response.json({ canViewProducts: true, canSeeDeleted: admin, canRestoreProducts: admin, canEditProducts: true, canDeleteProducts: admin });
    if (String(url).endsWith("/stock")) {
      if (stockStatus !== 200) return Response.json({ error: "Stock changed. Reload the product before recording another count." }, { status: stockStatus });
      const input = JSON.parse(init.body);
      saved = { ...saved, stockOnHand: Number(input.stockOnHand), stockVersion: (saved.stockVersion || 0) + 1 };
      return Response.json({ stock: { productCode: saved.code, stockOnHand: saved.stockOnHand, stockVersion: saved.stockVersion } });
    }
    if (init.method === "POST") {
      if (restoreStatus !== 200) return Response.json({ error: "Restore denied" }, { status: restoreStatus });
      saved = { ...restored };
      return Response.json({ product: saved });
    }
    if (init.method === "DELETE") {
      if (archiveRequest) return archiveRequest();
      saved = { ...saved, is_deleted: true, deleted_at: true, status: "Deleted" };
      return Response.json({ product: saved });
    }
    const params = new URL(url, "https://erp.test").searchParams;
    const status = params.get("status");
    const visible = status === "all" || saved.is_deleted === (status === "deleted");
    return Response.json({ products: visible ? [saved] : [], total: visible ? 1 : 0, counts: { active: Number(!saved.is_deleted), deleted: Number(saved.is_deleted), all: 1 } });
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "fetch", code)((id) => Object.hasOwn(imports, id) ? imports[id] : require(id), module, module.exports, fetch);
  const ui = {
    requests, opener, dialogElement, dialogCalls,
    get tree() { return tree; },
    find(predicate) { return nodes(tree).find(predicate); },
    button(label) { return ui.find((node) => node.type === "button" && text(node) === label); },
    async flush() {
      for (let turn = 0; turn < 12; turn++) {
        cursor = 0; dirty = false; tree = module.exports.default();
        const dialog = ui.find((node) => node.type === "dialog");
        if (dialog) dialog.props.ref.current = dialogElement;
        effects.splice(0).forEach((effect) => effect());
        await new Promise(setImmediate);
        if (!dirty && effects.length === 0) return;
      }
      assert.fail("Product list did not settle");
    },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()); },
  };
  await ui.flush();
  return ui;
}

async function showDeleted(ui) {
  const button = ui.button("Deleted (1)");
  if (button) button.props.onClick();
  else {
    ui.find((node) => node.type === "select").props.onChange({ target: { value: "deleted" } });
    await ui.flush();
    ui.button("Apply filters").props.onClick?.();
    ui.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  }
  await ui.flush();
}

test("deleted/all product filters are obvious one-click controls that expose the existing Restore action", async () => {
  const ui = await mount();
  const group = ui.find((node) => node.props.role === "group" && node.props["aria-label"] === "Product status");
  assert.ok(group, "Deleted and All controls must be visible without a hidden apply step");
  assert.equal(ui.button("Active (0)").props["aria-pressed"], true);
  ui.button("Deleted (1)").props.onClick();
  await ui.flush();
  assert.equal(new URL(ui.requests.at(-1).url, "https://erp.test").searchParams.get("status"), "deleted");
  assert.ok(ui.button("Restore"));
  ui.button("All records (1)").props.onClick();
  await ui.flush();
  assert.equal(new URL(ui.requests.at(-1).url, "https://erp.test").searchParams.get("status"), "all");
  ui.unmount();
});

test("restoring reloads the same original code as Active and shows an audit-backed RESTORED last action", async () => {
  const ui = await mount();
  await showDeleted(ui);
  await ui.button("Restore").props.onClick();
  await ui.flush();
  const write = ui.requests.find(({ init }) => init.method === "POST");
  assert.equal(write.url, "/api/products/P000117/restore");
  assert.equal(write.init.body, undefined, "Restore must not replace product details or price history");
  const params = new URL(ui.requests.at(-1).url, "https://erp.test").searchParams;
  assert.equal(params.get("search"), "P000117", "Keep the restored original visible instead of jumping to an unrelated first page");
  assert.equal(params.get("status"), "active");
  assert.match(text(ui.tree), /Last action: RESTORED/);
  assert.match(text(ui.tree), /Original product/);
  assert.ok(ui.button("Active (1)"));
  assert.equal(ui.button("Restore"), undefined);
  ui.unmount();
});

test("RESTORED survives a fresh mount only when the persisted product stamp says restore", async () => {
  for (const [stamp, expected] of [[restored.stamp, true], ["EDIT actor 2026-12-11 13:00:00 UTC", false], [null, false]]) {
    const ui = await mount({ product: { ...restored, stamp } });
    assert.equal(text(ui.tree).includes("Last action: RESTORED"), expected);
    const row = ui.find((node) => node.type === "tr" && text(node).includes("Original product"));
    assert.match(text(row), /Active/);
    ui.unmount();
  }
});

test("a rejected Restore never claims success, and ordinary users cannot enumerate deleted products", async () => {
  const denied = await mount({ restoreStatus: 403 });
  await showDeleted(denied);
  await denied.button("Restore").props.onClick();
  await denied.flush();
  assert.match(text(denied.tree), /Restore denied/);
  assert.equal(text(denied.tree).includes("Last action: RESTORED"), false);
  assert.ok(denied.button("Restore"));
  denied.unmount();
  const reader = await mount({ product: restored, admin: false });
  assert.equal(reader.find((node) => node.props["aria-label"] === "Product status"), undefined);
  assert.equal(reader.button("Restore"), undefined);
  assert.equal(text(reader.tree).includes("Last action: RESTORED"), false);
  assert.equal(reader.requests.some(({ url }) => /status=(?:all|deleted)/.test(url)), false);
  reader.unmount();
});

test("the actual product restore endpoint retains administrator rights and the original RPC identity", async (context) => {
  const url = new URL("../app/api/products/[id]/restore/route.js", import.meta.url);
  let source = await readFile(url, "utf8");
  source = source.replace('import { authorizeProductRight } from "../../../../lib/product-access";', "const authorizeProductRight = (...args) => globalThis.__productRestoreAuthorize(...args);")
    .replace('"../../../../lib/product-lifecycle.mjs"', JSON.stringify(new URL("../app/lib/product-lifecycle.mjs", import.meta.url).href));
  const route = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
  context.after(() => { delete globalThis.__productRestoreAuthorize; });
  const writes = [];
  const request = new Request("https://erp.test/api/products/P000117/restore", { method: "POST" });
  for (const role of ["admin", "user"]) {
    const access = buildAccessSession({ id: "synthetic-actor", role, account_status: "active" }, ["products.view"], { products: true });
    globalThis.__productRestoreAuthorize = async (_request, right) => hasSessionRight(access, `products.${right}`) ? {
      supabase: { rpc: async (name, args) => { writes.push([name, args]); return { data: { success: true, product: restored } }; } },
    } : { response: Response.json({ error: "Not permitted" }, { status: 403 }) };
    const response = await route.POST(request, { params: Promise.resolve({ id: "P000117" }) });
    assert.equal(response.status, role === "admin" ? 200 : 403);
  }
  assert.deepEqual(writes, [["restore_product", { p_product_id: "P000117" }]]);
});

test("stocks left distinguishes unknown from confirmed zero and is visible to product readers", async () => {
  for (const [stockOnHand, expected] of [[null, "Not counted"], [0, "0"], [1234, "1,234"]]) {
    const ui = await mount({ product: { ...restored, stockOnHand, stockVersion: stockOnHand === null ? null : 1 }, admin: false });
    assert.ok(ui.find((node) => node.type === "th" && text(node) === "Stocks left"));
    const row = ui.find((node) => node.type === "tr" && text(node).includes("Original product"));
    assert.ok(nodes(row).some((node) => node.type === "td" && text(node) === expected), `Missing truthful stock ${expected}`);
    assert.equal(ui.button("Record stock count"), undefined);
    ui.unmount();
  }
});

test("administrator records an explicit whole physical count and reason through the versioned stock endpoint", async () => {
  const ui = await mount({ product: { ...restored, stockOnHand: null, stockVersion: null } });
  assert.ok(ui.button("Record stock count"), "Stock must have an explicit count action");
  ui.button("Record stock count").props.onClick(); await ui.flush();
  const input = (name) => ui.find((node) => node.props.name === name);
  assert.equal(input("stockOnHand").props.value, "", "Unknown stock must never prefill a guessed zero");
  assert.equal(input("stockOnHand").props.step, "1");
  input("stockOnHand").props.onChange({ target: { value: "5" } }); await ui.flush();
  input("reason").props.onChange({ target: { value: "Opening physical count" } }); await ui.flush();
  await ui.find((node) => node.type === "form" && node.props["aria-label"] === "Record product stock").props.onSubmit({ preventDefault() {} });
  await ui.flush();
  const write = ui.requests.find(({ url }) => url.endsWith("/stock"));
  assert.equal(write.init.method, "PATCH");
  assert.deepEqual(JSON.parse(write.init.body), { stockOnHand: "5", expectedVersion: null, reason: "Opening physical count" });
  assert.match(text(ui.tree), /Stock count saved/);
  assert.ok(nodes(ui.tree).some((node) => node.type === "td" && text(node) === "5"));
  ui.unmount();
});

test("a stale stock count requires reloading and reopening instead of repeating the stale version", async () => {
  const ui = await mount({ product: { ...restored, stockOnHand: 2, stockVersion: 4 }, stockStatus: 409 });
  const action = ui.button("Record stock count"); assert.ok(action);
  action.props.onClick(); await ui.flush();
  ui.find((node) => node.props.name === "reason").props.onChange({ target: { value: "Recount" } }); await ui.flush();
  await ui.find((node) => node.type === "form" && node.props["aria-label"] === "Record product stock").props.onSubmit({ preventDefault() {} });
  await ui.flush();
  assert.match(text(ui.tree), /Reload the product before recording another count/);
  assert.equal(ui.button("Save count").props.disabled, true);
  assert.ok(ui.button("Reload product"));
  assert.equal(ui.requests.filter(({ url }) => url.endsWith("/stock")).length, 1);
  ui.unmount();
});

test("archive confirmation uses a native modal and restores the exact opener after Escape, Cancel or save", async () => {
  for (const action of ["escape", "cancel", "save"]) {
    const ui = await mount({ product: restored });
    ui.button("Archive").props.onClick({ currentTarget: ui.opener }); await ui.flush();
    const dialog = ui.find((node) => node.props["aria-labelledby"] === "delete-product-title");
    assert.equal(dialog?.type, "dialog", "Archive confirmation must use native focus containment, not only role=dialog");
    assert.equal(ui.dialogElement.open, true);
    assert.deepEqual(ui.dialogCalls, ["show modal"]);
    assert.equal(ui.button("Cancel").props.autoFocus, true, "Cancellation is the initial safe focus target");
    if (action === "escape") dialog.props.onCancel({ preventDefault() {} });
    else if (action === "cancel") ui.button("Cancel").props.onClick();
    else await ui.button("Archive").props.onClick();
    await ui.flush();
    assert.equal(ui.find((node) => node.type === "dialog"), undefined);
    assert.deepEqual(ui.dialogCalls.slice(-2), ["close modal", "focus opener"], action);
    ui.unmount();
  }
});

test("archive modal blocks Escape while saving and never focuses a disconnected opener", async () => {
  let resolve;
  const ui = await mount({ product: restored, archiveRequest: () => new Promise((done) => { resolve = done; }) });
  ui.button("Archive").props.onClick({ currentTarget: ui.opener }); await ui.flush();
  assert.equal(ui.dialogElement.open, true, "Archive must be opened with showModal");
  const save = ui.button("Archive").props.onClick(); await ui.flush();
  ui.find((node) => node.type === "dialog").props.onCancel({ preventDefault() {} }); await ui.flush();
  assert.equal(ui.dialogElement.open, true);
  assert.equal(ui.button("Cancel").props.disabled, true);
  assert.deepEqual(ui.dialogCalls, ["show modal"]);
  ui.opener.isConnected = false;
  resolve(Response.json({ product: deleted })); await save; await ui.flush();
  assert.deepEqual(ui.dialogCalls, ["show modal", "close modal"]);
  ui.unmount();
});
