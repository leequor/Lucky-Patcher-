// PREPARED TOOLING, NOT EXECUTED ACCEPTANCE. No services/migrations are started.
// Offline --prepare emits erp-local-http.migrations.sql for a separate reviewed
// local psql application. It never applies SQL. The transaction marks the empty
// unlinked PG17 platform and retains exact raw ERP ledger sources, with no seeds.
// Offline: --prepare --stack <directory> --psql <PG17 exe> --next-port <port>
// Later, explicitly authorized: --run --apply --stack <same> --psql <same exe>
// One attempt per stack. Retain data/receipts after failure; inspect, never resume
// an uncertain mutation. Dispose of the entire isolated stack separately.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, readdir, realpath, rename, symlink, writeFile } from 'node:fs/promises';
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { saleCents, saleMoney } from '../app/lib/sale-money.mjs';
import { validateCustomerInput } from '../app/lib/customer-validation.mjs';
import { validateProductInput } from '../app/lib/product-validation.mjs';
import { validateEmployeeInput } from '../app/lib/employee-validation.mjs';
import { validatePriceInput } from '../app/lib/price-validation.mjs';
import { validateSaleInput } from '../app/lib/sale-validation.mjs';
import { validateSaleDetailInput } from '../app/lib/sale-detail-validation.mjs';
import { validateSalePaymentInput } from '../app/lib/sale-payment-validation.mjs';
import { migrationStatements } from './erp-cutover.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = join(ROOT, 'node_modules/@supabase/cli-windows-x64/bin/supabase.exe');
const NEXT = join(ROOT, 'node_modules/next/dist/bin/next');
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const forbiddenPorts = new Set([3000, 3100, 5432, ...Array.from({ length: 10 }, (_, i) => 54320 + i)]);
export const fixtureTables = ['auth.users', 'auth.identities', 'auth.sessions', 'auth.refresh_tokens',
  ...['users', 'user_rights', 'user_modules', 'user_password_setup', 'user_password_setup_attempts', 'user_email_changes',
    'customer', 'product', 'pricehist', 'products', 'product_prices', 'employee', 'department', 'job', 'jobhistory',
    'employee_job_history', 'sale', 'sale_detail', 'sale_payment', 'audit_log'].map((table) => `public.${table}`)];
class Failure extends Error { constructor(code) { super(code); this.code = code; } }
const need = (condition, code) => { if (!condition) throw new Failure(code); };
const hash = (data) => createHash('sha256').update(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data)).digest('hex');
const lit = (text) => `'${String(text).replaceAll("'", "''")}'`;
const canonicalPath = (path) => resolve(path).toLowerCase();
const within = (base, path) => { const value = relative(base, path); return value && !value.startsWith(`..${sep}`) && value !== '..' && !isAbsolute(value); };
const port = (value) => { const result = Number(value); need(/^\d+$/.test(String(value)) && Number.isSafeInteger(result) && result >= 1024 && result <= 65535 && !forbiddenPorts.has(result), 'nondefault-owned-port-required'); return result; };

export function parseArguments(args) {
  const values = {}, flags = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    need(!flags.has(key) && !Object.hasOwn(values, key), 'duplicate-or-unknown-option');
    if (['--prepare', '--run', '--apply'].includes(key)) flags.add(key);
    else { need(['--stack', '--psql', '--next-port'].includes(key) && args[i + 1] && !args[i + 1].startsWith('--'), 'duplicate-or-unknown-option'); values[key] = args[++i]; }
  }
  need(flags.has('--prepare') !== flags.has('--run') && values['--stack'] && values['--psql'], 'usage-requires-stack-psql-and-one-mode');
  const mode = flags.has('--run') ? 'run' : 'prepare';
  need(mode === 'run' ? flags.has('--apply') && !values['--next-port'] : !flags.has('--apply') && values['--next-port'], 'explicit-apply-or-preparation-port-required');
  return { mode, stack: values['--stack'], psql: values['--psql'], ...(mode === 'prepare' ? { nextPort: port(values['--next-port']) } : {}) };
}

export function parseStackConfig(text, nextPort) {
  // Read only the bounded primitive TOML settings this runner relies on. Reject
  // duplicate sections/keys rather than interpreting a second configuration.
  const sections = new Map([['', new Map()]]); let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const heading = /^\[([\w.]+)\]$/.exec(line);
    if (heading) { section = heading[1]; need(!sections.has(section), 'duplicate-config-section'); sections.set(section, new Map()); continue; }
    const field = /^(\w+)\s*=\s*(.+)$/.exec(line);
    need(field && !sections.get(section).has(field[1]), 'unsupported-or-duplicate-config-field');
    need(!/env\s*\(/i.test(field[2]), 'environment-backed-stack-config-forbidden');
    sections.get(section).set(field[1], field[2]);
  }
  const get = (name, key) => sections.get(name)?.get(key);
  const projectId = /^"(hope-erp-http-[0-9a-f-]+)"$/.exec(get('', 'project_id') || '')?.[1];
  need(projectId && (UUID.test(projectId.slice('hope-erp-http-'.length)) || /^[0-9a-f]{32}$/.test(projectId.slice('hope-erp-http-'.length))), 'unique-local-project-id-required');
  const config = { projectId, apiPort: port(get('api', 'port')), dbPort: port(get('db', 'port')),
    shadowPort: port(get('db', 'shadow_port')), nextPort: port(nextPort) };
  need(new Set([config.apiPort, config.dbPort, config.shadowPort, config.nextPort]).size === 4, 'ports-must-be-distinct');
  need(get('db', 'major_version') === '17' && get('api', 'enabled') === 'true' && get('db.seed', 'enabled') === 'false', 'pg17-api-and-disabled-seeds-required');
  config.apiOrigin = `http://127.0.0.1:${config.apiPort}`;
  config.nextOrigin = `http://127.0.0.1:${config.nextPort}`;
  need(get('auth', 'site_url') === JSON.stringify(config.nextOrigin) && get('auth', 'enable_signup') === 'false', 'local-site-and-disabled-public-signup-required');
  need(get('auth.email.smtp', 'enabled') !== 'true', 'smtp-must-remain-disabled');
  for (const fields of sections.values()) for (const value of fields.values()) {
    for (const url of value.matchAll(/https?:\/\/[^"\s,\]]+/g)) need([config.apiOrigin, config.nextOrigin].some((origin) => url[0] === origin || url[0].startsWith(`${origin}/`)), 'nonlocal-config-url-forbidden');
  }
  return config;
}

export async function inspectStack(directory, nextPort) {
  const stack = await realpath(resolve(directory));
  need(canonicalPath(stack) !== canonicalPath(ROOT) && !within(ROOT, stack), 'stack-must-be-outside-source');
  async function check(path, depth = 0) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const target = join(path, entry.name);
      need(!entry.isSymbolicLink() && !(await lstat(target)).isSymbolicLink(), 'stack-symlink-forbidden');
      need(!/^\.env/i.test(entry.name) && !['.git', '.vercel'].includes(entry.name) && entry.name !== 'project-ref', 'linked-or-env-stack-forbidden');
      if (entry.isDirectory() && (depth > 0 || entry.name === 'supabase')) await check(target, depth + 1);
    }
  }
  await check(stack);
  const bytes = await readFile(join(stack, 'supabase/config.toml'));
  return { stack, config: parseStackConfig(bytes.toString('utf8'), nextPort), configSha256: hash(bytes) };
}

function claims(token) { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')); } catch { return null; } }
function localKey(token, role, secret) {
  need(typeof token === 'string' && token.length < 4096 && typeof secret === 'string' && secret.length >= 32, 'local-signed-key-required');
  const parts = token.split('.');
  let header; try { header = JSON.parse(Buffer.from(parts[0], 'base64url')); } catch { throw new Failure('local-signed-key-required'); }
  need(parts.length === 3 && header.alg === 'HS256' && claims(token)?.role === role, 'local-signed-key-required');
  const actual = Buffer.from(parts[2], 'base64url'), expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  need(actual.length === expected.length && timingSafeEqual(actual, expected), 'local-key-signature-mismatch');
}
export function validateStackStatus(status, config) {
  need(status?.API_URL === config.apiOrigin, 'api-origin-must-match-literal-loopback-port');
  need(typeof status.DB_URL === 'string' && /^postgres(?:ql)?:\/\/postgres:[^\s@/]+@127\.0\.0\.1:\d+\/postgres$/.test(status.DB_URL), 'database-must-be-literal-loopback');
  const database = new URL(status.DB_URL);
  need(Number(database.port) === config.dbPort, 'database-port-mismatch');
  for (const [key, value] of Object.entries(status)) if (key.endsWith('_URL') && typeof value === 'string' && key !== 'DB_URL') {
    need(value === config.apiOrigin || value.startsWith(`${config.apiOrigin}/`), 'unowned-status-origin');
  }
  localKey(status.ANON_KEY, 'anon', status.JWT_SECRET);
  localKey(status.SERVICE_ROLE_KEY, 'service_role', status.JWT_SECRET);
  return { apiOrigin: config.apiOrigin, dbPort: config.dbPort, database: 'postgres', databasePassword: decodeURIComponent(database.password) };
}

export function localEnvironment(config, anonKey, inherited = process.env) {
  const allowed = new Set(['path', 'systemroot', 'windir', 'comspec', 'pathext', 'temp', 'tmp', 'userprofile', 'localappdata', 'appdata', 'homedrive', 'homepath']);
  return { ...Object.fromEntries(Object.entries(inherited).filter(([key]) => allowed.has(key.toLowerCase()))),
    NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: config.apiOrigin,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey, NEXT_PUBLIC_SITE_URL: config.nextOrigin, APP_URL: config.nextOrigin };
}
export function validateBrowserBundle(texts, status, config) {
  need(texts.some((text) => text.includes(config.apiOrigin)) && texts.some((text) => text.includes(status.ANON_KEY)), 'compiled-local-client-config-not-found');
  need(texts.every((text) => !/https?:\/\/[a-z0-9]{20}\.supabase\.(?:co|in)/i.test(text) && !text.includes(status.SERVICE_ROLE_KEY)), 'hosted-or-service-key-in-client-build');
}
export function validatePrepared(prepared, current) {
  need(prepared?.formatVersion === 1 && prepared.localOnly === true && prepared.runtimeAcceptance === 'NOT_RUN' && same(prepared.binding, current), 'preparation-stale-or-untrusted');
}
export function validateContainers(containers, config) {
  const names = ['db', 'auth', 'rest', 'kong'].map((service) => `/supabase_${service}_${config.projectId}`);
  need(Array.isArray(containers) && containers.length === names.length && names.every((name) => containers.some((c) => c.Name === name && c.State?.Running === true)), 'owned-local-services-not-running');
  const db = containers.find((c) => c.Name === names[0]), gateway = containers.find((c) => c.Name === names[3]);
  const mapping = (container, internal, external) => container.NetworkSettings?.Ports?.[`${internal}/tcp`]?.some((entry) => Number(entry.HostPort) === external);
  need(mapping(db, 5432, config.dbPort) && mapping(gateway, 8000, config.apiPort), 'owned-container-port-mismatch');
  const networks = Object.keys(db.NetworkSettings?.Networks || {});
  need(networks.some((network) => containers.every((c) => Object.hasOwn(c.NetworkSettings?.Networks || {}, network))), 'local-services-do-not-share-owned-network');
  return containers.map((c) => ({ name: c.Name, id: c.Id, image: c.Config?.Image }));
}
export function validateBaseline(value, config, migrations) {
  need(value?.database === 'postgres' && value.owner === true && value.marker === config.projectId && /^17\d{4}$/.test(value.serverVersion), 'empty-owned-pg17-database-required');
  need(/^\d{4}-\d{2}-\d{2}$/.test(value.today || ''), 'server-current-date-required');
  need(same(value.ledger, migrations.map((m) => ({ version: m.version, name: m.name, statementCount: 1, sha256: m.sha256 }))), 'raw-migration-ledger-mismatch');
  need(value.counts && same(Object.keys(value.counts).sort(), [...fixtureTables].sort()) && fixtureTables.every((table) => value.counts[table] === 0), 'fixture-database-not-empty');
}

export async function dispatchOnce(journal, label, send, save, expectedStatus = 200) {
  need(!journal.operations.some((entry) => entry.label === label), 'write-already-attempted-inspect-dont-resubmit');
  const entry = { label, state: 'intent', at: new Date().toISOString(), expectedStatus };
  journal.operations.push(entry); await save();
  let response;
  try { response = await send(); }
  catch { entry.state = 'uncertain'; await save(); throw new Failure('uncertain-write-inspect-dont-resubmit'); }
  entry.httpStatus = response.status;
  entry.state = response.status === expectedStatus ? 'confirmed-response' : 'unexpected-status';
  await save(); need(response.status === expectedStatus, 'unexpected-mutation-status-inspect-dont-resubmit');
  return response.data;
}

const cents = (value) => { need(typeof value === 'string' || typeof value === 'number', 'money-type'); const result = saleCents(value); need(result !== null, 'money-precision'); return result; };
export function reconcile(evidence, ids, paidAmount) {
  const paid = cents(paidAmount), balance = 10000 - paid, count = paid === 0 ? 0 : paid === 2500 ? 1 : 2;
  need([0, 2500, 10000].includes(paid), 'unsupported-stage');
  const { snapshot: s, transactions: t, customers: c, sql } = evidence;
  const totals = (row) => need(row && cents(row.total) === 10000 && cents(row.paid) === paid && cents(row.balance) === balance, 'totals-disagree');
  totals(s); totals(s.sale); totals(sql);
  need(s.sale.id === ids.sale && s.sale.customerCode === ids.customer && s.locked === (paid > 0), 'sale-identity-or-lock-disagrees');
  need(s.details?.length === 1 && s.details[0].id === ids.detail && s.details[0].productCode === ids.product
    && Number(s.details[0].quantity) === 1 && cents(s.details[0].unitPrice) === 10000 && cents(s.details[0].lineTotal) === 10000, 'line-not-original-one-unit');
  need(t?.report === 'balances-transactions' && t.total === 1 && t.rows?.length === 1 && t.rows[0].transaction === ids.sale && t.rows[0].customerCode === ids.customer, 'transaction-report-disagrees');
  need(c?.report === 'balances-customers' && c.total === 1 && c.rows?.length === 1 && c.rows[0].customerCode === ids.customer && Number(c.rows[0].saleCount) === 1, 'customer-report-disagrees');
  totals(t.rows[0]); totals(c.rows[0]);
  need(s.payments?.length === count && sql.paymentCount === count && sql.receipts?.length === count, 'payment-row-count-disagrees');
  const payments = (rows) => rows.map(({ id, receiptNumber, amount, method }) => ({ id, receiptNumber, amount: cents(amount), method })).sort((a, b) => a.receiptNumber.localeCompare(b.receiptNumber));
  const httpPayments = payments(s.payments);
  need(new Set(httpPayments.map((p) => p.id)).size === count && new Set(httpPayments.map((p) => p.receiptNumber)).size === count
    && httpPayments.every((p) => UUID.test(p.id) && /^OR-\d{6,}$/.test(p.receiptNumber) && p.method === 'cash')
    && httpPayments.reduce((sum, p) => sum + p.amount, 0) === paid && same(httpPayments, payments(sql.receipts)), 'receipt-or-amount-disagrees');
  need((ids.receipts || []).every((known) => httpPayments.some((payment) => same(payment, known))), 'previous-receipt-identity-changed');
  need(['customerCount', 'employeeCount', 'productCount', 'priceCount', 'saleCount', 'detailCount'].every((key) => sql[key] === 1)
    && sql.foreignActors === 0 && sql.paymentAuditCount === count && sql.saleAuditCount === 2 + count && sql.detailAuditCount === 1 && sql.marked === true, 'rows-or-actor-audits-disagree');
  return { total: '100.00', paid: saleMoney(paid), balance: saleMoney(balance), paymentCount: count, receipts: httpPayments };
}

async function files(directory, prefix = '') {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    need(!entry.isSymbolicLink(), 'source-symlink-forbidden');
    if (/^\.env/i.test(entry.name) || ['.git', '.vercel', '.next', 'node_modules', 'cache'].includes(entry.name)) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) result.push(...await files(join(directory, entry.name), path));
    else if (entry.isFile()) result.push(path);
  }
  return result.sort();
}
export async function sourceInventory() {
  const names = ['package.json', 'package-lock.json', 'next.config.mjs', 'postcss.config.mjs', 'jsconfig.json',
    'scripts/bootstrap-erp-owner.sql', 'scripts/test-erp-local-http.mjs', 'scripts/erp-cutover.mjs', 'scripts/public-snapshot.mjs'];
  for (const directory of ['app', 'public', 'supabase/migrations']) names.push(...(await files(join(ROOT, directory), directory)));
  const source = await Promise.all(names.sort().map(async (path) => { const bytes = await readFile(join(ROOT, path)); return { path, sha256: hash(bytes), bytes: bytes.length }; }));
  const migrations = source.filter((file) => file.path.startsWith('supabase/migrations/') && file.path.endsWith('.sql')).map((file) => {
    const name = file.path.split('/').at(-1), parsed = /^(\d{14})_([a-z0-9_]+)\.sql$/.exec(name);
    need(parsed && HASH.test(file.sha256), 'unexpected-migration-source');
    return { file: name, version: parsed[1], name: parsed[2], sha256: file.sha256, bytes: file.bytes };
  });
  need(migrations.length > 0 && new Set(migrations.map((m) => m.version)).size === migrations.length, 'migration-inventory-invalid');
  return { source, migrations };
}
function command(executable, args, { input, env = localEnvironment({ apiOrigin: '', nextOrigin: '' }, ''), cwd = ROOT, timeout = 30000 } = {}) {
  const result = spawnSync(executable, args, { cwd, env, input, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 12 * 1024 * 1024 });
  // Never serialize command output/errors: status/psql/Next may contain keys/rows.
  need(!result.error && result.status === 0, 'local-command-failed-output-withheld');
  return result.stdout;
}
// Windows kills only a spawnSync timeout's direct child. Assign the suspended
// build to a noninheritable kill-on-close job before any worker can fork.
const windowsJobSource = String.raw`
using System;
using System.Text;
using System.Diagnostics;
using System.Threading;
using System.Runtime.InteropServices;
public static class ErpBuildJob {
  [StructLayout(LayoutKind.Sequential)] struct Security { public int size; public IntPtr descriptor; public int inherit; }
  [StructLayout(LayoutKind.Sequential)] struct Startup {
    public int size; public IntPtr reserved, desktop, title;
    public uint x,y,width,height,charsX,charsY,fill,flags; public short show,reservedSize;
    public IntPtr reservedBytes,input,output,error;
  }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr process,thread; public uint pid,tid; }
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
    public long processTime,jobTime; public uint flags; public UIntPtr minimum,maximum;
    public uint processLimit; public UIntPtr affinity; public uint priority,scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes; }
  [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits { public BasicLimits basic; public IoCounters io; public UIntPtr processMemory,jobMemory,peakProcessMemory,peakJobMemory; }
  [StructLayout(LayoutKind.Sequential)] struct Accounting { public long user,kernel,periodUser,periodKernel; public uint faults,total,active,terminated; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr attrs,string name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job,int type,ref ExtendedLimits data,uint size);
  [DllImport("kernel32.dll")] static extern bool QueryInformationJobObject(IntPtr job,int type,out Accounting data,uint size,IntPtr length);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll")] static extern bool TerminateJobObject(IntPtr job,uint code);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool CreateProcessW(string app,StringBuilder line,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref Startup start,out ProcessInfo process);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr CreateFileW(string path,uint access,uint share,ref Security attrs,uint creation,uint flags,IntPtr template);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  public sealed class Result {
    public uint pid; public int? exitStatus; public bool completed,contained,timedOut,treeStopped;
    public int activeProcesses=-1; public uint totalProcesses;
  }
  public static Result Run(string app,string line,string cwd,uint timeout) {
    Result r=new Result(); IntPtr job=IntPtr.Zero,nul=new IntPtr(-1); ProcessInfo p=new ProcessInfo();
    try {
      job=CreateJobObjectW(IntPtr.Zero,null); if(job==IntPtr.Zero) return r;
      ExtendedLimits limits=new ExtendedLimits(); limits.basic.flags=0x2000; // KILL_ON_JOB_CLOSE; no breakaway.
      if(!SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimits)))) return r;
      Security security=new Security(); security.size=Marshal.SizeOf(typeof(Security)); security.inherit=1;
      nul=CreateFileW("NUL",0xC0000000,3,ref security,3,0x80,IntPtr.Zero); if(nul==new IntPtr(-1)) return r;
      Startup start=new Startup(); start.size=Marshal.SizeOf(typeof(Startup)); start.flags=0x100;
      start.input=nul; start.output=nul; start.error=nul; // Build output may contain credentials; never forward it.
      if(!CreateProcessW(app,new StringBuilder(line),IntPtr.Zero,IntPtr.Zero,true,0x08000004,IntPtr.Zero,cwd,ref start,out p)) return r;
      r.pid=p.pid;
      if(!AssignProcessToJobObject(job,p.process)) return r; // It remains suspended on failure.
      r.contained=true;
      if(ResumeThread(p.thread)==0xFFFFFFFF) return r;
      uint wait=WaitForSingleObject(p.process,timeout);
      r.timedOut=wait==258;
      uint exit;
      if(wait==0 && GetExitCodeProcess(p.process,out exit)) { r.exitStatus=unchecked((int)exit); r.completed=true; }
    } finally {
      if(r.contained) {
        TerminateJobObject(job,1); // Also removes lingering workers after a successful root exit.
        Stopwatch cleanup=Stopwatch.StartNew();
        do {
          Accounting count;
          if(!QueryInformationJobObject(job,1,out count,(uint)Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero)) break;
          r.activeProcesses=(int)count.active; r.totalProcesses=count.total;
          if(count.active==0) { r.treeStopped=true; break; }
          Thread.Sleep(20);
        } while(cleanup.ElapsedMilliseconds<5000);
      } else if(p.process!=IntPtr.Zero) { TerminateProcess(p.process,1); WaitForSingleObject(p.process,5000); }
      if(job!=IntPtr.Zero) CloseHandle(job); // Closing the last job handle kills children even if accounting failed.
      if(p.thread!=IntPtr.Zero) CloseHandle(p.thread);
      if(p.process!=IntPtr.Zero) CloseHandle(p.process);
      if(nul!=new IntPtr(-1)) CloseHandle(nul);
    }
    return r;
  }
}
`;
export function runContainedProcess(executable, args, { cwd, env, timeout, record = () => {} }, execute = spawnSync) {
  need(isAbsolute(executable) && isAbsolute(cwd) && [executable, cwd, ...args].every((s) => typeof s === 'string' && !s.includes('\0'))
    && Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 8 * 60 * 1000, 'bounded-owned-build-required');
  const proof = { containment: 'windows-job', pid: null, exitStatus: null, completed: false, contained: false,
    timedOut: false, treeStopped: false, activeProcesses: null, totalProcesses: null };
  record(proof); // Remains unconfirmed if the wrapper is killed or never returns evidence.
  const quote = (s) => `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1')}"`;
  const input = Buffer.from(JSON.stringify({ executable, line: [executable, ...args].map(quote).join(' '), cwd, timeout })).toString('base64');
  const script = `$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n${windowsJobSource}\n'@\n$c=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${input}'))|ConvertFrom-Json\n[ErpBuildJob]::Run($c.executable,$c.line,$c.cwd,[uint32]$c.timeout)|ConvertTo-Json -Compress`;
  const powershell = join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  let result;
  try { result = execute(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    cwd, env, encoding: 'utf8', windowsHide: true, timeout: timeout + 20000, maxBuffer: 1024 * 1024,
  }); } catch { record(proof); return proof; }
  if (Number.isSafeInteger(result.pid) && result.pid > 0) proof.wrapperPid = result.pid;
  proof.timedOut = result.error?.code === 'ETIMEDOUT';
  if (!result.error && result.status === 0) {
    let value; try { value = JSON.parse(result.stdout.trim()); } catch {}
    if (value && Number.isSafeInteger(value.pid) && value.pid > 0 && typeof value.contained === 'boolean'
      && typeof value.timedOut === 'boolean' && typeof value.completed === 'boolean'
      && Number.isSafeInteger(value.activeProcesses) && Number.isSafeInteger(value.totalProcesses)) {
      proof.pid = value.pid; proof.contained = value.contained; proof.completed = value.completed; proof.timedOut = value.timedOut;
      proof.exitStatus = Number.isSafeInteger(value.exitStatus) ? value.exitStatus : null;
      proof.activeProcesses = value.activeProcesses; proof.totalProcesses = value.totalProcesses;
      proof.treeStopped = value.contained && value.treeStopped === true && value.activeProcesses === 0;
    }
  }
  record(proof); return proof;
}
function parseJson(text) { try { return JSON.parse(text.trim()); } catch { throw new Failure('local-json-contract-invalid-output-withheld'); } }
async function binding(stackInfo, psql) {
  const actual = await realpath(resolve(psql));
  need((await lstat(actual)).isFile(), 'existing-psql-required');
  const version = command(actual, ['--version']);
  need(/^psql \(PostgreSQL\) 17\.\d+/.test(version), 'psql17-required');
  const inventory = await sourceInventory();
  await verifyMigrationCopies(stackInfo.stack, inventory.migrations);
  return { projectId: stackInfo.config.projectId, configSha256: stackInfo.configSha256, nextPort: stackInfo.config.nextPort,
    ...inventory, psqlSha256: hash(await readFile(actual)), cliSha256: hash(await readFile(CLI)) };
}
export async function verifyMigrationCopies(stack, migrations) {
  const automatic = await readdir(join(stack, 'supabase/migrations')).catch((error) => { if (error.code === 'ENOENT') return []; throw error; });
  need(automatic.length === 0, 'cli-auto-migrations-must-stay-empty');
  const copied = (await readdir(join(stack, 'erp-migrations'))).sort();
  need(same(copied, migrations.map((m) => m.file)), 'stack-migration-inventory-mismatch');
  for (const m of migrations) need(hash(await readFile(join(stack, 'erp-migrations', m.file))) === m.sha256, 'stack-migration-bytes-mismatch');
}
const ledgerSql = `(SELECT coalesce(jsonb_agg(jsonb_build_object('version',version,'name',name,'statementCount',cardinality(statements),
  'sha256',CASE WHEN cardinality(statements)=1 THEN encode(sha256(convert_to(statements[1],'UTF8')),'hex') ELSE NULL END) ORDER BY version),'[]') FROM supabase_migrations.schema_migrations)`;
export function buildLocalMigrationsSql(config, migrations) {
  need(/^hope-erp-http-(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.test(config.projectId), 'unique-local-project-id-required');
  const dbPort = port(config.dbPort);
  const directory = join(ROOT, 'supabase/migrations');
  const currentFiles = readdirSync(directory).filter((name) => name.endsWith('.sql')).sort();
  need(currentFiles.length > 0 && same(migrations.map((m) => m.file), currentFiles), 'exact-current-migration-chain-required');
  const quoted = (value) => {
    let tag = `$local_${hash(value).slice(0, 16)}$`;
    while (value.includes(tag)) tag = tag.replace(/\$$/, 'x$');
    return `${tag}${value}${tag}`;
  };
  const expected = migrations.map(({ version, name, sha256 }) => ({ version, name, statementCount: 1, sha256 }));
  const apply = migrations.map((m, index) => {
    need(m.file === `${m.version}_${m.name}.sql` && /^\d{14}$/.test(m.version) && /^[a-z0-9_]+$/.test(m.name)
      && (index === 0 || migrations[index - 1].version < m.version), 'migration-inventory-invalid');
    need(typeof m.source === 'string' && Buffer.byteLength(m.source) === m.bytes && hash(m.source) === m.sha256, 'migration-source-bytes-mismatch');
    need(hash(readFileSync(join(directory, m.file))) === m.sha256, 'migration-current-source-mismatch');
    return `${migrationStatements(m.source).map((statement) => `EXECUTE ${quoted(statement)};`).join('\n')}
  INSERT INTO supabase_migrations.schema_migrations(version,name,statements)
    VALUES (${lit(m.version)},${lit(m.name)},ARRAY[${quoted(m.source)}]::text[]);`;
  }).join('\n');
  const body = `DECLARE v_marker text;
BEGIN
  IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres'
    OR current_setting('server_version_num')::integer / 10000 <> 17
    OR current_setting('erp.local_http_transport',true) IS DISTINCT FROM ${lit(`127.0.0.1:${dbPort}`)}
    OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_database WHERE datname=current_database() AND pg_get_userbyid(datdba)=session_user)
  THEN RAISE EXCEPTION 'LOCAL_HTTP_MIGRATION_TARGET'; END IF;
  IF NOT pg_try_advisory_xact_lock(721904733) THEN RAISE EXCEPTION 'LOCAL_HTTP_MIGRATION_BUSY'; END IF;
  LOCK TABLE auth.users, auth.identities, auth.sessions, auth.refresh_tokens IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM auth.identities)
    OR EXISTS(SELECT 1 FROM auth.sessions) OR EXISTS(SELECT 1 FROM auth.refresh_tokens)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','f'))
    OR to_regnamespace('hope_reference') IS NOT NULL
  THEN RAISE EXCEPTION 'LOCAL_HTTP_MIGRATION_NOT_EMPTY'; END IF;
  SELECT shobj_description(oid,'pg_database') INTO v_marker FROM pg_catalog.pg_database WHERE datname=current_database();
  IF v_marker IS NOT NULL AND v_marker<>${lit(config.projectId)} THEN RAISE EXCEPTION 'LOCAL_HTTP_MIGRATION_FOREIGN_MARKER'; END IF;
  CREATE SCHEMA IF NOT EXISTS supabase_migrations;
  CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY,name text,statements text[]);
  LOCK TABLE supabase_migrations.schema_migrations IN EXCLUSIVE MODE;
  IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations) THEN RAISE EXCEPTION 'LOCAL_HTTP_MIGRATION_LEDGER_NOT_EMPTY'; END IF;
  EXECUTE format('COMMENT ON DATABASE %I IS %L',current_database(),${lit(config.projectId)});
  ${apply}
  IF (SELECT count(*) FROM supabase_migrations.schema_migrations) <> ${migrations.length}
    OR ${ledgerSql} IS DISTINCT FROM ${quoted(JSON.stringify(expected))}::jsonb
  THEN RAISE EXCEPTION 'LOCAL_HTTP_MIGRATION_LEDGER_MISMATCH'; END IF;
  IF ${fixtureTables.map((table) => `EXISTS(SELECT 1 FROM ${table})`).join(' OR ')}
  THEN RAISE EXCEPTION 'LOCAL_HTTP_MIGRATION_FIXTURE_ROWS'; END IF;
  IF shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM ${lit(config.projectId)}
  THEN RAISE EXCEPTION 'LOCAL_HTTP_MIGRATION_MARKER_CHANGED'; END IF;
END;`;
  return `-- Generated for ${config.projectId} on literal 127.0.0.1:${dbPort} only.
-- Runtime acceptance: NOT_RUN. SQL syntax/operator compatibility UNEXECUTED.
-- One attempt on an empty real local platform. Existing/partial ledgers are refused.
-- Manifest SHA256: ${hash(expected)}. Never apply to a hosted or existing database.
\\set ON_ERROR_STOP on
BEGIN;
SET LOCAL client_encoding = 'UTF8';
SET LOCAL standard_conforming_strings = on;
SET LOCAL client_min_messages = warning;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL idle_in_transaction_session_timeout = '60s';
SELECT pg_catalog.set_config('erp.local_http_transport', :'HOST' || ':' || :'PORT',true);
DO ${quoted(body)};
NOTIFY pgrst, 'reload schema';
COMMIT;
`;
}
function baselineSql() {
  return `SELECT jsonb_build_object('database',current_database(),'owner',current_user='postgres' AND current_user=session_user
    AND (SELECT r.rolname=current_user FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba WHERE d.datname=current_database()),
    'serverVersion',current_setting('server_version_num'),'marker',shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database'),
    'today',CURRENT_DATE::text,'ledger',${ledgerSql},'counts',jsonb_build_object(${fixtureTables.map((t) => `${lit(t)},(SELECT count(*) FROM ${t})`).join(',')}));`;
}
function psqlClient(executable, target) {
  const env = { ...localEnvironment({ apiOrigin: '', nextOrigin: '' }, ''), PGPASSWORD: target.databasePassword, PGCONNECT_TIMEOUT: '8', PGPASSFILE: 'NUL' };
  const args = ['-X', '--no-password', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(target.dbPort), '-U', 'postgres', '-d', 'postgres'];
  return {
    read(sql) { return parseJson(command(executable, args, { env, input: `BEGIN READ ONLY; SET LOCAL statement_timeout='20s'; ${sql}\nCOMMIT;` })); },
    bootstrap(sql, id, email) { command(executable, [...args, '-v', `owner_auth_id=${id}`, '-v', `owner_email=${email}`, '-v', 'dry_run=false', '-v', 'complete_existing_password=true'], { env, input: sql }); },
  };
}
function reconciliationSql(ids, actor, prefix) {
  need(UUID.test(actor) && UUID.test(ids.detail) && /^S\d{6,}$/.test(ids.sale) && /^H[A-F0-9]{7}$/.test(prefix), 'owned-fixture-identities-required');
  const s = lit(ids.sale), a = lit(actor), c = lit(ids.customer), e = lit(ids.employee), p = lit(ids.product);
  // Independent numeric aggregation, rather than calling the money/report RPCs.
  return `WITH d AS (SELECT coalesce(sum(round(quantity*unitprice,2)),0) total FROM public.sale_detail WHERE saleno=${s} AND NOT is_deleted),
    p AS (SELECT coalesce(sum(amount),0) paid FROM public.sale_payment WHERE saleno=${s} AND NOT is_deleted)
    SELECT jsonb_build_object('total',d.total::text,'paid',p.paid::text,'balance',(d.total-p.paid)::text,
    'paymentCount',(SELECT count(*) FROM public.sale_payment),
    'receipts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'receiptNumber',receipt_no,'amount',amount::text,'method',method) ORDER BY receipt_no),'[]') FROM public.sale_payment WHERE saleno=${s} AND NOT is_deleted),
    'customerCount',(SELECT count(*) FROM public.customer),'employeeCount',(SELECT count(*) FROM public.employee),
    'productCount',(SELECT count(*) FROM public.product),'priceCount',(SELECT count(*) FROM public.pricehist),
    'saleCount',(SELECT count(*) FROM public.sale),'detailCount',(SELECT count(*) FROM public.sale_detail),
    'foreignActors',(SELECT count(*) FROM public.audit_log WHERE entity_type IN ('sale','sale_detail','sale_payment') AND actor_id IS DISTINCT FROM ${a}::uuid),
    'paymentAuditCount',(SELECT count(*) FROM public.audit_log WHERE entity_type='sale_payment' AND action='insert' AND actor_id=${a}::uuid),
    'saleAuditCount',(SELECT count(*) FROM public.audit_log WHERE entity_type='sale' AND actor_id=${a}::uuid),
    'detailAuditCount',(SELECT count(*) FROM public.audit_log WHERE entity_type='sale_detail' AND action='insert' AND actor_id=${a}::uuid),
    'marked',EXISTS(SELECT 1 FROM public.customer WHERE custno=${c} AND custname LIKE ${lit(`Local HTTP ${prefix}%`)} AND NOT is_deleted)
      AND EXISTS(SELECT 1 FROM public.employee WHERE empno=${e} AND lastname=${lit(prefix)} AND NOT is_deleted AND sepdate IS NULL)
      AND EXISTS(SELECT 1 FROM public.product WHERE prodcode=${p} AND description LIKE ${lit(`Local HTTP ${prefix}%`)} AND NOT is_deleted)
      AND EXISTS(SELECT 1 FROM public.pricehist WHERE prodcode=${p} AND unitprice=100 AND NOT is_deleted)
      AND EXISTS(SELECT 1 FROM public.sale WHERE saleno=${s} AND custno=${c} AND salesperson_empno=${e} AND stamp_actor=${a}::uuid AND NOT is_deleted)
      AND EXISTS(SELECT 1 FROM public.sale_detail WHERE id=${lit(ids.detail)}::uuid AND saleno=${s} AND prodcode=${p} AND quantity=1 AND unitprice=100 AND stamp_actor=${a}::uuid AND NOT is_deleted)
      AND NOT EXISTS(SELECT 1 FROM public.sale_payment WHERE saleno<>${s} OR stamp_actor IS DISTINCT FROM ${a}::uuid OR is_deleted)) FROM d CROSS JOIN p;`;
}

async function atomic(path, value) { await writeFile(`${path}.new`, JSON.stringify(value, null, 2), { mode: 0o600 }); await rename(`${path}.new`, path); }
async function copySource(destination, source) {
  await mkdir(destination);
  for (const file of source) {
    const target = join(destination, file.path); await mkdir(resolve(target, '..'), { recursive: true });
    await copyFile(join(ROOT, file.path), target); need(hash(await readFile(target)) === file.sha256, 'scratch-source-copy-mismatch');
  }
  await symlink(join(ROOT, 'node_modules'), join(destination, 'node_modules'), 'junction');
}
async function freePort(value) {
  await new Promise((resolvePromise, reject) => {
    const server = createServer(); server.once('error', () => reject(new Failure('next-port-already-owned')));
    server.listen(value, '127.0.0.1', () => server.close(resolvePromise));
  });
}
function listener(pid, config) {
  need(Number.isSafeInteger(pid) && pid > 0, 'owned-next-pid-required');
  const powershell = join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const output = command(powershell, ['-NoProfile', '-NonInteractive', '-Command',
    `@(Get-NetTCPConnection -State Listen -LocalPort ${config.nextPort} -ErrorAction SilentlyContinue | Select-Object LocalAddress,OwningProcess) | ConvertTo-Json -Compress`]);
  const result = output.trim() ? parseJson(output) : [], entries = Array.isArray(result) ? result : [result];
  need(entries.length === 1 && entries[0].OwningProcess === pid && entries[0].LocalAddress === '127.0.0.1', 'next-listener-is-not-owned-loopback-process');
}
async function startNext(scratch, config, env, onSpawn) {
  await freePort(config.nextPort);
  const child = spawn(process.execPath, [NEXT, 'start', '--hostname', '127.0.0.1', '--port', String(config.nextPort)], { cwd: scratch, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  onSpawn(child); // Capture ownership before readiness can fail; finally owns stop.
    await new Promise((resolvePromise, reject) => {
      let text = '';
      const timer = setTimeout(() => { cleanup(); reject(new Failure('owned-next-readiness-timeout')); }, 60000);
      const cleanup = () => { clearTimeout(timer); child.stdout.off('data', onData); child.off('error', onError); child.off('exit', onExit); };
      const onData = (chunk) => { text = (text + chunk.toString()).slice(-4000); if (/Ready in/.test(text)) { cleanup(); resolvePromise(); } };
      const onError = () => { cleanup(); reject(new Failure('owned-next-start-failed')); };
      const onExit = () => { cleanup(); reject(new Failure('owned-next-exited-before-ready')); };
      child.stdout.on('data', onData); child.stderr.resume(); child.once('error', onError); child.once('exit', onExit);
    });
    child.stdout.resume(); listener(child.pid, config); return child;
}
export async function stopNext(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((done) => {
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} done(false); }, 5000);
    child.once('exit', () => { clearTimeout(timer); done(true); });
    try { child.kill(); } catch { clearTimeout(timer); done(false); }
  });
}
export async function stopOwnedProcesses(receipt, child) {
  receipt.ownedServerStopped = await stopNext(child);
  receipt.ownedBuildStopped = !receipt.build || receipt.build.treeStopped === true;
  receipt.ownedNextStopped = receipt.ownedServerStopped && receipt.ownedBuildStopped;
}

async function run(options) {
  need(process.platform === 'win32', 'runner-requires-reviewed-windows-process-check');
  const preparedFile = join(resolve(options.stack), 'erp-local-http.prepared.json');
  const prepared = options.mode === 'run' ? parseJson(await readFile(preparedFile, 'utf8')) : null;
  const info = await inspectStack(options.stack, options.nextPort ?? prepared?.binding?.nextPort);
  const current = await binding(info, options.psql), { config, stack } = info;
  if (options.mode === 'prepare') {
    const migrations = await Promise.all(current.migrations.map(async (m) => {
      const bytes = await readFile(join(ROOT, 'supabase/migrations', m.file)), source = bytes.toString('utf8');
      need(Buffer.from(source).equals(bytes), 'migration-utf8-required'); return { ...m, source };
    }));
    const migrationSql = buildLocalMigrationsSql(config, migrations), migrationSqlFile = join(stack, 'erp-local-http.migrations.sql');
    const schemaSql = { file: 'erp-local-http.migrations.sql', sha256: hash(migrationSql), bytes: Buffer.byteLength(migrationSql), syntaxAndOperatorCompatibility: 'UNEXECUTED' };
    await writeFile(preparedFile, JSON.stringify({ formatVersion: 1, localOnly: true, runtimeAcceptance: 'NOT_RUN', preparedAt: new Date().toISOString(), binding: current, schemaSql }, null, 2), { flag: 'wx', mode: 0o600 });
    await writeFile(migrationSqlFile, migrationSql, { flag: 'wx', mode: 0o600 });
    need(hash(await readFile(migrationSqlFile)) === schemaSql.sha256, 'generated-sql-write-mismatch');
    return { status: 'PREPARED_NOT_RUNTIME_TESTED', runtimeAcceptance: 'NOT_RUN', preparedFile, migrationSqlFile, schemaSql,
      sourceSha256: hash(current.source), migrations: current.migrations.length, networkRequests: 0 };
  }
  validatePrepared(prepared, current);
  need(prepared.schemaSql?.file === 'erp-local-http.migrations.sql' && hash(await readFile(join(stack, prepared.schemaSql.file))) === prepared.schemaSql.sha256, 'prepared-migration-sql-missing-or-changed');
  // The persistent one-shot marker intentionally survives all failures.
  await writeFile(join(stack, 'erp-local-http.started.json'), JSON.stringify({ startedAt: new Date().toISOString(), pid: process.pid }), { flag: 'wx', mode: 0o600 });
  const directory = join(stack, `acceptance-${randomUUID()}`); await mkdir(directory);
  const receiptFile = join(directory, 'receipt.safe.json');
  const receipt = { formatVersion: 1, localOnly: true, runtimeAcceptance: 'NOT_RUN', status: 'preflight', startedAt: new Date().toISOString(),
    projectId: config.projectId, apiOrigin: config.apiOrigin, nextOrigin: config.nextOrigin, dbPort: config.dbPort,
    sourceSha256: hash(current.source), source: current.source, migrations: current.migrations, nodeVersion: process.version,
    psqlSha256: current.psqlSha256, cliSha256: current.cliSha256, schemaSql: prepared.schemaSql, operations: [], requests: [], checks: [],
    retainedData: 'Synthetic local data remains. Dispose of the whole owned stack separately; no row cleanup or automatic retry.' };
  const save = () => atomic(receiptFile, receipt);
  let child, deadline = Date.now() + 12 * 60 * 1000, bearer, sql;
  const budget = () => need(Date.now() < deadline && receipt.requests.length < 90, 'run-deadline-or-request-budget-exceeded');
  await save();
  try {
    receipt.cliVersion = command(CLI, ['--version']).trim().match(/^\d+\.\d+\.\d+/)?.[0];
    const status = parseJson(command(CLI, ['--workdir', stack, 'status', '-o', 'json']));
    const target = validateStackStatus(status, config); sql = psqlClient(await realpath(options.psql), target);
    const docker = parseJson(command('docker', ['version', '--format', '{{json .Server}}']));
    need(docker?.Os === 'linux', 'running-linux-container-engine-required'); receipt.dockerVersion = docker.Version;
    const containerNames = ['db', 'auth', 'rest', 'kong'].map((service) => `supabase_${service}_${config.projectId}`);
    receipt.services = validateContainers(parseJson(command('docker', ['inspect', ...containerNames])), config);
    const baseline = sql.read(baselineSql()); validateBaseline(baseline, config, current.migrations);
    receipt.serverVersion = baseline.serverVersion; receipt.today = baseline.today;
    receipt.baseline = { counts: baseline.counts, ledgerSha256: hash(baseline.ledger), ownershipMarker: baseline.marker };
    receipt.nextVersion = parseJson(await readFile(join(ROOT, 'node_modules/next/package.json'), 'utf8')).version;
    receipt.psqlVersion = command(options.psql, ['--version']).trim().match(/17\.\d+/)?.[0];
    const scratch = join(directory, 'source'); await copySource(scratch, current.source);
    const env = localEnvironment(config, status.ANON_KEY);
    receipt.build = { state: 'started', at: new Date().toISOString(), treeStopped: false }; await save();
    const built = runContainedProcess(process.execPath, [NEXT, 'build'], { cwd: scratch, env,
      timeout: Math.min(8 * 60 * 1000, deadline - Date.now()), record: (value) => Object.assign(receipt.build, value) });
    await save();
    need(built.contained && built.completed && built.exitStatus === 0 && !built.timedOut && built.treeStopped, 'owned-build-failed-or-cleanup-unconfirmed');
    budget();
    const buildFiles = await files(join(scratch, '.next'), '.next');
    const browserFiles = buildFiles.filter((file) => file.startsWith('.next/static/') && file.endsWith('.js'));
    validateBrowserBundle(await Promise.all(browserFiles.map((file) => readFile(join(scratch, file), 'utf8'))), status, config);
    const buildHashes = await Promise.all(buildFiles.map(async (path) => [path, hash(await readFile(join(scratch, path)))]));
    receipt.build = { ...receipt.build, state: 'verified-local-bundle', buildId: (await readFile(join(scratch, '.next/BUILD_ID'), 'utf8')).trim(), sha256: hash(buildHashes), files: buildHashes.length };
    need(same(current.source, (await sourceInventory()).source), 'source-changed-during-build');
    child = await startNext(scratch, config, env, (started) => { child = started; receipt.nextPid = started.pid; }); await save();
    validateBaseline(sql.read(baselineSql()), config, current.migrations);

    const prefix = `H${randomBytes(4).toString('hex').slice(0, 7).toUpperCase()}`, today = baseline.today;
    const ids = { customer: `${prefix}C`, employee: `${prefix}E`, product: `${prefix}P` };
    receipt.marker = prefix;
    async function http(origin, path, { method = 'GET', body, admin = false, login = false } = {}) {
      budget(); need([config.apiOrigin, config.nextOrigin].includes(origin) && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\'), 'unowned-http-target');
      const url = new URL(path, origin); need(url.origin === origin && !url.hash && !url.username && !url.password, 'unowned-http-target');
      if (origin === config.apiOrigin) need(admin ? method === 'POST' && path === '/auth/v1/admin/users'
        : login ? method === 'POST' && path === '/auth/v1/token?grant_type=password' : method === 'GET' && path === '/auth/v1/user', 'auth-path-forbidden');
      else need(!admin && !login && (method === 'GET' && (['/api/health/supabase', '/api/session'].includes(path)
        || path === `/api/sales/${ids.sale}/payments` || /^\/api\/reports\?report=balances-(?:transactions|customers)$/.test(path))
        || method === 'POST' && ['/api/customers', '/api/employees', '/api/products', `/api/products/${ids.product}/prices`, '/api/sales', `/api/sales/${ids.sale}/details`, `/api/sales/${ids.sale}/payments`].includes(path)
        || ['PATCH', 'DELETE'].includes(method) && [`/api/sales/${ids.sale}`, `/api/sales/${ids.sale}/details/${ids.detail}`].includes(path)), 'fixture-path-forbidden');
      const headers = { Accept: 'application/json' };
      if (origin === config.apiOrigin) headers.apikey = admin ? status.SERVICE_ROLE_KEY : status.ANON_KEY;
      if (admin) headers.Authorization = `Bearer ${status.SERVICE_ROLE_KEY}`;
      else if (!login && bearer) headers.Authorization = `Bearer ${bearer}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const entry = { method, path: url.pathname, status: 'intent' }; receipt.requests.push(entry);
      let response;
      try { response = await fetch(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(Math.min(15000, deadline - Date.now())) }); }
      catch { entry.status = 'uncertain'; throw new Failure('http-transport-uncertain-output-withheld'); }
      entry.httpStatus = response.status; entry.status = 'responded';
      const text = await response.text(); need(text.length < 2_000_000, 'http-response-too-large');
      return { status: response.status, data: parseJson(text) };
    }
    const api = async (path) => { const result = await http(config.nextOrigin, path); need(result.status === 200, 'read-api-status-unexpected'); return result.data; };
    const mutate = (label, path, body, expected = 201, method = 'POST') => dispatchOnce(receipt, label,
      () => { budget(); listener(child.pid, config); return http(config.nextOrigin, path, { method, body }); }, save, expected);
    need((await api('/api/health/supabase')).status === 'connected', 'local-next-health-failed');
    const email = `${prefix.toLowerCase()}@hope-erp-http.invalid`, password = randomBytes(24).toString('base64url');
    const auth = await dispatchOnce(receipt, 'local-auth-admin-create', () => http(config.apiOrigin, '/auth/v1/admin/users', {
      method: 'POST', admin: true, body: { email, password, email_confirm: true, user_metadata: { name: `Local HTTP ${prefix}`, local_http_fixture: config.projectId } },
    }), save, 200);
    const actor = auth.id || auth.user?.id; need(UUID.test(actor || ''), 'auth-created-identity-invalid'); receipt.actorId = actor;
    const ownerCheck = sql.read(`SELECT jsonb_build_object('authCount',(SELECT count(*) FROM auth.users),'profileCount',(SELECT count(*) FROM public.users),
      'eligible',EXISTS(SELECT 1 FROM auth.users a JOIN public.users u USING(id) WHERE a.id=${lit(actor)}::uuid AND a.email=${lit(email)} AND a.email_confirmed_at IS NOT NULL AND coalesce(a.encrypted_password,'')<>''
      AND a.raw_user_meta_data->>'local_http_fixture'=${lit(config.projectId)} AND u.account_status='pending'));
    `);
    need(ownerCheck.authCount === 1 && ownerCheck.profileCount === 1 && ownerCheck.eligible === true, 'synthetic-only-first-owner-required');
    await dispatchOnce(receipt, 'bootstrap-local-first-owner', async () => {
      sql.bootstrap(await readFile(join(scratch, 'scripts/bootstrap-erp-owner.sql'), 'utf8'), actor, email);
      return { status: 200 };
    }, save);
    const login = await dispatchOnce(receipt, 'real-local-password-login', () => http(config.apiOrigin, '/auth/v1/token?grant_type=password', { method: 'POST', login: true, body: { email, password } }), save);
    const jwt = claims(login.access_token || '');
    need(login.user?.id === actor && jwt?.sub === actor && jwt.role === 'authenticated' && jwt.iss === `${config.apiOrigin}/auth/v1` && jwt.exp > Date.now() / 1000, 'real-local-login-not-verified');
    bearer = login.access_token;
    const verified = await http(config.apiOrigin, '/auth/v1/user'); need(verified.status === 200 && verified.data.id === actor, 'local-auth-user-not-verified');
    const session = await api('/api/session'); need(session.profile?.id === actor && session.profile.role === 'superadmin' && session.profile.account_status === 'active', 'local-next-session-not-active-owner');
    const inputs = {
      customer: { code: ids.customer, name: `Local HTTP ${prefix} customer`, address: 'Synthetic isolated fixture', pay_terms: 'Net 30' },
      employee: { empno: ids.employee, firstname: 'Local HTTP', lastname: prefix, gender: 'O', birthdate: '1990-01-01', hiredate: today, sepdate: null },
      product: { code: ids.product, description: `Local HTTP ${prefix} product`, unit: 'each' },
      price: { amount: '100.00', effective_date: today }, sale: { customerCode: ids.customer, salespersonId: ids.employee, saleDate: today },
      detail: { productCode: ids.product, quantity: '1' },
    };
    for (const [name, validate] of Object.entries({ customer: validateCustomerInput, employee: validateEmployeeInput, product: validateProductInput,
      price: validatePriceInput, sale: validateSaleInput, detail: validateSaleDetailInput })) need(validate(inputs[name]).value, 'generated-fixture-validator-rejected');
    await mutate('create-customer', '/api/customers', inputs.customer);
    await mutate('create-employee', '/api/employees', inputs.employee);
    await mutate('create-product', '/api/products', inputs.product);
    await mutate('create-price100', `/api/products/${ids.product}/prices`, inputs.price);
    const sale = await mutate('create-sale', '/api/sales', inputs.sale); ids.sale = sale.sale?.id;
    need(/^S\d{6,}$/.test(ids.sale || ''), 'generated-sale-id-invalid'); receipt.saleId = ids.sale;
    await mutate('create-one-unit-line', `/api/sales/${ids.sale}/details`, inputs.detail);
    const original = await api(`/api/sales/${ids.sale}/payments`); ids.detail = original.details?.[0]?.id;
    need(UUID.test(ids.detail || ''), 'generated-line-id-invalid');
    async function observe(stage, paid) {
      const snapshot = await api(`/api/sales/${ids.sale}/payments`), transactions = await api('/api/reports?report=balances-transactions'), customers = await api('/api/reports?report=balances-customers');
      const direct = sql.read(reconciliationSql(ids, actor, prefix));
      const proof = reconcile({ snapshot, transactions, customers, sql: direct }, ids, paid);
      ids.receipts = proof.receipts;
      receipt.checks.push({ stage, ...proof, at: new Date().toISOString(), actorAuditsAgree: true, bothBalanceReportsAgree: true, directSqlAgree: true }); await save();
      return { snapshot, proof, fingerprint: hash({ snapshot, direct }) };
    }
    await observe('unpaid', '0.00');
    const payments = ['25.00', '75.00'].map((amount, index) => ({ paymentDate: today, amount, method: 'cash', reference: `${prefix}-${index + 1}`, requestId: randomUUID() }));
    for (const payment of payments) need(validateSalePaymentInput(payment).value, 'server-date-not-accepted-by-payment-validator');
    const paymentPath = `/api/sales/${ids.sale}/payments`;
    const receiptNumbers = [];
    for (let index = 0; index < payments.length; index++) {
      const paid = index === 0 ? '25.00' : '100.00', label = index === 0 ? 'partial25' : 'full75';
      const result = await mutate(label, paymentPath, payments[index]);
      need(result.success === true && /^OR-\d{6,}$/.test(result.receiptNumber || '') && result.replayed !== true, 'new-cash-receipt-not-confirmed');
      const before = await observe(label, paid);
      need(before.proof.receipts.some((p) => p.receiptNumber === result.receiptNumber && p.amount === cents(payments[index].amount)), 'new-response-receipt-does-not-match-saved-payment');
      receiptNumbers.push(result.receiptNumber);
      const replay = await mutate(`${label}-exact-replay`, paymentPath, payments[index]);
      need(replay.success === true && replay.replayed === true && replay.receiptNumber === result.receiptNumber, 'exact-replay-receipt-changed');
      const after = await observe(`${label}-replayed`, paid); need(after.fingerprint === before.fingerprint, 'replay-changed-rows-or-stamps');
      if (index === 0) {
        const rejects = [
          ['overpayment', paymentPath, { ...payments[1], amount: '75.01', requestId: randomUUID() }, 'POST', /exceeds the remaining balance/],
          ['changed-request-payload', paymentPath, { ...payments[0], amount: '24.00' }, 'POST', /request ID was already used with different values/],
          ['changed-request-id', paymentPath, { ...payments[0], requestId: randomUUID() }, 'POST', /reference is already recorded/],
          ['paid-header-edit', `/api/sales/${ids.sale}`, inputs.sale, 'PATCH', /recorded payments cannot be edited/],
          ['paid-line-edit', `/api/sales/${ids.sale}/details/${ids.detail}`, { ...inputs.detail, quantity: '2' }, 'PATCH', /locked after the first payment/],
          ['paid-line-delete', `/api/sales/${ids.sale}/details/${ids.detail}`, undefined, 'DELETE', /locked after the first payment/],
          ['paid-sale-delete', `/api/sales/${ids.sale}`, undefined, 'DELETE', /recorded payments cannot be deleted/],
        ];
        for (const [name, path, body, method, message] of rejects) {
          const denied = await mutate(name, path, body, 409, method); need(typeof denied?.error === 'string' && message.test(denied.error), 'wrong-rejection-reason');
          need((await observe(name, paid)).fingerprint === after.fingerprint, 'denied-write-changed-state');
        }
      }
    }
    // Replaying partial25 after the balance reaches zero must still be idempotent.
    const before = await observe('fully-paid', '100.00');
    const replay = await mutate('partial25-replay-after-full', paymentPath, payments[0]);
    need(replay.replayed === true && replay.receiptNumber === receiptNumbers[0], 'paid-replay-not-original-receipt');
    need((await observe('final', '100.00')).fingerprint === before.fingerprint, 'paid-replay-changed-state');
    need(same(current.source, (await sourceInventory()).source), 'source-changed-during-acceptance');
    receipt.status = 'passed'; receipt.runtimeAcceptance = 'REAL_LOCAL_AUTH_NEXT_REST_PG_CASH_PASSED';
  } catch (error) {
    receipt.status = 'failed'; receipt.failure = error instanceof Failure ? error.code : 'unexpected-failure-details-withheld';
    receipt.runtimeAcceptance = 'NOT_PASSED';
  } finally {
    await stopOwnedProcesses(receipt, child); receipt.finishedAt = new Date().toISOString();
    if (!receipt.ownedNextStopped) { receipt.status = 'failed'; receipt.runtimeAcceptance = 'NOT_PASSED'; receipt.cleanupFailure = 'owned-build-or-server-stop-not-confirmed'; }
    await save();
  }
  need(receipt.status === 'passed', `local-acceptance-not-passed-receipt:${receiptFile}`);
  return { status: receipt.runtimeAcceptance, receiptFile, nextPid: receipt.nextPid, ownedNextStopped: receipt.ownedNextStopped, requests: receipt.requests.length };
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && canonicalPath(process.argv[1]) === canonicalPath(fileURLToPath(import.meta.url))) {
  if (process.argv.slice(2).join(' ') === '--help') console.log('Offline: --prepare --stack <unique-local-project-dir> --psql <existing-PG17-psql> --next-port <nondefault-port>\nEmits erp-local-http.prepared.json and erp-local-http.migrations.sql; SQL application is separate and unexecuted.\nAuthorized runtime only: --run --apply --stack <same> --psql <same>\nNo services started. One attempt per empty stack; inspect retained safe receipt/data after failure. Runtime acceptance is untested until an actual run passes.');
  else try { console.log(JSON.stringify(await run(parseArguments(process.argv.slice(2))))); }
  catch (error) { console.error(JSON.stringify({ status: 'NOT_PASSED', reason: error instanceof Failure ? error.code : 'preparation-or-local-run-failed-details-withheld' })); process.exitCode = 1; }
}
