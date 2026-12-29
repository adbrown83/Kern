#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&['http:','https:'].includes(origin.protocol)&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash,'Disposable loopback only.');
const empty=fs.readFileSync(path.resolve(__dirname,'../../contracts/fixtures/kern-empty-paragraph.html'),'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.QUILL_CHROMIUM_PATH?{executablePath:process.env.QUILL_CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
 const context=await browser.newContext({viewport:{width:1440,height:900}});const page=await context.newPage();const errors=[],external=[];
 page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{const u=new URL(r.url());if((u.origin!==origin.origin&&!['data:','blob:','about:'].includes(u.protocol))||/\/wp(?:-json|-admin|\/v2)\//.test(u.pathname))external.push(u.href)});
 await context.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin.origin||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()});
 const canvas=page.frameLocator('iframe[name=editor-canvas]'),outline=page.locator('.kern-block-outline');
 const body=()=>page.locator('#canonical').inputValue();const control=name=>page.locator('.kern-editor-tools').getByRole('button',{name,exact:true});
 const selectBlock=async name=>{await outline.getByRole('link',{name,exact:true}).click()};
 const paragraphRow=async text=>{const id=await canvas.locator('[data-type="core/paragraph"][contenteditable=true]').filter({hasText:text}).getAttribute('id');assert.ok(id);const link=outline.locator('a[href="#'+id+'"]');await link.click();return outline.getByRole('row').filter({has:page.locator('a[href="#'+id+'"]')})};
 const insert=async (button,name)=>{await control(button).click();const pop=page.locator('.block-editor-inserter__popover');await pop.getByRole('option',{name,exact:true}).click()};
 try{
  await page.goto(origin.origin+'/?mode=context');await page.evaluate(m=>localStorage.setItem('quill-phase2-fixture:context',m),empty);await page.reload();
  await page.getByText('Context verified',{exact:true}).waitFor();assert.equal(await body(),empty);
  assert.equal(await canvas.locator('[data-kern-protected]').count(),0);assert.equal(await page.getByRole('button',{name:'Mock publish affordance'}).isDisabled(),false);
  assert.ok(await page.locator('.kern-empty-content-hint').isVisible());assert.ok(await control('Add block').isVisible());assert.ok(await control('Outline').isVisible());
  await control('Show Site Context').click();await canvas.locator('header[data-kern-protected]').waitFor();assert.equal(await canvas.locator('footer[data-kern-protected]').count(),1);assert.equal(await body(),empty);
  await control('Hide Site Context').click();assert.equal(await canvas.locator('[data-kern-protected]').count(),0);assert.equal(await body(),empty);assert.equal(await page.getByRole('button',{name:'Mock publish affordance'}).isDisabled(),false);
  console.log('PASS Default focused canvas, verified context, explicit full protected context show/hide and empty-body discoverability; exact source unchanged');
  await insert('Add block','Heading');const heading=canvas.locator('[data-type="core/heading"][contenteditable=true]');await heading.click();await page.keyboard.insertText('Discoverability');
  await page.getByLabel('Heading level',{exact:true}).selectOption('3');await canvas.locator('h3[data-type="core/heading"]').waitFor();assert.match(await body(),/<!-- wp:heading \{"level":3\} -->\s*<h3[^>]*>Discoverability<\/h3>/);
  await control('Outline').click();await outline.getByRole('treegrid',{name:'Block navigation structure'}).waitFor();await selectBlock('Discoverability');
  await control('Block tools').click();assert.ok(await page.evaluate(()=>!!document.activeElement?.closest('.block-editor-block-toolbar')));
  console.log('PASS Real native inserter, actual Heading level attribute, native Outline selection and explicit native block toolbar focus');
  await insert('Add before selected block','Paragraph');let pars=canvas.locator('[data-type="core/paragraph"][contenteditable=true]');await pars.nth(1).click();await page.keyboard.insertText('Before heading');assert.ok((await body()).indexOf('Before heading')<(await body()).indexOf('Discoverability'));
  await selectBlock('Discoverability');await insert('Add after selected block','Paragraph');pars=canvas.locator('[data-type="core/paragraph"][contenteditable=true]');await pars.last().click();await page.keyboard.insertText('After heading');assert.ok((await body()).indexOf('After heading')>(await body()).indexOf('Discoverability'));
  const afterRow=await paragraphRow('After heading');await afterRow.getByRole('button',{name:'Move up',exact:true}).click();assert.ok((await body()).indexOf('After heading')<(await body()).indexOf('Discoverability'));
  await paragraphRow('Before heading');await control('Remove selected block').click();assert.ok(!(await body()).includes('Before heading'));assert.ok((await body()).includes('After heading'));
  const final=await body();await page.getByRole('button',{name:'Save fixture',exact:true}).click();assert.equal(await page.evaluate(()=>localStorage.getItem('quill-phase2-fixture:context')),final);await page.getByRole('button',{name:'Reopen saved'}).click();await canvas.locator('h3[data-type="core/heading"]').waitFor();assert.equal(await body(),final);assert.equal(await canvas.locator('[data-kern-protected]').count(),0);
  console.log('PASS Native Outline arbitrary before/after insertion, exact native move/removal, explicit save and fresh editor reopen preserve canonical bytes');
  await page.goto(origin.origin+'/?mode=phase1');await canvas.locator('[data-type="core/group"]').waitFor();await control('Outline').click();await selectBlock('Group');await insert('Add inside selected block','Paragraph');const group=canvas.locator('[data-type="core/group"]');const nested=group.locator('[data-type="core/paragraph"][contenteditable=true]').last();await nested.click();await page.keyboard.insertText('Nested from Outline');assert.ok((await body()).indexOf('Nested from Outline')<(await body()).lastIndexOf('<!-- /wp:group -->'));
  console.log('PASS Native hierarchical Outline inserts a genuine nested Paragraph into selected Group');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('PASS No page errors or WordPress/third-party requests');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
