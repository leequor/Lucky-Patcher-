import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, realpath, rm } from 'node:fs/promises';
import { resolve, relative, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const expectedTables = ['customers', 'devices', 'invoices', 'part_price_events', 'parts', 'profiles', 'ticket_events', 'ticket_parts', 'tickets'];
export const expectedSequences = ['invoice_number_seq', 'part_price_events_id_seq', 'ticket_number_seq'];
export const quoteIdent = (name) => `"${String(name).replaceAll('"', '""')}"`;
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function fingerprint(rows) {
  // Byte ordering matches PostgreSQL COLLATE "C"; duplicate rows remain significant.
  const sorted = rows.map((row) => Buffer.from(row, 'utf8')).sort(Buffer.compare);
  const digest = createHash('md5');
  sorted.forEach((row, index) => { if (index) digest.update('\n'); digest.update(row); });
  return digest.digest('hex');
}

export function decodeCapture(raw) {
  const result = JSON.parse(raw);
  if (!Array.isArray(result.rows) || result.rows.length !== 1 || result.error) throw new Error('Unexpected capture envelope');
  if (typeof result.rows[0].snapshot_text !== 'string') throw new Error('Snapshot must arrive as text');
  return JSON.parse(result.rows[0].snapshot_text);
}

export function validateSnapshot(snapshot) {
  if (snapshot.format !== 'patchwork-public-v1') throw new Error('Unknown snapshot format');
  if (snapshot.read_only !== 'on' || snapshot.isolation !== 'repeatable read' || snapshot.role !== 'postgres') {
    throw new Error('Read-only isolation/owner guarantee absent');
  }
  if (!Array.isArray(snapshot.tables) || !snapshot.tables.length) throw new Error('No captured tables');
  if (!Array.isArray(snapshot.unsupported) || snapshot.unsupported.length) throw new Error('Unsupported public schema features');
  const names = new Set();
  for (const table of snapshot.tables) {
    if (typeof table.name !== 'string' || names.has(table.name)) throw new Error('Invalid or duplicate table');
    names.add(table.name);
    if (!Array.isArray(table.rows) || table.rows.some((row) => typeof row !== 'string')) throw new Error('Rows must remain JSON text');
    if (table.rows.length > 100_000 || String(table.rows.length) !== table.count) throw new Error('Row count mismatch or capture bound exceeded');
    if (fingerprint(table.rows) !== table.md5) throw new Error('Row fingerprint mismatch');
  }
  for (const sequence of snapshot.sequences ?? []) {
    if (!/^-?\d+$/.test(sequence.last_value) || !['true', 'false'].includes(sequence.is_called)) throw new Error('Missing sequence state');
  }
}

export async function captureSql() {
  const data = expectedTables.map((name) => `SELECT '${name}'::text AS name,count(*)::text AS count,
    md5(coalesce(string_agg(rowtext,E'\\n' ORDER BY rowtext COLLATE "C"),'')) AS md5,
    coalesce(jsonb_agg(rowtext ORDER BY rowtext COLLATE "C"),'[]'::jsonb) AS rows
    FROM (SELECT row_to_json(t)::text AS rowtext FROM public.${quoteIdent(name)} t LIMIT 100001) r`).join('\nUNION ALL\n');
  const sequences = expectedSequences.map((name) => `SELECT '${name}'::text AS name,last_value::text AS last_value,is_called::text AS is_called FROM public.${quoteIdent(name)}`).join('\nUNION ALL\n');
  return (await readFile(new URL('./public-snapshot.sql', import.meta.url), 'utf8')).replace('/*TABLE_DATA*/', data).replace('/*SEQUENCE_STATE*/', sequences);
}

export function safeSummary(snapshot, bytes, path) {
  return {
    path, bytes: Buffer.byteLength(bytes), sha256: sha256(bytes),
    serverVersion: snapshot.server_version, capturedAt: snapshot.captured_at,
    readOnly: snapshot.read_only, isolation: snapshot.isolation, mvccSnapshot: snapshot.mvcc_snapshot,
    tables: snapshot.tables.map(({ name, count, md5 }) => ({ name, count, md5 })),
    objects: Object.fromEntries(['enums', 'sequences', 'constraints', 'indexes', 'routines', 'triggers', 'policies', 'acl_objects', 'acl_entries', 'default_privileges'].map((key) => [key, snapshot[key]?.length ?? 0])),
    unsupportedCount: snapshot.unsupported?.length ?? 0,
    sequenceConsistency: snapshot.sequence_consistency,
    status: 'captured; disposable restore not yet verified; not a full Supabase backup',
  };
}

async function main() {
  const [primaryArg, backupArg] = process.argv.slice(2);
  if (!primaryArg || !backupArg || process.argv.length !== 4) throw new Error('Usage: node scripts/public-snapshot.mjs <primary-checkout> <existing-private-backup-directory>');
  const primary = await realpath(primaryArg);
  const backup = await realpath(backupArg);
  // Git worktrees share a common git-dir. Check both checkout and repository roots.
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: primary, encoding: 'utf8' });
  if (git.status !== 0) throw new Error('Cannot verify private backup location');
  const common = git.stdout.trim();
  const roots = [primary, fileURLToPath(new URL('../', import.meta.url)), resolve(common, '..')];
  for (const root of roots) {
    const child = relative(root, backup);
    if (!child || (!child.startsWith('..') && !isAbsolute(child))) throw new Error('Backup directory must be outside git checkouts');
  }
  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  const directory = join(backup, `public-snapshot-${stamp}`);
  await mkdir(directory, { mode: 0o700 });
  const queryFile = join(directory, 'capture.sql');
  await writeFile(queryFile, await captureSql(), { flag: 'wx', mode: 0o600 });
  const cli = join(primary, 'node_modules', 'supabase', 'dist', 'supabase.js');
  const result = spawnSync(process.execPath, [cli, 'db', 'query', '--linked', '--project-ref', 'yzdkyfdbgjyzfupmsjbx', '--output-format', 'json', '--file', queryFile], {
    cwd: primary, encoding: 'utf8', timeout: 65_000, maxBuffer: 64 * 1024 * 1024,
    windowsHide: true, shell: false,
  });
  // Never forward CLI error text: provider errors can contain row values or credentials.
  await writeFile(join(directory, 'transport.json'), result.stdout || '', { flag: 'wx', mode: 0o600 });
  if (result.status !== 0 || result.error) throw new Error(`Capture transport failed; exit=${result.status ?? 'none'}, code=${result.error?.code ?? 'CLI'}; private evidence retained at ${directory}`);
  let snapshot;
  try {
    snapshot = decodeCapture(result.stdout);
    validateSnapshot(snapshot);
    if (snapshot.tables.map((table) => table.name).sort().join(',') !== expectedTables.join(',')) throw new Error('Unexpected public table inventory');
    if (snapshot.sequences.map((sequence) => sequence.name).sort().join(',') !== expectedSequences.join(',')) throw new Error('Unexpected sequence inventory');
  } catch {
    throw new Error(`Capture validation failed; private evidence retained at ${directory}`);
  }
  const bytes = `${JSON.stringify(snapshot, null, 2)}\n`;
  const snapshotPath = join(directory, 'snapshot.private.json');
  await writeFile(snapshotPath, bytes, { flag: 'wx', mode: 0o600 });
  const reread = await readFile(snapshotPath);
  if (sha256(reread) !== sha256(bytes)) throw new Error('Saved snapshot hash mismatch');
  const summary = safeSummary(snapshot, bytes, snapshotPath);
  await writeFile(join(directory, 'manifest.json'), `${JSON.stringify(summary, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  await rm(queryFile); // query is reproducible; raw response remains as original evidence.
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
