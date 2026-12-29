'use strict';
// Actual configured lower cap, real library and native Image direct upload.
// No mock API or external media, no forced click or native store dispatch.
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const {randomUUID}=require('node:crypto');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env,expected={max_upload_bytes:100000,max_dimension:800,max_pixels:300000};
const local=s=>{const u=new URL(s);assert(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.pathname==='/'&&!u.username&&!u.password&&!u.search);return u.origin;};
const empty='<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->';
function crc32(bytes){let n=0xffffffff;for(const b of bytes){n^=b;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);}return(n^0xffffffff)>>>0;}
function paddedPNG(bytes,size){
  const end=bytes.subarray(-12);assert.equal(end.subarray(4,8).toString(),'IEND');
  const data=Buffer.alloc(size-bytes.length-12,120);Buffer.from('Comment\0').copy(data);
  const tag=Buffer.from('tEXt'),header=Buffer.alloc(4),crc=Buffer.alloc(4);header.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([tag,data])));
  const out=Buffer.concat([bytes.subarray(0,-12),header,tag,data,crc,end]);assert.equal(out.length,size);return out;
}
let count=0;const ck=(label,yes)=>{assert(yes,label);count++;console.log('PASS '+label);};
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');
 const origin=local(E.GUARD_ADMIN_ORIGIN),publicOrigin=local(E.GUARD_STATIC_ORIGIN);
 const fixtureRoot=path.resolve(E.GUARD_MEDIA_FIXTURE_ROOT),small=fs.readFileSync(path.join(fixtureRoot,'pager-09.png')),oversized=paddedPNG(small,100001);
 const browser=await launchBrowser(),contexts=[],posts=[],reads=[],errors=[],external=[];
 async function login(role,password){
   const c=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US'});contexts.push(c);
   await c.route('**/*',r=>{const u=new URL(r.request().url());if([origin,publicOrigin].includes(u.origin)||['data:','blob:','about:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort();});
   const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{if(r.url()===origin+'/api/v1/media'&&r.method()==='POST')posts.push(r);if(r.url()===origin+'/api/v1/media/limits'&&r.method()==='GET')reads.push(r);});
   await p.goto(origin+'/login');await p.getByLabel('Email',{exact:true}).fill(role+'@kern.test');await p.getByLabel('Password',{exact:true}).fill(password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');return {c,p};
 }
 async function get(s,url){const r=await s.c.request.get(origin+url,{headers:{Accept:'application/json'}});assert.equal(r.status(),200);return r.json();}
 async function post(s,url,data,status=201){const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content');const r=await s.c.request.post(origin+url,{headers:{Accept:'application/json','x-csrf-token':token},data});assert.equal(r.status(),status);return r.json();}
 try{
   const editor=await login('editor',E.GUARD_EDITOR_PASSWORD),publisher=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),p=editor.p;
   assert.deepEqual(await get(editor,'/api/v1/media/limits'),expected);
   await p.goto(origin+'/admin/media');await p.getByRole('button',{name:'Upload image',exact:true}).click();
   const form=p.getByRole('form',{name:'Upload image'});await form.waitFor();
   const copy=await form.innerText();ck('actual library upload copy shows configured integer byte side and total pixel caps',copy.includes('100,000 bytes')&&copy.includes('800 px per side')&&copy.includes('300,000 total pixels')&&!copy.includes('8 MiB'));
   await form.getByLabel('Image file',{exact:true}).setInputFiles({name:'lower-cap-plus-one.png',mimeType:'image/png',buffer:oversized});
   const read=p.waitForResponse(r=>r.url()===origin+'/api/v1/media/limits');await form.getByRole('button',{name:'Upload file',exact:true}).click();assert.equal((await read).status(),200);
   await form.getByText('Choose an image up to 100,000 bytes.',{exact:true}).waitFor();
   ck('real fresh library limit check blocks plus-one bytes before any upload POST',posts.length===0&&reads.length>=1&&(await get(editor,'/api/v1/media')).items.length===0);
   await form.getByLabel('Image file',{exact:true}).setInputFiles({name:'accepted-small.png',mimeType:'image/png',buffer:small});
   await form.getByLabel('Image title',{exact:true}).fill('Guard accepted small');
   const accepted=p.waitForResponse(r=>r.url()===origin+'/api/v1/media'&&r.request().method()==='POST');await form.getByRole('button',{name:'Upload file',exact:true}).click();const ok=await accepted;assert.equal(ok.status(),201);const asset=await ok.json();
   await p.getByRole('button',{name:'View Guard accepted small',exact:true}).waitFor();
   ck('real file under lower cap accepted by library',posts.length===1&&asset.width>0&&asset.width<=800);
   const home=await post(editor,'/api/v1/content',{type:'page',title:'Guard upload cap home',path:'/',fields:{},body:empty,contract_version:1});
   const fallback=await post(editor,'/api/v1/content',{type:'page',title:'Guard fallback',path:'/404',fields:{},body:empty,seo:{noindex:true},contract_version:1});
   await post(publisher,'/api/v1/site/publications',{request_id:randomUUID(),theme_version:'0.1.0',selection:[home,fallback].map(x=>({id:x.id,revision_id:x.draft.id})),archive_ids:[],layout_selection:[]},200);
   await p.goto(origin+'/admin/content/'+home.id);const f=p.frameLocator('iframe[name=editor-canvas]'),para=f.locator('p[contenteditable=true]').first();await para.waitFor({timeout:60000});await para.click();await p.keyboard.type('/image');
   const option=f.getByRole('option',{name:'Image',exact:true});
   if(!(await option.count()))await p.getByRole('option',{name:'Image',exact:true}).first().waitFor();else await option.first().waitFor();
   assert(await para.evaluate(el=>el.ownerDocument.activeElement===el||el.contains(el.ownerDocument.activeElement)));
   await p.keyboard.press('Enter');const native=f.locator('[data-type="core/image"]').first();await native.getByRole('button',{name:'Media Library',exact:true}).waitFor();
   const capRead=p.waitForResponse(r=>r.url()===origin+'/api/v1/media/limits');
   await native.locator('input[type=file]').first().setInputFiles({name:'native-lower-cap-plus-one.png',mimeType:'image/png',buffer:oversized});const cap=await capRead;assert.equal(cap.status(),200);assert.deepEqual(await cap.json(),expected);
   await p.getByText('Choose an image up to 100,000 bytes.',{exact:true}).waitFor();
   ck('real native direct file path freshly checks and visibly reports configured smaller cap without POST',posts.length===1&&!(await native.locator('img[src^="/media/"]').count())&&(await get(editor,'/api/v1/content/'+home.id)).draft.id===home.draft.id);
   ck('no unapproved media rows/external requests or unexpected browser errors', (await get(editor,'/api/v1/media')).items.length===1&&external.length===0&&errors.length===0);
   console.log('GUARD ACTUAL LOWER MEDIA UI SUMMARY '+count+' passed; zero raised failures.');
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{console.error('GUARD ACTUAL LOWER MEDIA UI NOT PASSED after '+count+': '+e.message);process.exitCode=1;});
