// Incremental release after the immutable 40-file cutover. Fixed target/scope.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { artifactRoot, erpTables, legacyVersions, loadMigrations, migrationStatements, projectRef, query, stateSql } from './erp-cutover.mjs';
import { expectedTables, quoteIdent, sha256 } from './public-snapshot.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const upgradeFile = '20261211120000_reference_workflow_parity.sql';
export const routines = ['erp_sales_list', 'erp_list_employees', 'erp_list_hr_lookups', 'erp_sale_snapshot', 'save_employee_history', 'erp_catalogue_guard'];
const literal = (text) => `'${String(text).replaceAll("'", "''")}'`;
const hashSql = (sql) => `encode(pg_catalog.sha256(convert_to((${sql})::text,'UTF8')),'hex')`;
const settings = "SET LOCAL search_path=pg_catalog; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s'; SET LOCAL idle_in_transaction_session_timeout='150s'; SET LOCAL timezone='UTC'; SET LOCAL datestyle='ISO, YMD'; SET LOCAL standard_conforming_strings=on; SET LOCAL client_min_messages=error;";
const sourceManifest = (rows) => rows.map(({file,version,name,sha256:hash,bytes}) => ({file,version,name,sha256:hash,bytes}));

export async function loadUpgrade() {
  const file = join(root,'supabase','migrations',upgradeFile), source = await readFile(file,'utf8');
  const statements = migrationStatements(source);
  assert.equal(statements.length,routines.length,'Only the six reviewed routine replacements are supported');
  assert.deepEqual(statements.map((sql) => sql.replace(/^(?:\s|--[^\n]*(?:\n|$))*/, '').match(/^CREATE OR REPLACE FUNCTION public\.([a-z_]+)\(/)?.[1]).sort(),[...routines].sort());
  return {file:upgradeFile,version:upgradeFile.slice(0,14),name:upgradeFile.slice(15,-4),sha256:sha256(source),bytes:Buffer.byteLength(source),source,statements};
}

export function snapshotSql(core, upgrade) {
  const tables = [...new Set([...expectedTables,...erpTables])].map((name) => `public.${quoteIdent(name)}`)
    .concat(['auth.users','hope_reference.batches','hope_reference.rows','hope_reference.applications']);
  const data = tables.map((table) => `SELECT ${literal(table)} AS name,count(*)::text AS count,
    ${hashSql("coalesce(string_agg(rowtext,E'\\n' ORDER BY rowtext COLLATE \"C\"),'')")} AS sha256
    FROM (SELECT to_jsonb(t)::text rowtext FROM ${table} t) rows`).join(' UNION ALL ');
  const names = routines.map(literal).join(',');
  return `WITH current_state(value) AS (${stateSql([...core,upgrade],[...new Set([...expectedTables,...erpTables])])}), rows AS (${data}), functions AS (
    SELECT p.oid::text AS oid,p.proname AS name,p.oid::regprocedure::text AS identity,
      ${hashSql('jsonb_build_array(p.proowner,p.proacl,p.proconfig,p.prokind,p.prosecdef,p.provolatile)')} AS contract,
      ${hashSql('pg_get_functiondef(p.oid)')} AS body
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN('f','p')
      AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
  ) SELECT jsonb_build_object('state',(SELECT value FROM current_state),
    'rows',(SELECT jsonb_agg(to_jsonb(r) ORDER BY name COLLATE "C") FROM rows r),
    'functions',(SELECT jsonb_agg(to_jsonb(f) ORDER BY identity COLLATE "C") FROM functions f),
    'changedFunctions',(SELECT jsonb_agg(to_jsonb(f) ORDER BY identity COLLATE "C") FROM functions f WHERE name IN(${names})))`;
}

export function preserved(snapshot) {
  return {rows:snapshot.rows,tables:snapshot.state.tables,referenceTables:snapshot.state.reference_tables,
    objects:snapshot.state.objects.filter((entry)=>!(entry.kind==='routine' && routines.some((name)=>entry.key.startsWith(`public.${name}(`)))),legacy:snapshot.state.ledger.filter((row)=>legacyVersions.includes(row.version)),
    functions:snapshot.functions.map(({body,...entry}) => routines.includes(entry.name) ? entry : {...entry,body})};
}

export function validateSnapshot(snapshot, core, upgrade, applied) {
  const s=snapshot?.state;
  assert(s?.database==='postgres' && s.role==='postgres' && s.session_role==='postgres' && s.database_owner==='postgres' && s.server_version_num==='170012','Exact target/owner required');
  assert.deepEqual(s.ledger.filter((row)=>legacyVersions.includes(row.version)).map((row)=>row.version),legacyVersions);
  assert.equal(s.ledger.length,52+Number(applied),'Unexpected or partial ledger');
  for(const m of [...core,...(applied?[upgrade]:[])]) {
    const row=s.ledger.find((row)=>row.version===m.version);
    assert(row?.erp?.name===m.name && row.erp.statement_count===1 && row.erp.source_sha256===m.sha256,'Ledger/source mismatch');
  }
  assert.equal(snapshot.changedFunctions?.length,routines.length);
  assert.equal(snapshot.rows?.length,new Set([...expectedTables,...erpTables]).size+4);
  assert.deepEqual(s.tables,[...new Set([...expectedTables,...erpTables])].sort(),'Unexpected public table inventory');
  assert.deepEqual(s.reference_tables,['applications','batches','rows'],'Unexpected reference table inventory');
  return snapshot;
}

export function transactionSql(core, upgrade, before, apply=false) {
  const expected=literal(JSON.stringify(preserved(before))), query=snapshotSql(core,upgrade);
  const preserve = (value) => `jsonb_build_object('rows',${value}->'rows','tables',${value}->'state'->'tables',
    'referenceTables',${value}->'state'->'reference_tables','objects',
    (SELECT jsonb_agg(r ORDER BY r->>'kind' COLLATE "C",r->>'key' COLLATE "C") FROM jsonb_array_elements(${value}->'state'->'objects') r WHERE NOT(r->>'kind'='routine' AND split_part(r->>'key','(',1)=ANY(ARRAY[${routines.map((name)=>literal('public.'+name))}]::text[]))),
    'legacy',(SELECT jsonb_agg(r ORDER BY r->>'version') FROM jsonb_array_elements(${value}->'state'->'ledger') r WHERE r->>'version'=ANY(ARRAY[${legacyVersions.map(literal)}]::text[])),
    'functions',(SELECT jsonb_agg(CASE WHEN r->>'name'=ANY(ARRAY[${routines.map(literal)}]::text[]) THEN r-'body' ELSE r END ORDER BY r->>'identity' COLLATE "C") FROM jsonb_array_elements(${value}->'functions') r))`;
  const ledgerMatches = core.map((m)=>`EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=${literal(m.version)} AND name=${literal(m.name)} AND cardinality(statements)=1 AND ${hashSql('statements[1]')}=${literal(m.sha256)})`).join(' AND ');
  const body=`DECLARE b jsonb; a jsonb; BEGIN
    IF current_database()<>'postgres' OR current_user<>session_user OR session_user<>'postgres' OR current_setting('server_version_num')<>'170012' THEN RAISE EXCEPTION 'REFERENCE_UPGRADE_TARGET'; END IF;
    IF NOT pg_try_advisory_xact_lock(721904732) THEN RAISE EXCEPTION 'REFERENCE_UPGRADE_BUSY'; END IF;
    LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE ${[...new Set([...expectedTables,...erpTables])].map((n)=>`public.${quoteIdent(n)}`).join(',')},hope_reference.batches,hope_reference.rows,hope_reference.applications IN SHARE MODE;
    LOCK TABLE supabase_migrations.schema_migrations IN EXCLUSIVE MODE;
    ${query} INTO b;
    IF b->'changedFunctions' IS DISTINCT FROM ${literal(JSON.stringify(before.changedFunctions))}::jsonb THEN RAISE EXCEPTION 'REFERENCE_UPGRADE_ROUTINE_DRIFT'; END IF;
    IF ${preserve('b')} IS DISTINCT FROM ${expected}::jsonb THEN RAISE EXCEPTION 'REFERENCE_UPGRADE_PREFLIGHT_DRIFT'; END IF;
    IF NOT(${ledgerMatches}) OR (SELECT count(*) FROM supabase_migrations.schema_migrations)<>52
      OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=${literal(upgrade.version)}) THEN RAISE EXCEPTION 'REFERENCE_UPGRADE_LEDGER'; END IF;
    ${upgrade.statements.map((s)=>`EXECUTE ${literal(s)};`).join('\n')}
    INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES(${literal(upgrade.version)},${literal(upgrade.name)},ARRAY[${literal(upgrade.source)}]::text[]);
    ${query} INTO a;
    IF ${preserve('a')} IS DISTINCT FROM ${expected}::jsonb THEN RAISE EXCEPTION 'REFERENCE_UPGRADE_PRESERVATION'; END IF;
    INSERT INTO pg_temp.reference_upgrade_result VALUES(jsonb_build_object('status','${apply?'commit-requested':'rollback-requested'}','snapshot',a));
  END;`;
  return `BEGIN;\n${settings}\nCREATE TEMP TABLE reference_upgrade_result(payload jsonb) ON COMMIT DROP;\nDO ${literal(body)};\nSELECT payload::text AS cutover_text FROM pg_temp.reference_upgrade_result;\n${apply?'COMMIT':'ROLLBACK'};`;
}

export async function main(args=process.argv.slice(2), executeQuery=query) {
  const mode=args[0] || '--preflight';
  assert(['--preflight','--dry-run','--apply'].includes(mode) && (args.length===0 || args.length===(mode==='--apply'?2:1)),'Use --preflight, --dry-run, or --apply <verified-receipt>');
  const core=await loadMigrations(), upgrade=await loadUpgrade(), manifest=sourceManifest([...core,upgrade]);
  let receipt;
  if(mode==='--apply') {
    const file=await realpath(args[1]), base=await realpath(artifactRoot), child=relative(base,file);
    assert(child && !child.startsWith('..') && !isAbsolute(child),'Receipt must be in approved artifact directory');
    receipt=JSON.parse(await readFile(file,'utf8'));
    assert.equal(receipt.projectRef,projectRef); assert.equal(receipt.status,'rolled-back-verified'); assert.deepEqual(receipt.migrations,manifest);
  }
  await mkdir(artifactRoot,{recursive:true}); const directory=await mkdtemp(join(artifactRoot,'reference-upgrade-'));
  const save=async(name,value)=>{const file=join(directory,name);await writeFile(file,typeof value==='string'?value:JSON.stringify(value,null,2),{flag:'wx',mode:0o600});return file;};
  const read=async(name)=>executeQuery(await save(name,`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n${settings}\n${snapshotSql(core,upgrade)}::text AS cutover_text;\nROLLBACK;`));
  const before=await read('preflight.sql'), applied=before.state.ledger.some((r)=>r.version===upgrade.version);
  validateSnapshot(before,core,upgrade,applied); await save('preflight.json',before);
  if(mode==='--preflight') return {status:applied?'already-applied':'pending',directory,ledgerEntries:before.state.ledger.length};
  assert(!applied,'Already applied; use read-only preflight to verify, never repeat a schema write');
  if(receipt) assert(same(preserved(before),receipt.preserved),'State changed since rehearsal; review before a new rehearsal');
  if(receipt) assert.deepEqual(before.changedFunctions,receipt.changedFunctions,'Target routines changed since rehearsal; review before a new rehearsal');
  const sql=transactionSql(core,upgrade,before,mode==='--apply');
  await save('prepared.json',{migrations:manifest,sqlSha256:sha256(sql),preserved:preserved(before)});
  const result=await executeQuery(await save('transaction.sql',sql));
  assert.equal(result.status,mode==='--apply'?'commit-requested':'rollback-requested');
  validateSnapshot(result.snapshot,core,upgrade,true); assert.deepEqual(preserved(result.snapshot),preserved(before));
  const after=await read('confirm.sql'); validateSnapshot(after,core,upgrade,mode==='--apply');
  assert.deepEqual(preserved(after),preserved(before));
  if(mode==='--dry-run') assert.deepEqual(after.functions,before.functions,'Rollback must restore all function definitions');
  else assert.deepEqual(after.functions,result.snapshot.functions,'Committed definitions must match transaction result');
  const saved=await save('receipt.json',{status:mode==='--apply'?'committed-verified':'rolled-back-verified',projectRef,migrations:manifest,preserved:preserved(after),
    changedFunctions:after.changedFunctions,verifiedAt:new Date().toISOString(),ledgerEntries:after.state.ledger.length});
  return {status:mode==='--apply'?'committed-verified':'rolled-back-verified',receipt:saved,ledgerEntries:after.state.ledger.length};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  if(process.env.NODE_TEST_CONTEXT) { const {test}=await import('node:test'); test('Reference upgrade hosted operator',{skip:'Run explicit reviewed preflight/rehearsal/apply separately'},()=>{}); }
  else main(process.argv.slice(2).length?process.argv.slice(2):['--preflight']).then((value)=>console.log(JSON.stringify(value,null,2))).catch(()=>{
    console.error('Reference upgrade stopped. Retain artifacts and inspect read-only state before retry; raw SQL/provider values withheld.');process.exitCode=1;
  });
}
