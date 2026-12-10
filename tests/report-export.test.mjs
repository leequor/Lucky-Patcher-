import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";
import * as definitions from "../app/lib/report-definitions.mjs";
import * as query from "../app/lib/report-query.mjs";
import * as presentation from "../app/lib/report-presentation.mjs";
import { loadReportExport } from "../app/lib/report-export.mjs";

const require = createRequire(import.meta.url);
const filename = "report-list.js";
const source = await readFile(new URL(`../app/components/${filename}`, import.meta.url), "utf8");
const { code } = await transform(source, { filename, jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
const deferred = () => Promise.withResolvers();
const hasClass = (node, name) => node.props?.className?.split(" ").includes(name);

function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (typeof node?.type === "function") return nodes(node.type(node.props));
  return node?.props ? [node, ...nodes(node.props.children)] : [];
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join("");
  if (typeof node?.type === "function") return text(node.type(node.props));
  return node?.props ? text(node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
}

function fixturePage(url, total = 205, extra = {}) {
  const { report, filters } = query.parseReportQuery(new URL(url, "https://erp.test").searchParams);
  if (report.ranking) total = Math.min(total, filters.limit);
  const offset = report.ranking ? 0 : (filters.page - 1) * filters.pageSize;
  return {
    report: report.id, title: report.title, filters, total,
    generatedAt: "2026-12-11T12:00:00Z", sourceDate: "2026-12-11", salaryVisible: false,
    employee: report.employee ? { id: filters.employeeId, code: filters.employeeId, name: "Ada Lovelace" } : null,
    rows: Array.from({ length: Math.max(0, Math.min(report.ranking ? filters.limit : filters.pageSize, total - offset)) }, (_, index) => ({
      id: `row-${offset + index}`, code: `P${offset + index}`, description: `Product ${offset + index}`, unit: "pc", unitPrice: "0.10",
      employeeCode: `E${offset + index}`, firstName: "Ada", lastName: `Person ${offset + index}`, effectiveDate: "2026-01-01", jobTitle: `Job ${offset + index}`, departmentName: "Operations", action: "initial", revenue: "0.10", total: "0.10",
    })),
    ...extra,
  };
}

// Execute the component's real handlers/effects; only hook scheduling, the
// browser print boundary and external auth/HTTP responses are supplied here.
async function mountReport({ fetchReport = (url) => Response.json(fixturePage(url)), rights = ["products"], printError = false } = {}) {
  let cursor = 0, dirty = true, tree;
  const slots = [], effects = [], frames = new Map(), listeners = new Map(), requests = [], prints = [];
  const router = { replace() {} };
  const changed = (previous, next) => !previous || next.some((value, index) => !Object.is(value, previous[index]));
  const hooks = {
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[index].value, (value) => { slots[index].value = typeof value === "function" ? value(slots[index].value) : value; dirty = true; }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useCallback(callback, deps) {
      const index = cursor++;
      if (changed(slots[index]?.deps, deps)) slots[index] = { value: callback, deps };
      return slots[index].value;
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (changed(slots[index]?.deps, deps)) { slots[index] = { ...slots[index], deps }; effects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = effect(); }); }
    },
  };
  const fetch = async (url, init) => {
    requests.push([url, init]);
    if (url === "/api/reports/access") return Response.json({ reports: rights });
    if (url.startsWith("/api/reports/employees?")) return Response.json({ rows: [{ id: "E901", code: "E901", name: "Ada Lovelace" }], total: 1, page: 1, pageSize: 50 });
    return fetchReport(url, init);
  };
  const window = {
    requestAnimationFrame(callback) { const id = frames.size + 1; frames.set(id, callback); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    addEventListener(event, callback) { listeners.set(event, callback); },
    removeEventListener(event, callback) { if (listeners.get(event) === callback) listeners.delete(event); },
    print() { if (printError) throw new Error("Printing unavailable"); prints.push(ui.find((node) => hasClass(node, "report-export")) || tree); },
  };
  const dependencies = {
    react: hooks, "next/link": "a", "next/navigation": { useRouter: () => router },
    "./supabase-client": { getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "test-token" } } }) } }) },
    "../lib/report-definitions.mjs": definitions, "../lib/report-query.mjs": query,
    "../lib/report-presentation.mjs": presentation, "../lib/report-export.mjs": { loadReportExport: (input) => loadReportExport({ ...input, fetchImpl: fetch }) }, "./report-print.css": {},
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "fetch", "window", code)(
    (id) => Object.hasOwn(dependencies, id) ? dependencies[id] : require(id), module, module.exports, fetch, window,
  );
  const ui = {
    requests, prints,
    render() { if (dirty) { cursor = 0; dirty = false; tree = module.exports.default(); } return tree; },
    find(predicate) { return nodes(ui.render()).find(predicate); },
    button(label) { return ui.find((node) => node.type === "button" && text(node) === label); },
    async flush() {
      for (let turn = 0; turn < 12; turn++) {
        ui.render(); effects.splice(0).forEach((effect) => effect());
        await new Promise(setImmediate);
        if (!dirty && effects.length === 0) return;
      }
      assert.fail("Component did not settle");
    },
    paint() { const pending = [...frames.values()]; frames.clear(); pending.forEach((callback) => callback()); },
    afterPrint() { listeners.get("afterprint")?.(); },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()); },
  };
  await ui.flush();
  return ui;
}

test("print waits for every page and commits a complete print-only report before opening the dialog", async () => {
  const second = deferred();
  const ui = await mountReport({ fetchReport: (url) => new URL(url, "https://erp.test").searchParams.get("page") === "2" ? second.promise : Response.json(fixturePage(url)) });
  const pending = ui.button("Print / Save as PDF").props.onClick();
  await ui.flush();
  assert.equal(ui.prints.length, 0, "Never print the displayed page while remaining rows are loading");
  second.resolve(Response.json(fixturePage("/api/reports?report=products&page=2")));
  await pending;
  await ui.flush();
  assert.equal(ui.prints.length, 0, "Wait until the print-only DOM has committed");
  ui.paint();
  assert.equal(ui.prints.length, 1);
  assert.equal(nodes(ui.prints[0]).filter((node) => node.type === "tbody")[0].props.children.length, 205);
  assert.match(text(ui.prints[0]), /205 of 205 records/);
  assert.match(text(ui.prints[0]), /Product 204/);
  ui.afterPrint();
  await ui.flush();
  assert.equal(nodes(ui.find((node) => hasClass(node, "report-export"))).some((node) => node.type === "table"), false);
  assert.equal(ui.button("Print / Save as PDF").props.disabled, false);
  ui.unmount();
});

test("export starts at page one, freezes every filter, preserves metadata/decimals and fetches sequentially", async () => {
  const input = { report: "employee-history", startDate: "2026-01-01", endDate: "2026-12-11", limit: 7, employeeId: "E901", page: 3, pageSize: 25 };
  const controller = new AbortController();
  const requests = [];
  let active = 0, peak = 0;
  const pending = loadReportExport({ query: input, token: "same-bearer", signal: controller.signal, fetchImpl: async (url, init) => {
    active++; peak = Math.max(peak, active);
    requests.push([new URL(url, "https://erp.test").searchParams, init]);
    await new Promise(setImmediate);
    active--;
    return Response.json(fixturePage(url, 205, { salaryVisible: true }));
  } });
  input.report = "products"; input.startDate = "2026-12-01"; input.employeeId = "E902"; input.limit = 1;
  const complete = await pending;
  assert.equal(peak, 1);
  assert.equal(complete.rows.length, 205);
  assert.equal(complete.rows[204].id, "row-204");
  assert.equal(complete.rows[0].unitPrice, "0.10");
  assert.equal(complete.employee.name, "Ada Lovelace");
  assert.equal(complete.employee.id, "E901");
  assert.equal(complete.salaryVisible, true);
  assert.equal(complete.sourceDate, "2026-12-11");
  assert.equal(complete.generatedAt, "2026-12-11T12:00:00Z");
  assert.deepEqual(requests.map(([params]) => params.get("page")), ["1", "2", "3"]);
  for (const [params, init] of requests) {
    assert.equal(params.get("report"), "employee-history");
    assert.equal(params.get("startDate"), "2026-01-01");
    assert.equal(params.get("endDate"), "2026-12-11");
    assert.equal(params.get("employeeId"), "E901");
    assert.equal(params.get("limit"), "7");
    assert.equal(params.get("pageSize"), "100");
    assert.equal(init.headers.Authorization, "Bearer same-bearer");
    assert.equal(init.cache, "no-store");
    assert.equal(init.signal, controller.signal);
  }
});

test("empty, exact-boundary and Top N reports stop without requesting an extra page", async () => {
  for (const total of [0, 1, 100, 200, 205]) {
    let calls = 0;
    const result = await loadReportExport({ query: { report: "products" }, token: "test", fetchImpl: async (url) => {
      calls++; return Response.json(fixturePage(url, total));
    } });
    assert.equal(result.rows.length, total);
    assert.equal(calls, Math.max(1, Math.ceil(total / 100)));
  }
  for (const report of definitions.REPORTS.filter((item) => item.ranking)) {
    let calls = 0;
    const result = await loadReportExport({ query: { report: report.id, limit: "7" }, token: "test", fetchImpl: async (url) => {
      calls++; return Response.json(fixturePage(url));
    } });
    assert.equal(calls, 1);
    assert.equal(result.rows.length, 7);
    assert.equal(result.filters.limit, 7);
  }
});

test("invalid input, incomplete pages, duplicates and changing context fail without returning partial data", async () => {
  await assert.rejects(loadReportExport({ query: { report: "employee-history" }, fetchImpl: () => assert.fail("Must validate before fetching") }), /Select an employee/);
  const changes = [
    (data) => ({ ...data, total: 206 }),
    (data) => ({ ...data, sourceDate: "2026-12-12" }),
    (data) => ({ ...data, salaryVisible: true }),
    (data) => ({ ...data, employee: { ...data.employee, name: "Other employee" } }),
    (data) => ({ ...data, employee: { ...data.employee, id: "E902" } }),
    (data) => ({ ...data, report: "products" }),
    (data) => ({ ...data, filters: { ...data.filters, startDate: "2026-01-02" } }),
    (data) => ({ ...data, filters: { ...data.filters, page: 1 } }),
    (data) => ({ ...data, rows: data.rows.slice(1) }),
    (data) => ({ ...data, rows: data.rows.map((row, index) => index === 0 ? { ...row, id: "row-0" } : row) }),
    (data) => ({ ...data, rows: [null, ...data.rows.slice(1)] }),
    (data) => ({ ...data, total: -1 }),
    (data) => ({ ...data, total: 10000001 }),
    (data) => ({ ...data, rows: null }),
  ];
  for (const change of changes) {
    let calls = 0;
    await assert.rejects(loadReportExport({ query: { report: "employee-history", employeeId: "E901", startDate: "2026-01-01" }, token: "test", fetchImpl: async (url) => {
      calls++;
      const data = fixturePage(url);
      return Response.json(calls === 2 ? change(data) : data);
    } }), /Generate the report again|complete report could not be verified/);
    assert.equal(calls, 2);
  }
});

test("permission revocation, session expiry, HTTP, network and malformed JSON errors stop pagination", async () => {
  for (const [failure, expected] of [
    [() => Response.json({ error: "Denied" }, { status: 403 }), /access was denied.*administrator/],
    [() => Response.json({}, { status: 401 }), /session expired.*Sign in again/],
    [() => Response.json({}, { status: 503 }), /page 2.*Retry/],
    [() => { throw new Error("offline"); }, /page 2.*connection.*retry/],
    [() => new Response("not JSON"), /page 2.*retry/],
  ]) {
    let calls = 0;
    await assert.rejects(loadReportExport({ query: { report: "products" }, token: "test", fetchImpl: async (url) => {
      return ++calls === 1 ? Response.json(fixturePage(url)) : failure();
    } }), expected);
    assert.equal(calls, 2);
  }
});

test("abort is checked before fetch and after responses/json even when the transport ignores it", async () => {
  const stopped = new AbortController(); stopped.abort();
  await assert.rejects(loadReportExport({ query: { report: "products" }, signal: stopped.signal, fetchImpl: () => assert.fail("Already canceled") }), { name: "AbortError" });
  for (const duringJson of [false, true]) {
    const controller = new AbortController(), delayed = deferred();
    let calls = 0;
    const pending = loadReportExport({ query: { report: "products" }, signal: controller.signal, fetchImpl: async (url) => {
      calls++;
      if (!duringJson) return delayed.promise;
      return { ok: true, json: () => delayed.promise };
    } });
    await new Promise(setImmediate);
    controller.abort();
    delayed.resolve(duringJson ? fixturePage("/api/reports?report=products") : Response.json(fixturePage("/api/reports?report=products")));
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(calls, 1);
  }
});

test("canceling an old export ignores its late failure and preserves a newer complete export", async () => {
  const oldPage = deferred();
  let oldSignal, pageOnes = 0;
  const ui = await mountReport({ fetchReport: (url, init) => {
    const page = new URL(url, "https://erp.test").searchParams.get("page");
    if (page === "1") pageOnes++;
    if (page === "2" && pageOnes === 2) { oldSignal = init.signal; return oldPage.promise; }
    return Response.json(fixturePage(url));
  } });
  const old = ui.button("Print / Save as PDF").props.onClick();
  await ui.flush();
  ui.button("Cancel print preparation").props.onClick();
  assert.equal(oldSignal.aborted, true);
  await ui.flush();
  await ui.button("Print / Save as PDF").props.onClick();
  await ui.flush();
  oldPage.resolve(Response.json({}, { status: 403 }));
  await old;
  await ui.flush(); ui.paint();
  assert.equal(ui.prints.length, 1);
  assert.match(text(ui.prints[0]), /205 of 205 records/);
  assert.equal(ui.find((node) => node.props.role === "alert"), undefined);
  ui.unmount();
});

test("changing report/page or unmounting aborts stale export and cancels scheduled printing", async () => {
  for (const change of ["report", "page", "unmount", "before-print"]) {
    const delayed = deferred();
    let signal;
    const ui = await mountReport({ rights: ["products", "top-sales"], fetchReport: (url, init) => {
      if (new URL(url, "https://erp.test").searchParams.get("page") === "2") { signal = init.signal; return delayed.promise; }
      return Response.json(fixturePage(url));
    } });
    const pending = ui.button("Print / Save as PDF").props.onClick();
    await ui.flush();
    if (change === "before-print") {
      delayed.resolve(Response.json(fixturePage("/api/reports?report=products&page=2")));
      await pending; await ui.flush();
    }
    if (change === "before-print" || change === "report") {
      ui.find((node) => node.type === "select" && node.props.value === "products").props.onChange({ target: { value: "top-sales" } });
    } else if (change === "page") ui.button("Next page").props.onClick();
    else ui.unmount();
    assert.equal(signal.aborted, true, change);
    delayed.resolve(Response.json(fixturePage("/api/reports?report=products&page=2")));
    await pending;
    if (change !== "unmount") await ui.flush();
    ui.paint();
    assert.equal(ui.prints.length, 0, change);
    ui.unmount();
  }
});

test("editing applied date or employee filters cancels preparation and requires regeneration", async () => {
  for (const field of ["date", "employee"]) {
    let exporting = false, signal;
    const delayed = deferred();
    const ui = await mountReport({ rights: ["employee-history"], fetchReport: (url, init) => {
      if (exporting) { signal = init.signal; return delayed.promise; }
      return Response.json(fixturePage(url));
    } });
    ui.find((node) => node.type === "select" && node.props.value === "").props.onChange({ target: { value: "E901" } });
    ui.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    await ui.flush();
    exporting = true;
    const pending = ui.button("Print / Save as PDF").props.onClick();
    await ui.flush();
    ui.find((node) => field === "date" ? node.type === "input" && node.props.type === "date" : node.type === "select" && node.props.value === "E901")
      .props.onChange({ target: { value: field === "date" ? "2026-01-01" : "E902" } });
    assert.equal(signal.aborted, true);
    delayed.resolve(Response.json(fixturePage("/api/reports?report=employee-history&employeeId=E901")));
    await pending; await ui.flush(); ui.paint();
    assert.equal(ui.prints.length, 0);
    assert.equal(ui.button("Print / Save as PDF").props.disabled, true);
    assert.match(text(ui.render()), /Generate the report to apply your changes before printing/);
    ui.unmount();
  }
});

test("printing from a later displayed page still fetches all rows starting at page one", async () => {
  const ui = await mountReport();
  ui.button("Next page").props.onClick(); await ui.flush();
  assert.match(text(ui.render()), /100 of 205 records · Page 2/);
  const before = ui.requests.length;
  await ui.button("Print / Save as PDF").props.onClick();
  await ui.flush(); ui.paint();
  assert.deepEqual(ui.requests.slice(before).map(([url]) => new URL(url, "https://erp.test").searchParams.get("page")), ["1", "2", "3"]);
  assert.match(text(ui.prints[0]), /Product 0/);
  assert.match(text(ui.prints[0]), /Product 204/);
  ui.unmount();
});

test("failed preparation clears partial print state, explains retry and permits a fresh attempt", async () => {
  let fail = true;
  const ui = await mountReport({ fetchReport: (url) => fail && new URL(url, "https://erp.test").searchParams.get("page") === "2"
    ? Response.json({}, { status: 503 }) : Response.json(fixturePage(url)) });
  await ui.button("Print / Save as PDF").props.onClick();
  await ui.flush(); ui.paint();
  assert.equal(ui.prints.length, 0);
  assert.match(text(ui.find((node) => node.props.role === "alert")), /page 2.*Retry/);
  assert.equal(nodes(ui.find((node) => hasClass(node, "report-export"))).some((node) => node.type === "table"), false);
  assert.equal(ui.button("Print / Save as PDF").props.disabled, false);
  fail = false;
  const click = ui.button("Print / Save as PDF").props.onClick;
  await Promise.all([click(), click()]);
  await ui.flush(); ui.paint();
  assert.equal(ui.prints.length, 1, "Duplicate clicks must share one preparation");
  assert.match(text(ui.prints[0]), /205 of 205 records/);
  ui.unmount();
});

test("all seven report exports retain headers, applied filters, employee context and salary gating", async () => {
  for (const report of definitions.REPORTS) {
    const ui = await mountReport({ rights: [report.id] });
    if (report.employee) {
      ui.find((node) => node.type === "select" && node.props.value === "").props.onChange({ target: { value: "E901" } });
    }
    if (report.ranking || report.dates) {
      ui.find((node) => node.type === "input" && node.props.type === "date").props.onChange({ target: { value: "2026-01-01" } });
    }
    ui.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    await ui.flush();
    await ui.button("Print / Save as PDF").props.onClick();
    await ui.flush(); ui.paint();
    assert.equal(ui.prints.length, 1, report.id);
    const printed = text(ui.prints[0]);
    assert.ok(printed.includes(report.title));
    assert.match(printed, /Hope Inc\. ERP.*Generated .*Source date 2026-12-11/);
    assert.match(printed, /All filtered records/);
    assert.doesNotMatch(printed, / · Page /);
    if (report.ranking || report.dates) assert.ok(printed.includes("2026-01-01 to Any date (inclusive)"));
    if (report.ranking) assert.match(printed, /Top 10/);
    if (report.employee) {
      assert.match(printed, /E901 — Ada Lovelace/);
      assert.match(printed, /Salary requires the separate/);
      assert.equal(nodes(ui.prints[0]).some((node) => node.type === "th" && text(node) === "Salary"), false);
    }
    assert.ok(nodes(ui.prints[0]).some((node) => node.type === "thead"));
    assert.equal(nodes(ui.prints[0]).some((node) => node.type === "button"), false);
    ui.unmount();
  }
});

test("authorized salaries print with employee context and an empty report prints an explicit zero count", async () => {
  const salary = await mountReport({ rights: ["employee-history"], fetchReport: (url) => {
    const page = fixturePage(url, 1, { salaryVisible: true });
    page.rows[0].salary = "1234.50";
    return Response.json(page);
  } });
  salary.find((node) => node.type === "select" && node.props.value === "").props.onChange({ target: { value: "E901" } });
  salary.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  await salary.flush();
  await salary.button("Print / Save as PDF").props.onClick(); await salary.flush(); salary.paint();
  assert.match(text(salary.prints[0]), /E901 — Ada Lovelace/);
  assert.match(text(salary.prints[0]), /Salary.*1,234\.50/);
  salary.unmount();
  const empty = await mountReport({ fetchReport: (url) => Response.json(fixturePage(url, 0)) });
  await empty.button("Print / Save as PDF").props.onClick(); await empty.flush(); empty.paint();
  assert.match(text(empty.prints[0]), /0 of 0 records.*No records found/);
  empty.unmount();
});

test("a print-dialog failure removes the prepared data and leaves an actionable retry", async () => {
  const ui = await mountReport({ printError: true });
  await ui.button("Print / Save as PDF").props.onClick();
  await ui.flush(); ui.paint(); await ui.flush();
  assert.equal(ui.prints.length, 0);
  assert.match(text(ui.find((node) => node.props.role === "alert")), /print dialog.*Retry/);
  assert.equal(ui.button("Print / Save as PDF").props.disabled, false);
  assert.equal(nodes(ui.find((node) => hasClass(node, "report-export"))).some((node) => node.type === "table"), false);
  ui.unmount();
});
