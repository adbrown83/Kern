#!/usr/bin/env node
'use strict';
// Native Gutenberg and Frame's real picker against mocked, disposable media API.
// Full authorization, upload normalization and publication are separately tested.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const { chromium }=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password);
const fixture=name=>fs.readFileSync(path.resolve(__dirname,'../../contracts/fixtures/kern-managed-image-'+name+'.html'),'utf8');
const hash='5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e';
const src='/media/'+hash+'/'+hash+'.png';
const item={id:42,title:'Kernel sample',default_alt:'A simple yellow kernel illustration',mime:'image/png',width:64,height:64,src,original_sha256:hash,renditions:[],retired:false,created_at:'2026-12-29T00:00:00Z'};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 const ctx=await browser.newContext({viewport:{width:1440,height:1050}});
 const page=await ctx.newPage(),unexpected=[],errors=[],reads=[],uploads=[];
 let limits={max_upload_bytes:8388608,max_dimension:4096,max_pixels:16777216};
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{const u=new URL(r.url());if((u.origin!==origin.origin&&!['data:','blob:','about:'].includes(u.protocol))||/\/wp(?:-json|-admin|\/v2)\/|kern-attachment-read/.test(u.pathname))unexpected.push(u.href)});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin.origin||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()});
 await ctx.route('**/api/v1/media**',r=>{
  const u=new URL(r.request().url());reads.push(u.pathname);
  if(r.request().method()==='POST'){
   uploads.push({precedingPath:reads.at(-2),csrf:r.request().headers()['x-csrf-token'],multipart:r.request().headers()['content-type']});
   return r.fulfill({status:200,json:item});
  }
  if(u.pathname.endsWith('/limits'))return r.fulfill({json:limits});
  return r.fulfill({json:u.pathname.endsWith('/42')?item:{limits,items:[item],pagination:{page:1,per_page:25,total:1,last_page:1},capabilities:{can_upload:true,can_retire:true}}});
 });
 const canvas=page.frameLocator('iframe[name=editor-canvas]');
 const canonical=()=>page.locator('#canonical').inputValue();
 const status=()=>page.locator('#harness-status').innerText();
 const save=async()=>{await page.getByRole('button',{name:'Save fixture',exact:true}).click();assert.match(await status(),/Valid \/ Clean/)};
 const checks=[];
 const check=s=>{checks.push(s);console.log('PASS',s)};
 try{
  await page.goto(origin.origin+'/?mode=managedImage');
  const p=canvas.locator('[data-type="core/paragraph"][contenteditable=true]');await p.click();await page.keyboard.insertText('/image');await page.getByText('1 result found, use up and down arrow keys to navigate.',{exact:true}).waitFor();await page.keyboard.press('Enter');
  await canvas.getByRole('button',{name:'Media Library',exact:true}).waitFor();
  assert.equal(await canvas.getByText('Insert from URL',{exact:true}).count(),0);
  assert.match(await status(),/Invalid/);
  await canvas.getByRole('button',{name:'Media Library',exact:true}).click();
  await page.getByRole('dialog',{name:'Choose an image'}).waitFor();
  await page.getByRole('button',{name:'Select Kernel sample'}).click();
  await page.getByRole('button',{name:'Select image',exact:true}).click();
  await canvas.locator('img').waitFor();assert.equal(await canonical(),fixture('base'));assert.match(await status(),/Valid/);await save();
  assert.ok(reads.filter(x=>x.endsWith('/42')).length>=2);
  check('Native slash Image and stock Media Library picker verify immutable attachment and save exact stock bytes');
  await canvas.locator('img').click();
  const alt=page.getByRole('textbox',{name:'Alternative text',exact:true});
  await alt.fill('Per-use contextual description');
  assert.ok((await canonical()).includes('alt="Per-use contextual description"'));
  await alt.fill('\u200b');assert.match(await status(),/Invalid/);
  await alt.fill('A simple yellow kernel illustration');assert.match(await status(),/Valid/);
  assert.equal(await page.getByRole('button',{name:'Add caption',exact:true}).isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Link',exact:true}).isVisible(),false);
  assert.equal(await page.getByRole('button',{name:'Align block',exact:true}).isVisible(),false);
  assert.equal(await canvas.locator('.components-resizable-box__handle:visible').count(),0);
  check('Actual native per-use alt editing, zero-width-only rejection and unsupported controls hidden');
  await page.getByRole('checkbox',{name:'Mark as decorative'}).check();
  assert.equal(await canonical(),fixture('decorative'));await save();
  await page.getByRole('button',{name:'Reopen saved'}).click();
  await canvas.locator('img').waitFor();assert.equal(await canonical(),fixture('decorative'));
  await canvas.locator('img').click();assert.ok(await page.getByRole('checkbox',{name:'Mark as decorative'}).isChecked());
  check('Explicit decorative toggle, exact role none/empty alt bytes and reopen');
  await page.getByRole('checkbox',{name:'Mark as decorative'}).uncheck();
  await page.getByRole('textbox',{name:'Alternative text',exact:true}).fill('A simple yellow kernel illustration');
  await page.getByRole('button',{name:'Replace',exact:true}).click();
  await page.getByText('Open Media Library',{exact:true}).click();
  await page.getByRole('dialog',{name:'Choose an image'}).waitFor();
  await page.getByRole('button',{name:'Select Kernel sample'}).click();
  await page.getByRole('button',{name:'Select image',exact:true}).click();
  await page.waitForTimeout(250);
  assert.equal(await canonical(),fixture('base'));
  check('Native Replace opens verified picker, no remote URL option, normal alt restored');
  // A malicious remote URL cannot enter the editor by a synthetic DOM drop.
  const before=await canonical();
  await canvas.locator('main.kern-content').evaluate(el=>{
    const data=new DataTransfer();data.setData('text/uri-list','https://example.invalid/forbidden.png');
    el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));
  });
  assert.equal(await canonical(),before);assert.match(await page.locator('.kern-editor').innerText(),/external image drops are not supported/);
  await canvas.locator('main.kern-content').evaluate(el=>{
    const data=new DataTransfer();data.setData('text/html','<img src="https://example.invalid/forbidden.png">');
    el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  });
  assert.equal(await canonical(),before);assert.match(await page.locator('.kern-editor').innerText(),/external image pastes are not supported/);
  // Exercise stock Upload with actual local PNG, mocked POST/normalized dedup response.
  await page.evaluate(()=>localStorage.removeItem('quill-phase2-fixture:managedImage'));
  await page.reload();await page.evaluate(()=>{const meta=document.createElement('meta');meta.name='csrf-token';meta.content='synthetic-loopback-test';document.head.append(meta)});
  const p2=canvas.locator('[data-type="core/paragraph"][contenteditable=true]');await p2.click();await page.keyboard.insertText('/image');await page.getByText('1 result found, use up and down arrow keys to navigate.',{exact:true}).waitFor();await page.keyboard.press('Enter');
  const fileInput=canvas.locator('input[type=file]').first();
  await fileInput.setInputFiles(path.resolve(__dirname,'../../public/fixtures/kern-sample.png'));
  await canvas.locator('img[src^="/media/"]').waitFor();
  assert.equal(uploads.length,1,'one confirmed upload only');
  assert.equal(uploads[0].precedingPath,'/api/v1/media/limits','native direct upload reads current site policy immediately before POST');
  assert.equal(uploads[0].csrf,'synthetic-loopback-test');assert.match(uploads[0].multipart,/multipart\/form-data/);
  assert.equal(await canonical(),fixture('base'));
  check('Native Upload reads live site limits, sends a single same-origin CSRF multipart request and uses verified deduplicated attachment');
  // Configure a stricter test-only byte ceiling than the genuine 303-byte
  // PNG; native direct upload must not rely on stale cached hard defaults.
  limits={...limits,max_upload_bytes:256};
  await page.evaluate(()=>localStorage.removeItem('quill-phase2-fixture:managedImage'));
  await page.reload();await page.evaluate(()=>{const meta=document.createElement('meta');meta.name='csrf-token';meta.content='synthetic-loopback-test';document.head.append(meta)});
  const p3=canvas.locator('[data-type="core/paragraph"][contenteditable=true]');await p3.click();await page.keyboard.insertText('/image');await page.getByText('1 result found, use up and down arrow keys to navigate.',{exact:true}).waitFor();await page.keyboard.press('Enter');
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/v1/media/limits')&&r.status()===200),canvas.locator('input[type=file]').first().setInputFiles(path.resolve(__dirname,'../../public/fixtures/kern-sample.png'))]);
  // A rejected upload clears the native temporary preview, returns to the
  // stock empty image placeholder, and never creates a persisted URL.
  await canvas.getByRole('button',{name:'Media Library',exact:true}).waitFor();
  await page.getByRole('status').filter({hasText:/Choose an image up to/}).waitFor();
  assert.equal(uploads.length,1,'configured smaller ceiling rejects before another upload POST');
  assert.equal(await canvas.locator('img[src^="/media/"]').count(),0);
  assert.match(await status(),/Invalid/);
  check('Native direct Upload visibly reports fresh lowered site byte limit without another multipart POST');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  check('External drop/paste block before network; no WordPress or third-party requests or browser errors');
  console.log(JSON.stringify({checks:checks.length,fixture:'native stock Image',mockMediaAPI:true,wordpressRequests:0,externalRequests:0}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
