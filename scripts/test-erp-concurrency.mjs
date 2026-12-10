import assert from "node:assert/strict";
import { spawn, execFile as execFileCallback } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { promisify } from "node:util";

// Explicit opt-in only. Never accepts a host, URL, credential, existing cluster
// or database. PG17 binaries must include share/extension/pg_trgm and lib/.
// node scripts/test-erp-concurrency.mjs --pg-bin C:/portable/pgsql/bin
const execFile = promisify(execFileCallback);
const actor = "f0200000-0000-4000-8000-000000000003";
const ownerA = "f0200000-0000-4000-8000-000000000001";
const ownerB = "f0200000-0000-4000-8000-000000000002";
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const json = (value) => `${quote(JSON.stringify(value))}::jsonb`;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const execName = (name) => process.platform === "win32" ? `${name}.exe` : name;
const claims = `SELECT set_config('request.jwt.claim.sub','${actor}',true),
  set_config('request.jwt.claim.role','authenticated',true),
  set_config('request.jwt.claims','{"sub":"${actor}","role":"authenticated"}',true);`;

// This platform fixture exists only inside the fresh local cluster. The
// migration connection reconnects after demotion: no SET ROLE superuser escape.
const platformFixture = `
  CREATE ROLE supabase_auth_admin NOLOGIN NOSUPERUSER NOBYPASSRLS;
  CREATE TABLE public.profiles(id uuid PRIMARY KEY REFERENCES auth.users(id),name text);
  CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
  BEGIN INSERT INTO public.profiles(id,name) VALUES(NEW.id,NEW.raw_user_meta_data->>'name'); RETURN NEW; END $$;
  CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
  ALTER TABLE public.profiles OWNER TO supabase_auth_admin;
  ALTER FUNCTION public.handle_new_user() OWNER TO supabase_auth_admin;
  ALTER TABLE auth.users OWNER TO supabase_auth_admin;
  ALTER SCHEMA auth OWNER TO supabase_auth_admin;
  GRANT USAGE ON SCHEMA auth TO postgres;
  GRANT SELECT,INSERT,UPDATE,DELETE,REFERENCES,TRIGGER ON auth.users TO postgres;
  GRANT SELECT ON public.profiles TO postgres;
  -- Auth RLS is platform-specific. Permit only this synthetic fixture user;
  -- real migrations must still respect the platform's object ownership.
  CREATE POLICY concurrency_fixture_auth ON auth.users FOR ALL TO postgres USING(true) WITH CHECK(true);
  GRANT anon,authenticated,service_role TO postgres;
  INSERT INTO auth.users(id,email,encrypted_password,raw_user_meta_data) VALUES
    ('f0200000-0000-4000-8000-000000000004','legacy-signup@example.invalid',
      'synthetic-opaque-password-preservation-fixture','{"name":"Existing legacy identity"}');
  ALTER ROLE postgres NOSUPERUSER NOBYPASSRLS;
`;

const legacySnapshot = `SELECT jsonb_build_object('functionOid',p.oid,'functionHash',md5(pg_get_functiondef(p.oid)),
  'functionOwner',pg_get_userbyid(p.proowner),'functionAcl',p.proacl::text,'triggerOid',t.oid,
  'triggerHash',md5(pg_get_triggerdef(t.oid,true)),'triggerEnabled',t.tgenabled,'triggerFunctionOid',t.tgfoid,
  'authOwner',pg_get_userbyid(c.relowner),'authSchemaOwner',pg_get_userbyid(n.nspowner))
  FROM pg_proc p JOIN pg_trigger t ON t.tgfoid=p.oid JOIN pg_class c ON c.oid=t.tgrelid
  JOIN pg_namespace n ON n.oid=c.relnamespace WHERE p.oid='public.handle_new_user()'::regprocedure
    AND t.tgrelid='auth.users'::regclass AND t.tgname='on_auth_user_created';`;

const existingAuthSnapshot = `SELECT jsonb_build_object('id',id,'rowHash',md5(to_jsonb(a)::text),
  'passwordPresent',encrypted_password IS NOT NULL AND encrypted_password<>'') FROM auth.users a
  WHERE id='f0200000-0000-4000-8000-000000000004';`;

async function platformBefore(client) {
  const context = await client.value(`SELECT jsonb_build_object('sessionUser',session_user,'currentUser',current_user,
    'isSuperuser',r.rolsuper,'gucIsSuperuser',current_setting('is_superuser'),'bypassRls',r.rolbypassrls,
    'memberOfAuthOwner',pg_has_role(current_user,'supabase_auth_admin','MEMBER'),
    'authPrivileges',(SELECT jsonb_object_agg(p,has_table_privilege(current_user,'auth.users',p))
      FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','REFERENCES','TRIGGER']) p))
    FROM pg_roles r WHERE rolname=current_user;`);
  assert.deepEqual(context, { sessionUser: "postgres", currentUser: "postgres", isSuperuser: false,
    gucIsSuperuser: "off", bypassRls: false, memberOfAuthOwner: false,
    authPrivileges: { SELECT: true, INSERT: true, UPDATE: true, DELETE: true, REFERENCES: true, TRIGGER: true } });
  const before = await client.value(legacySnapshot);
  assert.equal(before.authOwner, "supabase_auth_admin");
  assert.equal(before.authSchemaOwner, "supabase_auth_admin");
  assert.equal(before.functionOwner, "supabase_auth_admin");
  const denied = await client.query("ALTER TRIGGER on_auth_user_created ON auth.users RENAME TO forbidden_owner_rename;");
  assert.equal(denied.code, "42501", "The migrated role must actually lack Auth table ownership");
  const existingAuthBefore = await client.value(existingAuthSnapshot);
  assert.equal(existingAuthBefore.passwordPresent, true);
  console.log("PASS platform ownership precondition: real NOSUPERUSER/NOBYPASSRLS postgres; legacy trigger rename denied42501");
  return { context, before, existingAuthBefore, forbiddenRenameSqlstate: denied.code };
}

async function platformAfter(client, platform) {
  platform.after = await client.value(legacySnapshot);
  assert.deepEqual(platform.after, platform.before, "Legacy Auth function/trigger identity, definition or grants changed");
  platform.existingAuthAfter = await client.value(existingAuthSnapshot);
  assert.deepEqual(platform.existingAuthAfter, platform.existingAuthBefore, "Existing Auth row or encrypted_password changed");
  const triggers = await client.value(`SELECT jsonb_build_object('erpTrigger',count(*)=1,'erpFunction',bool_and(p.proname='erp_handle_new_user'),
    'erpOwner',bool_and(pg_get_userbyid(p.proowner)='postgres')) FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE t.tgrelid='auth.users'::regclass AND t.tgname='erp_on_auth_user_created' AND t.tgenabled='O';`);
  assert.deepEqual(triggers, { erpTrigger: true, erpFunction: true, erpOwner: true });
  await client.ok(`INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
    ('f0200000-0000-4000-8000-000000000005','new-signup@example.invalid',
      '{"name":" New pending identity ","role":"superadmin","account_status":"active"}');`);
  platform.signup = await client.value(`SELECT jsonb_build_object('role',u.role,'status',u.account_status,
    'setupRequired',u.password_setup_required,'approved',u.approved_at IS NOT NULL,
    'name',u.name,'legacyProfile',EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=u.id),
    'modules',(SELECT count(*) FROM public.user_modules WHERE user_id=u.id),
    'modulesDisabled',(SELECT bool_and(NOT enabled) FROM public.user_modules WHERE user_id=u.id))
    FROM public.users u WHERE id='f0200000-0000-4000-8000-000000000005';`);
  assert.deepEqual(platform.signup, { role: "user", status: "pending", setupRequired: true, approved: false,
    name: "New pending identity", legacyProfile: true, modules: 5, modulesDisabled: true });
  platform.backfill = await client.value(`SELECT jsonb_build_object('role',u.role,'status',u.account_status,
    'setupRequired',u.password_setup_required,'legacyProfile',EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=u.id))
    FROM public.users u WHERE id='f0200000-0000-4000-8000-000000000004';`);
  assert.deepEqual(platform.backfill, { role: "user", status: "pending", setupRequired: true, legacyProfile: true });
  platform.triggers = triggers;
  platform.status = "passed";
  console.log("PASS platform ownership upgrade: legacy OIDs/definitions/grants preserved; separate ERP trigger provisions pending User and keeps legacy signup");
}

// psql's machine marker carries the SQLSTATE even after a failed statement.
// Exactly one statement per query makes errors impossible to mask with later SQL.
function connection(binary, env) {
  const child = spawn(binary, ["-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=off", "-v", "VERBOSITY=terse"],
    { env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let current;
  let failure;
  child.stderr.on("data", (chunk) => { if (current) current.error = (current.error + chunk).slice(-1000); });
  const abort = (error) => { failure = error; if (current) { clearTimeout(current.timer); current.reject(error); current = null; } };
  child.on("error", abort);
  child.on("exit", (code) => abort(new Error(`psql exited (${code})`)));
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    if (!current) return;
    if (!line.startsWith(current.marker)) { if (line.trim()) current.rows.push(line); return; }
    const pending = current;
    current = null;
    clearTimeout(pending.timer);
    const code = line.slice(pending.marker.length).trim();
    pending.resolve({ code, rows: pending.rows, error: pending.error });
  });
  return {
    pid: child.pid,
    query(sql) {
      assert(!current, "A psql connection already has a pending statement");
      if (failure) return Promise.reject(failure);
      return new Promise((resolveQuery, reject) => {
        const marker = `ERP_${randomUUID().replaceAll("-", "")}_`;
        current = { marker, rows: [], error: "", resolve: resolveQuery, reject,
          timer: setTimeout(() => { abort(new Error("psql statement exceeded 15s client deadline")); child.kill(); }, 15_000) };
        child.stdin.write(`${sql.trim()}\n\\echo ${marker} :SQLSTATE\n`);
      });
    },
    async ok(sql) {
      const result = await this.query(sql);
      assert.equal(result.code, "00000", `Statement failed [${result.code}]: ${result.error.slice(0, 400)}`);
      return result.rows;
    },
    async value(sql) {
      const rows = await this.ok(sql);
      assert.equal(rows.length, 1, "Expected one JSON value");
      return JSON.parse(rows[0]);
    },
    async close() {
      if (child.exitCode !== null || child.killed) { lines.close(); return; }
      await this.query("ROLLBACK;").catch(() => {});
      await new Promise((done) => {
        const timer = setTimeout(() => { child.kill(); done(); }, 2000);
        child.once("exit", () => { clearTimeout(timer); done(); });
        child.stdin.end("\\q\n");
      });
      lines.close();
    },
  };
}

async function begin(client) {
  await client.ok("BEGIN ISOLATION LEVEL READ COMMITTED;");
  await client.ok("SET LOCAL lock_timeout='5s';");
  await client.ok("SET LOCAL statement_timeout='8s';");
  await client.ok("SET LOCAL idle_in_transaction_session_timeout='15s';");
  await client.ok(claims);
  await client.ok("SET LOCAL ROLE authenticated;");
}

// Observe the actual lock wait, not elapsed wall time. Only A and B connect;
// A temporarily resets its role to observe B while retaining its transaction.
async function overlap(a, aPid, bPid, label) {
  await a.ok("RESET ROLE;");
  await a.ok(`DO $barrier$
    DECLARE deadline timestamptz:=clock_timestamp()+interval '3 seconds';
    BEGIN LOOP
      PERFORM pg_stat_clear_snapshot();
      EXIT WHEN EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=${bPid}
        AND state='active' AND wait_event_type='Lock' AND ${aPid}=ANY(pg_blocking_pids(pid)));
      IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'Competing statement did not block on holder' USING ERRCODE='57014'; END IF;
    END LOOP; END $barrier$;`);
  const observed = await a.value(`SELECT jsonb_build_object(
    'holderPid',pg_backend_pid(),'contenderPid',s.pid,'waitType',s.wait_event_type,'waitEvent',s.wait_event,
    'blockingPids',pg_blocking_pids(s.pid),'holderTransaction',pg_current_xact_id()::text,
    'contenderTransaction',s.backend_xid::text,'contenderState',s.state,
    'overlap',s.xact_start<=clock_timestamp() AND s.query_start<=clock_timestamp(),
    'connections',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend'),
    'observedAt',clock_timestamp()) FROM pg_stat_activity s WHERE s.pid=${bPid};`);
  assert.equal(observed.holderPid, aPid);
  assert.equal(observed.contenderPid, bPid);
  assert.notEqual(aPid, bPid);
  assert.equal(observed.connections, 2);
  assert.equal(observed.waitType, "Lock");
  assert(observed.blockingPids.includes(aPid));
  assert.equal(observed.contenderState, "active");
  assert.equal(observed.overlap, true);
  console.log(`OVERLAP ${label}: backend ${bPid} waits on ${aPid} (${observed.waitEvent})`);
  return observed;
}

async function race(a, b, pids, label, firstSql, secondSql, expectedCode) {
  await begin(a);
  await begin(b);
  const first = await a.query(firstSql);
  assert.equal(first.code, "00000", `${label} holder failed: ${first.error}`);
  const pending = b.query(secondSql);
  // Attach a rejection handler immediately, including if observation fails.
  pending.catch(() => {});
  try {
    const blocked = await overlap(a, pids[0], pids[1], label);
    await a.ok("COMMIT;");
    const contender = await pending;
    assert.equal(contender.code, expectedCode, `${label} contender: ${contender.error}`);
    await b.ok(expectedCode === "00000" ? "COMMIT;" : "ROLLBACK;");
    console.log(`PASS ${label}: first committed; contender ${expectedCode}`);
    return { name: label, blocked, holderSqlstate: first.code, contenderSqlstate: contender.code,
      firstResult: first.rows.length ? JSON.parse(first.rows[0]) : null,
      secondResult: contender.rows.length ? JSON.parse(contender.rows[0]) : null };
  } finally {
    await a.ok("ROLLBACK;");
    await pending.catch(() => {});
    await b.ok("ROLLBACK;");
  }
}

async function fixtures(a) {
  // Same owner-only synthetic identity setup as test-erp-domains.mjs, in a
  // newly initialized cluster. The guards stay enabled throughout every race.
  await a.ok(`INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
    ('${ownerA}','concurrency-owner-a@example.invalid','{"name":"Synthetic owner A"}'),
    ('${ownerB}','concurrency-owner-b@example.invalid','{"name":"Synthetic owner B"}'),
    ('${actor}','concurrency-actor@example.invalid','{"name":"Synthetic race actor"}');`);
  await a.ok("ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;");
  await a.ok(`UPDATE public.users SET role='superadmin',account_status='active',approved_at=now(),approved_by=id,
    password_setup_required=false,password_setup_completed_at=now(),
    separation_date=CASE WHEN id='${actor}' THEN CURRENT_DATE+10 END
    WHERE id IN('${ownerA}','${ownerB}','${actor}');`);
  await a.ok("ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;");
  await a.ok("BEGIN;");
  await a.ok(claims);
  await a.ok("INSERT INTO public.customer(custno,custname,address,payterm) VALUES('CQ-C','Concurrency buyer','Fixture address','COD'),('CQ-C2','Independent sequence buyer','Fixture address','COD');");
  await a.ok("INSERT INTO public.product(prodcode,description,unit) VALUES('CQ-P','Concurrency item','piece'),('CQ-H','Concurrency dated price','piece');");
  await a.ok("INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES('CQ-P',DATE '2020-01-01',100);");
  await a.ok(`INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate)
    VALUES('CQ-E','Synthetic','Salesperson','F','1980-01-01','2000-01-01'),
      ('CQ-H','Synthetic','History','F','1980-01-01','2000-01-01'),
      ('CQ-E2','Synthetic','Independent salesperson','F','1980-01-01','2000-01-01');`);
  await a.ok("INSERT INTO public.department(deptcode,deptname) VALUES('CQD','Concurrency department');");
  await a.ok("INSERT INTO public.job(jobcode,jobtitle) VALUES('CQJ','Concurrency job');");
  await a.ok("COMMIT;");
  const saleIds = [];
  for (let i = 0; i < 4; i++) {
    await begin(a);
    const result = await a.value(`SELECT public.erp_create_sale(${json({ customerCode: "CQ-C", salespersonId: "CQ-E", saleDate: "2020-01-02" })});`);
    saleIds.push(result.sale.id);
    if (i < 2) await a.ok(`SELECT public.erp_mutate_sale_detail(${quote(result.sale.id)},NULL,'add',${json({ productCode: "CQ-P", quantity: "1" })});`);
    if (i === 3) {
      await a.ok(`SELECT public.erp_mutate_sale_detail(${quote(result.sale.id)},NULL,'add',${json({ productCode: "CQ-P", quantity: "1" })});`);
      await a.ok("RESET ROLE;");
      const detail = await a.value(`SELECT to_jsonb(id::text) FROM public.sale_detail WHERE saleno=${quote(result.sale.id)};`);
      await a.ok("SET LOCAL ROLE authenticated;");
      await a.ok(`SELECT public.erp_mutate_sale_detail(${quote(result.sale.id)},${quote(detail)},'delete','{}');`);
    }
    await a.ok("COMMIT;");
  }
  return saleIds;
}

async function checks(a, b, pids) {
  const [paymentSale, replaySale, deleteSale, restoreSale] = await fixtures(a);
  const results = [];
  const payment = (sale, amount, request) => `SELECT public.erp_record_sale_payment(${quote(sale)},${json({
    paymentDate: "2020-01-02", amount, method: "cash", requestId: request,
  })});`;
  const totals = (sale) => a.value(`SELECT jsonb_build_object('total',total::text,'paid',paid::text,'balance',balance::text,
    'payments',(SELECT count(*) FROM public.sale_payment WHERE saleno=${quote(sale)})) FROM public.erp_sale_totals(${quote(sale)});`);
  results.push(await race(a, b, pids, "competing payments cannot overpay", payment(paymentSale, "60", randomUUID()),
    payment(paymentSale, "60", randomUUID()), "23514"));
  assert.deepEqual(await totals(paymentSale), { total: "100.00", paid: "60.00", balance: "40.00", payments: 1 });
  results.at(-1).invariant = "one payment, paid60.00, balance40.00";
  const request = randomUUID();
  results.push(await race(a, b, pids, "simultaneous payment retry reuses one receipt", payment(replaySale, "100", request),
    payment(replaySale, "100", request), "00000"));
  assert.equal(results.at(-1).firstResult.receiptNumber, results.at(-1).secondResult.receiptNumber);
  assert.equal(results.at(-1).secondResult.replayed, true);
  assert.deepEqual(await totals(replaySale), { total: "100.00", paid: "100.00", balance: "0.00", payments: 1 });
  results.at(-1).invariant = "one receipt, one payment, balance0.00";

  // Actor has a future separation date, so remains authorized but is excluded
  // from the permanent-owner invariant. Neither race edits its own actor.
  results.push(await race(a, b, pids, "competing last permanent Superadmin changes",
    `SELECT public.erp_update_user('${ownerA}','{"expectedVersion":0,"account_status":"blocked"}');`,
    `SELECT public.erp_update_user('${ownerB}','{"expectedVersion":0,"role":"user"}');`, "23514"));
  await a.ok(`SELECT set_config('request.jwt.claim.sub','${actor}',false);`);
  assert.deepEqual(await a.value(`SELECT jsonb_build_object(
    'permanent',(SELECT count(*) FROM public.users WHERE role='superadmin' AND account_status='active'
      AND NOT is_deleted AND NOT password_setup_required AND separation_date IS NULL),
    'holderBlocked',(SELECT account_status='blocked' AND access_version=1 FROM public.users WHERE id='${ownerA}'),
    'contenderUnchanged',(SELECT role='superadmin' AND account_status='active' AND access_version=0 FROM public.users WHERE id='${ownerB}'),
    'actorAuthorized',public.erp_has_right('users.manage'));`),
  { permanent: 1, holderBlocked: true, contenderUnchanged: true, actorAuthorized: true });
  results.at(-1).invariant = "one permanent active owner; losing target/version unchanged; common actor remains authorized";

  const add = (sale) => `SELECT public.erp_mutate_sale_detail(${quote(sale)},NULL,'add',${json({ productCode: "CQ-P", quantity: "1" })});`;
  results.push(await race(a, b, pids, "parent deletion blocks concurrent child creation",
    `SELECT public.erp_sale_lifecycle(${quote(deleteSale)},false);`, add(deleteSale), "P0002"));
  assert.deepEqual(await a.value(`SELECT jsonb_build_object('deleted',s.is_deleted,'details',
    (SELECT count(*) FROM public.sale_detail WHERE saleno=s.saleno)) FROM public.sale s WHERE saleno=${quote(deleteSale)};`),
  { deleted: true, details: 0 });
  const detail = await a.value(`SELECT to_jsonb(id::text) FROM public.sale_detail WHERE saleno=${quote(restoreSale)};`);
  results.push(await race(a, b, pids, "child restoration blocks concurrent parent deletion",
    `SELECT public.erp_mutate_sale_detail(${quote(restoreSale)},${quote(detail)},'restore','{}');`,
    `SELECT public.erp_sale_lifecycle(${quote(restoreSale)},false);`, "23514"));
  assert.deepEqual(await a.value(`SELECT jsonb_build_object('parentActive',NOT s.is_deleted,'childActive',NOT d.is_deleted)
    FROM public.sale s JOIN public.sale_detail d USING(saleno) WHERE s.saleno=${quote(restoreSale)};`),
  { parentActive: true, childActive: true });
  results.at(-2).invariant = "deleted parent has no child rows";
  results.at(-1).invariant = "restored active child retains active parent";

  const history = (salary) => `SELECT public.save_employee_history('CQ-H',NULL,${json({ effectiveDate: "2020-01-02",
    jobCode: "CQJ", departmentCode: "CQD", action: "initial", salary })});`;
  results.push(await race(a, b, pids, "duplicate employee effective-date history", history("10.00"), history("20.00"), "23505"));
  assert.deepEqual(await a.value(`SELECT jsonb_build_object('rows',count(*),'salary',min(salary)::text)
    FROM public.jobhistory WHERE empno='CQ-H' AND effdate=DATE '2020-01-02' AND NOT is_deleted;`), { rows: 1, salary: "10.00" });
  results.at(-1).invariant = "one active employee/date, original10.00 retained";
  const price = (amount) => `SELECT public.erp_catalogue_price_write('add','CQ-H',NULL,${quote(amount)},'2020-01-02');`;
  results.push(await race(a, b, pids, "duplicate product effective-date history", price("10.00"), price("20.00"), "23505"));
  assert.deepEqual(await a.value(`SELECT jsonb_build_object('rows',count(*),'price',min(unitprice)::text)
    FROM public.pricehist WHERE prodcode='CQ-H' AND effdate=DATE '2020-01-02' AND NOT is_deleted;`), { rows: 1, price: "10.00" });
  results.at(-1).invariant = "one active product/date, original10.00 retained";

  // Independent masters avoid serializing this case on a shared customer or
  // employee. Both sales allocate numbers before either transaction commits.
  await begin(a);
  await begin(b);
  const created = await Promise.all([
    a.value(`SELECT public.erp_create_sale(${json({ customerCode: "CQ-C", salespersonId: "CQ-E", saleDate: "2020-01-02" })});`),
    b.value(`SELECT public.erp_create_sale(${json({ customerCode: "CQ-C2", salespersonId: "CQ-E2", saleDate: "2020-01-02" })});`),
  ]);
  const numbers = created.map((row) => row.sale.id);
  assert(numbers.every((number) => /^S\d{6,}$/.test(number)));
  assert.notEqual(numbers[0], numbers[1]);
  await a.ok("RESET ROLE;");
  const open = await a.value(`SELECT jsonb_build_object('holderPid',pg_backend_pid(),'holderTransaction',pg_current_xact_id()::text,
    'contenderPid',pid,'contenderTransaction',backend_xid::text,'contenderState',state,
    'connections',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend'),
    'ownUncommittedSale',(SELECT count(*) FROM public.sale WHERE saleno IN(${numbers.map(quote).join(",")})))
    FROM pg_stat_activity WHERE pid=${pids[1]};`);
  assert.equal(open.connections, 2);
  assert.equal(open.contenderState, "idle in transaction");
  assert(open.contenderTransaction);
  assert.notEqual(open.holderTransaction, open.contenderTransaction);
  assert.equal(open.ownUncommittedSale, 1, "Other connection's sale must still be uncommitted");
  await Promise.all([a.ok("COMMIT;"), b.ok("COMMIT;")]);
  assert.equal(await a.value(`SELECT to_jsonb(count(*)) FROM public.sale WHERE saleno IN(${numbers.map(quote).join(",")});`), 2);
  results.push({ name: "parallel sale creation allocates distinct numbers", overlap: open, numbers,
    invariant: "two independent uncommitted transactions allocated distinct sale numbers; both persisted once" });
  console.log(`PASS parallel sale creation: ${numbers.join(", ")} allocated before either commit`);
  return results;
}

async function main() {
  const args = process.argv.slice(2);
  assert(args.length === 0 || args.length === 2 && args[0] === "--pg-bin", "Usage: node scripts/test-erp-concurrency.mjs --pg-bin <PostgreSQL17 bin directory>");
  const bin = args[1] || process.env.ERP_POSTGRES_BIN;
  assert(bin, "Supply --pg-bin or ERP_POSTGRES_BIN; this harness installs nothing");
  const programs = Object.fromEntries(["postgres", "initdb", "pg_ctl", "psql"].map((name) => [name, resolve(bin, execName(name))]));
  for (const path of Object.values(programs)) await access(path);
  const base = resolve(process.env.LOCALAPPDATA || "C:/Users/nekoc/AppData/Local", "Temp/opencode/hope-erp-concurrency");
  await mkdir(base, { recursive: true });
  const output = await mkdtemp(join(base, "run-"));
  const data = join(output, "data");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  const run = (program, argv, timeout = 30_000) => execFile(program, argv, { env, timeout, windowsHide: true, maxBuffer: 1024 * 1024 });
  const report = { status: "in-progress", scope: "local disposable PostgreSQL, two real connections, synthetic identities; no HTTP/provider/hosted proof",
    output, pids: [], migrations: [], results: [], cleanup: {} };
  let a, b;
  let starting = false;
  try {
    report.binaryVersion = (await run(programs.postgres, ["--version"])).stdout.trim();
    assert.match(report.binaryVersion, /PostgreSQL\) 17\./, "Use PostgreSQL17 to match the target major version");
    console.log(`START ${report.binaryVersion}: ${output}`);
    // PostgreSQL's bootstrap role (OID10) must remain a superuser. A separate
    // cluster admin lets the real postgres login be demoted and reconnected.
    await run(programs.initdb, ["-D", data, "-U", "erp_cluster_admin", "-A", "trust", "--no-locale", "--encoding=UTF8", "--no-sync"]);
    const portProbe = createServer();
    await new Promise((ready, reject) => { portProbe.once("error", reject); portProbe.listen(0, "127.0.0.1", ready); });
    const port = portProbe.address().port;
    await new Promise((closed) => portProbe.close(closed));
    report.port = port;
    starting = true;
    await run(programs.pg_ctl, ["start", "-D", data, "-l", join(output, "postgres.log"), "-w", "-t", "20", "-o",
      `-h 127.0.0.1 -p ${port} -c shared_buffers=16MB -c max_connections=8 -c work_mem=1MB -c jit=off -c max_parallel_workers=0`]);
    console.log(`STARTED loopback cluster on port ${port}`);
    Object.assign(env, { PGHOST: "127.0.0.1", PGPORT: String(port), PGUSER: "erp_cluster_admin", PGDATABASE: "postgres",
      PGPASSFILE: join(output, "no-password-file"), PGCONNECT_TIMEOUT: "3", PGCLIENTENCODING: "UTF8", PGTZ: "UTC" });
    const guard = await run(programs.psql, ["-X", "-w", "-qAt", "-c", "SHOW data_directory"]);
    assert.equal(resolve(guard.stdout.trim()), resolve(data), "Refuse any other local cluster");
    await run(programs.psql, ["-X", "-w", "-q", "-v", "ON_ERROR_STOP=1", "-c",
      "CREATE ROLE postgres LOGIN SUPERUSER CREATEDB CREATEROLE; ALTER DATABASE postgres OWNER TO postgres;"]);
    env.PGUSER = "postgres";
    // Reuse the real platform bootstrap without importing/starting PGlite.
    const source = await readFile(new URL("./erp-db.mjs", import.meta.url), "utf8");
    const bootstrap = source.match(/const bootstrap = `([\s\S]*?)`;/)?.[1];
    assert(bootstrap && !bootstrap.includes("${"), "The platform bootstrap must remain a literal SQL template");
    const platformSetup = join(output, "platform.sql");
    await writeFile(platformSetup, `${bootstrap}\n${platformFixture}`);
    await run(programs.psql, ["-X", "-w", "-q", "-v", "ON_ERROR_STOP=1", "-f", platformSetup]);
    a = connection(programs.psql, { ...env, PGAPPNAME: "hope-erp-platform-preflight" });
    report.platform = await platformBefore(a);
    await a.close();
    a = undefined;
    const root = new URL("../supabase/migrations/", import.meta.url);
    const names = (await readdir(root)).filter((name) => /^\d{14}_.+\.sql$/.test(name)).sort();
    let sql = "SET statement_timeout='30s';\n";
    for (const name of names) {
      const bytes = await readFile(new URL(name, root));
      report.migrations.push({ name, sha256: hash(bytes) });
      sql += `\n-- ${name}\n${bytes.toString("utf8")}\n`;
    }
    const setup = join(output, "setup.sql");
    await writeFile(setup, sql);
    await run(programs.psql, ["-X", "-w", "-q", "-v", "ON_ERROR_STOP=1", "-f", setup]);
    console.log(`MIGRATED ${report.migrations.length} unchanged sources`);
    a = connection(programs.psql, { ...env, PGAPPNAME: "hope-erp-concurrency-a" });
    b = connection(programs.psql, { ...env, PGAPPNAME: "hope-erp-concurrency-b" });
    report.pids = await Promise.all([a.value("SELECT to_jsonb(pg_backend_pid());"), b.value("SELECT to_jsonb(pg_backend_pid());")]);
    assert.notEqual(...report.pids);
    console.log(`CONNECTED backend PIDs ${report.pids.join(", ")}`);
    report.server = await a.value("SELECT jsonb_build_object('version',current_setting('server_version'),'sharedBuffers',current_setting('shared_buffers'),'maxConnections',current_setting('max_connections'));");
    await platformAfter(a, report.platform);
    report.results = await checks(a, b, report.pids);
    report.status = "passed";
  } catch (error) {
    report.status = "failed";
    report.error = { code: error.code || "CHECK", message: error.message.slice(0, 900) };
    throw error;
  } finally {
    await Promise.allSettled([a?.close(), b?.close()]);
    if (starting) {
      try {
        await run(programs.pg_ctl, ["stop", "-D", data, "-m", "immediate", "-w", "-t", "10"]);
        report.cleanup.stopped = true;
        await rm(data, { recursive: true, force: true });
        report.cleanup.clusterRemoved = true;
      } catch (error) {
        report.cleanup.error = error.message.slice(0, 300);
        report.status = "failed";
        process.exitCode = 1;
      }
    }
    await writeFile(join(output, "result.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ status: report.status, checks: report.results.length, backends: report.pids,
      migrations: report.migrations.length, cleanup: report.cleanup, result: join(output, "result.json") }, null, 2));
  }
}

if (process.env.NODE_TEST_CONTEXT) {
  test("ERP concurrency harness requires an explicit local PostgreSQL run", {
    skip: "Run node scripts/test-erp-concurrency.mjs --pg-bin <PostgreSQL17 bin directory> separately.",
  }, () => {});
} else {
  main().catch((error) => {
    // Database errors may contain SQL/row values. All fixtures are synthetic;
    // still avoid dumping command/environment/error objects or server logs.
    console.error(`ERP concurrency check failed [${error.code || "CHECK"}]: ${error.message.slice(0, 900)}`);
    process.exitCode = 1;
  });
}
