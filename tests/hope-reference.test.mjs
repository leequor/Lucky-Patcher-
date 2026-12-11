import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildPlan, EXPECTED_COUNTS, parseReference, renderSql, SOURCE_SHA256, stableUuid } from '../scripts/hope-reference.mjs';

const planFor = (sql) => buildPlan(sql, { expectedCounts: {} });
const sample = `
INSERT INTO employee VALUES ('00001','Example','Employee','F','1980-01-01','2000-01-01',NULL);
INSERT INTO department VALUES ('IT','Information Tech');
INSERT INTO job VALUES ('PR1','Programmer');
INSERT INTO jobhistory VALUES ('00001','PR1','2000-01-01',1000,'IT');
INSERT INTO customer VALUES ('C1','Customer','Address','30D');
INSERT INTO product VALUES ('P1','Part one ','ea'),('P2','Part two','pc');
INSERT INTO sales VALUES ('TR1','2010-01-02','C1','00001');
INSERT INTO salesdetail VALUES ('TR1','P1',0.5),('TR1','P2',0.5);
INSERT INTO payment VALUES ('OR1','2010-01-01','0.31','TR1');
INSERT INTO pricehist VALUES ('2009-01-01','P1',0.10),('2010-01-02','P1',0.29),
 ('2010-01-02','P2',0.29),('2010-01-03','P1',999.99);
`;

test('extracts literal tuples, quoted identifiers, doubled quotes and exact numeric text', () => {
  const { rows } = parseReference(`INSERT INTO public."department" (deptname,deptcode) VALUES ('O''Brien; $$ -- still data','IT'),('Two','HR');
    INSERT INTO priceHist VALUES('2010-01-01','001',9999999999.99);`);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { table: 'department', line: 1, key: ['IT'], data: { deptname: "O'Brien; $$ -- still data", deptcode: 'IT' } });
  assert.equal(rows[2].data.unitprice, '9999999999.99');
  assert.equal(rows[2].data.prodcode, '001');
});

test('never extracts DDL, arbitrary target inserts, or INSERT-looking routine/comment text', () => {
  const sql = `-- INSERT INTO department VALUES ('BAD','Comment');
    /* outer /* INSERT INTO department VALUES ('BAD','Nested'); */ comment */
    DROP TABLE employee CASCADE;
    CREATE FUNCTION x() RETURNS void LANGUAGE plpgsql AS $body$
      BEGIN INSERT INTO department VALUES ('BAD','Body'); END;
    $body$;
    DO $$ BEGIN INSERT INTO department VALUES ('BAD','DO'); END $$;
    INSERT INTO auth.users VALUES ('not-an-account');
    INSERT INTO audit_log VALUES ('not-an-audit');
    INSERT INTO unrelated.department VALUES ('BAD','Other schema');
    INSERT INTO department VALUES ('IT','Real');`;
  assert.deepEqual(parseReference(sql).rows.map((row) => row.key), [['IT']]);
  assert(!renderSql(planFor(sql)).includes('DROP TABLE employee'));
});

test('rejects executable expressions, unsupported syntax and incomplete allowed inserts', () => {
  for (const sql of [
    `INSERT INTO department VALUES ('IT',current_user);`,
    `INSERT INTO department VALUES ('IT',now());`,
    `INSERT INTO department VALUES ('IT','Name'::text);`,
    `INSERT INTO department VALUES ('IT',E'Name');`,
    `INSERT INTO department SELECT 'IT','Name';`,
    `INSERT INTO department VALUES ('IT','Name') ON CONFLICT DO NOTHING;`,
    `INSERT INTO department(deptcode,deptname,extra) VALUES ('IT','Name','x');`,
    `INSERT INTO department(deptcode,deptcode) VALUES ('IT','Name');`,
    `INSERT INTO department VALUES ('IT');`,
    `INSERT INTO department VALUES ('IT','Name')`,
    `INSERT INTO department VALUES ('IT','unclosed);`,
    `DO $closed$ BEGIN;`, `/* unclosed`,
  ]) assert.throws(() => parseReference(sql), /line/, sql);
});

test('preserves optional literal stamps/deletion flags without inventing runtime audit history', () => {
  const plan = planFor(`INSERT INTO department(deptcode,deptname,stamp,is_deleted) VALUES ('IT','Name','EDIT legacy-user 2010-01-01 11:18 AM',false);`);
  assert.equal(plan.rows[0].sourceData.stamp, 'EDIT legacy-user 2010-01-01 11:18 AM');
  assert.equal(plan.rows[0].sourceData.is_deleted, false);
  assert.equal(plan.rows[0].targetData.stamp, null);
  assert.deepEqual(plan.rows[0].sourceMetadata, { stamp:'EDIT legacy-user 2010-01-01 11:18 AM', actor:null, timestamp:null });
  assert.equal(plan.literalStampCount, 1);
  assert.equal(plan.issueCounts.LEGACY_STAMP_REQUIRES_PROVENANCE, 1);
});

test('maps natural identities without Auth accounts and explicitly labels unspecified facts legacy', () => {
  const plan = planFor(sample);
  const history = plan.rows.find((row) => row.sourceTable === 'jobhistory');
  const sale = plan.rows.find((row) => row.sourceTable === 'sales');
  const payment = plan.rows.find((row) => row.sourceTable === 'payment');
  assert.equal(history.targetData.action, 'legacy');
  assert.equal(history.evidence.action.meaning, 'unspecified-in-source');
  assert.equal(sale.targetData.saleno, 'TR1');
  assert.equal(sale.targetData.salesperson_empno, '00001');
  assert.equal(sale.targetData.salesperson_id, null);
  assert.equal(payment.targetData.receipt_no, 'OR1');
  assert.equal(payment.targetData.method, 'legacy');
  assert.equal(payment.evidence.method.meaning, 'unspecified-in-source');
  assert.equal(payment.targetData.stamp_actor, null);
  assert.equal(payment.targetData.stamp_action, null);
  assert.equal(payment.targetData.stamp, null);
  assert.equal(payment.targetData.payment_date, '2010-01-01');
  assert.equal(plan.rows.find((row) => row.sourceTable === 'job').targetData.jobtitle, 'Programmer');
  assert.equal(plan.rows.find((row) => row.sourceTable === 'customer').targetData.payterm, '30D');
  assert(plan.rows.every((row) => !['users','auth.users','products','product_prices'].includes(row.targetTable)));
  assert.equal(plan.readyForApplication, false);
  assert.equal(plan.formatVersion, 2);
});

test('chooses inclusive dated prices, preserves whitespace and rounds each extended line with integers', () => {
  const plan = planFor(sample);
  const detail = plan.rows.find((row) => row.sourceTable === 'salesdetail');
  assert.equal(detail.targetData.unitprice, '0.29');
  assert.equal(detail.evidence.unitprice.effectiveDate, '2010-01-02');
  assert.equal(detail.evidence.lineTotal, '0.15');
  assert.equal(plan.rows.find((row) => row.sourceTable === 'product').targetData.description, 'Part one ');
  assert.deepEqual(plan.saleTotals, [{ transaction: 'TR1', total: '0.30', paid: '0.31', balance: '-0.01' }]);
  assert.equal(plan.issueCounts.PAYMENTS_EXCEED_DERIVED_TOTAL, 1);
  assert.equal(plan.issueCounts.PAYMENT_BEFORE_SALE, 1);
  assert.equal(plan.issues.find((issue) => issue.code === 'PAYMENTS_EXCEED_DERIVED_TOTAL').severity, 'warning');
});

test('technical UUIDs depend on source natural keys and type, not file order or amounts', () => {
  assert.equal(stableUuid('payment', ['OR1']), stableUuid('payment', ['OR1']));
  assert.notEqual(stableUuid('payment', ['OR1']), stableUuid('payment-request', ['OR1']));
  assert.notEqual(stableUuid('salesdetail', ['a|b','c']), stableUuid('salesdetail', ['a','b|c']));
  assert.match(stableUuid('jobhistory', ['00001','PR1','2000-01-01']), /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const a = planFor(sample).rows.find((row) => row.sourceTable === 'payment').targetData;
  const b = planFor(sample.replace("'0.31'", "'1.00'")).rows.find((row) => row.sourceTable === 'payment').targetData;
  assert.equal(a.id, b.id); assert.equal(a.request_id, b.request_id);
});

test('reports duplicate natural keys, missing parents, invalid dates/precision and missing historical prices', () => {
  const plan = planFor(`${sample}
    INSERT INTO department VALUES ('IT','Duplicate retained');
    INSERT INTO salesdetail VALUES ('TR1','MISSING',0);
    INSERT INTO pricehist VALUES ('2026-02-29','P1',1.001);
    INSERT INTO jobhistory VALUES ('00001','PR1','2000-01-01',1001,'IT');`);
  for (const code of ['DUPLICATE_SOURCE_KEY','MISSING_SOURCE_PARENT','INVALID_DATE','INVALID_DECIMAL','NO_PRICE_ON_SALE_DATE','CANONICAL_HISTORY_DATE_COLLISION']) {
    assert(plan.issueCounts[code] > 0, code);
  }
  assert.equal(plan.rows.filter((row) => row.sourceTable === 'department').length, 2, 'Do not lose duplicate source facts');
  assert.equal(plan.saleTotals[0].total, null, 'Incomplete price coverage must not become a partial valid total');
  assert.equal(buildPlan('INSERT INTO department VALUES (\'IT\',\'Name\');').issueCounts.SOURCE_COUNT_MISMATCH, 3);
});

test('rendered SQL stages escaped data only, checks owner/replay equality, and never alters business security', () => {
  const plan = planFor(`INSERT INTO department VALUES ('IT','O''Brien \\ $$ ; DROP TABLE public.employee; --');`);
  const sql = renderSql(plan);
  assert.equal(sql, renderSql(plan));
  assert.match(sql, /current_user <> session_user/);
  assert.match(sql, /r\.oid=d\.datdba/);
  assert.match(sql, /hope\.reference_stage/);
  assert.match(sql, /REVOKE ALL ON SCHEMA hope_reference FROM PUBLIC, anon, authenticated, service_role/);
  assert.equal((sql.match(/ON CONFLICT DO NOTHING/g) || []).length, 2);
  assert.match(sql, /r\.data IS DISTINCT FROM i\.data/);
  assert.match(sql, /r\.serialized IS DISTINCT FROM i\.serialized/);
  assert.match(sql, /sha256\(convert_to\(string_agg\(serialized/);
  assert.match(sql, /O''Brien \\\\/);
  // Strip SQL literals before looking for forbidden executable operations.
  const code = sql.replace(/E'(?:[^'\\]|\\.|'')*'/g, "''").replace(/^--.*$/gm, '');
  assert(!/^\s*(?:DROP|UPDATE|DELETE|TRUNCATE|ALTER)\b|\bDISABLE\s+TRIGGER\b|session_replication_role|INSERT INTO\s+(?:public|auth)\./im.test(code));
  assert(!/CREATE (?:OR REPLACE )?(?:FUNCTION|PROCEDURE|POLICY)|GRANT\s+EXECUTE/i.test(code));
  assert.match(code, /^BEGIN;/m); assert.match(code, /COMMIT;\s*$/);
});

test('hash-matching original preserves all reference rows and reproduces the committed staging SQL', {
  skip: !process.env.HOPE_REFERENCE_SOURCE && 'Set HOPE_REFERENCE_SOURCE to check the original extracted file.',
}, async () => {
  const source = await readFile(process.env.HOPE_REFERENCE_SOURCE);
  const plan = buildPlan(source);
  assert.equal(plan.sourceSha256, SOURCE_SHA256);
  assert.equal(plan.sourceBytes, 77620);
  assert.deepEqual(plan.counts, { employee:32, department:8, job:14, jobhistory:54, customer:82, product:57, pricehist:79, ...EXPECTED_COUNTS });
  assert.equal(plan.rows.length, 928);
  assert.deepEqual(plan.issueCounts, { MISSING_HISTORY_ACTION:54, SEPARATED_EMPLOYEE_LIVE_RPC:37, MISSING_PAYMENT_METHOD:165,
    PAYMENT_BEFORE_SALE:3, DERIVED_SALE_LINE_PRICES:1, PAYMENTS_EXCEED_DERIVED_TOTAL:1 });
  assert.equal(plan.literalStampCount, 0);
  assert.equal(plan.readyForApplication, true);
  assert(plan.rows.every((row) => row.targetData.stamp === null && row.sourceMetadata.stamp === null
    && row.sourceMetadata.actor === null && row.sourceMetadata.timestamp === null));
  assert.equal(plan.payloadSha256, '163716a095f52827ba09ebb1dfea700104ac5b365dc7d77c186b7736eb7c7b3a');
  assert.equal(plan.payloadSha256, createHash('sha256').update(plan.rows.map((row) => JSON.stringify(row)).join('\n')).digest('hex'));
  assert.deepEqual(plan.issues.filter((issue) => issue.code === 'PAYMENT_BEFORE_SALE').map((issue) => issue.key[0]), ['OR000001','OR000044','OR000051']);
  assert.deepEqual(plan.saleTotals.find((row) => row.transaction === 'TR000093'), { transaction:'TR000093', total:'5953.08', paid:'6953.08', balance:'-1000.00' });
  assert.equal(plan.rows.find((row) => row.sourceTable === 'sales' && row.sourceKey[0] === 'TR000042').targetData.saledate, '2020-10-25');
  assert.equal(await readFile(new URL('../supabase/reference-data.sql', import.meta.url), 'utf8'), renderSql(plan));
});

test('forward compatibility keeps new-entry legacy rejection and does not change RLS', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261211100000_reference_import_compatibility.sql', import.meta.url), 'utf8');
  const history = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.save_employee_history'));
  assert.match(history, /p_details->>'action' NOT IN \('initial','promotion','transfer','salary'\)/);
  assert(!history.slice(0, history.indexOf('END $$;')).includes("'legacy'"), 'Legacy must not enter the normal action allow-list');
  assert.match(migration, /action IN \('initial','promotion','transfer','salary','legacy'\)/);
  assert.match(migration, /method IN \('cash','card','bank_transfer','check','other','legacy'\)/);
  assert.match(migration, /current_user=session_user/);
  assert.match(migration, /r\.rolname=session_user/);
  assert.match(migration, /hope\.reference_target/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.erp_reference_import_allowed\(\) FROM PUBLIC,anon,authenticated,service_role/);
  assert(!/DISABLE ROW LEVEL SECURITY|DROP POLICY|CREATE POLICY|session_replication_role|DISABLE TRIGGER/i.test(migration));
  const sales = await readFile(new URL('../supabase/migrations/20261210180000_sales_atomic_money_and_reads.sql', import.meta.url), 'utf8');
  assert.match(sales, /v_method NOT IN \('cash', 'card', 'bank_transfer', 'check', 'other'\)/);
});

test('plain SQL importer binds payload, compares canonical rows, restores triggers and audits only the import', async () => {
  const sql = await readFile(new URL('../scripts/import-hope-reference.sql', import.meta.url), 'utf8');
  assert(!/^\s*\\/m.test(sql), 'Portable SQL must not depend on psql meta commands');
  assert.match(sql, /public\.erp_reference_import_allowed\(\)/);
  assert.match(sql, /163716a095f52827ba09ebb1dfea700104ac5b365dc7d77c186b7736eb7c7b3a/);
  assert.match(sql, /serialized::jsonb IS DISTINCT FROM data/);
  assert.match(sql, /v_existing IS DISTINCT FROM v_expected/);
  assert.match(sql, /Previously imported row is missing/);
  assert.match(sql, /tgenabled IS DISTINCT FROM saved\.mode/);
  assert.match(sql, /WHEN 'D' THEN 'DISABLE' WHEN 'A' THEN 'ENABLE ALWAYS' WHEN 'R' THEN 'ENABLE REPLICA'/);
  assert.match(sql, /NOT t\.tgisinternal/);
  assert.match(sql, /'legacy_reference_import'/);
  assert.match(sql, /'source_actor',NULL,'source_timestamp',NULL/);
  assert.match(sql, /EXCEPTION WHEN check_violation THEN NULL/);
  assert.match(sql, /EXCEPTION WHEN invalid_parameter_value THEN NULL/);
  assert.match(sql, /688935\.47/); assert.match(sql, /665326\.58/); assert.match(sql, /<>-1000\.00/);
  assert(!/INSERT INTO auth\.|UPDATE public\.|DELETE FROM|DROP TABLE|DISABLE TRIGGER ALL|DISABLE ROW LEVEL SECURITY|DROP POLICY|session_replication_role/i.test(sql));
  assert.match(sql, /^BEGIN;/m); assert.match(sql, /COMMIT;\s*$/);
});
