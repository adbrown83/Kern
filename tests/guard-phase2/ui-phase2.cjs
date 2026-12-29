#!/usr/bin/env node
/** Guard independent Phase 2A UI acceptance. Actual Laravel/PostgreSQL plus
 * Frame/Quill and Press static origin only; no mocked API or remote requests.
 * Run in SAME server process/network namespace against fresh synthetic seed.
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const {performance}=require('node:perf_hooks');
const env=process.env;const root=path.join(__dirname,'fixtures');
const demo=JSON.parse(fs.readFileSync(path.join(root,'demo-routes.json'),'utf8'));
const expandedManifest=JSON.parse(fs.readFileSync(path.join(root,'expanded','manifest.json'),'utf8'));
const originalFixture=fs.readFileSync(path.join(root,'expanded','all-blocks.html'),'utf8');
const noncanonical=fs.readFileSync(path.join(root,'expanded','noncanonical-whitespace.html'),'utf8');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const local=(value)=>{const u=new URL(value);assert(['http:','https:'].includes(u.protocol)&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash,'Require disposable loopback origin');return u.origin};
const UI_SERVICE='/services/guard-ui-created';const UI_STAFF='/staff/guard-ui-person';
let count=0,gaps=0;
const pass=label=>{count++;console.log('PASS '+label)};
const gap=label=>{gaps++;console.log('UNVERIFIED '+label)};
const checked=(label,condition)=>{assert(condition,label);pass(label)};
(async()=>{
  assert.equal(env.GUARD_DISPOSABLE,'1','Refusing mutation without explicit fresh disposable seed');
  const admin=local(env.GUARD_ADMIN_ORIGIN),pub=local(env.GUARD_STATIC_ORIGIN);assert.notEqual(admin,pub);
  assert(env.GUARD_EDITOR_PASSWORD&&env.GUARD_PUBLISHER_PASSWORD,'Runtime-only fixture credentials required');
  const editorEmail=env.GUARD_EDITOR_EMAIL||'editor@kern.test',publisherEmail=env.GUARD_PUBLISHER_EMAIL||'publisher@kern.test';
  const canonicalOrigin=(env.GUARD_CANONICAL_ORIGIN||demo.site_origin).replace(/\/$/,'');
  assert.equal(sha(Buffer.from(originalFixture)),expandedManifest.positive[0].sha256);assert.equal(sha(Buffer.from(noncanonical)),expandedManifest.canonical_recovery.sha256);
  const {launchBrowser}=require('../browser-tools/launch.cjs');const browser=await launchBrowser();
  const contexts=[];const errors=[],external=[],invalid=[];const measurements={local_fixture_only:true,viewport:'1100x840, then 390x844',browser:browser.version(),editor_ready_ms:[],publication_ms:[],public_navigation:[]};
  async function ctx(){
    const c=await browser.newContext({viewport:{width:1100,height:840}});contexts.push(c);
    await c.route('**/*',async route=>{const u=new URL(route.request().url());if(['blob:','data:','about:'].includes(u.protocol)||[admin,pub].includes(u.origin))return route.continue();external.push(u.origin);return route.abort()});
    return c;
  }
  function watch(page,allowInvalid=false){page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(!allowInvalid&&/invalid block|block validation failed|unexpected or invalid content/i.test(m.text()))invalid.push(m.text())});}
  async function login(email,password){
    const c=await ctx(),page=await c.newPage();watch(page);await page.goto(admin+'/login',{waitUntil:'domcontentloaded'});
    await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(u=>u.pathname!='/login',{timeout:10000});
    return {c,page};
  }
  async function api(c,pathname){const r=await c.request.get(admin+pathname,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(r.status(),200,pathname);assert((r.headers()['cache-control']||'').includes('no-store'));return r.json()}
  async function detail(c,id){return api(c,`/api/v1/content/${id}`)}
  async function directory(c){return api(c,'/api/v1/content')}
  async function csrf(s){const token=await s.page.locator('meta[name=csrf-token]').getAttribute('content');assert(token);return {'x-csrf-token':token,accept:'application/json'}}
  async function renderEditor(s,id,type){const start=performance.now();await s.page.goto(`${admin}/admin/content/${id}`,{waitUntil:'domcontentloaded'});await s.page.getByRole('heading',{name:'Edit '+type,exact:true}).waitFor({timeout:60000});await s.page.frameLocator('iframe[name=editor-canvas]').locator('p[contenteditable=true]').first().waitFor({timeout:60000});measurements.editor_ready_ms.push(Math.round(performance.now()-start));return {canvas:s.page.frameLocator('iframe[name=editor-canvas]'),save:s.page.getByRole('button',{name:'Save draft',exact:true}),publish:s.page.getByRole('button',{name:'Publish',exact:true}),status:s.page.locator('.kern-admin-status [role=status]')};}
  async function saveUI(s,id){const response=s.page.waitForResponse(r=>r.url()===`${admin}/api/v1/content/${id}/revisions`&&r.request().method()==='POST',{timeout:20000});await s.page.getByRole('button',{name:'Save draft',exact:true}).click({timeout:10000});const r=await response;assert.equal(r.status(),201);const sent=r.request().postDataJSON();const d=await detail(s.c,id);checked('actual UI POST/GET exact body, field and path',sent.body===d.draft.body&&sent.path===d.path&&JSON.stringify(sent.fields)===JSON.stringify(d.fields));return d;}
  async function createUI(s,type,buttonLabel,title,pathname,fieldLabel,fieldVal,marker){
    await s.page.goto(`${admin}/admin?type=${type}`);await s.page.getByRole('button',{name:buttonLabel,exact:true}).waitFor({timeout:60000});await s.page.getByRole('button',{name:buttonLabel,exact:true}).click();
    await s.page.getByLabel('Title',{exact:true}).fill(title);await s.page.getByLabel('Path',{exact:true}).fill(pathname);await s.page.getByLabel(fieldLabel,{exact:true}).fill(fieldVal);
    const waiting=s.page.waitForResponse(r=>r.url()===admin+'/api/v1/content'&&r.request().method()==='POST',{timeout:20000});
    const sentRequest=s.page.waitForRequest(r=>r.url()===admin+'/api/v1/content'&&r.method()==='POST',{timeout:20000});
    await s.page.getByRole('button',{name:'Create draft',exact:true}).click();const response=await waiting;assert.equal(response.status(),201);const sent=(await sentRequest).postDataJSON();
    // Navigation can discard Chromium's POST response body; use the actual
    // created route UUID and authoritative real GET instead of a mock or retry.
    await s.page.waitForURL(u=>/^\/admin\/content\/[a-f0-9-]{36}$/.test(u.pathname),{timeout:60000});
    const createdId=new URL(s.page.url()).pathname.split('/').at(-1);const created=await detail(s.c,createdId);
    checked('actual create request matches persisted typed item after navigation',created.id===createdId&&sent.type===type&&created.type===type&&sent.title===created.title&&created.title===title&&sent.path===created.path&&created.path===pathname&&JSON.stringify(sent.fields)===JSON.stringify(created.fields)&&created.published_revision_id===null&&created.draft.body==='<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->');
    const canvas=s.page.frameLocator('iframe[name=editor-canvas]');const para=canvas.locator('p[contenteditable=true]').first();await para.waitFor({timeout:60000});
    await para.click();await s.page.keyboard.type(marker);const saved=await saveUI(s,created.id);
    checked('typed content UI create, edit and immutable new UUID: '+type,saved.type===type&&saved.path===pathname&&saved.draft.id!==created.draft.id&&saved.draft.body.includes(marker)&&saved.published_revision_id===null);
    checked('contributor cannot use publish UI',!(await s.page.getByRole('button',{name:'Publish',exact:true}).count())||await s.page.getByRole('button',{name:'Publish',exact:true}).isDisabled());return saved;
  }
  async function publishEditor(s,item){const start=performance.now();const p=s.page.waitForResponse(r=>r.url()===admin+'/api/v1/site/publications'&&r.request().method()==='POST',{timeout:30000});await s.page.getByRole('button',{name:'Publish',exact:true}).click();const r=await p;assert([200,201,202].includes(r.status()));const input=r.request().postDataJSON();assert.deepEqual(input.selection,[{id:item.id,revision_id:item.draft.id}]);
    await s.page.locator('.kern-admin-status [role=status]').filter({hasText:'This saved revision is live.'}).waitFor({timeout:60000});const state=await detail(s.c,item.id);checked('publisher UI exact frozen revision live',state.published_revision_id===item.draft.id);measurements.publication_ms.push(Math.round(performance.now()-start));return state;
  }
  async function publicResponse(visitor,pathname,code){const r=await visitor.request.get(pub+pathname,{maxRedirects:0});assert.equal(r.status(),code,pathname);return r;}
  try{
    const editor=await login(editorEmail,env.GUARD_EDITOR_PASSWORD);
    await editor.page.goto(admin+'/admin?type=service');await editor.page.getByRole('heading',{name:'Services',exact:true}).waitFor({timeout:60000});
    await editor.page.keyboard.press('Tab');checked('admin list keyboard skip link',await editor.page.evaluate(()=>document.activeElement?.getAttribute('href'))==='#main-content');await editor.page.keyboard.press('Enter');checked('admin skip target focus',await editor.page.evaluate(()=>document.activeElement?.id)==='main-content');
    const seed=await directory(editor.c);const seedByPath=new Map(seed.items.map(x=>[x.path,x]));assert(demo.release_items.every(x=>seedByPath.has(x.path)));assert(!seed.items.some(x=>x.path===UI_SERVICE||x.path===UI_STAFF));
    checked('real contributor create capability',seed.capabilities.can_create===true);checked('contributor no site publication batch button',await editor.page.getByRole('button',{name:'Publish selected drafts',exact:true}).count()===0);
    let service=await createUI(editor,'service','New service','Guard UI service',UI_SERVICE,'Summary','Synthetic UI service summary','Guard initial browser service!');
    const staff=await createUI(editor,'staff','New staff member','Guard UI staff',UI_STAFF,'Role','Synthetic UI staff role','Guard new browser staff!');
    // Use the actual generated expanded serialization as authorized test setup,
    // then edit the existing Gutenberg block with actual browser input, not JS mutation.
    const setFixture=await editor.c.request.post(`${admin}/api/v1/content/${service.id}/revisions`,{headers:await csrf(editor),data:{title:service.title,path:service.path,fields:service.fields,seo:service.seo,body:originalFixture,contract_version:1,base_revision_id:service.draft.id}});assert.equal(setFixture.status(),201);service=await setFixture.json();
    const expanded=await renderEditor(editor,service.id,'service');
    const paragraph=expanded.canvas.locator('p[contenteditable=true]').filter({hasText:'A curated collection of'}).first();await paragraph.waitFor();await paragraph.click();await editor.page.keyboard.press('End');await editor.page.keyboard.type(' Guard expanded edit!');
    const typed=await paragraph.textContent();checked('actual expanded stock Gutenberg text editing',typed.includes('Guard expanded edit!'));
    const undo=editor.page.getByRole('button',{name:'Undo',exact:true}),redo=editor.page.getByRole('button',{name:'Redo',exact:true});await undo.click();const undone=await paragraph.textContent();checked('actual bounded editor history Undo changes current text',undone!==typed);await redo.click();checked('actual editor Redo returns exact text',await paragraph.textContent()===typed);
    if(env.GUARD_TEST_CLIPBOARD==='1'){
      await editor.c.grantPermissions(['clipboard-read','clipboard-write'],{origin:admin});await editor.page.evaluate(async()=>navigator.clipboard.writeText(' Guard copied text!'));await paragraph.click();await editor.page.keyboard.press('End');await editor.page.keyboard.press('Control+v');await editor.page.waitForTimeout(100);checked('actual clipboard keyboard paste', (await paragraph.textContent()).includes('Guard copied text!'));
    }else gap('clipboard automation permission not enabled; use Quill dedicated browser receipt');
    const previousId=service.draft.id;service=await saveUI(editor,service.id);checked('expanded body retains all supported structures and new saved UUID',service.draft.id!==previousId&&['wp:list','wp:buttons','wp:columns','wp:quote','wp:separator','wp:spacer','wp:image','Guard expanded edit!'].every(x=>service.draft.body.includes(x)));
    // Fresh authenticated session opens same bytes, including expanded nesting.
    const fresh=await login(editorEmail,env.GUARD_EDITOR_PASSWORD);const reopened=await renderEditor(fresh,service.id,'service');await reopened.canvas.locator('p[contenteditable=true]').filter({hasText:'Guard expanded edit!'}).waitFor();checked('fresh browser reopen exact expanded canonical bytes', (await detail(fresh.c,service.id)).draft.body===service.draft.body);
    checked('fresh reopened service typed summary',await fresh.page.getByLabel('Summary',{exact:true}).inputValue()==='Synthetic UI service summary');
    // Explicit noncanonical recovery probe against actual persisted revision. It
    // must be rejected OR put the editor into deliberate lossless read-only state.
    const nr=await fresh.c.request.post(`${admin}/api/v1/content/${service.id}/revisions`,{headers:await csrf(fresh),data:{title:service.title,path:service.path,fields:service.fields,seo:service.seo,body:noncanonical,contract_version:1,base_revision_id:service.draft.id}});
    assert([201,422].includes(nr.status()));
    if(nr.status()===201){
      const rejectedEditor=await nr.json();checked('safe noncanonical variant stored exactly, never silently normalized',rejectedEditor.draft.body===noncanonical);
      const invalidPage=await fresh.c.newPage();watch(invalidPage,true);await invalidPage.goto(`${admin}/admin/content/${service.id}`);
      await invalidPage.getByRole('alert').filter({hasText:'original markup remains unchanged'}).waitFor({timeout:60000});await invalidPage.getByText('Original saved markup (read-only)',{exact:true}).click();
      checked('noncanonical reopened alert and byte-exact read-only original',await invalidPage.getByLabel('Original saved markup',{exact:true}).inputValue()===noncanonical);
      checked('noncanonical document cannot silently save',await invalidPage.getByRole('button',{name:'Save draft',exact:true}).isDisabled());
      const originalRead=await detail(fresh.c,service.id);checked('read-only reopen preserves rejected revision identity and bytes',originalRead.draft.id===rejectedEditor.draft.id&&originalRead.draft.body===noncanonical);
      // Explicit operator correction as a *new* canonical revision (not UI migration).
      const restored=await fresh.c.request.post(`${admin}/api/v1/content/${service.id}/revisions`,{headers:await csrf({page:invalidPage}),data:{title:service.title,path:service.path,fields:service.fields,seo:service.seo,body:service.draft.body,contract_version:1,base_revision_id:rejectedEditor.draft.id}});assert.equal(restored.status(),201);service=await restored.json();
      const prior=await api(fresh.c,`/api/v1/content/${service.id}/revisions/${rejectedEditor.draft.id}`);checked('explicit corrective revision leaves original noncanonical historical bytes',prior.body===noncanonical&&service.draft.id!==rejectedEditor.draft.id);await invalidPage.close();gap('noncanonical stored documents have explicit read-only preservation; automatic user-facing migration/recovery not implemented');
    }else checked('noncanonical server rejection leaves existing canonical draft', (await detail(fresh.c,service.id)).draft.id===service.draft.id);
    // Initial publication from actual publisher list, selecting only seed demo
    // revisions. New service/staff and private article intentionally not selected.
    const publisher=await login(publisherEmail,env.GUARD_PUBLISHER_PASSWORD);await publisher.page.goto(admin+'/admin');await publisher.page.getByRole('button',{name:'Publish selected drafts',exact:true}).click();
    const latestList=await directory(publisher.c);const byPath=new Map(latestList.items.map(x=>[x.path,x]));
    const selectFor=p=>publisher.page.getByRole('checkbox',{name:`Select ${byPath.get(p).title} (${p}) draft for publication`,exact:true});await selectFor('/').check();checked('first site UI cannot publish without /404',await publisher.page.getByRole('button',{name:'Publish 1 selected draft',exact:true}).isDisabled());
    for(const item of demo.release_items.filter(x=>x.path!=='/'))await selectFor(item.path).check();
    for(const p of [UI_SERVICE,UI_STAFF,...demo.excluded_drafts.map(x=>x.path)])checked('explicitly omitted candidate remains unchecked '+p,!await selectFor(p).isChecked());
    const start=performance.now();const waiting=publisher.page.waitForResponse(r=>r.url()===admin+'/api/v1/site/publications'&&r.request().method()==='POST',{timeout:30000});await publisher.page.getByRole('button',{name:'Publish 12 selected drafts',exact:true}).click();const response=await waiting;assert([200,201,202].includes(response.status()));const sent=response.request().postDataJSON();assert.deepEqual(sent.selection.map(x=>x.id).sort(),demo.release_items.map(x=>byPath.get(x.path).id).sort());for(const item of sent.selection)assert.equal(item.revision_id,latestList.items.find(x=>x.id===item.id).draft_revision_id);await publisher.page.getByText('The selected revisions are live.',{exact:false}).waitFor({timeout:60000});measurements.publication_ms.push(Math.round(performance.now()-start));pass('actual publisher batch selected exact 12 immutable demo revisions, no other draft');
    const visitor=await ctx();for(const x of demo.release_items)await publicResponse(visitor,x.path,x.http_status);for(const p of [UI_SERVICE,UI_STAFF,...demo.excluded_drafts.map(x=>x.path)])await publicResponse(visitor,p,404);pass('actual static site routes and unselected drafts status');
    await renderEditor(publisher,service.id,'service');const published=await publishEditor(publisher,service);const visitorPage=await visitor.newPage();watch(visitorPage);await visitorPage.goto(pub+UI_SERVICE,{waitUntil:'load'});checked('public service expanded marker and canonical path', (await visitorPage.locator('main').textContent()).includes('Guard expanded edit!')&&await visitorPage.locator('link[rel=canonical]').getAttribute('href')===canonicalOrigin+UI_SERVICE);
    checked('public expanded markup semantic containers',await visitorPage.locator('main ul li').count()>0&&await visitorPage.locator('main ol li').count()>0&&await visitorPage.locator('main blockquote cite').count()===1&&await visitorPage.locator('main figure img').count()===1);
    const previewPage=await publisher.c.newPage();watch(previewPage);const previewResponse=await previewPage.goto(`${admin}/api/v1/content/${service.id}/revisions/${published.draft.id}/preview`,{waitUntil:'load'});assert.equal(previewResponse.status(),200);
    const previewCsp=previewResponse.headers()['content-security-policy']||'';checked('authenticated preview CSP allows only renderer-bounded style attributes, not arbitrary inline scripts',previewCsp.includes("default-src 'none'")&&previewCsp.includes("style-src 'self'")&&previewCsp.includes("style-src-attr 'unsafe-inline'")&&!/script-src[^;]*unsafe-inline/.test(previewCsp));
    checked('authenticated preview and public expanded main content identical',await previewPage.locator('main').innerHTML()===await visitorPage.locator('main').innerHTML());
    const spacerSelector='main .wp-block-spacer';const previewHeight=await previewPage.locator(spacerSelector).evaluate(el=>getComputedStyle(el).height);const publicHeight=await visitorPage.locator(spacerSelector).evaluate(el=>getComputedStyle(el).height);checked('preview and public renderer-bounded spacer computed height equal 48px',previewHeight==='48px'&&publicHeight===previewHeight);
    await previewPage.close();
    if(env.GUARD_SCREENSHOT_DIR){
      const evidence=path.resolve(env.GUARD_SCREENSHOT_DIR);assert(fs.statSync(evidence).isDirectory(),'Use an existing disposable evidence directory');
      for(const [page,name] of [[publisher.page,'kern-phase2a-admin-expanded.png'],[visitorPage,'kern-phase2a-public-expanded.png']]){
        const output=path.join(evidence,name);assert(!fs.existsSync(output),'Refusing overwrite of existing evidence screenshot');await page.screenshot({path:output,animations:'disabled'});
      }
    }

    checked('public skip link exists',await visitorPage.getByRole('link',{name:'Skip to content',exact:true}).count()===1);await visitorPage.keyboard.press('Tab');checked('public skip link keyboard focus',await visitorPage.evaluate(()=>document.activeElement?.getAttribute('href'))==='#kern-content');await visitorPage.keyboard.press('Enter');checked('public skip link target focus',await visitorPage.evaluate(()=>document.activeElement?.id)==='kern-content');
    const navigation=async(label)=>{const timing=await visitorPage.evaluate(()=>{const e=performance.getEntriesByType('navigation')[0];return e?{ttfb_ms:Math.round(e.responseStart-e.requestStart),dcl_ms:Math.round(e.domContentLoadedEventEnd-e.startTime),load_ms:Math.round(e.loadEventEnd-e.startTime),transfer_bytes:e.transferSize}:null});measurements.public_navigation.push({label,...timing})};await navigation('first service load');await visitorPage.reload({waitUntil:'load'});await navigation('repeat service load');
    await visitorPage.setViewportSize({width:390,height:844});checked('public mobile shell no page-level horizontal overflow',await visitorPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await publisher.page.setViewportSize({width:390,height:844});checked('admin mobile shell no page-level horizontal overflow',await publisher.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    // Subsequent saved private edit does not change previously published full route.
    const before=sha(await (await publicResponse(visitor,UI_SERVICE,200)).body());await renderEditor(fresh,service.id,'service');const p=fresh.page.frameLocator('iframe[name=editor-canvas]').locator('p[contenteditable=true]').filter({hasText:'Guard expanded edit!'}).first();await p.click();await fresh.page.keyboard.press('End');await fresh.page.keyboard.type(' GUARD UI DRAFT ONLY');const newer=await saveUI(fresh,service.id);assert.equal(newer.published_revision_id,published.draft.id);checked('later actual UI draft leaves live HTML byte-identical',sha(await (await publicResponse(visitor,UI_SERVICE,200)).body())===before);
    // A canonical, renderer-safe path can still point to a missing public
    // route. This gives a real durable failed build receipt, not preflight 422.
    const danglingBody=newer.draft.body.replace('href="/services"','href="/services/guard-ui-missing-link"');assert.notEqual(danglingBody,newer.draft.body);
    const badSave=await fresh.c.request.post(`${admin}/api/v1/content/${service.id}/revisions`,{headers:await csrf(fresh),data:{title:newer.title,path:newer.path,fields:newer.fields,seo:newer.seo,body:danglingBody,contract_version:1,base_revision_id:newer.draft.id}});assert.equal(badSave.status(),201);const bad=await badSave.json();
    await publisher.page.setViewportSize({width:1100,height:840});await renderEditor(publisher,service.id,'service');
    const failedWait=publisher.page.waitForResponse(r=>r.url()===admin+'/api/v1/site/publications'&&r.request().method()==='POST',{timeout:30000});await publisher.page.getByRole('button',{name:'Publish',exact:true}).click();const failedResponse=await failedWait;assert.equal(failedResponse.status(),422);const failedSent=failedResponse.request().postDataJSON();const failedReceipt=await failedResponse.json();
    assert.deepEqual(failedSent.selection,[{id:service.id,revision_id:bad.draft.id}]);const persistedReceipt=await api(publisher.c,`/api/v1/site/publications/${failedSent.request_id}`);checked('actual UI 422 is a durable failed receipt for exact selected immutable revision',failedReceipt.status==='failed'&&failedReceipt.request_id===failedSent.request_id&&persistedReceipt.request_id===failedSent.request_id&&persistedReceipt.status==='failed'&&persistedReceipt.active_release_id===failedReceipt.active_release_id&&persistedReceipt.published_revisions[service.id]===published.draft.id);
    await publisher.page.locator('.kern-admin-status [role=alert]').filter({hasText:'Publish failed. The preceding release remains live.'}).waitFor({timeout:20000});checked('actual failed publication is not mislabeled preflight or unknown, retry remains possible',await publisher.page.getByRole('button',{name:'Publish',exact:true}).isEnabled()&&await publisher.page.getByRole('button',{name:'Check publication status',exact:true}).count()===0);
    checked('actual failed editor publish preserves exact preceding live public bytes and draft',sha(await (await publicResponse(visitor,UI_SERVICE,200)).body())===before&&(await detail(publisher.c,service.id)).draft.id===bad.draft.id);
    checked('no unexpected page errors, invalid-block warnings or external requests in accepted UI flow',errors.length===0&&invalid.length===0&&external.length===0);
    console.log('MEASURE Phase2A synthetic local smoke (NOT a comparison against an equivalent maintained baseline): '+JSON.stringify(measurements));gap('full WCAG/manual assistive tech, multiple browser engines and equivalent maintained baseline benchmark not performed');gap('archive/rollback UI not asserted here; real API and native fault/rollback tests separate');console.log(`GUARD PHASE2A UI SUMMARY ${count} passed; ${gaps} scoped/unverified; zero raised failures`);
  }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close()}
})().catch(e=>{console.error(`GUARD PHASE2A UI NOT PASSED after ${count} assertions:`,e.message);process.exitCode=1});
