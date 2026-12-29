import test from 'node:test';
import assert from 'node:assert/strict';
import {createUser,readUsers,isUserDirectory,isUserRecord,validateUser,UsersApiError,INITIAL_USER_QUERY} from './users.ts';
const example={id:21,name:'Synthetic editor',email:'editor@example.invalid',role:'editor',layout_edit:false,created_at:'2026-01-01T00:00:00Z'};
const credential=' fixture passphrase ';
const input={name:' Synthetic editor ',email:'EDITOR@example.invalid',role:'editor',password:credential,password_confirmation:credential};
const directory={items:[example],page:1,per_page:25,total:1,last_page:1,capabilities:{can_create:true}};
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
test('creation validates explicit role, exact confirmation and Unicode bytes without trimming password',()=>{
  assert.deepEqual(validateUser(input),{});
  assert.ok(validateUser({...input,role:''}).role);
  assert.ok(validateUser({...input,password_confirmation:credential.trim()}).password_confirmation);
  assert.ok(validateUser({...input,password:'é'.repeat(37),password_confirmation:'é'.repeat(37)}).password);
  assert.deepEqual(validateUser({...input,password:'é'.repeat(36),password_confirmation:'é'.repeat(36)}),{});
  assert.ok(validateUser({...input,password:credential+'\n',password_confirmation:credential+'\n'}).password);
  assert.ok(validateUser({...input,password:' '.repeat(14),password_confirmation:' '.repeat(14)}).password);
  assert.ok(validateUser({...input,password:'x'.repeat(13),password_confirmation:'x'.repeat(13)}).password);
});
test('server DTO cannot carry password/hash, invalid role, extra user fields, or duplicate list entries',()=>{
  assert.equal(isUserRecord(example),true);
  assert.equal(isUserRecord({...example,email:'LegacyUser@Example.invalid'}),true);
  assert.equal(isUserDirectory({...directory,items:[{...example,email:'LegacyUser@Example.invalid'}]}),true);
  assert.equal(isUserRecord({...example,password:'server-must-not-expose'}),false);
  assert.equal(isUserRecord({...example,password_hash:'unexpected-field'}),false);
  assert.equal(isUserRecord({...example,role:'administrator'}),false);
  assert.equal(isUserDirectory(directory),true);
  assert.equal(isUserDirectory({...directory,capabilities:{can_create:false}}),false);
  assert.equal(isUserDirectory({...directory,items:[example,example],total:2}),false);
  assert.equal(isUserDirectory({...directory,items:[{...example,token:'unexpected-field'}]}),false);
});
test('private list/create transport, fixed error copy and ambiguous results never auto-retry',async()=>{
  const priorFetch=globalThis.fetch,priorDocument=globalThis.document;
  try{
    globalThis.document={querySelector:()=>({content:'synthetic-csrf-fixture'})};
    let calls=0;
    globalThis.fetch=async(href,opts)=>{
      calls++;
      assert.equal(opts.credentials,'same-origin');assert.equal(opts.cache,'no-store');
      if(opts.method==='POST'){
        assert.equal(href,'/api/v1/users');assert.equal(opts.headers['X-CSRF-TOKEN'],'synthetic-csrf-fixture');
        assert.deepEqual(JSON.parse(opts.body),{...input,name:example.name,email:example.email});
        return response(example,201);
      }
      assert.equal(new URL(href,'https://example.invalid').pathname,'/api/v1/users');
      assert.ok(href.includes('per_page=25'));
      return response(directory);
    };
    assert.deepEqual(await readUsers(INITIAL_USER_QUERY),directory);
    assert.deepEqual(await createUser(input),example);
    assert.equal(calls,2);
    globalThis.fetch=async()=>response({message:credential,errors:{password:[credential],email:[credential]}},422);
    await assert.rejects(()=>createUser(input),e=>e instanceof UsersApiError&&e.status===422&&!e.uncertain&&
      !JSON.stringify(e.fieldErrors).includes(credential)&&!!e.fieldErrors.email&&!!e.fieldErrors.password);
    globalThis.fetch=async()=>response({message:credential},403);
    await assert.rejects(()=>createUser(input),e=>e instanceof UsersApiError&&e.status===403&&!e.message.includes(credential));
    let attempts=0;
    globalThis.fetch=async()=>{attempts++;return response({...example,layout_edit:true},201);};
    await assert.rejects(()=>createUser(input),e=>e instanceof UsersApiError&&e.uncertain);
    assert.equal(attempts,1);
    globalThis.fetch=async()=>{attempts++;throw new Error('network');};
    await assert.rejects(()=>createUser(input),e=>e instanceof UsersApiError&&e.uncertain);
    assert.equal(attempts,2);
  }finally{globalThis.fetch=priorFetch;globalThis.document=priorDocument;}
});
