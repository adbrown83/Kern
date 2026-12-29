#!/usr/bin/env node
'use strict';
// Actual disposable normal core-only Studio, native Image controls and real
// managed media. Focus/reflow evidence only; Guard owns matched public/preview
// geometry and publication/outage. No mock backend or substitute editor.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env;
const local=x=>{const u=new URL(x);assert(['http:','https:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);return u.origin;};
const fixture=path.resolve(E.GUARD_MEDIA_FIXTURE_ROOT||'missing','primary.png');
let count=0;
const ck=(message,ok)=>{assert(ok,message);count++;console.log('PASS '+message);};
(async()=>{
  assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');assert(fs.statSync(fixture).isFile());
  const admin=local(E.GUARD_ADMIN_ORIGIN),browser=await launchBrowser(),errors=[],invalid=[],external=[];
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===admin||['data:','blob:','about:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(/invalid block|block validation failed|unexpected or invalid content/i.test(m.text()))invalid.push(m.text());});
  const frame=()=>page.frameLocator('iframe[name=editor-canvas]');
  const actualImage=()=>frame().locator('[data-type="core/image"] img').first();
  const screenshotDir=E.FRAME_IMAGE_UX_SCREENSHOTS;
  if(screenshotDir)fs.mkdirSync(screenshotDir,{recursive:true});
  async function shot(name){if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,name+'.png')});}
  async function get(route){const r=await context.request.get(admin+route,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(r.status(),200,route);return r.json();}
  async function post(route,body,multipart=false){
    const csrf=await page.locator('meta[name=csrf-token]').getAttribute('content');assert(csrf);
    const r=await context.request.post(admin+route,{headers:{accept:'application/json','x-csrf-token':csrf},...(multipart?{multipart:body}:{data:body}),maxRedirects:0});
    assert.equal(r.status(),201,route+' '+(await r.text()).slice(0,200));return r.json();
  }
  async function visible(factory,label){
    const until=Date.now()+20000;
    while(Date.now()<until){
      const found=[];
      for(const scope of [page,frame()]){
        const loc=factory(scope);for(let i=0;i<await loc.count();i++)if(await loc.nth(i).isVisible().catch(()=>false))found.push(loc.nth(i));
      }
      if(found.length===1)return found[0];
      if(found.length>1)throw Error('Ambiguous visible native control '+label);
      await page.waitForTimeout(100);
    }
    throw Error('Native control unavailable: '+label);
  }
  const label=name=>visible(s=>s.getByLabel(name,{exact:true}),name);
  const role=(r,name)=>visible(s=>s.getByRole(r,{name,exact:true}),name);
  async function activeText(){
    return page.evaluate(()=>{
      let doc=document,el=doc.activeElement;
      try{while(el?.tagName==='IFRAME'&&el.contentDocument){doc=el.contentDocument;el=doc.activeElement;}}catch{}
      const target=el?.getAttribute('aria-activedescendant');if(target)el=doc.getElementById(target)||el;
      return [el?.tagName,el?.getAttribute('role'),el?.getAttribute('aria-label'),el?.textContent?.trim()?.slice(0,80)].filter(Boolean).join(' ');
    });
  }
  async function focused(loc){return loc.evaluate(el=>{
    let active=el.ownerDocument.activeElement;const descendant=active?.getAttribute('aria-activedescendant');
    if(descendant)active=el.ownerDocument.getElementById(descendant)||active;
    return !!active&&(el===active||el.contains(active)||(active.matches('button,input,[role="button"],[role="menuitem"],[role="option"]')&&active.contains(el)));
  }).catch(()=>false);}
  function shellFits(){
    return page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.body.scrollWidth<=innerWidth+1);
  }
  async function inView(loc,name){
    const box=await loc.boundingBox(),v=page.viewportSize();
    assert(box&&box.width>0&&box.height>0&&box.x>=-2&&box.x+box.width<=v.width+2&&box.y+box.height>=0&&box.y<v.height,
      name+' must be visible and horizontally within the viewport; '+JSON.stringify(box));
    ck(name+' focused control horizontally fits '+v.width+'px',await shellFits());
  }
  async function tabTo(loc,name,max=80){
    const trace=[];
    for(let i=0;i<=max;i++){
      if(await focused(loc)){await inView(loc,name);return i;}
      if(i===max)break;
      trace.push(await activeText());await page.keyboard.press('Tab');
    }
    throw Error('Keyboard Tab did not reach '+name+' from selected native block/settings. Last focus steps: '+trace.slice(-15).join(' | '));
  }
  async function toolbarTo(loc,name){
    if(await focused(loc)){await inView(loc,name);return;}
    // Stock block editor shortcut selects its nearest toolbar. Roving
    // toolbar focus is deliberate; arrows, not Tab, traverse its buttons.
    await page.keyboard.press('Alt+F10');const trace=[];
    for(let i=0;i<25;i++){
      if(await focused(loc)){await inView(loc,name);return;}
      trace.push(await activeText());await page.keyboard.press('ArrowRight');
    }
    // Some editor contexts expose the toolbar through normal Tab navigation.
    try{await tabTo(loc,name,60);}catch(e){throw Error(e.message+'; toolbar: '+trace.slice(-10).join(' | '));}
  }
  async function chooseSquare(trigger){
    await tabTo(trigger,'Aspect ratio');
    await page.keyboard.press('Enter');
    const option=await visible(s=>s.getByRole('option',{name:/square/i}),'Square preset');
    for(let i=0;i<20;i++){
      const current=await activeText();
      if(/square/i.test(current)){await page.keyboard.press('Enter');return;}
      // Custom select may expose roving DOM focus or active descendant.
      if(await focused(option)){await page.keyboard.press('Enter');return;}
      await page.keyboard.press('ArrowDown');
    }
    throw Error('Keyboard arrow traversal could not reach Square preset; current: '+await activeText());
  }
  async function editNumber(control,name,value){
    await tabTo(control,name);await page.keyboard.press('Control+A');await page.keyboard.type(String(value));await page.keyboard.press('Tab');
    const actual=await control.inputValue();assert.equal(parseInt(actual,10),value,name+' accepted a real keyboard number, not a drag-only control');
  }
  async function selectImage(openSettings=true){const im=actualImage();await im.waitFor({timeout:30000});await im.click();if(!openSettings)return im;
    // The real selected Image controls now live in the right Block pane.
    const settings=page.getByRole('button',{name:'Inspector',exact:true});await settings.waitFor();if(await settings.getAttribute('aria-expanded')==='false')await settings.click();
    await page.getByRole('tab',{name:'Block',exact:true}).waitFor();
    if(await page.getByRole('tab',{name:'Block',exact:true}).getAttribute('aria-selected')!=='true')await page.getByRole('tab',{name:'Block',exact:true}).click();
    assert.equal(await page.getByRole('tab',{name:'Block',exact:true}).getAttribute('aria-selected'),'true');return im;}
  try{
    await page.goto(admin+'/login');await page.getByLabel('Email',{exact:true}).fill('editor@kern.test');await page.getByLabel('Password',{exact:true}).fill(E.GUARD_EDITOR_PASSWORD);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(u=>u.pathname!='/login');
    const item=await post('/api/v1/media',{file:{name:'frame-ux.png',mimeType:'image/png',buffer:fs.readFileSync(fixture)},title:'Frame mobile image UX',default_alt:'Library suggestion'},true);
    const body='<!-- wp:image {"id":'+item.id+',"sizeSlug":"full","linkDestination":"none"} -->\n<figure class="wp-block-image size-full"><img src="'+item.src+'" alt="Frame contextual alt" class="wp-image-'+item.id+'"/></figure>\n<!-- /wp:image -->';
    const record=await post('/api/v1/content',{type:'page',title:'Frame mobile image controls',path:'/frame-mobile-image-controls',fields:{},body,contract_version:1});
    const editorURL=admin+'/admin/content/'+record.id;
    await page.goto(editorURL);const im=await selectImage();
    ck('390px actual Studio shell and selected native Image fit viewport',await shellFits());
    const aspect=await label('Aspect ratio');await chooseSquare(aspect);
    await page.waitForFunction(()=>{const im=document.querySelector('iframe[name=editor-canvas]')?.contentDocument?.querySelector('[data-type="core/image"] img');return !!im&&im.ownerDocument.defaultView.getComputedStyle(im).aspectRatio.replace(/\s+/g,'')==='1/1';});
    ck('native aspect ratio changed by keyboard',true);
    const cover=await role('radio','Cover'),contain=await role('radio','Contain');
    await tabTo(cover,'Cover scale');await page.keyboard.press('ArrowRight');
    ck('native Contain scale changed by arrow key',await contain.getAttribute('aria-checked')==='true');
    await page.keyboard.press('ArrowLeft');ck('native Cover scale restored by arrow key',await cover.getAttribute('aria-checked')==='true');
    await editNumber(await label('Width'),'Width',240);
    await editNumber(await label('Height'),'Height',160);
    await editNumber(await label('Focal point left position'),'Focal point left position',25);
    await editNumber(await label('Focal point top position'),'Focal point top position',75);
    ck('390px actual keyboard dimensions and two-axis focal settings reached',await shellFits());await shot('image-controls-390');
    await selectImage(false);await page.keyboard.press('Alt+F10');await page.getByRole('toolbar',{name:'Block tools',exact:true}).locator(':focus').waitFor();const captionButton=await role('button','Add caption');await toolbarTo(captionButton,'Add caption');await page.keyboard.press('Enter');
    const caption=frame().locator('[data-type="core/image"] figcaption[contenteditable="true"]').first();await caption.waitFor({timeout:15000});
    await tabTo(caption,'Native caption');await page.keyboard.type('Frame mobile caption');
    ck('native caption typed using keyboard',await caption.innerText()==='Frame mobile caption');
    const save=page.getByRole('button',{name:'Save draft',exact:true});await save.click();await page.getByText('Draft saved. Not published.',{exact:false}).waitFor({timeout:30000});
    const saved=await get('/api/v1/content/'+record.id);ck('actual keyboard edits save exact new draft without changing asset metadata',saved.draft.id!==record.draft.id&&saved.draft.body.includes('Frame mobile caption')&&saved.draft.body.includes('Frame contextual alt')&&(await get('/api/v1/media/'+item.id)).default_alt==='Library suggestion');
    await page.setViewportSize({width:320,height:844});await page.goto(editorURL);await selectImage();
    ck('320px actual Studio shell and selected native Image fit viewport',await shellFits());
    await tabTo(await label('Aspect ratio'),'Aspect ratio reopen');
    const currentScale=await role('radio','Cover');await tabTo(currentScale,'Cover scale reopen');
    for(const [name,value] of [['Width',240],['Height',160],['Focal point left position',25],['Focal point top position',75]]){
      const control=await label(name);await tabTo(control,name+' reopen');ck(name+' exact value survives mobile reopen',parseInt(await control.inputValue(),10)===value);
    }
    ck('320px actual native caption remains present',await frame().locator('[data-type="core/image"] figcaption').first().innerText()==='Frame mobile caption');
    await shot('image-controls-320');
    // The stock Replace toolbar leads to the same site-scoped picker. Escape
    // cancels without mutation and must return focus (not body or hidden modal).
    await selectImage(false);await page.keyboard.press('Alt+F10');await page.getByRole('toolbar',{name:'Block tools',exact:true}).locator(':focus').waitFor();const replace=await role('button','Replace');await toolbarTo(replace,'Replace');await page.keyboard.press('Enter');
    const library=page.getByText('Open Media Library',{exact:true});await library.waitFor({timeout:15000});
    // Native Replace menu uses roving arrow focus; no pointer or forced focus.
    for(let i=0;i<12&&!(await focused(library));i++)await page.keyboard.press('ArrowDown');
    await shot('replace-menu-320');
    if(!(await focused(library)))await tabTo(library,'Open Media Library',30);
    await inView(library,'Open Media Library');await page.keyboard.press('Enter');
    const dialog=page.getByRole('dialog',{name:'Choose an image',exact:true});await dialog.waitFor();
    ck('320px actual picker focuses Search',await dialog.getByLabel('Search media',{exact:true}).evaluate(el=>el===document.activeElement));
    await shot('image-picker-320');await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(()=>{
      const active=document.activeElement;if(!active||active===document.body||!active.isConnected)return false;
      if(active.tagName==='IFRAME')return !!active.contentDocument?.activeElement&&active.contentDocument.activeElement!==active.contentDocument.body;
      return !!active.closest('.kern-editor,[role="toolbar"],.block-editor-block-toolbar,.components-popover')||active.getAttribute('aria-label')==='Replace'||active.textContent?.trim()==='Replace';
    });
    ck('cancelled native picker returns focus and leaves saved revision unchanged',await shellFits()&&(await get('/api/v1/content/'+record.id)).draft.id===saved.draft.id);
    ck('no nonlocal requests, browser errors or invalid native blocks',external.length===0&&errors.length===0&&invalid.length===0);
    console.log('Frame actual mobile native Image UX '+count+'/0. Guard owns separate public/preview geometry, permissions and publication.');
  }finally{await context.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
