import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import * as businessTime from "../app/lib/business-time.mjs";

const require = createRequire(import.meta.url);
const modules = ["employee", "department", "job"];
const compiled = Object.fromEntries(await Promise.all(modules.map(async (kind) => {
  const filename = `${kind}-list.js`;
  const source = await readFile(new URL(`../app/components/${filename}`, import.meta.url), "utf8");
  const { code } = await transform(source, { filename, jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
  return [kind, code];
})));
const queries = Object.fromEntries(await Promise.all(modules.map(async (kind) => [kind, await import(`../app/lib/${kind}-query.mjs`)])));
const nodes = (node) => Array.isArray(node) ? node.flatMap(nodes) : node?.props ? [node, ...nodes(node.props.children)] : [];
const text = (node) => Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";

// Run the actual compiled list and its event handlers; only hook scheduling,
// Auth and HTTP are synthetic. This does not claim browser/database coverage.
async function mount(kind, { archived = false, canDelete = true, status = 200 } = {}) {
  const collection = `${kind}s`, title = kind[0].toUpperCase() + kind.slice(1);
  const row = { id: "HRA-1", empno: "HRA-1", code: "HRA-1", name: "Archive fixture", title: "Archive fixture", is_deleted: archived };
  const state = [], dependencies = [], effects = [], writes = [];
  let cursor = 0, effectCursor = 0, dirty = true, tree;
  const hooks = {
    Fragment: require("react").Fragment,
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], (value) => { state[index] = typeof value === "function" ? value(state[index]) : value; dirty = true; }];
    },
    useEffect(effect, deps) {
      const index = effectCursor++;
      if (!dependencies[index] || deps.some((value, i) => value !== dependencies[index][i])) effects.push(effect);
      dependencies[index] = deps;
    },
  };
  const router = { replace() {} };
  const imports = {
    react: hooks, "next/link": "a", "next/navigation": { useRouter: () => router },
    [`../lib/${kind}-query.mjs`]: queries[kind],
    "../lib/business-time.mjs": businessTime,
    [`./${kind}-form`]: "record-form", "./employee-job-history": "employee-history", "./hr-confirm-dialog": "confirm-dialog",
    "./supabase-client": { getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "synthetic-session" } } }) } }) },
  };
  const fetch = async (url, init = {}) => {
    if (["POST", "PATCH", "DELETE"].includes(init.method)) {
      writes.push({ url: String(url), method: init.method, body: init.body });
      return Response.json(status === 200 ? { success: true } : { error: "Archive permission or database conflict" }, { status });
    }
    if (String(url).endsWith("/access")) return Response.json({ [`canView${title}s`]: true, [`canDelete${title}s`]: canDelete, [`canRestore${title}s`]: true });
    assert.ok(String(url).startsWith(`/api/${collection}?`), `Unexpected HTTP call: ${url}`);
    return Response.json({ [collection]: [row], total: 1, isAdmin: true });
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "fetch", compiled[kind])(
    (id) => Object.hasOwn(imports, id) ? imports[id] : require(id), module, module.exports, fetch,
  );
  const ui = {
    writes,
    async flush() {
      for (let i = 0; i < 8; i++) {
        cursor = 0; effectCursor = 0; dirty = false;
        tree = module.exports.default();
        effects.splice(0).forEach((effect) => effect());
        await new Promise(setImmediate);
        if (!dirty) return;
      }
      assert.fail("List did not settle");
    },
    find(predicate) { return nodes(tree).find(predicate); },
    get tree() { return tree; },
  };
  await ui.flush();
  return ui;
}

test("HR archive confirmation preserves history and submits only the selected master DELETE", async () => {
  for (const kind of modules) {
    const ui = await mount(kind);
    const archive = ui.find((node) => node.type === "button" && text(node) === "Archive");
    assert.ok(archive, `${kind}: reversible action must be clear before confirmation`);
    archive.props.onClick(); await ui.flush();
    const dialog = ui.find((node) => node.type === "confirm-dialog");
    assert.match(dialog.props.title, /^Archive /);
    assert.match(dialog.props.description, /history[\s\S]*preserved/i);
    assert.doesNotMatch(dialog.props.description, /delete.*history/i);
    await dialog.props.onConfirm(); await ui.flush();
    assert.deepEqual(ui.writes, [{ url: `/api/${kind}s/HRA-1`, method: "DELETE", body: undefined }]);
    assert.equal(ui.find((node) => node.type === "confirm-dialog"), undefined);
    assert.match(text(ui.tree), /archived/i);
    assert.match(text(ui.tree), /history[\s\S]*preserved/i);
  }
});

test("HR restore calls only the explicit master restore endpoint", async () => {
  for (const kind of modules) {
    const ui = await mount(kind, { archived: true });
    ui.find((node) => node.type === "button" && text(node) === "Restore").props.onClick(); await ui.flush();
    const dialog = ui.find((node) => node.type === "confirm-dialog");
    assert.match(dialog.props.description, /related records[\s\S]*unchanged/i);
    await dialog.props.onConfirm(); await ui.flush();
    assert.deepEqual(ui.writes, [{ url: `/api/${kind}s/HRA-1/restore`, method: "POST", body: undefined }]);
    assert.match(text(ui.tree), /restored/i);
  }
});

test("HR archive failures remain visible and do not become false success or child mutations", async () => {
  for (const kind of modules) {
    for (const status of [403, 409, 502]) {
      const ui = await mount(kind, { status });
      const archive = ui.find((node) => node.type === "button" && ["Archive", "Delete"].includes(text(node)));
      archive.props.onClick(); await ui.flush();
      await ui.find((node) => node.type === "confirm-dialog").props.onConfirm(); await ui.flush();
      assert.equal(ui.writes.length, 1);
      assert.equal(ui.writes[0].url, `/api/${kind}s/HRA-1`);
      assert.equal(ui.find((node) => node.type === "confirm-dialog").props.error, "Archive permission or database conflict");
      assert.doesNotMatch(text(ui.tree), /archived[.;]/i);
    }
    const denied = await mount(kind, { canDelete: false });
    assert.equal(denied.find((node) => node.type === "button" && ["Archive", "Delete"].includes(text(node))), undefined);
    assert.deepEqual(denied.writes, []);
  }
});
