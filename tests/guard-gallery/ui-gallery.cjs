#!/usr/bin/env node
'use strict';
/** Gallery-only native acceptance. Fresh actual core runtime and static origin;
 * actual native controls, approved ordered picker, exact selected revisions. */
const assert=require('node:assert/strict');
const path=require('node:path');const fs=require('node:fs');const {randomUUID,createHash}=require('node:crypto');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const {compareGallery}=require('./gallery-parity.cjs');
const E=process.env,fix=path.resolve(E.GUARD_MEDIA_FIXTURE_ROOT||'missing');
const local=x=>{const u=new URL(x);assert(['http:','https:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);return u.origin;};
const hash=x=>createHash('sha256').update(x).digest('hex');
let count=0;const ck=(s,v)=>{assert(v,s);count++;console.log('PASS '+s);};
const empty='<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->';
const para=s=>'<!-- wp:paragraph -->\n<p>'+s+'</p>\n<!-- /wp:paragraph -->';
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');assert(fs.statSync(fix).isDirectory());
 const admin=local(E.GUARD_ADMIN_ORIGIN),pub=local(E.GUARD_STATIC_ORIGIN);assert.notEqual(admin,pub);
 const browser=await launchBrowser(),contexts=[],errors=[],invalid=[],external=[];
 async function ctx(){const c=await browser.newContext({viewport:{width:1280,height:900}});contexts.push(c);await c.route('**/*',r=>{const u=new URL(r.request().url());if([admin,pub].includes(u.origin)||['data:','blob:','about:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort();});return c;}
 function watch(p){p.on('pageerror',e=>errors.push(String(e)));p.on('console',m=>{if(/invalid block|block validation failed|unexpected or invalid content/i.test(m.text()))invalid.push(m.text());});}
 async function login(role,pw){const c=await ctx(),p=await c.newPage();watch(p);await p.goto(admin+'/login');await p.getByLabel('Email',{exact:true}).fill(role+'@kern.test');await p.getByLabel('Password',{exact:true}).fill(pw);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');return {c,p};}
 async function get(s,p){const r=await s.c.request.get(admin+p,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(r.status(),200,p);return r.json();}
 async function post(s,p,data,status=201){const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content');assert(token);const r=await s.c.request.post(admin+p,{headers:{accept:'application/json','x-csrf-token':token},data,maxRedirects:0});assert.equal(r.status(),status,p);return r.json();}
 const M='/api/v1/media',C='/api/v1/content',P='/api/v1/site/publications',frame=p=>p.frameLocator('iframe[name=editor-canvas]');
 const detail=(s,id)=>get(s,C+'/'+id);
 const create=(s,title,p,body=empty)=>post(s,C,{type:'page',title,path:p,fields:{},body,contract_version:1,...(p==='/404'?{seo:{noindex:true}}:{})});
 const publish=(s,items,version)=>post(s,P,{request_id:randomUUID(),selection:items.map(x=>({id:x.id,revision_id:x.draft.id})),archive_ids:[],layout_selection:[],...(version?{theme_version:version}:{})},200);
 async function staticBytes(v,p,n=200){const r=await v.request.get(pub+p,{maxRedirects:0});assert.equal(r.status(),n,p);return {bytes:await r.body(),headers:r.headers()};}
 async function upload(s,file,title,alt){
  const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content');
  const r=await s.c.request.post(admin+M,{headers:{accept:'application/json','x-csrf-token':token},multipart:{title,default_alt:alt,file:{name:file,mimeType:'image/png',buffer:fs.readFileSync(path.join(fix,file))}}});
  assert.equal(r.status(),201);return r.json();
 }
 const gallery=p=>frame(p).locator('[data-type="core/gallery"]');
 const children=p=>gallery(p).locator('[data-type="core/image"]');
 async function open(s,id){await s.p.goto(admin+'/admin/content/'+id);await frame(s.p).locator('main.kern-content [data-type]').first().waitFor({timeout:60000});}
 async function waitCount(p,n){for(let i=0;i<60;i++){if(await children(p).count()===n)return;await p.waitForTimeout(100);}assert.equal(await children(p).count(),n,'actual native Gallery direct image count');}
 async function order(p){return children(p).evaluateAll(els=>els.map(e=>e.querySelector('img')?.getAttribute('src')));}
 async function selectChild(p,index){
  const block=children(p).nth(index),img=block.locator('img').first();await img.scrollIntoViewIfNeeded();
  const point=await img.evaluate(el=>{
    const r=el.getBoundingClientRect(),w=el.ownerDocument.defaultView;
    const x=(Math.max(1,r.left)+Math.min(w.innerWidth-1,r.right))/2,y=(Math.max(1,r.top)+Math.min(w.innerHeight-1,r.bottom))/2;
    const hit=el.ownerDocument.elementFromPoint(x,y);
    return {x,y,same:!!hit&&hit.closest('[data-type="core/image"]')===el.closest('[data-type="core/image"]')};
  });
  const box=await p.locator('iframe[name=editor-canvas]').boundingBox(),v=p.viewportSize();assert(box&&point.same,'normal visible native child hit target belongs to exact occurrence');
  const x=box.x+point.x,y=box.y+point.y;assert(x>=0&&y>=0&&x<v.width&&y<v.height);
  await p.mouse.click(x,y);let selected=false;
  for(let i=0;i<50;i++){selected=await block.evaluate(el=>el.classList.contains('is-selected')||el.getAttribute('aria-selected')==='true');if(selected)break;await p.waitForTimeout(100);}
  assert(selected,'actual intended Gallery child selected');await p.getByRole('region',{name:'Image content settings'}).waitFor();return block;
 }
 async function chooseGallery(p,items,{reorder=false,append=false}={}){
  const d=p.getByRole('dialog',{name:'Choose images',exact:true});await d.waitFor({timeout:20000});
  for(const asset of items){
    await d.getByRole('searchbox',{name:'Search media',exact:true}).fill(asset.title);await d.getByRole('button',{name:'Search',exact:true}).click();
    const option=d.getByRole('button',{name:'Select '+asset.title,exact:true});await option.waitFor();await option.focus();await option.press('Enter');
    ck('native Gallery picker actual focused asset pressed '+asset.title,await option.getAttribute('aria-pressed')==='true');
  }
  if(reorder){const button=d.getByRole('button',{name:'Move '+items[1].title+' earlier',exact:true});await button.focus();await button.press('Enter');}
  const selected=d.getByRole('region',{name:'Selected images',exact:true});await selected.waitFor();
  const chosen=reorder?[...items].reverse():items;
  const text=await selected.innerText();assert(chosen.every(x=>text.includes(x.title)));if(chosen.length===2)assert(text.indexOf(chosen[0].title)<text.indexOf(chosen[1].title),'visible ordered selection exact');
  await d.getByRole('button',{name:(append?'Add ':'Select ')+items.length+' image'+(items.length===1?'':'s'),exact:true}).click();await d.waitFor({state:'hidden',timeout:30000});
 }
 async function selectParent(p){
  const f=frame(p),parent=f.locator('[data-type="core/gallery"]');
  const b=p.getByRole('button',{name:/Select parent block.*Gallery/i});
  if(await b.count())await b.first().click();
  else {
    // Native list view is an accessible route to explicit parent selection.
    const list=p.getByRole('button',{name:/List View|Document Overview/i});await list.first().click();
    const row=p.getByRole('button',{name:'Gallery',exact:true});await row.first().click();
  }
  assert(await parent.evaluate(e=>e.classList.contains('is-selected')||e.getAttribute('aria-selected')==='true'),'actual intended Gallery parent selection');
  return parent;
 }
 async function number(p,section,label,value){
   const ctl=section.getByRole('spinbutton',{name:label,exact:true});await ctl.waitFor();await ctl.fill(String(value));await ctl.press('Tab');
 }
 async function ratio(p,label){
   const ctl=p.getByRole('region',{name:'Image content settings'}).getByRole('combobox',{name:'Aspect ratio',exact:true});
   await ctl.waitFor();await ctl.click();await p.getByRole('option',{name:label,exact:true}).click();
 }
 async function caption(p,scope,text,isGallery=false){
   await p.getByRole('button',{name:'Add caption',exact:true}).click();
   const cap=scope.locator(isGallery?'figcaption.blocks-gallery-caption[contenteditable=true]':'figcaption[contenteditable=true]').first();await cap.waitFor();await cap.click();await p.keyboard.type(text);
 }
 function canonical(body){
   const parent=body.match(/<!-- wp:gallery (\{[^\n]+\}) -->/);
   assert(parent,'actual native Gallery parent comment');
   return {parent:JSON.parse(parent[1]),images:[...body.matchAll(/<!-- wp:image (\{[^\n]+\}) -->\n([^]*?)\n<!-- \/wp:image -->/g)].map(x=>({attrs:JSON.parse(x[1]),html:x[2]}))};
 }
 async function save(s,id,before){
   const wait=s.p.waitForResponse(r=>r.url()===admin+C+'/'+id+'/revisions'&&r.request().method()==='POST',{timeout:30000});await s.p.getByRole('button',{name:'Save draft',exact:true}).click();const r=await wait;assert.equal(r.status(),201);
   const saved=await detail(s,id);ck('actual native Gallery exact immutable body and no implicit publish',saved.draft.id!==before.draft.id&&saved.draft.body===r.request().postDataJSON().body&&saved.published_revision_id===before.published_revision_id);return saved;
 }
 try{
   const editor=await login('editor',E.GUARD_EDITOR_PASSWORD),publisher=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),visitor=await ctx(),p=editor.p;
   const a=await upload(editor,'primary.png','Guard gallery first','Guard album first suggestion');
   const b=await upload(editor,'collision-a.png','Guard gallery other','Guard album other suggestion');
   const privateAsset=await upload(editor,'private.png','Guard gallery withheld','Guard private suggestion');
   const home=await create(editor,'Guard native gallery','/'),fallback=await create(editor,'Guard fallback','/404',para('Guard not found'));
   const initial=await publish(publisher,[home,fallback],'0.1.0');assert.equal(initial.status,'published');
   const before=await detail(editor,home.id),old=await staticBytes(visitor,'/');assert.equal(before.published_revision_id,home.draft.id);
   await open(editor,home.id);const f=frame(p),paragraph=f.locator('p[contenteditable=true]').first();await paragraph.click();await p.keyboard.type('/gallery');
   const suggestions=f.getByRole('option',{name:'Gallery',exact:true});if(await suggestions.count())await suggestions.first().waitFor();else await p.getByRole('option',{name:'Gallery',exact:true}).first().waitFor();
   assert(await paragraph.evaluate(el=>el.ownerDocument.activeElement===el||el.contains(el.ownerDocument.activeElement)));
   await p.keyboard.press('Enter');await gallery(p).getByRole('button',{name:'Media Library',exact:true}).waitFor();await gallery(p).getByRole('button',{name:'Media Library',exact:true}).click();
   await chooseGallery(p,[a,b],{reorder:true});await waitCount(p,2);
   ck('native Gallery insertion exactly follows explicit picker order',JSON.stringify(await order(p))===JSON.stringify([b.src,a.src]));
   // Actual Gallery append and upload in the existing authorized picker.
   await selectChild(p,0);await selectParent(p);
   await p.getByRole('button',{name:'Add',exact:true}).click();
   await p.getByText('Open Media Library',{exact:true}).click();
   const picker=p.getByRole('dialog',{name:'Choose images',exact:true});await picker.waitFor();
   await picker.getByRole('button',{name:'Upload image',exact:true}).click();const form=picker.getByRole('form',{name:'Upload image',exact:true});await form.waitFor();
   await form.getByLabel('Image file',{exact:true}).setInputFiles(path.join(fix,'pager-09.png'));
   await form.getByLabel('Image title',{exact:true}).fill('Guard gallery appended upload');await form.getByLabel('Default alt text (optional)',{exact:true}).fill('Guard appended upload alt');
   const uploadedResponse=p.waitForResponse(r=>r.url()===admin+M&&r.request().method()==='POST',{timeout:90000});
   await form.getByRole('button',{name:'Upload file',exact:true}).click();const uploaded=await uploadedResponse;assert.equal(uploaded.status(),201);const c=await uploaded.json();
   await picker.getByRole('button',{name:'Add 1 image',exact:true}).waitFor();await picker.getByRole('button',{name:'Add 1 image',exact:true}).click();await picker.waitFor({state:'hidden'});await waitCount(p,3);
   ck('actual Gallery append uploaded new immutable ID without altering earlier order',JSON.stringify(await order(p))===JSON.stringify([b.src,a.src,c.src]));
   // Native selected child operation: duplicate same immutable asset then
   // remove only the extra appended occurrence, without mutating library.
   await selectChild(p,1);await p.keyboard.press('Control+Shift+D');await waitCount(p,4);
   ck('native duplicate produces independent repeated managed image occurrence',JSON.stringify(await order(p))===JSON.stringify([b.src,a.src,a.src,c.src]));
   await selectChild(p,3);await p.keyboard.press('Shift+Alt+Backspace');await waitCount(p,3);
   ck('native remove only selected uploaded occurrence leaves prior children',JSON.stringify(await order(p))===JSON.stringify([b.src,a.src,a.src]));
   const first=await selectChild(p,0);await p.getByLabel('Alternative text',{exact:true}).fill('Guard contextual other image');
   const second=await selectChild(p,1);await ratio(p,'Wide (16:9)');const settings=p.getByRole('region',{name:'Image content settings'});
   await settings.getByRole('radio',{name:'Contain',exact:true}).click();await number(p,settings,'Focal point left position',75);await number(p,settings,'Focal point top position',25);await number(p,settings,'Width',320);
   await caption(p,second,'Guard contextual Gallery child caption');await selectChild(p,1);await p.getByLabel('Alternative text',{exact:true}).fill('Guard first repeated alt');
   const third=await selectChild(p,2);await ratio(p,'Square (1:1)');await settings.getByRole('radio',{name:'Cover',exact:true}).click();await number(p,settings,'Focal point left position',25);await number(p,settings,'Focal point top position',75);
   await p.getByLabel('Mark as decorative',{exact:true}).check();
   // Select parent and exercise actual bounded parent settings.
   const parent=await selectParent(p);const gallerySettings=p.getByRole('region',{name:'Gallery settings',exact:true});await gallerySettings.waitFor();const columns=gallerySettings.getByRole('spinbutton',{name:'Columns',exact:true});await columns.waitFor();await columns.fill('2');await columns.press('Tab');
   const crop=gallerySettings.getByLabel('Crop images to fit',{exact:true});await crop.waitFor();if(await crop.isChecked())await crop.uncheck();
   await caption(p,parent,'Guard shared Gallery caption',true);
   // Prefer native directional mover, to prove authored child order actually
   // changes after insertion, independent from ordered picker.
   await selectChild(p,1);
   const mover=p.getByRole('button',{name:/^Move left$|^Move up$/i});await mover.first().waitFor();await mover.first().click();
   ck('native directional child mover reorders only exact selected occurrence',JSON.stringify(await order(p))===JSON.stringify([a.src,b.src,a.src]));
   const saved=await save(editor,home.id,before),data=canonical(saved.draft.body);
   assert.equal(data.images.length,3);assert.equal(data.parent.columns,2);assert.equal(data.parent.imageCrop,false);
   ck('actual exact child order and shared asset per-use independent state serialized',data.images[0].attrs.id===a.id&&data.images[1].attrs.id===b.id&&data.images[2].attrs.id===a.id&&data.images[0].html.includes('Guard first repeated alt')&&data.images[0].html.includes('Guard contextual Gallery child caption')&&data.images[2].attrs.isDecorative===true&&!data.images[2].html.includes('figcaption'));
   ck('actual parent Gallery caption serialized, old live origin unchanged',saved.draft.body.includes('Guard shared Gallery caption')&&hash((await staticBytes(visitor,'/')).bytes)===hash(old.bytes));
   await open(editor,home.id);await waitCount(p,3);
   ck('fresh actual native reopen retains ordered repeat child identities',JSON.stringify(await order(p))===JSON.stringify([a.src,b.src,a.src]));
   await selectChild(p,2);ck('fresh native repeated occurrence retains its explicit decorative state',await p.getByLabel('Mark as decorative',{exact:true}).isChecked());
   const selected=await publish(publisher,[saved]);assert.equal(selected.status,'published');
   const live=await staticBytes(visitor,'/');
   ck('actual selected public Gallery contains caption and contextual decorative semantics',live.bytes.toString().includes('Guard shared Gallery caption')&&live.bytes.toString().includes('Guard contextual Gallery child caption')&&live.bytes.toString().includes('role="none"'));
   for(const asset of [a,b])for(const r of [asset,...asset.renditions]){const rp=r.src||r.path;ck('exact selected original/companion bytes',hash((await staticBytes(visitor,rp)).bytes)===(r.sha256||r.original_sha256));}
   await staticBytes(visitor,c.src,404);await staticBytes(visitor,privateAsset.src,404);
   ck('removed upload and unselected private raster never create public asset',true);
   await open(editor,home.id);
   const context=await get(editor,C+'/'+home.id+'/context?revision_id='+saved.draft.id),publicPage=await visitor.newPage();watch(publicPage);const resp=await publicPage.goto(pub+'/',{waitUntil:'load'});assert.equal(resp.status(),200);
   const parity=await compareGallery({editorPage:p,publicPage,visitorContext:visitor,pub,context:context.context,caption:'Guard shared Gallery caption',uses:[
    {asset:a,alt:'Guard first repeated alt',decorative:false,caption:'Guard contextual Gallery child caption',styles:{objectFit:'contain',objectPosition:'75% 25%'}},
    {asset:b,alt:'Guard contextual other image',decorative:false},
    {asset:a,alt:'',decorative:true,styles:{objectFit:'cover',objectPosition:'25% 75%'}}
   ],onPass:ck});
   ck('all five matched actual native Gallery widths compared',parity.length===5);
   const rolled=await post(publisher,'/api/v1/site/rollbacks',{request_id:randomUUID(),release_id:initial.release_id},200);
   ck('actual rollback restores exact preceding public route bytes',rolled.status==='published'&&hash((await staticBytes(visitor,'/')).bytes)===hash(old.bytes));
   await staticBytes(visitor,a.src,404);await staticBytes(visitor,b.src,404);
   ck('no unexpected actual browser errors/invalid warning/nonlocal requests',errors.length===0&&invalid.length===0&&external.length===0);
   console.log(`GUARD GALLERY UI SUMMARY ${count} passed; zero raised failures. Bounded native Gallery only.`);
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{console.error(`GUARD GALLERY UI NOT PASSED after ${count}: ${e.message}`);process.exitCode=1;});
