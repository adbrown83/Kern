#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash,'Disposable loopback only');
// Explicit synthetic developer-defined content type, not a default or runtime registry.
const descriptor={type:'resource',label:'Resource',plural_label:'Resources',path_prefix:'/resources',
 fields:[{name:'subject_code',type:'string',required:true,max_length:80},{name:'release_on',type:'date',required:true},{name:'optional_note',type:'string',required:false,max_length:160}]};
const keys=descriptor.fields.map(f=>f.name);
const contract={mode:'template',layoutEntryId:'resource-detail',layoutFields:keys,layoutParts:['header','footer']};
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.QUILL_CHROMIUM_PATH?{executablePath:process.env.QUILL_CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
 const ctx=await browser.newContext({viewport:{width:1100,height:850}});const page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('request',r=>{const u=new URL(r.url());if(u.origin!==origin.origin&&!['blob:','data:','about:'].includes(u.protocol))external.push(r.url());if(/\/wp(?:-json|-admin|\/v2)\//.test(u.pathname))external.push(u.pathname)});
 await ctx.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===origin.origin||['blob:','data:','about:'].includes(u.protocol))await route.continue();else await route.abort()});
 try{
  await page.goto(origin.origin+'/?mode=layout',{waitUntil:'networkidle'});
  const original=await page.evaluate(keys=>window.quillAcceptance.buildCustomLayout(keys),keys);
  const canonical=await page.evaluate(([markup,c])=>window.quillAcceptance.inspectContract(markup,c),[original,contract]);
  assert.equal(canonical.isValid,true,canonical.issue);assert.equal(canonical.serialized,original);
  const forbidden=await page.evaluate(([markup,c])=>window.quillAcceptance.inspectContract(markup,c),[original,{...contract,layoutFields:['summary','published_on']}]);
  assert.equal(forbidden.isValid,false,'Custom bindings unavailable to unrelated type(s).');
  const unknown=await page.evaluate(([markup,c])=>window.quillAcceptance.inspectContract(markup,c),[original.replace('"subject_code"','"unregistered_field"'),contract]);
  assert.equal(unknown.isValid,false,'Unknown binding rejected.');
  const ordinary=await page.evaluate(markup=>window.quillAcceptance.inspectContract(markup,{mode:'content'}),original);
  assert.equal(ordinary.isValid,false,'Layout bindings remain forbidden in content.');
  await page.evaluate(([markup,c])=>{localStorage.setItem('quill-phase2-fixture:layout',markup);sessionStorage.setItem('quill-layout-contract:'+c.layoutEntryId,JSON.stringify(c));},[original,contract]);
  await page.goto(origin.origin+'/?mode=layout&entry=resource-detail',{waitUntil:'networkidle'});
  const canvas=page.frameLocator('iframe[name=editor-canvas]');
  await canvas.locator('[data-kern-slot="kern/title"]').waitFor();
  assert.equal(await canvas.locator('[data-kern-slot="kern/title"] strong').innerText(),'Content title');
  assert.match(await page.locator('#harness-status').innerText(),/Editor ready \/ Valid \/ Clean/);
  assert.equal(await canvas.locator('[data-kern-slot="kern/field"]').count(),3);
  const first=canvas.locator('[data-kern-slot="kern/field"]').first();
  await first.click();
  assert.deepEqual(await canvas.getByLabel('Field key').locator('option').evaluateAll(es=>es.map(e=>e.value)),['',...keys]);
  await canvas.getByLabel('Field key').selectOption('optional_note');
  const edited=await page.locator('#canonical').inputValue();
  assert.ok(edited.includes('<!-- wp:kern/field {"key":"optional_note"} /-->'));
  assert.equal(edited.includes('"subject_code"'),false);
  await page.getByRole('button',{name:'Save fixture',exact:true}).click();await page.reload({waitUntil:'networkidle'});
  assert.equal(await page.locator('#canonical').inputValue(),edited);assert.match(await page.locator('#harness-status').innerText(),/Valid \/ Clean/);
  await canvas.locator('[data-kern-slot="kern/field"]').first().click();await canvas.getByLabel('Field key').selectOption('subject_code');
  await page.getByRole('button',{name:'Save fixture',exact:true}).click();assert.equal(await page.locator('#canonical').inputValue(),original);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  const filename=path.join(__dirname,'../../contracts/fixtures/kern-layout-custom-type.html');
  if(process.env.QUILL_RECORD_CUSTOM_FIXTURE==='1')fs.writeFileSync(filename,original);
  else assert.equal(fs.readFileSync(filename,'utf8'),original);
  console.log('PASS native developer-defined resource layout generated/reopened, exact descriptor fields (including optional) selectable, unrelated/unknown/default content bindings rejected, native edit/save/reopen. SHA256',hash(original));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
