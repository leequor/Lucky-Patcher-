// One fixed additive release after the immutable 41-source / 53-entry baseline.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { artifactRoot, erpTables, legacyVersions, loadMigrations, migrationStatements, projectRef, query } from './erp-cutover.mjs';
import { loadUpgrade as loadReference, snapshotSql as referenceSnapshot } from './erp-reference-upgrade.mjs';
import { expectedTables, quoteIdent, sha256 } from './public-snapshot.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
export const upgradeFile='20261211130000_password_setup_delivery.sql';
export const addedRoutines=['erp_reserve_password_setup','erp_publish_password_setup','erp_cancel_password_setup'];
export const replacedRoutines=['erp_auth_account_event','erp_check_password_setup','erp_complete_password_setup'];
const affectedNames=[...replacedRoutines,'erp_issue_password_setup'];
const deliveryTable='user_password_setup_attempts';
const tables=[...new Set([...expectedTables,...erpTables])].sort();
const lit=s=>`'${String(s).replaceAll("'","''")}'`;
const names=a=>`ARRAY[${a.map(lit)}]::text[]`;
const hash=s=>`encode(sha256(convert_to((${s})::text,'UTF8')),'hex')`;
const manifest=rows=>rows.map(({file,version,name,sha256,bytes})=>({file,version,name,sha256,bytes}));
const settings="SET LOCAL search_path=pg_catalog; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s'; SET LOCAL idle_in_transaction_session_timeout='150s'; SET LOCAL timezone='UTC'; SET LOCAL datestyle='ISO, YMD'; SET LOCAL standard_conforming_strings=on; SET LOCAL client_min_messages=error;";

export async function loadRelease(){
  const core=await loadMigrations(),reference=await loadReference();
  assert.equal(reference.sha256,'0470fd29a2bd3a44e6acb15a54fa529524e0483b1e96022bbc78f41a4070f1f7','Immutable reference source changed');
  const bytes=await readFile(join(root,'supabase','migrations',upgradeFile)),source=bytes.toString('utf8');
  assert(Buffer.from(source).equals(bytes),'Invalid UTF-8 release source');
  const statements=migrationStatements(source);
  const added=statements.map(s=>s.replace(/^(?:\s|--[^\n]*(?:\n|$))*/,'').match(/^CREATE FUNCTION public\.([a-z_]+)\(/)?.[1]).filter(Boolean);
  const replaced=statements.map(s=>s.replace(/^(?:\s|--[^\n]*(?:\n|$))*/,'').match(/^CREATE OR REPLACE FUNCTION public\.([a-z_]+)\(/)?.[1]).filter(Boolean);
  assert.deepEqual(added.sort(),[...addedRoutines].sort());assert.deepEqual(replaced.sort(),[...replacedRoutines].sort());
  assert.equal(statements.filter(s=>/^CREATE TABLE public\.user_password_setup_attempts\s*\(/.test(s.trim())).length,1);
  assert.equal(statements.length,12,'Only the reviewed table, six routines and ACL changes are supported');
  for(const sql of statements){
    const code=sql.replace(/^(?:\s|--[^\n]*(?:\n|$))*/,'').replace(/\s+/g,' ');
    assert(/^(?:CREATE TABLE public\.user_password_setup_attempts \(|ALTER TABLE public\.user_password_setup_attempts ENABLE ROW LEVEL SECURITY;|REVOKE ALL ON public\.user_password_setup_attempts FROM PUBLIC,anon,authenticated,service_role;|CREATE (?:OR REPLACE )?FUNCTION public\.(?:erp_reserve_password_setup|erp_publish_password_setup|erp_cancel_password_setup|erp_auth_account_event|erp_check_password_setup|erp_complete_password_setup)\(|REVOKE ALL ON FUNCTION public\.erp_issue_password_setup\(uuid,text\) FROM PUBLIC,anon,authenticated;|(?:REVOKE ALL|GRANT EXECUTE) ON FUNCTION public\.erp_reserve_password_setup\(uuid,text,text,bigint\),public\.erp_publish_password_setup\(uuid,text\),public\.erp_cancel_password_setup\(uuid,text\) (?:FROM PUBLIC,anon,authenticated,service_role|TO authenticated);)/.test(code),'Unexpected release statement');
  }
  return {prerequisites:[...core,reference],upgrade:{file:upgradeFile,version:upgradeFile.slice(0,14),name:upgradeFile.slice(15,-4),source,bytes:bytes.length,sha256:sha256(bytes),statements}};
}

export function snapshotSql(prerequisites,upgrade){
  return `WITH base(value) AS (${referenceSnapshot(prerequisites,upgrade)}), routines AS (
    SELECT p.oid::text AS oid,p.proname AS name,p.oid::regprocedure::text AS identity,
      ${hash('pg_get_functiondef(p.oid)')} AS body,
      ${hash('jsonb_build_array(p.proowner,p.proconfig,p.prokind,p.prosecdef,p.provolatile)')} AS contract,
      (SELECT jsonb_agg(jsonb_build_object('grantor',pg_get_userbyid(a.grantor),'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
        'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY a.grantee,a.grantor,a.privilege_type COLLATE "C",a.is_grantable)
        FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a) AS acl
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=ANY(${names([...affectedNames,...addedRoutines])})
  ) SELECT value || jsonb_build_object(
    'affected',(SELECT jsonb_agg(to_jsonb(r) ORDER BY identity COLLATE "C") FROM routines r WHERE name=ANY(${names(affectedNames)})),
    'added',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY identity COLLATE "C"),'[]') FROM routines r WHERE name=ANY(${names(addedRoutines)})),
    'issueAllowed',has_function_privilege('authenticated','public.erp_issue_password_setup(uuid,text)','EXECUTE'),
    'delivery',(SELECT jsonb_build_object('owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,
      'policies',(SELECT count(*) FROM pg_policy WHERE polrelid=c.oid),
      'appAccess',EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege(r,c.oid,p)),
      'columns',(SELECT jsonb_agg(a.attname ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
      'definition',${hash(`jsonb_build_array(c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,
        (SELECT jsonb_agg(jsonb_build_array(a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attidentity,a.attgenerated,a.attacl,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
        (SELECT jsonb_agg(jsonb_build_array(k.oid,pg_get_constraintdef(k.oid)) ORDER BY k.oid) FROM pg_constraint k WHERE k.conrelid=c.oid),
        (SELECT jsonb_agg(jsonb_build_array(i.indexrelid,pg_get_indexdef(i.indexrelid)) ORDER BY i.indexrelid) FROM pg_index i WHERE i.indrelid=c.oid))`)}
      ) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=${lit(deliveryTable)} AND c.relkind='r')) FROM base`;
}

export function preserved(s){
  return {rows:s.rows,tables:s.state.tables.filter(n=>n!==deliveryTable),referenceTables:s.state.reference_tables,ledger:s.state.ledger.filter(r=>r.version!==upgradeFile.slice(0,14)),
    objects:s.state.objects.filter(r=>!(r.kind==='routine' && [...affectedNames,...addedRoutines].some(n=>r.key.startsWith(`public.${n}(`)))),
    functions:s.functions.filter(r=>![...affectedNames,...addedRoutines].includes(r.name)),
    affected:s.affected.map(r=>{const out={...r};if(replacedRoutines.includes(r.name))delete out.body;
      if(r.name==='erp_issue_password_setup')out.acl=r.acl.filter(a=>!['PUBLIC','anon','authenticated'].includes(a.grantee));return out;})};
}
export function validateSnapshot(s,prerequisites,upgrade,applied){
  const state=s?.state;
  assert(state?.database==='postgres' && state.role==='postgres' && state.session_role==='postgres' && state.database_owner==='postgres' && state.server_version_num==='170012','Exact target/owner required');
  assert.deepEqual(state.tables,[...tables,...(applied?[deliveryTable]:[])].sort(),'Unexpected public table inventory');
  assert.deepEqual(state.reference_tables,['applications','batches','rows'],'Unexpected reference table inventory');
  assert.deepEqual(state.ledger.filter(r=>legacyVersions.includes(r.version)).map(r=>r.version),legacyVersions);
  assert.equal(state.ledger.length,53+Number(applied),'Unexpected or partial ledger');
  for(const m of [...prerequisites,...(applied?[upgrade]:[])]){
    const r=state.ledger.find(r=>r.version===m.version);assert(r?.erp?.name===m.name && r.erp.statement_count===1 && r.erp.source_sha256===m.sha256,'Ledger/source mismatch');
  }
  assert.equal(s.rows.length,35,'All existing table fingerprints required');
  assert.deepEqual(s.affected.map(r=>r.name).sort(),[...affectedNames].sort(),'Affected routine overload/inventory mismatch');
  assert.equal(s.issueAllowed,!applied,'Issue RPC privilege mismatch');
  if(applied){
    assert.deepEqual(s.added.map(r=>r.name).sort(),[...addedRoutines].sort());
    assert(s.delivery?.owner==='postgres' && s.delivery.rls && s.delivery.policies===0 && !s.delivery.appAccess,'Private delivery table contract mismatch');
    assert.deepEqual(s.delivery.columns,['user_id','token_hash','expected_email','expected_version','actor_id','requested_at','expires_at','setup_state_hash']);
    assert(!s.affected.find(r=>r.name==='erp_issue_password_setup').acl.some(a=>['PUBLIC','anon','authenticated'].includes(a.grantee)),'Old issuance remains callable');
    for(const r of s.added)assert(r.acl.some(a=>a.grantee==='authenticated' && a.privilege==='EXECUTE') && !r.acl.some(a=>['PUBLIC','anon','service_role'].includes(a.grantee)),'Delivery RPC privilege mismatch');
  }else{assert.equal(s.delivery,null,'Delivery table already exists');assert.deepEqual(s.added,[],'Delivery routines already exist');}
}

function preserveSql(v){
  return `jsonb_build_object('rows',${v}->'rows','tables',(SELECT jsonb_agg(r ORDER BY r#>>'{}' COLLATE "C") FROM jsonb_array_elements(${v}->'state'->'tables') r WHERE r#>>'{}'<>${lit(deliveryTable)}),
    'referenceTables',${v}->'state'->'reference_tables','ledger',(SELECT jsonb_agg(r ORDER BY r->>'version' COLLATE "C") FROM jsonb_array_elements(${v}->'state'->'ledger') r WHERE r->>'version'<>${lit(upgradeFile.slice(0,14))}),
    'objects',(SELECT jsonb_agg(r ORDER BY r->>'kind' COLLATE "C",r->>'key' COLLATE "C") FROM jsonb_array_elements(${v}->'state'->'objects') r WHERE NOT(r->>'kind'='routine' AND split_part(r->>'key','(',1)=ANY(${names([...affectedNames,...addedRoutines].map(n=>'public.'+n))}))),
    'functions',(SELECT jsonb_agg(r ORDER BY r->>'identity' COLLATE "C") FROM jsonb_array_elements(${v}->'functions') r WHERE NOT(r->>'name'=ANY(${names([...affectedNames,...addedRoutines])}))),
    'affected',(SELECT jsonb_agg((CASE WHEN r->>'name'=ANY(${names(replacedRoutines)}) THEN r-'body' ELSE r END) ||
      CASE WHEN r->>'name'='erp_issue_password_setup' THEN jsonb_build_object('acl',(SELECT jsonb_agg(entry ORDER BY ord) FROM jsonb_array_elements(r->'acl') WITH ORDINALITY x(entry,ord) WHERE NOT(entry->>'grantee'=ANY(ARRAY['PUBLIC','anon','authenticated'])))) ELSE '{}'::jsonb END
      ORDER BY r->>'identity' COLLATE "C") FROM jsonb_array_elements(${v}->'affected') r))`;
}
export function transactionSql(prerequisites,upgrade,before,apply=false){
  const snapshot=snapshotSql(prerequisites,upgrade);
  const body=`DECLARE b jsonb; a jsonb; BEGIN
    IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')<>'170012' THEN RAISE EXCEPTION 'MAIL_UPGRADE_TARGET'; END IF;
    IF NOT pg_try_advisory_xact_lock(721904732) THEN RAISE EXCEPTION 'MAIL_UPGRADE_BUSY'; END IF;
    LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE ${tables.map(n=>'public.'+quoteIdent(n)).join(',')},hope_reference.batches,hope_reference.rows,hope_reference.applications IN SHARE MODE;
    LOCK TABLE supabase_migrations.schema_migrations IN EXCLUSIVE MODE;
    ${snapshot} INTO b;
    IF jsonb_set(b,'{state,read_only}','"on"') IS DISTINCT FROM ${lit(JSON.stringify(before))}::jsonb THEN RAISE EXCEPTION 'MAIL_UPGRADE_PREFLIGHT_DRIFT'; END IF;
    IF (SELECT count(*) FROM supabase_migrations.schema_migrations)<>53 THEN RAISE EXCEPTION 'MAIL_UPGRADE_LEDGER'; END IF;
    ${upgrade.statements.map(s=>`EXECUTE ${lit(s)};`).join('\n')}
    INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES(${lit(upgrade.version)},${lit(upgrade.name)},ARRAY[${lit(upgrade.source)}]::text[]);
    ${snapshot} INTO a;
    IF ${preserveSql('a')} IS DISTINCT FROM ${lit(JSON.stringify(preserved(before)))}::jsonb THEN RAISE EXCEPTION 'MAIL_UPGRADE_PRESERVATION'; END IF;
    IF EXISTS(SELECT 1 FROM public.user_password_setup_attempts) THEN RAISE EXCEPTION 'MAIL_UPGRADE_ROWS'; END IF;
    INSERT INTO pg_temp.mail_upgrade_result VALUES(jsonb_build_object('status','${apply?'commit-requested':'rollback-requested'}','snapshot',a));
  END;`;
  return `BEGIN;\n${settings}\nCREATE TEMP TABLE mail_upgrade_result(payload jsonb) ON COMMIT DROP;\nDO ${lit(body)};\nSELECT payload::text AS cutover_text FROM pg_temp.mail_upgrade_result;\n${apply?'COMMIT':'ROLLBACK'};`;
}

export async function main(args=process.argv.slice(2),executeQuery=query){
  const mode=args[0]||'--preflight';assert(['--preflight','--dry-run','--apply'].includes(mode) && (args.length===0 || args.length===(mode==='--apply'?2:1)),'Use --preflight, --dry-run, or --apply <verified-receipt>');
  const {prerequisites,upgrade}=await loadRelease(),migrations=manifest([...prerequisites,upgrade]);let receipt;
  if(mode==='--apply'){
    const file=await realpath(args[1]),base=await realpath(artifactRoot),child=relative(base,file);assert(child && !child.startsWith('..') && !isAbsolute(child),'Receipt must be in approved artifact directory');
    receipt=JSON.parse(await readFile(file,'utf8'));assert.equal(receipt.format,'hope-erp-mail-v1');assert.equal(receipt.projectRef,projectRef);
    assert.equal(receipt.status,'rolled-back-verified');assert.deepEqual(receipt.migrations,migrations);
  }
  await mkdir(artifactRoot,{recursive:true});const directory=await mkdtemp(join(artifactRoot,'mail-upgrade-'));
  const save=async(name,value)=>{const file=join(directory,name),text=typeof value==='string'?value:JSON.stringify(value,null,2);await writeFile(file,text,{flag:'wx',mode:0o600});assert.equal(sha256(await readFile(file)),sha256(text));return file;};
  const read=name=>save(name,`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n${settings}\nSELECT payload::text AS cutover_text FROM (${snapshotSql(prerequisites,upgrade)}) result(payload);\nROLLBACK;`).then(executeQuery);
  const before=await read('preflight.sql'),applied=before.state.ledger.some(r=>r.version===upgrade.version);
  validateSnapshot(before,prerequisites,upgrade,applied);assert.equal(before.state.read_only,'on');await save('preflight.json',before);
  if(mode==='--preflight')return{status:applied?'already-applied':'pending',directory,ledgerEntries:before.state.ledger.length};
  assert(!applied,'Already applied; reconcile read-only, never repeat a schema write');
  if(receipt)assert.deepEqual(before,receipt.baseline,'State changed since rehearsal; review before a new rehearsal');
  const sql=transactionSql(prerequisites,upgrade,before,mode==='--apply');await save('prepared.json',{migrations,sqlSha256:sha256(sql),baseline:before});
  const result=await executeQuery(await save('transaction.sql',sql));assert.equal(result.status,mode==='--apply'?'commit-requested':'rollback-requested');
  validateSnapshot(result.snapshot,prerequisites,upgrade,true);assert.deepEqual(preserved(result.snapshot),preserved(before));
  const after=await read('confirm.sql');validateSnapshot(after,prerequisites,upgrade,mode==='--apply');assert.deepEqual(preserved(after),preserved(before));
  if(mode==='--dry-run')assert.deepEqual(after,before,'Rollback must restore the exact full baseline');
  else{const normalize=s=>({...s,state:{...s.state,read_only:'on'}});assert.deepEqual(normalize(after),normalize(result.snapshot),'Committed snapshot differs from confirmation');}
  const saved=await save('receipt.json',{format:'hope-erp-mail-v1',projectRef,status:mode==='--apply'?'committed-verified':'rolled-back-verified',migrations,baseline:mode==='--apply'?before:after,
    preserved:preserved(after),added:result.snapshot.added,delivery:result.snapshot.delivery,affected:result.snapshot.affected,ledgerEntries:after.state.ledger.length,verifiedAt:new Date().toISOString()});
  return{status:mode==='--apply'?'committed-verified':'rolled-back-verified',receipt:saved,ledgerEntries:after.state.ledger.length};
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.env.NODE_TEST_CONTEXT){const{test}=await import('node:test');test('Mail upgrade hosted operator',{skip:'Run explicit reviewed preflight/rehearsal/apply separately'},()=>{});}
  else main().then(r=>console.log(JSON.stringify(r,null,2))).catch(()=>{console.error('Mail upgrade stopped. Retain artifacts and inspect read-only state before retry; raw SQL/provider values withheld.');process.exitCode=1;});
}
