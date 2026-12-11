import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import * as validation from "../app/lib/employee-job-history-validation.mjs";
import * as query from "../app/lib/employee-query.mjs";
import * as businessTime from "../app/lib/business-time.mjs";

const require = createRequire(import.meta.url);
const components = Object.fromEntries(await Promise.all(["employee-list", "employee-job-history"].map(async (name) => {
  const filename = `${name}.js`;
  const source = await readFile(new URL(`../app/components/${filename}`, import.meta.url), "utf8");
  const { code } = await transform(source, { filename, jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
  return [name, code];
})));
const employee = {
  id: "E9001", empno: "E9001", name: "Ada Example", service_date: "2020-01-01", separation_date: null,
  employment_status: "employed", current_job: { jobtitle: "Engineer", deptname: "Engineering", effective_date: "2026-01-01" },
};
const rights = { historyView: true, historyAdd: true };
const history = [
  { id: "future", effectiveDate: "2040-01-01", jobCode: "LEAD", jobTitle: "Team lead", salary: "30.00", assignmentState: "scheduled" },
  { id: "current", effectiveDate: "2026-01-01", jobCode: "ENG", jobTitle: "Engineer", salary: "20.00", assignmentState: "current" },
  { id: "past", effectiveDate: "2020-01-01", jobCode: "JR", jobTitle: "Junior", salary: "10.00", assignmentState: "past" },
  { id: "deleted", effectiveDate: "2027-01-01", jobCode: "OLD", salary: "99.00", assignmentState: "deleted", is_deleted: true },
];

function nodes(node) {
  return Array.isArray(node) ? node.flatMap(nodes) : node?.props ? [node, ...nodes(node.props.children)] : [];
}
function text(node) {
  return Array.isArray(node) ? node.map(text).join(" ") : node?.props ? text(node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
}

// Like the auth-form checks, run real compiled markup/handlers with only hook
// scheduling and HTTP supplied. No browser, server or database is started.
async function mount(name, props = {}, options = {}) {
  const state = [], dependencies = [], effects = [], requests = [], writes = [];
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
    "../lib/employee-query.mjs": query, "../lib/employee-job-history-validation.mjs": validation,
    "../lib/business-time.mjs": businessTime,
    "./hr-confirm-dialog": "confirm-dialog", "./employee-form": "employee-form", "./employee-job-history": "employee-history",
    "./supabase-client": { getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "test-session" } } }) } }) },
  };
  const fetch = async (url, init = {}) => {
    requests.push(String(url));
    if (["POST", "PATCH"].includes(init.method)) {
      writes.push({ url: String(url), method: init.method, body: JSON.parse(init.body) });
      return Response.json({ success: true });
    }
    if (String(url).includes("options=1")) return options.historyOptions ? Response.json(options.historyOptions) : Response.json({ error: "Options unavailable" }, { status: 503 });
    if (String(url).endsWith("/access")) return Response.json({ canViewEmployees: true });
    if (String(url).startsWith("/api/employees?")) return Response.json({ employees: [employee], total: 1, isAdmin: false });
    return Response.json({ history: options.history ?? history, isAdmin: options.isAdmin ?? true, sourceDate: "2030-06-01" });
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "fetch", components[name])(
    (id) => Object.hasOwn(imports, id) ? imports[id] : require(id), module, module.exports, fetch,
  );
  const ui = {
    requests, writes,
    async flush() {
      for (let i = 0; i < 8; i++) {
        cursor = 0; effectCursor = 0; dirty = false;
        tree = module.exports.default(props);
        effects.splice(0).forEach((effect) => effect());
        await new Promise(setImmediate);
        if (!dirty) return;
      }
      assert.fail("Component did not settle");
    },
    find(predicate) { return nodes(tree).find(predicate); },
    get tree() { return tree; },
  };
  await ui.flush();
  return ui;
}

test("every employee viewer can open the real profile without a history grant", async () => {
  const ui = await mount("employee-list");
  const button = ui.find((node) => node.type === "button" && text(node) === "View profile");
  assert.ok(button, "Profile context must not require salary/history permission");
  button.props.onClick();
  await ui.flush();
  const profile = ui.find((node) => node.type === "employee-history");
  assert.deepEqual(profile.props.employee, employee);
  assert.equal(profile.props.rights.historyView, undefined);
});

test("history shows database assignment states and the actual current profile context", async () => {
  const ui = await mount("employee-job-history", { employee, rights, onAuthExpired() {} });
  const content = text(ui.tree);
  for (const value of ["Ada Example", "E9001", "Engineering", "2030-06-01"]) assert.ok(content.includes(value), value);
  for (const row of history) {
    const rendered = ui.find((node) => node.type === "tr" && node.key === row.id);
    assert.ok(text(rendered).includes(row.assignmentState), `Missing ${row.assignmentState} state`);
  }
  const context = ui.find((node) => node.props["aria-label"] === "Current assignment");
  assert.ok(text(context).includes("Engineer"));
  assert.ok(!text(context).includes("Team lead"), "A future row must not replace the current assignment");
});

test("profile context remains salary-free when job-history view is denied", async () => {
  const ui = await mount("employee-job-history", { employee, rights: {}, onAuthExpired() {} });
  assert.ok(text(ui.tree).includes("Ada Example"));
  assert.ok(text(ui.tree).includes("Engineering"));
  assert.equal(ui.requests.length, 0);
  assert.equal(ui.find((node) => node.type === "table"), undefined);
});

test("history form errors span the existing grid without creating a tablet column", async () => {
  const ui = await mount("employee-job-history", { employee, rights, onAuthExpired() {} });
  ui.find((node) => node.type === "button" && text(node) === "Add job history").props.onClick();
  await ui.flush();
  const error = ui.find((node) => node.props.role === "alert" && text(node) === "Options unavailable");
  assert.ok(error);
  assert.match(error.props.className, /(?:^|\s)col-span-full(?:\s|$)/);
  assert.doesNotMatch(error.props.className, /sm:col-span-3/);
});

test("reveals bug: imported history edits retain Unspecified without reclassifying the action", async () => {
  const imported = { id: "imported", effectiveDate: "2026-01-01", jobCode: "DEV", departmentCode: "ENG", action: "legacy", salary: "45.00" };
  const ui = await mount("employee-job-history", { employee, rights: { historyView: true, historyEdit: true }, onAuthExpired() {} }, {
    history: [imported], historyOptions: { jobs: [{ id: "DEV", code: "DEV", title: "Developer" }], departments: [{ id: "ENG", code: "ENG", name: "Engineering" }] },
  });
  ui.find((node) => node.type === "button" && text(node) === "Edit").props.onClick();
  await ui.flush();
  const action = ui.find((node) => node.props.id === "history-action");
  assert.equal(action.props.value, "legacy");
  const option = nodes(action).find((node) => node.type === "option" && node.props.value === "legacy");
  assert.ok(option, "The original imported action must remain an available selected option");
  assert.equal(text(option), "Unspecified (imported)");
  ui.find((node) => node.props.id === "history-salary").props.onChange({ target: { value: "46.00" } });
  await ui.flush();
  await ui.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  await ui.flush();
  assert.deepEqual(ui.writes, [{ url: "/api/employees/E9001/history/imported", method: "PATCH", body: { effectiveDate: "2026-01-01", jobCode: "DEV", departmentCode: "ENG", action: "legacy", salary: "46.00" } }]);
  assert.ok(text(ui.tree).includes("Job history updated."));
});

test("new and classified history forms cannot offer or submit an imported action", async () => {
  for (const editing of [false, true]) {
    const classified = { id: "classified", effectiveDate: "2026-01-01", jobCode: "DEV", departmentCode: "ENG", action: "salary", salary: "45.00" };
    const ui = await mount("employee-job-history", { employee, rights: { historyView: true, historyAdd: true, historyEdit: true }, onAuthExpired() {} }, {
      history: [classified], historyOptions: { jobs: [{ id: "DEV", code: "DEV" }], departments: [{ id: "ENG", code: "ENG" }] },
    });
    ui.find((node) => node.type === "button" && text(node) === (editing ? "Edit" : "Add job history")).props.onClick();
    await ui.flush();
    const action = ui.find((node) => node.props.id === "history-action");
    assert.equal(nodes(action).some((node) => node.type === "option" && node.props.value === "legacy"), false);
    action.props.onChange({ target: { value: "legacy" } });
    await ui.flush();
    await ui.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    await ui.flush();
    assert.equal(ui.writes.length, 0);
    assert.ok(text(ui.tree).includes("Choose promotion, transfer, initial, or salary change."));
  }
});
