import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, createHmac } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { migrationStatements, splitSql } from '../scripts/erp-cutover.mjs';

// Offline preparation checks only; these are NOT real Auth/payment acceptance.
const runner = await import('../scripts/test-erp-local-http.mjs').catch((error) => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {};
  throw error;
});
function api(name) { assert.equal(typeof runner[name], 'function', `Missing ${name} safety check`); return runner[name]; }
const projectId = 'hope-erp-http-12345678-1234-4234-9234-123456789abc';
const configText = `project_id = "${projectId}"
[api]
enabled = true
port = 56101
[db]
port = 56102
shadow_port = 56100
major_version = 17
[db.seed]
enabled = false
[auth]
site_url = "http://127.0.0.1:56103"
enable_signup = false
[auth.email.smtp]
enabled = false
`;
const config = () => api('parseStackConfig')(configText, 56103);
const secret = 'offline-test-only-jwt-key-never-used-by-any-service';
function jwt(role) {
  const head = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ role, iss: 'supabase-demo', exp: 9999999999 })).toString('base64url');
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
}
const status = () => ({ API_URL: 'http://127.0.0.1:56101', DB_URL: 'postgresql://postgres:local-unit-password@127.0.0.1:56102/postgres',
  ANON_KEY: jwt('anon'), SERVICE_ROLE_KEY: jwt('service_role'), JWT_SECRET: secret });
const migration = { file: '20261211130000_password_setup_delivery.sql', version: '20261211130000', name: 'password_setup_delivery', sha256: 'a'.repeat(64), bytes: 20 };
const ledger = () => [{ version: migration.version, name: migration.name, statementCount: 1, sha256: migration.sha256 }];
function baseline() { return { database: 'postgres', owner: true, serverVersion: '170012', marker: projectId, today: '2026-12-11',
  ledger: ledger(), counts: Object.fromEntries(runner.fixtureTables.map((table) => [table, 0])) }; }

test('configuration requires an isolated project and distinct nondefault ports with no remote/SMTP env', () => {
  assert.equal(config().projectId, projectId);
  assert.equal(api('parseStackConfig')(configText.replace(projectId, `hope-erp-http-${'a'.repeat(32)}`)
    .replace('enable_signup = false', 'enable_signup = false\nadditional_redirect_urls = ["http://127.0.0.1:56103/reset-password"]'), 56103).nextPort, 56103);
  for (const text of [configText.replace(projectId, 'production'), configText.replace('56102', '5432'),
    configText.replace('56102', '56101'), configText.replace('56100', '54321'), configText.replace('major_version = 17', 'major_version = 16'),
    configText.replace('enabled = false', 'enabled = true'), configText.replace('127.0.0.1', 'localhost'),
    configText.replace('enable_signup = false', 'enable_signup = false\nsecret = "env(PRODUCTION_KEY)"'),
    configText.replace('[auth.email.smtp]\nenabled = false', '[auth.email.smtp]\nenabled = true'),
    `${configText}\n[api]\nport = 56200\n`]) assert.throws(() => api('parseStackConfig')(text, 56103));
});

test('CLI rejects supplied origins/env, missing explicit apply and arbitrary commands', () => {
  const parse = api('parseArguments');
  assert.equal(parse(['--prepare', '--stack', 'scratch', '--psql', 'psql.exe', '--next-port', '56103']).mode, 'prepare');
  assert.equal(parse(['--run', '--apply', '--stack', 'scratch', '--psql', 'psql.exe']).mode, 'run');
  for (const args of [[], ['--run', '--stack', 'scratch', '--psql', 'psql.exe'],
    ['--run', '--apply', '--stack', 'scratch', '--psql', 'psql.exe', '--origin', 'https://production.test'],
    ['--prepare', '--stack', 'x', '--stack', 'y', '--psql', 'psql'], ['--reset'], ['--prepare', '--apply']]) assert.throws(() => parse(args));
});

test('status requires literal loopback URLs matching the prepared ports and locally signed keys', () => {
  const validate = api('validateStackStatus');
  assert.equal(validate(status(), config()).apiOrigin, 'http://127.0.0.1:56101');
  for (const apiUrl of ['https://yzdkyfdbgjyzfupmsjbx.supabase.co', 'http://localhost:56101', 'http://127.1:56101',
    'http://2130706433:56101', 'http://127.0.0.1:54321', 'http://user@127.0.0.1:56101', 'http://127.0.0.1:56101/']) {
    assert.throws(() => validate({ ...status(), API_URL: apiUrl }, config()));
  }
  for (const db of ['postgresql://postgres:secret@remote.test:56102/postgres', 'postgresql://postgres:secret@127.1:56102/postgres',
    'postgresql://postgres:secret@127.0.0.1:56102/postgres?host=remote.test', 'postgresql://postgres:secret@127.0.0.1:5432/postgres']) {
    assert.throws(() => validate({ ...status(), DB_URL: db }, config()));
  }
  assert.throws(() => validate({ ...status(), ANON_KEY: jwt('service_role') }, config()));
  assert.throws(() => validate({ ...status(), JWT_SECRET: 'different-key' }, config()));
  assert.throws(() => validate({ ...status(), STUDIO_URL: 'https://production.test' }, config()));
});

test('filesystem guard rejects linked projects and env files before any fixture action', async () => {
  const inspect = api('inspectStack');
  const directory = await mkdtemp(join(homedir(), 'AppData/Local/Temp/opencode/hope-erp-http-unit-'));
  try {
    await mkdir(join(directory, 'supabase/.temp'), { recursive: true });
    await writeFile(join(directory, 'supabase/config.toml'), configText);
    assert.equal((await inspect(directory, 56103)).config.projectId, projectId);
    for (const file of ['.env.local', 'supabase/.env', 'supabase/.temp/project-ref']) {
      await writeFile(join(directory, file), 'blocked-fixture');
      await assert.rejects(() => inspect(directory, 56103));
      await rm(join(directory, file));
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('preparation binds exact current bytes, stack config, migrations and binaries', () => {
  const validate = api('validatePrepared');
  const current = { projectId, configSha256: 'b'.repeat(64), nextPort: 56103, source: [{ path: 'app/api/sales/route.js', sha256: 'c'.repeat(64) }],
    migrations: [migration], psqlSha256: 'd'.repeat(64), cliSha256: 'e'.repeat(64) };
  const prepared = { formatVersion: 1, localOnly: true, runtimeAcceptance: 'NOT_RUN', binding: current };
  validate(prepared, structuredClone(current));
  for (const key of ['projectId', 'configSha256', 'nextPort', 'source', 'migrations', 'psqlSha256', 'cliSha256']) {
    assert.throws(() => validate(prepared, { ...current, [key]: key === 'nextPort' ? 56109 : 'changed' }));
  }
  assert.throws(() => validate({ ...prepared, localOnly: false }, current));
});

test('raw migration copies are verified and CLI auto-application stays empty', async () => {
  const check = api('verifyMigrationCopies');
  const directory = await mkdtemp(join(homedir(), 'AppData/Local/Temp/opencode/hope-erp-http-unit-'));
  try {
    await mkdir(join(directory, 'erp-migrations'), { recursive: true });
    const bytes = 'SELECT 1;\r\n', m = { ...migration, sha256: createHash('sha256').update(bytes).digest('hex') };
    await writeFile(join(directory, 'erp-migrations', m.file), bytes);
    await check(directory, [m]); // A fresh CLI project may omit the empty directory.
    await mkdir(join(directory, 'supabase/migrations'), { recursive: true });
    await check(directory, [m]);
    await writeFile(join(directory, 'erp-migrations', m.file), 'SELECT 1;\n');
    await assert.rejects(() => check(directory, [m]), /bytes-mismatch/);
    await writeFile(join(directory, 'erp-migrations', m.file), bytes);
    await writeFile(join(directory, 'supabase/migrations', m.file), bytes);
    await assert.rejects(() => check(directory, [m]), /auto-migrations/);
    await rm(join(directory, 'supabase/migrations', m.file));
    await writeFile(join(directory, 'erp-migrations', 'unexpected.sql'), bytes);
    await assert.rejects(() => check(directory, [m]), /inventory-mismatch/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('current source inventory binds the migration README without treating it as executable SQL', async () => {
  const inventory = await api('sourceInventory')();
  const currentFiles = (await readdir(new URL('../supabase/migrations/', import.meta.url))).filter((name) => name.endsWith('.sql')).sort();
  assert.deepEqual(inventory.migrations.map((m) => m.file), currentFiles);
  assert.ok(inventory.migrations.every((m) => /^\d{14}_[a-z0-9_]+\.sql$/.test(m.file)));
  const readme = inventory.source.find((s) => s.path === 'supabase/migrations/README.md');
  assert.ok(readme, 'Non-SQL documentation remains bound by the current source receipt');
  const bytes = await readFile(new URL('../supabase/migrations/README.md', import.meta.url));
  assert.equal(readme.sha256, createHash('sha256').update(bytes).digest('hex'));
});

test('offline migration SQL guards one empty local transaction and preserves the exact current source ledger', async () => {
  const generate = api('buildLocalMigrationsSql');
  const directory = new URL('../supabase/migrations/', import.meta.url);
  const migrations = await Promise.all((await readdir(directory)).filter((name) => name.endsWith('.sql')).sort().map(async (file) => {
    const source = await readFile(new URL(file, directory), 'utf8'), [, version, name] = /^(\d{14})_(.+)\.sql$/.exec(file);
    return { file, version, name, source, bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') };
  }));
  assert.ok(migrations.some((m) => m.file === '20261211140000_restrict_hr_profile_reads.sql'));
  const sql = generate(config(), migrations);
  assert.match(sql, /Runtime acceptance: NOT_RUN/);
  assert.match(sql, /^\\set ON_ERROR_STOP on$/m);
  const statements = splitSql(sql.replace(/^\\set[^\n]*\n/m, ''));
  assert.equal(statements[0].tokens[0].value, 'BEGIN');
  assert.equal(statements.at(-1).tokens[0].value, 'COMMIT');
  assert.equal(statements.filter((s) => ['BEGIN', 'COMMIT', 'ROLLBACK'].includes(s.tokens[0].value)).length, 2);
  assert.match(sql, /:'HOST'.*:'PORT'/);
  const body = statements.find((s) => s.tokens[0].value === 'DO').tokens.find((t) => t.type === 'body').value;
  for (const guard of [/current_database\(\).*'postgres'/, /current_user.*'postgres'/, /session_user.*'postgres'/,
    /server_version_num/, /datdba/, /127\.0\.0\.1:56102/, /LOCK TABLE auth\.users/,
    /EXISTS\(SELECT 1 FROM auth\.users\)/, /nspname\s*=\s*'public'/,
    /EXISTS\(SELECT 1 FROM supabase_migrations\.schema_migrations\)/, /shobj_description/]) assert.match(body, guard);
  assert.ok(body.indexOf('LOCAL_HTTP_MIGRATION_NOT_EMPTY') < body.indexOf('COMMENT ON DATABASE'));
  assert.match(body, new RegExp(projectId));
  const inner = splitSql(body);
  const executed = inner.filter((s) => s.tokens[0].value === 'EXECUTE' && s.tokens[1]?.type === 'body').map((s) => s.tokens[1].value);
  assert.deepEqual(executed, migrations.flatMap((m) => migrationStatements(m.source)), 'Only the frozen operator splitter removes source transaction wrappers');
  const inserted = inner.filter((s) => s.tokens[0].value === 'INSERT');
  assert.equal(inserted.length, migrations.length);
  for (let i = 0; i < inserted.length; i++) {
    assert.deepEqual(inserted[i].tokens.filter((t) => t.type === 'string').map((t) => t.value), [`'${migrations[i].version}'`, `'${migrations[i].name}'`]);
    const raw = inserted[i].tokens.find((t) => t.type === 'body').value;
    assert.equal(raw, migrations[i].source);
    assert.equal(createHash('sha256').update(raw).digest('hex'), migrations[i].sha256);
  }
  assert.match(body, new RegExp(`count\\(\\*\\).*schema_migrations\\)\\s*<>\\s*${migrations.length}`));
  assert.match(body, /cardinality\(statements\)/);
  assert.match(body, /sha256\(convert_to\(statements\[1\]/);
  assert.match(body, /LOCAL_HTTP_MIGRATION_LEDGER_MISMATCH/);
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/);
  for (const changed of [migrations.slice(1), [migrations[0], ...migrations.slice(0, -1)],
    migrations.map((m, i) => i === 0 ? { ...m, source: `${m.source}\n` } : m),
    migrations.map((m, i) => i === 0 ? { ...m, sha256: 'f'.repeat(64) } : m)]) assert.throws(() => generate(config(), changed));
  assert.throws(() => generate({ ...config(), projectId: 'production' }, migrations));
});

test('actual service identity, shared network and published API/DB ports must belong to this stack', () => {
  const check = api('validateContainers');
  const containers = ['db', 'auth', 'rest', 'kong'].map((service) => ({ Name: `/supabase_${service}_${projectId}`, Id: `${service}-unit-id`,
    State: { Running: true }, Config: { Image: `unit/${service}:local` }, NetworkSettings: { Networks: { unitNetwork: {} },
      Ports: service === 'db' ? { '5432/tcp': [{ HostPort: '56102' }] } : service === 'kong' ? { '8000/tcp': [{ HostPort: '56101' }] } : {} } }));
  assert.equal(check(containers, config()).length, 4);
  for (const mutate of [(c) => { c[0].Name = '/supabase_db_other'; }, (c) => { c[1].State.Running = false; },
    (c) => { c[2].NetworkSettings.Networks = { differentNetwork: {} }; },
    (c) => { c[3].NetworkSettings.Ports['8000/tcp'][0].HostPort = '56199'; }]) {
    const value = structuredClone(containers); mutate(value); assert.throws(() => check(value, config()));
  }
});

test('empty database guard requires ownership marker, PG17, every fixture table and exact raw ledger', () => {
  const validate = api('validateBaseline');
  validate(baseline(), config(), [migration]);
  const bad = [];
  for (const table of runner.fixtureTables) { const value = baseline(); value.counts[table] = 1; bad.push(value); }
  const missing = baseline(); delete missing.counts['auth.users']; bad.push(missing);
  bad.push({ ...baseline(), marker: 'unowned' }, { ...baseline(), owner: false }, { ...baseline(), serverVersion: '160010' },
    { ...baseline(), ledger: [] }, { ...baseline(), ledger: [...ledger(), ...ledger()] },
    { ...baseline(), ledger: [{ ...ledger()[0], sha256: 'f'.repeat(64) }] },
    { ...baseline(), ledger: [{ ...ledger()[0], statementCount: 2 }] });
  for (const value of bad) assert.throws(() => validate(value, config(), [migration]));
});

test('build environment strips inherited service/DB/proxy settings and bundle guard rejects hosted config', () => {
  const env = api('localEnvironment')(config(), status().ANON_KEY, { PATH: 'tools', SUPABASE_ACCESS_TOKEN: 'private',
    DATABASE_URL: 'postgres://hosted', NEXT_PUBLIC_SUPABASE_URL: 'https://hosted', NODE_OPTIONS: '--require bad', HTTPS_PROXY: 'remote' });
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, 'http://127.0.0.1:56101');
  for (const key of ['SUPABASE_ACCESS_TOKEN', 'DATABASE_URL', 'NODE_OPTIONS', 'HTTPS_PROXY', 'SUPABASE_SERVICE_ROLE_KEY']) assert.equal(env[key], undefined);
  const scan = api('validateBrowserBundle');
  scan([`url="http://127.0.0.1:56101";key="${jwt('anon')}"`], status(), config());
  assert.throws(() => scan(['https://yzdkyfdbgjyzfupmsjbx.supabase.co'], status(), config()));
  assert.throws(() => scan([`http://127.0.0.1:56101 ${jwt('anon')} ${jwt('service_role')}`], status(), config()));
  assert.throws(() => scan(['no baked local config'], status(), config()));
});

test('write intentions are durable before send and uncertain or rejected writes cannot be resubmitted', async () => {
  const once = api('dispatchOnce'), journal = { operations: [] }, sequence = [];
  const send = async () => { sequence.push('send'); throw new Error('secret token and SQL details'); };
  const save = async () => sequence.push(journal.operations.at(-1).state);
  await assert.rejects(() => once(journal, 'cash25', send, save), /uncertain-write/);
  assert.deepEqual(sequence, ['intent', 'send', 'uncertain']);
  await assert.rejects(() => once(journal, 'cash25', send, save), /already-attempted/);
  assert.equal(sequence.filter((x) => x === 'send').length, 1);
  assert.equal(JSON.stringify(journal).includes('secret'), false);
  const rejected = { operations: [] };
  await assert.rejects(() => once(rejected, 'reject', async () => ({ status: 201 }), async () => {}, 409));
  assert.equal(rejected.operations[0].state, 'unexpected-status');
});

test('shutdown confirms only the captured child exit and handles an already signalled exit', async () => {
  const stop = api('stopNext');
  let kills = 0;
  const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null,
    kill() { kills++; queueMicrotask(() => { child.signalCode = 'SIGTERM'; child.emit('exit', null, 'SIGTERM'); }); return true; } });
  assert.equal(await stop(child), true);
  assert.equal(kills, 1);
  assert.equal(await stop(child), true);
  assert.equal(kills, 1);
  assert.equal(await stop(undefined), true);
  const denied = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, kill() { throw new Error('permission denied'); } });
  assert.equal(await stop(denied), false);
});

test('build wrapper failures keep process-tree cleanup unconfirmed and redact raw output', () => {
  const contained = api('runContainedProcess');
  for (const result of [
    { status: null, error: { code: 'ETIMEDOUT', message: 'private command output' }, stdout: '', stderr: 'private token' },
    { status: 1, stdout: 'private output', stderr: 'private SQL error' },
    { status: 0, stdout: JSON.stringify({ pid: 100, exitStatus: 0, contained: true, treeStopped: true, activeProcesses: 2, totalProcesses: 3, completed: true, timedOut: false }) },
    { status: 0, stdout: JSON.stringify({ pid: 100, exitStatus: 0, contained: false, treeStopped: true, activeProcesses: 0, totalProcesses: 3, completed: true, timedOut: false }) },
  ]) {
    const recorded = {};
    const proof = contained(process.execPath, ['-e', 'process.exit(0)'], {
      cwd: process.cwd(), env: {}, timeout: 1000, record: (value) => Object.assign(recorded, value),
    }, () => result);
    assert.equal(proof.treeStopped, false);
    assert.equal(recorded.treeStopped, false);
    assert.equal(JSON.stringify(proof).includes('private'), false);
  }
});

test('aggregate cleanup cannot claim success when build descendants remain unconfirmed', async () => {
  const stop = api('stopOwnedProcesses');
  for (const build of [{ state: 'started', treeStopped: false }, { state: 'failed' }, { treeStopped: true }]) {
    const receipt = { build };
    await stop(receipt, undefined);
    assert.equal(receipt.ownedServerStopped, true);
    assert.equal(receipt.ownedBuildStopped, build.treeStopped === true);
    assert.equal(receipt.ownedNextStopped, build.treeStopped === true);
  }
  const none = {};
  await stop(none, undefined);
  assert.equal(none.ownedNextStopped, true);
});

// Opt in only when capacity permits three short synthetic process trees.
test('Windows job disposes synthetic grandchildren after timeout, parent failure and parent success', {
  skip: process.platform !== 'win32' || process.env.ERP_LOCAL_HTTP_PROCESS_TEST !== '1'
    ? 'Requires Windows and explicit ERP_LOCAL_HTTP_PROCESS_TEST=1 after capacity review; no Next build or services.' : false,
}, async () => {
  const contained = api('runContainedProcess');
  const directory = await mkdtemp(join(homedir(), 'AppData/Local/Temp/opencode/hope-erp-http-job-unit-'));
  try {
    const entry = join(directory, 'tree.cjs');
    await writeFile(entry, `const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const [mode,directory]=process.argv.slice(2);
if(mode==='grandchild'){setInterval(()=>{},1000);}
else if(mode==='child'){const grandchild=spawn(process.execPath,[__filename,'grandchild',directory],{stdio:'ignore'});fs.writeFileSync(path.join(directory,'descendants.json'),JSON.stringify([process.pid,grandchild.pid]));setInterval(()=>{},1000);}
else{spawn(process.execPath,[__filename,'child',directory],{stdio:'ignore'});setInterval(()=>{if(fs.existsSync(path.join(directory,'descendants.json'))&&mode!=='timeout')process.exit(mode==='failure'?17:0);},10);}
`);
    for (const mode of ['timeout', 'failure', 'success']) {
      await rm(join(directory, 'descendants.json'), { force: true });
      const proof = contained(process.execPath, [entry, mode, directory], {
        cwd: directory, env: api('localEnvironment')(config(), jwt('anon')), timeout: 3500,
      });
      assert.equal(proof.contained, true, 'The root must enter its job before resuming');
      assert.equal(proof.treeStopped, true, 'Job accounting must confirm every child exited');
      assert.equal(proof.activeProcesses, 0);
      assert.ok(proof.totalProcesses >= 3, 'The job tracked the root, child and grandchild');
      assert.equal(proof.timedOut, mode === 'timeout');
      if (mode !== 'timeout') assert.equal(proof.exitStatus, mode === 'failure' ? 17 : 0);
      const descendants = JSON.parse(await readFile(join(directory, 'descendants.json'), 'utf8'));
      for (const pid of [proof.pid, ...descendants]) assert.throws(() => process.kill(pid, 0), (error) => error.code === 'ESRCH', `Owned synthetic process ${pid} must be absent`);
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

function evidence(paid = '100.00') {
  const balance = paid === '25.00' ? '75.00' : paid === '0.00' ? '100.00' : '0.00';
  const payments = paid === '0.00' ? [] : [{ id: '00000000-0000-4000-8000-000000000001', receiptNumber: 'OR-000001', amount: '25.00', method: 'cash' },
    ...(paid === '100.00' ? [{ id: '00000000-0000-4000-8000-000000000002', receiptNumber: 'OR-000002', amount: '75.00', method: 'cash' }] : [])];
  const money = { total: '100.00', paid, balance };
  return { snapshot: { ...money, locked: paid !== '0.00', sale: { id: 'S000001', customerCode: 'H1234567C', ...money },
    details: [{ id: '00000000-0000-4000-8000-000000000003', quantity: '1', unitPrice: '100.00', lineTotal: '100.00', productCode: 'H1234567P' }], payments },
    transactions: { report: 'balances-transactions', total: 1, rows: [{ transaction: 'S000001', customerCode: 'H1234567C', ...money }] },
    customers: { report: 'balances-customers', total: 1, rows: [{ customerCode: 'H1234567C', saleCount: 1, ...money }] },
    sql: { ...money, paymentCount: payments.length, receipts: payments.map((p) => ({ id: p.id, receiptNumber: p.receiptNumber, amount: p.amount, method: p.method })),
      customerCount: 1, employeeCount: 1, productCount: 1, priceCount: 1, saleCount: 1, detailCount: 1, foreignActors: 0, paymentAuditCount: payments.length,
      saleAuditCount: 2 + payments.length, detailAuditCount: 1, marked: true } };
}
const ids = { sale: 'S000001', customer: 'H1234567C', product: 'H1234567P', detail: '00000000-0000-4000-8000-000000000003' };
test('cent-exact reconciliation checks both reports, snapshot, receipts, direct SQL and actor audits', () => {
  const check = api('reconcile');
  for (const paid of ['0.00', '25.00', '100.00']) check(evidence(paid), ids, paid);
  for (const mutate of [
    (e) => { e.customers.rows[0].balance = '0.01'; }, (e) => { e.transactions.rows[0].paid = '99.99'; },
    (e) => { e.snapshot.payments.push(e.snapshot.payments[0]); }, (e) => { e.sql.receipts[1].receiptNumber = 'OR-WRONG'; },
    (e) => { e.sql.paymentCount = 3; }, (e) => { e.sql.foreignActors = 1; }, (e) => { e.sql.paymentAuditCount = 3; },
    (e) => { e.sql.saleAuditCount++; }, (e) => { e.sql.marked = false; }, (e) => { e.snapshot.details[0].quantity = '2'; },
    (e) => { e.snapshot.sale.id = 'different'; }, (e) => { e.sql.paid = '100.001'; },
    (e) => { e.customers.rows[0].saleCount = 2; }, (e) => { e.snapshot.locked = false; },
  ]) { const value = evidence(); mutate(value); assert.throws(() => check(value, ids, '100.00')); }
  const original = evidence('25.00').snapshot.payments[0];
  const known = { ...ids, receipts: [{ ...original, amount: 2500 }] };
  check(evidence(), known, '100.00');
  const replaced = evidence(); replaced.snapshot.payments[0].id = replaced.sql.receipts[0].id = '00000000-0000-4000-8000-000000000009';
  assert.throws(() => check(replaced, known, '100.00'), /identity-changed/);
});
