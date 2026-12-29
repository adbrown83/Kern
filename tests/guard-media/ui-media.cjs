#!/usr/bin/env node
'use strict';
/** Actual normal Studio media library + stock native Image editing. Separate
 * fresh disposable core runtime from HTTP suite. No mocked API/storage. */
const assert=require('node:assert/strict');
const path=require('node:path');const fs=require('node:fs');const {randomUUID,createHash}=require('node:crypto');
const {launchBrowser}=require('../browser-tools/launch.cjs');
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
 async function actualUpload(s,file,title,alt){const p=s.p;await p.getByRole('button',{name:'Upload image',exact:true}).click();const form=p.getByRole('form',{name:'Upload image',exact:true});await form.waitFor();await form.getByLabel('Image file',{exact:true}).setInputFiles(path.join(fix,file));await form.getByLabel('Image title',{exact:true}).fill(title);await form.getByLabel('Default alt text (optional)',{exact:true}).fill(alt);const wait=p.waitForResponse(r=>r.url()===admin+M&&r.request().method()==='POST',{timeout:90000});await form.getByRole('button',{name:'Upload file',exact:true}).click();const r=await wait;assert.equal(r.status(),201);const item=await r.json();await p.getByRole('button',{name:'View '+title,exact:true}).waitFor({timeout:30000});return item;}
 async function choose(p,asset,allowCancel=false){
    const dialog=p.getByRole('dialog',{name:'Choose an image',exact:true});await dialog.waitFor({timeout:20000});
    await dialog.getByRole('searchbox',{name:'Search media',exact:true}).fill(asset.title);await dialog.getByRole('button',{name:'Search',exact:true}).click();
    const option=dialog.getByRole('button',{name:'Select '+asset.title,exact:true});await option.waitFor();await option.focus();await option.press('Enter');
    ck('picker verifies explicit focused asset selection',await option.getAttribute('aria-pressed')==='true');
    if(allowCancel){await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await dialog.waitFor({state:'hidden'});return;}
    await dialog.getByRole('button',{name:'Select image',exact:true}).click();await dialog.waitFor({state:'hidden',timeout:30000});
 }
 async function visibleControl(p,f,role,name,timeout=15000){
    const until=Date.now()+timeout;
    while(Date.now()<until){
      const matches=[];
      for(const scope of [p,f]){const loc=scope.getByRole(role,{name});for(let i=0;i<await loc.count();i++){if(await loc.nth(i).isVisible().catch(()=>false))matches.push(loc.nth(i));}}
      if(matches.length===1)return matches[0];
      if(matches.length>1)throw Error('Ambiguous visible editor control: '+name);
      await p.waitForTimeout(150);
    }
    throw Error('Native editor control unavailable: '+name);
 }
 async function seedPager(s,n){const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content');assert(token);const file='pager-'+String(n).padStart(2,'0')+'.png';const r=await s.c.request.post(admin+M,{headers:{accept:'application/json','x-csrf-token':token},multipart:{title:'Guard browser pager '+n,default_alt:'Pager fixture',file:{name:file,mimeType:'image/png',buffer:fs.readFileSync(path.join(fix,file))}}});assert.equal(r.status(),201);return r.json();}
 async function openEditor(s,id){await s.p.goto(admin+'/admin/content/'+id);await frame(s.p).locator('[data-type]').first().waitFor({timeout:60000});}
 async function insertImage(s,asset){
    const p=s.p,f=frame(p),paragraph=f.locator('p[contenteditable=true]').first();await paragraph.waitFor({timeout:60000});await paragraph.click();await p.keyboard.type('/image');
    // The pinned native slash completion lives in BlockCanvas; select via
    // standard option label, not direct store dispatch or forced DOM click.
    const option=await visibleControl(p,f,'option',/^Image$/);assert(await option.isVisible());await p.keyboard.press('Enter');
    const block=f.locator('[data-type="core/image"]').first();await block.waitFor({timeout:20000});
    const picker=block.getByRole('button',{name:'Media Library',exact:true});await picker.waitFor({timeout:20000});
    ck('native managed Image placeholder has no arbitrary URL input',await block.getByRole('button',{name:/Insert from URL/i}).count()===0);
    await picker.click();await choose(p,asset,true);await picker.waitFor();await p.waitForFunction(()=>{const doc=document.querySelector('iframe[name=editor-canvas]')?.contentDocument,el=doc?.activeElement;return el?.textContent?.trim()==='Media Library';},null,{timeout:5000});ck('cancelled picker restores native iframe trigger keyboard focus',await picker.evaluate(el=>el.ownerDocument.activeElement===el));await picker.click();await choose(p,asset);
    const im=block.locator('img').first();await im.waitFor({timeout:20000});
    assert((await im.getAttribute('src')).endsWith(asset.src));await im.evaluate(i=>i.decode().catch(()=>{}));
    ck('actual native Image insertion loads authorized selected managed pixels',await im.evaluate(i=>i.complete&&i.naturalWidth>0));
    ck('selected image suggests library alt at insertion',await im.getAttribute('alt')===asset.default_alt);
    return block;
 }
 async function controls(p,block,alt,decorative){
    await block.locator('img').first().click();
    const altField=p.getByLabel(/Alternative text|Image alt text/i).first();const decorativeField=p.getByLabel(/Mark as decorative|Decorative image/i).first();
    if(decorative){await decorativeField.waitFor({timeout:10000});await decorativeField.check();}
    else{await altField.waitFor({timeout:10000});await altField.fill(alt);}
    const im=block.locator('img').first();ck('actual per-use image alt/decorative control updates native canvas',decorative?await decorativeField.isChecked():await im.getAttribute('alt')===alt);
    ck('no unsupported focal/crop/aspect/resize control presented as ready',await p.getByRole('button',{name:/^Focal point$|^Crop$|^Aspect ratio$|^Resize$/i}).count()===0&&await frame(p).getByRole('button',{name:/^Focal point$|^Crop$|^Aspect ratio$|^Resize$/i}).count()===0&&await p.getByLabel(/^Focal point$|^Aspect ratio$/i).count()===0);
 }
 async function save(s,id,before,asset,decorative,alt){
    const p=s.p,wait=p.waitForResponse(r=>r.url()===admin+C+'/'+id+'/revisions'&&r.request().method()==='POST',{timeout:30000});await p.getByRole('button',{name:'Save draft',exact:true}).click();const r=await wait;assert.equal(r.status(),201);
    const data=await detail(s,id),sent=r.request().postDataJSON();
    ck('actual native Image exact persisted immutable canonical bytes, not implicit publish',data.draft.id!==before.draft.id&&data.draft.body===sent.body&&data.draft.body.includes(asset.src)&&data.draft.body.includes('"id":'+asset.id)&&data.draft.body.includes(decorative?'isDecorative":true':'alt="'+alt+'"')&&data.published_revision_id===before.published_revision_id);
    await openEditor(s,id);const im=frame(p).locator('[data-type="core/image"] img').first();await im.waitFor({timeout:20000});
    if(decorative){await im.click();await p.getByLabel(/Mark as decorative|Decorative image/i).first().waitFor();}
    ck('fresh actual native reopen exact saved contextual image state',(decorative?await p.getByLabel(/Mark as decorative|Decorative image/i).first().isChecked():await im.getAttribute('alt')===alt)&&(await im.getAttribute('src')).endsWith(asset.src));
    return data;
 }
 try{
    const editor=await login('editor',E.GUARD_EDITOR_PASSWORD),publisher=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),visitor=await ctx();
    const p=editor.p;await p.goto(admin+'/admin');await p.getByRole('navigation',{name:'Content resources'}).getByRole('link',{name:'Media',exact:true}).click();await p.getByRole('heading',{name:'Media',exact:true}).waitFor();
    await p.getByText('0 images',{exact:false}).first().waitFor();
    ck('fresh normal Studio media navigation and empty library, Pages/Articles still only content types',(await get(editor,M)).items.length===0&&JSON.stringify((await p.getByRole('navigation',{name:'Content types'}).getByRole('link').allTextContents()).sort())===JSON.stringify(['Articles','Pages']));
    const first=await actualUpload(editor,'primary.png','Guard browser primary','Initial suggested alt');
    const second=await actualUpload(editor,'collision-a.png','Guard browser replacement','Replacement suggested alt');
    const privateAsset=await actualUpload(editor,'private.png','Guard browser withheld','Private suggested alt');
    ck('real file input upload creates immutable ready media items',first.id!==second.id&&second.id!==privateAsset.id&&first.width===1440&&first.height===960);
    await p.getByRole('button',{name:'View Guard browser primary',exact:true}).click();
    const info=p.getByRole('complementary',{name:'Image details',exact:true});await info.waitFor();
    ck('library shows actual dimensions and default alt, no editor retire permission',(await info.innerText()).includes('1440 × 960')&&(await info.innerText()).includes('Initial suggested alt')&&await p.getByRole('button',{name:'Retire image…',exact:true}).count()===0);
    await p.getByRole('button',{name:'List',exact:true}).click();await p.getByRole('table').waitFor();
    // Additional actual API records support real browser paging (no mock list).
    for(let n=1;n<=8;n++)await seedPager(editor,n);
    await p.reload();await p.getByRole('button',{name:'List',exact:true}).click();await p.getByRole('table').waitFor();
    await p.getByRole('combobox',{name:'Images per page',exact:true}).selectOption('10');
    await p.getByText('Showing 1–10 of 11',{exact:false}).waitFor();await p.getByRole('button',{name:'Next',exact:true}).click();
    await p.getByText('Showing 11–11 of 11',{exact:false}).waitFor();
    ck('actual media directory paging returns final single row',await p.getByRole('table').locator('tbody tr').count()===1);
    await p.getByRole('button',{name:'Previous',exact:true}).click();await p.getByText('Showing 1–10 of 11',{exact:false}).waitFor();

    await p.getByRole('searchbox',{name:'Search media',exact:true}).fill('Guard browser primary');await p.getByRole('button',{name:'Search',exact:true}).click();
    await p.getByRole('button',{name:'View Guard browser primary',exact:true}).waitFor();await p.getByText('Showing 1–1 of 1',{exact:false}).waitFor();
    ck('actual searchable library list selects exact asset',await p.getByRole('button',{name:'View Guard browser replacement',exact:true}).count()===0&&await p.getByRole('button',{name:'List',exact:true}).getAttribute('aria-pressed')==='true');
    await p.setViewportSize({width:390,height:844});ck('390px media library has no whole page horizontal overflow',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.setViewportSize({width:320,height:844});ck('320px media library reflows safely',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.setViewportSize({width:1280,height:900});
    const home=await create(editor,'Guard native media home','/'),about=await create(editor,'Guard native media decorative','/guard-decorative'),fallback=await create(editor,'Guard fallback','/404',para('Guard not found'));
    const old=await publish(publisher,[home,about,fallback],'0.1.0');assert.equal(old.status,'published');
    await staticBytes(visitor,first.src,404);await openEditor(editor,home.id);
    const firstBlock=await insertImage(editor,first);await controls(p,firstBlock,'Guard first contextual alt',false);const saved=await save(editor,home.id,home,first,false,'Guard first contextual alt');
    await openEditor(editor,about.id);const secondBlock=await insertImage(editor,first);await controls(p,secondBlock,'',true);const saved2=await save(editor,about.id,about,first,true,'');
    ck('same asset native distinct per-use alt and decorative state retained',saved.draft.body.includes('Guard first contextual alt')&&!saved.draft.body.includes('isDecorative')&&saved2.draft.body.includes('isDecorative":true')&&saved2.draft.body.includes('alt=""')&&saved2.draft.body.includes('role="none"'));
    await staticBytes(visitor,first.src,404);
    const selected=await publish(publisher,[saved,saved2]);assert.equal(selected.status,'published');const main=await staticBytes(visitor,'/'),decor=await staticBytes(visitor,'/guard-decorative');
    ck('actual selected native body public contextual alt and decorative semantics',main.bytes.toString().includes('alt="Guard first contextual alt"')&&decor.bytes.toString().includes('alt=""')&&decor.bytes.toString().includes('role="none"'));
    const data=await staticBytes(visitor,first.src);ck('selected public asset exact content hash and approved MIME',hash(data.bytes)===first.original_sha256&&data.headers['content-type'].startsWith('image/png'));
    await staticBytes(visitor,second.src,404);await staticBytes(visitor,privateAsset.src,404);
    // Actual stock replacement: select the existing image, open Replace flow,
    // choose real managed asset, then preserve contextual alt per use.
    await openEditor(editor,home.id);const image=frame(p).locator('[data-type="core/image"]').first();await image.locator('img').click();
    const replace=await visibleControl(p,frame(p),'button',/^Replace$/);await replace.click();
    const library=await visibleControl(p,frame(p),'button',/^(Open )?Media Library$|^Choose image$|^Select image$/i);await library.click();await choose(p,second);
    const newImage=frame(p).locator('[data-type="core/image"]').first();await newImage.locator('img').waitFor();await controls(p,newImage,'Guard replacement contextual alt',false);
    const replaced=await save(editor,home.id,saved,second,false,'Guard replacement contextual alt');
    ck('image replacement is new draft only, old public exact bytes unchanged',hash((await staticBytes(visitor,'/')).bytes)===hash(main.bytes));await staticBytes(visitor,second.src,404);
    // Retire first via actual publisher library confirmation; its retained
    // decorative use must continue, while picker no longer offers new use.
    await publisher.p.goto(admin+'/admin/media');await publisher.p.getByRole('button',{name:'View Guard browser primary',exact:true}).click();await publisher.p.getByRole('button',{name:'Retire image…',exact:true}).click();const rd=publisher.p.getByRole('dialog',{name:'Retire image',exact:true});await rd.waitFor();
    const retirement=publisher.p.waitForResponse(r=>r.url()===admin+M+'/'+first.id+'/retire'&&r.request().method()==='POST');await rd.getByRole('button',{name:'Retire image',exact:true}).click();const rr=await retirement;assert.equal(rr.status(),200);ck('actual explicit retire action preserves referenced selected public bytes',(await rr.json()).retired===true&&hash((await staticBytes(visitor,'/guard-decorative')).bytes)===hash(decor.bytes));
    const next=await publish(publisher,[replaced]);assert.equal(next.status,'published');const live=await staticBytes(visitor,'/');
    ck('actual selected replacement public while retired referenced decorative unaffected',live.bytes.toString().includes(second.src)&&hash((await staticBytes(visitor,'/guard-decorative')).bytes)===hash(decor.bytes));await staticBytes(visitor,second.src);await staticBytes(visitor,privateAsset.src,404);
    const rolled=await post(publisher,'/api/v1/site/rollbacks',{request_id:randomUUID(),release_id:selected.release_id},200);ck('actual historical rollback restores selected old native image bytes',rolled.status==='published'&&hash((await staticBytes(visitor,'/')).bytes)===hash(main.bytes));await staticBytes(visitor,second.src,404);
    ck('no unexpected actual browser errors/invalid warning/nonlocal requests',errors.length===0&&invalid.length===0&&external.length===0);
    console.log(`GUARD B2A MEDIA UI SUMMARY ${count} passed; zero raised failures. First slice only; focal/crop/caption separately planned.`);
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{console.error(`GUARD B2A MEDIA UI NOT PASSED after ${count}: ${e.message}`);process.exitCode=1;});
