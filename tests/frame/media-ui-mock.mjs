// Actual Chromium tests of the real Studio media bundle and picker component
// against a loopback-only synthetic API. Not actual Laravel/Press integration.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {deflateSync} from 'node:zlib';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {launchBrowser}=require('../browser-tools/launch.cjs');
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const publicDir=path.join(project,'public');
const manifest=JSON.parse(await readFile(path.join(publicDir,'build/manifest.json'),'utf8'));
const pickerManifest=JSON.parse(await readFile(path.join(publicDir,'build/media-picker-test/manifest.json'),'utf8'));
const main=manifest['resources/js/kern/main.tsx'],picker=pickerManifest['tests/frame/media-picker-harness.tsx'];
assert(main&&picker,'Build both actual app and test-only media picker fixture.');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// Test-only tiny deterministic PNG bytes; no files/binaries in source.
function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function chunk(type,data){const name=Buffer.from(type),length=Buffer.alloc(4),checksum=Buffer.alloc(4);length.writeUInt32BE(data.length);checksum.writeUInt32BE(crc32(Buffer.concat([name,data])));return Buffer.concat([length,name,data,checksum]);}
function png(seed,w=32,h=24){const head=Buffer.alloc(13);head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=2;const rows=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*(w*3+1)+1+x*3;rows[i]=(seed*29+x*3)%256;rows[i+1]=(seed*71+y*5)%256;rows[i+2]=(seed*13+x+y)%256;}return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);}
const types=[{type:'page',label:'Page',plural_label:'Pages',path_prefix:'/',active:true,schema_version:1,fields:[]},{type:'article',label:'Article',plural_label:'Articles',path_prefix:'/news',active:true,schema_version:1,fields:[]}];
const records=new Map(),blobs=new Map();let nextId=1,publisher=true,corruptNext=false,companionFault=null,ambiguousNext=false;
const defaultLimits={max_upload_bytes:8388608,max_dimension:4096,max_pixels:16777216};
let configured={...defaultLimits},limitReads=0,uploadPosts=0,malformedLimits=false,malformedListLimits=false,hostLimitNext=false;
function make(title,alt,bytes){const id=nextId++,digest=sha(bytes),src='/media/'+digest+'/'+digest+'.png';
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  const renditions=[320,768,1280].filter(w=>w<width).map(w=>{
    const h=Math.max(1,Math.round(height*w/width)),companion=png(Number.parseInt(digest.slice(0,2),16),w,h),hash=sha(companion),path='/media/'+digest+'/'+hash+'.png';
    blobs.set(path,companion);return {path,width:w,height:h,mime:'image/png',sha256:hash};
  });
  const item={id,title,default_alt:alt,mime:'image/png',width,height,src,original_sha256:digest,renditions,retired:false,created_at:'2026-12-29T10:00:00Z'};
  records.set(id,item);blobs.set(src,bytes);return item;}
for(let n=1;n<=125;n++)make('Image '+String(n).padStart(3,'0'),'Default alt '+n,n===125?png(n,1600,900):png(n));
const caps=()=>({can_upload:true,can_retire:publisher});
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
const html=(res,status,body)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(body);};
function appPage(bundle,prefix,element){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="csrf-token" content="synthetic-test-only">'+(bundle.css??[]).map(c=>'<link rel="stylesheet" href="'+prefix+c+'">').join('')+'</head><body>'+element+'<script type="module" src="'+prefix+bundle.file+'"></script></body></html>';}
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  try{
    if(url.pathname==='/admin/media')return html(res,200,appPage(main,'/build/','<div id="kern-app" data-media-directory="1" data-can-view-media="1"></div>'));
    if(url.pathname==='/picker-test')return html(res,200,appPage(picker,'/build/media-picker-test/','<div id="media-test"></div>'));
    if(url.pathname==='/api/v1/content-types')return json(res,200,{types});
    if(url.pathname==='/api/v1/media/limits'&&req.method==='GET'){limitReads++;const value=malformedLimits?{...configured,max_upload_bytes:0}:configured;malformedLimits=false;return json(res,200,value);}
    if(url.pathname==='/api/v1/media'&&req.method==='GET'){
      const q=url.searchParams.get('q')?.toLowerCase()??'',status=url.searchParams.get('status')??'active';
      const visible=[...records.values()].filter(r=>(status==='all'||(status==='retired')===r.retired)&&r.title.toLowerCase().includes(q)).sort((a,b)=>b.id-a.id);
      const per_page=Number(url.searchParams.get('per_page')??25),last_page=Math.max(1,Math.ceil(visible.length/per_page)),page=Math.min(last_page,Number(url.searchParams.get('page')??1));
      const items=visible.slice((page-1)*per_page,page*per_page);
      if(corruptNext&&items.length){corruptNext=false;items[0]={...items[0],src:'https://invalid.example/image.png'};}
      if(companionFault&&items.length){
        const first=items[0];const renditions=companionFault==='primary'?[{path:first.src,width:first.width,height:first.height,mime:first.mime,sha256:first.original_sha256}]:
          companionFault==='missing'?first.renditions.slice(1):companionFault==='ratio'?first.renditions.map((r,i)=>i===0?{...r,height:r.height+10}:r):[...first.renditions].reverse();
        items[0]=companionFault==='missing-original'?Object.fromEntries(Object.entries(first).filter(([key])=>key!=='original_sha256')):{...first,renditions};companionFault=null;
      }
      const limits=malformedListLimits?{...configured,max_dimension:0}:configured;malformedListLimits=false;
      return json(res,200,{items,limits,pagination:{page,per_page,total:visible.length,last_page},capabilities:caps()});
    }
    if(url.pathname==='/api/v1/media'&&req.method==='POST'){
      uploadPosts++;if(hostLimitNext){hostLimitNext=false;res.writeHead(413,{'Content-Type':'text/plain'});res.end('Request too large');return;}
      assert.equal(req.headers['x-csrf-token'],'synthetic-test-only');
      const request=new Request('http://127.0.0.1'+req.url,{method:'POST',headers:req.headers,body:Readable.toWeb(req),duplex:'half'}),data=await request.formData();
      const file=data.get('file'),title=String(data.get('title')),alt=String(data.get('default_alt'));
      assert(file instanceof File);const bytes=Buffer.from(await file.arrayBuffer());await new Promise(r=>setTimeout(r,350));
      if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return json(res,422,{message:'Synthetic invalid image',errors:{file:['Invalid image signature.']}});
      const digest=sha(bytes),existing=[...records.values()].find(r=>r.original_sha256===digest);
      if(existing)return json(res,200,existing);
      const item=make(title,alt,bytes);
      if(ambiguousNext){ambiguousNext=false;return json(res,500,{message:'Synthetic response loss after save'});}
      return json(res,201,item);
    }
    const itemMatch=url.pathname.match(/^\/api\/v1\/media\/(\d+)(\/retire)?$/);
    if(itemMatch){const item=records.get(Number(itemMatch[1]));if(!item)return json(res,404,{});
      if(!itemMatch[2]&&req.method==='GET')return json(res,200,item);
      if(itemMatch[2]&&req.method==='POST'){assert.equal(req.headers['x-csrf-token'],'synthetic-test-only');if(!publisher)return json(res,403,{});item.retired=true;return json(res,200,item);}
    }
    if(blobs.has(url.pathname)){res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});return res.end(blobs.get(url.pathname));}
    const file=path.resolve(publicDir,'.'+url.pathname);
    if(file.startsWith(publicDir+path.sep)&&url.pathname.startsWith('/build/')){const mime=url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.css')?'text/css':'application/octet-stream';res.writeHead(200,{'Content-Type':mime});return res.end(await readFile(file));}
    res.writeHead(404);res.end();
  }catch(e){console.error('Synthetic media API failure:',e.message);res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await launchBrowser();
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  const external=[],errors=[];
  await context.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===base||['blob:','data:','about:'].includes(u.protocol))return route.continue();external.push(u.origin);return route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  const shotDir=process.env.FRAME_SCREENSHOTS;if(shotDir)await mkdir(shotDir,{recursive:true});
  const shot=async name=>{if(shotDir)await page.screenshot({path:path.join(shotDir,name+'.png')});};
  await page.goto(base+'/admin/media');await page.getByRole('heading',{name:'Media',exact:true}).waitFor();
  await page.getByText('Showing 1–25 of 125 · Newest first',{exact:true}).waitFor();
  assert.deepEqual(await page.getByRole('navigation',{name:'Content types'}).getByRole('link').allTextContents(),['Pages','Articles']);
  assert.equal(await page.getByRole('link',{name:'Media',exact:true}).getAttribute('aria-current'),'page');
  const navWidth=await page.locator('.studio-nav-pane').evaluate(el=>el.getBoundingClientRect().width);
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('href')),'#main-content');
  assert.equal(await page.locator('.studio-nav-pane').evaluate(el=>el.getBoundingClientRect().width),navWidth,'Focused skip link must not reflow the admin grid');
  await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement?.id),'main-content');
  assert(await page.evaluate(()=>document.querySelector('main h1').getBoundingClientRect().top>=document.querySelector('.studio-topbar').getBoundingClientRect().bottom-1),'Skip target heading must not be obscured by sticky chrome');
  await shot('media-grid-desktop');
  await page.getByRole('button',{name:'View Image 125',exact:true}).click();
  await page.getByRole('complementary',{name:'Image details'}).getByText('320 px, 768 px, 1280 px, 1600 px (original)',{exact:true}).waitFor();
  await page.getByLabel('Search media',{exact:true}).fill('Image 125');
  await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('button',{name:'View Image 125',exact:true}).waitFor();
  for(const fault of ['missing','ratio','order','missing-original']){
    companionFault=fault;await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('heading',{name:'Media unavailable'}).waitFor();
    await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('button',{name:'View Image 125',exact:true}).waitFor();
  }
  await page.getByLabel('Search media',{exact:true}).fill('');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('Showing 1–25 of 125 · Newest first',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('Showing 26–50 of 125 · Newest first',{exact:true}).waitFor();
  await page.getByRole('button',{name:'List',exact:true}).click();await page.getByRole('table').waitFor();
  await page.getByLabel('Search media',{exact:true}).fill('Image 001');await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('button',{name:'View Image 001',exact:true}).click();
  await page.getByRole('complementary',{name:'Image details'}).getByText('Default alt 1',{exact:true}).waitFor();
  await page.getByRole('complementary',{name:'Image details'}).getByText('32 px (original)',{exact:true}).waitFor();
  companionFault='primary';await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('heading',{name:'Media unavailable'}).waitFor();
  await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('button',{name:'View Image 001',exact:true}).waitFor();
  await page.getByRole('button',{name:'Grid',exact:true}).click();assert.equal(await page.getByRole('button',{name:'View Image 001',exact:true}).getAttribute('aria-pressed'),'true');
  // Corrupt nonlocal path never reaches an image element.
  corruptNext=true;await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('heading',{name:'Media unavailable'}).waitFor();
  await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('button',{name:'View Image 001',exact:true}).waitFor();
  async function openUpload(title,bytes,alt=''){
    await page.getByRole('button',{name:'Upload image',exact:true}).click();const form=page.getByRole('form',{name:'Upload image'});
    await form.getByLabel('Image file',{exact:true}).setInputFiles({name:'test-image.png',mimeType:'image/png',buffer:bytes});
    await form.getByLabel('Image title',{exact:true}).fill(title);await form.getByLabel('Default alt text (optional)',{exact:true}).fill(alt);
    await form.getByRole('button',{name:'Upload file',exact:true}).click();return form;
  }
  const initialPosts=uploadPosts,initialReads=limitReads;
  // The displayed list limit may have changed since loading. Check before each POST.
  configured={max_upload_bytes:64,max_dimension:1024,max_pixels:524288};
  let upload=await openUpload('Exceeds current deployment cap',png(200));
  await upload.getByText('Choose an image up to 64 bytes.',{exact:true}).waitFor();
  await upload.getByText(/64 bytes.*1,024 px.*524,288 total pixels/).waitFor();
  assert.equal(uploadPosts,initialPosts);assert.equal(limitReads,initialReads+1);
  await upload.getByRole('button',{name:'Close upload',exact:true}).click();
  configured={...defaultLimits};malformedLimits=true;
  upload=await openUpload('Invalid deployment config',png(200));
  await upload.getByText('Current upload limits could not be verified. No upload was started. Retry after refreshing the library.',{exact:true}).waitFor();
  assert.equal(uploadPosts,initialPosts);assert.equal(limitReads,initialReads+2);
  await upload.getByRole('button',{name:'Close upload',exact:true}).click();
  malformedListLimits=true;await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('heading',{name:'Media unavailable'}).waitFor();
  await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('button',{name:'View Image 001',exact:true}).waitFor();
  hostLimitNext=true;const before413=uploadPosts;
  upload=await openUpload('Host limit despite configured cap',png(200));
  await upload.getByText(/HTTP 413.*8 MiB configured cap.*server or proxy upload limit/).waitFor();
  assert.equal(uploadPosts,before413+1);
  assert(await upload.getByRole('button',{name:'Upload file',exact:true}).isEnabled());
  await upload.getByRole('button',{name:'Close upload',exact:true}).click();
  upload=await openUpload('Rejected image',Buffer.from('not a png'));
  await upload.getByText('Invalid image signature.',{exact:true}).waitFor();
  await upload.getByRole('button',{name:'Close upload',exact:true}).click();
  await openUpload('Unique uploaded image',png(200),'One suggestion');
  await page.getByText('Image added to the library.',{exact:true}).waitFor();assert.equal(records.size,126);
  const unique=[...records.values()].find(r=>r.title==='Unique uploaded image');assert(unique);
  await openUpload('Should not overwrite',png(200),'Different alt');
  await page.getByText('An identical image already exists.',{exact:false}).waitFor();assert.equal(records.size,126);assert.equal(unique.default_alt,'One suggestion');
  ambiguousNext=true;upload=await openUpload('Uncertain saved image',png(201));
  await upload.getByText('Upload could not be confirmed.',{exact:false}).waitFor();assert(await upload.getByRole('button',{name:'Upload file',exact:true}).isDisabled());
  await upload.getByRole('button',{name:'Refresh library',exact:true}).click();
  await page.getByRole('button',{name:'View Uncertain saved image',exact:true}).waitFor();await upload.getByRole('button',{name:'Close upload',exact:true}).click();
  await page.getByRole('button',{name:'View Unique uploaded image',exact:true}).click();
  await page.getByRole('button',{name:'Retire image…',exact:true}).click();const retire=page.getByRole('dialog',{name:'Retire image',exact:true});
  await retire.getByRole('button',{name:'Retire image',exact:true}).click();await page.getByText('Image retired. Existing uses remain unchanged.',{exact:true}).waitFor();assert(unique.retired);
  await page.getByLabel('Media state',{exact:true}).selectOption('retired');await page.getByRole('button',{name:'View Unique uploaded image',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Retire image…',exact:true}).count(),0);
  await page.setViewportSize({width:390,height:844});await shot('media-list-mobile');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole('button',{name:'View Unique uploaded image',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.textContent==='Image details');
  await page.getByRole('button',{name:'Back to images',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='View Unique uploaded image');
  publisher=false;await page.goto(base+'/admin/media');await page.getByRole('button',{name:'View Uncertain saved image',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Retire image…',exact:true}).count(),0);
  await page.goto(base+'/picker-test');const trigger=page.getByRole('button',{name:'Open image picker',exact:true});await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Choose an image'});await dialog.waitFor();assert.equal(await dialog.getByLabel('Search media',{exact:true}).evaluate(el=>el===document.activeElement),true);
  await shot('media-picker-mobile');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await dialog.getByLabel('Search media',{exact:true}).fill('Unique uploaded image');await dialog.getByRole('button',{name:'Search',exact:true}).click();await dialog.getByRole('heading',{name:'No matching images'}).waitFor();
  await dialog.getByLabel('Search media',{exact:true}).fill('Image 002');await dialog.getByRole('button',{name:'Search',exact:true}).click();await dialog.getByRole('button',{name:'Select Image 002',exact:true}).click();
  records.get(2).retired=true;
  await dialog.getByRole('button',{name:'Select image',exact:true}).click();await dialog.getByText('This image is no longer available for new use.',{exact:false}).waitFor();
  await dialog.getByLabel('Search media',{exact:true}).fill('Image 003');await dialog.getByRole('button',{name:'Search',exact:true}).click();await dialog.getByRole('button',{name:'Select Image 003',exact:true}).click();
  await dialog.getByRole('button',{name:'Select image',exact:true}).click();await page.getByText('Chosen image ID 3: Image 003',{exact:true}).waitFor();await page.waitForFunction(()=>document.activeElement?.textContent==='Open image picker');
  const frame=page.frameLocator('iframe[title="Synthetic editor focus host"]');await frame.getByRole('button',{name:'Choose from canvas',exact:true}).click();await dialog.waitFor();await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.activeElement?.tagName==='IFRAME'&&document.activeElement.contentDocument?.activeElement?.id==='trigger');
  await page.getByRole('button',{name:'Open picker from closing menu',exact:true}).click();
  await dialog.waitFor();await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.activeElement?.textContent==='Contextual fallback');
  await page.setViewportSize({width:320,height:780});
  await page.getByRole('button',{name:'Open multi picker',exact:true}).click();
  const multi=page.getByRole('dialog',{name:'Choose images'});await multi.waitFor();
  const queue=multi.getByRole('region',{name:'Selected images'});await queue.waitFor();
  await multi.getByRole('button',{name:'Select Image 125',exact:true}).click();
  await multi.getByRole('button',{name:'Next',exact:true}).click();
  await multi.getByRole('button',{name:'Select Image 100',exact:true}).click();
  await multi.getByLabel('Search media',{exact:true}).fill('Image 011');
  await multi.getByRole('button',{name:'Search',exact:true}).click();
  await multi.getByRole('button',{name:'Select Image 011',exact:true}).click();
  assert.deepEqual(await queue.locator('.media-order-name').allTextContents(),['Image 125','Image 100','Image 011']);
  // Native focusable controls are real buttons, never drag-only.
  const earlier=queue.getByRole('button',{name:'Move Image 011 earlier',exact:true});await earlier.focus();await page.keyboard.press('Enter');
  assert.deepEqual(await queue.locator('.media-order-name').allTextContents(),['Image 125','Image 011','Image 100']);
  await queue.getByRole('button',{name:'Remove Image 100',exact:true}).click();
  await page.getByRole('dialog',{name:'Choose images'}).getByRole('button',{name:'Select 2 images',exact:true}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.body.scrollWidth<=innerWidth));
  await shot('gallery-picker-mobile');
  records.get(125).retired=true;
  await multi.getByRole('button',{name:'Select 2 images',exact:true}).click();
  await multi.getByText(/no longer available for new use and was removed/).waitFor();
  assert.equal(await page.getByText(/^New image IDs:/).count(),0);
  await multi.getByRole('button',{name:'Select 1 image',exact:true}).click();
  await page.getByText('New image IDs: 11',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent==='Open multi picker');
  // Existing duplicate and retired IDs count toward capacity but must never
  // be submitted as new assets. No old child/reorder behavior in this mock.
  await page.getByRole('button',{name:'Append gallery images',exact:true}).click();
  await multi.waitFor();await queue.getByText(/10 existing images stay in their current order/).waitFor();
  async function searchPick(title){await multi.getByLabel('Search media',{exact:true}).fill(title);await multi.getByRole('button',{name:'Search',exact:true}).click();return multi.getByRole('button',{name:'Select '+title,exact:true});}
  assert(await (await searchPick('Image 003')).isDisabled());
  await (await searchPick('Image 012')).click();await (await searchPick('Image 013')).click();
  assert(await (await searchPick('Image 014')).isDisabled());
  await multi.getByRole('button',{name:'Add 2 images',exact:true}).click();
  await page.getByText('New image IDs: 12, 13',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent==='Append gallery images');
  await page.getByRole('button',{name:'Append gallery images',exact:true}).click();
  await multi.waitFor();await (await searchPick('Image 014')).click();
  await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement?.textContent==='Append gallery images');
  await page.getByText('New image IDs: 12, 13',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS media synthetic browser: 125-record paging/search/grid/list, current configured limits checked before POST and malformed list/direct config rejected, distinct upstream HTTP 413, actual multipart XHR success/reject/dedup/uncertain refresh, retirement & role, strict path and exact original/companion DTO rejection, primary-only small image, active-only picker with retired race refusal, exact selection + parent/iframe focus restoration and connected-hidden trigger fallback, 390px reflow and details focus/return, ordered Gallery selections across paging/search, keyboard reorder/removal, stale retirement all-or-nothing, duplicate existing count, max cap, 320px reflow, append-only callback and cancel focus. Native Gutenberg integration and real media storage/renderer remain independent gate.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
