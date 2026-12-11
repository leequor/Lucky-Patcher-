import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const source=await readFile(new URL('../app/api/health/supabase/route.js',import.meta.url),'utf8');
const {GET}=await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
test('health uses the public keyed Auth endpoint when the REST schema root is disabled',async()=>{
  const originalFetch=globalThis.fetch;
  const saved={url:process.env.NEXT_PUBLIC_SUPABASE_URL,key:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY};
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://erp.supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='public-test-key';
  try{
    globalThis.fetch=async(url,options)=>{
      assert.equal(options.headers.apikey,'public-test-key');
      assert.equal(options.cache,'no-store');
      return new Response('{}',{status:new URL(url).pathname==='/auth/v1/settings'?200:401});
    };
    assert.equal((await GET()).status,200);
    assert.equal((await (await GET()).json()).status,'connected');
    globalThis.fetch=async()=>new Response('{}',{status:401});
    assert.equal((await GET()).status,502);
    globalThis.fetch=async()=>{throw Error('private transport details');};
    assert.equal((await GET()).status,502);
    process.env.NEXT_PUBLIC_SUPABASE_URL='invalid';
    assert.equal((await GET()).status,500);
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    assert.equal((await GET()).status,503);
  }finally{
    globalThis.fetch=originalFetch;
    for(const [key,value] of Object.entries({NEXT_PUBLIC_SUPABASE_URL:saved.url,NEXT_PUBLIC_SUPABASE_ANON_KEY:saved.key})){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
  }
});
