import test from 'node:test';
import assert from 'node:assert/strict';
import {isProfile,validatePasswordChange,readProfile,changePassword,ProfileApiError} from './profile.ts';
const account={id:7,name:'Synthetic owner',email:'LegacyOwner@example.invalid',role:'viewer',layout_edit:false};
// Synthetic test inputs only, never real credentials.
const input={current_password:'legacy',password:' fixture new passphrase ',password_confirmation:' fixture new passphrase '};
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
test('exact own profile omits secrets, accepts legacy mixed-case email and role',()=>{
  assert.equal(isProfile(account),true);
  assert.equal(isProfile({...account,role:'administrator'}),false);
  assert.equal(isProfile({...account,password_hash:'unexpected'}),false);
  assert.equal(isProfile({...account,token:'unexpected'}),false);
});
test('own password change accepts a legacy short current password and does not trim new bytes',()=>{
  assert.deepEqual(validatePasswordChange(input),{});
  assert.ok(validatePasswordChange({...input,current_password:'é'.repeat(513)}).current_password);
  assert.ok(validatePasswordChange({...input,password_confirmation:input.password.trim()}).password_confirmation);
  assert.ok(validatePasswordChange({...input,password:' '.repeat(14),password_confirmation:' '.repeat(14)}).password);
  assert.ok(validatePasswordChange({...input,password:'é'.repeat(37),password_confirmation:'é'.repeat(37)}).password);
  assert.ok(validatePasswordChange({...input,current_password:input.password}).password);
  assert.deepEqual(validatePasswordChange({...input,password:'é'.repeat(36),password_confirmation:'é'.repeat(36)}),{});
});
test('exact same-origin profile/credential contract, no account ID mutation, safe errors and no retries',async()=>{
  const priorFetch=globalThis.fetch,priorDocument=globalThis.document;
  try{
    globalThis.document={querySelector:()=>({content:'synthetic-csrf-only'})};
    let attempts=0;
    globalThis.fetch=async(href,options)=>{
      attempts++;assert.equal(options.cache,'no-store');assert.equal(options.credentials,'same-origin');
      if(options.method==='POST'){
        assert.equal(href,'/api/v1/profile/password');assert.equal(options.headers['X-CSRF-TOKEN'],'synthetic-csrf-only');
        assert.deepEqual(JSON.parse(options.body),input);
        return response({message:'Password changed. Sign in again.',redirect:'/login'});
      }
      assert.equal(href,'/api/v1/profile');return response(account);
    };
    assert.deepEqual(await readProfile(),account);
    await changePassword(input);assert.equal(attempts,2);
    globalThis.fetch=async()=>response({errors:{current_password:[input.current_password],password:[input.password]},message:input.password},422);
    await assert.rejects(()=>changePassword(input),e=>e instanceof ProfileApiError&&e.status===422&&!!e.fieldErrors.current_password&&!JSON.stringify(e.fieldErrors).includes(input.password)&&!e.message.includes(input.password));
    globalThis.fetch=async()=>response({},429);
    await assert.rejects(()=>changePassword(input),e=>e instanceof ProfileApiError&&e.status===429&&!e.uncertain);
    globalThis.fetch=async()=>response({},503);
    await assert.rejects(()=>changePassword(input),e=>e instanceof ProfileApiError&&e.status===503&&!e.uncertain);
    globalThis.fetch=async()=>{attempts++;return response({message:'Password changed. Sign in again.',redirect:'https://example.invalid'});};
    await assert.rejects(()=>changePassword(input),e=>e instanceof ProfileApiError&&e.uncertain);assert.equal(attempts,3);
    globalThis.fetch=async()=>{attempts++;throw Error('network')};
    await assert.rejects(()=>changePassword(input),e=>e instanceof ProfileApiError&&e.uncertain);assert.equal(attempts,4);
  }finally{globalThis.fetch=priorFetch;globalThis.document=priorDocument;}
});
