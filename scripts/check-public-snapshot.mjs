import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDatabase } from './erp-db.mjs';
import { captureSql, expectedTables, fingerprint, quoteIdent as qi, sha256, validateSnapshot } from './public-snapshot.mjs';

const roleSql = (role) => role === 'PUBLIC' ? 'PUBLIC' : qi(role);
const sort = (array) => [...array].sort((a, b) => Buffer.compare(Buffer.from(JSON.stringify(a)), Buffer.from(JSON.stringify(b))));

// No host, URL, client credentials or connection string is accepted by this checker.
export async function main(args = process.argv.slice(2), loadDatabase = createDatabase) {
  const [file, mode] = args;
  if (!file || file.startsWith('--') || args.length > 2 || mode !== undefined && mode !== '--with-erp') {
    throw new Error('Usage: node scripts/check-public-snapshot.mjs <private-snapshot.json> [--with-erp]');
  }
  const path = resolve(file);
  let bytes, snapshot;
  try {
    bytes = await readFile(path);
    snapshot = JSON.parse(bytes.toString('utf8'));
    validateSnapshot(snapshot);
    const manifest = JSON.parse(await readFile(join(dirname(path), 'manifest.json'), 'utf8'));
    assert.equal(sha256(bytes), manifest.sha256, 'Snapshot file SHA-256 differs from capture manifest');
    assert.deepEqual(snapshot.unsupported, [], 'Unsupported source schema features');
  } catch (error) {
    // JSON parser messages and assertion diffs can include private input bytes.
    throw new Error(`Snapshot input failed [${error.code ?? 'CHECK'}]; raw details withheld`);
  }
  const directory = await mkdtemp(join(dirname(path), 'disposable-bootstrap-'));
  let harness;
  let stage = 'bootstrap';
  let diagnostic = '';
  try {
    // ERP migrations are opt-in and cannot run before the full restore check.
    await writeFile(join(directory, '20000101000000_platform_only.sql'), '-- No business schema here.\n', { mode: 0o600 });
    harness = await loadDatabase({ migrationRoot: directory });
    const db = harness.db;
    await db.exec("SET search_path=pg_catalog; SET timezone='UTC'; SET datestyle='ISO, YMD'; SET intervalstyle='postgres'; SET extra_float_digits=3; SET check_function_bodies=off;");
    const roles = new Set([
      ...snapshot.acl_objects.map((entry) => entry.owner),
      ...snapshot.acl_entries.flatMap((entry) => [entry.grantor, entry.grantee]),
      ...snapshot.default_privileges.flatMap((entry) => [entry.owner, ...entry.entries.flatMap((grant) => [grant.grantor, grant.grantee])]),
    ]);
    for (const role of roles) {
      if (role === 'PUBLIC') continue;
      const exists = await db.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role]);
      if (!exists.rows.length) await db.exec(`CREATE ROLE ${qi(role)} NOLOGIN;`);
    }
    // Undo the harness's broad default public grants before replaying captured ACLs.
    for (const kind of ['TABLES', 'SEQUENCES', 'FUNCTIONS', 'TYPES']) {
      await db.exec(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ${kind} FROM PUBLIC, anon, authenticated, service_role;`);
    }
    stage = 'enums/sequences/tables';
    for (const object of [...snapshot.enums, ...snapshot.sequences, ...snapshot.tables]) await db.exec(object.ddl);
    for (const sequence of snapshot.sequences) if (sequence.owned_by) await db.exec(sequence.owned_by);
    stage = 'exact row import';
    // JSON is parsed only by PostgreSQL, including bigint/numeric and JSONB values.
    await db.transaction(async (tx) => {
      for (const table of snapshot.tables) {
        for (const row of table.rows) await tx.query(`INSERT INTO public.${qi(table.name)} SELECT * FROM json_populate_record(NULL::public.${qi(table.name)},$1::json)`, [row]);
      }
    });
    // Preserve auth FK IDs only, without acquiring Auth records or credentials.
    await db.exec('INSERT INTO auth.users(id) SELECT id FROM public.profiles ON CONFLICT DO NOTHING;');
    stage = 'constraints/indexes/routines/triggers/policies';
    for (const constraint of snapshot.constraints.filter((entry) => entry.kind !== 'f')) await db.exec(constraint.ddl);
    for (const constraint of snapshot.constraints.filter((entry) => entry.kind === 'f')) await db.exec(constraint.ddl);
    for (const index of snapshot.indexes) if (!index.constraint_owned) await db.exec(index.ddl);
    for (const routine of snapshot.routines) await db.exec(routine.ddl);
    for (const trigger of snapshot.triggers) {
      await db.exec(trigger.ddl);
      const mode = { O: 'ENABLE', D: 'DISABLE', R: 'ENABLE REPLICA', A: 'ENABLE ALWAYS' }[trigger.enabled];
      assert.ok(mode, 'Unknown trigger enable mode');
      await db.exec(`ALTER TABLE ${qi(trigger.schema)}.${qi(trigger.table)} ${mode} TRIGGER ${qi(trigger.name)};`);
    }
    for (const policy of snapshot.policies) await db.exec(policy.ddl);
    for (const table of snapshot.tables) {
      if (table.rls) await db.exec(`ALTER TABLE public.${qi(table.name)} ENABLE ROW LEVEL SECURITY;`);
      if (table.force_rls) await db.exec(`ALTER TABLE public.${qi(table.name)} FORCE ROW LEVEL SECURITY;`);
    }
    stage = 'owners/grants/default privileges/sequences';
    for (const object of snapshot.acl_objects) await db.exec(`ALTER ${object.target} OWNER TO ${qi(object.owner)};`);
    for (const object of snapshot.acl_objects) {
      await db.exec(`REVOKE ALL ON ${object.target} FROM ${[...roles].map(roleSql).join(', ')};`);
    }
    for (const grant of snapshot.acl_entries) {
      await db.exec(`SET ROLE ${qi(grant.grantor)}; GRANT ${grant.privilege} ON ${grant.target} TO ${roleSql(grant.grantee)}${grant.grantable ? ' WITH GRANT OPTION' : ''}; RESET ROLE;`);
    }
    const kinds = { r: 'TABLES', S: 'SEQUENCES', f: 'FUNCTIONS', T: 'TYPES', n: 'SCHEMAS' };
    for (const defaults of snapshot.default_privileges) {
      const prefix = `ALTER DEFAULT PRIVILEGES FOR ROLE ${qi(defaults.owner)}${defaults.schema ? ` IN SCHEMA ${qi(defaults.schema)}` : ''}`;
      assert.ok(kinds[defaults.kind], 'Unknown default privilege kind');
      await db.exec(`${prefix} REVOKE ALL ON ${kinds[defaults.kind]} FROM ${[...roles].map(roleSql).join(', ')};`);
      for (const grant of defaults.entries) {
        await db.exec(`${prefix} GRANT ${grant.privilege} ON ${kinds[defaults.kind]} TO ${roleSql(grant.grantee)}${grant.grantable ? ' WITH GRANT OPTION' : ''};`);
      }
    }
    for (const sequence of snapshot.sequences) {
      await db.query('SELECT setval($1::regclass,$2::bigint,$3::boolean)', [`public.${qi(sequence.name)}`, sequence.last_value, sequence.is_called]);
    }
    const recapture = async () => {
      const response = await db.exec(await captureSql());
      const record = response.flatMap((result) => result.rows ?? []).find((row) => typeof row.snapshot_text === 'string');
      assert.ok(record, 'Local recapture result absent');
      return JSON.parse(record.snapshot_text);
    };
    stage = 'local recapture';
    const restored = await recapture();
    validateSnapshot(restored);
    const sections = {
      enums: (x) => ({ name: x.name, owner: x.owner, labels: x.labels }),
      acl_objects: (x) => ({ target: x.target, owner: x.owner }),
      sequences: (x) => ({ name: x.name, owner: x.owner, ddl: x.ddl, owned_by: x.owned_by, last_value: x.last_value, is_called: x.is_called }),
      constraints: (x) => ({ table: x.table, name: x.name, kind: x.kind, definition: x.definition }),
      indexes: (x) => ({ table: x.table, name: x.name, definition: x.definition, constraint_owned: x.constraint_owned }),
      routines: (x) => ({ name: x.name, identity: x.identity, owner: x.owner, kind: x.kind, ddl: x.ddl }),
      triggers: (x) => ({ schema: x.schema, table: x.table, name: x.name, enabled: x.enabled, ddl: x.ddl }),
      policies: (x) => ({ table: x.table, name: x.name, ddl: x.ddl }),
      acl_entries: (x) => x,
      default_privileges: (x) => ({ owner: x.owner, schema: x.schema, kind: x.kind, entries: sort(x.entries) }),
    };
    const identities = {
      enums: (x) => `TYPE public.${qi(x.name)}`,
      acl_objects: (x) => x.target,
      sequences: (x) => `SEQUENCE public.${qi(x.name)}`,
      constraints: (x) => `public.${qi(x.table)}/${qi(x.name)}`,
      indexes: (x) => `public.${qi(x.table)}/${qi(x.name)}`,
      routines: (x) => `${x.kind === 'p' ? 'PROCEDURE' : 'FUNCTION'} public.${qi(x.name)}(${x.identity})`,
      triggers: (x) => `${qi(x.schema)}.${qi(x.table)}/${qi(x.name)}`,
      policies: (x) => `public.${qi(x.table)}/${qi(x.name)}`,
      acl_entries: (x) => JSON.stringify([x.target, x.grantor, x.grantee, x.privilege]),
      default_privileges: (x) => JSON.stringify([x.owner, x.schema, x.kind]),
    };
    const originalTables = new Set(snapshot.tables.map((table) => table.name));
    const originalTargets = new Set(snapshot.acl_objects.map((object) => object.target));
    const verify = (candidate, subset = false) => {
      const tables = candidate.tables.filter((table) => !subset || originalTables.has(table.name));
      stage = `${subset ? 'ERP original' : 'restored'} row counts and hashes`;
      assert.deepEqual(tables.map(({ name, count, md5 }) => ({ name, count, md5 })), snapshot.tables.map(({ name, count, md5 }) => ({ name, count, md5 })), 'Restored data fingerprint mismatch');
      for (const table of snapshot.tables) {
        const local = tables.find((entry) => entry.name === table.name);
        stage = `row bytes public.${qi(table.name)}`;
        assert.equal(String(local.rows.length), table.count, 'Restored row count differs');
        assert.equal(fingerprint(local.rows), table.md5, 'Restored row bytes differ');
        stage = `column definitions public.${qi(table.name)}`;
        const portable = (column) => Object.fromEntries(Object.entries(column).filter(([key]) => key !== 'attcollation'));
        assert.deepEqual(local.columns.map(portable), table.columns.map(portable), 'Column definitions differ');
        for (const key of ['owner', 'rls', 'force_rls', 'persistence', 'replica_identity', 'options']) assert.deepEqual(local[key], table[key], 'Table metadata differs');
      }
      const verified = {};
      for (const [name, projection] of Object.entries(sections)) {
        stage = `${subset ? 'ERP original' : 'restored'} catalog ${name}`;
        const key = identities[name];
        const oldKeys = new Set(snapshot[name].map(key));
        const rows = candidate[name].filter((item) => !subset || (
          ['constraints', 'indexes', 'policies'].includes(name) ? originalTables.has(item.table)
            : name === 'triggers' ? oldKeys.has(key(item)) || item.schema === 'public' && originalTables.has(item.table)
              : name === 'acl_entries' ? originalTargets.has(item.target) : oldKeys.has(key(item))
        ));
        const expected = sort(snapshot[name].map(projection));
        const actual = sort(rows.map(projection));
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          diagnostic = JSON.stringify({
            missing: expected.filter((item) => !actual.some((other) => key(other) === key(item))).map(key),
            extra: actual.filter((item) => !expected.some((other) => key(other) === key(item))).map(key),
            definitionMismatch: expected.filter((item) => actual.some((other) => key(other) === key(item) && JSON.stringify(other) !== JSON.stringify(item))).map(key),
          });
          assert.fail('Supported catalog preservation mismatch');
        }
        verified[name] = { count: actual.length, sha256: sha256(JSON.stringify(actual)) };
      }
      return verified;
    };
    verify(restored);
    let erpUpgrade;
    if (mode === '--with-erp') {
      stage = 'ERP original table inventory';
      assert.deepEqual([...originalTables].sort(), expectedTables, 'Unexpected source table inventory');
      const migrationRoot = new URL('../supabase/migrations/', import.meta.url);
      const files = (await readdir(migrationRoot)).filter((name) => /^\d{14}_.+\.sql$/.test(name)).sort();
      assert.ok(files.length, 'No versioned ERP migrations found');
      const migrations = [];
      // Restore used pg_catalog/off for exact definitions; migrations use their
      // normal public search path and function validation, like the ERP loader.
      await db.exec('SET search_path=public; SET check_function_bodies=on;');
      for (const name of files) {
        stage = `ERP migration ${name}`;
        const sql = await readFile(new URL(name, migrationRoot), 'utf8');
        try {
          await db.exec(sql);
        } catch (error) {
          // PostgreSQL's structured object identifiers are safe; message,
          // detail, query, context and assertion payloads may contain rows.
          diagnostic = JSON.stringify(Object.fromEntries(['schema', 'table', 'constraint', 'dataType']
            .filter((key) => typeof error[key] === 'string').map((key) => [key, error[key]])));
          throw error;
        }
        migrations.push({ name, sha256: sha256(sql) });
      }
      stage = 'ERP recapture of original public objects';
      const upgraded = await recapture();
      // The full upgraded catalog intentionally contains ERP views/tables and
      // grants outside patchwork-public-v1. Verify only the preserved subset;
      // never relax the strict pre-upgrade round-trip or ignore a SQL failure.
      const objects = verify(upgraded, true);
      erpUpgrade = {
        status: 'all local ERP migrations applied; original public rows and supported objects preserved',
        migrationCount: migrations.length, migrations, objects,
        tables: upgraded.tables.filter((table) => originalTables.has(table.name)).map(({ name, count, md5 }) => ({ name, count, md5 })),
      };
    }
    const report = {
      status: 'public data and supported catalog round-trip verified; full Supabase recovery NOT verified',
      snapshot: path, sha256: sha256(bytes), sourceVersion: snapshot.server_version, localVersion: restored.server_version,
      tables: restored.tables.map(({ name, count, md5 }) => ({ name, count, md5 })),
      verifiedSections: ['column definitions', 'table metadata', ...Object.keys(sections)],
      ...(erpUpgrade ? { erpUpgrade } : {}),
      limits: [
        'Sequence counters are non-MVCC; no write pause or sequence cache freeze was taken.',
        'Auth users are ID-only local FK stubs; credentials, sessions, identities, MFA, mail and Auth configuration are not backed up.',
        'Supabase extensions/runtime, PostgREST, Realtime/publications, Storage, vault secrets, network settings and migration ledger are not restored.',
        'Source PostgreSQL 17 and local PostgreSQL version differ; one connection cannot verify hosted concurrency or policy runtime equivalence.',
        'Object OIDs, physical storage, statistics, role attributes/memberships and comment replay are outside the portable restore check.',
        'Restoring definitions does not exercise application routines, triggers or end-user RLS semantics.',
      ],
    };
    const reportPath = join(dirname(path), `restore-check-${new Date().toISOString().replaceAll(':', '-')}.json`);
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    return { ...report, reportPath };
  } catch (error) {
    // SQL errors/assertion diffs can include PII. Output stage/SQLSTATE only.
    throw new Error(`Disposable restore failed at ${stage}; code=${error.code ?? 'CHECK'}; ${diagnostic ? `schema-only=${diagnostic}` : 'raw SQL/row details withheld'}`);
  } finally {
    if (harness) await harness.close();
    await rm(directory, { recursive: true, force: true }); // Only this invocation's own empty migration directory.
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((report) => console.log(JSON.stringify(report, null, 2))).catch((error) => {
    console.error(error.code ? `Snapshot input failed [${error.code}]` : error.message);
    process.exitCode = 1;
  });
}
