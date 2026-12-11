import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { expectedTables, quoteIdent, sha256 } from './public-snapshot.mjs';

export const projectRef = 'yzdkyfdbgjyzfupmsjbx';
// The original cutover receipts cover these exact 40 sources. Later releases
// use the incremental upgrade operator; never reinterpret a prior receipt.
export const baselineLastMigration = '20261211110000_payment_balance_compatibility.sql';
export const legacyVersions = ['202610260001', ...Array.from({ length: 8 }, (_, i) => `20261027000${i + 1}`), '202611231300', '202611231400', '202612100001'];
export const erpTables = ['audit_log', 'customer', 'department', 'employee', 'employee_job_history', 'erp_right_aliases', 'erp_rights', 'job', 'jobhistory', 'pricehist', 'product', 'product_prices', 'products', 'roles', 'sale', 'sale_detail', 'sale_payment', 'user_email_changes', 'user_modules', 'user_password_setup', 'user_rights', 'users'];
const root = fileURLToPath(new URL('../', import.meta.url));
export const artifactRoot = join(homedir(), 'AppData', 'Local', 'Temp', 'opencode', 'hope-erp-cutover');
const literal = (value) => {
  let tag = `$hope_${sha256(value).slice(0, 16)}$`;
  while (value.includes(tag)) tag = tag.replace(/\$$/, 'x$');
  return `${tag}${value}${tag}`;
};
class CutoverError extends Error {}
const fail = (message) => { throw new CutoverError(message); };
const same = isDeepStrictEqual;

// A lexical splitter, not a SQL rewriter. Quoted bodies/identifiers, escape
// strings and nested comments are consumed whole; only outside semicolons split.
export function splitSql(source) {
  if (source.includes('\0')) fail('NUL in SQL source');
  const statements = [];
  let tokens = [], start = 0, i = 0;
  const emit = (end) => {
    if (tokens.length) statements.push({ sql: source.slice(start, end), tokens });
    tokens = []; start = end;
  };
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    if (source.startsWith('--', i)) {
      const end = source.indexOf('\n', i + 2); i = end < 0 ? source.length : end + 1; continue;
    }
    if (source.startsWith('/*', i)) {
      i += 2; let depth = 1;
      while (i < source.length && depth) {
        if (source.startsWith('/*', i)) { depth++; i += 2; }
        else if (source.startsWith('*/', i)) { depth--; i += 2; }
        else i++;
      }
      if (depth) fail('Unterminated SQL comment');
      continue;
    }
    if (source[i] === ';') { i++; emit(i); continue; }
    if (source[i] === '\\') fail('psql commands are unsupported');
    const tokenStart = i;
    const escaped = /^[eE]'/.test(source.slice(i, i + 2));
    if (escaped || source[i] === "'" || source[i] === '"') {
      if (escaped) i++;
      const quote = source[i++]; let closed = false;
      while (i < source.length) {
        if (escaped && source[i] === '\\') { i += 2; continue; }
        if (source[i] === quote) {
          if (source[i + 1] === quote) { i += 2; continue; }
          i++; closed = true; break;
        }
        i++;
      }
      if (!closed) fail('Unterminated SQL quote');
      tokens.push({ type: quote === '"' ? 'identifier' : 'string', value: source.slice(tokenStart, i) });
      continue;
    }
    const dollar = /^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/.exec(source.slice(i));
    if (dollar) {
      const bodyStart = i + dollar[0].length;
      const end = source.indexOf(dollar[0], bodyStart);
      if (end < 0) fail('Unterminated SQL dollar quote');
      i = end + dollar[0].length;
      tokens.push({ type: 'body', value: source.slice(bodyStart, end) });
      continue;
    }
    const word = /^[A-Za-z_\u0080-\uffff][A-Za-z_0-9$\u0080-\uffff]*/.exec(source.slice(i));
    if (word) { i += word[0].length; tokens.push({ type: 'word', value: word[0].toUpperCase() }); }
    else { tokens.push({ type: 'symbol', value: source[i++] }); }
  }
  emit(source.length);
  return statements;
}

export function migrationStatements(source) {
  let statements = splitSql(source);
  const words = (statement) => statement.tokens.map((token) => token.value).join(' ');
  if (statements[0] && words(statements[0]) === 'BEGIN') {
    if (statements.length < 3 || words(statements.at(-1)) !== 'COMMIT') fail('Unmatched outer migration transaction');
    statements = statements.slice(1, -1);
  }
  if (!statements.length) fail('Empty migration');
  for (const statement of statements) {
    const code = statement.tokens.filter((token) => token.type === 'word').map((token) => token.value);
    const first = statement.tokens[0];
    if (first.type !== 'word' || !['CREATE', 'ALTER', 'DROP', 'GRANT', 'REVOKE', 'COMMENT', 'INSERT', 'UPDATE', 'DO'].includes(first.value)) {
      fail('Unsupported top-level SQL (including transaction control)');
    }
    if (code.includes('PROCEDURE') || code.includes('CONCURRENTLY') || code.includes('ATOMIC')
        || code.includes('SYSTEM') || code.includes('SUBSCRIPTION') || code.includes('TABLESPACE') || code.includes('DATABASE')) {
      fail('Unsupported procedure or nontransactional SQL');
    }
    if (first.value === 'CREATE' && code[1] === 'EXTENSION'
        && !/^CREATE EXTENSION IF NOT EXISTS PG_TRGM WITH SCHEMA EXTENSIONS$/.test(code.join(' '))) {
      fail('Only the reviewed pg_trgm extension is supported');
    }
    if (first.value === 'DO' || /^CREATE (?:OR REPLACE )?FUNCTION\b/.test(code.join(' '))) {
      const language = code.indexOf('LANGUAGE');
      if (language >= 0 && !['SQL', 'PLPGSQL'].includes(code[language + 1])) fail('Unsupported routine language');
      const bodies = statement.tokens.filter((token) => token.type === 'body');
      if (!bodies.length) fail('Routine bodies must use dollar quotes');
      for (const body of bodies) {
        const bodyTokens = splitSql(body.value).flatMap((part) => part.tokens);
        if (bodyTokens.some((token) => token.type === 'word' && ['COMMIT', 'ROLLBACK', 'ABORT', 'SAVEPOINT', 'RELEASE', 'CALL'].includes(token.value))) {
          fail('Transaction control/procedure call in a routine is unsupported');
        }
      }
    }
  }
  return statements.map((statement) => statement.sql.trim());
}

export async function loadMigrations() {
  const directory = join(root, 'supabase', 'migrations');
  const files = (await readdir(directory)).filter((file) => file.endsWith('.sql') && file <= baselineLastMigration).sort();
  if (files.length !== 40 || files.some((file) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(file))) fail('Expected exactly 40 reviewed ERP migration files');
  const result = [];
  for (const file of files) {
    const bytes = await readFile(join(directory, file));
    const source = bytes.toString('utf8');
    if (!Buffer.from(source).equals(bytes)) fail(`Invalid UTF-8 migration: ${file}`);
    const [, version, name] = /^(\d{14})_(.+)\.sql$/.exec(file);
    if (result.some((migration) => migration.version === version) || legacyVersions.includes(version)) fail('Migration version collision');
    result.push({ file, version, name, sha256: sha256(bytes), bytes: bytes.length, source, statements: migrationStatements(source) });
  }
  return result;
}
const manifest = (migrations) => migrations.map(({ file, version, name, sha256: hash, bytes }) => ({ file, version, name, sha256: hash, bytes }));
const sqlArray = (values) => `ARRAY[${values.map(literal).join(',')}]::text[]`;
const hashSql = (text) => `encode(pg_catalog.sha256(convert_to((${text})::text,'UTF8')),'hex')`;
const oldNames = sqlArray(expectedTables);
const newNames = sqlArray(erpTables);
const legacy = sqlArray(legacyVersions);

// Only hashes and schema identities leave PostgreSQL. Never serialize raw rows,
// Auth identities, migration bodies or pg_get_functiondef into a response.
export function stateSql(migrations, catalogueTables = expectedTables) {
  const tableData = expectedTables.map((name) => `SELECT '${name}'::text AS name,count(*)::text AS count,
    md5(coalesce(string_agg(rowtext,E'\\n' ORDER BY rowtext COLLATE "C"),'')) AS md5
    FROM (SELECT row_to_json(t)::text rowtext FROM public.${quoteIdent(name)} t) r`).join('\nUNION ALL\n');
  return `WITH funcs AS MATERIALIZED (
    SELECT p.* FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prokind IN ('f','p') AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
  ), objects AS (
    SELECT 'routine'::text kind,format('public.%I(%s)',p.proname,pg_get_function_identity_arguments(p.oid)) AS key,
      p.oid::text AS oid,${hashSql("jsonb_build_array(pg_get_functiondef(p.oid),p.proowner,p.proacl,p.proconfig,p.prokind)")} AS sha256 FROM funcs p
    UNION ALL SELECT 'trigger',format('%I.%I/%I',n.nspname,c.relname,t.tgname),t.oid::text,
      ${hashSql("jsonb_build_array(pg_get_triggerdef(t.oid),to_jsonb(t))")} FROM pg_catalog.pg_trigger t
      JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE NOT t.tgisinternal AND (n.nspname='public' OR t.tgfoid IN (SELECT oid FROM funcs))
    UNION ALL SELECT 'table',format('public.%I',c.relname),c.oid::text,
      ${hashSql(`jsonb_build_array(c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.relpersistence,c.relreplident,c.reloptions,
        (SELECT jsonb_agg(jsonb_build_array(a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attidentity,a.attgenerated,a.attcollation,a.attacl,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum)
          FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
        (SELECT jsonb_agg(jsonb_build_array(k.oid,k.conname,pg_get_constraintdef(k.oid)) ORDER BY k.conname) FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid),
        (SELECT jsonb_agg(jsonb_build_array(i.indexrelid,pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready) ORDER BY i.indexrelid) FROM pg_catalog.pg_index i WHERE i.indrelid=c.oid),
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.polname) FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid),
        (SELECT jsonb_agg(jsonb_build_array(t.oid,pg_get_triggerdef(t.oid),to_jsonb(t)) ORDER BY t.tgname) FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal))`)}
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(${sqlArray(catalogueTables)})
    UNION ALL SELECT 'schema','public',n.oid::text,${hashSql('jsonb_build_array(n.nspowner,n.nspacl)')} FROM pg_catalog.pg_namespace n WHERE n.nspname='public'
    UNION ALL SELECT 'default-acl',d.oid::text,d.oid::text,${hashSql('to_jsonb(d)')} FROM pg_catalog.pg_default_acl d
      WHERE d.defaclnamespace=0 OR d.defaclnamespace='public'::regnamespace
  ), fingerprints AS (${tableData}), ledger AS (
    SELECT m.version,${hashSql('to_jsonb(m)')} sha256,
      CASE WHEN m.version=ANY(${sqlArray(migrations.map((m) => m.version))}) THEN
        jsonb_build_object('name',m.name,'statement_count',cardinality(m.statements),'source_sha256',
          CASE WHEN cardinality(m.statements)=1 THEN ${hashSql('m.statements[1]')} ELSE NULL END) ELSE NULL END erp
    FROM supabase_migrations.schema_migrations m
  ) SELECT jsonb_build_object('database',current_database(),'role',current_user,'session_role',session_user,
    'database_owner',(SELECT pg_get_userbyid(datdba) FROM pg_catalog.pg_database WHERE datname=current_database()),
    'server_version_num',current_setting('server_version_num'),'read_only',current_setting('transaction_read_only'),
    'tables',(SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]'::jsonb) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','f')),
    'reference_tables',(SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]'::jsonb) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='hope_reference' AND c.relkind IN ('r','p','f')),
    'fingerprints',(SELECT jsonb_agg(to_jsonb(f) ORDER BY name) FROM fingerprints f),
    'objects',(SELECT jsonb_agg(to_jsonb(o) ORDER BY kind COLLATE "C",key COLLATE "C") FROM objects o),
    'ledger',(SELECT jsonb_agg(to_jsonb(l) ORDER BY version) FROM ledger l))`;
}
const settings = `SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s';
SET LOCAL idle_in_transaction_session_timeout='180s'; SET LOCAL search_path=pg_catalog;
SET LOCAL standard_conforming_strings=on; SET LOCAL timezone='UTC'; SET LOCAL datestyle='ISO, YMD';
SET LOCAL intervalstyle='postgres'; SET LOCAL extra_float_digits=3; SET LOCAL client_min_messages=error;`;

export function preflightSql(migrations) {
  return `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n${settings}\n${stateSql(migrations)}::text AS cutover_text;\nROLLBACK;\n`;
}

function stateProjection(state) {
  return { fingerprints: state.fingerprints, objects: state.objects, legacy: state.ledger.filter((entry) => legacyVersions.includes(entry.version)) };
}
function validateReceipt(receipt, migrations) {
  if (receipt.format !== 'hope-erp-cutover-v1' || receipt.project_ref !== projectRef || !same(receipt.migrations, manifest(migrations))
      || !['rolled-back-verified', 'committed-verified'].includes(receipt.status)
      || !Array.isArray(receipt.baseline?.objects) || !receipt.baseline.objects.length
      || !Array.isArray(receipt.baseline?.legacy) || !same(receipt.baseline.legacy.map((entry) => entry.version), legacyVersions)
      || !Array.isArray(receipt.baseline?.fingerprints) || !same(receipt.baseline.fingerprints.map((entry) => entry.name), expectedTables)) fail('Receipt/source/status mismatch');
}
export function validateState(state, migrations, receipt) {
  if (state.database !== 'postgres' || state.role !== 'postgres' || state.session_role !== 'postgres'
      || state.database_owner !== 'postgres' || state.server_version_num !== '170012') fail('Target database/version/owner mismatch');
  if (!Array.isArray(state.ledger) || !Array.isArray(state.objects) || !Array.isArray(state.fingerprints)) fail('Invalid preflight shape');
  const old = state.ledger.filter((entry) => legacyVersions.includes(entry.version));
  if (!same(old.map((entry) => entry.version), legacyVersions)) fail('Legacy ledger must contain exactly the 12 approved versions');
  const applied = state.ledger.filter((entry) => !legacyVersions.includes(entry.version));
  if (applied.length !== 0 && applied.length !== migrations.length) fail('Partial or unknown ERP ledger; manual reconciliation required');
  if (applied.length) {
    if (!receipt) fail('Already-applied ERP requires the original private receipt');
    for (const migration of migrations) {
      const row = applied.find((entry) => entry.version === migration.version);
      if (!row || row.erp?.name !== migration.name || row.erp?.statement_count !== 1 || row.erp?.source_sha256 !== migration.sha256) fail('Applied ERP ledger/source mismatch');
    }
  }
  const tables = [...expectedTables, ...(applied.length ? erpTables : [])].sort();
  if (!same(state.tables, tables) || !same(state.reference_tables, applied.length ? ['applications', 'batches', 'rows'] : [])) fail('Unexpected pre-existing canonical table state');
  if (!same(state.fingerprints.map((entry) => entry.name), expectedTables)
      || state.fingerprints.some((entry) => !/^\d+$/.test(entry.count) || !/^[0-9a-f]{32}$/.test(entry.md5))) fail('Original table fingerprint missing');
  if (receipt) {
    validateReceipt(receipt, migrations);
    if (!same(old, receipt.baseline.legacy)) fail('Legacy ledger differs from prior receipt');
    for (const object of receipt.baseline.objects) {
      if (!state.objects.some((current) => same(current, object))) fail('Original routine/trigger/catalog differs from prior receipt');
    }
  } else {
    if (!state.objects.some((object) => object.kind === 'routine' && object.key === 'public.handle_new_user()')
        || !state.objects.some((object) => object.kind === 'trigger' && object.key === 'auth.users/on_auth_user_created')
        || state.objects.some((object) => /hope_preserved_auth_signup|public\.erp_|\/erp_/.test(object.key))) fail('Unexpected signup/canonical routine state');
  }
  return applied.length ? 'already-applied' : 'pending';
}

export function buildCutoverSql(migrations, { apply = false, preflight = null, receipt = null } = {}) {
  if (apply && !receipt) fail('Apply requires a verified dry-run receipt');
  if (receipt) validateReceipt(receipt, migrations);
  if (preflight) validateState(preflight, migrations, receipt);
  const base = receipt?.baseline ?? (preflight ? stateProjection(preflight) : null);
  const expectedManifest = manifest(migrations);
  const blocks = migrations.map((migration) => `
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=${literal(migration.version)}) THEN
    ${migration.statements.map((statement) => `EXECUTE ${literal(statement)};`).join('\n    ')}
    INSERT INTO supabase_migrations.schema_migrations(version,name,statements)
      VALUES (${literal(migration.version)},${literal(migration.name)},ARRAY[${literal(migration.source)}]::text[]);
  END IF;`).join('\n');
  const baselineSql = base ? `${literal(JSON.stringify(base))}::jsonb` : 'NULL::jsonb';
  const expectedSql = preflight ? `${literal(JSON.stringify(stateProjection(preflight)))}::jsonb` : 'NULL::jsonb';
  const body = `DECLARE before_state jsonb; after_state jsonb; old_state jsonb; expected_state jsonb := ${expectedSql};
  saved_base jsonb := ${baselineSql}; baseline jsonb; migration_row record; applied integer;
BEGIN
  IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres'
     OR current_setting('server_version_num')<>'170012'
     OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_database WHERE datname=current_database() AND pg_get_userbyid(datdba)=session_user)
  THEN RAISE EXCEPTION 'CUTOVER_TARGET'; END IF;
  IF NOT pg_try_advisory_xact_lock(721904732) THEN RAISE EXCEPTION 'CUTOVER_BUSY'; END IF;
  LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE ${expectedTables.map((name) => `public.${quoteIdent(name)}`).join(',')} IN SHARE MODE;
  LOCK TABLE supabase_migrations.schema_migrations IN EXCLUSIVE MODE;
  ${stateSql(migrations)} INTO before_state;
  IF (SELECT jsonb_agg(value->>'version' ORDER BY value->>'version') FROM jsonb_array_elements(before_state->'ledger') WHERE value->>'version'=ANY(${legacy})) IS DISTINCT FROM to_jsonb(${legacy})
  THEN RAISE EXCEPTION 'CUTOVER_LEGACY_VERSIONS'; END IF;
  SELECT count(*) INTO applied FROM supabase_migrations.schema_migrations WHERE NOT version=ANY(${legacy});
  IF applied NOT IN (0,${migrations.length}) OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE NOT version=ANY(${legacy} || ${sqlArray(migrations.map((migration) => migration.version))}))
  THEN RAISE EXCEPTION 'CUTOVER_PARTIAL_LEDGER'; END IF;
  IF (before_state->'tables') IS DISTINCT FROM
     (SELECT jsonb_agg(name ORDER BY name) FROM unnest(${oldNames} || CASE WHEN applied=0 THEN ARRAY[]::text[] ELSE ${newNames} END) name)
     OR before_state->'reference_tables' IS DISTINCT FROM (CASE WHEN applied=0 THEN '[]'::jsonb ELSE '["applications","batches","rows"]'::jsonb END)
  THEN RAISE EXCEPTION 'CUTOVER_CANONICAL_STATE'; END IF;
  FOR migration_row IN SELECT value FROM jsonb_array_elements(${literal(JSON.stringify(expectedManifest))}::jsonb) LOOP
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=migration_row.value->>'version') AND NOT EXISTS (
      SELECT 1 FROM supabase_migrations.schema_migrations m WHERE m.version=migration_row.value->>'version' AND m.name=migration_row.value->>'name'
        AND cardinality(m.statements)=1 AND ${hashSql('m.statements[1]')}=migration_row.value->>'sha256'
    ) THEN RAISE EXCEPTION 'CUTOVER_SOURCE_MISMATCH'; END IF;
  END LOOP;
  IF applied>0 AND saved_base IS NULL THEN RAISE EXCEPTION 'CUTOVER_RECEIPT_REQUIRED'; END IF;
  old_state := jsonb_build_object('fingerprints',before_state->'fingerprints','objects',before_state->'objects','legacy',
    (SELECT jsonb_agg(value ORDER BY value->>'version') FROM jsonb_array_elements(before_state->'ledger') WHERE value->>'version'=ANY(${legacy})));
  IF expected_state IS NOT NULL AND old_state IS DISTINCT FROM expected_state THEN RAISE EXCEPTION 'CUTOVER_PREFLIGHT_DRIFT'; END IF;
  baseline := coalesce(saved_base,old_state);
  IF old_state->'legacy' IS DISTINCT FROM baseline->'legacy' THEN RAISE EXCEPTION 'CUTOVER_LEGACY_DRIFT'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(baseline->'objects') b WHERE NOT (before_state->'objects') @> jsonb_build_array(b))
  THEN RAISE EXCEPTION 'CUTOVER_ORIGINAL_OBJECT_DRIFT'; END IF;
  IF applied=0 AND (NOT EXISTS(SELECT 1 FROM jsonb_array_elements(before_state->'objects') o WHERE o->>'key'='public.handle_new_user()')
     OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(before_state->'objects') o WHERE o->>'key'='auth.users/on_auth_user_created')
     OR EXISTS(SELECT 1 FROM jsonb_array_elements(before_state->'objects') o WHERE o->>'key' LIKE '%hope_preserved_auth_signup%' OR o->>'key' LIKE 'public.erp_%'))
  THEN RAISE EXCEPTION 'CUTOVER_SIGNUP_STATE'; END IF;
  -- All schema statements and all ${migrations.length} ledger rows share this owner transaction.
${blocks}
  ${stateSql(migrations)} INTO after_state;
  IF before_state->'fingerprints' IS DISTINCT FROM after_state->'fingerprints' THEN RAISE EXCEPTION 'CUTOVER_ROWS_CHANGED'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(baseline->'objects') b WHERE NOT (after_state->'objects') @> jsonb_build_array(b))
  THEN RAISE EXCEPTION 'CUTOVER_ORIGINAL_OBJECT_CHANGED'; END IF;
  IF (SELECT jsonb_agg(value ORDER BY value->>'version') FROM jsonb_array_elements(after_state->'ledger') WHERE value->>'version'=ANY(${legacy})) IS DISTINCT FROM baseline->'legacy'
     OR jsonb_array_length(after_state->'ledger')<>${legacyVersions.length + migrations.length}
     OR (SELECT count(*) FROM public.erp_rights)<>41
     OR to_regprocedure('public.erp_handle_new_user()') IS NULL
     OR to_regprocedure('public.hope_preserved_auth_signup()') IS NOT NULL
     OR after_state->'tables' IS DISTINCT FROM (SELECT jsonb_agg(name ORDER BY name) FROM unnest(${oldNames} || ${newNames}) name)
     OR after_state->'reference_tables'<>'["applications","batches","rows"]'::jsonb
  THEN RAISE EXCEPTION 'CUTOVER_RECONCILIATION'; END IF;
  FOR migration_row IN SELECT value FROM jsonb_array_elements(${literal(JSON.stringify(expectedManifest))}::jsonb) LOOP
    IF NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations m WHERE m.version=migration_row.value->>'version' AND m.name=migration_row.value->>'name'
      AND cardinality(m.statements)=1 AND ${hashSql('m.statements[1]')}=migration_row.value->>'sha256') THEN RAISE EXCEPTION 'CUTOVER_LEDGER_RECONCILIATION'; END IF;
  END LOOP;
  INSERT INTO pg_temp.hope_cutover_result VALUES(jsonb_build_object('format','hope-erp-cutover-v1','project_ref','${projectRef}',
    'status','${apply ? 'commit-requested' : 'rollback-requested'}','already_applied',applied>0,
    'baseline',baseline,'before_fingerprints',before_state->'fingerprints','after_fingerprints',after_state->'fingerprints',
    'ledger_count',jsonb_array_length(after_state->'ledger'),'migrations',${literal(JSON.stringify(expectedManifest))}::jsonb));
END;`;
  return `-- Exact-target Hope ERP cutover; source manifest SHA-256 ${sha256(JSON.stringify(expectedManifest))}.
-- Run only through the documented fixed-ref CLI command. Source wrappers are data in the ledger.
BEGIN ISOLATION LEVEL READ COMMITTED;
${settings}
CREATE TEMP TABLE hope_cutover_result(payload jsonb NOT NULL) ON COMMIT DROP;
DO ${literal(body)};
SELECT payload::text AS cutover_text FROM pg_temp.hope_cutover_result;
${apply ? 'COMMIT' : 'ROLLBACK'};
`;
}

export function queryArgs(file) {
  return ['db', 'query', '--linked', '--project-ref', projectRef, '--file', file, '--output-format', 'json', '--agent', 'yes', '--log-level', 'none'];
}
export function parseArgs(args) {
  let mode = '--dry-run', explicitMode = false, prepare = false, receiptPath = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['--dry-run', '--apply', '--preflight'].includes(arg)) {
      if (explicitMode) fail('Choose one cutover mode'); mode = arg; explicitMode = true;
    } else if (arg === '--prepare' && !prepare) prepare = true;
    else if (arg === '--receipt' && !receiptPath && args[i + 1] && !args[i + 1].startsWith('--')) receiptPath = args[++i];
    else fail('Usage: node scripts/erp-cutover.mjs [--preflight|--dry-run|--apply] [--prepare] [--receipt <private-receipt.json>]');
  }
  if (mode === '--apply' && !receiptPath) fail('Apply requires --receipt from the verified dry run');
  return { mode, prepare, receiptPath };
}
export async function checkLink(checkout = root) {
  const config = await readFile(join(checkout, 'supabase', 'config.toml'), 'utf8');
  if (!/^\s*project_id\s*=\s*"hope-inc-erp"\s*$/m.test(config)) fail('Unexpected checkout Supabase config');
  const refs = [];
  for (const file of ['linked-project.json', 'project-ref']) {
    let text;
    try { text = await readFile(join(checkout, 'supabase', '.temp', file), 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') continue; fail('Cannot read Supabase link metadata'); }
    if (file === 'linked-project.json') {
      try { refs.push(JSON.parse(text)?.ref); }
      catch { fail('Malformed Supabase link metadata'); }
    } else refs.push(text.trim());
  }
  if (!refs.length) fail('Missing Supabase link metadata; establish and review the exact link first');
  if (refs.some((ref) => ref !== projectRef)) fail('Linked Supabase project mismatch');
}
const privateWrite = async (file, value) => {
  const bytes = typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`;
  await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
  if (sha256(await readFile(file)) !== sha256(bytes)) fail('Artifact write verification failed');
};
async function readReceipt(file) {
  const path = await realpath(file);
  const base = await realpath(artifactRoot);
  const child = relative(base, path);
  if (!child || child.startsWith('..') || isAbsolute(child)) fail('Receipt must be inside the approved cutover artifact directory');
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { fail('Invalid private receipt'); }
}
export function decodeResult(stdout) {
  try {
    const result = JSON.parse(stdout);
    if (result.error || !Array.isArray(result.rows) || result.rows.length !== 1) fail('Unexpected CLI result');
    const text = result.rows[0].cutover_text;
    return typeof text === 'string' ? JSON.parse(text) : fail('CLI must return cutover text');
  } catch { fail('Unrecognized CLI response; raw response withheld'); }
}
const sqlStates = new Set(('0A000 08000 08001 08003 08004 08006 08P01 22001 22003 22007 22008 22012 22023 22P02 '
  + '23502 23503 23505 23514 25001 25006 25P02 2D000 34000 3F000 40001 40P01 42501 42601 42703 42704 42710 '
  + '42804 42809 42883 42P01 42P07 53100 53200 53300 53400 55P03 57014 57P01 57P02 57P03 58000 58030 58P01 P0001 P0002 XX000 XX001 XX002').split(' '));
const cutoverMarkers = new Set(('TARGET BUSY LEGACY_VERSIONS PARTIAL_LEDGER CANONICAL_STATE SOURCE_MISMATCH RECEIPT_REQUIRED '
  + 'PREFLIGHT_DRIFT LEGACY_DRIFT ORIGINAL_OBJECT_DRIFT SIGNUP_STATE ROWS_CHANGED ORIGINAL_OBJECT_CHANGED RECONCILIATION LEDGER_RECONCILIATION').split(' ').map((name) => `CUTOVER_${name}`));
export function safeQueryDiagnostics(result, migrationFiles = []) {
  const diagnostics = {};
  const inspect = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 6) return;
    if (Array.isArray(value)) { value.slice(0, 20).forEach((entry) => inspect(entry, depth + 1)); return; }
    for (const key of ['code', 'sqlstate', 'sql_state']) {
      if (sqlStates.has(value[key])) diagnostics.sqlstate ??= value[key];
    }
    // Only fixed tokens may be extracted from a structured error's message.
    // Do not copy arbitrary code/message/detail/query values or parse bare logs.
    for (const key of ['message', 'error']) {
      if (typeof value[key] !== 'string') continue;
      const state = /\bSQLSTATE[\s:=()]*([0-9A-Z]{5})\b/.exec(value[key])?.[1];
      if (sqlStates.has(state)) diagnostics.sqlstate ??= state;
      const marker = /\bCUTOVER_[A-Z_]+\b/.exec(value[key])?.[0];
      if (cutoverMarkers.has(marker)) diagnostics.marker ??= marker;
    }
    for (const key of ['migration', 'filename', 'file']) {
      if (migrationFiles.includes(value[key])) diagnostics.migration ??= value[key];
    }
    for (const key of ['error', 'errors', 'cause', 'data', 'details']) inspect(value[key], depth + 1);
  };
  for (const text of [result.stdout, result.stderr]) {
    if (typeof text !== 'string') continue;
    try { inspect(JSON.parse(text)); } catch { /* Non-JSON diagnostics stay private. */ }
  }
  return diagnostics;
}
export async function query(file, runCli = spawnSync, verifyLink = checkLink) {
  await verifyLink();
  const cli = join(root, 'node_modules', 'supabase', 'dist', 'supabase.js');
  const environment = { ...process.env };
  delete environment.SUPABASE_CLI_BINARY_OVERRIDE;
  const result = runCli(process.execPath, [cli, ...queryArgs(file)], {
    cwd: root, encoding: 'utf8', timeout: 180_000, maxBuffer: 8 * 1024 * 1024,
    windowsHide: true, shell: false, env: environment,
  });
  // CLI errors can contain values/SQL/auth headers. Emit fixed tokens only.
  const transportFailure = async () => {
    const files = (await readdir(join(root, 'supabase', 'migrations'))).filter((name) => /^\d{14}_[a-z0-9_]+\.sql$/.test(name));
    const diagnostics = safeQueryDiagnostics(result, files);
    fail(`CLI transport failed${Object.keys(diagnostics).length ? `; diagnostics=${JSON.stringify(diagnostics)}` : ''}; database outcome unknown. Use a read-only preflight and retained prepared receipt before any retry.`);
  };
  if (result.status !== 0 || result.error) return transportFailure();
  try { return decodeResult(result.stdout); }
  catch { return transportFailure(); }
}

export async function main(args = process.argv.slice(2), executeQuery = query) {
  const options = parseArgs(args);
  const migrations = await loadMigrations();
  const receipt = options.receiptPath ? await readReceipt(options.receiptPath) : null;
  if (receipt) validateReceipt(receipt, migrations);
  await mkdir(artifactRoot, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(artifactRoot, 'run-'));
  try {
  const preflightFile = join(directory, 'preflight.sql');
  await privateWrite(preflightFile, preflightSql(migrations));
  const command = (file) => [process.execPath, join(root, 'node_modules', 'supabase', 'dist', 'supabase.js'), ...queryArgs(file)];
  if (options.prepare) {
    const file = join(directory, options.mode === '--apply' ? 'apply.sql' : 'dry-run.sql');
    if (options.mode !== '--preflight') await privateWrite(file, buildCutoverSql(migrations, { apply: options.mode === '--apply', receipt }));
    await privateWrite(join(directory, 'prepared.json'), { status: 'prepared-only; no SQL executed', project_ref: projectRef, migrations: manifest(migrations) });
    return { status: 'prepared-only; no SQL executed', directory, preflightCommand: command(preflightFile), ...(options.mode !== '--preflight' ? { cutoverCommand: command(file), sql_sha256: sha256(await readFile(file)) } : {}) };
  }
  const preflight = await executeQuery(preflightFile);
  if (preflight.read_only !== 'on') fail('Preflight was not read-only');
  const state = validateState(preflight, migrations, receipt);
  await privateWrite(join(directory, 'preflight.json'), preflight);
  if (options.mode === '--preflight') return { status: state, directory, project_ref: projectRef, ledgerCount: preflight.ledger.length, tables: preflight.fingerprints };
  // An apply may only use the bytes that completed a dry run. A repeat with a
  // committed receipt reconciles ledger/catalog without replaying any migration.
  if (options.mode === '--apply' && !['rolled-back-verified', 'committed-verified'].includes(receipt?.status)) fail('Apply requires a verified cutover receipt');
  const sql = buildCutoverSql(migrations, { apply: options.mode === '--apply', preflight, receipt });
  const file = join(directory, options.mode === '--apply' ? 'apply.sql' : 'dry-run.sql');
  await privateWrite(file, sql);
  const prepared = { format: 'hope-erp-cutover-v1', status: 'prepared; outcome not yet known', project_ref: projectRef,
    migrations: manifest(migrations), baseline: receipt?.baseline ?? stateProjection(preflight), sql_sha256: sha256(sql), command: command(file) };
  await privateWrite(join(directory, 'prepared.json'), prepared);
  const result = await executeQuery(file);
  if (result.format !== 'hope-erp-cutover-v1' || result.project_ref !== projectRef || !same(result.migrations, manifest(migrations))
      || !same(result.baseline, prepared.baseline) || !same(result.before_fingerprints, preflight.fingerprints)
      || !same(result.before_fingerprints, result.after_fingerprints)
      || result.ledger_count !== legacyVersions.length + migrations.length || result.status !== (options.mode === '--apply' ? 'commit-requested' : 'rollback-requested')) fail('Unverified cutover result; check read-only state before retry');
  // Independent read after transaction end: dry run must retain 12 versions;
  // apply must expose all 52 entries, exact source bytes and original identities.
  const confirmed = await executeQuery(preflightFile);
  const confirmationReceipt = { ...result, status: options.mode === '--apply' ? 'committed-verified' : 'rolled-back-verified' };
  validateState(confirmed, migrations, confirmationReceipt);
  if (confirmed.read_only !== 'on' || confirmed.ledger.length !== (options.mode === '--apply' || state === 'already-applied' ? legacyVersions.length + migrations.length : legacyVersions.length)) fail('Post-transaction ledger verification failed; do not retry blindly');
  // Preservation was proved while the transaction held its locks. Subsequent
  // application writes are an observation, not a failed schema cutover.
  const rowsChangedAfterTransaction = !same(confirmed.fingerprints, result.after_fingerprints);
  const finalReceipt = { ...confirmationReceipt, sql_sha256: sha256(sql), verified_at: new Date().toISOString(),
    confirmed_ledger_count: confirmed.ledger.length, confirmation_fingerprints: confirmed.fingerprints,
    rows_changed_after_transaction: rowsChangedAfterTransaction };
  const receiptFile = join(directory, 'receipt.private.json');
  await privateWrite(receiptFile, finalReceipt);
  return { status: finalReceipt.status, alreadyApplied: result.already_applied, project_ref: projectRef, receipt: receiptFile,
    migrationCount: migrations.length, ledgerCount: confirmed.ledger.length, rowsChangedAfterTransaction, tables: confirmed.fingerprints };
  } catch (error) {
    const safe = new CutoverError(`${error instanceof CutoverError ? error.message : 'Cutover stopped; raw details withheld'}; artifacts=${directory}`);
    safe.artifactDirectory = directory;
    throw safe;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((result) => console.log(JSON.stringify(result, null, 2))).catch((error) => {
    console.error(error instanceof CutoverError ? error.message : `Cutover stopped [${error.code ?? 'CHECK'}]; raw details withheld`);
    process.exitCode = 1;
  });
}
