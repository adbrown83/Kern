#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash,'Disposable loopback only');
const root=path.resolve(__dirname,'../..');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const key='quill-phase2-fixture:';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.QUILL_CHROMIUM_PATH?{executablePath:process.env.QUILL_CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
 const ctx=await browser.newContext({viewport:{width:1100,height:850}});
 const page=await ctx.newPage();const errors=[],warnings=[],external=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(['warning','error'].includes(m.type()))warnings.push(m.text())});
 page.on('request',r=>{const u=new URL(r.url());if(u.origin!==origin.origin&&!['data:','blob:','about:'].includes(u.protocol))external.push(r.url());if(/\/wp(?:-json|-admin|\/v2)\//.test(u.pathname))external.push(u.pathname)});
 await ctx.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===origin.origin||['data:','blob:','about:'].includes(u.protocol))await route.continue();else await route.abort()});
 const canvas=page.frameLocator('iframe[name=editor-canvas]');
 const body=()=>page.locator('#canonical').inputValue();
 const status=()=>page.locator('#harness-status').innerText();
 const open=async mode=>{await page.goto(origin.origin+'/?mode='+mode,{waitUntil:'networkidle'});await page.locator('#harness-status').waitFor()};
 const save=async()=>{await page.getByRole('button',{name:'Save fixture',exact:true}).click();assert.match(await status(),/Valid \/ Clean/)};
 const check=s=>console.log('PASS '+s);
 try {
   await open('context');
   await page.getByText('Context verified',{exact:true}).waitFor();
   assert.equal(await canvas.locator('[data-kern-protected]').count(),0);
   await page.getByRole('button',{name:'Show Site Context',exact:true}).click();
   await canvas.locator('[data-kern-protected=header_html]').waitFor();
   assert.equal((await canvas.locator('header[data-kern-protected]').innerText()).replace(/\s+/g,' '),'Protected site title Home About');
   assert.equal(await canvas.locator('footer[data-kern-protected]').innerText(),'Protected footer text');
   assert.equal(await canvas.locator('main.kern-content > [data-kern-protected=before_html]').count(),2);
   assert.equal(await canvas.locator('main.kern-content > [data-kern-protected=after_html]').innerText(),'Shared after-body note.');
   assert.ok(await canvas.locator('[data-kern-protected]').evaluateAll(es=>es.every(e=>e.inert&&e.getAttribute('contenteditable')==='false'&&!e.querySelector('[contenteditable=true]'))));
   assert.equal(await canvas.locator('[data-kern-protected] [data-type]').count(),0);
   check('Real Gutenberg canvas renders protected saved header, typed title/field, after-body and footer around actual editable body; no duplicated editable blocks');
   assert.equal(await canvas.locator('header[data-kern-protected] a').first().evaluate(a=>{a.focus();return a.ownerDocument.activeElement===a}),false);
   const focusBody=canvas.locator('[data-type="core/paragraph"][contenteditable=true]').first();await focusBody.click();
   for(const key of [...Array(6).fill('Tab'),...Array(6).fill('Shift+Tab')]){
     await page.keyboard.press(key);
     assert.equal(await canvas.locator('body').evaluate(b=>!!b.ownerDocument.activeElement?.closest('[data-kern-protected]')),false);
   }
   assert.equal(new URL(page.url()).searchParams.get('mode'),'context');
   check('Protected links cannot receive focus and real forward/backward keyboard traversal never enters protected layout or navigates away');
   const mockPublish=page.getByRole('button',{name:'Mock publish affordance'});
   assert.equal(await page.locator('#context-validity').innerText(),'Context verified');
   assert.equal(await mockPublish.isDisabled(),false);
   const contextOriginal=await body();
   await page.getByRole('button',{name:'Use invalid stylesheet'}).click();
   await page.getByText('The approved theme stylesheet could not be verified.',{exact:false}).waitFor();
   assert.equal(await mockPublish.isDisabled(),true);assert.equal(await canvas.locator('[data-kern-protected]').count(),0);
   assert.equal(await body(),contextOriginal);
   const whileInvalid=canvas.locator('[data-type="core/paragraph"][contenteditable=true]').first();
   await whileInvalid.click();await whileInvalid.press('End');await page.keyboard.insertText(' Draft despite unavailable context.');
   const invalidEdited=await body();assert.ok(invalidEdited.includes('Draft despite unavailable context.'));
   await save();assert.equal(await mockPublish.isDisabled(),true);
   await page.getByRole('button',{name:'Use invalid fragment'}).click();
   await page.getByText('Saved layout context could not be displayed safely.',{exact:false}).waitFor();
   assert.equal(await mockPublish.isDisabled(),true);assert.equal(await body(),invalidEdited);
   await page.getByRole('button',{name:'Restore verified context'}).click();
   await canvas.locator('header[data-kern-protected]').waitFor();
   await page.getByText('Context verified',{exact:true}).waitFor();
   assert.equal(await mockPublish.isDisabled(),false);assert.equal(await body(),invalidEdited);
   check('Actual context validity callback disables publishing on failed digest/fragment while preserving body/save, re-enables only after verified recovery');
   const p=canvas.locator('[data-type="core/paragraph"][contenteditable=true]').first();
   const initial=await body();await p.click();await p.press('End');await page.keyboard.insertText(' In context.');await save();
   const edited=await body();assert.ok(edited.includes('In context.'));assert.ok(!edited.includes('Protected site title'));
   await open('context');assert.equal(await body(),edited);await page.getByRole('button',{name:'Show Site Context',exact:true}).click();await canvas.locator('header[data-kern-protected]').waitFor();assert.equal(await canvas.locator('footer[data-kern-protected]').innerText(),'Protected footer text');
   check('Actual body editing, save/reopen excludes all protected layout markup from persisted canonical body');
   // Actual computed theme style; compare against a plain static synthetic reference with exactly the same fixture CSS bytes.
   const presentation=await page.evaluate(()=>window.quillAcceptance.siteContext);
   assert.equal(hash(presentation.stylesheet.bytes),presentation.stylesheet.sha256);
   const staticPage=await ctx.newPage();
   const metrics=el=>{const s=getComputedStyle(el);return {font:s.fontFamily,color:s.color,background:s.backgroundColor,lineHeight:s.lineHeight,maxWidth:s.maxWidth,marginTop:s.marginTop,marginBottom:s.marginBottom,fontSize:s.fontSize}};
   for(const width of [1100,390]){
     await page.setViewportSize({width,height:850});
     await canvas.locator('header[data-kern-protected]').waitFor();
     const iframeWidth=await page.locator('iframe[name=editor-canvas]').evaluate(e=>e.contentWindow.innerWidth);
     await staticPage.setViewportSize({width:iframeWidth,height:850});
     await staticPage.setContent('<style>'+presentation.stylesheet.bytes+'</style>'+presentation.header_html+'<main class="kern-content">'+presentation.before_html+'<div class="wp-block-group"><h2 class="wp-block-heading">Kern fixture</h2><p>Body</p></div>'+presentation.after_html+'</main>'+presentation.footer_html);
     const comparisons=[
       ['main.kern-content','main.kern-content'],['header.kern-content','header.kern-content'],
       ['main h2[data-type="core/heading"]','main h2'],['main > p.kern-field','main > p.kern-field'],
     ];
     for(const [actual,reference] of comparisons)assert.deepEqual(await canvas.locator(actual).evaluate(metrics),await staticPage.locator(reference).evaluate(metrics),width+' '+actual);
     assert.equal(await canvas.locator('header nav ul').evaluate(e=>getComputedStyle(e).display),await staticPage.locator('header nav ul').evaluate(e=>getComputedStyle(e).display));
   }
   await staticPage.close();await page.setViewportSize({width:1100,height:850});
   check('Actual iframe vs same-byte static synthetic reference computed typography, colors, max widths, margins, line height and menu display match at desktop/mobile');

   await open('layout');assert.match(await status(),/Editor ready \/ Valid \/ Clean/);
   const originals=await page.evaluate(()=>window.quillAcceptance.fixtures);
   const layout=originals.layout,part=originals.part;
   console.log('Generated layout SHA256',hash(layout),'part SHA256',hash(part));
   for(const [s,mode] of [[layout,'template'],[part,'part']]){
     const inspected=await page.evaluate(([s,m])=>window.quillAcceptance.inspectLayout(s,m),[s,mode]);assert.equal(inspected.isValid,true,inspected.issue);assert.equal(inspected.serialized,s);
   }
   assert.equal(await canvas.locator('[data-kern-slot="kern/content"]').count(),1);
   assert.equal(await canvas.locator('[data-kern-slot="kern/part"]').count(),2);
   // Native block selection reveals controlled field binding selector.
   await canvas.locator('[data-kern-slot="kern/field"]').click();
   await canvas.getByLabel('Field key').selectOption('summary');
   assert.ok((await body()).includes('"key":"summary"'));await save();
   const layoutEdited=await body();await open('layout');assert.equal(await body(),layoutEdited);
   assert.ok((await canvas.locator('[data-kern-slot="kern/field"]').innerText()).includes('summary'));
   check('Same real Gutenberg layout editor saves/reopens an explicit typed binding selection with exact dynamic block markup');
   const fieldSlot=canvas.locator('[data-kern-slot="kern/field"]');await fieldSlot.click();
   await canvas.getByLabel('Field key').selectOption('published_on');await save();
   const note=canvas.locator('[data-type="core/paragraph"][contenteditable=true]').first();await note.click();await note.press('End');await page.keyboard.insertText(' Edited.');await save();
   const layoutEdited2=await body();await open('layout');assert.equal(await body(),layoutEdited2);
   assert.ok((await canvas.locator('[data-type="core/paragraph"]').innerText()).includes('Edited.'));
   check('Native stock paragraph layout edit and exact reopen retain protected dynamic references and editable static content');
   // Create another supported dynamic field from Gutenberg's native slash inserter.
   const layoutNote=canvas.locator('[data-type="core/paragraph"][contenteditable=true]').first();
   await layoutNote.click();await layoutNote.press('End');await page.keyboard.press('Enter');
   await page.keyboard.type('/Typed field');
   await page.getByText('Typed field',{exact:true}).first().waitFor({state:'visible',timeout:5000});await page.keyboard.press('Enter');
   const insertedField=canvas.locator('[data-kern-slot="kern/field"]').nth(1);
   await insertedField.waitFor();await insertedField.click();await canvas.getByLabel('Field key').selectOption('summary');
   const layoutInserted=await body();assert.ok(layoutInserted.includes('<!-- wp:kern/field {"key":"summary"} /-->'));await save();
   await open('layout');assert.equal(await body(),layoutInserted);assert.equal(await canvas.locator('[data-kern-slot="kern/field"]').count(),2);
   check('Native slash inserter creates a new Kern typed field block, incomplete binding repaired by explicit selection and exact save/reopen');

   await open('part');assert.match(await status(),/Valid/);assert.equal(await canvas.locator('[data-kern-slot="kern/navigation"]').count(),1);
   const headerNote=canvas.locator('[data-type="core/paragraph"][contenteditable=true]').first();await headerNote.click();await headerNote.press('End');await page.keyboard.insertText(' Updated.');await save();
   const partEdited=await body();await open('part');assert.equal(await body(),partEdited);
   check('Authorized header part uses same native editor, preserves navigation binding, saves and reopens edited stock block');
   const negatives=[
     [layout,'content'],[part,'content'],[layout.replace('<!-- wp:kern/content /-->',''),'template'],
     [layout.replace('<!-- wp:kern/content /-->','<!-- wp:kern/content /-->\n\n<!-- wp:kern/content /-->'),'template'],
     [layout.replace('"published_on"','"unknown"'),'template'],
     [layout.replace('"header"','"unknown"'),'template'],[layout,'part'],
     [part.replace('<!-- wp:kern/navigation /-->','<!-- wp:kern/content /-->'),'part'],[layout.replace('<!-- wp:kern/title /-->','<!-- wp:kern/title /-->\n\n<!-- wp:kern/title /-->'),'template']
   ];
   for(const [s,mode] of negatives){const r=await page.evaluate(([x,m])=>window.quillAcceptance.inspectLayout(x,m),[s,mode]);assert.equal(r.isValid,false,s);}
   await page.evaluate(([k,s])=>localStorage.setItem(k,s),[key+'layout',layout+'\n']);await open('layout');
   await page.getByText('This document cannot be edited safely.',{exact:false}).waitFor();assert.equal(await body(),layout+'\n');assert.equal(await page.getByRole('button',{name:'Save fixture'}).isDisabled(),true);
   check('Context-only placeholders rejected from content, incompatible fields/parts and missing/duplicate slots rejected, noncanonical layout source read-only without overwrite');
   await open('phase1');assert.equal(await page.getByRole('button',{name:'Mock publish affordance'}).isDisabled(),true);
   await open('badContext');await page.getByText('Saved layout context could not be displayed safely.',{exact:false}).waitFor();assert.equal(await canvas.locator('[data-kern-protected]').count(),0);assert.equal(await canvas.locator('[data-type="core/paragraph"]').count(),1);assert.equal(await page.getByRole('button',{name:'Mock publish affordance'}).isDisabled(),true);
   await open('badStyle');await page.getByText('The approved theme stylesheet could not be verified.',{exact:false}).waitFor();assert.equal(await canvas.locator('[data-kern-protected]').count(),0);
   const verdict=await page.evaluate(async()=>{const c=window.quillAcceptance.siteContext;return [
     window.quillAcceptance.inspectContext({...c,header_html:'<header><script>alert(1)</script></header>'}),
     window.quillAcceptance.inspectContext({...c,before_html:'<p style="background:url(https://example.invalid)">oops</p>'}),
     window.quillAcceptance.inspectContext({...c,footer_html:'<footer><a href="javascript:alert(1)">oops</a></footer>'}),
     await window.quillAcceptance.checkStyle({...c.stylesheet,bytes:'@import "https://example.invalid/test.css";'})
   ]});
   assert.ok(verdict.slice(0,3).every(Boolean));assert.equal(verdict[3],false);
   assert.deepEqual(external,[]);assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);
   check('Unsafe protected context and stylesheet rejected without executing/fetching remote code; body retained and fallback explicitly labelled; no browser warnings/errors/external requests');
   for(const [filename,markup] of Object.entries({'kern-layout-template.html':layout,'kern-layout-header.html':part,'kern-layout-template-edited.html':layoutEdited2,'kern-layout-header-edited.html':partEdited}))assert.equal(markup,fs.readFileSync(path.join(root,'contracts/fixtures',filename),'utf8'),filename+' exact generated fixture');
   if(process.env.QUILL_FIXTURE_OUTPUT){
     const out=path.resolve(process.env.QUILL_FIXTURE_OUTPUT);fs.mkdirSync(out,{recursive:true});
     fs.writeFileSync(path.join(out,'kern-layout-template.html'),layout);fs.writeFileSync(path.join(out,'kern-layout-header.html'),part);
     fs.writeFileSync(path.join(out,'kern-layout-template-edited.html'),layoutEdited2);fs.writeFileSync(path.join(out,'kern-layout-header-edited.html'),partEdited);
   }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
