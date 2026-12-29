#!/usr/bin/env node
'use strict';
// Actual disposable core-only Studio Gallery picker keyboard/reflow gate.
// This runner does not assert public geometry, rendering or publication.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env,fixtures=path.resolve(E.GUARD_MEDIA_FIXTURE_ROOT||'missing');
const local=x=>{const u=new URL(x);assert(['http:','https:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);return u.origin;};
const empty='<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->';
let checks=0;
const ck=(name,result)=>{assert(result,name);checks++;console.log('PASS '+name);};
(async()=>{
  assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');assert(fs.statSync(fixtures).isDirectory());
  const admin=local(E.GUARD_ADMIN_ORIGIN),browser=await launchBrowser(),external=[],errors=[],invalid=[];
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===admin||['about:','blob:','data:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort();});
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(/invalid block|block validation failed|unexpected or invalid content/i.test(m.text()))invalid.push(m.text());});
  const frame=()=>page.frameLocator('iframe[name=editor-canvas]');
  const gallery=()=>frame().locator('[data-type="core/gallery"]').first();
  const dialog=()=>page.getByRole('dialog',{name:'Choose images',exact:true});
  const queue=()=>dialog().getByRole('region',{name:'Selected images',exact:true});
  const search=()=>dialog().getByRole('searchbox',{name:'Search media',exact:true});
  const screenshotDir=E.FRAME_GALLERY_UX_SCREENSHOTS;
  if(screenshotDir)fs.mkdirSync(screenshotDir,{recursive:true});
  async function shot(name){if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,name+'.png')});}
  async function get(route){const r=await ctx.request.get(admin+route,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(r.status(),200,route);return r.json();}
  async function post(route,body,multipart=false){const csrf=await page.locator('meta[name=csrf-token]').getAttribute('content');assert(csrf);const r=await ctx.request.post(admin+route,{headers:{accept:'application/json','x-csrf-token':csrf},...(multipart?{multipart:body}:{data:body}),maxRedirects:0});assert.equal(r.status(),201,route+' '+(await r.text()).slice(0,200));return r.json();}
  async function upload(file,title){return post('/api/v1/media',{file:{name:file,mimeType:'image/png',buffer:fs.readFileSync(path.join(fixtures,file))},title,default_alt:title+' alt'},true);}
  async function visible(factory,label){const until=Date.now()+20000;while(Date.now()<until){const found=[];for(const scope of [page,frame()]){const loc=factory(scope);for(let i=0;i<await loc.count();i++)if(await loc.nth(i).isVisible().catch(()=>false))found.push(loc.nth(i));}if(found.length===1)return found[0];if(found.length>1)throw Error('Ambiguous native '+label);await page.waitForTimeout(100);}throw Error('Native control unavailable: '+label);}
  async function focused(loc){return loc.evaluate(el=>{let active=el.ownerDocument.activeElement;const target=active?.getAttribute('aria-activedescendant');if(target)active=el.ownerDocument.getElementById(target)||active;return !!active&&(active===el||el.contains(active)||(active.matches('button,input,[role="button"],[role="menuitem"],[role="option"]')&&active.contains(el)));}).catch(()=>false);}
  async function focusText(){return page.evaluate(()=>{let doc=document,el=doc.activeElement;try{while(el?.tagName==='IFRAME'&&el.contentDocument){doc=el.contentDocument;el=doc.activeElement;}}catch{}return [el?.tagName,el?.getAttribute('aria-label'),el?.textContent?.trim()?.slice(0,65)].filter(Boolean).join(' ');});}
  async function fits(){return page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.body.scrollWidth<=innerWidth+1);}
  async function inView(loc,name){const box=await loc.boundingBox(),v=page.viewportSize();assert(box&&box.width>0&&box.height>0&&box.x>=-2&&box.x+box.width<=v.width+2&&box.y+box.height>=0&&box.y<v.height,name+' clipped: '+JSON.stringify(box));ck(name+' keyboard target fits '+v.width+'px',await fits());}
  async function tabTo(loc,name,max=100){const trace=[];for(let i=0;i<=max;i++){if(await focused(loc)){await inView(loc,name);return;}trace.push(await focusText());await page.keyboard.press('Tab');}throw Error('Keyboard could not reach '+name+': '+trace.slice(-15).join(' | '));}
  async function activate(loc,name){await tabTo(loc,name);await page.keyboard.press('Enter');}
  async function toolbarTo(loc,name){await page.keyboard.press('Alt+F10');for(let i=0;i<25;i++){if(await focused(loc)){await inView(loc,name);return;}await page.keyboard.press('ArrowRight');}await tabTo(loc,name,60);}
  async function chooseBySearch(item){await tabTo(search(),'Search media');await page.keyboard.press('Control+A');await page.keyboard.type(item.title);await page.keyboard.press('Enter');const button=dialog().getByRole('button',{name:'Select '+item.title,exact:true});await button.waitFor();await activate(button,item.title);ck('explicit focused selection '+item.title,await button.getAttribute('aria-pressed')==='true');}
  async function imagePaths(){return gallery().locator('[data-type="core/image"] img').evaluateAll(imgs=>imgs.map(i=>i.getAttribute('src')));}
  async function exactImages(assets){await page.waitForFunction(paths=>{const doc=document.querySelector('iframe[name=editor-canvas]')?.contentDocument;if(!doc)return false;return JSON.stringify([...doc.querySelectorAll('[data-type="core/gallery"] [data-type="core/image"] img')].map(i=>i.getAttribute('src')))===JSON.stringify(paths);},assets.map(a=>a.src));}
  async function save(){await page.getByRole('button',{name:'Save draft',exact:true}).click();await page.getByText('Draft saved. Not published.',{exact:false}).waitFor({timeout:30000});}
  try{
    await page.goto(admin+'/login');await page.getByLabel('Email',{exact:true}).fill('editor@kern.test');await page.getByLabel('Password',{exact:true}).fill(E.GUARD_EDITOR_PASSWORD);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(u=>u.pathname!='/login');
    const a=await upload('primary.png','Frame gallery A'),b=await upload('collision-a.png','Frame gallery B'),c=await upload('collision-b.png','Frame gallery C');
    const record=await post('/api/v1/content',{type:'page',title:'Frame compact gallery',path:'/frame-compact-gallery',fields:{},body:empty,contract_version:1});
    const editorURL=admin+'/admin/content/'+record.id;
    await page.goto(editorURL);const para=frame().locator('p[contenteditable=true]').first();await para.waitFor({timeout:60000});await para.click();await page.keyboard.type('/gallery');
    // Native completion can render equivalent options in the parent and
    // iframe. Verify actual editable-canvas focus and a visible exact option;
    // commit through Enter, not a forced click or direct store dispatch.
    await page.waitForFunction(()=>{const canvas=document.querySelector('iframe[name=editor-canvas]'),doc=canvas?.contentDocument;
      const visibleOption=(d)=>[...d.querySelectorAll('[role=option]')].some(el=>el.textContent?.trim()==='Gallery'&&el.getClientRects().length);
      return !!doc&&document.activeElement===canvas&&!!doc.activeElement?.closest('[contenteditable=true]')&&(visibleOption(doc)||visibleOption(document));});
    await page.keyboard.press('Enter');await gallery().waitFor();
    const initial=gallery().getByRole('button',{name:'Media Library',exact:true});await initial.waitFor();
    await activate(initial,'Native Gallery initial Media Library');await dialog().waitFor();
    ck('390px initial picker autofocus Search',await focused(search()));
    await chooseBySearch(a);await chooseBySearch(b);
    const move=queue().getByRole('button',{name:'Move '+b.title+' earlier',exact:true});
    await activate(move,'Move second image earlier');
    ck('keyboard reorder exact queue',JSON.stringify(await queue().locator('.media-order-name').allTextContents())===JSON.stringify([b.title,a.title]));
    await shot('gallery-picker-390');await activate(dialog().getByRole('button',{name:'Select 2 images',exact:true}),'Select two images');await dialog().waitFor({state:'hidden'});
    await exactImages([b,a]);ck('native Gallery insertion matches explicit keyboard order',JSON.stringify(await imagePaths())===JSON.stringify([b.src,a.src]));
    await save();const first=await get('/api/v1/content/'+record.id);ck('actual Gallery save contains both exact images',first.draft.body.includes(b.src)&&first.draft.body.includes(a.src)&&first.draft.body.indexOf(b.src)<first.draft.body.indexOf(a.src));
    await page.setViewportSize({width:320,height:844});await page.goto(editorURL);await exactImages([b,a]);ck('320px saved Gallery reopened without page overflow',await fits());
    // On compact viewports the floating toolbar can overlap a child.
    // Use Studio's genuine native List View, selecting the exact Gallery
    // root by its actual client ID, not a forced pointer or store dispatch.
    const galleryId=await gallery().getAttribute('data-block');assert(galleryId);
    const railToggle=page.getByRole('button',{name:'Editing tools',exact:true});
    if(await railToggle.getAttribute('aria-expanded')==='false')await activate(railToggle,'Compact editing drawer');
    const outlineButton=page.getByRole('tab',{name:'Outline',exact:true});
    if(await outlineButton.getAttribute('aria-selected')!=='true'){
      const addTab=page.getByRole('tab',{name:'Add Block',exact:true});await tabTo(addTab,'Native selected Add Block tab');
      await page.keyboard.press('ArrowRight');
      ck('native tab arrow focuses and activates Outline',await focused(outlineButton)&&await outlineButton.getAttribute('aria-selected')==='true');
      await inView(outlineButton,'Compact native Outline');
    }
    const tree=page.getByRole('treegrid',{name:'Block navigation structure'});await tree.waitFor();
    const galleryRow=tree.locator('a[href="#block-'+galleryId+'"]');await galleryRow.waitFor();
    await activate(galleryRow,'Exact Gallery Outline row');
    const selected=loc=>loc.evaluate(el=>el.classList.contains('is-selected')||el.getAttribute('aria-selected')==='true');
    for(let i=0;i<50&&!(await selected(gallery()));i++)await page.waitForTimeout(100);
    ck('320px native Outline selected exact Gallery root',await selected(gallery()));
    await shot('gallery-outline-selection-320');
    await activate(page.getByRole('button',{name:'Close editing tools',exact:true}),'Close editing drawer');await tree.waitFor({state:'hidden'});
    assert(await selected(gallery()),'Closing Outline preserves exact selected Gallery');
    async function openAdd(){
      const tools=page.getByRole('button',{name:'Block tools',exact:true});
      await activate(tools,'Compact Gallery Block tools');
      const toolbar=page.getByRole('toolbar',{name:'Block tools',exact:true});await toolbar.waitFor();
      const add=toolbar.getByRole('button',{name:/^Add(?: image| images)?$/i});await add.waitFor();
      for(let i=0;i<30&&!(await focused(add));i++)await page.keyboard.press('ArrowRight');
      assert(await focused(add),'Keyboard native toolbar arrows must reach actual selected Gallery Add');
      await inView(add,'Gallery Add');await page.keyboard.press('Enter');
      const library=page.getByText('Open Media Library',{exact:true});await library.waitFor({timeout:15000});
      for(let i=0;i<12&&!(await focused(library));i++)await page.keyboard.press('ArrowDown');
      if(!(await focused(library)))await tabTo(library,'Open Media Library',40);
      await inView(library,'Open Media Library');await shot('gallery-add-menu-320');await page.keyboard.press('Enter');
      await dialog().waitFor();ck('320px Add modal focuses real Search',await focused(search()));
    }
    await openAdd();await chooseBySearch(c);await shot('gallery-add-320');await page.keyboard.press('Escape');await dialog().waitFor({state:'hidden'});
    await page.waitForFunction(()=>{const active=document.activeElement;if(!active||active===document.body)return false;if(active.tagName==='IFRAME'){const doc=active.contentDocument;return !!doc?.activeElement?.closest('[data-type="core/gallery"]');}return !!active.closest('.block-editor-block-toolbar')&&/^Add(?: image| images)?$/i.test(active.textContent?.trim()||active.getAttribute('aria-label')||'');});
    ck('320px Add Escape restores same contextual Gallery focus and no change',await fits()&&await selected(gallery())&&JSON.stringify(await imagePaths())===JSON.stringify([b.src,a.src])&&(await get('/api/v1/content/'+record.id)).draft.id===first.draft.id);
    // Reopen Add and append a new image. Existing ordered children stay exact.
    await openAdd();await queue().getByText(/2 existing images stay in their current order.*10 more available/).waitFor();await chooseBySearch(c);await queue().getByText(/2 existing images stay in their current order.*9 more available/).waitFor();await activate(dialog().getByRole('button',{name:'Add 1 image',exact:true}),'Add one image');await dialog().waitFor({state:'hidden'});
    await exactImages([b,a,c]);await save();const second=await get('/api/v1/content/'+record.id);await page.goto(editorURL);await exactImages([b,a,c]);ck('actual append save/reopen preserves both existing children and appends exact new image',second.draft.id!==first.draft.id&&await fits());
    ck('no invalid native blocks, external requests or browser errors',invalid.length===0&&external.length===0&&errors.length===0);
    console.log('Frame actual compact Gallery picker UX '+checks+'/0. Public geometry and release are independent Guard tests.');
  }finally{await ctx.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
