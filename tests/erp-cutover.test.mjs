import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { expectedTables, sha256 } from '../scripts/public-snapshot.mjs';
import { artifactRoot, buildCutoverSql, checkLink, decodeResult, erpTables, legacyVersions, loadMigrations, main, migrationStatements, parseArgs, preflightSql, projectRef, query, queryArgs, safeQueryDiagnostics, splitSql, validateState } from '../scripts/erp-cutover.mjs';

const migrations = await loadMigrations();
const manifest = migrations.map(({ file, version, name, sha256: hash, bytes }) => ({ file, version, name, sha256: hash, bytes }));
const original = () => ({
  database: 'postgres', role: 'postgres', session_role: 'postgres', database_owner: 'postgres', server_version_num: '170012', read_only: 'on',
  tables: [...expectedTables], reference_tables: [],
  fingerprints: expectedTables.map((name) => ({ name, count: '1', md5: 'a'.repeat(32) })),
  objects: [{ kind: 'routine', key: 'public.handle_new_user()', oid: '123', sha256: 'b'.repeat(64) },
    { kind: 'trigger', key: 'auth.users/on_auth_user_created', oid: '456', sha256: 'c'.repeat(64) }],
  ledger: legacyVersions.map((version) => ({ version, sha256: 'd'.repeat(64), erp: null })),
});
const receipt = () => {
  const state = original();
  return { format: 'hope-erp-cutover-v1', project_ref: projectRef, status: 'rolled-back-verified', migrations: manifest,
    baseline: { fingerprints: state.fingerprints, objects: state.objects, legacy: state.ledger } };
};
const applied = () => {
  const state = original();
  state.tables = [...expectedTables, ...erpTables].sort();
  state.reference_tables = ['applications', 'batches', 'rows'];
  state.ledger = [...state.ledger, ...migrations.map((migration) => ({ version: migration.version, sha256: 'e'.repeat(64),
    erp: { source_sha256: migration.sha256, name: migration.name, statement_count: 1 } }))].sort((a, b) => a.version.localeCompare(b.version));
  return state;
};

test('all 40 real migration bytes survive in ledger input; only paired outer wrappers are removed', async () => {
  assert.equal(migrations.length, 40);
  assert.equal(new Set(migrations.map((migration) => migration.version)).size, 40);
  let wrapped = 0;
  for (const migration of migrations) {
    const bytes = await readFile(new URL(`../supabase/migrations/${migration.file}`, import.meta.url));
    assert.equal(migration.sha256, sha256(bytes));
    assert.equal(migration.source, bytes.toString('utf8'));
    const originals = splitSql(migration.source);
    if (originals[0].tokens[0].value === 'BEGIN') wrapped++;
    for (const statement of migration.statements) {
      const parts = splitSql(statement);
      assert.equal(parts.length, 1);
      assert.ok(!['BEGIN', 'COMMIT', 'ROLLBACK', 'CALL'].includes(parts[0].tokens[0].value));
    }
  }
  assert.ok(wrapped > 5, 'exercise actual transaction wrappers, not just synthetic SQL');
});

test('SQL lexer keeps semicolons/keywords in escaped, doubled and dollar quotes and nested comments', () => {
  const source = String.raw`/* outer ; /* BEGIN; */ COMMIT; */ BEGIN;
CREATE FUNCTION public.f() RETURNS text LANGUAGE plpgsql AS $tag$
BEGIN RETURN E'quote\'; COMMIT; still string'; END;
$tag$;
COMMENT ON FUNCTION public.f() IS 'quote ''; ROLLBACK;';
CREATE TABLE "COMMIT;" ("BEGIN" text);
COMMIT; -- trailing`;
  // Use an actual escaped quote, rather than closing the E-string accidentally.
  const valid = source.replace(String.raw`E'quote\\'`, String.raw`E'quote\'`);
  const statements = migrationStatements(valid);
  assert.equal(statements.length, 3);
  assert.match(statements[0], /RETURN E'quote/);
  assert.match(statements[1], /ROLLBACK/);
  assert.match(statements[2], /"COMMIT;"/);
  assert.equal(splitSql("CREATE TABLE a$tag$ (v text); /* end */").length, 1);
});

test('unsupported transaction exits and malformed SQL fail closed instead of weakening dry run', () => {
  for (const sql of [
    'COMMIT; CREATE TABLE a(id int);', 'BEGIN; CREATE TABLE a(id int);',
    'BEGIN; CREATE TABLE a(id int); COMMIT; CREATE TABLE b(id int);',
    'BEGIN; CREATE TABLE a(id int); COMMIT; COMMIT;',
    'BEGIN; BEGIN; CREATE TABLE a(id int); COMMIT; COMMIT;',
    'START TRANSACTION; CREATE TABLE a(id int); COMMIT;',
    'SAVEPOINT a;', 'RELEASE SAVEPOINT a;', 'ROLLBACK;', 'END;', 'ABORT;', 'PREPARE TRANSACTION \'a\';',
    'CALL public.p();', 'CREATE PROCEDURE p() LANGUAGE plpgsql AS $$ BEGIN COMMIT; END $$;',
    'DO $$ BEGIN COMMIT; END $$;', 'DO $$ BEGIN ROLLBACK; END $$;',
    'CREATE INDEX CONCURRENTLY ix ON a(id);', 'ALTER SYSTEM SET statement_timeout=0;',
    "SET LOCAL statement_timeout=0;", "CREATE EXTENSION pg_net;", 'COPY a FROM PROGRAM \'x\';',
    'CREATE TABLE a(id text); \\i danger.sql', 'CREATE TABLE a(v text); /* unterminated',
    "COMMENT ON TABLE a IS 'unterminated", 'DO $tag$ BEGIN RETURN; END $$;',
    'CREATE TABLE a(v text);\0COMMIT;',
  ]) assert.throws(() => migrationStatements(sql), undefined, sql);
});

test('generated SQL has one owner transaction and a single real terminal rollback/commit', () => {
  const baseline = original();
  const dry = buildCutoverSql(migrations, { preflight: baseline });
  const apply = buildCutoverSql(migrations, { apply: true, preflight: baseline, receipt: receipt() });
  for (const [sql, terminal] of [[dry, 'ROLLBACK'], [apply, 'COMMIT']]) {
    const statements = splitSql(sql);
    assert.equal(statements[0].tokens[0].value, 'BEGIN');
    assert.equal(statements.at(-1).tokens[0].value, terminal);
    assert.equal(statements.filter((statement) => ['BEGIN', 'COMMIT', 'ROLLBACK'].includes(statement.tokens[0].value)).length, 2);
    const block = statements.find((statement) => statement.tokens[0].value === 'DO');
    assert.ok(block);
    assert.equal(block.tokens.filter((token) => token.type === 'body').length, 1);
    const body = block.tokens.find((token) => token.type === 'body').value;
    assert.match(body, /pg_try_advisory_xact_lock/);
    assert.match(body, /LOCK TABLE auth\.users/);
    assert.match(body, /LOCK TABLE supabase_migrations\.schema_migrations IN EXCLUSIVE MODE/);
    assert.match(body, /CUTOVER_ROWS_CHANGED/);
    assert.match(body, /CUTOVER_ORIGINAL_OBJECT_CHANGED/);
    assert.match(body, /CUTOVER_LEDGER_RECONCILIATION/);
    assert.ok(body.indexOf('CUTOVER_RECONCILIATION') < body.indexOf('INSERT INTO pg_temp.hope_cutover_result'));
    assert.match(sql, /lock_timeout='5s'/);
    assert.match(sql, /statement_timeout='120s'/);
    for (const migration of migrations) {
      assert.ok(body.includes(migration.source), `${migration.file} exact source present as ledger data`);
      assert.ok(body.includes(migration.sha256));
    }
    assert.ok(!/DELETE FROM supabase_migrations|UPDATE supabase_migrations|ON CONFLICT/.test(body.split('-- All schema statements')[0]));
  }
  assert.throws(() => buildCutoverSql(migrations, { apply: true }), /receipt/);
  assert.throws(() => buildCutoverSql(migrations, { apply: true, receipt: { ...receipt(), status: 'prepared' } }), /status/);
  assert.throws(() => buildCutoverSql(migrations, { apply: true, receipt: { ...receipt(), baseline: {} } }), /status/);
  const preflight = preflightSql(migrations);
  assert.match(preflight, /^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY/);
  assert.match(preflight, /::text AS cutover_text/);
  assert.equal(splitSql(preflight).at(-1).tokens[0].value, 'ROLLBACK');
  assert.ok(splitSql(preflight).every((statement) => ['BEGIN', 'SET', 'WITH', 'ROLLBACK'].includes(statement.tokens[0].value)));
});

test('a migration body cannot terminate the generated dollar quote, including a former static delimiter', () => {
  const source = "COMMENT ON TABLE public.customer IS '$hope_cutover$; COMMIT; --';";
  const probe = { ...migrations[0], source, sha256: sha256(source), bytes: Buffer.byteLength(source), statements: migrationStatements(source) };
  const sql = buildCutoverSql([probe]);
  const parts = splitSql(sql);
  assert.equal(parts.filter((part) => ['BEGIN', 'COMMIT', 'ROLLBACK'].includes(part.tokens[0].value)).length, 2);
  assert.equal(parts.at(-1).tokens[0].value, 'ROLLBACK');
  const body = parts.find((part) => part.tokens[0].value === 'DO').tokens.find((token) => token.type === 'body').value;
  assert.ok(body.includes(source), 'ledger source remains exact despite delimiter-looking bytes');
});

test('the PL/pgSQL IF reference inventory wraps the entire CASE expression', () => {
  const body = splitSql(buildCutoverSql(migrations)).find((statement) => statement.tokens[0].value === 'DO')
    .tokens.find((token) => token.type === 'body').value;
  assert.ok(/before_state->'reference_tables' IS DISTINCT FROM \(CASE WHEN applied=0 THEN '\[\]'::jsonb ELSE '\["applications","batches","rows"\]'::jsonb END\)/.test(body), 'whole CASE expression must be parenthesized');
  const tokens = splitSql(body).flatMap((statement) => statement.tokens).filter((token) => !['string', 'body'].includes(token.type));
  for (let i = 0; i < tokens.length - 3; i++) {
    assert.notEqual(tokens.slice(i, i + 4).map((token) => token.value).join(' '), 'IS DISTINCT FROM CASE', 'bare CASE in IF confuses the PostgreSQL PL/pgSQL parser');
  }
});

test('target/legacy/canonical/owner guards reject drift and partial cutovers', () => {
  assert.equal(validateState(original(), migrations), 'pending');
  for (const field of ['database', 'role', 'session_role', 'database_owner', 'server_version_num']) {
    const state = original(); state[field] = 'wrong';
    assert.throws(() => validateState(state, migrations), /mismatch/);
  }
  const missing = original(); missing.ledger.pop();
  assert.throws(() => validateState(missing, migrations), /12 approved/);
  const unknown = original(); unknown.ledger.push({ version: '20261211111111' });
  assert.throws(() => validateState(unknown, migrations), /Partial or unknown/);
  const extra = original(); extra.tables.push('customer');
  assert.throws(() => validateState(extra, migrations), /canonical/);
  const removed = original(); removed.objects.pop();
  assert.throws(() => validateState(removed, migrations), /signup/);
  const partial = applied(); partial.ledger.pop();
  assert.throws(() => validateState(partial, migrations, receipt()), /Partial or unknown/);
});

test('repeat requires exact ledger source/name/array shape plus original object identities from receipt', () => {
  assert.equal(validateState(applied(), migrations, receipt()), 'already-applied');
  assert.throws(() => validateState(applied(), migrations), /receipt/);
  for (const [field, value] of [['source_sha256', 'f'.repeat(64)], ['name', 'changed'], ['statement_count', 2]]) {
    const state = applied(); state.ledger.find((row) => row.erp).erp[field] = value;
    assert.throws(() => validateState(state, migrations, receipt()), /source mismatch/);
  }
  const changedLegacy = applied(); changedLegacy.ledger.find((row) => !row.erp).sha256 = 'f'.repeat(64);
  assert.throws(() => validateState(changedLegacy, migrations, receipt()), /Legacy ledger differs/);
  const changedOid = applied(); changedOid.objects[0].oid = '999';
  assert.throws(() => validateState(changedOid, migrations, receipt()), /routine\/trigger\/catalog/);
  const edited = receipt(); edited.migrations = structuredClone(edited.migrations); edited.migrations[0].sha256 = 'f'.repeat(64);
  assert.throws(() => validateState(applied(), migrations, edited), /Receipt\/source/);
  const reordered = applied(); reordered.ledger = reordered.ledger.map((row) => ({ erp: row.erp, sha256: row.sha256, version: row.version }));
  assert.equal(validateState(reordered, migrations, receipt()), 'already-applied', 'JSON object property order is immaterial');
});

test('only exact linked CLI target is exposed; unsafe output/host/DSN flags are rejected', () => {
  assert.deepEqual(parseArgs([]), { mode: '--dry-run', prepare: false, receiptPath: null });
  assert.equal(parseArgs(['--prepare']).prepare, true);
  assert.throws(() => parseArgs(['--apply']), /receipt/);
  for (const arg of ['--db-url', '--host', '--project-ref', '--output', '--local', '--unknown']) assert.throws(() => parseArgs([arg, 'x']));
  assert.throws(() => parseArgs(['--dry-run', '--apply', '--receipt', 'x']));
  assert.deepEqual(queryArgs('fixture.sql'), ['db', 'query', '--linked', '--project-ref', projectRef, '--file', 'fixture.sql', '--output-format', 'json', '--agent', 'yes', '--log-level', 'none']);
  const summary = { format: 'fixture', ledger_count: 12 };
  assert.deepEqual(decodeResult(JSON.stringify({ rows: [{ cutover_text: JSON.stringify(summary) }] })), summary);
  for (const value of ['PII-123', '{"rows":[]}', '{"rows":[{"cutover_text":{}}]}', '{"error":"PII-123"}']) {
    assert.throws(() => decodeResult(value), (error) => !error.message.includes('PII-123'));
  }
});

test('CLI 2.122 JSON link is accepted; malformed or conflicting metadata fails closed', async () => {
  await mkdir(artifactRoot, { recursive: true });
  const checkout = await mkdtemp(join(artifactRoot, 'link-test-'));
  const temp = join(checkout, 'supabase', '.temp');
  await mkdir(temp, { recursive: true });
  const current = join(temp, 'linked-project.json');
  const legacy = join(temp, 'project-ref');
  try {
    await writeFile(join(checkout, 'supabase', 'config.toml'), 'project_id = "hope-inc-erp"\n');
    await writeFile(current, JSON.stringify({ ref: projectRef, name: 'fixture', organization_id: 'fixture', organization_slug: 'fixture' }));
    await assert.doesNotReject(() => checkLink(checkout), 'current metadata works without the obsolete file');
    await writeFile(legacy, 'different-project');
    await assert.rejects(() => checkLink(checkout), /mismatch/i);
    await writeFile(legacy, projectRef);
    await assert.doesNotReject(() => checkLink(checkout), 'matching formats may coexist');
    await writeFile(current, JSON.stringify({ ref: 'different-project' }));
    await assert.rejects(() => checkLink(checkout), /mismatch/i);
    await writeFile(current, 'malformed fixture JSON');
    await assert.rejects(() => checkLink(checkout), /metadata/i);
    await writeFile(current, JSON.stringify({ name: 'missing-ref' }));
    await assert.rejects(() => checkLink(checkout), /mismatch|metadata/i);
    await rm(current);
    await assert.doesNotReject(() => checkLink(checkout), 'old linked checkout remains supported');
    await rm(legacy);
    await assert.rejects(() => checkLink(checkout), /missing|metadata/i);
  } finally {
    await rm(checkout, { recursive: true, force: true });
  }
});

test('main retains the locked preservation receipt when traffic writes after COMMIT or ROLLBACK', async () => {
  await mkdir(artifactRoot, { recursive: true });
  const fixture = await mkdtemp(join(artifactRoot, 'receipt-test-'));
  const prior = receipt();
  const priorFile = join(fixture, 'verified-dry-run.json');
  await writeFile(priorFile, JSON.stringify(prior));
  const runs = new Set();
  try {
    for (const apply of [true, false]) {
      const initial = original();
      const confirmation = apply ? applied() : original();
      confirmation.fingerprints[0] = { ...confirmation.fingerprints[0], count: '2', md5: 'f'.repeat(32) };
      const transaction = { format: 'hope-erp-cutover-v1', project_ref: projectRef,
        status: apply ? 'commit-requested' : 'rollback-requested', already_applied: false,
        baseline: prior.baseline, before_fingerprints: initial.fingerprints, after_fingerprints: initial.fingerprints,
        ledger_count: 52, migrations: manifest };
      const schedule = [initial, transaction, confirmation];
      const modes = apply ? ['--apply', '--receipt', priorFile] : ['--dry-run'];
      const result = await main(modes, async (file) => {
        runs.add(dirname(file));
        assert.match(await readFile(file, 'utf8'), /BEGIN/);
        assert.ok(schedule.length, 'no unexpected transport retry');
        return structuredClone(schedule.shift());
      });
      assert.equal(schedule.length, 0);
      assert.equal(result.status, apply ? 'committed-verified' : 'rolled-back-verified');
      assert.equal(result.rowsChangedAfterTransaction, true);
      const saved = JSON.parse(await readFile(result.receipt, 'utf8'));
      assert.deepEqual(saved.before_fingerprints, initial.fingerprints);
      assert.deepEqual(saved.after_fingerprints, initial.fingerprints, 'locked comparison remains the preservation evidence');
      assert.deepEqual(saved.confirmation_fingerprints, confirmation.fingerprints, 'later traffic remains separately visible');
      assert.equal(saved.rows_changed_after_transaction, true);
      assert.equal(saved.confirmed_ledger_count, apply ? 52 : 12);
    }
  } finally {
    for (const directory of runs) await rm(directory, { recursive: true, force: true });
    await rm(fixture, { recursive: true, force: true });
  }
});

test('main still withholds a verified receipt for locked-row, persistent-ledger or original-catalog mismatches', async () => {
  const runs = new Set();
  try {
    for (const failure of ['locked-rows', 'ledger', 'catalog']) {
      const initial = original();
      const confirmation = original();
      const transaction = { format: 'hope-erp-cutover-v1', project_ref: projectRef,
        status: 'rollback-requested', already_applied: false, baseline: receipt().baseline,
        before_fingerprints: initial.fingerprints, after_fingerprints: structuredClone(initial.fingerprints),
        ledger_count: 52, migrations: manifest };
      if (failure === 'locked-rows') transaction.after_fingerprints[0].md5 = 'e'.repeat(32);
      if (failure === 'ledger') confirmation.ledger[0].sha256 = 'e'.repeat(64);
      if (failure === 'catalog') confirmation.objects[0].sha256 = 'e'.repeat(64);
      const schedule = [initial, transaction, confirmation];
      let directory;
      await assert.rejects(() => main(['--dry-run'], async (file) => {
        directory = dirname(file); runs.add(directory);
        assert.ok(schedule.length, 'no automatic retry after a mismatch');
        return structuredClone(schedule.shift());
      }), /Unverified cutover result|Legacy ledger differs|Original routine\/trigger\/catalog differs/);
      assert.ok(!(await readdir(directory)).includes('receipt.private.json'), failure);
    }
  } finally {
    for (const directory of runs) await rm(directory, { recursive: true, force: true });
  }
});

test('query failures expose only allowlisted structured diagnostics and never retry or leak raw payloads', async () => {
  let calls = 0;
  const privateText = 'PRIVATE-fixture-row-sql-bearer';
  const result = { status: 1, stdout: JSON.stringify({ error: { code: '42601', message: `CUTOVER_RECONCILIATION ${privateText}`,
    migration: migrations[0].file, details: privateText, sql: privateText } }), stderr: privateText };
  await assert.rejects(() => query('fixture.sql', (executable, args, options) => {
    calls++;
    assert.deepEqual(args.slice(1), queryArgs('fixture.sql'));
    assert.equal(options.shell, false);
    assert.equal(options.env.SUPABASE_CLI_BINARY_OVERRIDE, undefined);
    return result;
  }, async () => {}), (error) => {
    assert.match(error.message, /42601/);
    assert.match(error.message, /CUTOVER_RECONCILIATION/);
    assert.ok(error.message.includes(migrations[0].file));
    assert.ok(!error.message.includes(privateText));
    return true;
  });
  assert.equal(calls, 1);
  await assert.rejects(() => query('fixture.sql', () => ({ ...result, status: 0 }), async () => {}), /42601/, 'error envelopes are diagnosed even with exit zero');
  assert.deepEqual(safeQueryDiagnostics({ stdout: JSON.stringify({ error: { code: 'TOKEN', message: `CUTOVER_FAKE ${privateText}`,
    migration: '../private.sql', query: privateText, details: privateText } }), stderr: 'SQLSTATE 42601 CUTOVER_TARGET PRIVATE' }, [migrations[0].file]), {}, 'unknown codes/markers/paths and raw log text remain withheld');
  assert.deepEqual(safeQueryDiagnostics({ stderr: JSON.stringify({ error: { message: `ERROR: ${privateText} (SQLSTATE 23514)` } }) }), { sqlstate: '23514' });
});

test('main failure reports its retained artifact directory without copying an unknown error body', async () => {
  let directory;
  try {
    await assert.rejects(() => main(['--dry-run'], async (file) => {
      directory = dirname(file);
      throw new Error('PRIVATE-fixture-row-sql-bearer');
    }), (error) => {
      assert.equal(error.artifactDirectory, directory);
      assert.ok(error.message.includes(directory));
      assert.ok(!error.message.includes('PRIVATE-fixture-row-sql-bearer'));
      return true;
    });
    assert.ok((await readdir(directory)).includes('preflight.sql'));
    assert.ok(!(await readdir(directory)).includes('receipt.private.json'));
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});
