#!/usr/bin/env node
'use strict';
/** Second native Image control acceptance. Fresh actual core runtime, real API
 * and static origin, matched native iframe/public authored geometry. */
const assert=require('node:assert/strict');
const path=require('node:path');const fs=require('node:fs');const {randomUUID,createHash}=require('node:crypto');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const {compareImageControls}=require('./image-parity.cjs');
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
 function baseImage(a,alt){const raw=fs.readFileSync(path.resolve(__dirname,'../../contracts/fixtures/kern-managed-image-base.html'),'utf8');return raw.replace('"id":42','"id":'+String(a.id)).replace('wp-image-42','wp-image-'+String(a.id)).replace('/media/5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e/5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e.png',a.src).replace('A simple yellow kernel illustration',alt);}
 async function open(s,id){
  await s.p.goto(admin+'/admin/content/'+id);
  await frame(s.p).locator('main.kern-content figure.wp-block-image img').first().waitFor({timeout:60000});
 }
 const imageBlocks=p=>frame(p).locator('[data-type="core/image"]');
 async function selectImage(p,index){
  const block=imageBlocks(p).nth(index),img=block.locator('img').first();
  await img.scrollIntoViewIfNeeded();
  // Use the actual visible authored pixel center, even when native
  // ResizableBox is the pointer hit target. Prove it belongs to this image,
  // then use an ordinary pointer click (never forced/store selection).
  const point=await img.evaluate(el=>{
    const r=el.getBoundingClientRect(),w=el.ownerDocument.defaultView;
    const x=(Math.max(1,r.left)+Math.min(w.innerWidth-1,r.right))/2;
    const y=(Math.max(1,r.top)+Math.min(w.innerHeight-1,r.bottom))/2;
    const target=el.ownerDocument.elementFromPoint(x,y);
    return {x,y,same:!!target&&target.closest('[data-type="core/image"]')===el.closest('[data-type="core/image"]')};
  });
  const canvas=await p.locator('iframe[name=editor-canvas]').boundingBox();
  assert(canvas&&point.same,'visible Image pointer target belongs to exact intended block');
  const x=canvas.x+point.x,y=canvas.y+point.y,v=p.viewportSize();
  assert(x>=0&&y>=0&&x<v.width&&y<v.height,'actual Image pointer inside outer viewport');
  await p.mouse.click(x,y);
  let selected=false;
  for(let i=0;i<50;i++){selected=await block.evaluate(el=>el.classList.contains('is-selected')||el.getAttribute('aria-selected')==='true');if(selected)break;await p.waitForTimeout(100);}
  assert(selected,'actual intended native block selected');
  await openBlockInspector(p);await p.getByRole('region',{name:'Image content settings'}).waitFor();return block;
 }
 async function openBlockInspector(p){
  // Use real visible workspace controls and normal keyboard activation; a
  // floating native block toolbar can overlap the center shortcut.
  const toggle=p.getByRole('button',{name:'Inspector',exact:true});
  if(await toggle.getAttribute('aria-expanded')!=='true'){await toggle.focus();await toggle.press('Enter');}
  const block=p.getByRole('tab',{name:'Block',exact:true});await block.waitFor();
  if(await block.getAttribute('aria-selected')!=='true'){await block.focus();await block.press('Enter');}
  assert.equal(await block.getAttribute('aria-selected'),'true');
 }
 async function ratio(p,label){
  const ctl=p.getByRole('region',{name:'Image content settings'}).getByRole('combobox',{name:'Aspect ratio',exact:true});
  await ctl.waitFor();await ctl.click();
  const option=p.getByRole('option',{name:label,exact:true});await option.waitFor();await option.click();
 }
 async function scale(p,label){
  const settings=p.getByRole('region',{name:'Image content settings'});
  const ctl=settings.getByRole('radio',{name:label,exact:true});await ctl.waitFor();await ctl.click();
 }
 async function number(p,label,value){
  const ctl=p.getByRole('region',{name:'Image content settings'}).getByRole('spinbutton',{name:label,exact:true});
  await ctl.waitFor();await ctl.fill(String(value));await ctl.press('Tab');
 }
 async function focal(p,left,top){await number(p,'Focal point left position',left);await number(p,'Focal point top position',top);}
 async function caption(p,block,text){
  // Native inspector inputs can retain focus after changing dimensions.
  // Select this exact occurrence through the real native Outline, then
  // close it and return to the selected block toolbar before captioning.
  const id=await block.getAttribute('id');assert.ok(id,'exact native Image occurrence id');
  const toggle=p.getByRole('button',{name:'Editing tools',exact:true});if(await toggle.getAttribute('aria-expanded')!=='true'){await toggle.focus();await toggle.press('Enter');}
   const rail=p.locator('#kern-content-editor-rail');
  await rail.getByRole('tab',{name:'Outline',exact:true}).click();
  await rail.locator('a[href="#'+id+'"]').click();
  await rail.getByRole('tab',{name:'Add Block',exact:true}).click();
  assert(await block.evaluate(el=>el.classList.contains('is-selected')||el.getAttribute('aria-selected')==='true'),'exact intended Image still selected after Outline');
  const nativeTools=p.getByRole('button',{name:'Block tools',exact:true});await nativeTools.focus();await nativeTools.press('Enter');
  const toolbar=p.getByRole('button',{name:'Add caption',exact:true});
  await toolbar.waitFor();await toolbar.click();
  const editor=block.locator('figcaption[contenteditable=true]');
  try{await editor.waitFor({timeout:15000});}catch(error){
    console.log('Caption selection diagnostic',await imageBlocks(p).evaluateAll(es=>es.map(el=>({id:el.id,selected:el.classList.contains('is-selected')||el.getAttribute('aria-selected')==='true',captions:[...el.querySelectorAll('figcaption')].map(c=>({editable:c.getAttribute('contenteditable'),visible:c.getClientRects().length>0}))}))));
    throw error;
  }
  await editor.click();await p.keyboard.type(text);
 }
 function state(body){
  return [...body.matchAll(/<!-- wp:image (\{[^\n]+\}) -->\n([^]*?)\n<!-- \/wp:image -->/g)].map(m=>({attrs:JSON.parse(m[1]),html:m[2]}));
 }
 async function save(s,id,before){const p=s.p,wait=p.waitForResponse(r=>r.url()===admin+C+'/'+id+'/revisions'&&r.request().method()==='POST',{timeout:30000});await p.getByRole('button',{name:'Save draft',exact:true}).click();const r=await wait;assert.equal(r.status(),201);const data=await detail(s,id);ck('native exact request body stored in new immutable draft, no implicit publication',data.draft.id!==before.draft.id&&data.draft.body===r.request().postDataJSON().body&&data.published_revision_id===before.published_revision_id);return data;}
 try{
   const editor=await login('editor',E.GUARD_EDITOR_PASSWORD),publisher=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),visitor=await ctx(),p=editor.p;
   const a=await upload(editor,'primary.png','Guard second controls image','Guard library suggestion');
   const privateAsset=await upload(editor,'private.png','Guard withheld other image','Guard private');
   const home=await create(editor,'Guard second native controls','/',baseImage(a,'Guard first use')+'\n\n'+baseImage(a,'Guard second use'));
   const fallback=await create(editor,'Guard fallback','/404',para('Guard not found'));
   const initial=await publish(publisher,[home,fallback],'0.1.0');assert.equal(initial.status,'published');
   const before=await detail(editor,home.id);
   ck('baseline actual two native images same selected asset and exact live revision',before.published_revision_id===home.draft.id&&state(before.draft.body).length===2);
   const old=await staticBytes(visitor,'/');
   await open(editor,home.id);
   const first=await selectImage(p,0);
   await ratio(p,'Wide (16:9)');await scale(p,'Cover');await focal(p,25,75);await number(p,'Width',320);
   await caption(p,first,'Guard first informative caption');
   await selectImage(p,0);await p.getByLabel('Alternative text',{exact:true}).fill('Guard contextual first alt');
   ck('first native control presentation changes actual authored image',await first.locator('img').evaluate(img=>getComputedStyle(img).objectFit==='cover'&&getComputedStyle(img).objectPosition==='25% 75%'));
   ck('actual native caption appears beside first image',await first.locator('figcaption').innerText()==='Guard first informative caption');
   const second=await selectImage(p,1);
   await ratio(p,'Square (1:1)');await scale(p,'Contain');await focal(p,75,25);await number(p,'Width',240);
   await p.getByLabel('Mark as decorative',{exact:true}).check();
   ck('native second contextual decoration plus different authored fit/focal',await p.getByLabel('Mark as decorative',{exact:true}).isChecked()&&await second.locator('img').evaluate(img=>getComputedStyle(img).objectFit==='contain'&&getComputedStyle(img).objectPosition==='75% 25%'));
   ck('destructive source editing and remote URL controls remain unavailable',await p.getByRole('button',{name:/^(Crop|Edit original image|Insert from URL|Link)$/i}).count()===0&&await frame(p).getByRole('button',{name:/^(Crop|Edit original image|Insert from URL|Link)$/i}).count()===0);
   const saved=await save(editor,home.id,before),actual=state(saved.draft.body);assert.equal(actual.length,2);
   const [x,y]=actual;
   ck('first native exact serialized authored aspect width scale focal caption identity',x.attrs.id===a.id&&x.attrs.aspectRatio==='16/9'&&x.attrs.width==='320px'&&x.attrs.scale==='cover'&&x.attrs.focalPoint.x===.25&&x.attrs.focalPoint.y===.75&&x.html.includes('alt="Guard contextual first alt"')&&x.html.includes('Guard first informative caption'));
   ck('second exact same asset different native control state and no caption',y.attrs.id===a.id&&['1','1/1'].includes(y.attrs.aspectRatio)&&y.attrs.width==='240px'&&y.attrs.scale==='contain'&&y.attrs.focalPoint.x===.75&&y.attrs.focalPoint.y===.25&&y.attrs.isDecorative===true&&y.html.includes('role="none"')&&y.html.includes('alt=""')&&!y.html.includes('figcaption'));
   ck('new use controls and captions are private before selected publish',hash((await staticBytes(visitor,'/')).bytes)===hash(old.bytes));
   await open(editor,home.id);
   const reopenedFirst=await selectImage(p,0);
   ck('actual fresh reopen restores first native caption and contextual alt',await reopenedFirst.locator('figcaption').innerText()==='Guard first informative caption'&&await p.getByLabel('Alternative text',{exact:true}).inputValue()==='Guard contextual first alt');
   const reopenedSecond=await selectImage(p,1);
   ck('fresh reopen restores distinct decorative/contextual presentation',await p.getByLabel('Mark as decorative',{exact:true}).isChecked()&&await reopenedSecond.locator('img').evaluate(img=>getComputedStyle(img).objectPosition==='75% 25%'));
   const selected=await publish(publisher,[saved]);assert.equal(selected.status,'published');
   const live=await staticBytes(visitor,'/');
   ck('actual selected publication exposes caption and respective contextual alt/decorative',live.bytes.toString().includes('Guard first informative caption')&&live.bytes.toString().includes('alt="Guard contextual first alt"')&&live.bytes.toString().includes('role="none"'));
   for(const asset of [a,...a.renditions]){const rp=asset.src||asset.path;const bytes=await staticBytes(visitor,rp);ck('same immutable selected raster exact bytes',hash(bytes.bytes)===(asset.sha256||asset.original_sha256));}
   await staticBytes(visitor,privateAsset.src,404);
   // Compare actual native editor, not separate preview. Fresh reopen
   // removes selection chrome. No style or DOM test overrides.
   await open(editor,home.id);
   await p.getByRole('button',{name:'Show Site Context',exact:true}).click({timeout:60000});
   const context=await get(editor,C+'/'+home.id+'/context?revision_id='+saved.draft.id);const publicPage=await visitor.newPage();watch(publicPage);const resp=await publicPage.goto(pub+'/',{waitUntil:'load'});assert.equal(resp.status(),200);
   const parity=await compareImageControls({editorPage:p,publicPage,visitorContext:visitor,pub,context:context.context,asset:a,uses:[
     {alt:'Guard contextual first alt',caption:'Guard first informative caption',styles:{objectFit:'cover',objectPosition:'25% 75%',aspectRatio:'16 / 9'}},
     {alt:'',caption:null,styles:{objectFit:'contain',objectPosition:'75% 25%',aspectRatio:'1 / 1'}}
   ],onPass:ck});
   ck('all five exact real native canvas widths compared with same published revision',parity.length===5);
   console.log('MEASURE actual native image authored boxes',JSON.stringify(parity.map(r=>({width:r.viewport.actual,images:r.uses.map(z=>({editor:z.a.image,public:z.b.image,fit:z.b.imageStyle.objectFit,position:z.b.imageStyle.objectPosition,ratio:z.b.imageStyle.aspectRatio}))}))));
   const rolled=await post(publisher,'/api/v1/site/rollbacks',{request_id:randomUUID(),release_id:initial.release_id},200);
   ck('actual rollback restores exact before-controls public bytes',rolled.status==='published'&&hash((await staticBytes(visitor,'/')).bytes)===hash(old.bytes));
   ck('no unexpected actual browser errors/invalid warning/nonlocal requests',errors.length===0&&invalid.length===0&&external.length===0);
   console.log(`GUARD SECOND IMAGE UI SUMMARY ${count} passed; zero raised failures. First-party per-use controls only; no destructive source editing.`);
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{console.error(`GUARD SECOND IMAGE UI NOT PASSED after ${count}: ${e.message}`);process.exitCode=1;});
