import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { createDatabase } from "./erp-db.mjs";

const historicalCutoff = "20261210150000_add_department_job_active_indexes.sql";
const defaultRoot = new URL("../supabase/migrations/", import.meta.url);
const baselineNames = [
  "20261101000000_business_prerequisites.sql",
  "20261101001000_access_prerequisites.sql",
];

async function main() {
  const args = process.argv.slice(2);
  let migrationRoot = process.env.ERP_MIGRATIONS_DIR || defaultRoot;
  let through = historicalCutoff;
  for (let i = 0; i < args.length; i += 2) {
    if (!["--migrations", "--through"].includes(args[i]) || !args[i + 1]) {
      throw new Error("Usage: node scripts/test-erp-database.mjs [--migrations directory] [--through filename|all]");
    }
    if (args[i] === "--migrations") migrationRoot = args[i + 1];
    else through = args[i + 1] === "all" ? undefined : args[i + 1];
  }
  const root = migrationRoot instanceof URL ? migrationRoot : pathToFileURL(`${resolve(migrationRoot)}/`);
  const files = (await readdir(root)).filter((name) => /^\d{14}_.+\.sql$/.test(name)).sort();
  const expectedMigrations = through === undefined ? files : files.slice(0, files.indexOf(through) + 1);
  await assert.rejects(() => createDatabase({ migrationRoot, through: "00000000000000_missing.sql" }), /Unknown migration filename/);
  let checks = 0;
  const check = (name) => { checks++; console.log(`PASS ${name}`); };
  const database = await createDatabase({ migrationRoot, through });
  const { db, asUser, asService } = database;
  try {
    assert.deepEqual(database.migrations, expectedMigrations);
    assert(database.migrations.includes(historicalCutoff), "Historical cutoff must be reached");
    check("unchanged historical migrations execute in chronological order from an empty database");

    const tables = ["customer", "product", "pricehist", "employee", "department", "job", "products",
      "roles", "users", "user_rights", "audit_log", "product_prices", "employee_job_history",
      "sale", "sale_detail", "sale_payment"];
    for (const table of tables) {
      const { rows } = await db.query("select to_regclass($1)::text as name", [`public.${table}`]);
      assert.equal(rows[0].name, table, `Required table public.${table} is missing`);
    }
    check("all sixteen required baseline and downstream tables exist (no skipped missing-table checks)");

    for (const table of ["customer", "product", "pricehist", "employee", "department", "job", "products"]) {
      const { rows } = await db.query(`select count(*)::integer as count from public.${table}`);
      assert.equal(rows[0].count, 0, `Unexpected imported/demo rows in ${table}`);
    }
    check("migrations create schema without importing the reference samples");

    const { rows: extensions } = await db.query(`select n.nspname from pg_extension e
      join pg_namespace n on n.oid=e.extnamespace where e.extname='pg_trgm'`);
    assert.equal(extensions[0]?.nspname, "extensions");
    const { rows: indexes } = await db.query(`select indexname from pg_indexes where schemaname='public'
      and indexname in ('idx_customer_active_custname_trgm','idx_product_active_description_trgm',
        'idx_department_active_deptname','idx_job_active_jobdesc')`);
    assert.equal(indexes.length, 4);
    check("pg_trgm is real and the historical search indexes were created");

    const actor = "10000000-0000-4000-8000-000000000001";
    const other = "10000000-0000-4000-8000-000000000002";
    await db.query(`insert into auth.users(id,email,raw_user_meta_data) values
      ($1,'baseline-test@example.invalid','{"name":"Baseline test"}'),
      ($2,'other-test@example.invalid','{}')`, [actor, other]);
    const { rows: profiles } = await db.query("select role from public.users where id=$1", [actor]);
    assert.equal(profiles[0]?.role, "user");
    check("the original signup trigger creates the account profile");

    if (database.migrations.includes("20261210170000_identity_access.sql")) {
      // The disposable harness needs an enabled actor for protected catalogue checks.
      // This owner-only bootstrap creates no production credential or hosted user.
      await db.exec(`ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
        UPDATE public.users SET role='superadmin', account_status='active', approved_at=now(), approved_by=id,
          password_setup_required=false, password_setup_completed_at=now() WHERE id='${actor}';
        ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;`);
      check("disposable integration actor is enabled after the signup-state assertion");
    }

    await asService(async (tx) => {
      await tx.query("insert into public.customer(custno,custname,address,payterm) values ('B-C','Baseline buyer','Fixture address','COD')");
      await tx.query("insert into public.product(prodcode,description,unit) values ('B-P','Baseline item','box')");
      await tx.query(`insert into public.pricehist(prodcode,effdate,unitprice) values
        ('B-P','2020-01-01',12.50),('B-P','2021-01-01',15.00),('B-P','2099-01-01',99.00)`);
      await tx.query("insert into public.employee(empno,firstname,lastname,gender,birthdate,hiredate) values ('B-E','Test','Employee','F','1980-01-01','2020-01-01')");
      await tx.query("update public.users set empno='B-E' where id=$1", [actor]);
      await tx.query("insert into public.department(deptcode,deptname) values ('B-D','Baseline department')");
      await tx.query("insert into public.job(jobcode,jobtitle) values ('B-J','Baseline job')");
      await tx.query("insert into public.products(id,current_price) values ('30000000-0000-4000-8000-000000000001',7.25)");
      await tx.query(`insert into public.user_rights(user_id,right_code) values
        ($1,'customers.view'),($1,'customers.add'),($1,'products.view'),($1,'products.add'),($1,'products.price.add')`, [actor]);
    }, actor);

    const rejectCode = (operation, code) => assert.rejects(operation, (error) => error.code === code);
    await rejectCode(() => asService((tx) => tx.query(
      "insert into public.customer(custno,custname,address,payterm) values ('B-C','Duplicate','Fixture address','COD')"), actor), "23505");
    await rejectCode(() => asService((tx) => tx.query(
      "insert into public.pricehist(prodcode,effdate,unitprice) values ('missing','2020-01-01',10)"), actor), "23503");
    await rejectCode(() => asService((tx) => tx.query(
      "insert into public.pricehist(prodcode,effdate,unitprice) values ('B-P','2022-01-01',-1)"), actor), "23514");
    await rejectCode(() => asService((tx) => tx.query(
      "update public.users set empno='missing' where id=$1", [actor]), actor), "23503");
    check("real PK, product-price FK, price constraint and account-employee FK reject invalid writes");

    const { rows: price } = await asService((tx) => tx.query(
      "select unitprice::text from public.get_product_price_as_of('B-P','2020-06-01')"), actor);
    assert.equal(price[0]?.unitprice, "12.50");
    check("the historical as-of-price function reads the versioned product/price schema");

    const { rows: titles } = await db.query("select jobtitle,jobdesc from public.job where jobcode='B-J'");
    assert.deepEqual(titles, [{ jobtitle: "Baseline job", jobdesc: "Baseline job" }]);
    await asService((tx) => tx.query("update public.job set jobtitle='Updated baseline job' where jobcode='B-J'"), actor);
    const { rows: updatedTitles } = await db.query("select jobdesc from public.job where jobcode='B-J'");
    assert.equal(updatedTitles[0]?.jobdesc, "Updated baseline job");
    check("the legacy jobdesc alias follows jobtitle changes without stale duplicate data");

    const { rows: actorContext } = await asUser(actor, (tx) => tx.query(
      "select current_user as role, auth.uid()::text as id, auth.jwt()->>'extra' as extra"),
    { sub: other, role: "service_role", extra: "retained" });
    assert.deepEqual(actorContext, [{ role: "authenticated", id: actor, extra: "retained" }]);
    const { rows: anonContext } = await asUser(null, (tx) => tx.query("select current_user as role, auth.uid() as id"));
    assert.deepEqual(anonContext, [{ role: "anon", id: null }]);
    check("role/JWT helpers use the requested identity and cannot be overridden by extra claims");

    await assert.rejects(() => asService(async (tx) => {
      await tx.query("update public.customer set custname='Must roll back' where custno='B-C'");
      throw new Error("rollback-check");
    }, actor), /rollback-check/);
    const { rows: rollbackRows } = await db.query("select custname from public.customer where custno='B-C'");
    assert.equal(rollbackRows[0].custname, "Baseline buyer");
    const { rows: resetContext } = await db.query("select current_user as role, auth.uid() as id");
    assert.deepEqual(resetContext, [{ role: "postgres", id: null }]);
    check("failed request rolls back data and resets role/JWT state");

    await rejectCode(() => asUser(null, (tx) => tx.query("select * from auth.users")), "42501");
    if (database.migrations.includes("20261210172200_catalogue_api_privileges.sql")) {
      await rejectCode(() => asUser(null, (tx) => tx.query("select * from public.customer")), "42501");
    } else {
      const { rows } = await asUser(null, (tx) => tx.query("select * from public.customer"));
      assert.equal(rows.length, 0);
    }
    check("platform auth and business tables deny anonymous data at the selected migration cutoff");

    const snapshotSql = `select
      (select jsonb_agg(to_jsonb(c)) from public.customer c) as customers,
      (select jsonb_agg(to_jsonb(p)) from public.product p) as products,
      (select jsonb_agg(to_jsonb(p)) from public.pricehist p) as prices,
      (select jsonb_agg(to_jsonb(e)) from public.employee e) as employees,
      (select jsonb_agg(to_jsonb(d)) from public.department d) as departments,
      (select jsonb_agg(to_jsonb(j)) from public.job j) as jobs,
      (select jsonb_agg(to_jsonb(p)) from public.products p) as legacy_products,
      (select jsonb_agg(to_jsonb(u)) from public.users u) as accounts,
      (select jsonb_agg(to_jsonb(r)) from public.roles r) as roles,
      (select jsonb_agg(to_jsonb(r)) from public.user_rights r) as rights,
      pg_get_viewdef('public.employee_active'::regclass) as employee_view`;
    const before = await db.query(snapshotSql);
    for (const name of baselineNames) await db.exec(await readFile(new URL(name, root), "utf8"));
    const after = await db.query(snapshotSql);
    assert.deepEqual(after.rows, before.rows);
    check("replaying only the new prerequisite migrations preserves fixture rows and the later employee view");

    const { rows: version } = await db.query("select current_setting('server_version') as postgres");
    console.log(JSON.stringify({ status: "passed", checks, postgres: version[0].postgres,
      migrations: database.migrations, scope: "schema rebuild and sequential SQL checks; no hosted, HTTP or concurrency proof" }, null, 2));
  } finally {
    await database.close();
  }
}

if (process.env.NODE_TEST_CONTEXT) {
  test("ERP database suite requires an explicit single-instance run", {
    skip: "Run node --max-old-space-size=256 --wasm-num-compilation-tasks=1 --liftoff-only scripts/test-erp-database.mjs separately.",
  }, () => {});
} else {
  main().catch((error) => {
    // PostgreSQL errors may include complete SQL/row contents. Do not dump the object.
    console.error(`ERP database check failed [${error.code || "CHECK"}]: ${error.message.slice(0, 400)}`);
    process.exitCode = 1;
  });
}
