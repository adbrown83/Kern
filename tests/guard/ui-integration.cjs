#!/usr/bin/env node
/** Actual Frame+Quill editor -> Laravel/PostgreSQL -> Press static origin.
 * Run in SAME process/network namespace as fresh disposable local servers.
 * This does not mock persistence, directly mutate editor internals, or publish externally.
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
function origin(value){const u=new URL(value);assert(['http:','https:'].includes(u.protocol));assert(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert(!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash);return u.origin;}
const env=process.env;
const paragraph='A standalone Gutenberg editor can save and reopen nested content.';
const heading='Kern fixture';
const marker=' Guard integrated browser edit!';
const privateMarker=' GUARD_UNPUBLISHED_ONLY';
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/manifest.json'),'utf8'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{
  assert.equal(env.GUARD_DISPOSABLE,'1','Only fresh disposable seeded app allowed');
  const admin=origin(env.GUARD_ADMIN_ORIGIN);
  const publicOrigin=origin(env.GUARD_STATIC_ORIGIN);
  assert.notEqual(admin,publicOrigin);
  const id=env.GUARD_PAGE_UUID||'11111111-1111-4111-8111-111111111111';
  assert(/^[a-f0-9-]{36}$/i.test(id));
  assert(env.GUARD_EDITOR_PATH,'Set actual integrated editor route GUARD_EDITOR_PATH (may contain {pageId})');
  const pathname=env.GUARD_EDITOR_PATH.replace('{pageId}',id);
  assert(pathname.startsWith('/')&&!pathname.startsWith('//')&&!pathname.includes('\\'));
  const editorUrl=admin+pathname;
  const api=`${admin}/api/v1/pages/${id}`;
  const publicPath=env.GUARD_PUBLIC_PATH||'/';
  assert(publicPath.startsWith('/')&&!publicPath.startsWith('//'));
  const publicUrl=publicOrigin+publicPath;
  assert(env.GUARD_EDITOR_PASSWORD&&env.GUARD_PUBLISHER_PASSWORD,'Use only runtime fixture passwords');
  const {chromium}=require('playwright');
  const browser=await chromium.launch({headless:true,...(env.GUARD_CHROMIUM_PATH?{executablePath:env.GUARD_CHROMIUM_PATH}:{})});
  const contexts=[];const errors=[];const forbidden=[];const badBlocks=[];
  async function ctx(){
    const c=await browser.newContext({viewport:{width:1100,height:800}});contexts.push(c);
    await c.route('**/*',async route=>{const u=new URL(route.request().url());if(['blob:','data:','about:'].includes(u.protocol)||[admin,publicOrigin].includes(u.origin)){await route.continue()}else{forbidden.push(u.origin);await route.abort()}});
    return c;
  }
  async function login(email,password){
    const c=await ctx(), page=await c.newPage();
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',m=>{if(/invalid block|block validation failed|unexpected or invalid content/i.test(m.text()))badBlocks.push(m.text())});
    await page.goto(admin+'/login',{waitUntil:'domcontentloaded'});
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill(password);
    await page.locator('form').filter({has:page.locator('input[name=password]')}).locator('button[type=submit],input[type=submit],button:not([type])').first().click();
    await page.waitForURL(u=>u.pathname!='/login',{timeout:10000});
    await page.goto(editorUrl,{waitUntil:'domcontentloaded'});
    const canvas=page.frameLocator('iframe[name=editor-canvas]');
    await canvas.getByText(heading,{exact:true}).waitFor({timeout:60000});
    return {c,page,canvas,save:page.getByRole('button',{name:'Save draft',exact:true}),publish:page.getByRole('button',{name:'Publish',exact:true}),status:page.locator('.kern-admin-status [role=status]')};
  }
  async function read(c){const response=await c.request.get(api,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(response.status(),200);assert((response.headers()['cache-control']||'').includes('no-store'));return response.json()}
  async function edit(s,oldText,append){
    const para=s.canvas.locator('p[contenteditable=true]').filter({hasText:oldText});await para.waitFor();await para.click();await s.page.keyboard.press('End');await s.page.keyboard.type(append);
    const pending=s.page.waitForResponse(r=>r.url()===api+'/revisions'&&r.request().method()==='POST',{timeout:20000});
    // Immediately after final keystroke, exercise real Save to catch stale UI state.
    await s.save.click({timeout:10000});const r=await pending;assert.equal(r.status(),201);
    const request=r.request().postDataJSON();assert(request.body.includes(append),'input lost before real persist');
    const data=await read(s.c);assert(request.body===data.draft.body,'stored body differs from actual editor save');assert(data.draft.body.includes(append));assert(data.draft.body.includes(manifest.asset.public_url));assert(data.draft.body.includes('<!-- wp:group'));
    console.log('PASS real contenteditable edit and exact canonical POST/GET round trip');return data;
  }
  async function publicGet(c){const response=await c.request.get(publicUrl,{maxRedirects:0});assert.equal(response.status(),200);return response.body()}
  try{
    const contributor=await login(env.GUARD_EDITOR_EMAIL||'editor@kern.test',env.GUARD_EDITOR_PASSWORD);
    const before=await read(contributor.c);assert.equal(before.capabilities.can_publish,false);assert(before.draft.body.includes(paragraph));assert(!before.draft.body.includes(marker));
    if(await contributor.publish.count())assert(await contributor.publish.isDisabled(),'contributor must have no enabled publish control');
    const draft=await edit(contributor,paragraph,marker);assert.notEqual(draft.draft.id,before.draft.id);assert.equal(draft.published_revision_id,before.published_revision_id);
    const fresh=await login(env.GUARD_EDITOR_EMAIL||'editor@kern.test',env.GUARD_EDITOR_PASSWORD);
    assert.equal((await read(fresh.c)).draft.body,draft.draft.body);
    await fresh.canvas.locator('p[contenteditable=true]').filter({hasText:marker.trim()}).waitFor();console.log('PASS genuine fresh browser session reopens valid saved Gutenberg edit');
    const publisher=await login(env.GUARD_PUBLISHER_EMAIL||'publisher@kern.test',env.GUARD_PUBLISHER_PASSWORD);
    assert.equal((await read(publisher.c)).capabilities.can_publish,true);
    await publisher.canvas.locator('p[contenteditable=true]').filter({hasText:marker.trim()}).waitFor();
    const pending=publisher.page.waitForResponse(r=>r.url()===api+'/publish'&&r.request().method()==='POST',{timeout:20000});
    await publisher.publish.click({timeout:10000});const result=await pending;assert([200,201,202].includes(result.status()));const publishInput=result.request().postDataJSON();assert.equal(publishInput.revision_id,draft.draft.id);assert(publishInput.request_id);
    for(let i=0;i<40;i++){const state=await read(publisher.c);if(state.published_revision_id===draft.draft.id)break;await new Promise(r=>setTimeout(r,500))}
    const live=await read(publisher.c);assert.equal(live.published_revision_id,draft.draft.id);console.log('PASS UI publishes exact saved revision through real authorized API');
    const visitor=await ctx();const publicHTML=await publicGet(visitor);assert(publicHTML.toString().includes(marker));assert(!publicHTML.toString().includes('<!-- wp:'));
    const p=await visitor.newPage();await p.goto(publicUrl,{waitUntil:'load'});assert.equal((await p.locator('.wp-block-group h2').textContent()).trim(),heading);assert((await p.locator('.wp-block-group p').textContent()).includes(marker));const img=p.locator('.wp-block-group figure img');assert.equal(await img.getAttribute('alt'),manifest.asset.alt);assert(await img.evaluate(i=>i.complete&&i.naturalWidth===64));
    const image=await visitor.request.get(publicOrigin+manifest.asset.public_url);assert.equal(image.status(),200);assert.equal(sha(await image.body()),manifest.asset.sha256);console.log('PASS public static document and exact synthetic PNG render independently');
    if(env.GUARD_SCREENSHOT_DIR){
      assert(path.isAbsolute(env.GUARD_SCREENSHOT_DIR),'Screenshot output must be an explicit absolute private test-run directory');
      await publisher.page.screenshot({path:path.join(env.GUARD_SCREENSHOT_DIR,'kern-admin-demo.png'),animations:'disabled'});
      await p.screenshot({path:path.join(env.GUARD_SCREENSHOT_DIR,'kern-public-demo.png'),animations:'disabled'});
      console.log('Saved private synthetic-content demo screenshots after confirmed publication');
    }
    const newer=await login(env.GUARD_EDITOR_EMAIL||'editor@kern.test',env.GUARD_EDITOR_PASSWORD);const privateDraft=await edit(newer,marker.trim(),privateMarker);assert.equal(privateDraft.published_revision_id,draft.draft.id);const stillPublic=await publicGet(visitor);assert.equal(sha(stillPublic),sha(publicHTML));assert(!stillPublic.toString().includes(privateMarker));console.log('PASS distinct new draft cannot alter anonymous published bytes');
    await newer.page.setViewportSize({width:390,height:844});assert(await newer.page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'mobile shell horizontal overflow');
    assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);assert.deepEqual(badBlocks,[]);console.log('PASS no page errors/invalid-block warnings/nonlocal requests during real integrated flow');
    console.log('UNVERIFIED controlled publish fault, stale worker, database/app stop-outage, full accessibility. Run separate integration and operations tests.');
  }finally{for(const context of contexts)await context.close().catch(()=>{});await browser.close()}
})().catch(e=>{console.error('GUARD INTEGRATION NOT PASSED:',e.message);process.exitCode=1});
