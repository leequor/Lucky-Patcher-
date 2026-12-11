import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { employeeMutationError } from "../app/lib/employee-job-history-response.mjs";
import { runDepartmentLifecycleAction } from "../app/lib/department-lifecycle.mjs";
import { runJobLifecycleAction } from "../app/lib/job-lifecycle.mjs";

// Exercise the real route functions without installing Next or Supabase. Only
// import resolution/auth are supplied; calls, validation and responses are real.
async function route(path, authorization) {
  let source = await readFile(new URL(`../app/api/${path}`, import.meta.url), "utf8");
  const imports = [];
  source = source.replace(/^import\s+(\{[\s\S]*?\})\s+from\s+["']([^"']+)["'];/gm, (_, names, specifier) => {
    if (specifier.endsWith("-access")) {
      imports.push({ names: names.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean), authorization: true });
    } else imports.push({ names: names.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean), url: new URL(specifier, new URL(`../app/api/${path}`, import.meta.url)) });
    return "";
  });
  const bindings = {};
  for (const entry of imports) {
    if (entry.authorization) {
      for (const name of entry.names) bindings[name] = async (_request, right) => authorization(right);
    } else {
      const module = await import(entry.url.href);
      for (const name of entry.names) bindings[name] = module[name];
    }
  }
  const exports = [...source.matchAll(/export (?:async )?(?:function|const) (\w+)/g)].map((m) => m[1]);
  source = source.replace(/export /g, "");
  return new Function(...Object.keys(bindings), `${source}; return {${exports.join(",")}};`)(...Object.values(bindings));
}

const employeeId = "E-001";
const jsonRequest = (body, method = "POST") => new Request("http://localhost/api/employees", {
  method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const profile = { empno: employeeId, firstname: "Ada", lastname: "Lovelace", gender: "F", birthdate: "1990-01-01", serviceDate: "2026-01-01" };

test("HR creates an employee without an account and excludes role/password writes", async () => {
  let called;
  const handlers = await route("employees/route.js", async (right) => {
    assert.equal(right, "add");
    return { supabase: { rpc: async (...args) => { called = args; return { data: { success: true } }; } } };
  });
  const response = await handlers.POST(jsonRequest({ ...profile, role: "superadmin", password: "secret", account_status: "active" }));
  assert.equal(response.status, 201);
  assert.equal(called[0], "save_employee_profile");
  assert.equal(called[1].p_employee_id, null);
  for (const field of ["role", "password", "account_status", "is_deleted"]) assert.equal(field in called[1].p_details, false);
  assert.deepEqual(await response.json(), { success: true });
});

test("employee PATCH rejects impossible dates before a database call and preserves valid wire dates", async () => {
  let calls = 0;
  const handlers = await route("employees/[id]/route.js", async () => ({ supabase: { rpc: async (_name, args) => {
    calls++; assert.equal(args.p_details.hiredate, "2024-02-29");
    assert.equal("role" in args.p_details, false);
    return { data: { success: true } };
  } } }));
  const bad = await handlers.PATCH(jsonRequest({ ...profile, serviceDate: "2026-02-31" }, "PATCH"), { params: { id: employeeId } });
  assert.equal(bad.status, 422); assert.equal(calls, 0);
  const good = await handlers.PATCH(jsonRequest({ ...profile, serviceDate: undefined, service_date: "2024-02-29", role: "admin" }, "PATCH"), { params: Promise.resolve({ id: employeeId }) });
  assert.equal(good.status, 200); assert.equal(calls, 1);
});

test("separation and reinstatement use explicit actions and preserve deletion/roles", async () => {
  const calls = [];
  const handlers = await route("employees/[id]/employment/route.js", async (right) => {
    assert.equal(right, "edit");
    return { supabase: { rpc: async (...args) => { calls.push(args); return { data: { success: true } }; } } };
  });
  assert.equal((await handlers.POST(jsonRequest({ action: "separate", separationDate: "2026-02-31" }), { params: { id: employeeId } })).status, 422);
  assert.equal(calls.length, 0);
  assert.equal((await handlers.POST(jsonRequest({ action: "separate", separationDate: "2027-01-01" }), { params: { id: employeeId } })).status, 200);
  assert.equal((await handlers.POST(jsonRequest({ action: "reinstate" }), { params: { id: employeeId } })).status, 200);
  assert.deepEqual(calls.map(([name, args]) => [name, args.p_action, args.p_separation_date]), [
    ["change_employee_employment", "separate", "2027-01-01"], ["change_employee_employment", "reinstate", null],
  ]);
});

test("history add/edit/delete check independent rights and never return salary", async () => {
  const row = { effectiveDate: "2026-01-01", jobCode: "DEV", departmentCode: "ENG", action: "salary", salary: "45.50" };
  const calls = [];
  const authorize = async (right) => ({ supabase: { rpc: async (name, args) => { calls.push({ right, name, args }); return { data: { success: true, salary: 12345 } }; } } });
  const collection = await route("employees/[id]/history/route.js", authorize);
  const item = await route("employees/[id]/history/[historyId]/route.js", authorize);
  const context = { params: { id: employeeId, historyId: "row-1" } };
  for (const response of [await collection.POST(jsonRequest(row), context), await item.PATCH(jsonRequest(row, "PATCH"), context), await item.DELETE(new Request("http://localhost"), context)]) {
    assert.ok(response.ok); assert.deepEqual(await response.json(), { success: true });
  }
  assert.deepEqual(calls.map(({ right, name }) => [right, name]), [["historyAdd", "save_employee_history"], ["historyEdit", "save_employee_history"], ["historyDelete", "delete_employee_history"]]);
  const denied = await route("employees/[id]/history/route.js", async () => ({ response: Response.json({ error: "Denied" }, { status: 403 }) }));
  assert.equal((await denied.GET(new Request("http://localhost"), context)).status, 403);
});

test("reveals bug: imported history PATCH preserves its action and delegates row provenance to the database", async () => {
  const row = { effectiveDate: "2026-01-01", jobCode: "DEV", departmentCode: "ENG", action: "legacy", salary: "45.50" };
  const context = { params: { id: employeeId, historyId: "imported-row" } };
  const calls = [];
  let databaseError = null;
  const item = await route("employees/[id]/history/[historyId]/route.js", async (right) => {
    assert.equal(right, "historyEdit");
    return { supabase: { rpc: async (name, args) => {
      calls.push([name, args]);
      return { data: { success: true, salary: "45.50" }, error: databaseError };
    } } };
  });
  const updated = await item.PATCH(jsonRequest(row, "PATCH"), context);
  assert.equal(updated.status, 200, "Editing an existing imported row must not require an invented action");
  assert.deepEqual(await updated.json(), { success: true });
  assert.deepEqual(calls, [["save_employee_history", { p_employee_id: employeeId, p_history_id: "imported-row", p_details: row }]]);
  databaseError = { code: "23514", message: "Only an existing imported row may retain legacy." };
  const forged = await item.PATCH(jsonRequest(row, "PATCH"), context);
  assert.equal(forged.status, 422, "Database provenance rejection must reach the caller");
  assert.equal("salary" in await forged.json(), false);
});

test("history POST cannot create legacy even when the payload requests edit validation", async () => {
  let calls = 0;
  const collection = await route("employees/[id]/history/route.js", async () => ({
    supabase: { rpc: async () => { calls++; return { data: { success: true } }; } },
  }));
  const response = await collection.POST(jsonRequest({ effectiveDate: "2026-01-01", jobCode: "DEV", departmentCode: "ENG", action: "legacy", salary: "45.50", allowLegacy: true }), { params: { id: employeeId } });
  assert.equal(response.status, 422);
  assert.ok((await response.json()).errors.action);
  assert.equal(calls, 0);
});

test("history restore is an explicit permission-gated endpoint with collision and parent errors", async () => {
  const context = { params: { id: employeeId, historyId: "row-1" } };
  for (const [error, expected] of [[{ code: "23505" }, 409], [{ code: "23503" }, 409], [{ code: "42501" }, 403], [null, 200]]) {
    const handlers = await route("employees/[id]/history/[historyId]/restore/route.js", async (right) => {
      assert.equal(right, "historyRestore");
      return { supabase: { rpc: async (name, args) => {
        assert.equal(name, "restore_employee_history"); assert.deepEqual(args, { p_employee_id: employeeId, p_history_id: "row-1" });
        return { error, data: { success: true, salary: 12345 } };
      } } };
    });
    const response = await handlers.POST(new Request("http://localhost"), context);
    assert.equal(response.status, expected);
    assert.equal("salary" in await response.json(), false);
  }
});

test("employee deletion and restoration only call the employee-master lifecycle RPCs", async () => {
  const context = { params: { id: employeeId } };
  const calls = [];
  const authorize = async (right) => ({ supabase: { rpc: async (name, args) => { calls.push([right, name, args]); return { data: { success: true } }; } } });
  const item = await route("employees/[id]/route.js", authorize);
  const restore = await route("employees/[id]/restore/route.js", authorize);
  assert.equal((await item.DELETE(new Request("http://localhost"), context)).status, 200);
  assert.equal((await restore.POST(new Request("http://localhost"), context)).status, 200);
  assert.deepEqual(calls, [["delete", "soft_delete_employee_master", { p_employee_id: employeeId }], ["restore", "restore_employee_master", { p_employee_id: employeeId }]]);
});

test("lookup list uses the SQL projection boundary and verifies its result", async () => {
  for (const [module, rows] of [["departments", "departments"], ["jobs", "jobs"]]) {
    const handlers = await route(`${module}/route.js`, async (right) => {
      assert.equal(right, "view");
      return { supabase: { rpc: async (name, args) => {
        assert.equal(name, "erp_list_hr_lookups"); assert.equal(args.p_kind, module); assert.equal(args.p_status, "all");
        return { data: { [rows]: [], total: 0, isAdmin: false } };
      } } };
    });
    const response = await handlers.GET(new Request(`http://localhost/api/${module}?status=all`));
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json())[rows], []);
  }
});

test("HR lists reject unverified totals instead of rendering broken pagination", async () => {
  for (const module of ["employees", "departments", "jobs"]) {
    for (const total of [undefined, "5", -1, 1.5]) {
      const handlers = await route(`${module}/route.js`, async () => ({
        supabase: { rpc: async () => ({ data: { [module]: [], total, isAdmin: false } }) },
      }));
      const response = await handlers.GET(new Request(`http://localhost/api/${module}`));
      assert.equal(response.status, 502, `${module}: total ${total}`);
    }
  }
});

test("employee list sends only standalone-master filters to its projection RPC", async () => {
  let args;
  const handlers = await route("employees/route.js", async (right) => {
    assert.equal(right, "view");
    return { supabase: { rpc: async (name, input) => {
      assert.equal(name, "erp_list_employees");
      args = input;
      return { data: { employees: [], total: 0, isAdmin: false } };
    } } };
  });
  const response = await handlers.GET(new Request("http://localhost/api/employees?search=E-001&role=admin&status=deleted&page=2"));
  assert.equal(response.status, 200);
  assert.deepEqual(args, { p_search: "E-001", p_status: "deleted", p_page: 2, p_page_size: 20 });

  const migration = await readFile(new URL("../supabase/migrations/20261210174000_hr_employment_history_guards.sql", import.meta.url), "utf8");
  const signature = migration.match(/CREATE OR REPLACE FUNCTION public\.erp_list_employees\(([\s\S]*?)\)\s*RETURNS jsonb/);
  assert.ok(signature);
  assert.doesNotMatch(signature[1], /p_role/);
  assert.match(migration, /public\.erp_list_employees\(text,text,integer,integer\)/);
});

test("history options reject incomplete payloads and return only salary-free lookup fields", async () => {
  for (const data of [null, {}, { jobs: [], departments: null }]) {
    const handlers = await route("employees/[id]/history/route.js", async () => ({
      rights: { historyAdd: true }, supabase: { rpc: async () => ({ data }) },
    }));
    assert.equal((await handlers.GET(new Request("http://localhost?options=1"), { params: { id: employeeId } })).status, 502);
  }
  const handlers = await route("employees/[id]/history/route.js", async () => ({
    rights: { historyEdit: true }, supabase: { rpc: async () => ({ data: {
      jobs: [{ id: "DEV", code: "DEV", title: "Developer", salary: "123.00", stamp: "hidden" }],
      departments: [{ id: "ENG", code: "ENG", name: "Engineering", is_deleted: false }], salary: "123.00",
    } }) },
  }));
  const response = await handlers.GET(new Request("http://localhost?options=1"), { params: { id: employeeId } });
  assert.deepEqual(await response.json(), {
    jobs: [{ id: "DEV", code: "DEV", title: "Developer" }],
    departments: [{ id: "ENG", code: "ENG", name: "Engineering" }],
  });
});

test("lifecycle conflicts map to useful statuses and empty success is not accepted", async () => {
  for (const run of [runDepartmentLifecycleAction, runJobLifecycleAction]) {
    const conflict = await run({ rpc: async () => ({ error: { code: "23503" } }) }, "delete", "ENG");
    assert.equal(conflict.status, 409);
    assert.equal((await run({ rpc: async () => ({ data: { success: false } }) }, "restore", "ENG")).status, 404);
  }
  for (const [code, status] of [["42501", 403], ["P0002", 404], ["23505", 409], ["23514", 422], ["22008", 422]]) {
    assert.equal(employeeMutationError({ code }).status, status);
  }
});

test("history list RPC returns only the selected employee and history writers can get salary-free options", async () => {
  let calls = 0;
  const handlers = await route("employees/[id]/history/route.js", async (right) => ({
    rights: { historyAdd: true, historyView: false },
    supabase: { rpc: async (name, args) => {
      calls++;
      if (name === "erp_hr_history_options") return { data: { jobs: [], departments: [] } };
      assert.equal(right, "historyView");
      assert.equal(name, "erp_list_employee_history");
      assert.deepEqual(args, { p_employee_id: employeeId, p_status: "deleted" });
      return { data: { history: [], isAdmin: false } };
    } },
  }));
  const context = { params: { id: employeeId } };
  assert.equal((await handlers.GET(new Request("http://localhost?status=deleted"), context)).status, 200);
  const options = await handlers.GET(new Request("http://localhost?options=1"), context);
  assert.deepEqual(await options.json(), { jobs: [], departments: [] });
  assert.equal(calls, 2);
});
