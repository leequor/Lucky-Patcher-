import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { legacyVersions } from '../scripts/erp-cutover.mjs';
import { expectedTables, sha256 } from '../scripts/public-snapshot.mjs';
import { affectedRoutines, addedRoutines, baseTables, newTables, policyTargets, triggerTargets, loadRelease, main, preserved, snapshotSql, transactionSql, validateSnapshot } from '../scripts/erp-followup-upgrade.mjs';

const hash='a'.repeat(64);
function fixture(release,applied=false){
  const targets=affectedRoutines.map((identity,i)=>({identity,objectKey:identity,oid:String(i+1),contract:hash,body:hash}));
  if(applied)targets.push(...addedRoutines.map((identity,i)=>({identity,objectKey:identity,oid:String(i+100),contract:hash,body:hash})));
  targets.sort((a,b)=>a.identity.localeCompare(b.identity,'en'));
  const tables=[...baseTables,...(applied?newTables:[])].sort();
  return {state:{database:'postgres',role:'postgres',session_role:'postgres',database_owner:'postgres',server_version_num:'170012',read_only:'on',
    tables,reference_tables:['applications','batches','rows'],fingerprints:expectedTables.map((name,i)=>({name,count:i===0?'137':'0',md5:'a'.repeat(32)})),
    objects:[{kind:'table',key:'public.customer',oid:'1',sha256:hash},...targets.map(t=>({kind:'routine',key:t.objectKey,oid:t.oid,sha256:t.body}))],
    ledger:[...legacyVersions.map(version=>({version,sha256:hash,erp:null})),...[...release.baseline,...(applied?release.upgrades:[])].map(m=>({version:m.version,sha256:hash,erp:{name:m.name,statement_count:1,source_sha256:m.sha256}}))].sort((a,b)=>a.version.localeCompare(b.version))},
    rows:[...baseTables.map(name=>({name:`public.${name}`,count:'0',sha256:hash})),{name:'auth.users',count:'4',sha256:hash},...['applications','batches','rows'].map(name=>({name:`hope_reference.${name}`,count:name==='rows'?'928':'1',sha256:hash}))].sort((a,b)=>a.name.localeCompare(b.name)),
    targets,policies:policyTargets.map(key=>({key,oid:key,contract:hash,using:applied?'new':'old'})),
    views:['customer_active','product_active','product_current_price','erp_employee_active','unrelated'].map(name=>({name,oid:name,contract:hash,definition:applied&&name!=='unrelated'?'new':'old'})),
    triggers:applied?triggerTargets.slice():[],newTableRows:applied?newTables.map(name=>({name,count:'0'})):[]};
}

test('fixed additive release validates exact sources and only masks named definitions',async()=>{
  const release=await loadRelease();
  assert.equal(release.baseline.length,42);assert.equal(release.upgrades.length,6);
  assert.deepEqual(release.upgrades.map(m=>m.version),['20261211140000','20261211141000','20261211142000','20261211143000','20261211144000','20261211145000']);
  const before=fixture(release),after=fixture(release,true);
  validateSnapshot(before,release,false);validateSnapshot(after,release,true);
  assert.deepEqual(preserved(before),preserved(after));
  for(const mutate of [s=>{s.rows.find(r=>r.name==='auth.users').sha256='changed';},s=>{s.rows.find(r=>r.name==='hope_reference.rows').sha256='changed';},
    s=>{s.state.ledger[0].sha256='changed';},s=>{s.state.objects[0].sha256='unrelated-acl-or-column';},
    s=>{s.targets[0].contract='changed-grant';},s=>{s.policies[0].contract='changed-roles';},s=>{s.views.find(v=>v.name==='unrelated').definition='changed';},
    s=>{s.state.objects.push({kind:'routine',key:'public.erp_unreviewed()',oid:'999',sha256:hash});}]){
    const drift=structuredClone(after);mutate(drift);assert.notDeepEqual(preserved(before),preserved(drift));
  }
  const extra=structuredClone(after);extra.targets.push({...extra.targets[0],identity:'public.erp_report_export(text)'});
  assert.throws(()=>validateSnapshot(extra,release,true));
  const sql=snapshotSql(release);
  for(const name of ['auth.users','user_password_setup_attempts','hope_reference.rows','pg_policy','relrowsecurity','attacl'])assert(sql.includes(name),name);
  assert(sql.includes("to_jsonb(p)-'polqual'"),'Only policy USING expression, not roles/WITH CHECK, may change');
  const tx=transactionSql(release,before,false);
  assert.match(tx,/DECLARE v_before_snapshot jsonb; v_after_snapshot jsonb;/);
  assert.doesNotMatch(tx,/DECLARE b jsonb; a jsonb;/,'Whole-row SQL alias a must not conflict with a PL/pgSQL snapshot variable');
  assert.match(tx,/^BEGIN;/);assert.match(tx,/ROLLBACK;$/);assert.match(tx,/pg_try_advisory_xact_lock/);
  assert(tx.indexOf('FOLLOWUP_PREFLIGHT_DRIFT')<tx.indexOf('EXECUTE '));
  assert(tx.includes('FOLLOWUP_PRESERVATION'));assert(tx.includes('FOLLOWUP_NEW_TABLE_ROWS'));
  assert.match(transactionSql(release,before,true),/COMMIT;$/);
});

test('preflight is read-only and no target/DSN override or missing reviewed receipt reaches transport',async(t)=>{
  const release=await loadRelease(),before=fixture(release);let calls=0;
  for(const args of [['--apply'],['--apply','any','bad'],['--host','other'],['--preflight','--dsn','x']]){
    await assert.rejects(main(args,async()=>{calls++;}));
  }
  assert.equal(calls,0);
  const result=await main(['--preflight'],async file=>{
    t.after(()=>rm(dirname(file),{recursive:true,force:true}));calls++;
    const sql=await readFile(file,'utf8');assert.match(sql,/^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;/);assert.match(sql,/ROLLBACK;$/);
    return structuredClone(before);
  });
  assert.equal(calls,1);assert.equal(result.status,'pending');
});

test('current original-table counts may exceed the historical137; every fresh row hash still binds apply',async()=>{
  const release=await loadRelease(),current=fixture(release);
  current.state.fingerprints[0].count='148';
  validateSnapshot(current,release,false);
  for(const bad of [s=>{s.state.fingerprints[0].count='-1';},s=>{s.state.fingerprints[0].md5='invalid';},s=>{s.state.fingerprints.pop();}]){
    const drift=structuredClone(current);bad(drift);assert.throws(()=>validateSnapshot(drift,release,false));
  }
  const changed=structuredClone(current);changed.rows[0].sha256='b'.repeat(64);
  assert.notDeepEqual(preserved(current),preserved(changed),'No historical row subset may replace full current-baseline hashes');
});

test('optional legacy catalogue policies may be absent but required policy contracts remain bound',async()=>{
  const release=await loadRelease();
  const required=['public.customer/catalogue_read','public.product/catalogue_read','public.users/erp_read_profiles'];
  const before=fixture(release),after=fixture(release,true);
  before.policies=before.policies.filter(p=>required.includes(p.key));
  after.policies=after.policies.filter(p=>required.includes(p.key));
  validateSnapshot(before,release,false);validateSnapshot(after,release,true);
  assert.deepEqual(preserved(before),preserved(after));
  for(const key of required){
    const missing=structuredClone(before);missing.policies=missing.policies.filter(p=>p.key!==key);
    assert.throws(()=>validateSnapshot(missing,release,false));
  }
  const unknown=structuredClone(before);unknown.policies.push({key:'public.unreviewed/extra',oid:'x',contract:hash});
  assert.throws(()=>validateSnapshot(unknown,release,false));
  const added=structuredClone(after);added.policies.push(fixture(release,true).policies.find(p=>p.key==='public.products/catalogue_read'));
  assert.notDeepEqual(preserved(before),preserved(added),'Unexpected optional policy creation must fail preservation');
});

test('the real CLI forwards explicit modes and rejects invalid arguments without transport',()=>{
  const file=new URL('../scripts/erp-followup-upgrade.mjs',import.meta.url).href;
  const source=`import { readFile } from 'node:fs/promises';
    process.argv=[process.execPath,'offline-entry',...JSON.parse(process.env.ERP_OFFLINE_ARGS)];
    const file=new URL(${JSON.stringify(file)});let code=await readFile(file,'utf8');
    code=code.replace(/from '([^']+)'/g,(_,s)=>'from '+JSON.stringify(new URL(s,file).href));
    code=code.replace("new URL('../',import.meta.url)",'new URL("../",'+JSON.stringify(file.href)+')');
    code=code.replace("import.meta.url===pathToFileURL(resolve(process.argv[1])).href",'true');
    code=code.replace('const release=await loadRelease(),migrations=',"throw new Error('OFFLINE_ARGV:'+JSON.stringify(args));const release=await loadRelease(),migrations=");
    code=code.replace(".catch(()=>{console.error(",".catch(error=>{console.error(error.message);console.error(");
    await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));`;
  const clean={...process.env};delete clean.NODE_TEST_CONTEXT;
  for(const args of [['--preflight'],['--dry-run'],['--apply','reviewed.json','a'.repeat(64)]]){
    const result=spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8',env:{...clean,ERP_OFFLINE_ARGS:JSON.stringify(args)},timeout:10000,windowsHide:true});
    assert.equal(result.status,1);assert(result.stderr.includes('OFFLINE_ARGV:'+JSON.stringify(args)),result.stderr);
  }
});

test('rollback receipt binds sources, exact baseline and operator, and rejects drift before apply',async(t)=>{
  const release=await loadRelease(),before=fixture(release),after=fixture(release,true);let writes=0;
  const dry=await main(['--dry-run'],async file=>{
    t.after(()=>rm(dirname(file),{recursive:true,force:true}));
    if(file.endsWith('transaction.sql')){writes++;return{status:'rollback-requested',snapshot:structuredClone(after)};}
    return structuredClone(before);
  });
  assert.equal(writes,1);assert.equal(dry.status,'rolled-back-verified');assert.equal(dry.ledgerEntries,54);
  const receiptBytes=await readFile(dry.receipt),receipt=JSON.parse(receiptBytes);assert.equal(receipt.migrations.length,48);
  let invalidCalls=0;
  const noTransport=async()=>{invalidCalls++;throw new Error('Must reject before transport');};
  await assert.rejects(main(['--apply',dry.receipt,'0'.repeat(64)],noTransport),/Reviewed receipt changed/);
  const tamperCases=[r=>{r.projectRef='other';},r=>{r.status='committed-verified';},r=>{r.migrations[0].sha256='b'.repeat(64);},
    r=>{r.helpers[0].sha256='b'.repeat(64);},r=>{r.sqlSha256='b'.repeat(64);},r=>{r.baseline.rows[0].sha256='b'.repeat(64);}];
  for(const [i,tamper] of tamperCases.entries()){
    const changed=structuredClone(receipt);tamper(changed);const bytes=JSON.stringify(changed),file=join(dirname(dry.receipt),`tampered-${i}.json`);
    await writeFile(file,bytes,{flag:'wx'});await assert.rejects(main(['--apply',file,sha256(bytes)],noTransport));
  }
  assert.equal(invalidCalls,0,'Wrong receipt bytes or binding must reject before transport');
  let applied=false;
  const committed=await main(['--apply',dry.receipt,sha256(receiptBytes)],async file=>{
    t.after(()=>rm(dirname(file),{recursive:true,force:true}));
    if(file.endsWith('transaction.sql')){assert.match(await readFile(file,'utf8'),/COMMIT;$/);applied=true;return{status:'commit-requested',snapshot:structuredClone(after)};}
    return structuredClone(applied?after:before);
  });
  assert.equal(committed.status,'committed-verified');assert.equal(committed.ledgerEntries,60);
  let postWrite=false,postSubmissions=0;
  await assert.rejects(main(['--apply',dry.receipt,sha256(receiptBytes)],async file=>{
    t.after(()=>rm(dirname(file),{recursive:true,force:true}));
    if(file.endsWith('transaction.sql')){postSubmissions++;postWrite=true;return{status:'commit-requested',snapshot:structuredClone(after)};}
    const observed=structuredClone(postWrite?after:before);if(postWrite)observed.rows[0].sha256='b'.repeat(64);return observed;
  }),/Committed snapshot differs from fresh readback/);
  assert.equal(postSubmissions,1,'Fresh-readback mismatch must never retry the transaction');
  for(const change of [s=>{s.rows[0].sha256='changed';},s=>{s.state.objects[0].sha256='changed';},s=>{s.targets[0].body='changed';},s=>{s.state.ledger[0].sha256='changed';}]){
    const changed=structuredClone(before);change(changed);writes=0;
    await assert.rejects(main(['--apply',dry.receipt,sha256(receiptBytes)],async file=>{
      t.after(()=>rm(dirname(file),{recursive:true,force:true}));if(file.endsWith('transaction.sql'))writes++;return changed;
    }));assert.equal(writes,0,'A drift must stop before any release submission');
  }
  let submissions=0;
  await assert.rejects(main(['--dry-run'],async file=>{
    t.after(()=>rm(dirname(file),{recursive:true,force:true}));
    if(file.endsWith('transaction.sql')){submissions++;throw new Error('Uncertain transport');}return before;
  }),/Uncertain transport/);assert.equal(submissions,1,'Never retry an uncertain DDL transaction');
  const drift=fixture(release,true);drift.newTableRows[0].count='1';
  assert.throws(()=>validateSnapshot(drift,release,true),/empty/);
});
