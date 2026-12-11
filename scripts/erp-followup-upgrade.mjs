// Fixed reviewed additive release only. Never run through a generic DSN or MCP.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { artifactRoot, erpTables, legacyVersions, migrationStatements, projectRef, query, stateSql } from './erp-cutover.mjs';
import { loadRelease as loadMail } from './erp-mail-upgrade.mjs';
import { expectedTables, quoteIdent, sha256 } from './public-snapshot.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
export const baseTables=[...new Set([...expectedTables,...erpTables,'user_password_setup_attempts'])].sort();
export const newTables=['product_stock','product_stock_allocation'];
export const affectedRoutines=[
  'public.get_product_price_as_of(character varying,date)', 'public.erp_employee_current_assignment(text)',
  'public.erp_catalogue_has_children(regclass,jsonb)', 'public.erp_catalogue_record(text,jsonb,boolean)',
  'public.hr_employee_delete_guard()', 'public.erp_mutate_sale_detail(text,uuid,text,jsonb)',
].sort();
export const addedRoutines=[
  'public.erp_report_export(text,date,date,integer,text)', 'public.erp_whole_sale_quantity()',
  'public.erp_set_product_stock(text,text,bigint,text)', 'public.erp_product_stock_lock()',
  'public.erp_product_stock_move(text,bigint,uuid,text)', 'public.erp_product_stock_apply()',
].sort();
export const policyTargets=['public.users/erp_read_profiles',...['customer','product','customers','products'].map(n=>`public.${n}/catalogue_read`)].sort();
export const triggerTargets=['public.sale_detail/aa_product_stock_lock','public.sale_detail/erp_whole_sale_quantity','public.sale_detail/product_stock_apply'].sort();
const viewTargets=['customer_active','product_active','product_current_price','erp_employee_active'];
const sourcePins=[
  ['20261211140000_restrict_hr_profile_reads.sql','b0f3fd9138a87293d4447eab67a7a73366ca71a098c3fd894412f6f509348efc',1],
  ['20261211141000_sales_lookup_view_prerequisite.sql','43c3167b931eeb68ecac78f700689df7309948bf53934ec1efcc96c84dd98c70',7],
  ['20261211142000_report_export_snapshot.sql','d6654bea1e51b25fac967320361ba5bc0ee3a8adf2fd165f93590b8dd93b4cb3',3],
  ['20261211143000_whole_sale_quantities.sql','b59182583c48a90948ed81c3e6d96c583d6841595120b5aa10c35d5998bea823',3],
  ['20261211144000_product_inventory_lifecycle.sql','49d0521b683fcf0e7b62ae55d6ad998360f07d656e285ae1b68fd3a0619bfd32',17],
  ['20261211145000_hr_employee_archive.sql','6053d2421a602d9640326b4a34e0861cc77e06979abfb25ebc48ff70f768f3eb',1],
];
const lit=s=>`'${String(s).replaceAll("'","''")}'`;
const names=a=>`ARRAY[${a.map(lit)}]::text[]`;
const hash=s=>`encode(sha256(convert_to((${s})::text,'UTF8')),'hex')`;
const manifest=rows=>rows.map(({file,version,name,sha256,bytes})=>({file,version,name,sha256,bytes}));
const settings="SET LOCAL search_path=pg_catalog; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s'; SET LOCAL idle_in_transaction_session_timeout='150s'; SET LOCAL timezone='UTC'; SET LOCAL datestyle='ISO, YMD'; SET LOCAL standard_conforming_strings=on; SET LOCAL client_min_messages=error;";
const normalize=s=>({...s,state:{...s.state,read_only:'on'}});

export async function loadRelease(){
  const mail=await loadMail(),baseline=[...mail.prerequisites,mail.upgrade];
  assert.equal(sha256(JSON.stringify(baseline.map(({file,sha256})=>({file,sha256})))),'8ad24778bb2f4c672d78ce4dd1b7f23d8a61a33e772e01302ca9b8e4745af476','Immutable 42-source baseline changed');
  const upgrades=[];
  for(const [file,pin,count] of sourcePins){
    const bytes=await readFile(join(root,'supabase','migrations',file)),source=bytes.toString('utf8');
    assert(Buffer.from(source).equals(bytes),'Invalid release UTF-8');assert.equal(sha256(bytes),pin,`Unreviewed source: ${file}`);
    const statements=migrationStatements(source);assert.equal(statements.length,count,'Release statement inventory changed');
    upgrades.push({file,version:file.slice(0,14),name:file.slice(15,-4),source,statements,bytes:bytes.length,sha256:pin});
  }
  const helpers=[];
  for(const file of ['scripts/erp-followup-upgrade.mjs','scripts/erp-cutover.mjs','scripts/erp-mail-upgrade.mjs','scripts/erp-reference-upgrade.mjs','scripts/public-snapshot.mjs']){
    helpers.push({file,sha256:sha256(await readFile(join(root,file)))});
  }
  return{baseline,upgrades,helpers};
}

export function snapshotSql(release){
  const migrations=[...release.baseline,...release.upgrades];
  // Keep the existing catalogue hash, removing ONLY the named policy USING and
  // new trigger definitions from its table aggregates; compare their contracts
  // separately below. Never exclude an affected table's columns/ACL/constraints.
  let state=stateSql(migrations,[...baseTables,...newTables,...viewTargets]);
  const oldPolicy='WHERE p.polrelid=c.oid)';
  const oldTrigger='WHERE t.tgrelid=c.oid AND NOT t.tgisinternal)';
  assert(state.includes(oldPolicy)&&state.includes(oldTrigger),'Cutover catalogue helper shape changed');
  state=state.replace(oldPolicy,`WHERE p.polrelid=c.oid AND NOT format('public.%I/%I',c.relname,p.polname)=ANY(${names(policyTargets)}))`)
    .replace(oldTrigger,`WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND NOT format('public.%I/%I',c.relname,t.tgname)=ANY(${names(triggerTargets)}))`);
  const tables=baseTables.map(n=>`public.${quoteIdent(n)}`).concat(['auth.users','hope_reference.batches','hope_reference.rows','hope_reference.applications']);
  const data=tables.map(table=>`SELECT ${lit(table.replaceAll('"',''))} AS name,count(*)::text AS count,
    ${hash("coalesce(string_agg(rowtext,E'\\n' ORDER BY rowtext COLLATE \"C\"),'')")} AS sha256
    FROM(SELECT to_jsonb(t)::text rowtext FROM ${table} t) r`).join(' UNION ALL ');
  const identities=[...affectedRoutines,...addedRoutines];
  return `WITH state(value) AS (${state}), rows AS (${data}), targets AS (
    SELECT p.oid::text oid,p.oid::regprocedure::text identity,
      format('public.%I(%s)',p.proname,pg_get_function_identity_arguments(p.oid)) AS "objectKey",
      ${hash('pg_get_functiondef(p.oid)')} body,
      ${hash('to_jsonb(p)-ARRAY[\'prosrc\',\'probin\',\'prosqlbody\']')} contract
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
      AND p.proname=ANY(${names(identities.map(s=>s.slice(7,s.indexOf('('))))})
  ), policies AS (
    SELECT format('public.%I/%I',c.relname,p.polname) key,p.oid::text oid,
      ${hash("to_jsonb(p)-'polqual'")} contract,pg_get_expr(p.polqual,p.polrelid) AS "using"
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND format('public.%I/%I',c.relname,p.polname)=ANY(${names(policyTargets)})
  ), views AS (
    SELECT c.relname name,c.oid::text oid,${hash('pg_get_viewdef(c.oid,true)')} definition,
      ${hash("jsonb_build_array(c.relowner,c.relacl,c.reloptions,(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped))")} contract
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='v'
  ) SELECT jsonb_build_object('state',(SELECT value FROM state),
    'rows',(SELECT jsonb_agg(to_jsonb(r) ORDER BY name COLLATE "C") FROM rows r),
    'targets',(SELECT jsonb_agg(to_jsonb(t) ORDER BY identity COLLATE "C") FROM targets t),
    'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY key COLLATE "C") FROM policies p),
    'views',(SELECT jsonb_agg(to_jsonb(v) ORDER BY name COLLATE "C") FROM views v),
    'triggers',(SELECT coalesce(jsonb_agg(format('public.%I/%I',c.relname,t.tgname) ORDER BY t.tgname),'[]'::jsonb)
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND format('public.%I/%I',c.relname,t.tgname)=ANY(${names(triggerTargets)})),
    'newTableRows',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'count',
      (xpath('/table/row/count/text()',query_to_xml(format('SELECT count(*) AS count FROM public.%I',name),true,false,'')))[1]::text) ORDER BY name),'[]'::jsonb)
      FROM unnest(${names(newTables)}) n(name) WHERE to_regclass('public.'||quote_ident(name)) IS NOT NULL))`;
}

export function preserved(s){
  const targetKeys=new Set(s.targets.map(t=>t.objectKey));
  return{rows:s.rows,tables:s.state.tables.filter(n=>!newTables.includes(n)),referenceTables:s.state.reference_tables,
    fingerprints:s.state.fingerprints,ledger:s.state.ledger.filter(r=>!sourcePins.some(([f])=>r.version===f.slice(0,14))),
    objects:s.state.objects.filter(o=>!(o.kind==='routine'&&targetKeys.has(o.key))&&!(o.kind==='trigger'&&triggerTargets.includes(o.key))&&!(o.kind==='table'&&newTables.some(n=>o.key===`public.${n}`))),
    targets:s.targets.filter(t=>affectedRoutines.includes(t.identity)).map(({body,...t})=>t),
    policies:s.policies.map(({using:definition,...p})=>p),
    views:s.views.map(v=>viewTargets.includes(v.name)?(({definition,...rest})=>rest)(v):v)};
}
export function validateSnapshot(s,release,applied){
  const state=s?.state;
  assert(state?.database==='postgres'&&state.role==='postgres'&&state.session_role==='postgres'&&state.database_owner==='postgres'&&state.server_version_num==='170012','Exact target/owner required');
  assert.deepEqual(state.tables,[...baseTables,...(applied?newTables:[])].sort(),'Unexpected table inventory');
  assert.deepEqual(state.reference_tables,['applications','batches','rows']);
  assert.deepEqual(state.ledger.filter(r=>legacyVersions.includes(r.version)).map(r=>r.version),legacyVersions);
  assert.equal(state.ledger.length,54+(applied?6:0),'Unexpected or partial ledger; never replay');
  assert(state.ledger.every(r=>/^[a-f0-9]{64}$/.test(r.sha256)),'Every raw ledger row SHA256 is required');
  for(const m of [...release.baseline,...(applied?release.upgrades:[])]){
    const r=state.ledger.find(r=>r.version===m.version);assert(r?.erp?.name===m.name&&r.erp.statement_count===1&&r.erp.source_sha256===m.sha256,'Ledger/source mismatch');
  }
  assert.equal(s.rows.length,baseTables.length+4,'All preserved row fingerprints required');
  assert.deepEqual(s.rows.map(r=>r.name).sort(),[...baseTables.map(n=>`public.${n}`),'auth.users','hope_reference.batches','hope_reference.rows','hope_reference.applications'].sort());
  assert(s.rows.every(r=>/^\d+$/.test(r.count)&&/^[a-f0-9]{64}$/.test(r.sha256)),'Invalid preserved row hash/count');
  assert.equal(s.rows.find(r=>r.name==='hope_reference.rows').count,'928','Reference row inventory changed');
  assert.deepEqual(state.fingerprints.map(r=>r.name),expectedTables,'Every original table fingerprint required');
  assert(state.fingerprints.every(r=>/^\d+$/.test(r.count)&&/^[a-f0-9]{32}$/.test(r.md5)),'Invalid original row fingerprints');
  // The dated original capture contained137 rows, not a ceiling on legitimate
  // later additions. Bind every CURRENT full-table hash in the reviewed receipt.
  assert.deepEqual(s.targets.map(t=>t.identity).sort(),[...affectedRoutines,...(applied?addedRoutines:[])].sort(),'Target routine overload/inventory changed');
  const policyKeys=s.policies.map(p=>p.key);
  const requiredPolicies=['public.customer/catalogue_read','public.product/catalogue_read','public.users/erp_read_profiles'];
  assert.equal(new Set(policyKeys).size,policyKeys.length,'Duplicate target policy');
  assert(requiredPolicies.every(key=>policyKeys.includes(key))&&policyKeys.every(key=>policyTargets.includes(key)),
    'Required policy missing or unreviewed target policy');
  assert(viewTargets.every(n=>s.views.some(v=>v.name===n)),'Target view inventory changed');
  assert.deepEqual(s.triggers,applied?triggerTargets:[],'Unexpected target trigger inventory');
  assert.deepEqual(s.newTableRows.map(r=>r.name).sort(),applied?newTables:[]);
  assert(s.newTableRows.every(r=>r.count==='0'),'New stock tables must remain empty');
}

function preservationSql(v){
  return `jsonb_build_object('rows',${v}->'rows','tables',(SELECT jsonb_agg(r ORDER BY r#>>'{}' COLLATE "C") FROM jsonb_array_elements(${v}->'state'->'tables') r WHERE NOT r#>>'{}'=ANY(${names(newTables)})),
    'referenceTables',${v}->'state'->'reference_tables','fingerprints',${v}->'state'->'fingerprints',
    'ledger',(SELECT jsonb_agg(r ORDER BY r->>'version' COLLATE "C") FROM jsonb_array_elements(${v}->'state'->'ledger') r WHERE NOT r->>'version'=ANY(${names(sourcePins.map(([f])=>f.slice(0,14)))})),
    'objects',(SELECT jsonb_agg(r ORDER BY r->>'kind' COLLATE "C",r->>'key' COLLATE "C") FROM jsonb_array_elements(${v}->'state'->'objects') r
      WHERE NOT(r->>'kind'='routine' AND r->>'key' IN(SELECT t->>'objectKey' FROM jsonb_array_elements(${v}->'targets') t))
        AND NOT(r->>'kind'='trigger' AND r->>'key'=ANY(${names(triggerTargets)})) AND NOT(r->>'kind'='table' AND r->>'key'=ANY(${names(newTables.map(n=>'public.'+n))}))),
    'targets',(SELECT jsonb_agg(t-'body' ORDER BY t->>'identity' COLLATE "C") FROM jsonb_array_elements(${v}->'targets') t WHERE t->>'identity'=ANY(${names(affectedRoutines)})),
    'policies',(SELECT jsonb_agg(p-'using' ORDER BY p->>'key' COLLATE "C") FROM jsonb_array_elements(${v}->'policies') p),
    'views',(SELECT jsonb_agg(CASE WHEN t->>'name'=ANY(${names(viewTargets)}) THEN t-'definition' ELSE t END ORDER BY t->>'name' COLLATE "C") FROM jsonb_array_elements(${v}->'views') t))`;
}
export function transactionSql(release,before,apply=false){
  const snapshot=snapshotSql(release),expected=lit(JSON.stringify(preserved(before)));
  const body=`DECLARE v_before_snapshot jsonb; v_after_snapshot jsonb; BEGIN
    IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')<>'170012' THEN RAISE EXCEPTION 'FOLLOWUP_TARGET'; END IF;
    IF NOT pg_try_advisory_xact_lock(721904732) THEN RAISE EXCEPTION 'FOLLOWUP_BUSY'; END IF;
    LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE ${baseTables.map(n=>'public.'+quoteIdent(n)).join(',')},hope_reference.batches,hope_reference.rows,hope_reference.applications IN SHARE MODE;
    LOCK TABLE supabase_migrations.schema_migrations IN EXCLUSIVE MODE;
    ${snapshot} INTO v_before_snapshot;
    IF jsonb_set(v_before_snapshot,'{state,read_only}','"on"') IS DISTINCT FROM ${lit(JSON.stringify(before))}::jsonb THEN RAISE EXCEPTION 'FOLLOWUP_PREFLIGHT_DRIFT'; END IF;
    IF jsonb_array_length(v_before_snapshot->'state'->'ledger')<>54 THEN RAISE EXCEPTION 'FOLLOWUP_LEDGER'; END IF;
    ${release.upgrades.map(m=>`${m.statements.map(s=>`EXECUTE ${lit(s)};`).join('\n')}
      INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES(${lit(m.version)},${lit(m.name)},ARRAY[${lit(m.source)}]::text[]);`).join('\n')}
    ${snapshot} INTO v_after_snapshot;
    IF ${preservationSql('v_after_snapshot')} IS DISTINCT FROM ${expected}::jsonb THEN RAISE EXCEPTION 'FOLLOWUP_PRESERVATION'; END IF;
    IF EXISTS(SELECT 1 FROM public.product_stock) OR EXISTS(SELECT 1 FROM public.product_stock_allocation) THEN RAISE EXCEPTION 'FOLLOWUP_NEW_TABLE_ROWS'; END IF;
    IF jsonb_array_length(v_after_snapshot->'state'->'ledger')<>60 THEN RAISE EXCEPTION 'FOLLOWUP_LEDGER'; END IF;
    INSERT INTO pg_temp.followup_result VALUES(jsonb_build_object('status','${apply?'commit-requested':'rollback-requested'}','snapshot',v_after_snapshot));
  END;`;
  return `BEGIN;\n${settings}\nCREATE TEMP TABLE followup_result(payload jsonb) ON COMMIT DROP;\nDO ${lit(body)};\nSELECT payload::text AS cutover_text FROM pg_temp.followup_result;\n${apply?'COMMIT':'ROLLBACK'};`;
}

export async function main(args=process.argv.slice(2),executeQuery=query){
  const mode=args[0]||'--preflight';
  assert(['--preflight','--dry-run','--apply'].includes(mode)&&(args.length===0||args.length===(mode==='--apply'?3:1)), 'Use --preflight, --dry-run, or --apply <reviewed-receipt> <reviewed-sha256>');
  if(mode==='--apply')assert(/^[a-f0-9]{64}$/.test(args[2]),'Reviewed receipt SHA256 required');
  const release=await loadRelease(),migrations=manifest([...release.baseline,...release.upgrades]);let receipt;
  if(mode==='--apply'){
    const file=await realpath(args[1]),base=await realpath(artifactRoot),child=relative(base,file);
    assert(child&&!child.startsWith('..')&&!isAbsolute(child),'Receipt must be in approved artifact directory');
    const bytes=await readFile(file);assert.equal(sha256(bytes),args[2],'Reviewed receipt changed');receipt=JSON.parse(bytes);
    assert.equal(receipt.format,'hope-erp-followup-v1');assert.equal(receipt.projectRef,projectRef);assert.equal(receipt.status,'rolled-back-verified');
    assert.deepEqual(receipt.migrations,migrations,'Reviewed migration source changed');assert.deepEqual(receipt.helpers,release.helpers,'Reviewed operator/helper source changed');
    assert.equal(receipt.sqlSha256,sha256(transactionSql(release,receipt.baseline,false)),'Reviewed rehearsal SQL changed');
  }
  await mkdir(artifactRoot,{recursive:true});const directory=await mkdtemp(join(artifactRoot,'followup-'));
  const save=async(name,value)=>{const file=join(directory,name),text=typeof value==='string'?value:JSON.stringify(value,null,2);await writeFile(file,text,{flag:'wx',mode:0o600});assert.equal(sha256(await readFile(file)),sha256(text));return file;};
  const read=async(name)=>executeQuery(await save(name,`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n${settings}\nSELECT payload::text AS cutover_text FROM (${snapshotSql(release)}) result(payload);\nROLLBACK;`));
  const before=await read('preflight.sql'),versions=release.upgrades.map(m=>m.version),applied=before.state.ledger.some(r=>versions.includes(r.version));
  validateSnapshot(before,release,applied);assert.equal(before.state.read_only,'on');await save('preflight.json',before);
  if(mode==='--preflight')return{status:applied?'already-applied':'pending',directory,ledgerEntries:before.state.ledger.length};
  assert(!applied,'Already applied or partial; inspect read-only state, never replay migrations');
  if(receipt)assert.deepEqual(before,receipt.baseline,'State changed since reviewed rehearsal');
  const sql=transactionSql(release,before,mode==='--apply');
  await save('prepared.json',{migrations,helpers:release.helpers,sqlSha256:sha256(sql),baseline:before});
  const result=await executeQuery(await save('transaction.sql',sql));
  assert.equal(result.status,mode==='--apply'?'commit-requested':'rollback-requested');validateSnapshot(result.snapshot,release,true);
  assert.deepEqual(preserved(result.snapshot),preserved(before),'Preservation mismatch');
  const after=await read('confirm.sql');validateSnapshot(after,release,mode==='--apply');assert.equal(after.state.read_only,'on');
  if(mode==='--dry-run')assert.deepEqual(after,before,'Rollback must restore exact full baseline');
  else assert.deepEqual(normalize(after),normalize(result.snapshot),'Committed snapshot differs from fresh readback');
  const saved=await save('receipt.json',{format:'hope-erp-followup-v1',projectRef,status:mode==='--apply'?'committed-verified':'rolled-back-verified',
    migrations,helpers:release.helpers,sqlSha256:sha256(sql),baseline:before,verifiedAt:new Date().toISOString(),ledgerEntries:after.state.ledger.length});
  return{status:mode==='--apply'?'committed-verified':'rolled-back-verified',receipt:saved,receiptSha256:sha256(await readFile(saved)),ledgerEntries:after.state.ledger.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.env.NODE_TEST_CONTEXT){const{test}=await import('node:test');test('Follow-up hosted operator',{skip:'Explicit fixed-target reviewed operator only'},()=>{});}
  else main(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r,null,2))).catch(()=>{console.error('Follow-up stopped. Retain artifacts and inspect read-only state; never retry an uncertain DDL outcome. Raw values withheld.');process.exitCode=1;});
}
