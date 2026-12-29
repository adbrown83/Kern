#!/usr/bin/env node
'use strict';
// Native Image pick/replace cancellation focus at actual compact viewport.
// Pair with Frame's verified modal restoration and popover placement fixes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password);
const base=fs.readFileSync(path.resolve(__dirname,'../../contracts/fixtures/kern-managed-image-base.html'),'utf8');
const hash='5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e',src='/media/'+hash+'/'+hash+'.png';
const item={id:42,title:'Kernel sample',default_alt:'A simple yellow kernel illustration',mime:'image/png',width:64,height:64,src,original_sha256:hash,renditions:[],retired:false,created_at:'2026-12-29T00:00:00Z'},limits={max_upload_bytes:8388608,max_dimension:4096,max_pixels:16777216};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const ctx=await browser.newContext({viewport:{width:320,height:900}}),page=await ctx.newPage();
  await ctx.route('**/api/v1/media**',r=>{const u=new URL(r.request().url());return r.fulfill({json:u.pathname.endsWith('/42')?item:u.pathname.endsWith('/limits')?limits:{limits,items:[item],pagination:{page:1,per_page:25,total:1,last_page:1},capabilities:{can_upload:true,can_retire:true}}})});
  await page.goto(origin.origin+'/?mode=managedImage');
  const canvas=page.frameLocator('iframe[name=editor-canvas]');
  const p=canvas.locator('[data-type="core/paragraph"][contenteditable=true]');await p.click();await page.keyboard.insertText('/image');await page.getByText('1 result found, use up and down arrow keys to navigate.',{exact:true}).waitFor();await page.keyboard.press('Enter');
  const insert=canvas.getByRole('button',{name:'Media Library',exact:true});await insert.click();
  let dialog=page.getByRole('dialog',{name:'Choose an image'});await dialog.waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>{const d=document.querySelector('iframe[name="editor-canvas"]')?.contentDocument;return d?.activeElement?.textContent?.trim()==='Media Library'});
  console.log('PASS initial native Image chooser Escape restores exact visible insertion button');
  await insert.click();await dialog.waitFor();await page.getByRole('button',{name:'Select Kernel sample'}).click();await page.getByRole('button',{name:'Select image',exact:true}).click();await dialog.waitFor({state:'hidden'});
  const image=canvas.locator('figure[data-type="core/image"]'),id=await image.getAttribute('data-block');assert.ok(id);
  // The actual stock root is an authored selectable hit target, even when its
  // native resizable overlay is layered above the img.
  await image.click();await page.getByRole('button',{name:'Replace',exact:true}).click();
  await page.getByText('Open Media Library',{exact:true}).click();await dialog.waitFor();
  assert.ok(await dialog.getByRole('searchbox').evaluate(el=>el===el.ownerDocument.activeElement));
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(id=>{
   let active=document.activeElement;
   while(active?.tagName==='IFRAME')active=active.contentDocument?.activeElement;
   return !!active&&((active.textContent?.trim()==='Replace'&&active.closest('.block-editor-block-toolbar'))||
      (active.getAttribute('data-block')===id&&active.getAttribute('data-type')==='core/image'));
  },id,{timeout:10000});
  assert.equal(await page.locator('#canonical').inputValue(),base,'cancel does not mutate canonical selected Image');
  console.log('PASS compact native Replace picker Escape returns to exact selected Image or contextual toolbar, canonical unchanged');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
