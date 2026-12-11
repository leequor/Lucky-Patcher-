import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { erpTables, legacyVersions, loadMigrations } from '../scripts/erp-cutover.mjs';
import { expectedTables } from '../scripts/public-snapshot.mjs';
import { loadUpgrade, main, preserved, routines, snapshotSql, transactionSql } from '../scripts/erp-reference-upgrade.mjs';

test('incremental release rejects rehearsal drift and preserves all non-target catalogs', async (t) => {
  const core=await loadMigrations(), upgrade=await loadUpgrade();
  const tables=[...new Set([...expectedTables,...erpTables])].sort();
  const functions=routines.map((name,index)=>({oid:String(index+1),name,identity:`public.${name}()`,contract:'fixed',body:'baseline'}));
  const baseline={state:{database:'postgres',role:'postgres',session_role:'postgres',database_owner:'postgres',server_version_num:'170012',
    tables,reference_tables:['applications','batches','rows'],objects:tables.map((name)=>({kind:'table',key:`public.${name}`,oid:name,sha256:'fixed'})),
    ledger:[...legacyVersions.map((version)=>({version,sha256:'legacy',erp:null})),...core.map((m)=>({version:m.version,erp:{name:m.name,statement_count:1,source_sha256:m.sha256}}))]},
    rows:Array.from({length:tables.length+4},(_,index)=>({name:String(index),count:'0',sha256:'fixed'})),functions,changedFunctions:functions};
  const upgraded=structuredClone(baseline);
  upgraded.state.ledger.push({version:upgrade.version,erp:{name:upgrade.name,statement_count:1,source_sha256:upgrade.sha256}});
  upgraded.functions.forEach((fn)=>{fn.body='upgraded';});
  assert.deepEqual(preserved(upgraded),preserved(baseline));
  for (const mutate of [
    (s)=>s.state.tables.push('unknown'),
    (s)=>s.state.reference_tables.push('unknown'),
    (s)=>{s.state.objects.find((o)=>o.key==='public.customer').sha256='changed-rls-or-acl';},
    (s)=>{s.rows[0].sha256='changed-row';},
    (s)=>{s.functions[0].contract='changed-grant';},
  ]) {
    const changed=structuredClone(upgraded); mutate(changed);
    assert.notDeepEqual(preserved(changed),preserved(baseline));
  }
  const sql=snapshotSql(core,upgrade);
  assert.match(sql,/relrowsecurity/); assert.match(sql,/attacl/); assert.match(sql,/pg_policy/);
  const tableCatalog=sql.match(/c\.relname=ANY\((ARRAY\[[\s\S]*?\]::text\[\])\)/)?.[1];
  assert(tableCatalog);
  for(const name of erpTables) assert(tableCatalog.includes(`$${name}$`),`Catalog must include ${name}`);
  const transaction=transactionSql(core,upgrade,baseline);
  assert.match(transaction,/REFERENCE_UPGRADE_ROUTINE_DRIFT/);
  assert(transaction.includes("b->''changedFunctions'' IS DISTINCT FROM"),'SQL must compare target definitions before replacement');
  assert(transaction.includes('r->>\'\'key\'\' COLLATE "C"'),'Preservation must retain catalog byte ordering across database locales');
  assert(transaction.indexOf('REFERENCE_UPGRADE_ROUTINE_DRIFT')<transaction.indexOf('EXECUTE'));
  const rehearsal=await main(['--dry-run'],async(file)=>file.endsWith('transaction.sql')?
    {status:'rollback-requested',snapshot:structuredClone(upgraded)}:structuredClone(baseline));
  t.after(()=>rm(dirname(rehearsal.receipt),{recursive:true,force:true}));
  const receipt=JSON.parse(await readFile(rehearsal.receipt,'utf8'));
  assert.equal(receipt.status,'rolled-back-verified');
  const drift=structuredClone(baseline); drift.changedFunctions[0].body='concurrent-replacement';
  let writes=0;
  await assert.rejects(main(['--apply',rehearsal.receipt],async(file)=>{
    t.after(()=>rm(dirname(file),{recursive:true,force:true}));
    if(file.endsWith('transaction.sql')) writes++;
    return drift;
  }),/Target routines changed since rehearsal/);
  assert.equal(writes,0,'Routine drift must stop before a transaction submission');
  let calls=0;
  await assert.rejects(main(['--preflight','unexpected'],async()=>{calls++;}),/Use --preflight/);
  assert.equal(calls,0);
});
