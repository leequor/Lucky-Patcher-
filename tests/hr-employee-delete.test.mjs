import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { employeeMutationError } from "../app/lib/employee-job-history-response.mjs";
import { validateEmployeeInput } from "../app/lib/employee-validation.mjs";

// Real DELETE handler/error mapper; only authorization and the RPC boundary are synthetic.
async function deleteHandler(rpc, response) {
  const source = (await readFile(new URL("../app/api/employees/[id]/route.js", import.meta.url), "utf8"))
    .replace(/^import .*;\r?\n/gm, "").replace(/export /g, "");
  return new Function("authorizeEmployeeRight", "validateEmployeeInput", "employeeMutationError", `${source}; return DELETE;`)(
    async (_request, right) => {
      assert.equal(right, "delete");
      return response ? { response } : { supabase: { rpc } };
    }, validateEmployeeInput, employeeMutationError,
  );
}

const cases = [
  ["employee_has_job_history", /nondeleted job history[\s\S]*View profile[\s\S]*Job history[\s\S]*Delete/],
  ["employee_has_legacy_job_history", /legacy job history[\s\S]*administrator[\s\S]*reconcile/],
  ["employee_has_sales", /nondeleted sales[\s\S]*Sales[\s\S]*Separate/],
  ["employee_has_legacy_sales", /legacy sales[\s\S]*administrator[\s\S]*Separate/],
  ["Employee has nondeleted history or sales.", /job history or sales[\s\S]*Job history[\s\S]*Sales/],
  ["Employee has sales.", /nondeleted sales[\s\S]*Separate/],
  ["Employee has legacy sales.", /legacy sales[\s\S]*Separate/],
];

test("reveals bug: employee deletion names its blocking relationship without parent-restoration advice", async () => {
  for (const [message, expected] of cases) {
    const handler = await deleteHandler(async (name, args) => {
      assert.equal(name, "soft_delete_employee_master");
      assert.deepEqual(args, { p_employee_id: "24-10042-218" });
      return { error: { code: "23503", message, details: "private salary and account data" } };
    });
    const response = await handler(new Request("http://localhost/api/employees/24-10042-218", { method: "DELETE" }), {
      params: Promise.resolve({ id: "24-10042-218" }),
    });
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.match(body.error, expected, message);
    assert.doesNotMatch(body.error, /parent|private salary|account data/i);
    assert.deepEqual(Object.keys(body), ["error"]);
  }
});

test("genuine unavailable history parents identify the correct record", async () => {
  for (const [message, expected] of [
    ["Employee is unavailable.", /employee[\s\S]*Restore/i],
    ["Restore employee first.", /Restore[\s\S]*employee[\s\S]*history/i],
    ["Job is unavailable.", /job[\s\S]*active job/i],
    ["Department is unavailable.", /department[\s\S]*active department/i],
  ]) {
    const response = employeeMutationError({ code: "23503", message });
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, expected);
  }
  const unknown = await employeeMutationError({ code: "23503", message: "Untrusted private database error", details: "salary=123" }).json();
  assert.doesNotMatch(unknown.error, /Untrusted|salary|Restore the parent/);
  assert.equal(employeeMutationError({ code: "42501", message: "employee_has_job_history" }).status, 403);
});

test("delete keeps permission, not-found, failed-connection and real-success outcomes", async () => {
  let calls = 0;
  const denied = await deleteHandler(async () => { calls++; }, Response.json({ error: "Denied" }, { status: 403 }));
  const request = new Request("http://localhost/api/employees/DELETE-E", { method: "DELETE" });
  const context = { params: { id: "DELETE-E" } };
  assert.equal((await denied(request, context)).status, 403);
  assert.equal(calls, 0);
  const invalid = await deleteHandler(async () => { calls++; });
  assert.equal((await invalid(request, { params: { id: "invalid/id" } })).status, 400);
  assert.equal(calls, 0);
  const missing = await deleteHandler(async () => ({ data: { success: false } }));
  assert.equal((await missing(request, context)).status, 404);
  const failed = await deleteHandler(async () => { throw new Error("private network data"); });
  assert.equal((await failed(request, context)).status, 502);
  const saved = await deleteHandler(async () => ({ data: { success: true, salary: 123 } }));
  const response = await saved(request, context);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
});
