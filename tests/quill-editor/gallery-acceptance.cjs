#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const {editorOrigin,publicOrigin,sourceById,routeMedia}=require('./gallery-test-fixture.cjs');
const root=path.resolve(__dirname,'../..');
const dock=process.env.QUILL_DOCKED==='1',mode='/?mode=managedImage'+(dock?'&dock=1':'');
const fixture=name=>fs.readFileSync(path.join(root,'contracts/fixtures/kern-gallery-'+name+'.html'),'utf8');
const selection=item=>({id:item.id,url:item.src,alt:item.default_alt,type:'image',sizes:{full:{url:item.src,width:item.width,height:item.height}}});
const ids=s=>[...s.matchAll(/<!-- wp:image {"id":([0-9]+)/g)].map(m=>Number(m[1]));
const childBytes=s=>[...s.matchAll(/<!-- wp:image .*?<!-- \/wp:image -->/gs)].map(m=>m[0]);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 const ctx=await browser.newContext({viewport:{width:1440,height:1050}}),page=await ctx.newPage();
 const errors=[],unexpected=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(![editorOrigin,publicOrigin].includes(u.origin)&&!['data:','blob:','about:'].includes(u.protocol)||/\/wp(?:-json|-admin|\/v2)\/|kern-attachment-read/.test(u.pathname))unexpected.push(u.href)});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return [editorOrigin,publicOrigin].includes(u.origin)||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()});await routeMedia(page,ctx);
 const frame=page.frameLocator('iframe[name=editor-canvas]'),children=()=>frame.locator('figure[data-type="core/gallery"] figure[data-type="core/image"]');
 const canonical=()=>page.locator('#canonical').inputValue(),status=()=>page.locator('#harness-status').innerText();
 const selectedIds=()=>children().evaluateAll(es=>es.map(e=>e.getAttribute('data-block')));
 const selectOutline=async block=>{const id=await block.getAttribute('data-block');assert.ok(id);const toggle=page.getByRole(dock?'tab':'button',{name:'Outline',exact:true});if(!dock||(await toggle.getAttribute('aria-selected'))!=='true')await toggle.click();await page.locator('.kern-block-outline').locator('a[href="#block-'+id+'"]').click();if(!dock)await toggle.click();await page.getByRole('button',{name:'Block tools',exact:true}).click()};
 const openParent=async()=>{await selectOutline(frame.locator('figure[data-type="core/gallery"]').first())};
 const openAdd=async()=>{await page.getByRole('button',{name:'Add',exact:true}).click();await page.getByText('Open Media Library',{exact:true}).click()};
 const save=async()=>{await page.getByRole('button',{name:'Save fixture',exact:true}).click();assert.match(await status(),/Valid \/ Clean/)};
 const check=s=>console.log('PASS',s);
 try{
  await page.goto(editorOrigin+mode);
  for(const name of ['defaultTwo','columnsTwo','threeRepeat','cropPosition','explicitFlex','defaultStock','grid','random','dynamic','outsideCaption']){
   const source=fixture(name),result=await page.evaluate(s=>window.quillAcceptance.inspectContract(s,{mode:'content',managedMedia:true}),source);
   const positive=!['defaultStock','grid','random','dynamic'].includes(name);assert.equal(result.isValid,positive,name);
   if(positive)assert.equal(result.serialized,source);
   assert.equal((await page.evaluate(s=>window.quillAcceptance.inspectContract(s,{mode:'part',managedMedia:false}),source)).isValid,false);
  }
  check('Six actual pinned stock Gallery fixtures byte-roundtrip; four unsupported source modes and layout Gallery rejected');
  if(dock){const rail=page.locator('#test-editor-rail');await rail.getByRole('searchbox',{name:'Search',exact:true}).fill('Gallery');await rail.getByRole('option',{name:'Gallery',exact:true}).click();}
  else {await frame.locator('p[contenteditable=true]').click();await page.keyboard.insertText('/gallery');await page.getByText('Gallery',{exact:true}).filter({visible:true}).last().waitFor();await page.keyboard.press('Enter');}
  await frame.getByRole('button',{name:'Media Library',exact:true}).click();
  await page.getByRole('dialog',{name:'Choose images'}).waitFor();
  await page.getByRole('button',{name:'Select Kernel sample'}).click();await page.getByRole('button',{name:'Select Wide sample'}).click();
  await page.getByRole('button',{name:'Move Wide sample earlier'}).click();
  await page.getByRole('button',{name:'Select 2 images',exact:true}).click();await children().nth(1).waitFor();
  assert.deepEqual(ids(await canonical()),[77,42]);assert.match(await status(),/Valid/);assert.match(await canonical(),/"captionPosition":"outside","linkTo":"none","sizeSlug":"full"/);await save();
  check('Native '+(dock?'docked Library':'slash')+' Gallery and actual ordered managed picker creates exact two full/no-link children in chosen order');
  // Separate actual stock probe replays original callback through native Add menu.
  await page.addInitScript(({seed,items})=>{localStorage.setItem('quill-phase2-fixture:managedImage',seed);window.__quillStockGalleryProbe=items},{seed:fixture('threeRepeat'),items:[42,77,42,88].map(id=>selection(sourceById.get(id)))});
  await page.goto(editorOrigin+mode+'&stockGalleryProbe=1');await children().nth(2).waitFor();
  const originalStock=await selectedIds();await openParent();await openAdd();await children().nth(3).waitFor();
  const stock=await selectedIds();assert.deepEqual(stock.slice(0,3),[originalStock[1],originalStock[0],originalStock[2]]);
  check('Actual native stock Add callback reorders noncontiguous repeat 42/77/42 to 77/42/42 (diagnostic only)');
  // Real product native Add uses ordered multi picker and append, not probe.
  await page.goto(editorOrigin+mode);await children().nth(2).waitFor();const original=await selectedIds(),before=await canonical();
  await openParent();await openAdd();const dialog=page.getByRole('dialog',{name:'Choose images'});await dialog.waitFor();
  assert.match(await dialog.innerText(),/3 existing images stay in their current order/);
  await page.getByRole('button',{name:'Select Third sample'}).click();await page.getByRole('button',{name:'Add 1 image',exact:true}).click();await children().nth(3).waitFor();
  assert.deepEqual((await selectedIds()).slice(0,3),original);assert.deepEqual(ids(await canonical()),[42,77,42,88]);assert.deepEqual(childBytes(await canonical()).slice(0,3),childBytes(before));assert.match(await status(),/Valid/);
  check('Kern actual native Add preserves all repeated existing child identities and exact per-use bytes');
  await selectOutline(children().first());await page.locator('.block-editor-block-toolbar').getByRole('button',{name:'Options',exact:true}).click();await page.getByRole('menuitem',{name:/Duplicate/}).click();await children().nth(4).waitFor();
  const dup=(await selectedIds())[1];assert.notEqual(dup,original[0]);assert.deepEqual(ids(await canonical()),[42,42,77,42,88]);
  await page.getByRole('button',{name:'Move right',exact:true}).click();assert.equal((await selectedIds())[2],dup);assert.deepEqual(ids(await canonical()),[42,77,42,42,88]);
  if(dock)assert.ok(await page.locator('#test-block-inspector #kern-image-settings').isVisible());
  await page.getByRole('textbox',{name:'Alternative text',exact:true}).fill('Different use of the kernel');await page.getByRole('combobox',{name:'Aspect ratio'}).click();await page.getByRole('option',{name:'Wide (16:9)',exact:true}).click();
  await page.getByRole('radio',{name:'Contain',exact:true}).click();
  assert.match(childBytes(await canonical())[2],/object-fit:contain/);
  assert.equal(await children().nth(2).locator('img').evaluate(i=>getComputedStyle(i).objectFit),'contain');
  await page.getByRole('radio',{name:'Cover',exact:true}).click();
  assert.match(childBytes(await canonical())[2],/object-fit:cover/);
  const left=page.getByRole('spinbutton',{name:'Focal point left position',exact:true});await left.fill('20');await left.press('Tab');
  const top=page.getByRole('spinbutton',{name:'Focal point top position',exact:true});await top.fill('80');await top.press('Tab');
  await page.getByRole('button',{name:'Add caption',exact:true}).click();const cap=children().nth(2).locator('figcaption[contenteditable=true]');await cap.click();await page.keyboard.insertText('Distinct gallery use.');
  const changed=childBytes(await canonical());assert.equal(changed[0],childBytes(before)[0]);assert.equal(changed[1],childBytes(before)[1]);assert.equal(changed[3],childBytes(before)[2]);assert.match(changed[2],/Different use of the kernel/);assert.match(changed[2],/object-position:20% 80%/);assert.match(changed[2],/Distinct gallery use/);
  await save();check('Actual native Duplicate, Move right and per-occurrence alt/fit/focal/caption edits preserve other same-asset uses');
  await selectOutline(children().nth(2));await page.locator('.block-editor-block-toolbar').getByRole('button',{name:'Options',exact:true}).click();await page.getByRole('menuitem',{name:/Delete/}).click();assert.equal(await children().count(),4);assert.deepEqual(ids(await canonical()),[42,77,42,88]);
  await openParent();
  // Traverse the actual adjacent native editor action by keyboard: the
  // selected Gallery floating toolbar can overlap global controls in this
  // disposable harness. Never force a click through the overlay.
  await page.getByRole('button',{name:'Block tools',exact:true}).focus();await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement?.textContent?.trim()),'Gallery settings');await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.activeElement?.id==='kern-gallery-settings');
  if(dock)assert.ok(await page.locator('#test-block-inspector #kern-gallery-settings').isVisible());
  await page.getByRole('checkbox',{name:'Crop images to fit'}).check();
  assert.match(await canonical(),/columns-2 is-cropped/);
  const col=page.getByRole('spinbutton',{name:'Columns',exact:true});await col.fill('3');await col.press('Tab');assert.match(await canonical(),/"columns":3/);
  await frame.locator('figcaption.blocks-gallery-caption[contenteditable=true]').click();await page.keyboard.press('End');await page.keyboard.insertText(' Edited.');
  assert.match(await canonical(),/Gallery <strong>caption<\/strong>\. Edited\./);await save();
  const final=await canonical();await page.getByRole('button',{name:'Reopen saved'}).click();await children().nth(3).waitFor();assert.equal(await canonical(),final);assert.deepEqual(ids(final),[42,77,42,88]);
  check('Native Delete removes only selected occurrence, Gallery crop/column and native parent caption save and reopen exactly');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  check('No browser errors or unexpected WordPress/remote HTTP');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
