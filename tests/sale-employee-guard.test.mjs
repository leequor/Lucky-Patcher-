import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Focused SQL source contracts; no database or migration execution is required.
const sql = readFileSync(new URL("../supabase/migrations/20261210180000_sales_atomic_money_and_reads.sql", import.meta.url), "utf8")
  .replace(/^\s*--.*$/gm, "");
const guard = sql.match(/CREATE OR REPLACE FUNCTION public\.erp_sales_header_guard\b[\s\S]*?\$\$;/)?.[0] ?? "";
const employeeLock = guard.match(/PERFORM 1 FROM public\.employee\b[^;]*;/)?.[0] ?? "";
const profileLock = guard.match(/PERFORM 1 FROM public\.users\b[^;]*;/)?.[0] ?? "";

test("legacy salesperson UUIDs resolve to the canonical employee before locking and checking HR status", () => {
  assert.match(employeeLock, /empno\s*=\s*public\.erp_sales_employee_number\(p_employee\)/,
    "The legacy UUID must resolve through users.empno before HR validation");
  assert.match(employeeLock, /NOT (?:e\.)?is_deleted/);
  assert.match(employeeLock, /hiredate <= p_date AND hiredate <= CURRENT_DATE/);
  assert.match(employeeLock, /\(sepdate IS NULL OR sepdate > CURRENT_DATE\) AND \(sepdate IS NULL OR sepdate > p_date\)/);
  assert.match(employeeLock, /FOR UPDATE\s*;/);
});

test("profile dates can only authorize genuinely unlinked legacy salespeople", () => {
  assert.match(profileLock, /u\.empno IS NULL/,
    "A linked inactive/deleted employee must never fall back to profile dates");
  assert.match(profileLock, /u\.id::text = p_employee AND NOT u\.is_deleted/);
  assert.match(profileLock, /\(u\.separation_date IS NULL OR u\.separation_date > CURRENT_DATE\)/);
  assert.match(profileLock, /\(u\.separation_date IS NULL OR u\.separation_date > p_date\) FOR UPDATE/);
});

test("sale dates remain validated and employee numbers remain selectable without a login", () => {
  assert.match(guard, /p_date IS NULL OR p_date > CURRENT_DATE OR p_date < DATE '1000-01-01'/);
  const resolver = sql.match(/CREATE OR REPLACE FUNCTION public\.erp_sales_employee_number\b[\s\S]*?\$\$;/)?.[0] ?? "";
  assert.match(resolver, /SELECT e\.empno::text FROM public\.employee e WHERE e\.empno = p_id\s+UNION ALL/);
  assert.match(resolver, /SELECT u\.empno::text FROM public\.users u WHERE u\.id::text = p_id AND u\.empno IS NOT NULL/);
});
