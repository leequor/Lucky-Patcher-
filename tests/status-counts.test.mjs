import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";

const { parse } = createRequire(import.meta.url)("next/dist/compiled/babel/parser");
const modules = [
  ["sales", "sale", "Sale status", "Active", 20],
  ["employees", "employee", "Filter employee records by archive status", "Not archived", 20],
  ["departments", "department", "Filter department archive status", "Active", 10],
  ["jobs", "job", "Filter job archive status", "Active", 10],
];
function find(node, predicate, ancestors = []) {
  if (!node || typeof node !== "object") return;
  if (predicate(node)) return { node, ancestors };
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      const result = find(child, predicate, [...ancestors, node]);
      if (result) return result;
    }
  }
}
async function actualListRoute(module, data) {
  const url = new URL(`../app/api/${module}/route.js`, import.meta.url);
  const bindings = {};
  let source = await readFile(url, "utf8");
  const imports = [...source.matchAll(/^import\s+\{([^}]+)\}\s+from\s+"([^"]+)";/gm)];
  for (const [statement, names, path] of imports) {
    const imported = path.endsWith("-access") ? null : await import(new URL(path, url));
    for (const name of names.split(",").map((name) => name.trim())) {
      bindings[name] = imported ? imported[name] : async (_request, right) => {
        assert.equal(right, "view");
        return { supabase: { rpc: async (_name, args) => {
          assert.equal(args.p_search, "A&B / 雪");
          assert.equal(args.p_status, "deleted");
          assert.equal(args.p_page, 2);
          return { data };
        } } };
      };
    }
    source = source.replace(statement, "");
  }
  return new Function(...Object.keys(bindings), `${source.replaceAll("export ", "")}; return GET;`)(...Object.values(bindings));
}

for (const [module, singular, selectLabel, activeLabel, pageSize] of modules) {
  const deletedLabel = module === "sales" ? "Deleted" : "Archived";
  test(`${module} actual GET preserves filtered counts and omits absent User counts`, async () => {
    for (const elevated of [true, false]) {
      const data = { [module]: [], total: elevated ? 7 : 0, isAdmin: elevated,
        ...(elevated ? { counts: { active: 41, deleted: 7, all: 48 } } : {}) };
      const handler = await actualListRoute(module, data);
      const response = await handler(new Request(`http://erp.test/api/${module}?search=A%26B%20%2F%20%E9%9B%AA&status=deleted&page=2`));
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(Object.hasOwn(result, "counts"), elevated);
      if (elevated) assert.deepEqual(result.counts, data.counts);
    }
  });

  test(`${module} actual fetch and status labels retain filtered totals, page reset and role privacy`, async () => {
    const source = await readFile(new URL(`../app/components/${singular}-list.js`, import.meta.url), "utf8");
    const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
    const body = ast.program.body.find((node) => node.type === "ExportDefaultDeclaration").declaration.body.body;
    const effect = body.find((node) => node.expression?.callee?.name === "useEffect"
      && source.slice(node.start, node.end).includes(`/api/${module}?`));
    const selector = find(ast, (node) => node.type === "JSXElement" && node.openingElement.name.name === "select"
      && node.openingElement.attributes.some((attribute) => attribute.name?.name === "aria-label" && attribute.value.value === selectLabel));
    assert.ok(selector, `${module}: labelled status filter is present`);
    const gate = selector.ancestors.findLast((node) => node.type === "LogicalExpression" && node.operator === "&&").left;
    const search = find(ast, (node) => node.type === "JSXOpeningElement" && node.name.name === "input"
      && node.attributes.some((attribute) => attribute.name?.name === "type" && attribute.value.value === "search")).node;
    const searchChange = search.attributes.find((attribute) => attribute.name?.name === "onChange").value.expression;
    const submit = body.find((node) => node.type === "FunctionDeclaration" && ["applySearch", "applyFilters", "submitFilters"].includes(node.id.name));
    const requests = [];
    let cleanup;
    const state = { accessToken: "fixture-session", canView: true, isAdmin: true, rights: { view: true, metadata: true },
      filters: { search: "", status: "active" }, search: "", searchInput: "", status: "active", statusInput: "active", page: 4,
      reloadKey: 0, counts: null, state: { kind: "ready" }, router: { replace() { throw new Error("Unexpected redirect"); } },
      SALE_PAGE_SIZE: pageSize, EMPLOYEE_PAGE_SIZE: pageSize, DEPARTMENT_PAGE_SIZE: pageSize, JOB_PAGE_SIZE: pageSize, AbortController, URLSearchParams,
      useEffect(callback) { cleanup?.(); cleanup = callback(); },
      fetch: (url, init) => new Promise((resolve) => requests.push({ url, init, resolve })),
    };
    for (const key of [module, "total", "counts", "isAdmin", "state", "search", "searchInput", "status", "statusInput", "page", "filters", "notice", "actionError", "customers", "salespersons", "products"]) {
      state[`set${key[0].toUpperCase()}${key.slice(1)}`] = (value) => { state[key] = typeof value === "function" ? value(state[key]) : value; };
    }
    const evaluate = (node) => runInNewContext(source.slice(node.start, node.end), state);
    const render = () => evaluate(effect);
    const labels = () => Object.fromEntries(selector.node.children.filter((node) => node.type === "JSXElement").map((option) => [
      option.openingElement.attributes.find((attribute) => attribute.name.name === "value").value.value,
      option.children.map((child) => child.type === "JSXText" ? child.value : evaluate(child.expression)).join(""),
    ]));
    async function finish(batch, counts, total = 7, elevated = true) {
      for (const request of batch) request.resolve(Response.json(request.url === "/api/sales/options"
        ? { customers: [], salespersons: [], products: [] }
        : { [module]: [], total, isAdmin: elevated, ...(counts ? { counts } : {}) }));
      await new Promise(setImmediate);
    }
    render();
    const stale = requests.slice();
    runInNewContext(`(${source.slice(searchChange.start, searchChange.end)})`, state)({ target: { value: "A&B / 雪" } });
    render();
    const latest = requests.slice(stale.length);
    const query = new URL(latest[0].url, "http://erp.test").searchParams;
    assert.equal(query.get("search"), "A&B / 雪");
    assert.equal(query.get("page"), "1");
    assert.equal(query.get("status"), "active");
    await finish(latest, { active: 41, deleted: 7, all: 48 }, 41);
    assert.equal(state.state.kind, "ready");
    assert.equal(state.total, 41, "Pagination uses selected-status total");
    assert.deepEqual(labels(), { active: `${activeLabel} (41)`, deleted: `${deletedLabel} (7)`, all: `${singular === "employee" ? "All records" : "All"} (48)` });
    await finish(stale, { active: 999, deleted: 999, all: 1998 });
    assert.equal(state.counts.all, 48, "A superseded request must not replace the filtered counts");
    state.page = 3; state.statusInput = "deleted";
    runInNewContext(`(${source.slice(submit.start, submit.end)})`, state)({ preventDefault() {} });
    render();
    const current = requests.slice(-latest.length);
    assert.equal(new URL(current[0].url, "http://erp.test").searchParams.get("status"), "deleted");
    assert.equal(state.page, 1);
    assert.doesNotMatch(labels().deleted, /\(7\)/, "Do not show previous counts while a new filter loads");
    await finish(current, { active: 41, deleted: 7, all: 48 }, 7);
    assert.equal(state.total, 7, "Pagination changes with status while the search counts remain independent");
    assert.equal(labels().all, `${singular === "employee" ? "All records" : "All"} (48)`);
    if (module === "sales") {
      state.page = 2;
      render();
      await finish(requests.slice(-latest.length), { active: pageSize, deleted: 0, all: pageSize }, pageSize);
      assert.equal(state.page, 1, "Removing the last sale on a page returns to the remaining last page");
    }
    runInNewContext(`(${source.slice(searchChange.start, searchChange.end)})`, state)({ target: { value: "no match" } });
    render();
    await finish(requests.slice(-latest.length), { active: 0, deleted: 0, all: 0 }, 0);
    assert.equal(labels().deleted, `${deletedLabel} (0)`, "Zero matches remains an explicit count");
    state.rights = { view: true, metadata: false }; state.isAdmin = false;
    assert.equal(Boolean(evaluate(gate)), false, "An ordinary User cannot see deletion-status counts or choices");
    render(); await finish(requests.slice(-latest.length), undefined, 0, false);
    assert.equal(state.counts, null, "A response without counts clears earlier elevated totals");
    cleanup?.();
  });
}
