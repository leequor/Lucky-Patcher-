import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SOURCE_SHA256 = '6ba15033ea860bcf6fd7ee0a94f059730b623237426f9de5066b470cfdabd7f7';
export const EXPECTED_COUNTS = Object.freeze({ sales: 124, salesdetail: 313, payment: 165 });
const columns = {
  employee: ['empno', 'lastname', 'firstname', 'gender', 'birthdate', 'hiredate', 'sepdate'],
  department: ['deptcode', 'deptname'], job: ['jobcode', 'jobdesc'],
  jobhistory: ['empno', 'jobcode', 'effdate', 'salary', 'deptcode'],
  customer: ['custno', 'custname', 'address', 'payterm'], product: ['prodcode', 'description', 'unit'],
  pricehist: ['effdate', 'prodcode', 'unitprice'], sales: ['transno', 'salesdate', 'custno', 'empno'],
  salesdetail: ['transno', 'prodcode', 'quantity'], payment: ['orno', 'paydate', 'amount', 'transno'],
};
const keys = {
  employee: ['empno'], department: ['deptcode'], job: ['jobcode'],
  jobhistory: ['empno', 'jobcode', 'effdate'], customer: ['custno'], product: ['prodcode'],
  pricehist: ['effdate', 'prodcode'], sales: ['transno'], salesdetail: ['transno', 'prodcode'], payment: ['orno'],
};

// Only split SQL lexically. Dollar-quoted routines, comments and strings are
// opaque; text resembling INSERT inside any of them is never a data statement.
function* statements(sql) {
  let i = 0; let line = 1; let tokens = [];
  const advance = (end) => { line += (sql.slice(i, end).match(/\n/g) || []).length; i = end; };
  while (i < sql.length) {
    if (/\s/.test(sql[i])) { if (sql[i++] === '\n') line++; continue; }
    if (sql.startsWith('--', i)) { const end = sql.indexOf('\n', i); advance(end < 0 ? sql.length : end); continue; }
    if (sql.startsWith('/*', i)) {
      let depth = 1; let end = i + 2;
      while (depth && end < sql.length) {
        if (sql.startsWith('/*', end)) { depth++; end += 2; }
        else if (sql.startsWith('*/', end)) { depth--; end += 2; } else end++;
      }
      if (depth) throw new Error(`Unclosed comment at line ${line}`);
      advance(end); continue;
    }
    const startLine = line; const char = sql[i];
    if (char === "'" || char === '"') {
      let end = i + 1; let value = ''; let closed = false;
      while (end < sql.length) {
        if (sql[end] === char) {
          if (sql[end + 1] === char) { value += char; end += 2; continue; }
          end++; closed = true; break;
        }
        value += sql[end++];
      }
      if (!closed) throw new Error(`Unclosed literal at line ${line}`);
      tokens.push({ kind: char === "'" ? 'string' : 'identifier', value, line: startLine });
      advance(end); continue;
    }
    const dollar = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
    if (dollar) {
      const end = sql.indexOf(dollar[0], i + dollar[0].length);
      if (end < 0) throw new Error(`Unclosed dollar body at line ${line}`);
      tokens.push({ kind: 'body', value: '', line });
      advance(end + dollar[0].length); continue;
    }
    if (char === ';') { if (tokens.length) yield tokens; tokens = []; i++; continue; }
    const word = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(sql.slice(i));
    const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)/.exec(sql.slice(i));
    const value = word?.[0] ?? number?.[0] ?? char;
    tokens.push({ kind: word ? 'word' : number ? 'number' : 'symbol', value, line });
    i += value.length;
  }
  if (tokens.length) throw new Error(`Unterminated SQL statement at line ${tokens[0].line}`);
}

export function parseReference(sql) {
  const rows = []; let ignoredStatements = 0;
  for (const tokens of statements(sql)) {
    let i = 0;
    const take = (value) => tokens[i]?.value.toLowerCase() === value
      && (!/^[a-z]/.test(value) || tokens[i].kind === 'word') ? (i++, true) : false;
    const fail = (message) => { throw new Error(`${message} at line ${tokens[i]?.line ?? tokens[0].line}`); };
    const identifier = () => {
      const token = tokens[i++];
      if (!token || !['word', 'identifier'].includes(token.kind)) fail('Expected identifier');
      // Quoted identifiers retain case in PostgreSQL. Only exact lower-case
      // quoted names or folded unquoted names describe the allowed relations.
      return token.kind === 'word' ? token.value.toLowerCase() : token.value;
    };
    if (!take('insert') || !take('into')) { ignoredStatements++; continue; }
    let table = identifier();
    if (take('.')) { const schema = table; table = identifier(); if (schema !== 'public') { ignoredStatements++; continue; } }
    if (!Object.hasOwn(columns, table)) { ignoredStatements++; continue; }
    let names = columns[table];
    if (take('(')) {
      names = [identifier()];
      while (take(',')) names.push(identifier());
      if (!take(')')) fail('Expected column-list end');
      if (new Set(names).size !== names.length || names.some((name) => ![...columns[table], 'is_deleted', 'stamp'].includes(name))
          || columns[table].some((name) => !names.includes(name))) fail('Unknown, duplicate or missing source columns');
    }
    if (!take('values')) fail('Only literal INSERT VALUES is supported for allowed tables');
    do {
      const sourceLine = tokens[i]?.line;
      if (!take('(')) fail('Expected VALUES tuple');
      const values = [];
      do {
        const token = tokens[i++];
        if (!token) fail('Missing literal');
        if (['string', 'number'].includes(token.kind)) values.push(token.value);
        else if (token.kind === 'word' && token.value.toLowerCase() === 'null') values.push(null);
        else if (token.kind === 'word' && ['true', 'false'].includes(token.value.toLowerCase())) values.push(token.value.toLowerCase() === 'true');
        else fail('Only strings, decimal literals, booleans and NULL are permitted');
      } while (take(','));
      if (!take(')') || values.length !== names.length) fail('Invalid tuple arity or expression');
      const data = Object.fromEntries(names.map((name, index) => [name, values[index]]));
      rows.push({ table, line: sourceLine, key: keys[table].map((key) => data[key]), data });
    } while (take(','));
    if (i !== tokens.length) fail('Unexpected INSERT suffix (expressions/conflict clauses are not source data)');
  }
  return { rows, ignoredStatements };
}

export function stableUuid(table, key) {
  const bytes = createHash('sha256').update(`hope-reference:v1:${table}:${JSON.stringify(key)}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 128; bytes[8] = (bytes[8] & 63) | 128; // RFC 9562 UUIDv8, technical IDs only.
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function scaled(value, places) {
  if (typeof value !== 'string' || !/^[+-]?\d+(?:\.\d+)?$/.test(value)) throw new Error(`Invalid decimal ${JSON.stringify(value)}`);
  const [whole, fraction = ''] = value.replace(/^[+-]/, '').split('.');
  if (fraction.length > places) throw new Error(`Decimal exceeds ${places} places: ${value}`);
  return BigInt((whole + fraction.padEnd(places, '0'))) * (value.startsWith('-') ? -1n : 1n);
}
const money = (cents) => `${cents < 0n ? '-' : ''}${(cents < 0n ? -cents : cents) / 100n}.${((cents < 0n ? -cents : cents) % 100n).toString().padStart(2, '0')}`;
const validDate = (value) => typeof value === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)
  && value >= '0001-01-01' && value <= '9999-12-31' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value;

export function buildPlan(input, { expectedCounts = EXPECTED_COUNTS } = {}) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const parsed = parseReference(bytes.toString('utf8'));
  const counts = Object.fromEntries(Object.keys(columns).map((table) => [table, parsed.rows.filter((row) => row.table === table).length]));
  const issues = [];
  const issue = (code, row, detail, severity = 'blocker') => issues.push({ code, severity,
    table: row?.table ?? null, key: row?.key ?? null, line: row?.line ?? null, detail });
  for (const [table, expected] of Object.entries(expectedCounts)) {
    if (counts[table] !== expected) issue('SOURCE_COUNT_MISMATCH', null, { table, expected, actual: counts[table] });
  }
  const index = {};
  for (const row of parsed.rows) {
    const key = JSON.stringify(row.key);
    index[row.table] ??= new Map();
    if (index[row.table].has(key)) issue('DUPLICATE_SOURCE_KEY', row, { firstLine: index[row.table].get(key).line });
    else index[row.table].set(key, row);
    for (const [field, value] of Object.entries(row.data)) {
      if (['birthdate', 'hiredate', 'sepdate', 'effdate', 'salesdate', 'paydate'].includes(field) && value !== null && !validDate(value)) {
        issue('INVALID_DATE', row, { field, value });
      }
    }
    if (row.key.some((value) => typeof value !== 'string' || !value.length)) issue('INVALID_NATURAL_KEY', row, { key: row.key });
    if (Object.hasOwn(row.data, 'is_deleted') && typeof row.data.is_deleted !== 'boolean') issue('INVALID_DELETION_FLAG', row, { value: row.data.is_deleted });
    if (row.data.stamp != null) issue('LEGACY_STAMP_REQUIRES_PROVENANCE', row, { stamp: row.data.stamp,
      reason: 'Preserved in source_data; canonical timestamp/actor triggers cannot preserve an arbitrary legacy stamp.' });
  }
  const find = (table, key, row) => {
    const found = index[table]?.get(JSON.stringify(key));
    if (!found) issue('MISSING_SOURCE_PARENT', row, { parentTable: table, parentKey: key });
    return found?.data;
  };
  const decimal = (row, field, places, min, max) => {
    try { const value = scaled(row.data[field], places); if (value < min || value > max) throw new Error('Outside canonical range'); return value; }
    catch (error) { issue('INVALID_DECIMAL', row, { field, value: row.data[field], reason: error.message }); return null; }
  };
  const candidates = []; const totals = new Map(); const paid = new Map(); const employeeDates = new Map();
  const priceRows = parsed.rows.filter((row) => row.table === 'pricehist' && row.data.is_deleted !== true);
  for (const row of parsed.rows) {
    const d = row.data; let targetTable = row.table; let target = { ...d }; const evidence = {};
    delete target.stamp; target.is_deleted ??= false;
    switch (row.table) {
      case 'employee':
        if (!d.firstname || !d.lastname || !['M', 'F', 'O'].includes(d.gender) || !validDate(d.birthdate) || !validDate(d.hiredate)
            || d.birthdate >= d.hiredate || (d.sepdate !== null && (!validDate(d.sepdate) || d.sepdate < d.hiredate))) issue('EMPLOYEE_MASTER_CONSTRAINT', row, {});
        break;
      case 'job': target = { jobcode: d.jobcode, jobtitle: d.jobdesc, is_deleted: target.is_deleted }; break;
      case 'jobhistory': {
        target.id = stableUuid(row.table, row.key); target.action = 'legacy';
        evidence.action = { value: 'legacy', meaning: 'unspecified-in-source' };
        issue('MISSING_HISTORY_ACTION', row, { reservedValue: 'legacy', reason: 'Source does not label initial/promotion/transfer/salary.' }, 'warning');
        const employee = find('employee', [d.empno], row);
        find('job', [d.jobcode], row); find('department', [d.deptcode], row);
        decimal(row, 'salary', 2, 0n, 999999999999n);
        if (employee && (d.effdate < employee.hiredate || (employee.sepdate !== null && d.effdate >= employee.sepdate))) issue('HISTORY_OUTSIDE_EMPLOYMENT', row, { hiredate: employee.hiredate, sepdate: employee.sepdate });
        const dateKey = JSON.stringify([d.empno, d.effdate]);
        if (!target.is_deleted && employeeDates.has(dateKey)) issue('CANONICAL_HISTORY_DATE_COLLISION', row, { firstLine: employeeDates.get(dateKey) });
        if (!target.is_deleted) employeeDates.set(dateKey, row.line);
        break;
      }
      case 'customer':
        if (typeof d.custno !== 'string' || d.custno.length > 10 || !d.custname || d.custname.length > 100 || (d.address?.length ?? 0) > 200
          || (d.payterm !== null && !['Net 15', 'Net 30', 'Net 45', 'COD', 'Prepaid', '30D', '45D'].includes(d.payterm))) issue('CUSTOMER_CONSTRAINT', row, {});
        break;
      case 'product':
        if (!d.description || d.description.length > 200 || !['each','piece','box','pack','set','pair','kg','g','liter','meter','roll','pc','ea','mtr','pkg','ltr','metre','litre'].includes(d.unit)) issue('PRODUCT_CONSTRAINT', row, {});
        break;
      case 'pricehist': find('product', [d.prodcode], row); decimal(row, 'unitprice', 2, 0n, 999999999999n); break;
      case 'sales': {
        targetTable = 'sale'; target = { saleno: d.transno, saledate: d.salesdate, custno: d.custno, salesperson_empno: d.empno, salesperson_id: null, is_deleted: target.is_deleted };
        find('customer', [d.custno], row); const employee = find('employee', [d.empno], row);
        if (employee && (d.salesdate < employee.hiredate || (employee.sepdate !== null && d.salesdate >= employee.sepdate))) issue('SALE_OUTSIDE_EMPLOYMENT', row, { hiredate: employee.hiredate, sepdate: employee.sepdate });
        if (employee?.sepdate) issue('SEPARATED_EMPLOYEE_LIVE_RPC', row, { empno: d.empno, sepdate: employee.sepdate,
          reason: 'Live header/detail RPCs reject this employee on/after separation even for a valid historical sale.' }, 'warning');
        if (d.salesdate < '1000-01-01') issue('SALE_DATE_OUTSIDE_LIVE_RANGE', row, { salesdate: d.salesdate });
        break;
      }
      case 'salesdetail': {
        targetTable = 'sale_detail'; const sale = find('sales', [d.transno], row); find('product', [d.prodcode], row);
        const quantity = decimal(row, 'quantity', 6, 1n, 99999999999999999n);
        const prices = priceRows.filter((price) => price.data.prodcode === d.prodcode && sale && price.data.effdate <= sale.salesdate)
          .sort((a, b) => a.data.effdate < b.data.effdate ? 1 : a.data.effdate > b.data.effdate ? -1 : 0);
        const price = prices[0]; let amount = null;
        target = { id: stableUuid(row.table, row.key), saleno: d.transno, prodcode: d.prodcode, quantity: d.quantity, unitprice: price?.data.unitprice ?? null, is_deleted: target.is_deleted };
        evidence.unitprice = { kind: 'derived-from-pricehist', effectiveDate: price?.data.effdate ?? null, sourceLine: price?.line ?? null,
          saleDate: sale?.salesdate ?? null };
        if (!price) issue('NO_PRICE_ON_SALE_DATE', row, { saleDate: sale?.salesdate ?? null });
        else {
          const cents = decimal(price, 'unitprice', 2, 0n, 999999999999n);
          if (quantity !== null && cents !== null) amount = (quantity * cents + 500000n) / 1000000n;
        }
        evidence.lineTotal = amount === null ? null : money(amount);
        if (!target.is_deleted) totals.set(d.transno, amount === null || totals.get(d.transno) === null ? null : (totals.get(d.transno) ?? 0n) + amount);
        break;
      }
      case 'payment': {
        targetTable = 'sale_payment'; const sale = find('sales', [d.transno], row);
        target = { id: stableUuid(row.table, row.key), saleno: d.transno, payment_date: d.paydate, amount: d.amount, method: 'legacy',
          reference: null, request_id: stableUuid('payment-request', row.key), receipt_no: d.orno, is_deleted: target.is_deleted };
        evidence.method = { value: 'legacy', meaning: 'unspecified-in-source' };
        issue('MISSING_PAYMENT_METHOD', row, { reservedValue: 'legacy', reason: 'Source does not identify cash/card/bank_transfer/check/other.' }, 'warning');
        if (sale && d.paydate < sale.salesdate) issue('PAYMENT_BEFORE_SALE', row, { receiptDate: d.paydate, sale: d.transno, saleDate: sale.salesdate, treatment: 'preserve-authoritative-legacy-fact' }, 'warning');
        const amount = decimal(row, 'amount', 2, 1n, 999999999999n);
        if (!target.is_deleted) paid.set(d.transno, amount === null || paid.get(d.transno) === null ? null : (paid.get(d.transno) ?? 0n) + amount);
        break;
      }
    }
    target.stamp = null;
    if (['sale','sale_detail','sale_payment'].includes(targetTable)) {
      target.stamp_action = null; target.stamp_actor = null;
    }
    candidates.push({ ordinal: candidates.length + 1, sourceTable: row.table, sourceKey: row.key, sourceLine: row.line,
      sourceData: d, sourceMetadata: { stamp: d.stamp ?? null, actor: null, timestamp: null }, targetTable, targetData: target, evidence });
  }
  if (counts.salesdetail) issue('DERIVED_SALE_LINE_PRICES', null, { count: counts.salesdetail,
    reason: 'Source salesdetail has quantities only. Proposed prices use latest nondeleted pricehist on/before the unchanged sale date; they are not original stored snapshots.' }, 'warning');
  const saleTotals = parsed.rows.filter((row) => row.table === 'sales').map((row) => {
    const total = totals.get(row.data.transno) ?? (totals.has(row.data.transno) ? null : 0n);
    const payments = paid.get(row.data.transno) ?? (paid.has(row.data.transno) ? null : 0n);
    if (total !== null && total > 999999999999n) issue('SALE_TOTAL_OUTSIDE_CANONICAL_RANGE', row, { total: money(total) });
    if (total !== null && payments !== null && payments > total) issue('PAYMENTS_EXCEED_DERIVED_TOTAL', row,
      { total: money(total), paid: money(payments), excess: money(payments - total), treatment: 'preserve-credit-balance' }, 'warning');
    return { transaction: row.data.transno, total: total === null ? null : money(total), paid: payments === null ? null : money(payments),
      balance: total === null || payments === null ? null : money(total - payments) };
  });
  const issueCounts = {};
  for (const item of issues) issueCounts[item.code] = (issueCounts[item.code] ?? 0) + 1;
  const sourceSha256 = createHash('sha256').update(bytes).digest('hex');
  const payloadSha256 = createHash('sha256').update(candidates.map((row) => JSON.stringify(row)).join('\n')).digest('hex');
  return { formatVersion: 2, sourceName: 'HopeDB_audit.sql.txt', sourceSha256, payloadSha256,
    sourceBytes: bytes.length, expectedCounts, counts, ignoredStatements: parsed.ignoredStatements,
    mode: 'canonical-import-plan', readyForApplication: sourceSha256 === SOURCE_SHA256 && !issues.some((item) => item.severity === 'blocker'),
    legacyPolicy: { unspecifiedValue: 'legacy', sourceDates: 'preserve', creditBalances: 'preserve', absentSourceMetadata: null },
    literalStampCount: parsed.rows.filter((row) => row.data.stamp != null).length,
    issueCounts, issues, saleTotals, rows: candidates };
}

const sqlString = (value) => `E'${value.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;

export function renderSql(plan) {
  const { rows, ...manifest } = plan;
  const sha = sqlString(plan.sourceSha256); const version = plan.formatVersion;
  return `-- Generated by scripts/hope-reference.mjs from literal, allow-listed INSERT data only.
-- Source SHA-256: ${plan.sourceSha256}
-- STAGING ONLY: no canonical business rows/Auth accounts or legacy routines are applied.
-- Owner must set hope.reference_stage=approved explicitly; see docs/erp/reference-import.md.
BEGIN;
SET LOCAL standard_conforming_strings = on;
SET LOCAL search_path = pg_catalog;
DO $owner$
BEGIN
  IF current_setting('hope.reference_stage', true) IS DISTINCT FROM 'approved'
     OR current_user <> session_user
     OR NOT EXISTS (SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba
       WHERE d.datname=current_database() AND r.rolname=current_user) THEN
    RAISE EXCEPTION 'Explicit staging approval and an unimpersonated database owner are required.' USING ERRCODE='42501';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner
      WHERE n.nspname='hope_reference' AND r.rolname<>current_user) THEN
    RAISE EXCEPTION 'Existing staging schema belongs to another owner.' USING ERRCODE='42501';
  END IF;
END;
$owner$;
CREATE SCHEMA IF NOT EXISTS hope_reference;
REVOKE ALL ON SCHEMA hope_reference FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS hope_reference.batches (
  source_sha256 text NOT NULL, format_version integer NOT NULL,
  manifest jsonb NOT NULL, PRIMARY KEY(source_sha256,format_version)
);
CREATE TABLE IF NOT EXISTS hope_reference.rows (
  source_sha256 text NOT NULL, format_version integer NOT NULL, ordinal integer NOT NULL,
  data jsonb NOT NULL, serialized text, PRIMARY KEY(source_sha256,format_version,ordinal),
  FOREIGN KEY(source_sha256,format_version) REFERENCES hope_reference.batches
);
REVOKE ALL ON ALL TABLES IN SCHEMA hope_reference FROM PUBLIC, anon, authenticated, service_role;
CREATE TEMP TABLE hope_reference_input(data jsonb NOT NULL,serialized text NOT NULL) ON COMMIT DROP;
REVOKE ALL ON pg_temp.hope_reference_input FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO pg_temp.hope_reference_input(data,serialized)
SELECT serialized::jsonb,serialized FROM (VALUES
${rows.map((row) => `(${sqlString(JSON.stringify(row))})`).join(',\n')}) AS source(serialized);
-- Manifest includes every exact incompatibility and the derived per-sale totals.
INSERT INTO hope_reference.batches(source_sha256,format_version,manifest)
VALUES (${sha},${version},${sqlString(JSON.stringify(manifest))}::jsonb)
ON CONFLICT DO NOTHING;
INSERT INTO hope_reference.rows(source_sha256,format_version,ordinal,data,serialized)
SELECT ${sha},${version},(data->>'ordinal')::integer,data,serialized FROM pg_temp.hope_reference_input
ON CONFLICT DO NOTHING;
-- DO NOTHING never conceals a differing existing row or a partial/stale batch.
DO $verify$
BEGIN
  IF (SELECT manifest FROM hope_reference.batches WHERE source_sha256=${sha} AND format_version=${version})
       IS DISTINCT FROM ${sqlString(JSON.stringify(manifest))}::jsonb
     OR (SELECT count(*) FROM hope_reference.rows WHERE source_sha256=${sha} AND format_version=${version}) <> ${rows.length}
     OR (SELECT count(*) FROM pg_temp.hope_reference_input) <> ${rows.length}
     OR EXISTS (SELECT 1 FROM pg_temp.hope_reference_input i LEFT JOIN hope_reference.rows r
       ON r.source_sha256=${sha} AND r.format_version=${version} AND r.ordinal=(i.data->>'ordinal')::integer
       WHERE r.data IS DISTINCT FROM i.data OR r.serialized IS DISTINCT FROM i.serialized)
     OR (SELECT encode(sha256(convert_to(string_agg(serialized,E'\\n' ORDER BY ordinal),'UTF8')),'hex')
         FROM hope_reference.rows WHERE source_sha256=${sha} AND format_version=${version}) IS DISTINCT FROM ${sqlString(plan.payloadSha256)} THEN
    RAISE EXCEPTION 'Staged batch differs; no existing values were overwritten.' USING ERRCODE='23514';
  END IF;
END;
$verify$;
SELECT source_sha256,format_version,manifest->'counts' AS source_counts,
  manifest->'issueCounts' AS incompatibilities,manifest->>'mode' AS mode
FROM hope_reference.batches WHERE source_sha256=${sha} AND format_version=${version};
COMMIT;
`;
}

async function main() {
  const [source, mode] = process.argv.slice(2);
  if (!source || (mode && !['--write', '--check'].includes(mode)) || process.argv.length > 4) {
    throw new Error('Usage: node scripts/hope-reference.mjs <original HopeDB_audit.sql.txt> [--write|--check]');
  }
  const input = await readFile(source);
  const hash = createHash('sha256').update(input).digest('hex');
  if (hash !== SOURCE_SHA256) throw new Error(`Source SHA-256 mismatch: expected ${SOURCE_SHA256}, got ${hash}. No output written.`);
  const plan = buildPlan(input);
  const output = new URL('../supabase/reference-data.sql', import.meta.url);
  if (mode === '--write') await writeFile(output, renderSql(plan), 'utf8');
  if (mode === '--check' && await readFile(output, 'utf8') !== renderSql(plan)) throw new Error('supabase/reference-data.sql differs from this source/generator.');
  const { rows, saleTotals, issues, ...summary } = plan;
  console.log(JSON.stringify({ ...summary, issues, ...(mode ? { artifact: output.pathname, check: mode } : {} ) }, null, 2));
  if (Object.hasOwn(plan.issueCounts, 'SOURCE_COUNT_MISMATCH')) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
