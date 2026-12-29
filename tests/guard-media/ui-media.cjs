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
 async function nativeImageSuggestion(p,f){
    const until=Date.now()+15000;
    while(Date.now()<until){
      for(const scope of [f,p]){
        const loc=scope.getByRole('option',{name:/^Image$/});
        for(let i=0;i<await loc.count();i++)if(await loc.nth(i).isVisible().catch(()=>false)){
          assert(await p.evaluate(()=>{
            const iframe=document.querySelector('iframe[name=editor-canvas]');
            const active=iframe?.contentDocument?.activeElement;
            return document.activeElement===iframe&&!!active?.closest('[contenteditable=true]');
          }),'native slash completion retains editable canvas focus');
          return true;
        }
      }
      await p.waitForTimeout(150);
    }
    throw Error('Native Image slash completion unavailable');
 }
 async function seedPager(s,n){const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content');assert(token);const file='pager-'+String(n).padStart(2,'0')+'.png';const r=await s.c.request.post(admin+M,{headers:{accept:'application/json','x-csrf-token':token},multipart:{title:'Guard browser pager '+n,default_alt:'Pager fixture',file:{name:file,mimeType:'image/png',buffer:fs.readFileSync(path.join(fix,file))}}});assert.equal(r.status(),201);return r.json();}
 async function openEditor(s,id){await s.p.goto(admin+'/admin/content/'+id);await frame(s.p).locator('[data-type]').first().waitFor({timeout:60000});}
 async function insertImage(s,asset){
    const p=s.p,f=frame(p),paragraph=f.locator('p[contenteditable=true]').first();await paragraph.waitFor({timeout:60000});await paragraph.click();await p.keyboard.type('/image');
    // The pinned native slash completion lives in BlockCanvas; select via
    // standard option label, not direct store dispatch or forced DOM click.
    // The completion can expose equivalent options in multiple editor scopes.
    // Ensure at least one actual native option exists and keyboard focus is
    // still in the canvas before selecting with Enter; then verify the block.
    const slashOption=await nativeImageSuggestion(p,f);
    assert(slashOption);
    await p.keyboard.press('Enter');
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
 async function selectNativeImage(p,block){
    const img=block.locator('img').first();await img.scrollIntoViewIfNeeded();
    const point=await img.evaluate(el=>{
      const r=el.getBoundingClientRect(),w=el.ownerDocument.defaultView;
      const x=(Math.max(1,r.left)+Math.min(w.innerWidth-1,r.right))/2,y=(Math.max(1,r.top)+Math.min(w.innerHeight-1,r.bottom))/2;
      const target=el.ownerDocument.elementFromPoint(x,y);
      return {x,y,same:!!target&&target.closest('[data-type="core/image"]')===el.closest('[data-type="core/image"]')};
    });
    const canvas=await p.locator('iframe[name=editor-canvas]').boundingBox(),v=p.viewportSize();
    assert(canvas&&point.same,'visible Image pointer target belongs to exact intended block');
    const x=canvas.x+point.x,y=canvas.y+point.y;
    assert(x>=0&&y>=0&&x<v.width&&y<v.height,'actual Image pointer inside outer viewport');
    await p.mouse.click(x,y);
    let selected=false;
    for(let i=0;i<50;i++){selected=await block.evaluate(el=>el.classList.contains('is-selected')||el.getAttribute('aria-selected')==='true');if(selected)break;await p.waitForTimeout(100);}
    assert(selected,'actual intended native block selected');
 }
 async function showBlockSettings(p){
    const toggle=p.getByRole('button',{name:'Inspector',exact:true});if(await toggle.getAttribute('aria-expanded')!=='true'){await toggle.focus();await toggle.press('Enter');}
    const tab=p.getByRole('tab',{name:'Block',exact:true});await tab.waitFor();if(await tab.getAttribute('aria-selected')!=='true'){await tab.focus();await tab.press('Enter');}
    await p.getByRole('region',{name:'Image content settings'}).waitFor();
 }
 async function controls(p,block,alt,decorative){
    await selectNativeImage(p,block);await showBlockSettings(p);
    const altField=p.getByLabel(/Alternative text|Image alt text/i).first();const decorativeField=p.getByLabel(/Mark as decorative|Decorative image/i).first();
    if(decorative){await decorativeField.waitFor({timeout:10000});await decorativeField.check();}
    else{await altField.waitFor({timeout:10000});await altField.fill(alt);}
    const im=block.locator('img').first();ck('actual per-use image alt/decorative control updates native canvas',decorative?await decorativeField.isChecked():await im.getAttribute('alt')===alt);
    // Second Image increment now intentionally exposes finite per-use fit,
    // geometry and caption. Preserve the first-gate feature boundary where
    // it still applies: no destructive original edit or arbitrary URL/link.
    ck('no unsupported destructive source edit or remote URL/link control presented as ready',await p.getByRole('button',{name:/^(Crop|Edit original image|Edit image|Insert from URL|Link)$/i}).count()===0&&await frame(p).getByRole('button',{name:/^(Crop|Edit original image|Edit image|Insert from URL|Link)$/i}).count()===0);
 }
 async function save(s,id,before,asset,decorative,alt){
    const p=s.p,wait=p.waitForResponse(r=>r.url()===admin+C+'/'+id+'/revisions'&&r.request().method()==='POST',{timeout:30000});await p.getByRole('button',{name:'Save draft',exact:true}).click();const r=await wait;assert.equal(r.status(),201);
    const data=await detail(s,id),sent=r.request().postDataJSON();
    ck('actual native Image exact persisted immutable canonical bytes, not implicit publish',data.draft.id!==before.draft.id&&data.draft.body===sent.body&&data.draft.body.includes(asset.src)&&data.draft.body.includes('"id":'+asset.id)&&data.draft.body.includes(decorative?'isDecorative":true':'alt="'+alt+'"')&&data.published_revision_id===before.published_revision_id);
    await openEditor(s,id);const im=frame(p).locator('[data-type="core/image"] img').first();await im.waitFor({timeout:20000});
    if(decorative){await selectNativeImage(p,frame(p).locator('[data-type="core/image"]').first());await showBlockSettings(p);await p.getByLabel(/Mark as decorative|Decorative image/i).first().waitFor();}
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
    // Read authoritative post-publication state. Create responses predate
    // activation, so their published_revision_id is correctly still null.
    const homeLive=await detail(editor,home.id),aboutLive=await detail(editor,about.id);
    ck('baseline live page revisions exactly equal explicit initial selection',homeLive.published_revision_id===home.draft.id&&aboutLive.published_revision_id===about.draft.id&&homeLive.draft.id===home.draft.id&&aboutLive.draft.id===about.draft.id);
    await staticBytes(visitor,first.src,404);await openEditor(editor,home.id);
    const firstBlock=await insertImage(editor,first);await controls(p,firstBlock,'Guard first contextual alt',false);const saved=await save(editor,home.id,homeLive,first,false,'Guard first contextual alt');
    await openEditor(editor,about.id);const secondBlock=await insertImage(editor,first);await controls(p,secondBlock,'',true);const saved2=await save(editor,about.id,aboutLive,first,true,'');
    ck('same asset native distinct per-use alt and decorative state retained',saved.draft.body.includes('Guard first contextual alt')&&!saved.draft.body.includes('isDecorative')&&saved2.draft.body.includes('isDecorative":true')&&saved2.draft.body.includes('alt=""')&&saved2.draft.body.includes('role="none"'));
    await staticBytes(visitor,first.src,404);
    const selected=await publish(publisher,[saved,saved2]);assert.equal(selected.status,'published');const main=await staticBytes(visitor,'/'),decor=await staticBytes(visitor,'/guard-decorative');
    ck('actual selected native body public contextual alt and decorative semantics',main.bytes.toString().includes('alt="Guard first contextual alt"')&&decor.bytes.toString().includes('alt=""')&&decor.bytes.toString().includes('role="none"'));
    const data=await staticBytes(visitor,first.src);ck('selected public asset exact content hash and approved MIME',hash(data.bytes)===first.original_sha256&&data.headers['content-type'].startsWith('image/png'));
    await staticBytes(visitor,second.src,404);await staticBytes(visitor,privateAsset.src,404);
    // Actual stock replacement: select the existing image, open Replace flow,
    // choose real managed asset, then preserve contextual alt per use.
    const selectedLive=await detail(editor,home.id);
    ck('published managed image revision matches explicit selection before replacement',selectedLive.published_revision_id===saved.draft.id&&selectedLive.draft.id===saved.draft.id);
    await openEditor(editor,home.id);const image=frame(p).locator('[data-type="core/image"]').first();await selectNativeImage(p,image);
    const replace=await visibleControl(p,frame(p),'button',/^Replace$/);await replace.click();
    // Stock Replace renders an exact menu text, not a button role.
    const library=p.getByText('Open Media Library',{exact:true});await library.waitFor({state:'visible',timeout:15000});await library.click();await choose(p,second);
    const newImage=frame(p).locator('[data-type="core/image"]').first();await newImage.locator('img').waitFor();await controls(p,newImage,'Guard replacement contextual alt',false);
    const replaced=await save(editor,home.id,selectedLive,second,false,'Guard replacement contextual alt');
    ck('image replacement is new draft only, old public exact bytes unchanged',hash((await staticBytes(visitor,'/')).bytes)===hash(main.bytes));await staticBytes(visitor,second.src,404);
    // Retire first via actual publisher library confirmation; its retained
    // decorative use must continue, while picker no longer offers new use.
    await publisher.p.goto(admin+'/admin/media');await publisher.p.getByRole('button',{name:'View Guard browser primary',exact:true}).click();await publisher.p.getByRole('button',{name:'Retire image…',exact:true}).click();const rd=publisher.p.getByRole('dialog',{name:'Retire image',exact:true});await rd.waitFor();
    const retirement=publisher.p.waitForResponse(r=>r.url()===admin+M+'/'+first.id+'/retire'&&r.request().method()==='POST');await rd.getByRole('button',{name:'Retire image',exact:true}).click();const rr=await retirement;assert.equal(rr.status(),200);ck('actual explicit retire action preserves referenced selected public bytes',(await rr.json()).retired===true&&hash((await staticBytes(visitor,'/guard-decorative')).bytes)===hash(decor.bytes));
    const next=await publish(publisher,[replaced]);assert.equal(next.status,'published');const live=await staticBytes(visitor,'/');
    ck('actual selected replacement public while retired referenced decorative unaffected',live.bytes.toString().includes(second.src)&&hash((await staticBytes(visitor,'/guard-decorative')).bytes)===hash(decor.bytes));await staticBytes(visitor,second.src);await staticBytes(visitor,privateAsset.src,404);
    const rolled=await post(publisher,'/api/v1/site/rollbacks',{request_id:randomUUID(),release_id:selected.release_id},200);ck('actual historical rollback restores selected old native image bytes',rolled.status==='published'&&hash((await staticBytes(visitor,'/')).bytes)===hash(main.bytes));await staticBytes(visitor,second.src,404);
    // Real native Image file upload (separate never-selected draft), plus
    // actual hostile HTML/URL drop events. No direct createBlock/store patch.
    const directDraft=await create(editor,'Guard native direct upload','/guard-native-upload');
    await openEditor(editor,directDraft.id);
    const directFrame=frame(p),directPara=directFrame.locator('p[contenteditable=true]').first();
    await directPara.waitFor();await directPara.click();
    // Synthetic hostile DOM events exercise actual editor capture boundary;
    // external requests are independently blocked and counted as failures.
    await directFrame.locator('main.kern-content').evaluate(el=>{
      const win=el.ownerDocument.defaultView,dt=new win.DataTransfer();
      dt.setData('text/html','<img src="https://guard-external.invalid/no-fetch.png" alt="Unapproved">');
      dt.setData('text/plain','https://guard-external.invalid/no-fetch.png');
      el.dispatchEvent(new win.ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
    });
    await p.getByText('Use the approved media library; external image pastes are not supported.',{exact:true}).waitFor();
    ck('hostile HTML clipboard cannot persist or fetch remote image',await directFrame.locator('[data-type="core/image"]').count()===0);
    await directFrame.locator('main.kern-content').evaluate(el=>{
      const win=el.ownerDocument.defaultView,dt=new win.DataTransfer();dt.setData('text/uri-list','https://guard-external.invalid/no-fetch.png');
      el.dispatchEvent(new win.DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
    });
    await p.getByText('Use the approved media library; external image drops are not supported.',{exact:true}).waitFor();
    ck('hostile external URL drop cannot persist or fetch image',await directFrame.locator('[data-type="core/image"]').count()===0);
    await directPara.click();await p.keyboard.type('/image');assert(await nativeImageSuggestion(p,directFrame));await p.keyboard.press('Enter');
    const directBlock=directFrame.locator('[data-type="core/image"]').first();await directBlock.waitFor({timeout:20000});
    // Retired asset remains valid in prior release, but normal chooser must
    // not offer it as a new selection, including exact title search.
    await directBlock.getByRole('button',{name:'Media Library',exact:true}).click();const retiredPicker=p.getByRole('dialog',{name:'Choose an image',exact:true});await retiredPicker.waitFor();
    await retiredPicker.getByRole('searchbox',{name:'Search media',exact:true}).fill(first.title);
    const retiredSearch=p.waitForResponse(r=>r.url().startsWith(admin+M+'?')&&new URL(r.url()).searchParams.get('q')===first.title);
    await retiredPicker.getByRole('button',{name:'Search',exact:true}).click();const sr=await retiredSearch;assert.equal(sr.status(),200);assert.equal((await sr.json()).items.length,0);
    await retiredPicker.getByText('0 images',{exact:false}).first().waitFor();
    ck('retired asset no longer offered by actual active-only picker',await retiredPicker.getByRole('button',{name:'Select '+first.title,exact:true}).count()===0&&await retiredPicker.getByRole('button',{name:'Select image',exact:true}).isDisabled());
    await retiredPicker.getByRole('button',{name:'Cancel',exact:true}).click();await retiredPicker.waitFor({state:'hidden'});
    const directUpload=p.waitForResponse(r=>r.url()===admin+M&&r.request().method()==='POST',{timeout:90000});
    await directBlock.locator('input[type=file]').first().setInputFiles(path.join(fix,'pager-09.png'));
    const uploadResponse=await directUpload;assert.equal(uploadResponse.status(),201);const uploaded=await uploadResponse.json();
    const uploadedImage=directBlock.locator('img[src^="/media/"]').first();await uploadedImage.waitFor({timeout:20000});
    ck('actual native Image file-input upload returns approved immutable image path and ID',(await uploadedImage.getAttribute('src')).endsWith(uploaded.src)&&uploaded.id>0);
    await controls(p,directBlock,'Guard native upload contextual alt',false);
    await save(editor,directDraft.id,directDraft,uploaded,false,'Guard native upload contextual alt');
    await staticBytes(visitor,uploaded.src,404);await staticBytes(visitor,'/guard-native-upload',404);
    ck('native direct upload and saved image draft stay private until selected',true);
    ck('no unexpected actual browser errors/invalid warning/nonlocal requests',errors.length===0&&invalid.length===0&&external.length===0);
    console.log(`GUARD B2A MEDIA UI SUMMARY ${count} passed; zero raised failures. First managed image regression; per-use presentation covered by separate second gate.`);
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{console.error(`GUARD B2A MEDIA UI NOT PASSED after ${count}: ${e.message}`);process.exitCode=1;});
