import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { SALE_PAGE_SIZE } from "../app/lib/sale-query.mjs";

const source = await readFile(new URL("../app/components/sale-list.js", import.meta.url), "utf8");
const { parse } = createRequire(import.meta.url)("next/dist/compiled/babel/parser");
const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
const body = ast.program.body.find((node) => node.type === "ExportDefaultDeclaration").declaration.body.body;
const effect = body.find((node) => node.expression?.callee?.name === "useEffect"
  && node.expression.arguments[1].elements.some((dependency) => dependency.name === "search"));
const submit = body.find((node) => node.type === "FunctionDeclaration" && node.id.name === "applySearch");
function searchHandler(node) {
  if (!node || typeof node !== "object") return;
  if (node.type === "JSXOpeningElement" && node.name.name === "input"
    && node.attributes.some((attribute) => attribute.name?.name === "aria-label" && attribute.value.value === "Search sales")) {
    return node.attributes.find((attribute) => attribute.name?.name === "onChange").value.expression;
  }
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      const found = searchHandler(child);
      if (found) return found;
    }
  }
}
const change = searchHandler(ast);

test("typing sales search fetches page one without submit and stale responses cannot replace the latest results", async () => {
  // Run the actual JSX handler, submit handler and fetch effect. Substitute only
  // state/effect scheduling and HTTP; no copied search or request logic.
  let dependencies, cleanup;
  const requests = [], redirects = [];
  const state = { accessToken: "fixture-session", rights: { view: true }, searchInput: "", search: "", page: 4,
    statusInput: "active", status: "active", reloadKey: 0, sales: [], total: 0, SALE_PAGE_SIZE,
    router: { replace: (url) => redirects.push(url) },
    fetch: (url, init) => new Promise((resolve) => requests.push({ url, init, resolve })),
    useEffect(callback, next) {
      if (dependencies && next.every((value, index) => Object.is(value, dependencies[index]))) return;
      cleanup?.();
      dependencies = next;
      cleanup = callback();
    },
  };
  for (const key of ["searchInput", "search", "page", "status", "sales", "total", "counts", "customers", "salespersons", "products", "state"]) {
    state[`set${key[0].toUpperCase()}${key.slice(1)}`] = (value) => { state[key] = typeof value === "function" ? value(state[key]) : value; };
  }
  const render = () => runInNewContext(source.slice(effect.start, effect.end), state);
  const changeSearch = runInNewContext(`(${source.slice(change.start, change.end)})`, state);
  const applySearch = runInNewContext(`(${source.slice(submit.start, submit.end)})`, state);
  const query = () => new URL(requests.at(-2).url, "https://erp.test").searchParams;
  async function finish(batch, id, status = 200) {
    batch[0].resolve(Response.json({ sales: [{ id }], total: 1 }, { status }));
    batch[1].resolve(Response.json({ customers: [], salespersons: [], products: [] }));
    await new Promise(setImmediate);
  }

  render();
  const initial = requests.slice(-2);
  changeSearch({ target: { value: "  A&B / 雪  " } });
  render();
  assert.equal(requests.length, 4, "Typing must fetch without requiring form submit");
  assert.equal(state.searchInput, "  A&B / 雪  ", "Keep the entered draft visible");
  assert.equal(query().get("search"), "A&B / 雪");
  assert.equal(query().get("page"), "1");
  assert.equal(query().get("pageSize"), String(SALE_PAGE_SIZE));
  assert.equal(query().get("status"), "active");
  assert.equal(requests.at(-2).init.cache, "no-store");
  assert.equal(requests.at(-2).init.headers.Authorization, "Bearer fixture-session");
  const oldSearch = requests.slice(-2);

  changeSearch({ target: { value: "C001" } });
  render();
  await finish(requests.slice(-2), "latest");
  await finish(initial, "old page");
  await finish(oldSearch, "expired old search", 401);
  assert.equal(state.sales[0].id, "latest");
  assert.equal(state.state.kind, "ready");
  assert.deepEqual(redirects, []);

  changeSearch({ target: { value: "" } });
  render();
  assert.equal(query().get("search"), "");
  await finish(requests.slice(-2), "unfiltered");
  state.page = 3;
  state.statusInput = "all";
  let prevented = false;
  applySearch({ preventDefault() { prevented = true; } });
  render();
  assert.equal(prevented, true);
  assert.equal(query().get("page"), "1");
  assert.equal(query().get("status"), "all", "Search submit still applies the status selection");
  const pending = requests.slice(-2), before = requests.length;
  state.rights = { view: false };
  render();
  assert.equal(requests.length, before, "No query starts without the view right");
  await finish(pending, "revoked request");
  assert.equal(state.sales[0].id, "unfiltered");
});
