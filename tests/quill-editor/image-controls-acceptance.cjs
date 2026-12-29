#!/usr/bin/env node
'use strict';
// Real stock Gutenberg control events and exact canonical reopening. Disposable
// loopback media API only; integrated app tests cover auth, storage/publication.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password);
const root=path.resolve(__dirname,'../..');
const dock=process.env.QUILL_DOCKED==='1';
const fixture=name=>fs.readFileSync(path.join(root,'contracts/fixtures',name+'.html'),'utf8');
const base=fixture('kern-managed-image-base'),body=base+'\n\n'+base;
const hash='5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e',src='/media/'+hash+'/'+hash+'.png';
const item={id:42,title:'Kernel sample',default_alt:'A simple yellow kernel illustration',mime:'image/png',width:64,height:64,src,original_sha256:hash,renditions:[],retired:false,created_at:'2026-12-29T00:00:00Z'};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 const ctx=await browser.newContext({viewport:{width:1440,height:1050}}),page=await ctx.newPage(),unexpected=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{const u=new URL(r.url());if((u.origin!==origin.origin&&!['data:','blob:','about:'].includes(u.protocol))||/\/wp(?:-json|-admin|\/v2)\/|kern-attachment-read/.test(u.pathname))unexpected.push(u.href)});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin.origin||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()});
 await ctx.route('**/api/v1/media/42',r=>r.fulfill({json:item}));
 await page.addInitScript(x=>{if(!localStorage.getItem('quill-phase2-fixture:managedImage'))localStorage.setItem('quill-phase2-fixture:managedImage',x)},body);
 const frame=page.frameLocator('iframe[name=editor-canvas]'),imgs=()=>frame.locator('figure img');
 const canonical=()=>page.locator('#canonical').inputValue(),status=()=>page.locator('#harness-status').innerText();
 const check=s=>console.log('PASS',s);
 const ratio=async name=>{await page.getByRole('combobox',{name:'Aspect ratio'}).click();await page.getByRole('option',{name,exact:true}).click()};
 const number=async(name,value)=>{const field=page.getByRole('spinbutton',{name,exact:true});await field.fill(String(value));await field.press('Tab')};
 const save=async()=>{await page.getByRole('button',{name:'Save fixture',exact:true}).click();assert.match(await status(),/Valid \/ Clean/)};
 try{
  await page.goto(origin.origin+'/?mode=managedImage'+(dock?'&dock=1':''));await imgs().first().waitFor();assert.equal(await canonical(),body);
  const names=['caption','width','height','custom','cropWide','cropContain','square','widthCrop','dimAuto','reset','focalOnly','dec','bothAuto','captionDec'];
  for(const name of names){
   const source=fixture('kern-image-control-'+name);
   const result=await page.evaluate(s=>window.quillAcceptance.inspectContract(s,{mode:'content',managedMedia:true}),source);
   assert.equal(result.isValid,name!=='captionDec',name+': '+result.issue);
   if(name!=='captionDec')assert.equal(result.serialized,source);
  }
  check('13 genuine pinned native canonical variants roundtrip; decorative caption rejected');
  await imgs().first().click();if(dock)assert.ok(await page.locator('#test-block-inspector #kern-image-settings').isVisible());await ratio('Wide (16:9)');
  await number('Focal point left position',25);await number('Focal point top position',75);
  assert.equal(await canonical(),fixture('kern-image-control-cropWide')+'\n\n'+base);
  await page.getByRole('radio',{name:'Contain',exact:true}).click();assert.match(await canonical(),/object-fit:contain;object-position:25% 75%/);
  await page.getByRole('radio',{name:'Cover',exact:true}).click();await number('Width',320);
  const prior=await canonical();assert.match(prior,/aspect-ratio:16\/9;object-fit:cover;object-position:25% 75%;width:320px;height:auto/);
  assert.equal(await page.getByRole('button',{name:'Edit image',exact:true}).isVisible(),false);
  assert.equal(await page.getByRole('button',{name:'Link',exact:true}).isVisible(),false);
  assert.equal(await page.getByRole('button',{name:'Align block',exact:true}).isVisible(),false);
  assert.equal(await frame.locator('.components-resizable-box__handle:visible').count(),0);
  check('Stock Aspect ratio, numeric focal fields, fit radios and pixel resize retain exact scoped image bytes');
  await page.getByRole('button',{name:'Add caption',exact:true}).click();
  const caption=frame.locator('figcaption[contenteditable=true]');await caption.click();await page.keyboard.insertText('A kernel caption.');
  const edited=await canonical();assert.match(edited,/<figcaption class="wp-element-caption">A kernel caption.<\/figcaption>/);
  assert.ok(edited.endsWith(base));await save();await page.getByRole('button',{name:'Reopen saved'}).click();await imgs().first().waitFor();assert.equal(await canonical(),edited);
  check('Actual native caption edit, save and exact reopening; second use of same immutable asset unchanged');
  await imgs().first().click();await page.getByRole('checkbox',{name:'Mark as decorative'}).check();
  assert.match(await canonical(),/isDecorative":true/);assert.match(await canonical(),/role="none"/);assert.doesNotMatch(await canonical(),/figcaption/);
  await page.getByRole('checkbox',{name:'Mark as decorative'}).uncheck();
  await page.getByRole('textbox',{name:'Alternative text',exact:true}).fill('A simple yellow kernel illustration');
  await ratio('Original');assert.match(await canonical(),/"focalPoint":{"x":0.25,"y":0.75}/);assert.doesNotMatch(await canonical(),/object-position:/);
  assert.ok((await canonical()).endsWith(base));await save();
  check('Native decorative toggle clears caption; Original fit hides dormant focal without mutating asset or second use');
  for(const attrs of [{width:'99999px'},{width:'1.5px'},{height:'2em'},{aspectRatio:'100/7'},{scale:'fill'},{focalPoint:{x:-1,y:.5}},{focalPoint:{x:0,y:1,z:1}},{caption:'<a href="/about">Unsupported link</a>'},{caption:'\u200b'}]){
   const result=await page.evaluate(({src,attrs})=>window.quillAcceptance.inspectContract(window.quillAcceptance.nativeImageMarkup({url:src,id:42,alt:'Kernel',sizeSlug:'full',...attrs}),{mode:'content',managedMedia:true}),{src,attrs});
   assert.equal(result.isValid,false,JSON.stringify(attrs));
  }
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  check('Rejected unsupported dimensions, ratio, fit, focal and caption; no WordPress/external requests or browser errors');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
