import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { legacyVersions } from '../scripts/erp-cutover.mjs';
import { expectedTables } from '../scripts/public-snapshot.mjs';
import { erpTables } from '../scripts/erp-cutover.mjs';
import { addedRoutines, loadRelease, main, preserved, transactionSql } from '../scripts/erp-mail-upgrade.mjs';

test('mail upgrade pins the full 53-entry rehearsal, preserves rows and refuses uncertain retries', async(t)=>{
  const {prerequisites,upgrade}=await loadRelease();
  assert.equal(prerequisites.length,41);
  const tables=[...new Set([...expectedTables,...erpTables])].sort();
  const affected=[{oid:'900',name:'erp_issue_password_setup',identity:'public.erp_issue_password_setup(uuid,text)',body:'old-body',contract:'old-contract',
    acl:[{grantor:'postgres',grantee:'authenticated',privilege:'EXECUTE',grantable:false},{grantor:'postgres',grantee:'postgres',privilege:'EXECUTE',grantable:false}]}];
  for(const name of ['erp_auth_account_event','erp_check_password_setup','erp_complete_password_setup'])affected.push({oid:name,name,identity:`public.${name}()`,body:'old-body',contract:'old-contract',acl:[]});
  affected.sort((a,b)=>a.identity<b.identity?-1:1);
  const before={state:{database:'postgres',role:'postgres',session_role:'postgres',database_owner:'postgres',server_version_num:'170012',read_only:'on',
    tables,reference_tables:['applications','batches','rows'],objects:[{kind:'table',key:'public.customer',oid:'500',sha256:'catalog'}],
    ledger:[...legacyVersions.map(version=>({version,sha256:'legacy'})),...prerequisites.map(m=>({version:m.version,erp:{name:m.name,statement_count:1,source_sha256:m.sha256}}))]},
    rows:Array.from({length:35},(_,i)=>({name:String(i),count:'1',sha256:'rows'})),functions:[],changedFunctions:[],affected,added:[],delivery:null,issueAllowed:true};
  const after=structuredClone(before);
  after.state.tables.push('user_password_setup_attempts');after.state.tables.sort();
  after.state.ledger.push({version:upgrade.version,erp:{name:upgrade.name,statement_count:1,source_sha256:upgrade.sha256}});
  const issuer=after.affected.find(r=>r.name==='erp_issue_password_setup');
  issuer.acl=issuer.acl.filter(a=>a.grantee!=='authenticated');
  after.issueAllowed=false;
  after.delivery={owner:'postgres',rls:true,policies:0,appAccess:false,columns:['user_id','token_hash','expected_email','expected_version','actor_id','requested_at','expires_at','setup_state_hash'],definition:'new-private-table'};
  after.added=addedRoutines.map((name,i)=>({oid:String(1000+i),name,body:'new-body',contract:'new-contract',acl:[{grantor:'postgres',grantee:'authenticated',privilege:'EXECUTE',grantable:false}]}));
  assert.deepEqual(preserved(before),preserved(after));
  let writes=0;
  const dry=await main(['--dry-run'],async file=>{
    t.after(()=>rm(dirname(file),{recursive:true,force:true}));
    if(file.endsWith('transaction.sql')){writes++;return{status:'rollback-requested',snapshot:structuredClone(after)};}
    return structuredClone(before);
  });
  assert.equal(writes,1);assert.equal(dry.status,'rolled-back-verified');assert.equal(dry.ledgerEntries,53);
  const receipt=JSON.parse(await readFile(dry.receipt,'utf8'));assert.equal(receipt.status,'rolled-back-verified');
  for(const drift of [s=>{s.rows[0].sha256='changed';},s=>{s.state.objects[0].sha256='changed-acl';},s=>{s.affected[0].body='changed';}]){
    const changed=structuredClone(before);drift(changed);writes=0;
    await assert.rejects(main(['--apply',dry.receipt],async file=>{
      t.after(()=>rm(dirname(file),{recursive:true,force:true}));if(file.endsWith('transaction.sql'))writes++;return changed;
    }),/State changed since rehearsal/);
    assert.equal(writes,0);
  }
  let calls=0;
  await assert.rejects(main(['--dry-run'],async file=>{
    t.after(()=>rm(dirname(file),{recursive:true,force:true}));calls++;
    if(file.endsWith('transaction.sql'))throw new Error('Uncertain transport');return before;
  }),/Uncertain transport/);
  assert.equal(calls,2,'An uncertain submission must not retry or continue');
  const sql=transactionSql(prerequisites,upgrade,before,false);
  assert(sql.indexOf('MAIL_UPGRADE_PREFLIGHT_DRIFT')<sql.indexOf('EXECUTE '));
  assert.match(sql,/ROLLBACK;$/);
});
