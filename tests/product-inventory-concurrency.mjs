import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Explicit local-only opt-in. Reuse the unchanged native cluster/psql/barrier
// harness; never accept an existing database, URL, host or credential.
// node tests/product-inventory-concurrency.mjs --pg-bin C:/portable/pgsql/bin
const actor = "f0200000-0000-4000-8000-000000000003";
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const json = (value) => `${quote(JSON.stringify(value))}::jsonb`;
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const statement = (value) => `${value.trim().replace(/;$/, "")};`;
const shared = new URL("../scripts/test-erp-concurrency.mjs", import.meta.url);

async function harness() {
  const original = await readFile(shared, "utf8");
  let source = original;
  const replace = (before, after) => {
    assert.equal(source.split(before).length, 2, `Shared native harness contract changed: ${before}`);
    source = source.replace(before, after);
  };
  replace('new URL("./erp-db.mjs", import.meta.url)', `new URL(${JSON.stringify(new URL("../scripts/erp-db.mjs", import.meta.url).href)})`);
  replace('new URL("../supabase/migrations/", import.meta.url)', `new URL(${JSON.stringify(new URL("../supabase/migrations/", import.meta.url).href)})`);
  replace('"Temp/opencode/hope-erp-concurrency"', '"Temp/opencode/hope-erp-inventory-concurrency"');
  replace("async function main()", "async function main(runChecks = checks)");
  replace("report.results = await checks(a, b, report.pids);", `report.results = await runChecks(a, b, report.pids,
    () => connection(programs.psql, { ...env, PGAPPNAME: "hope-inventory-barrier-observer" }));`);
  replace("local disposable PostgreSQL, two real connections, synthetic identities; no HTTP/provider/hosted proof",
    "local disposable PostgreSQL, two competing connections plus one cross-switch observer, synthetic identities; no HTTP/provider/hosted proof");
  const end = source.indexOf("if (process.env.NODE_TEST_CONTEXT)");
  assert(end > 0 && end === source.lastIndexOf("if (process.env.NODE_TEST_CONTEXT)"));
  source = `${source.slice(0, end)}\nexport { main, begin, race };\n`;
  const loaded = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
  return { ...loaded, sharedHash: sha256(original) };
}

const mutation = (sale, code, id = null) => `SELECT public.erp_mutate_sale_detail(${quote(sale)},${id ? quote(id) : "NULL"},${quote(id ? "edit" : "add")},${json({ productCode: code, quantity: "1" })});`;
const count = (code, units, version) => `SELECT public.erp_set_product_stock(${quote(code)},${quote(units)},${version ?? "NULL"},'Synthetic physical count');`;

async function fixtures(a, begin) {
  await a.ok(`INSERT INTO auth.users(id,email,raw_user_meta_data)
    VALUES('${actor}','inventory-race@example.invalid','{"name":"Synthetic inventory actor"}');`);
  await a.ok("ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;");
  try {
    await a.ok(`UPDATE public.users SET role='superadmin',account_status='active',approved_at=now(),approved_by=id,
      password_setup_required=false,password_setup_completed_at=now() WHERE id='${actor}';`);
  } finally { await a.ok("ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;"); }
  await begin(a);
  await a.ok("RESET ROLE;");
  // Every competing pair uses different sale/customer/employee rows. A shared
  // header guard must not accidentally serialize a product race for us.
  await a.ok(`INSERT INTO public.customer(custno,custname,address,payterm) VALUES
    ('IQ-C1','Inventory buyer one','Synthetic address','COD'),('IQ-C2','Inventory buyer two','Synthetic address','COD');`);
  await a.ok(`INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate) VALUES
    ('IQ-E1','Inventory','One','F','1980-01-01','2000-01-01'),('IQ-E2','Inventory','Two','F','1980-01-01','2000-01-01');`);
  await a.ok(`INSERT INTO public.product(prodcode,description,unit) VALUES
    ('IQ-LAST','Last counted item','piece'),('IQ-COUNT','Count versus sale','piece'),
    ('IQ-A','Crossed product A','piece'),('IQ-B','Crossed product B','piece'),('IQ-INIT','Concurrent opening count','piece');`);
  await a.ok(`INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES
    ('IQ-LAST','2020-01-01',10),('IQ-COUNT','2020-01-01',10),('IQ-A','2020-01-01',10),('IQ-B','2020-01-01',20);`);
  await a.ok("SET LOCAL ROLE authenticated;");
  for (const [code, units] of [["IQ-LAST", "1"], ["IQ-COUNT", "3"], ["IQ-A", "3"], ["IQ-B", "3"]]) await a.ok(count(code, units, null));
  const sales = [];
  for (let pair = 0; pair < 3; pair++) {
    const ids = [];
    for (let side = 1; side <= 2; side++) {
      const result = await a.value(`SELECT public.erp_create_sale(${json({ customerCode: `IQ-C${side}`, salespersonId: `IQ-E${side}`, saleDate: "2020-01-02" })});`);
      ids.push(result.sale.id);
      if (pair === 2) await a.ok(mutation(result.sale.id, side === 1 ? "IQ-A" : "IQ-B"));
    }
    sales.push(ids);
  }
  await a.ok("COMMIT;");
  return sales;
}

async function observe(control, holder, contender, label) {
  // Bounded server-side condition barrier; no timing sleeps or blind retries.
  await control.ok(`DO $barrier$ DECLARE deadline timestamptz:=clock_timestamp()+interval '3 seconds';
    BEGIN LOOP PERFORM pg_stat_clear_snapshot();
      EXIT WHEN EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=${contender} AND state='active'
        AND wait_event_type='Lock' AND ${holder}=ANY(pg_blocking_pids(pid)));
      IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'Inventory barrier not observed: ${label}' USING ERRCODE='57014'; END IF;
    END LOOP; END $barrier$;`);
  const state = await control.value(`SELECT jsonb_build_object('holderPid',${holder},'contenderPid',pid,
    'blockingPids',pg_blocking_pids(pid),'waitType',wait_event_type,'waitEvent',wait_event,
    'transaction',backend_xid::text,'query',query,'observedAt',clock_timestamp()) FROM pg_stat_activity WHERE pid=${contender};`);
  assert.notEqual(holder, contender);
  assert.equal(state.waitType, "Lock");
  assert(state.blockingPids.includes(holder));
  return state;
}

const crossState = (client, sales) => client.value(`SELECT jsonb_build_object(
  'stock',(SELECT jsonb_agg(to_jsonb(s) ORDER BY prodcode) FROM public.product_stock s WHERE prodcode IN('IQ-A','IQ-B')),
  'lines',(SELECT jsonb_agg(to_jsonb(d) ORDER BY saleno) FROM public.sale_detail d WHERE saleno IN(${sales.map(quote).join(",")})),
  'allocations',(SELECT jsonb_agg(to_jsonb(x) ORDER BY prodcode) FROM public.product_stock_allocation x WHERE prodcode IN('IQ-A','IQ-B')),
  'stockAudits',(SELECT count(*) FROM public.audit_log WHERE entity_type='product_stock' AND entity_id IN('IQ-A','IQ-B')));`);

async function crossedSwitches(a, b, pids, control, controlPid, sales, begin, expectDeadlock, phase) {
  const before = await crossState(control, sales);
  const targets = before.lines.map((line) => line.prodcode === "IQ-A" ? "IQ-B" : "IQ-A");
  assert.notEqual(before.lines[0].saleno, before.lines[1].saleno);
  const gates = [14400001, 14400002];
  let first, second;
  const evidence = { name: `crossed switches ${phase}`, expectedDeadlock: expectDeadlock, controlPid, competitors: pids };
  await control.ok(`SELECT pg_advisory_lock(${gates[0]}),pg_advisory_lock(${gates[1]});`);
  try {
    await begin(a); await begin(b);
    await a.ok(`SELECT set_config('hope.inventory_gate','${gates[0]}',true);`);
    await b.ok(`SELECT set_config('hope.inventory_gate','${gates[1]}',true);`);
    first = a.query(mutation(before.lines[0].saleno, targets[0], before.lines[0].id));
    first.catch(() => {});
    evidence.firstGate = await observe(control, controlPid, pids[0], "first price gate");
    assert.equal(evidence.firstGate.waitEvent, "advisory");
    second = b.query(mutation(before.lines[1].saleno, targets[1], before.lines[1].id));
    second.catch(() => {});
    if (expectDeadlock) {
      evidence.secondGate = await observe(control, controlPid, pids[1], "second price gate");
      assert.equal(evidence.secondGate.waitEvent, "advisory");
      await control.ok(`SELECT pg_advisory_unlock(${gates[0]}),pg_advisory_unlock(${gates[1]});`);
      const results = await Promise.all([first, second]);
      evidence.sqlstates = results.map((result) => result.code);
      assert.deepEqual([...evidence.sqlstates].sort(), ["00000", "40P01"], "Removing ordered prelocks must reveal the actual crossed-switch deadlock");
      await Promise.all([a.ok("ROLLBACK;"), b.ok("ROLLBACK;")]);
      assert.deepEqual(await crossState(control, sales), before, "Deadlock rehearsal must leave both sales, counts, allocations and audits unchanged");
    } else {
      evidence.productWait = await observe(control, pids[0], pids[1], "ordered product wait");
      assert.notEqual(evidence.productWait.waitEvent, "advisory", "The contender must block before pricing, not after taking the opposite product");
      await control.ok(`SELECT pg_advisory_unlock(${gates[0]});`);
      const resultA = await first;
      assert.equal(resultA.code, "00000", resultA.error);
      await a.ok("COMMIT;");
      evidence.secondGate = await observe(control, controlPid, pids[1], "contender reaches pricing after first commit");
      assert.equal(evidence.secondGate.waitEvent, "advisory");
      await control.ok(`SELECT pg_advisory_unlock(${gates[1]});`);
      const resultB = await second;
      assert.equal(resultB.code, "00000", resultB.error);
      await b.ok("COMMIT;");
      evidence.sqlstates = [resultA.code, resultB.code];
      const after = await crossState(control, sales);
      assert.deepEqual(after.lines.map((line) => line.prodcode), targets);
      for (let i = 0; i < 2; i++) {
        assert.equal(after.stock[i].on_hand, before.stock[i].on_hand);
        assert.equal(after.stock[i].version, before.stock[i].version + 2);
        assert.equal(after.allocations[i].quantity, 1);
        assert.equal(after.allocations[i].restore_quantity, 1);
        assert.equal(after.allocations[i].prodcode, after.lines.find((line) => line.id === after.allocations[i].detail_id).prodcode);
      }
      assert.equal(after.stockAudits, before.stockAudits + 4);
      assert.equal(after.lines.reduce((total, line) => total + Number(line.quantity) * Number(line.unitprice), 0), 30);
      evidence.invariant = "both independent sales committed once, stock conserved, allocations match switched products, exact combined money30";
    }
    console.log(`PASS ${evidence.name}: ${evidence.sqlstates.join(",")}`);
    return evidence;
  } finally {
    await control.ok("SELECT pg_advisory_unlock_all();");
    await Promise.allSettled([first, second]);
    await Promise.all([a.ok("ROLLBACK;"), b.ok("ROLLBACK;")]);
  }
}

async function checks(a, b, pids, openObserver, helpers) {
  const { begin, race } = helpers;
  const [last, counted, cross] = await fixtures(a, begin);
  const results = [];
  results.push(await race(a, b, pids, "last-item sales on independent headers cannot oversell",
    mutation(last[0], "IQ-LAST"), mutation(last[1], "IQ-LAST"), "23514"));
  assert.deepEqual(await a.value(`SELECT jsonb_build_object('stock',s.on_hand,'version',s.version,
    'lines',(SELECT count(*) FROM public.sale_detail WHERE saleno IN(${last.map(quote).join(",")})),
    'allocation',(SELECT sum(quantity) FROM public.product_stock_allocation WHERE prodcode='IQ-LAST'),
    'losingLines',(SELECT count(*) FROM public.sale_detail WHERE saleno=${quote(last[1])}),
    'audits',(SELECT count(*) FROM public.audit_log WHERE entity_type='product_stock' AND entity_id='IQ-LAST'))
    FROM public.product_stock s WHERE prodcode='IQ-LAST';`), { stock: 0, version: 2, lines: 1, allocation: 1, losingLines: 0, audits: 2 });
  results.at(-1).invariant = "one sold unit, stock0/version2, one allocation, failed sale left no line or stock audit";
  results.push(await race(a, b, pids, "sale invalidates a concurrent stale physical count",
    mutation(counted[0], "IQ-COUNT"), count("IQ-COUNT", "9", 1), "40001"));
  assert.deepEqual(await a.value("SELECT jsonb_build_object('stock',on_hand,'version',version) FROM public.product_stock WHERE prodcode='IQ-COUNT';"), { stock: 2, version: 2 });
  results.push(await race(a, b, pids, "sale consumes the physical count committed ahead of it",
    count("IQ-COUNT", "5", 2), mutation(counted[1], "IQ-COUNT"), "00000"));
  assert.deepEqual(await a.value(`SELECT jsonb_build_object('stock',on_hand,'version',version,
    'allocations',(SELECT sum(quantity) FROM public.product_stock_allocation WHERE prodcode='IQ-COUNT'),
    'audits',(SELECT count(*) FROM public.audit_log WHERE entity_type='product_stock' AND entity_id='IQ-COUNT'))
    FROM public.product_stock WHERE prodcode='IQ-COUNT';`), { stock: 4, version: 4, allocations: 2, audits: 4 });
  results.push(await race(a, b, pids, "concurrent opening count cannot overwrite initialized inventory",
    count("IQ-INIT", "1", null), count("IQ-INIT", "9", null), "40001"));
  assert.deepEqual(await a.value("SELECT jsonb_build_object('stock',on_hand,'version',version) FROM public.product_stock WHERE prodcode='IQ-INIT';"), { stock: 1, version: 1 });

  const control = openObserver();
  const controlPid = await control.value("SELECT to_jsonb(pg_backend_pid());");
  assert(!pids.includes(controlPid));
  const definition = (signature) => control.value(`SELECT to_jsonb(pg_get_functiondef(${quote(signature)}::regprocedure));`);
  const rpcSignature = "public.erp_mutate_sale_detail(text,uuid,text,jsonb)";
  const priceSignature = "public.erp_sale_price(text,date)";
  const rpc = await definition(rpcSignature);
  const price = await definition(priceSignature);
  const prelock = "PERFORM 1 FROM public.product WHERE prodcode IN (v_detail.prodcode,v_code) ORDER BY prodcode FOR UPDATE;";
  assert.equal(rpc.split(prelock).length, 2, "Current inventory RPC must have exactly one ordered switch prelock");
  const priceLock = "PERFORM 1 FROM public.product WHERE prodcode = p_code AND NOT is_deleted FOR UPDATE;";
  assert.equal(price.split(priceLock).length, 2, "Current price helper lock contract changed");
  const gatedPrice = price.replace(priceLock, `${priceLock}
    IF coalesce(current_setting('hope.inventory_gate',true),'')<>'' THEN
      PERFORM pg_advisory_xact_lock(current_setting('hope.inventory_gate')::bigint);
    END IF;`);
  try {
    // Fixture-only instrumentation after the real price/product lock. Current
    // migration bytes and all row/rights/price/stock guards remain unchanged.
    await control.ok(statement(gatedPrice));
    for (const [phase, red] of [["red without prelock", true], ["green ordered prelock", false],
      ["revert-red without prelock", true], ["final-green restored prelock", false]]) {
      await control.ok(statement(red ? rpc.replace(prelock, "-- Local mutation: ordered prelock intentionally omitted.") : rpc));
      results.push(await crossedSwitches(a, b, pids, control, controlPid, cross, begin, red, phase));
    }
  } finally {
    await control.ok("SELECT pg_advisory_unlock_all();");
    await control.ok(statement(rpc)); await control.ok(statement(price));
    assert.equal(await definition(rpcSignature), rpc, "Restore the exact original RPC definition");
    assert.equal(await definition(priceSignature), price, "Restore the exact original price definition");
    await control.close();
  }
  assert.equal(sha256(await readFile(shared, "utf8")), helpers.sharedHash, "Shared native harness was edited during this run");
  results.push({ name: "native harness and local price/RPC instrumentation restored", sharedHarnessSha256: helpers.sharedHash,
    inventoryConcurrencySha256: sha256(await readFile(new URL(import.meta.url))),
    rpcDefinitionSha256: sha256(rpc), priceDefinitionSha256: sha256(price), invariant: "unchanged shared source and exact function definitions restored; observer closed" });
  return results;
}

if (process.env.NODE_TEST_CONTEXT) {
  test("inventory native harness reuses the bounded local-only runner without starting PostgreSQL", async () => {
    const loaded = await harness();
    assert.equal(typeof loaded.main, "function");
    assert.equal(typeof loaded.race, "function");
    assert.equal(typeof loaded.begin, "function");
  });
  test("product inventory concurrency needs an explicit disposable PostgreSQL17 run", {
    skip: "Run node tests/product-inventory-concurrency.mjs --pg-bin <PostgreSQL17 bin directory> separately.",
  }, () => {});
} else {
  try {
    const loaded = await harness();
    await loaded.main((a, b, pids, observer) => checks(a, b, pids, observer, loaded));
  } catch (error) {
    console.error(`Inventory concurrency check failed [${error.code || "CHECK"}]: ${error.message.slice(0, 900)}`);
    process.exitCode = 1;
  }
}
