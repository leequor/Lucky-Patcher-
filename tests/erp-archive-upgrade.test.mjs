import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { legacyVersions, stateSql } from '../scripts/erp-cutover.mjs';
import { baseTables, newTables } from '../scripts/erp-followup-upgrade.mjs';
import { expectedTables, sha256 } from '../scripts/public-snapshot.mjs';

const archive=await import('../scripts/erp-archive-upgrade.mjs').catch(error=>{
  if(error.code==='ERR_MODULE_NOT_FOUND'&&error.url===new URL('../scripts/erp-archive-upgrade.mjs',import.meta.url).href)return {};
  throw error;
});
const hash='a'.repeat(64),changed='b'.repeat(64),tables=[...baseTables,...newTables].sort();
const identities=[
  'public.hr_employee_delete_guard()','public.hr_lookup_parent_guard()',
  'public.erp_employee_current_assignment(text)','public.erp_list_employee_history(text,text)',
  'public.erp_catalogue_has_children(regclass,jsonb)','public.erp_catalogue_parent_guard()','public.erp_record_sale_payment(text,jsonb)',
  'public.erp_report_employee_options(text,integer,integer)','public.erp_report_data(text,date,date,integer,text,integer,integer)',
].sort();
function fixture(release,applied=false){
  const targets=identities.map((identity,i)=>({identity,objectKey:identity==='public.erp_employee_current_assignment(text)'?'public.erp_employee_current_assignment(p_employee_id text)':identity,oid:String(i+1),contract:hash,body:applied?changed:hash}));
  const rows=[...tables.map(name=>({name:`public.${name}`,count:name==='product_stock'?'7':name==='product_stock_allocation'?'13':'1',sha256:hash})),
    {name:'auth.users',count:'19',sha256:hash},...['applications','batches','rows'].map(name=>({name:`hope_reference.${name}`,count:name==='rows'?'928':'1',sha256:hash}))].sort((a,b)=>a.name<b.name?-1:1);
  return {state:{database:'postgres',role:'postgres',session_role:'postgres',database_owner:'postgres',server_version_num:'170012',read_only:'on',
    tables,reference_tables:['applications','batches','rows'],fingerprints:expectedTables.map((name,i)=>({name,count:i===0?'148':'0',md5:'a'.repeat(32)})),
    objects:[{kind:'table',key:'public.customer',oid:'100',sha256:hash},{kind:'trigger',key:'public.sale_detail/product_stock_apply',oid:'101',sha256:hash},
      ...targets.map(t=>({kind:'routine',key:t.objectKey,oid:t.oid,sha256:t.body}))].sort((a,b)=>a.kind<b.kind?-1:a.kind>b.kind?1:a.key<b.key?-1:1),
    ledger:[...legacyVersions.map(version=>({version,sha256:hash,erp:null})),...[...release.baseline,...(applied?release.upgrades:[])].map(m=>({version:m.version,sha256:hash,erp:{name:m.name,statement_count:1,source_sha256:m.sha256}}))].sort((a,b)=>a.version<b.version?-1:1)},
    rows,targets,relations:rows.map((r,i)=>({name:r.name,oid:String(i+200),contract:hash})),
    views:['public.customer_active','public.erp_report_employee_records','public.product_current_price'].map((name,i)=>({name,oid:String(i+300),definition:hash,contract:hash})),
    schemas:['auth','hope_reference','public'].map((name,i)=>({name,oid:String(i+400),contract:hash}))};
}
const clean=(t,file)=>t.after(()=>rm(dirname(file),{recursive:true,force:true}));

test('archive release binds48 applied sources and preserves all38 current fingerprints, full catalogue and target contracts',async()=>{
  assert.equal(typeof archive.loadRelease,'function','The bounded archive operator is missing');
  const release=await archive.loadRelease();
  assert.equal(release.baseline.length,48);assert.equal(release.upgrades.length,2);assert.equal(release.helpers.length,6);
  assert.deepEqual(release.upgrades.map(m=>m.file),['20261211150000_hr_reversible_archive.sql','20261211151000_customer_reversible_archive.sql']);
  assert.deepEqual(archive.affectedRoutines,identities);
  assert.deepEqual(release.upgrades.map(m=>m.statements.length),[4,5]);
  for(const m of release.upgrades){assert.equal(sha256(m.source),m.sha256);assert.equal(Buffer.byteLength(m.source),m.bytes);}
  const before=fixture(release),after=fixture(release,true);
  archive.validateSnapshot(before,release,false);archive.validateSnapshot(after,release,true);
  assert.equal(before.rows.length,38);assert.equal(after.state.ledger.length,62);
  assert.deepEqual(archive.preserved(after),archive.preserved(before));
  for(const mutate of [s=>{s.rows.find(r=>r.name==='auth.users').sha256=changed;},s=>{s.rows.find(r=>r.name==='public.product_stock').sha256=changed;},
    s=>{s.rows.find(r=>r.name==='public.product_stock_allocation').count='14';},s=>{s.rows.find(r=>r.name==='hope_reference.rows').sha256=changed;},
    s=>{s.state.ledger[0].sha256=changed;},s=>{s.state.objects.find(o=>o.kind==='table').sha256=changed;},s=>{s.targets[0].contract=changed;},s=>{s.targets[0].oid='9999';},
    s=>{s.relations.find(r=>r.name==='auth.users').contract=changed;},s=>{s.views[0].definition=changed;},s=>{s.views[0].contract=changed;},s=>{s.schemas[0].contract=changed;},
    s=>{s.state.objects.push({kind:'routine',key:'public.unreviewed()',oid:'999',sha256:hash});}]){
    const drift=structuredClone(after);mutate(drift);assert.notDeepEqual(archive.preserved(drift),archive.preserved(before));
  }
  for(const mutate of [s=>{s.rows.pop();},s=>{s.rows[0].count='-1';},s=>{s.targets.push({...s.targets[0],identity:'public.erp_report_data(text)'});},
    s=>{s.relations.pop();},s=>{s.state.ledger.pop();},s=>{s.state.server_version_num='170013';}]){
    const bad=structuredClone(before);mutate(bad);assert.throws(()=>archive.validateSnapshot(bad,release,false));
  }
  const sql=archive.snapshotSql(release);
  assert(sql.includes(stateSql([...release.baseline,...release.upgrades],tables)),'Use the complete unmodified stateSql, not followup exclusions');
  for(const field of ['auth.users','product_stock_allocation','pg_policy','pg_trigger','pg_get_viewdef','prosqlbody','attacl'])assert(sql.includes(field),field);
  const tx=archive.transactionSql(release,before);
  assert.match(tx,/^BEGIN;/);assert.match(tx,/ROLLBACK;$/);assert.match(tx,/pg_try_advisory_xact_lock\(721904732\)/);
  assert.match(tx,/LOCK TABLE auth\.users IN SHARE ROW EXCLUSIVE MODE/);
  assert.match(tx,/LOCK TABLE supabase_migrations\.schema_migrations IN EXCLUSIVE MODE/);
  for(const name of tables)assert(tx.includes(`public."${name}"`),`Lock ${name}`);
  assert(tx.indexOf('ARCHIVE_PREFLIGHT_DRIFT')<tx.indexOf('EXECUTE '),'Locked full baseline guard precedes every definition change');
  assert(tx.includes('ARCHIVE_PRESERVATION'));assert.match(archive.transactionSql(release,before,true),/COMMIT;$/);
});

test('default preflight is read-only; invalid CLI, partial ledgers and already-applied releases never submit DDL',async(t)=>{
  const release=await archive.loadRelease(),before=fixture(release),after=fixture(release,true);let calls=0;
  const forbidden=async()=>{calls++;throw new Error('Unexpected transport');};
  for(const args of [['--apply'],['--apply','any','bad'],['--host','other'],['--preflight','--dsn','x']])await assert.rejects(archive.main(args,forbidden));
  assert.equal(calls,0);
  const result=await archive.main([],async file=>{
    clean(t,file);calls++;const sql=await readFile(file,'utf8');
    assert.match(sql,/^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;/);assert.match(sql,/ROLLBACK;$/);
    assert.doesNotMatch(sql,/\b(?:LOCK TABLE|CREATE TEMP|EXECUTE |INSERT INTO)\b/);return structuredClone(before);
  });
  assert.equal(result.status,'pending');assert.equal(result.ledgerEntries,60);assert.equal(calls,1);
  const partial=structuredClone(after);partial.state.ledger.pop();
  for(const observed of [partial,after]){
    let submissions=0;
    await assert.rejects(archive.main(['--dry-run'],async file=>{clean(t,file);if(file.endsWith('transaction.sql'))submissions++;return structuredClone(observed);}));
    assert.equal(submissions,0,'A partial or completed archive release must not replay');
  }
  const repeated=await archive.main(['--preflight'],async file=>{clean(t,file);return structuredClone(after);});
  assert.equal(repeated.status,'already-applied');assert.equal(repeated.ledgerEntries,62);
});

test('reviewed rollback receipt binds source/helper bytes, digest, exact60 baseline and successful fresh62 readback',async(t)=>{
  const release=await archive.loadRelease(),before=fixture(release),after=fixture(release,true);let submissions=0;
  const dry=await archive.main(['--dry-run'],async file=>{
    clean(t,file);if(file.endsWith('transaction.sql')){submissions++;return {status:'rollback-requested',snapshot:structuredClone(after)};}
    return structuredClone(before);
  });
  assert.equal(submissions,1);assert.equal(dry.status,'rolled-back-verified');assert.equal(dry.ledgerEntries,60);
  const bytes=await readFile(dry.receipt),receipt=JSON.parse(bytes);assert.equal(receipt.migrations.length,50);
  let rejectedCalls=0;const forbidden=async()=>{rejectedCalls++;throw new Error('Must reject before transport');};
  await assert.rejects(archive.main(['--apply',dry.receipt,'0'.repeat(64)],forbidden),/Reviewed receipt changed/);
  for(const [i,mutate] of [r=>{r.projectRef='other';},r=>{r.status='committed-verified';},r=>{r.migrations[0].sha256=changed;},
    r=>{r.migrations[48].sha256=changed;},r=>{r.helpers[0].sha256=changed;},r=>{r.helpers.at(-1).sha256=changed;},
    r=>{r.sqlSha256=changed;},r=>{r.baseline.rows[0].sha256=changed;}].entries()){
    const tampered=structuredClone(receipt);mutate(tampered);const text=JSON.stringify(tampered),file=join(dirname(dry.receipt),`tampered-${i}.json`);
    await writeFile(file,text,{flag:'wx'});await assert.rejects(archive.main(['--apply',file,sha256(text)],forbidden));
  }
  assert.equal(rejectedCalls,0);
  for(const mutate of [s=>{s.rows[0].sha256=changed;},s=>{s.targets[0].body=changed;},s=>{s.relations[0].contract=changed;},s=>{s.views[0].definition=changed;},s=>{s.state.ledger[0].sha256=changed;}]){
    const drift=structuredClone(before);mutate(drift);let writes=0;
    await assert.rejects(archive.main(['--apply',dry.receipt,sha256(bytes)],async file=>{clean(t,file);if(file.endsWith('transaction.sql'))writes++;return drift;}),/State changed since reviewed rehearsal/);
    assert.equal(writes,0);
  }
  let applied=false;
  const result=await archive.main(['--apply',dry.receipt,sha256(bytes)],async file=>{
    clean(t,file);if(file.endsWith('transaction.sql')){assert.match(await readFile(file,'utf8'),/COMMIT;$/);applied=true;return {status:'commit-requested',snapshot:structuredClone(after)};}
    return structuredClone(applied?after:before);
  });
  assert.equal(result.status,'committed-verified');assert.equal(result.ledgerEntries,62);
  let replayWrites=0;
  await assert.rejects(archive.main(['--apply',dry.receipt,sha256(bytes)],async file=>{clean(t,file);if(file.endsWith('transaction.sql'))replayWrites++;return structuredClone(after);}),/Already applied/);
  assert.equal(replayWrites,0);
});

test('preservation failure, rollback drift, uncertain submission and postcommit drift never retry or certify',async(t)=>{
  const release=await archive.loadRelease(),before=fixture(release),after=fixture(release,true);
  for(const failure of ['transport','preservation','rollback']){
    let writes=0,submitted=false;
    await assert.rejects(archive.main(['--dry-run'],async file=>{
      clean(t,file);if(file.endsWith('transaction.sql')){
        writes++;submitted=true;if(failure==='transport')throw new Error('Uncertain transport');
        const result=structuredClone(after);if(failure==='preservation')result.rows[0].sha256=changed;
        return {status:'rollback-requested',snapshot:result};
      }
      const observed=structuredClone(before);if(submitted&&failure==='rollback')observed.targets[0].body=changed;return observed;
    }));assert.equal(writes,1);
  }
  const dry=await archive.main(['--dry-run'],async file=>{clean(t,file);return file.endsWith('transaction.sql')?{status:'rollback-requested',snapshot:structuredClone(after)}:structuredClone(before);});
  const bytes=await readFile(dry.receipt);let writes=0,submitted=false;
  await assert.rejects(archive.main(['--apply',dry.receipt,sha256(bytes)],async file=>{
    clean(t,file);if(file.endsWith('transaction.sql')){writes++;submitted=true;return {status:'commit-requested',snapshot:structuredClone(after)};}
    const observed=structuredClone(submitted?after:before);if(submitted)observed.views[0].contract=changed;return observed;
  }),/Committed snapshot differs from fresh readback/);assert.equal(writes,1);
});

test('actual CLI forwards all explicit modes before any possible transport',()=>{
  const file=new URL('../scripts/erp-archive-upgrade.mjs',import.meta.url).href;
  const source=`import { readFile } from 'node:fs/promises';
    process.argv=[process.execPath,'offline-entry',...JSON.parse(process.env.ERP_OFFLINE_ARGS)];
    const file=new URL(${JSON.stringify(file)});let code=await readFile(file,'utf8');
    code=code.replace(/from '([^']+)'/g,(_,s)=>'from '+JSON.stringify(new URL(s,file).href));
    code=code.replace("new URL('../',import.meta.url)",'new URL("../",'+JSON.stringify(file.href)+')');
    code=code.replace('import.meta.url===pathToFileURL(resolve(process.argv[1])).href','true');
    code=code.replace('const release=await loadRelease(),migrations=',"throw new Error('OFFLINE_ARGV:'+JSON.stringify(args));const release=await loadRelease(),migrations=");
    code=code.replace('.catch(()=>{console.error(','.catch(error=>{console.error(error.message);console.error(');
    await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));`;
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  for(const args of [['--preflight'],['--dry-run'],['--apply','reviewed.json',hash]]){
    const result=spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8',env:{...env,ERP_OFFLINE_ARGS:JSON.stringify(args)},timeout:10000,windowsHide:true});
    assert.equal(result.status,1);assert(result.stderr.includes('OFFLINE_ARGV:'+JSON.stringify(args)),result.stderr);
  }
});
