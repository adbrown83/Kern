#!/usr/bin/env node
/** Guard Phase 1 API/session/CSRF/validation regression runner.
 * Real HTTP against a disposable local Laravel app. No default test-mode
 * middleware bypass, no external hosts, no production. Run only with seeded data.
 * See ACCEPTANCE.md for required UI/DB/publisher checks outside this runner.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const opts = process.env;
function localOrigin(name, value, optional=false) {
  if (!value && optional) return null;
  if (!value) throw Error(`Required ${name}`);
  const u = new URL(value);
  if (!['http:', 'https:'].includes(u.protocol) || !['127.0.0.1','localhost','[::1]'].includes(u.hostname) || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw Error(`${name} must be a disposable loopback origin only`);
  return u.origin;
}
function localPath(value, fallback) {
  const result = value || fallback;
  if (!result.startsWith('/') || result.startsWith('//') || result.includes('\\') || /[\r\n]/.test(result)) throw Error('Path must be local');
  return result;
}
const UUID = '11111111-1111-4111-8111-111111111111';
const invalidUUID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const digest = b => crypto.createHash('sha256').update(b).digest('hex');
const heading = 'Kern fixture';
const paragraph = 'A standalone Gutenberg editor can save and reopen nested content.';
const fixtureRoot = path.resolve(__dirname, 'fixtures');
let checks = {passed:0, failed:0, skipped:0};
function pass(label) { checks.passed++; console.log(`PASS ${label}`); }
function skip(label) { checks.skipped++; console.log(`UNVERIFIED ${label}`); }
function check(label, fn) {
  try { fn(); pass(label); }
  catch (e) { checks.failed++; console.error(`FAIL ${label}: ${e.message}`); throw e; }
}
function expectStatus(label, response, accepted) {
  check(label,()=>assert(accepted.includes(response.status()),`expected HTTP ${accepted.join('/')} got ${response.status()}`));
}
async function main(){
  if(opts.GUARD_DISPOSABLE !== '1') throw Error('Refusing writes: set GUARD_DISPOSABLE=1 only for fresh disposable seeded app');
  const admin=localOrigin('GUARD_ADMIN_ORIGIN',opts.GUARD_ADMIN_ORIGIN);
  const pub=localOrigin('GUARD_STATIC_ORIGIN',opts.GUARD_STATIC_ORIGIN,true);
  if(pub===admin) throw Error('GUARD_STATIC_ORIGIN must differ from admin origin for static delivery verification');
  const id=opts.GUARD_PAGE_UUID || UUID;
  if(!/^[a-f0-9-]{36}$/i.test(id)) throw Error('GUARD_PAGE_UUID must be a UUID');
  const publicPath=localPath(opts.GUARD_PUBLIC_PATH,'/');
  const api=`${admin}/api/v1/pages/${id}`;
  const email=opts.GUARD_EDITOR_EMAIL || 'editor@kern.test';
  const password=opts.GUARD_EDITOR_PASSWORD;
  if(!password) throw Error('GUARD_EDITOR_PASSWORD must be supplied at runtime; do not commit test passwords');
  const manifest=JSON.parse(fs.readFileSync(path.join(fixtureRoot,'manifest.json'),'utf8'));
  const canonical=fs.readFileSync(path.join(fixtureRoot,manifest.canonical.path),'utf8');
  assert.equal(digest(Buffer.from(canonical)),manifest.canonical.sha256,'fixture SHA mismatch');
  assert(canonical.includes(heading)&&canonical.includes(paragraph),'not actual agreed fixture');
  const { chromium }=require('playwright');
  const browser=await chromium.launch({headless:true, ...(opts.GUARD_CHROMIUM_PATH?{executablePath:opts.GUARD_CHROMIUM_PATH}:{})});
  const jsonHeaders={accept:'application/json'};
  const reqOpts={headers:jsonHeaders,failOnStatusCode:false,maxRedirects:0};
  const contexts=[];
  async function newContext(){const c=await browser.newContext();contexts.push(c);return c;}
  async function readPage(c){
    const r=await c.request.get(api,reqOpts);expectStatus('authenticated GET',r,[200]);
    check('draft API response is non-cacheable',()=>assert((r.headers()['cache-control']||'').includes('no-store')));
    const data=await r.json();assert.equal(data.id,id);assert(data.draft?.id);assert.equal(typeof data.draft.body,'string');assert.equal(data.draft.contract_version,1);assert('published_revision_id' in data);return data;
  }
  async function csrf(c,p){
    const token=await p.locator('meta[name="csrf-token"]').first().getAttribute('content',{timeout:600}).catch(()=>null);
    if(token) return {'x-csrf-token':token};
    const hidden=await p.locator('input[name="_token"]').first().getAttribute('value',{timeout:600}).catch(()=>null);
    if(hidden) return {'x-csrf-token':hidden};
    const cookie=(await c.cookies(admin)).find(x=>x.name==='XSRF-TOKEN');
    if(cookie) return {'x-xsrf-token':decodeURIComponent(cookie.value)};
    throw Error('No actual session CSRF token found in current admin page/cookie');
  }
  async function login(user,passw){
    const c=await newContext();const p=await c.newPage();
    await p.goto(`${admin}/login`,{waitUntil:'domcontentloaded'});
    const preLoginCookies=await c.cookies(admin);
    await p.locator('input[name="email"]').fill(user);
    await p.locator('input[name="password"]').fill(passw);
    await p.locator('form').filter({has:p.locator('input[name="password"]')}).locator('button[type="submit"],input[type="submit"],button:not([type])').first().click();
    // GitHub/browser credentials are not used. Only the seeded local account.
    await p.waitForURL(url=>url.pathname!='/login',{timeout:10000});
    const t=await csrf(c,p);
    const oldSession=await newContext();await oldSession.addCookies(preLoginCookies);
    expectStatus('pre-login session cannot read authenticated draft',await oldSession.request.get(api,reqOpts),[401,403]);
    return {c,p,t};
  }
  async function postRevision(c,body,token={}){return c.request.post(`${api}/revisions`,{...reqOpts,headers:{...jsonHeaders,...token},data:body});}
  const makeBody=(draftId,body=canonical,version=1)=>({title:heading,body,contract_version:version,base_revision_id:draftId});
  async function publicSnapshot(c, label){
    if(!pub){skip(label+' (no dedicated static origin)');return null;}
    const r=await c.request.get(`${pub}${publicPath}`,reqOpts);
    expectStatus(label,r,[200]);
    const type=r.headers()['content-type']||'';
    check(label+' html content-type',()=>assert(type.includes('text/html')));
    return digest(await r.body());
  }
  try {
    const anon=await newContext();
    const anonymousRead=await anon.request.get(api,reqOpts);
    expectStatus('anonymous cannot read draft',anonymousRead,[401,403]);
    // A valid anonymous-session token must still not authorize a revision.
    const lp=await anon.newPage();await lp.goto(`${admin}/login`,{waitUntil:'domcontentloaded'});
    const anonToken=await csrf(anon,lp);
    const attempted=await postRevision(anon,makeBody(invalidUUID),anonToken);
    expectStatus('anonymous valid CSRF cannot save',attempted,[401,403]);
    const {c,p,t}=await login(email,password);
    const before=await readPage(c);
    const originalPublished=before.published_revision_id;
    let expectedPublished=originalPublished;
    let publicBefore=pub && originalPublished ? await publicSnapshot(anon,'public release before edits') : null;
    check('contributor capability contract',()=>{assert.equal(before.capabilities?.can_edit,true);assert.equal(before.capabilities?.can_publish,false);assert('latest_publication' in before)});
    const missingCsrf=await postRevision(c,makeBody(before.draft.id));
    expectStatus('authenticated POST without CSRF fails',missingCsrf,[419,403]);
    const wrongCsrf=await postRevision(c,makeBody(before.draft.id),{'x-csrf-token':'guard-inert-invalid'});
    expectStatus('authenticated POST with wrong CSRF fails',wrongCsrf,[419,403]);
    const afterCsrf=await readPage(c);
    check('CSRF rejects without changing draft',()=>assert.deepEqual(afterCsrf.draft,before.draft));
    const savedResponse=await postRevision(c,makeBody(before.draft.id),t);
    expectStatus('canonical revision save',savedResponse,[201]);
    const saved=await savedResponse.json();
    check('save yields new immutable revision identity',()=>{
      assert.notEqual(saved.draft.id,before.draft.id);assert.equal(saved.draft.body,canonical);assert.equal(saved.draft.contract_version,1);assert.equal(saved.published_revision_id,originalPublished);
    });
    const stale=await postRevision(c,makeBody(before.draft.id),t);
    expectStatus('stale draft conflict',stale,[409]);
    const current=await readPage(c);
    check('stale update leaves saved revision',()=>assert.deepEqual(current.draft,saved.draft));
    const newSession=await login(email,password);
    const reopened=await readPage(newSession.c);
    check('fresh browser session reads exact canonical bytes',()=>assert.equal(reopened.draft.body,canonical));
    const logout=await newSession.c.request.post(`${admin}/logout`,{...reqOpts,headers:{...jsonHeaders,...newSession.t},data:{}});
    expectStatus('actual session logout',logout,[200,204,302,303]);
    expectStatus('logged-out session draft denied',await newSession.c.request.get(api,reqOpts),[401,403]);
    const checksToRun=manifest.reject.map(entry=>({id:entry.id,body:fs.readFileSync(path.join(fixtureRoot,entry.path),'utf8'),version:1,expect:entry.expected_status,sha:entry.sha256}));
    checksToRun.push({id:'unsupported-contract',body:canonical,version:9999,expect:422},{id:'body-not-string',body:{fixture:'not-html'},version:1,expect:422});
    for(const fixture of checksToRun){
      if(fixture.sha) assert.equal(digest(Buffer.from(fixture.body)),fixture.sha);
      const denied=await postRevision(c,makeBody(saved.draft.id,fixture.body,fixture.version),t);
      expectStatus(`reject ${fixture.id}`,denied,[fixture.expect]);
      const validationError=await denied.json();
      check(`reject ${fixture.id} actionable and no debug trace`,()=>{assert(validationError.message||validationError.errors||validationError.error);assert(!['trace','exception','file','line'].some(key=>key in validationError))});
      const still=await readPage(c);
      check(`rejected ${fixture.id} leaves draft/published unchanged`,()=>{assert.deepEqual(still.draft,saved.draft);assert.equal(still.published_revision_id,originalPublished);});
    }
    if(opts.GUARD_ENABLE_PREVIEW==='1') {
      const preview=`${api}/revisions/${saved.draft.id}/preview`;
      expectStatus('anonymous denied authorized preview',await anon.request.get(preview,reqOpts),[401,403]);
      const response=await c.request.get(preview,reqOpts);
      expectStatus('authenticated renderer preview',response,[200]);
      const previewHtml=await response.text();
      check('preview HTML is private and non-cacheable',()=>{
        assert((response.headers()['cache-control']||'').includes('no-store'));
        assert(previewHtml.includes(heading)&&previewHtml.includes(paragraph));
        assert(!previewHtml.includes('<!-- wp:'));
      });
    } else skip('authenticated non-cacheable renderer preview (not enabled)');
    if(opts.GUARD_ENABLE_PUBLISH==='1') {
      const publishUrl=`${api}/publish`;
      const input={revision_id:saved.draft.id,request_id:crypto.randomUUID()};
      const deniedPublish=await c.request.post(publishUrl,{...reqOpts,headers:{...jsonHeaders,...t},data:input});
      expectStatus('contributor cannot publish',deniedPublish,[403]);
      assert(opts.GUARD_PUBLISHER_PASSWORD,'GUARD_PUBLISHER_PASSWORD required');
      const publisher=await login(opts.GUARD_PUBLISHER_EMAIL||'publisher@kern.test',opts.GUARD_PUBLISHER_PASSWORD);
      const publisherState=await readPage(publisher.c);
      check('publisher capability contract',()=>assert.equal(publisherState.capabilities?.can_publish,true));
      const authorized=await publisher.c.request.post(publishUrl,{...reqOpts,headers:{...jsonHeaders,...publisher.t},data:input});
      expectStatus('authorized canonical publication accepted',authorized,[200,201,202]);
      let publication=await authorized.json();
      for(let i=0;publication.status==='pending'&&i<30;i++){
        await new Promise(r=>setTimeout(r,500));
        const r=await publisher.c.request.get(`${api}/publications/${input.request_id}`,reqOpts);
        expectStatus('retrieve pending publication status',r,[200]);publication=await r.json();
      }
      check('canonical release published',()=>{assert.equal(publication.request_id,input.request_id);assert.equal(publication.revision_id,saved.draft.id);assert.equal(publication.status,'published');assert(publication.release_id)});
      expectedPublished=saved.draft.id;
      const updated=await readPage(publisher.c);
      check('published pointer changes only on successful release',()=>assert.equal(updated.published_revision_id,expectedPublished));
      const replay=await publisher.c.request.post(publishUrl,{...reqOpts,headers:{...jsonHeaders,...publisher.t},data:input});
      expectStatus('identical publication request replay is idempotent',replay,[200,201,202]);
      const replayData=await replay.json();
      check('same request cannot activate duplicate release',()=>{assert.equal(replayData.request_id,input.request_id);assert.equal(replayData.release_id,publication.release_id)});
      if(pub){
        publicBefore=await publicSnapshot(anon,'canonical release from separate static origin');
        const p=await anon.newPage();await p.goto(`${pub}${publicPath}`,{waitUntil:'load'});
        const group=p.locator('.wp-block-group').first();
        const groupCount=await group.count();
        assert.equal(groupCount,1,'expected public group container');
        assert.equal((await group.locator('h2').first().textContent()).trim(),heading);
        assert.equal((await group.locator('p').first().textContent()).trim(),paragraph);
        const image=group.locator('figure img').first();
        assert.equal(await image.getAttribute('alt'),manifest.asset.alt);
        assert.equal(await image.getAttribute('src'),manifest.asset.public_url);
        assert(await image.evaluate(i=>i.complete&&i.naturalWidth>0),'fixture image failed to load');
        pass('public semantic heading/paragraph/image nested within group; image loaded');
        const imageRes=await anon.request.get(`${pub}${manifest.asset.public_url}`,reqOpts);
        expectStatus('fixture image asset served',imageRes,[200]);
        const imageBody=await imageRes.body();
        check('public exact synthetic image bytes and MIME',()=>{assert.equal(digest(imageBody),manifest.asset.sha256);assert((imageRes.headers()['content-type']||'').includes('image/png'))});
        const raw=await anon.request.get(`${pub}${publicPath}`,reqOpts);
        const rawHtml=await raw.text();
        check('public raw HTML excludes block comments',()=>assert(!rawHtml.includes('<!-- wp:')));
      }else skip('separate public static origin not configured for published HTML verification');
    }else skip('contributor/publisher authorization and publication activation (not enabled)');
    const draftMarker='KERN GUARD DRAFT ONLY';
    const changedBody=canonical.replace(paragraph,draftMarker);
    const d=await postRevision(c,makeBody(saved.draft.id,changedBody),t);
    expectStatus('save distinct unpublished revision',d,[201]);
    const changed=await d.json();
    check('draft-only revision stays unpublished',()=>{assert.notEqual(changed.draft.id,saved.draft.id);assert.equal(changed.draft.body,changedBody);assert.equal(changed.published_revision_id,expectedPublished);});
    if(pub&&publicBefore){
      const publicAfter=await publicSnapshot(anon,'public release after edits');
      check('draft changes do not alter anonymous static release',()=>assert.equal(publicAfter,publicBefore));
      const publicRes=await anon.request.get(`${pub}${publicPath}`,reqOpts);
      const publicText=await publicRes.text();
      check('unpublished marker absent in served HTML',()=>assert(!publicText.includes(draftMarker)));
      // Static origin must not serve protected API/login (404/403, not catch-all 200).
      const apiAtPublic=await anon.request.get(`${pub}/api/v1/pages/${id}`,reqOpts);
      expectStatus('static public origin does not expose draft API',apiAtPublic,[403,404]);
    }else skip('draft leakage through static HTML (no established static release)');
    if(opts.GUARD_DENIED_EMAIL&&opts.GUARD_DENIED_PASSWORD){
      const deniedSession=await login(opts.GUARD_DENIED_EMAIL,opts.GUARD_DENIED_PASSWORD);
      expectStatus('authenticated principal without page access cannot read',await deniedSession.c.request.get(api,reqOpts),[403,404]);
      expectStatus('authenticated principal without page access cannot save',await postRevision(deniedSession.c,makeBody(changed.draft.id),deniedSession.t),[403,404]);
    }else skip('authenticated non-editor page authorization (second seeded principal not configured)');
    skip('immutable historical revision DB rows; run dedicated SQL-backed feature test');
    skip('real editor invalid-block/reload/keyboard verification; run separate UI suite');
    skip('publish race, failed publish recovery, and static delivery during DB outage; run Press integration suite');
  } finally {for(const c of contexts) await c.close().catch(()=>{});await browser.close();console.log('GUARD HTTP SUMMARY',JSON.stringify(checks));}
}
main().catch(e=>{console.error('GUARD NOT PASSED:',e.message);process.exitCode=1;});
