import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseAuditParams } from "../app/lib/audit-query.mjs";

// SQL source contracts only: database triggers, migrations and concurrency still
// need the primary's disposable PostgreSQL validation.
const sql = readFileSync(new URL("../supabase/migrations/20261210180000_sales_atomic_money_and_reads.sql", import.meta.url), "utf8")
  .replace(/^\s*--.*$/gm, "");
function routine(name) {
  const result = sql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\b[\\s\\S]*?\\$\\$;`))?.[0];
  assert.ok(result, `Missing SQL routine: ${name}`);
  return result;
}
const payment = routine("erp_record_sale_payment");

test("collecting existing debt validates the sale/customer without revalidating its former salesperson", () => {
  assert.doesNotMatch(payment, /erp_sales_header_guard|erp_sales_employee_number|public\.(employee|users)\b|salesperson/);
  assert.match(payment, /v_sale\.saledate IS NULL OR v_sale\.saledate > CURRENT_DATE OR v_sale\.saledate < DATE '1000-01-01'/);
  assert.match(payment, /v_sale\.custno IS NULL OR length\(v_sale\.custno\) NOT BETWEEN 1 AND 20/);
  assert.match(payment, /PERFORM 1 FROM public\.customer WHERE custno = v_sale\.custno AND NOT is_deleted FOR UPDATE;\s+IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active customer\.'/);
});

test("collection retains rights, locking, date/amount limits, idempotency and overpayment protection", () => {
  assert.match(payment, /erp_sales_require\('sales\.add'\)/);
  assert.match(routine("erp_sales_require"), /auth\.uid\(\) IS NULL OR NOT coalesce\(public\.erp_has_right\('sales\.view'\), false\)/);
  assert.match(payment, /SELECT \* INTO v_sale FROM public\.sale WHERE saleno = p_saleno AND NOT is_deleted FOR UPDATE/);
  assert.match(payment, /v_amount <= 0 OR v_amount > 9999999999\.99 OR v_date > CURRENT_DATE/);
  assert.match(payment, /v_date < v_sale\.saledate/);
  assert.match(payment, /v_total <= 0/);
  assert.match(payment, /v_amount > v_balance/);
  assert.match(payment, /v_existing\.reference IS DISTINCT FROM v_reference OR v_existing\.is_deleted/);
  assert.match(payment, /lower\(btrim\(reference\)\) = lower\(v_reference\)/);
  assert.ok(payment.indexOf("FOR UPDATE") < payment.indexOf("FROM public.erp_sale_totals"));
});

test("historical employee links are snapshotted without replacing IDs or business stamps", () => {
  const backfill = sql.match(/UPDATE public\.sale s SET salesperson_empno = u\.empno\s+FROM public\.users u\s+WHERE[^;]+;/)?.[0];
  assert.ok(backfill, "Known legacy employee links need a migration-time snapshot");
  assert.match(backfill, /s\.salesperson_id = u\.id AND s\.salesperson_empno IS NULL AND u\.empno IS NOT NULL/);
  assert.doesNotMatch(backfill.slice(0, backfill.indexOf("FROM")), /\bstamp\b|\bis_deleted\b|\bsalesperson_id\b|\bDELETE\b/);
  assert.ok(sql.indexOf(backfill) < sql.indexOf("CREATE OR REPLACE FUNCTION public.erp_sales_stamp"));
  assert.match(routine("erp_sale_json"), /coalesce\(s\.salesperson_empno, u\.empno\)/);
  assert.match(sql, /empno text GENERATED ALWAYS AS \(salesperson_empno\) STORED/);
});

test("identity backfill suppresses business triggers temporarily and restores their original modes", () => {
  const backfill = sql.slice(0, sql.indexOf("ALTER TABLE public.sale_payment"));
  assert.match(backfill, /FROM pg_catalog\.pg_trigger[\s\S]*?NOT tgisinternal AND tgenabled <> 'D'/);
  assert.match(backfill, /ALTER TABLE public\.sale DISABLE TRIGGER %I/);
  assert.match(backfill, /ALTER TABLE public\.sale ENABLE %s TRIGGER %I/);
  assert.match(backfill, /WHEN 'A' THEN 'ALWAYS' WHEN 'R' THEN 'REPLICA' ELSE '' END/);
  assert.ok(backfill.indexOf("DISABLE TRIGGER") < backfill.indexOf("UPDATE public.sale s SET salesperson_empno"));
  assert.ok(backfill.indexOf("UPDATE public.sale s SET salesperson_empno") < backfill.indexOf("ENABLE %s TRIGGER"));
});

test("sales audit actions match the real audit filter while stamp labels remain compatible", () => {
  const audit = routine("erp_sales_audit");
  assert.match(audit, /CASE v_after->>'stamp_action' WHEN 'add' THEN 'insert' WHEN 'edit' THEN 'update'/);
  assert.match(audit, /ELSE coalesce\(v_after->>'stamp_action','delete'\) END/);
  for (const action of ["insert", "update", "delete", "restore"]) {
    assert.equal(parseAuditParams(new URLSearchParams({ entityType: "sale", action })).filters?.action, action);
  }
  assert.match(routine("erp_sales_stamp"), /WHEN TG_OP = 'INSERT' THEN 'add'/);
});

test("an unchanged validated header returns before repricing, stamping or auditing an update", () => {
  const header = routine("erp_update_sale");
  const noOp = header.match(/IF v_customer = v_sale\.custno AND v_employee = v_sale\.salesperson_empno AND v_date = v_sale\.saledate THEN\s+RETURN jsonb_build_object\('sale', public\.erp_sale_json\(p_saleno\)\);\s+END IF;/)?.[0];
  assert.ok(noOp, "Header no-op must preserve both its stamp and historical user ID");
  assert.ok(header.indexOf("erp_sales_header_guard") < header.indexOf(noOp));
  assert.ok(header.indexOf(noOp) < header.indexOf("UPDATE public.sale_detail"));
  assert.ok(header.indexOf(noOp) < header.indexOf("UPDATE public.sale SET"));
});

test("an unchanged numeric quantity returns before either detail or parent stamp updates", () => {
  const detail = routine("erp_mutate_sale_detail");
  const noOp = detail.match(/IF p_action = 'edit' AND v_code = v_detail\.prodcode AND v_qty = v_detail\.quantity THEN\s+RETURN jsonb_build_object\('success', true, 'sale', public\.erp_sale_json\(p_saleno\)\);\s+END IF;/)?.[0];
  assert.ok(noOp, "Equivalent decimal quantities must not emit writes or audits");
  assert.match(detail, /v_qty := \(p_input->>'quantity'\)::numeric/);
  assert.ok(detail.indexOf("IF v_qty <= 0") < detail.indexOf(noOp));
  assert.ok(detail.indexOf(noOp) < detail.indexOf("UPDATE public.sale_detail"));
  assert.ok(detail.indexOf(noOp) < detail.indexOf("UPDATE public.sale SET stamp"));
});

test("header/detail/restore employee checks and paid-sale/active-child locks stay in place", () => {
  for (const name of ["erp_create_sale", "erp_update_sale", "erp_mutate_sale_detail", "erp_sale_lifecycle"]) {
    assert.match(routine(name), /erp_sales_header_guard/);
  }
  for (const name of ["erp_update_sale", "erp_mutate_sale_detail", "erp_sale_lifecycle"]) {
    assert.match(routine(name), /EXISTS\(SELECT 1 FROM public\.sale_payment WHERE saleno = p_saleno AND NOT is_deleted\)/);
  }
  assert.match(routine("erp_sale_lifecycle"), /NOT p_restore AND EXISTS\(SELECT 1 FROM public\.sale_detail WHERE saleno = p_saleno AND NOT is_deleted\)/);
});
