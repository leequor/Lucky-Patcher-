import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { main } from '../scripts/check-public-snapshot.mjs';
import { captureSql, expectedTables, fingerprint, sha256 } from '../scripts/public-snapshot.mjs';

// Synthetic data only. The injected recorder never imports or starts PGlite.
const marker = 'SYNTHETIC_PRIVATE_CONTENT';
const migrationRoot = new URL('../supabase/migrations/', import.meta.url);
const migrationFiles = (await readdir(migrationRoot)).filter((name) => /^\d{14}_.+\.sql$/.test(name)).sort();
const migrations = await Promise.all(migrationFiles.map(async (name) => ({ name, sql: await readFile(new URL(name, migrationRoot), 'utf8') })));
const capture = await captureSql();

function snapshotFixture() {
  const rows = [`{"probe":9007199254740993,"label":"${marker}"}`];
  return {
    format: 'patchwork-public-v1', read_only: 'on', isolation: 'repeatable read', role: 'postgres', server_version: 'fixture',
    tables: expectedTables.map((name) => ({
      name, count: '1', md5: fingerprint(rows), rows: [...rows], columns: [{ attnum: 1, attname: 'probe', type: 'bigint' }],
      owner: 'postgres', rls: true, force_rls: false, persistence: 'p', replica_identity: 'd', options: null,
      ddl: `CREATE TABLE public.${name}(probe bigint);`,
    })),
    enums: [], sequences: [], indexes: [], policies: [], default_privileges: [], unsupported: [],
    constraints: [{ table: 'customers', name: 'customers_probe_check', kind: 'c', definition: 'CHECK (probe > 0)', ddl: 'SELECT 1;' }],
    routines: [{ name: 'handle_new_user', identity: '', kind: 'f', owner: 'postgres', ddl: `SELECT '${marker}';` }],
    triggers: [{ schema: 'auth', table: 'users', name: 'on_auth_user_created', enabled: 'O', ddl: 'SELECT 1;' }],
    acl_objects: [{ target: 'FUNCTION public.handle_new_user()', owner: 'postgres' }, { target: 'TABLE public.customers', owner: 'postgres' }],
    acl_entries: [{ target: 'TABLE public.customers', grantor: 'postgres', grantee: 'authenticated', privilege: 'SELECT', grantable: false }],
  };
}

async function scenario(t, { withErp = true, baselineChange, upgradeChange, failMigration } = {}) {
  const parent = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : tmpdir();
  const directory = await mkdtemp(join(parent, 'public-upgrade-contract-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const snapshot = snapshotFixture();
  const path = join(directory, 'snapshot.private.json');
  const bytes = JSON.stringify(snapshot);
  await writeFile(path, bytes);
  await writeFile(join(directory, 'manifest.json'), JSON.stringify({ sha256: sha256(bytes) }));
  const baseline = structuredClone(snapshot);
  baselineChange?.(baseline);
  const upgraded = structuredClone(snapshot);
  upgradeChange?.(upgraded);
  const state = { loaded: 0, restoredRows: 0, captures: 0, attempts: [], applied: [], closed: false, contextReset: false };
  const db = {
    async exec(sql) {
      if (sql === capture) {
        state.captures++;
        assert.equal(state.applied.length, state.captures === 1 ? 0 : migrations.length, 'migration order crossed a recapture boundary');
        return [{ rows: [{ snapshot_text: JSON.stringify(state.captures === 1 ? baseline : upgraded) }] }];
      }
      if (sql === 'SET search_path=public; SET check_function_bodies=on;') state.contextReset = true;
      const migration = migrations.find((entry) => entry.sql === sql);
      if (migration) {
        assert.equal(state.captures, 1, 'migration ran before baseline verification');
        assert.equal(state.contextReset, true);
        state.attempts.push(migration.name);
        if (migration.name === failMigration) throw Object.assign(new Error(marker), {
          code: '42710', schema: 'public', table: 'customers', detail: marker, query: marker,
        });
        state.applied.push({ name: migration.name, sha256: sha256(sql) });
      }
      return [];
    },
    async query(sql) {
      if (sql.startsWith('INSERT INTO public.')) state.restoredRows++;
      return { rows: [{ exists: 1 }] };
    },
    async transaction(callback) { return callback(db); },
  };
  let report, error;
  try {
    report = await main([path, ...(withErp ? ['--with-erp'] : [])], async ({ migrationRoot: platformRoot }) => {
      state.loaded++;
      assert.deepEqual(await readdir(platformRoot), ['20000101000000_platform_only.sql']);
      return { db, async close() { state.closed = true; } };
    });
  } catch (caught) { error = caught; }
  assert.equal(state.loaded, 1, 'restore must reuse one platform loader');
  assert.equal(state.closed, true, 'disposable database was not closed');
  assert.equal(state.restoredRows, expectedTables.length, 'rows must be restored exactly once');
  const files = await readdir(directory);
  assert.equal(files.some((name) => name.startsWith('disposable-bootstrap-')), false, 'temporary migration directory was retained');
  assert.equal(files.filter((name) => name.startsWith('restore-check-')).length, error ? 0 : 1);
  assert.equal(await readFile(path, 'utf8'), bytes, 'source snapshot was changed');
  return { report, error, state, snapshot };
}

test('baseline mode restores once and never applies ERP migrations', async (t) => {
  const { report, error, state } = await scenario(t, { withErp: false });
  assert.ifError(error);
  assert.equal(state.captures, 1);
  assert.equal(state.applied.length, 0);
  assert.equal('erpUpgrade' in report, false);
  assert.equal(report.tables.length, 9);
});

test('ERP mode waits for every baseline comparison and accepts only new ERP objects', async (t) => {
  const { report, error, state } = await scenario(t, { upgradeChange(upgraded) {
    // Real recapture has null data for non-allow-listed tables/sequences and
    // inventories ERP views/grants unsupported by the original capture format.
    upgraded.tables.push({ name: 'erp_extra', count: null, md5: null, rows: null });
    upgraded.sequences.push({ name: 'erp_extra_seq', last_value: null, is_called: null });
    upgraded.constraints.push({ table: 'erp_extra', name: 'extra_check', kind: 'c', definition: marker });
    upgraded.routines.push({ name: 'erp_extra', identity: '', kind: 'f', owner: 'postgres', ddl: marker });
    upgraded.triggers.push({ schema: 'auth', table: 'users', name: 'erp_auth_account_event', enabled: 'O', ddl: marker });
    upgraded.unsupported.push('relation kind: erp_view/v');
  } });
  assert.ifError(error);
  assert.equal(state.captures, 2);
  assert.deepEqual(report.erpUpgrade.migrations, state.applied);
  assert.deepEqual(state.attempts, migrationFiles);
  assert.equal(report.erpUpgrade.migrationCount, migrations.length);
  assert.equal(report.erpUpgrade.objects.routines.count, 1);
  assert.match(report.erpUpgrade.objects.constraints.sha256, /^[0-9a-f]{64}$/);
  assert.equal(report.erpUpgrade.tables.length, 9);
  assert.doesNotMatch(JSON.stringify(report), /SYNTHETIC_PRIVATE_CONTENT|"rows"|"ddl"|"definition"/);
});

test('a baseline catalog mismatch prevents every ERP migration', async (t) => {
  const { error, state } = await scenario(t, { baselineChange(value) { value.routines[0].ddl = 'changed'; } });
  assert.match(error.message, /restored catalog routines/);
  assert.deepEqual(state.attempts, []);
  assert.doesNotMatch(error.message, /SYNTHETIC_PRIVATE_CONTENT/);
});

test('ERP preservation independently checks row bytes even when supplied hashes match', async (t) => {
  const { error } = await scenario(t, { upgradeChange(value) { value.tables[0].rows[0] += ' '; } });
  assert.match(error.message, /row bytes public\."customers"/);
  assert.doesNotMatch(error.message, /SYNTHETIC_PRIVATE_CONTENT/);
});

test('added constraints on an original table are rejected by object identity only', async (t) => {
  const { error } = await scenario(t, { upgradeChange(value) {
    value.constraints.push({ table: 'customers', name: 'incompatible_check', kind: 'c', definition: marker });
  } });
  assert.match(error.message, /ERP original catalog constraints/);
  assert.ok(error.message.includes('public.\\"customers\\"/\\"incompatible_check\\"'));
  assert.doesNotMatch(error.message, /SYNTHETIC_PRIVATE_CONTENT|CHECK \(/);
});

test('a replaced original routine reports its exact identity without body or row data', async (t) => {
  const { error } = await scenario(t, { upgradeChange(value) { value.routines[0].ddl = 'ERP replacement'; } });
  assert.match(error.message, /ERP original catalog routines/);
  assert.ok(error.message.includes('FUNCTION public.\\"handle_new_user\\"()'));
  assert.doesNotMatch(error.message, /SYNTHETIC_PRIVATE_CONTENT|ERP replacement|SELECT/);
});

test('changed privileges on original objects are not treated as new ERP grants', async (t) => {
  const { error } = await scenario(t, { upgradeChange(value) { value.acl_entries[0].grantable = true; } });
  assert.match(error.message, /ERP original catalog acl_entries/);
  assert.doesNotMatch(error.message, /SYNTHETIC_PRIVATE_CONTENT/);
});

test('migration failure is never skipped and exposes structured object identity only', async (t) => {
  const failing = migrationFiles[1];
  const { error, state } = await scenario(t, { failMigration: failing });
  assert.ok(error.message.includes(`ERP migration ${failing}; code=42710`));
  assert.match(error.message, /"schema":"public","table":"customers"/);
  assert.doesNotMatch(error.message, /SYNTHETIC_PRIVATE_CONTENT|detail|query/);
  assert.deepEqual(state.attempts, migrationFiles.slice(0, 2));
  assert.equal(state.captures, 1);
});

test('unknown CLI options and malformed private input fail before loading a database', async (t) => {
  const loader = () => { assert.fail('Database loader must not run'); };
  for (const args of [[], ['--with-erp'], ['snapshot.json', '--unknown'], ['snapshot.json', '--with-erp', '--with-erp']]) {
    await assert.rejects(main(args, loader), /Usage:/);
  }
  const parent = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : tmpdir();
  const directory = await mkdtemp(join(parent, 'public-upgrade-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'snapshot.private.json');
  await writeFile(path, `{${marker}`);
  await assert.rejects(main([path], loader), (error) => /Snapshot input failed/.test(error.message) && !error.message.includes(marker));
});
