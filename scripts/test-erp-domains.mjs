import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createDatabase } from "./erp-db.mjs";

const fixtures = ["user-access-regression.sql", "catalogue-integrity.sql", "hr-database-regression.sql", "sale-integration.sql", "report-integration.sql", "customer-required-database.sql", "password-setup-delivery.sql"];
const owner = "10000000-0000-4000-8000-000000000011";
const reader = "10000000-0000-4000-8000-000000000012";

async function verifyOwnerBootstrap({ db }) {
  const id = "10000000-0000-4000-8000-000000000021";
  const email = "bootstrap-fixture@example.invalid";
  const source = await readFile(new URL("./bootstrap-erp-owner.sql", import.meta.url), "utf8");
  const body = source.match(/DO \$bootstrap\$[\s\S]+?\$bootstrap\$;/)?.[0];
  assert(body, "Operator bootstrap block is missing");
  await db.query(`INSERT INTO auth.users(id,email,email_confirmed_at,encrypted_password)
    VALUES($1,$2,now(),'synthetic-no-login-password')`, [id, email]);
  const settings = async (tx, dry, complete) => {
    for (const [name, value] of Object.entries({ owner_id: id, owner_email: email, dry_run: String(dry), complete: String(complete) })) {
      await tx.query("SELECT set_config($1,$2,true)", [`erp.bootstrap_${name}`, value]);
    }
  };
  const baseline = (await db.query("SELECT to_jsonb(u) AS profile FROM public.users u WHERE id=$1", [id])).rows;
  await db.transaction(async (tx) => {
    await tx.exec("SET TRANSACTION READ ONLY");
    await settings(tx, true, true);
    await tx.exec(body);
  });
  assert.deepEqual((await db.query("SELECT to_jsonb(u) AS profile FROM public.users u WHERE id=$1", [id])).rows, baseline);
  const rollback = new Error("rollback operator fixture");
  await assert.rejects(() => db.transaction(async (tx) => {
    await settings(tx, false, false);
    await tx.exec(body);
    const { rows } = await tx.query("SELECT role,account_status,password_setup_required FROM public.users WHERE id=$1", [id]);
    assert.deepEqual(rows, [{ role: "superadmin", account_status: "pending", password_setup_required: true }]);
    await tx.query("SELECT set_config('request.jwt.claim.sub','',true)");
    await settings(tx, false, true);
    await tx.exec(body);
    const enabled = await tx.query("SELECT public.erp_has_right('audit.view') AS allowed");
    assert.equal(enabled.rows[0].allowed, true);
    assert.equal((await tx.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE entity_id=$1
      AND details->>'operation'='bootstrap_first_superadmin'`, [id])).rows[0].n, 2);
    assert.equal((await tx.query("SELECT tgenabled FROM pg_trigger WHERE tgname='erp_guard_identity_update'")).rows[0].tgenabled, "O");
    await tx.exec("SAVEPOINT repeat_bootstrap");
    await assert.rejects(() => tx.exec(body), (error) => error.code === "23514");
    await tx.exec("ROLLBACK TO SAVEPOINT repeat_bootstrap");
    throw rollback;
  }), (error) => error === rollback);
  assert.deepEqual((await db.query("SELECT to_jsonb(u) AS profile FROM public.users u WHERE id=$1", [id])).rows, baseline);
  assert.equal((await db.query("SELECT tgenabled FROM pg_trigger WHERE tgname='erp_guard_identity_update'")).rows[0].tgenabled, "O");
  console.log("PASS owner bootstrap: real read-only preview, pending/setup preservation, explicit activation, duplicate denial and rollback");
}

async function bootstrapActors(db) {
  // Owner-only synthetic setup in a fresh in-memory DB. Access's last-owner
  // regression runs first without these extra accounts affecting its invariant.
  await db.query(`INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
    ($1,'domain-owner@example.invalid','{"name":"Domain owner"}'),
    ($2,'domain-reader@example.invalid','{"name":"Domain reader"}')`, [owner, reader]);
  await db.exec(`ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
    UPDATE public.users SET role=CASE WHEN id='${owner}' THEN 'superadmin' ELSE 'user' END,
      account_status='active',approved_at=now(),approved_by='${owner}',
      password_setup_required=false,password_setup_completed_at=now()
      WHERE id IN ('${owner}','${reader}');
    ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
    INSERT INTO public.user_rights(user_id,right_code) VALUES ('${reader}','products.view');
    UPDATE public.user_modules SET enabled=true WHERE user_id='${reader}' AND module_code='products';`);
}

async function verifyRightsMatrix(database) {
  const { db, asUser } = database;
  const { rows: catalogue } = await db.query("SELECT code,module_code FROM public.erp_rights ORDER BY code");
  assert.equal(catalogue.length, 41);
  await db.query("DELETE FROM public.user_rights WHERE user_id=$1", [reader]);
  await db.query("INSERT INTO public.user_rights(user_id,right_code) SELECT $1,code FROM public.erp_rights", [reader]);
  const observed = () => asUser(reader, (tx) => tx.query(`SELECT code,public.erp_has_right(code) AS allowed
    FROM unnest($1::text[]) AS rights(code) ORDER BY code`, [catalogue.map(({ code }) => code)]));
  for (const module of ["customers", "products", "hr", "sales", "reports"]) {
    await db.query("UPDATE public.user_modules SET enabled=(module_code=$2) WHERE user_id=$1", [reader, module]);
    const { rows } = await observed();
    assert.deepEqual(rows, catalogue.map(({ code, module_code }) => ({ code, allowed: module_code === module })));
  }
  await db.query("UPDATE public.user_modules SET enabled=true WHERE user_id=$1", [reader]);
  await db.query("UPDATE public.user_rights SET is_deleted=true WHERE user_id=$1", [reader]);
  assert((await observed()).rows.every(({ allowed }) => !allowed), "Revoked grants still allow access");
  await db.query("UPDATE public.user_rights SET is_deleted=false WHERE user_id=$1", [reader]);
  for (const state of ["blocked", "pending", "disapproved", "deleted", "separated", "setup"]) {
    await db.exec(`ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
      UPDATE public.users SET account_status='${["blocked", "pending", "disapproved"].includes(state) ? state : "active"}',
        is_deleted=${state === "deleted"},password_setup_required=${state === "setup"},
        separation_date=${state === "separated" ? "CURRENT_DATE" : "NULL"} WHERE id='${reader}';
      ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;`);
    assert((await observed()).rows.every(({ allowed }) => !allowed), `${state} actor retains a right`);
    await assert.rejects(() => asUser(reader, (tx) => tx.query("SELECT public.erp_dashboard_summary()")),
      (error) => error.code === "42501", `${state} actor can call dashboard`);
  }
  console.log("PASS all 41 rights: module boundaries, revoked grants, six inactive states and dashboard denial");
}

async function verifyReferenceImport({ db }) {
  const stage = await readFile(new URL("../supabase/reference-data.sql", import.meta.url), "utf8");
  const apply = await readFile(new URL("./import-hope-reference.sql", import.meta.url), "utf8");
  await db.exec("SET hope.reference_stage='approved'; SELECT set_config('hope.reference_target',current_database(),false);");
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [owner]);
  const modes = (await db.query(`SELECT c.relname,t.tgname,t.tgenabled FROM pg_trigger t
    JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal ORDER BY c.relname,t.tgname`)).rows;
  for (let run = 1; run <= 2; run++) {
    await db.exec(stage);
    await db.exec(apply);
    const { rows } = await db.query(`SELECT count(*)::int AS sales,sum(total)::text AS revenue,
      sum(paid)::text AS paid,sum(balance)::text AS balance FROM public.erp_report_sale_totals`);
    assert.equal(rows[0].sales, 124);
    assert.equal(Number(rows[0].revenue), 688935.47);
    assert.equal(Number(rows[0].paid), 665326.58);
    assert.equal(Number(rows[0].balance), 23608.89);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.sale_detail")).rows[0].n, 313);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.sale_payment")).rows[0].n, 165);
    assert.deepEqual((await db.query(`SELECT count(*)::int AS sales,sum(sale_total)::text AS revenue,
      sum(amount_paid)::text AS paid,sum(balance)::text AS balance FROM public.payment_balance`)).rows, rows,
      "Upstream payment balance compatibility must match the canonical rounded totals");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM hope_reference.applications")).rows[0].n, 1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.audit_log WHERE action='import'")).rows[0].n, 1);
    assert.deepEqual((await db.query(`SELECT c.relname,t.tgname,t.tgenabled FROM pg_trigger t
      JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal ORDER BY c.relname,t.tgname`)).rows, modes);
    console.log(`PASS authoritative reference import ${run === 1 ? "application" : "replay"}: 928 rows, 124 sales, 313 details, 165 payments; all trigger modes restored`);
  }
  await db.query("SELECT set_config('request.jwt.claim.sub','',false)");
}

async function verifyWriteProtection(database) {
  const tables = ["employee", "department", "job", "jobhistory", "customer", "product", "pricehist", "sale", "sale_detail", "sale_payment"];
  for (const actor of [null, owner]) {
    await assert.rejects(() => database.asUser(actor, (tx) => tx.query("SELECT * FROM public.payment_balance")),
      (error) => error.code === "42501", "Private compatibility view bypasses the authorized report RPCs");
    for (const table of tables) {
      for (const sql of [`DELETE FROM public.${table} WHERE false`, `TRUNCATE public.${table}`]) {
        await assert.rejects(() => database.asUser(actor, (tx) => tx.exec(sql)),
          (error) => error.code === "42501", `${actor ? "authenticated" : "anon"} can execute ${sql}`);
      }
    }
    for (const sql of ["INSERT INTO public.audit_log DEFAULT VALUES", "UPDATE public.audit_log SET action=action WHERE false", "DELETE FROM public.audit_log WHERE false", "TRUNCATE public.audit_log"]) {
      await assert.rejects(() => database.asUser(actor, (tx) => tx.exec(sql)),
        (error) => error.code === "42501", `App role can alter the audit log: ${sql}`);
    }
  }
  console.log("PASS direct SQL protection: DELETE/TRUNCATE denied for all ten business tables; audit INSERT/UPDATE/DELETE/TRUNCATE denied, for anon and authenticated roles");
}

async function verifySeedsAndDashboard(database) {
  const { db, asUser } = database;
  const seeds = await Promise.all(["seed.sql", "hr-demo-seed.sql"].map((name) => readFile(new URL(`../supabase/${name}`, import.meta.url), "utf8")));
  const counts = async () => (await db.query(`SELECT
    (SELECT count(*)::int FROM public.customer) AS customers,
    (SELECT count(*)::int FROM public.product) AS products,
    (SELECT count(*)::int FROM public.pricehist) AS prices,
    (SELECT count(*)::int FROM public.employee) AS employees,
    (SELECT count(*)::int FROM public.audit_log) AS audits`)).rows[0];
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [owner]);
  try {
    const before = await counts();
    for (const seed of seeds) await db.exec(seed);
    const first = await counts();
    assert.equal(first.customers, before.customers + 5);
    assert.equal(first.products, before.products + 5);
    assert.equal(first.prices, before.prices + 10);
    assert.equal(first.employees, before.employees + 5);
    for (const seed of seeds) await db.exec(seed);
    assert.deepEqual(await counts(), first, "Replaying seeds changed row or audit counts");
    const summary = async () => (await asUser(owner, (tx) => tx.query("SELECT public.erp_dashboard_summary() AS summary"))).rows[0].summary;
    const baseline = await summary();
    assert.equal(baseline.customers, first.customers);
    assert.equal(baseline.products, first.products);
    const totals = (await db.query(`SELECT count(*)::int AS sales,count(*) FILTER(WHERE balance>0)::int AS open_sales,
      sum(total)::text AS revenue,sum(paid)::text AS collected,sum(balance)::text AS balance
      FROM public.erp_report_sale_totals`)).rows[0];
    assert.deepEqual({ sales: baseline.sales, open_sales: baseline.openSales, revenue: baseline.revenue, collected: baseline.collected, balance: baseline.balance }, totals);
    await db.exec("INSERT INTO public.customer(custno,custname,address,payterm) VALUES('DASHQA','Dashboard reconciliation','Fixture address','COD')");
    assert.equal((await summary()).customers, baseline.customers + 1);
    await asUser(owner, (tx) => tx.query("SELECT public.soft_delete_customer('DASHQA')"));
    assert.equal((await summary()).customers, baseline.customers);
    console.log("PASS both demo seeds twice: 5 customers, 5 products, 10 prices, 5 employees; no duplicate audits; dashboard reconciles source totals and a persisted customer add/delete");
  } finally {
    await db.query("SELECT set_config('request.jwt.claim.sub','',false)");
  }
}

async function verifySearchPlans({ db }) {
  const measurements = [];
  for (const [table, field, term] of [["customer", "custname", "Office"], ["product", "description", "Keyboard"]]) {
    await db.exec(`ANALYZE public.${table}`);
    const indexes = (await db.query("SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename=$1 AND indexdef LIKE '%trgm%' ORDER BY indexname", [table])).rows;
    assert(indexes.length, `${table} has no trigram search index`);
    const sql = `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM public.${table} WHERE NOT is_deleted AND ${field} ILIKE '%${term}%'`;
    let before;
    const rollback = new Error("restore disposable search indexes");
    await assert.rejects(() => db.transaction(async (tx) => {
      for (const { indexname } of indexes) await tx.exec(`DROP INDEX public."${indexname.replaceAll('"', '""')}"`);
      before = (await tx.query(sql)).rows[0]["QUERY PLAN"][0];
      throw rollback;
    }), (error) => error === rollback);
    const after = (await db.query(sql)).rows[0]["QUERY PLAN"][0];
    const restored = (await db.query("SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename=$1 AND indexdef LIKE '%trgm%' ORDER BY indexname", [table])).rows;
    assert.deepEqual(restored, indexes);
    assert.equal(before.Plan["Actual Rows"], after.Plan["Actual Rows"]);
    measurements.push({ table, rows: after.Plan["Actual Rows"], before: { node: before.Plan["Node Type"], milliseconds: before["Execution Time"] },
      after: { node: after.Plan["Node Type"], milliseconds: after["Execution Time"] }, restoredIndexes: indexes.length });
  }
  console.log(`PASS measured search plans with/without trigram indexes on reference + demo data; no performance threshold inferred from this small dataset: ${JSON.stringify(measurements)}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--fixture" || ![...fixtures, "rights-matrix", "owner-bootstrap", "reference-import"].includes(args[1]))) {
    throw new Error(`Usage: node scripts/test-erp-domains.mjs [--fixture ${fixtures.join("|")}]`);
  }
  const selected = args.length ? ["rights-matrix", "owner-bootstrap", "reference-import"].includes(args[1]) ? [] : [args[1]] : fixtures;
  const database = await createDatabase();
  try {
    await database.db.exec("SET erp.test_runtime = 'in-memory-pglite';");
    if (!args.length || args[1] === "owner-bootstrap") await verifyOwnerBootstrap(database);
    let bootstrapped = false;
    const variables = { actor_id: owner, actor_uuid: owner, catalogue_admin_id: owner, catalogue_user_id: reader };
    for (const fixture of selected) {
      if (fixture !== "user-access-regression.sql" && !bootstrapped) {
        await bootstrapActors(database.db);
        bootstrapped = true;
      }
      let sql = await readFile(new URL(`../tests/${fixture}`, import.meta.url), "utf8");
      sql = sql.replace(/^\\echo 'PASS report SQL assertions; fixture transaction rolled back\.'\s*$/m, "");
      assert.match(sql, /\bBEGIN\s*;/i, `${fixture} must open a transaction`);
      assert.match(sql, /\bROLLBACK\s*;\s*$/i, `${fixture} must roll back`);
      // Only the known psql argument-check preamble is translated; fail on any
      // unsupported metacommand instead of silently skipping test statements.
      const begin = sql.search(/^BEGIN;/m);
      assert(begin >= 0);
      const preamble = sql.slice(0, begin).split(/\r?\n/);
      for (const line of preamble.filter((line) => /^\s*\\/.test(line))) {
        assert.match(line.trim(), /^\\(?:set ON_ERROR_STOP on|if (?::\{\?(?:disposable_reports_db|actor_uuid|actor_id)\}|:disposable_reports_db)|else|endif|quit 1|echo '.*')$/);
      }
      // Supply declared arguments only; keep every SQL safety check/assertion.
      sql = preamble.filter((line) => !/^\s*\\/.test(line)).join("\n") + "\n" + sql.slice(begin);
      sql = sql.replace(/:'([a-z_]+)'/g, (match, name) => {
        assert(name in variables, `Unknown fixture variable ${name}`);
        return `'${variables[name]}'`;
      });
      assert.doesNotMatch(sql, /^\s*\\/m, `Unsupported psql command in ${fixture}`);
      try {
        await database.db.exec(sql);
      } catch (error) {
        await database.db.exec("ROLLBACK;");
        throw new Error(`${fixture} [${error.code || "SQL"}]: ${error.message.slice(0, 500)}${error.where ? ` (${error.where.slice(0, 300)})` : ""}`);
      }
      const { rows } = await database.db.query("SELECT current_user AS role,auth.uid() AS actor");
      assert.deepEqual(rows, [{ role: "postgres", actor: null }], `${fixture} left role/JWT state behind`);
      console.log(`PASS ${fixture} (rolled back; role/JWT reset)`);
    }
    if (!args.length) await verifyWriteProtection(database);
    if (!args.length || args[1] === "reference-import") {
      if (!bootstrapped) { await bootstrapActors(database.db); bootstrapped = true; }
      await verifyReferenceImport(database);
    }
    if (!args.length) {
      await verifySeedsAndDashboard(database);
      await verifySearchPlans(database);
    }
    if (!args.length || args[1] === "rights-matrix") {
      if (!bootstrapped) await bootstrapActors(database.db);
      await verifyRightsMatrix(database);
    }
    console.log(JSON.stringify({ status: "passed", migrations: database.migrations.length, fixtures: selected,
      scope: "sequential disposable SQL; provider login, HTTP, email and concurrent transactions excluded" }, null, 2));
  } finally {
    await database.close();
  }
}

if (process.env.NODE_TEST_CONTEXT) {
  test("ERP domain SQL fixtures require one explicit database run", {
    skip: "Run scripts/test-erp-domains.mjs separately with PGLITE_MODULE configured.",
  }, () => {});
} else {
  main().catch((error) => {
    // Database error objects can contain SQL and row values; log bounded text only.
    console.error(`ERP domain check failed: ${error.message.slice(0, 900)}`);
    process.exitCode = 1;
  });
}
