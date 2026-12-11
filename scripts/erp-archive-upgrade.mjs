// Fixed body-only60→62 release. Existing operators and applied sources are immutable.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { artifactRoot, legacyVersions, migrationStatements, projectRef, query, splitSql, stateSql } from './erp-cutover.mjs';
import { baseTables, newTables, loadRelease as loadFollowup } from './erp-followup-upgrade.mjs';
import { expectedTables, quoteIdent, sha256 } from './public-snapshot.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const tables=[...baseTables,...newTables].sort();
const rowNames=[...tables.map(n=>'public.'+n),'auth.users','hope_reference.batches','hope_reference.rows','hope_reference.applications'].sort();
const files=['20261211150000_hr_reversible_archive.sql','20261211151000_customer_reversible_archive.sql'];
export const affectedRoutines=[
  'public.hr_employee_delete_guard()','public.hr_lookup_parent_guard()',
  'public.erp_employee_current_assignment(text)','public.erp_list_employee_history(text,text)',
  'public.erp_catalogue_has_children(regclass,jsonb)','public.erp_catalogue_parent_guard()','public.erp_record_sale_payment(text,jsonb)',
  'public.erp_report_employee_options(text,integer,integer)','public.erp_report_data(text,date,date,integer,text,integer,integer)',
].sort();
const routineNames=[['hr_employee_delete_guard','hr_lookup_parent_guard','erp_employee_current_assignment','erp_list_employee_history'],
  ['erp_catalogue_has_children','erp_catalogue_parent_guard','erp_record_sale_payment','erp_report_employee_options','erp_report_data']];
const lit=s=>`'${String(s).replaceAll("'","''")}'`;
const names=a=>`ARRAY[${a.map(lit)}]::text[]`;
const hash=s=>`encode(sha256(convert_to((${s})::text,'UTF8')),'hex')`;
const manifest=rows=>rows.map(({file,version,name,sha256,bytes})=>({file,version,name,sha256,bytes}));
const settings="SET LOCAL search_path=pg_catalog; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s'; SET LOCAL idle_in_transaction_session_timeout='150s'; SET LOCAL timezone='UTC'; SET LOCAL datestyle='ISO, YMD'; SET LOCAL intervalstyle='postgres'; SET LOCAL extra_float_digits=3; SET LOCAL standard_conforming_strings=on; SET LOCAL client_min_messages=error;";
const normalize=s=>({...s,state:{...s.state,read_only:'on'}});

export async function loadRelease(){
  const prior=await loadFollowup(),baseline=[...prior.baseline,...prior.upgrades],upgrades=[];
  assert.equal(baseline.length,48,'Exact applied48-source baseline required');
  for(const [i,file] of files.entries()){
    const bytes=await readFile(join(root,'supabase','migrations',file)),source=bytes.toString('utf8');
    assert(Buffer.from(source).equals(bytes),'Invalid archive UTF-8');
    const statements=migrationStatements(source),replaced=statements.map(sql=>{
      const tokens=splitSql(sql)[0].tokens;
      assert.deepEqual(tokens.slice(0,6).map(t=>t.value),['CREATE','OR','REPLACE','FUNCTION','PUBLIC','.'],'Only existing public function replacements allowed');
      assert.equal(tokens[6]?.type,'word');assert.equal(tokens[7]?.value,'(');
      return tokens[6].value.toLowerCase();
    });
    assert.deepEqual(replaced.sort(),[...routineNames[i]].sort(),'Only the declared four HR/five customer functions are allowed');
    upgrades.push({file,version:file.slice(0,14),name:file.slice(15,-4),source,statements,bytes:bytes.length,sha256:sha256(bytes)});
  }
  // New sources are still author-owned; bind exact bytes in the reviewed receipt,
  // not a premature source pin. The immutable48-source loader retains its pins.
  const helpers=[...prior.helpers,{file:'scripts/erp-archive-upgrade.mjs',sha256:sha256(await readFile(join(root,'scripts/erp-archive-upgrade.mjs')))}];
  return {baseline,upgrades,helpers};
}

export function snapshotSql(release){
  const migrations=[...release.baseline,...release.upgrades];
  const rows=rowNames.map(name=>`SELECT ${lit(name)} AS name,count(*)::text AS count,
    ${hash("coalesce(string_agg(rowtext,E'\\n' ORDER BY rowtext COLLATE \"C\"),'')")} AS sha256
    FROM(SELECT to_jsonb(t)::text rowtext FROM ${name.split('.').map(quoteIdent).join('.')} t) r`).join(' UNION ALL ');
  return `WITH state(value) AS (${stateSql(migrations,tables)}), rows AS (${rows}), targets AS (
    SELECT p.oid::text oid,p.oid::regprocedure::text identity,
      format('public.%I(%s)',p.proname,pg_get_function_identity_arguments(p.oid)) AS "objectKey",
      ${hash('pg_get_functiondef(p.oid)')} body,
      ${hash("to_jsonb(p)-ARRAY['prosrc','probin','prosqlbody']")} contract
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
      AND p.proname=ANY(${names(routineNames.flat())})
  ), relations AS (
    SELECT format('%I.%I',n.nspname,c.relname) name,c.oid::text oid,
      ${hash(`jsonb_build_array(c.relkind,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.relpersistence,c.relreplident,c.reloptions,
        (SELECT jsonb_agg(jsonb_build_array(to_jsonb(a),pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
        (SELECT jsonb_agg(jsonb_build_array(to_jsonb(k),pg_get_constraintdef(k.oid)) ORDER BY k.oid) FROM pg_constraint k WHERE k.conrelid=c.oid),
        (SELECT jsonb_agg(jsonb_build_array(to_jsonb(i),pg_get_indexdef(i.indexrelid)) ORDER BY i.indexrelid) FROM pg_index i WHERE i.indrelid=c.oid),
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=c.oid),
        (SELECT jsonb_agg(jsonb_build_array(to_jsonb(t),pg_get_triggerdef(t.oid)) ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid=c.oid))`)} contract
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE format('%I.%I',n.nspname,c.relname)=ANY(${names(rowNames)})
  ), views AS (
    SELECT format('public.%I',c.relname) name,c.oid::text oid,${hash('pg_get_viewdef(c.oid,true)')} definition,
      ${hash("jsonb_build_array(c.relowner,c.relacl,c.reloptions,(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped))")} contract
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN('v','m')
  ), schemas AS (
    SELECT n.nspname name,n.oid::text oid,${hash('to_jsonb(n)')} contract FROM pg_namespace n WHERE n.nspname=ANY(ARRAY['auth','hope_reference','public'])
  ) SELECT jsonb_build_object('state',(SELECT value FROM state),
    'rows',(SELECT jsonb_agg(to_jsonb(r) ORDER BY name COLLATE "C") FROM rows r),
    'targets',(SELECT jsonb_agg(to_jsonb(t) ORDER BY identity COLLATE "C") FROM targets t),
    'relations',(SELECT jsonb_agg(to_jsonb(r) ORDER BY name COLLATE "C") FROM relations r),
    'views',(SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY name COLLATE "C"),'[]'::jsonb) FROM views v),
    'schemas',(SELECT jsonb_agg(to_jsonb(s) ORDER BY name COLLATE "C") FROM schemas s))`;
}

export function preserved(s){
  const targetKeys=new Set(s.targets.map(t=>t.objectKey));
  return {...normalize(s),state:{...s.state,read_only:'on',
    ledger:s.state.ledger.filter(r=>!files.some(f=>r.version===f.slice(0,14))),
    objects:s.state.objects.filter(o=>!(o.kind==='routine'&&targetKeys.has(o.key)))},targets:s.targets.map(({body,...t})=>t)};
}
export function validateSnapshot(s,release,applied){
  const state=s?.state,versions=[...legacyVersions,...release.baseline.map(m=>m.version),...(applied?release.upgrades.map(m=>m.version):[])].sort();
  assert(state?.database==='postgres'&&state.role==='postgres'&&state.session_role==='postgres'&&state.database_owner==='postgres'&&state.server_version_num==='170012','Exact target/owner required');
  assert.deepEqual(state.tables,tables,'Unexpected public table inventory');assert.deepEqual(state.reference_tables,['applications','batches','rows']);
  assert.deepEqual(state.ledger.map(r=>r.version),versions,'Unexpected or partial ledger; never replay');
  assert(state.ledger.every(r=>/^[a-f0-9]{64}$/.test(r.sha256)),'Every raw ledger row SHA256 is required');
  for(const m of [...release.baseline,...(applied?release.upgrades:[])]){
    const r=state.ledger.find(r=>r.version===m.version);assert(r?.erp?.name===m.name&&r.erp.statement_count===1&&r.erp.source_sha256===m.sha256,'Ledger/source mismatch');
  }
  assert.deepEqual(s.rows.map(r=>r.name),rowNames,'All38 current row fingerprints required');
  assert(s.rows.every(r=>/^\d+$/.test(r.count)&&/^[a-f0-9]{64}$/.test(r.sha256)),'Invalid current row hash/count');
  assert.equal(s.rows.find(r=>r.name==='hope_reference.rows').count,'928');
  assert.deepEqual(state.fingerprints.map(r=>r.name),expectedTables,'Every original table fingerprint required');
  assert(state.fingerprints.every(r=>/^\d+$/.test(r.count)&&/^[a-f0-9]{32}$/.test(r.md5)),'Invalid original row fingerprints');
  assert.deepEqual(s.targets.map(t=>t.identity).sort(),affectedRoutines,'Target routine overload/inventory changed');
  for(const t of s.targets){
    assert(/^[a-f0-9]{64}$/.test(t.body)&&/^[a-f0-9]{64}$/.test(t.contract),'Invalid target hashes');
    assert(state.objects.some(o=>o.kind==='routine'&&o.key===t.objectKey&&o.oid===t.oid),'Target identity/OID missing from full catalogue');
  }
  assert.deepEqual(s.relations.map(r=>r.name),rowNames,'All38 relation security contracts required');
  assert.deepEqual(s.schemas.map(r=>r.name),['auth','hope_reference','public'],'Schema inventory changed');
  for(const entries of [state.objects,s.relations,s.views,s.schemas]){
    assert(Array.isArray(entries)&&entries.every(r=>/^\d+$/.test(r.oid)&&/^[a-f0-9]{64}$/.test(r.sha256??r.contract)),'Invalid full catalogue contract');
    assert.equal(new Set(entries.map(r=>r.kind?r.kind+'/'+r.key:r.name)).size,entries.length,'Duplicate catalogue identity');
  }
  assert(s.views.every(v=>/^[a-f0-9]{64}$/.test(v.definition)),'Full view definitions required');
}

function preservationSql(v){
  return `jsonb_set(jsonb_set(jsonb_set(jsonb_set(${v},'{state,read_only}','"on"'),'{state,ledger}',
    (SELECT jsonb_agg(r ORDER BY r->>'version' COLLATE "C") FROM jsonb_array_elements(${v}->'state'->'ledger') r WHERE NOT r->>'version'=ANY(${names(files.map(f=>f.slice(0,14)))}))),
    '{state,objects}',(SELECT jsonb_agg(r ORDER BY r->>'kind' COLLATE "C",r->>'key' COLLATE "C") FROM jsonb_array_elements(${v}->'state'->'objects') r
      WHERE NOT(r->>'kind'='routine' AND r->>'key' IN(SELECT t->>'objectKey' FROM jsonb_array_elements(${v}->'targets') t)))),
    '{targets}',(SELECT jsonb_agg(t-'body' ORDER BY t->>'identity' COLLATE "C") FROM jsonb_array_elements(${v}->'targets') t))`;
}
export function transactionSql(release,before,apply=false){
  const snapshot=snapshotSql(release),body=`DECLARE v_before_snapshot jsonb; v_after_snapshot jsonb; BEGIN
    IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')<>'170012' THEN RAISE EXCEPTION 'ARCHIVE_TARGET'; END IF;
    IF NOT pg_try_advisory_xact_lock(721904732) THEN RAISE EXCEPTION 'ARCHIVE_BUSY'; END IF;
    LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE ${tables.map(n=>'public.'+quoteIdent(n)).join(',')},hope_reference.batches,hope_reference.rows,hope_reference.applications IN SHARE MODE;
    LOCK TABLE supabase_migrations.schema_migrations IN EXCLUSIVE MODE;
    ${snapshot} INTO v_before_snapshot;
    IF jsonb_set(v_before_snapshot,'{state,read_only}','"on"') IS DISTINCT FROM ${lit(JSON.stringify(before))}::jsonb THEN RAISE EXCEPTION 'ARCHIVE_PREFLIGHT_DRIFT'; END IF;
    IF jsonb_array_length(v_before_snapshot->'state'->'ledger')<>60 THEN RAISE EXCEPTION 'ARCHIVE_LEDGER'; END IF;
    ${release.upgrades.map(m=>`${m.statements.map(s=>`EXECUTE ${lit(s)};`).join('\n')}
      INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES(${lit(m.version)},${lit(m.name)},ARRAY[${lit(m.source)}]::text[]);`).join('\n')}
    ${snapshot} INTO v_after_snapshot;
    IF ${preservationSql('v_after_snapshot')} IS DISTINCT FROM ${lit(JSON.stringify(preserved(before)))}::jsonb THEN RAISE EXCEPTION 'ARCHIVE_PRESERVATION'; END IF;
    IF jsonb_array_length(v_after_snapshot->'state'->'ledger')<>62 THEN RAISE EXCEPTION 'ARCHIVE_LEDGER'; END IF;
    INSERT INTO pg_temp.archive_result VALUES(jsonb_build_object('status','${apply?'commit-requested':'rollback-requested'}','snapshot',v_after_snapshot));
  END;`;
  return `BEGIN;\n${settings}\nCREATE TEMP TABLE archive_result(payload jsonb) ON COMMIT DROP;\nDO ${lit(body)};\nSELECT payload::text AS cutover_text FROM pg_temp.archive_result;\n${apply?'COMMIT':'ROLLBACK'};`;
}

export async function main(args=process.argv.slice(2),executeQuery=query){
  const mode=args[0]||'--preflight';
  assert(['--preflight','--dry-run','--apply'].includes(mode)&&(args.length===0||args.length===(mode==='--apply'?3:1)), 'Use --preflight, --dry-run, or --apply <reviewed-receipt> <reviewed-sha256>');
  if(mode==='--apply')assert(/^[a-f0-9]{64}$/.test(args[2]),'Reviewed receipt SHA256 required');
  const release=await loadRelease(),migrations=manifest([...release.baseline,...release.upgrades]);let receipt;
  const checkSources=async()=>{const current=await loadRelease();assert.deepEqual(manifest([...current.baseline,...current.upgrades]),migrations,'Migration source changed during operation');assert.deepEqual(current.helpers,release.helpers,'Operator/helper source changed during operation');};
  if(mode==='--apply'){
    const file=await realpath(args[1]),base=await realpath(artifactRoot),child=relative(base,file);
    assert(child&&!child.startsWith('..')&&!isAbsolute(child),'Receipt must be in approved artifact directory');
    const bytes=await readFile(file);assert.equal(sha256(bytes),args[2],'Reviewed receipt changed');receipt=JSON.parse(bytes);
    assert.equal(receipt.format,'hope-erp-archive-v1');assert.equal(receipt.projectRef,projectRef);assert.equal(receipt.status,'rolled-back-verified');assert.equal(receipt.ledgerEntries,60);
    assert.deepEqual(receipt.migrations,migrations,'Reviewed migration source changed');assert.deepEqual(receipt.helpers,release.helpers,'Reviewed operator/helper source changed');
    validateSnapshot(receipt.baseline,release,false);assert.equal(receipt.baseline.state.read_only,'on');
    assert.equal(receipt.sqlSha256,sha256(transactionSql(release,receipt.baseline,false)),'Reviewed rehearsal SQL changed');
  }
  await mkdir(artifactRoot,{recursive:true});const directory=await mkdtemp(join(artifactRoot,'archive-'));
  const save=async(name,value)=>{const file=join(directory,name),text=typeof value==='string'?value:JSON.stringify(value,null,2);await writeFile(file,text,{flag:'wx',mode:0o600});assert.equal(sha256(await readFile(file)),sha256(text));return file;};
  const read=async(name)=>executeQuery(await save(name,`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n${settings}\nSELECT payload::text AS cutover_text FROM (${snapshotSql(release)}) result(payload);\nROLLBACK;`));
  const before=await read('preflight.sql'),applied=before.state.ledger.some(r=>files.some(f=>r.version===f.slice(0,14)));
  validateSnapshot(before,release,applied);assert.equal(before.state.read_only,'on');await save('preflight.json',before);await checkSources();
  if(mode==='--preflight')return {status:applied?'already-applied':'pending',directory,ledgerEntries:before.state.ledger.length};
  assert(!applied,'Already applied or partial; inspect read-only state, never replay migrations');
  if(receipt)assert.deepEqual(before,receipt.baseline,'State changed since reviewed rehearsal');
  const sql=transactionSql(release,before,mode==='--apply');
  await save('prepared.json',{migrations,helpers:release.helpers,sqlSha256:sha256(sql),baseline:before});await checkSources();
  const result=await executeQuery(await save('transaction.sql',sql));
  assert.equal(result.status,mode==='--apply'?'commit-requested':'rollback-requested');validateSnapshot(result.snapshot,release,true);
  assert.deepEqual(preserved(result.snapshot),preserved(before),'Preservation mismatch');
  const after=await read('confirm.sql');validateSnapshot(after,release,mode==='--apply');assert.equal(after.state.read_only,'on');
  if(mode==='--dry-run')assert.deepEqual(after,before,'Rollback must restore exact full baseline');
  else assert.deepEqual(normalize(after),normalize(result.snapshot),'Committed snapshot differs from fresh readback');
  await checkSources();
  const saved=await save('receipt.json',{format:'hope-erp-archive-v1',projectRef,status:mode==='--apply'?'committed-verified':'rolled-back-verified',
    migrations,helpers:release.helpers,sqlSha256:sha256(sql),baseline:before,verifiedAt:new Date().toISOString(),ledgerEntries:after.state.ledger.length});
  return {status:mode==='--apply'?'committed-verified':'rolled-back-verified',receipt:saved,receiptSha256:sha256(await readFile(saved)),ledgerEntries:after.state.ledger.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.env.NODE_TEST_CONTEXT){const{test}=await import('node:test');test('Archive hosted operator',{skip:'Explicit fixed-target reviewed operator only'},()=>{});}
  else main(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r,null,2))).catch(()=>{console.error('Archive upgrade stopped. Retain artifacts and inspect read-only state; never retry an uncertain DDL outcome. Raw values withheld.');process.exitCode=1;});
}
