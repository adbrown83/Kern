#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash,'Disposable loopback only');
const sources=process.argv.slice(2);if(!sources.length)sources.push(path.join(__dirname,'../../themes/starter'));
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');

(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.QUILL_CHROMIUM_PATH?{executablePath:process.env.QUILL_CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
 let count=0,edits=0;
 try{
 for(const source of sources){
   const manifest=JSON.parse(fs.readFileSync(path.join(source,'manifest.json'),'utf8'));
   assert.ok(Array.isArray(manifest.content_types),'Approved theme declares content types.');
   const fields=new Map(manifest.content_types.map(d=>[d.type,d.fields.map(f=>f.name)]));
   assert.equal(fields.size,manifest.content_types.length,'No duplicate type in registry.');
   const ctx=await browser.newContext({viewport:{width:1100,height:850}});
   const page=await ctx.newPage(),errors=[],external=[];
   page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{const u=new URL(r.url());if(u.origin!==origin.origin&&!['data:','blob:','about:'].includes(u.protocol))external.push(r.url());});
   await ctx.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===origin.origin||['data:','blob:','about:'].includes(u.protocol))await route.continue();else await route.abort()});
   const canvas=page.frameLocator('iframe[name=editor-canvas]');
   await page.goto(origin.origin+'/?mode=layout',{waitUntil:'networkidle'});
   for(const [mode,entries] of [['template',manifest.templates],['part',manifest.parts]])for(const entry of entries){
     assert.match(entry.file,/^(templates|parts)\/[a-z0-9-]+\.html$/);
     const filename=path.join(source,entry.file);
     assert.equal(fs.lstatSync(filename).isSymbolicLink(),false);
     const raw=fs.readFileSync(filename,'utf8');assert.equal(hash(raw),manifest.sha256[entry.file],entry.file+' manifest digest');
     const compatible=(entry.compatible_types??[]).map(type=>{assert.ok(fields.has(type),'Unknown compatible type '+type);return fields.get(type);});
     const layoutFields=compatible.length?compatible.slice(1).reduce((a,b)=>a.filter(key=>b.includes(key)),compatible[0]):[];
     const contract={mode,layoutEntryId:entry.id,layoutFields,layoutParts:manifest.parts.map(e=>e.id)};
     const inspected=await page.evaluate(([raw,c])=>window.quillAcceptance.inspectContract(raw,c),[raw,contract]);assert.equal(inspected.isValid,true,entry.file+': '+inspected.issue);assert.equal(inspected.serialized,raw,entry.file+' exact parse/serialize');
     const harnessMode=mode==='template'?'layout':'part';
     await page.evaluate(([mode,raw,contract])=>{localStorage.setItem('quill-phase2-fixture:'+mode,raw);sessionStorage.setItem('quill-layout-contract:'+contract.layoutEntryId,JSON.stringify(contract));},[harnessMode,raw,contract]);
     await page.goto(origin.origin+'/?mode='+harnessMode+'&entry='+entry.id,{waitUntil:'networkidle'});
     await canvas.locator('main.kern-content').waitFor();assert.match(await page.locator('#harness-status').innerText(),/Editor ready \/ Valid \/ Clean/);
     assert.equal(await page.locator('#canonical').inputValue(),raw);
     count++;console.log('PASS',manifest.version,entry.file,'exact source bytes and actual native editor reopen');
     // Defaults may contain only dynamic slots. Prove a user can insert a new stock
     // block after a selected slot with the real Gutenberg keyboard, not a fake layout form.
     if(entry.id==='page'&&mode==='template'||entry.id==='header'&&mode==='part'){
       const slot=canvas.locator('[data-kern-slot="'+(mode==='template'?'kern/content':'kern/navigation')+'"]').first();
       await slot.click();await page.keyboard.press('Enter');
       const paragraph=canvas.locator('[data-type="core/paragraph"][contenteditable=true]').last();
       await paragraph.waitFor();await paragraph.click();await page.keyboard.insertText('Synthetic new layout paragraph.');
       const expected=await page.locator('#canonical').inputValue();assert.ok(expected.includes('Synthetic new layout paragraph.'));
       await page.getByRole('button',{name:'Save fixture',exact:true}).click();assert.match(await page.locator('#harness-status').innerText(),/Valid \/ Clean/);
       await page.reload({waitUntil:'networkidle'});assert.equal(await page.locator('#canonical').inputValue(),expected);
       assert.ok((await canvas.locator('[data-type="core/paragraph"]').last().innerText()).includes('Synthetic new layout paragraph.'));
       assert.equal(fs.readFileSync(filename,'utf8'),raw,'source file never changes on draft edit');
       edits++;console.log('PASS',manifest.version,entry.file,'native Enter insertion from selected dynamic slot, edit and exact reopen without changing source');
     }
   }
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await ctx.close();
 }
 console.log('PASS',count,'canonical source files opened in native editor;',edits,'actual source-derived edit/reopen flows with mock storage. No real source or server writes.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
