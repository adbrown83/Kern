'use strict';
// Actual fresh core-only Editor actor. Native Gutenberg tools, not a mock.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env;
let checks=0;const ck=(label,ok)=>{assert(ok,label);checks++;console.log('PASS '+label);};
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');
 const url=new URL(E.GUARD_ADMIN_ORIGIN);assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/');const admin=url.origin;
 const browser=await launchBrowser(),ctx=await browser.newContext({viewport:{width:1440,height:900}}),external=[],errors=[],invalid=[];
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===admin||['about:','blob:','data:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort();});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));p.on('console',m=>{if(/invalid block|block validation failed|unexpected or invalid content/i.test(m.text()))invalid.push(m.text());});
 const frame=()=>p.frameLocator('iframe[name=editor-canvas]');
 const protectedParts=()=>frame().locator('[data-kern-protected]');
 const rootBlocks=()=>frame().locator('main.kern-content [data-type]');
 const outline=()=>p.getByRole('treegrid',{name:'Block navigation structure'});
 const rail=()=>p.getByRole('complementary',{name:'Editing tools',exact:true});
 const inspector=()=>p.getByRole('complementary',{name:'Inspector',exact:true});
 const railTab=name=>rail().getByRole('tab',{name,exact:true});
 const inspectorTablist=()=>inspector().getByRole('tablist',{name:'Inspector panels',exact:true});
 const inspectorTab=name=>inspectorTablist().getByRole('tab',{name,exact:true});
 const addButton=name=>p.getByRole('button',{name,exact:true});
 const savedText=()=>p.getByText('Draft saved. Not published.',{exact:false});
 const shots=E.FRAME_EDITOR_TOOLS_SCREENSHOTS;if(shots)fs.mkdirSync(shots,{recursive:true});
 async function shot(name){if(shots)await p.screenshot({path:path.join(shots,name+'.png')});}
 async function api(route,data,multipart=false){const options={headers:{accept:'application/json'},maxRedirects:0};if(data){options.headers['x-csrf-token']=await p.locator('meta[name=csrf-token]').getAttribute('content');options[multipart?'multipart':'data']=data;}const r=data?await ctx.request.post(admin+route,options):await ctx.request.get(admin+route,options);assert.equal(r.status(),data?201:200,route);return r.json();}
 async function fit(){return p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.body.scrollWidth<=innerWidth+1);}
 async function inView(loc,name){const v=p.viewportSize();
 // Native floating popovers animate/reflow briefly after open or search.
 // Require two consecutive actual in-viewport measurements at a stable
 // position before action, or fail with the final exact diagnostics.
 let b=null,shell=false,ok=false,previous=null;
 const deadline=Date.now()+3000;
 while(Date.now()<deadline){
   try{await loc.scrollIntoViewIfNeeded({timeout:Math.min(500,Math.max(1,deadline-Date.now()))});b=await loc.boundingBox({timeout:500});}
   catch(e){if(!/not attached|detached|Timeout/i.test(String(e)))throw e;b=null;previous=null;await p.waitForTimeout(50);continue;}
   shell=await fit();
   const fits=!!b&&b.width>0&&b.height>0&&b.x>=-2&&b.x+b.width<=v.width+2&&b.y<v.height&&b.y+b.height>0&&shell;
   if(fits&&previous&&['x','y','width','height'].every(k=>Math.abs(previous[k]-b[k])<=.5)){ok=true;break;}
   previous=fits?b:null;await p.waitForTimeout(50);
 }
 if(!ok){console.log('Native UI geometry diagnostic '+name+' '+JSON.stringify({box:b,viewport:v,shell,dom:await loc.evaluate(e=>({tag:e.tagName,role:e.getAttribute('role'),className:e.className,overflow:[document.documentElement.scrollWidth,document.body.scrollWidth,innerWidth],rect:e.getBoundingClientRect().toJSON()}),undefined,{timeout:500}).catch(()=>null),overflowSources:await p.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {tag:e.tagName,role:e.getAttribute('role'),aria:e.getAttribute('aria-label'),cls:typeof e.className==='string'?e.className:'',left:r.left,right:r.right,width:r.width,top:r.top,bottom:r.bottom,position:s.position,overflow:s.overflow,widthCss:s.width,maxWidth:s.maxWidth,visible:s.visibility==='visible'&&s.display!=='none'&&r.width>0&&r.height>0};}).filter(x=>x.visible&&x.right>innerWidth+1&&x.top<innerHeight&&x.bottom>0).sort((a,b)=>b.right-a.right).slice(0,20))}));await shot('failed-'+name.toLowerCase().replace(/[^a-z0-9]+/g,'-'));}
 ck(name+' visible and fits '+v.width+'px',ok);}
 async function activate(loc,name){await inView(loc,name);await loc.focus();await p.keyboard.press('Enter');}
 async function assertTabFocus(tab,label){
   const id=await tab.getAttribute('id');assert(id);
   try{
     await p.waitForFunction(id=>{const el=document.getElementById(id);return el?.getAttribute('aria-selected')==='true'&&document.activeElement===el;},id,{timeout:5000});
     await p.waitForTimeout(100); // Native Library may move focus after its initial commit.
     ck(label,await tab.getAttribute('aria-selected')==='true'&&await tab.evaluate(e=>e===e.ownerDocument.activeElement));
   }catch(e){console.log('Actual tab focus diagnostic '+label+' '+JSON.stringify(await p.evaluate(id=>{const selected=document.getElementById(id),a=document.activeElement;return {selected:selected?.getAttribute('aria-selected'),active:{tag:a?.tagName,id:a?.id,role:a?.getAttribute('role'),label:a?.getAttribute('aria-label'),placeholder:a?.getAttribute('placeholder'),text:a?.textContent?.trim()?.slice(0,60)}};},id)));await shot('tab-focus-failure');throw e;}
 }
 async function openRail(tab){
   const toggle=addButton('Editing tools');await toggle.waitFor();
   if(await toggle.getAttribute('aria-expanded')==='false')await activate(toggle,'Open editing tools');
   await rail().waitFor();const t=railTab(tab);await t.waitFor();
   if(await t.getAttribute('aria-selected')!=='true'){
     const chosen=rail().getByRole('tab',{selected:true});await inView(chosen,'Selected native rail tab');await chosen.focus();await p.keyboard.press('ArrowRight');
     await assertTabFocus(t,'native rail roving arrow switches and focuses '+tab);
     await inView(t,tab+' native rail tab');
   }else await inView(t,tab+' native rail tab');
 }
 async function closeRail(){
   if(await addButton('Editing tools').getAttribute('aria-expanded')==='true'){
     await activate(rail().getByRole('button',{name:'Close editing tools',exact:true}),'Close editing tools');
     await rail().waitFor({state:'hidden'});
     await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Editing tools');
   }
 }
 async function insert(button,label){
   let surface;
   if(button==='Add Block'){
     await openRail('Add Block');surface=rail().getByRole('tabpanel',{name:'Add Block',exact:true});
   }else{
     await activate(addButton(button),button);surface=p.locator('.block-editor-inserter__popover');
   }
   await surface.waitFor();const search=surface.getByRole('searchbox',{name:'Search',exact:true});await search.fill(label);
   const option=surface.getByRole('option',{name:label,exact:true});await option.waitFor();await inView(option,label+' native tile');await option.click();
   if(button!=='Add Block')await surface.waitFor({state:'hidden'});
 }
 async function ensureInspector(tab){
   if(await addButton('Inspector').getAttribute('aria-expanded')==='false')await activate(addButton('Inspector'),'Open inspector');
   await inspector().waitFor();const t=inspectorTab(tab);
   if(await t.getAttribute('aria-selected')!=='true'){
     const chosen=inspectorTablist().getByRole('tab',{selected:true});await inView(chosen,'Selected inspector tab');await chosen.focus();await p.keyboard.press('ArrowRight');
     await assertTabFocus(t,'inspector roving arrow switches and focuses '+tab);
   }
 }
 async function order(){return rootBlocks().evaluateAll(blocks=>blocks.map(el=>({id:el.getAttribute('data-block'),type:el.getAttribute('data-type')})));}
 async function selectedBlock(id){return frame().locator('[data-block="'+id+'"]').evaluate(e=>e.classList.contains('is-selected')||e.getAttribute('aria-selected')==='true');}
 async function selectOutline(id){const link=outline().locator('a[href="#block-'+id+'"]');await link.waitFor();await activate(link,'Native outline row');for(let i=0;i<30&&!(await selectedBlock(id));i++)await p.waitForTimeout(100);ck('native outline selects exact existing canvas block',await selectedBlock(id));return link;}
 async function compact(id,asset){
  await p.setViewportSize({width:320,height:844});await p.goto(admin+'/admin/content/'+id);const nativeImage=frame().locator('[data-type="core/image"]').first(),h=frame().locator('h2[contenteditable=true]');await nativeImage.locator('img').waitFor();ck('compact fresh editing rail collapsed',await addButton('Editing tools').getAttribute('aria-expanded')==='false'&&!(await rail().isVisible()));await inView(addButton('Editing tools'),'Compact editing tools toggle');await inView(addButton('Show Site Context'),'Compact context toggle');
  ck('fresh compact reopen default focus mode and exact persisted native heading/image',await protectedParts().count()===0&&await h.innerText()==='Native visible heading'&&await nativeImage.locator('img').getAttribute('src')===asset.src);
  await openRail('Outline');await outline().waitFor();const imageId=await nativeImage.getAttribute('data-block');await selectOutline(imageId);await closeRail();ck('closing compact rail preserves exact native selected image',await selectedBlock(imageId));
  await p.keyboard.press('Alt+F10');
  const toolbar=p.getByRole('toolbar',{name:'Block tools',exact:true});await toolbar.waitFor();
  await toolbar.locator(':focus').waitFor();ck('native toolbar keyboard shortcut reaches selected block tools',await toolbar.locator(':focus').count()===1);
  const options=toolbar.getByRole('button',{name:'Options',exact:true});await options.waitFor();
  for(let i=0;i<30&&!(await options.evaluate(el=>el===el.ownerDocument.activeElement));i++)await p.keyboard.press('ArrowRight');
  ck('compact native toolbar keyboard arrows reach last Options control',await options.evaluate(el=>el===el.ownerDocument.activeElement));
  ck('native toolbar focus auto-scroll reveals last option without clipping',await options.evaluate(el=>{
    const bar=el.closest('.block-editor-block-toolbar'),r=el.getBoundingClientRect(),b=bar?.getBoundingClientRect();
    return !!b&&r.left>=b.left-2&&r.right<=b.right+2&&r.left>=-2&&r.right<=innerWidth+2;
  })&&await fit());
  await shot('compact-toolbar-scroll');
  await ensureInspector('Block');const settings=p.locator('#kern-image-settings');await settings.waitFor();
  await inView(settings,'Actual Image settings region');ck('compact actual Block inspector tab contains selected Image settings',await inspectorTab('Block').getAttribute('aria-selected')==='true'&&await inspector().locator('#kern-image-settings').count()===1&&!await rail().isVisible());await shot('image-settings-320');
  ck('compact native settings reachable without whole-page overflow',await fit());
 }
 async function compactInsert(record){
  await p.setViewportSize({width:390,height:844});
  const editorPath='/admin/content/'+record.id;
  if(new URL(p.url()).pathname!==editorPath)await p.goto(admin+editorPath);
  await frame().locator('p[contenteditable=true]').first().waitFor();
  ck('390 compact fresh editing rail initially collapsed',await addButton('Editing tools').getAttribute('aria-expanded')==='false');
  await openRail('Add Block');await shot('native-add-390');
  await insert('Add Block','Heading');const heading=frame().locator('h2[contenteditable=true]');await heading.waitFor();await rail().waitFor({state:'hidden'});
  const id=await heading.evaluate(e=>e.closest('[data-block]').getAttribute('data-block'));assert(id);
  // Gutenberg's iframe editing host can be the native contenteditable BODY.
  // Prove the actual keyboard caret, not just activeElement, belongs to the
  // exact inserted H2 occurrence and native selection, then type immediately.
  try{await p.waitForFunction(id=>{
    const iframe=document.querySelector('iframe[name=editor-canvas]'),doc=iframe?.contentDocument,active=doc?.activeElement,selection=doc?.getSelection();
    const blockFor=node=>(node?.nodeType===1?node:node?.parentElement)?.closest('[data-type="core/heading"][data-block]');
    const selected=doc?.querySelector('[data-type="core/heading"].is-selected,[data-type="core/heading"][aria-selected="true"]');
    return document.activeElement===iframe&&!!active?.closest('[contenteditable=true]')&&!!selection?.isCollapsed&&selection.rangeCount>0&&blockFor(selection.anchorNode)?.getAttribute('data-block')===id&&blockFor(selection.focusNode)?.getAttribute('data-block')===id&&selected?.getAttribute('data-block')===id;
  },id,{timeout:10000});}
  catch(e){console.log('Compact native insert caret diagnostic '+JSON.stringify(await p.evaluate(()=>{const iframe=document.querySelector('iframe[name=editor-canvas]'),doc=iframe?.contentDocument,outer=document.activeElement,inner=doc?.activeElement,selection=doc?.getSelection(),describe=e=>e?{tag:e.tagName,id:e.id,className:typeof e.className==='string'?e.className:'',label:e.getAttribute('aria-label'),type:e.getAttribute('data-type')}:null;return {outer:describe(outer),inner:describe(inner),anchor:describe(selection?.anchorNode?.nodeType===1?selection.anchorNode:selection?.anchorNode?.parentElement),focus:describe(selection?.focusNode?.nodeType===1?selection.focusNode:selection?.focusNode?.parentElement),rangeCount:selection?.rangeCount,collapsed:selection?.isCollapsed,canvasSelected:describe(doc?.querySelector('[data-type].is-selected')),railOpen:!document.getElementById('studio-editor-rail')?.hidden};})));await shot('compact-insert-focus-failure');throw e;}
  await p.keyboard.type('Compact native heading');ck('390 native insertion closes drawer and preserves exact inserted block keyboard caret',await heading.innerText()==='Compact native heading'&&await fit());
  await addButton('Save draft').click();await savedText().waitFor();
  const saved=await api('/api/v1/content/'+record.id);ck('compact immediate keyboard heading saves exact new immutable revision',saved.draft.id!==record.draft.id&&saved.draft.body.includes('Compact native heading'));
  await p.reload();await frame().locator('h2[contenteditable=true]').waitFor();
  ck('compact saved heading reopens exact, drawer collapsed',await frame().locator('h2[contenteditable=true]').innerText()==='Compact native heading'&&await addButton('Editing tools').getAttribute('aria-expanded')==='false'&&await fit());
 }
 try{
  await p.goto(admin+'/login');await p.getByLabel('Email',{exact:true}).fill('editor@kern.test');await p.getByLabel('Password',{exact:true}).fill(E.GUARD_EDITOR_PASSWORD);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');
  await p.getByRole('heading',{name:'No pages yet',exact:true}).waitFor();
  const directoryRailWidth=(await p.getByRole('complementary',{name:'Site workspace',exact:true}).boundingBox()).width;
  if(E.FRAME_EDITOR_INSERT_ONLY==='1'){
    await p.setViewportSize({width:390,height:844});
    await addButton('New page').click();const form=p.getByRole('dialog');await form.getByLabel('Title',{exact:true}).fill('Compact insertion');await form.getByLabel('Path',{exact:true}).fill('/compact-insertion');await form.getByRole('button',{name:'Create draft',exact:true}).click();
    await p.waitForURL(u=>/^\/admin\/content\/[a-f0-9-]{36}$/.test(u.pathname));
    const record=await api('/api/v1/content/'+new URL(p.url()).pathname.split('/').at(-1));assert.equal(record.capabilities.can_edit,true);assert.equal(record.capabilities.can_publish,false);
    await compactInsert(record);
    ck('focused actual compact insertion no unexpected browser errors, external requests or publication',invalid.length===0&&external.length===0&&errors.length===0&&await api('/api/v1/site/publications/latest')===null);
    console.log('Supplemental actual compact insertion '+checks+'/0; full desktop and toolbar gates separate.');
    return;
  }
  if(E.FRAME_EDITOR_COMPACT_ONLY==='1'){
    // Supplemental focused actual compact proof. Canonical authorized API
    // setup bypasses the already verified desktop insertion sequence, not
    // native selection, toolbar, keyboard, or Settings under test.
    const asset=await api('/api/v1/media',{title:'Editor tools image',default_alt:'Library alt',file:{name:'primary.png',mimeType:'image/png',buffer:fs.readFileSync(path.join(E.GUARD_MEDIA_FIXTURE_ROOT,'primary.png'))}},true);
    const body='<!-- wp:heading -->\n<h2 class="wp-block-heading">Native visible heading</h2>\n<!-- /wp:heading -->\n\n<!-- wp:image {"id":'+asset.id+',"sizeSlug":"full","linkDestination":"none"} -->\n<figure class="wp-block-image size-full"><img src="'+asset.src+'" alt="Library alt" class="wp-image-'+asset.id+'"/></figure>\n<!-- /wp:image -->';
    const record=await api('/api/v1/content',{type:'page',title:'Compact editor tools',path:'/compact-editor-tools',fields:{},contract_version:1,body});
    assert.equal(record.capabilities.can_edit,true);assert.equal(record.capabilities.can_publish,false);
    await compact(record.id,asset);
    ck('compact focused actual proof leaves exact private revision unchanged, no unexpected browser errors or publication',(await api('/api/v1/content/'+record.id)).draft.id===record.draft.id&&invalid.length===0&&external.length===0&&errors.length===0&&await api('/api/v1/site/publications/latest')===null);
    console.log('Supplemental actual compact toolbar and settings '+checks+'/0; desktop insertion not part of this mode.');
    return;
  }

  await addButton('New page').click();const form=p.getByRole('dialog');await form.getByLabel('Title',{exact:true}).fill('Fresh editor tools');await form.getByLabel('Path',{exact:true}).fill('/home');await form.getByRole('button',{name:'Create draft',exact:true}).click();await p.waitForURL(u=>/^\/admin\/content\/[a-f0-9-]{36}$/.test(u.pathname));
  const id=new URL(p.url()).pathname.split('/').at(-1),before=await api('/api/v1/content/'+id);
  assert.equal(before.capabilities.can_edit,true);assert.equal(before.capabilities.can_publish,false);
  await frame().locator('main.kern-content p[contenteditable=true]').first().waitFor();
  await p.getByText(/Start writing in the editable body below, or choose Add Block in the editing rail/).waitFor();
  await openRail('Add Block');
  const editorRailWidth=(await rail().boundingBox()).width;
  ck('editor-only rail wider than directory nav; no duplicate workspace navigation or Back row',editorRailWidth>directoryRailWidth&&await p.getByRole('complementary',{name:'Site workspace',exact:true}).count()===0&&await p.getByRole('link',{name:'Back to pages',exact:true}).count()===0&&await p.getByRole('link',{name:'Pages',exact:true}).count()===1);
  ck('desktop initial right Details inspector and one native persistent Library',await inspectorTab('Details').getAttribute('aria-selected')==='true'&&await rail().getByRole('searchbox',{name:'Search',exact:true}).count()===1);
  ck('default focus mode hides all protected context but body is editable',await protectedParts().count()===0&&await frame().locator('main.kern-content p[contenteditable=true]').first().isVisible());
  const bodyStyle=()=>frame().locator('main.kern-content').evaluate(e=>{const s=e.ownerDocument.defaultView.getComputedStyle(e);return [s.width,s.fontFamily,s.color,s.paddingLeft,s.paddingRight];});
  const focusStyle=await bodyStyle();
  ck('context toggle in top editor actions only; duplicate center controls absent',await p.locator('#kern-content-context-toggle').getByRole('button',{name:'Show Site Context',exact:true}).count()===1&&await p.getByRole('button',{name:'Block tools',exact:true}).count()===0&&await p.getByRole('button',{name:'Image settings',exact:true}).count()===0);
  await shot('focus-empty-1440');
  await activate(addButton('Show Site Context'),'Show Site Context');await frame().locator('[data-kern-protected=header_html]').waitFor();await frame().locator('[data-kern-protected=footer_html]').waitFor();
  ck('explicit full site context preserves exact content styling',JSON.stringify(await bodyStyle())===JSON.stringify(focusStyle));
  await shot('context-full-1440');
  await activate(addButton('Hide Site Context'),'Hide Site Context');await frame().locator('[data-kern-protected=header_html]').waitFor({state:'detached'});
  const afterToggle=await api('/api/v1/content/'+id);ck('context toggle is purely visual, exact unchanged saved revision/body',afterToggle.draft.id===before.draft.id&&afterToggle.draft.body===before.draft.body&&await addButton('Save draft').isDisabled());
  await insert('Add Block','Heading');
  ck('desktop native Library stays docked after insertion',await rail().isVisible()&&await addButton('Editing tools').getAttribute('aria-expanded')==='true');
  const h=frame().locator('h2[contenteditable=true]');await h.waitFor();await h.click();await p.keyboard.type('Native visible heading');
  const headingId=await h.getAttribute('data-block')||await h.evaluate(e=>e.closest('[data-block]').getAttribute('data-block'));assert(headingId);
  await activate(addButton('Show Site Context'),'Show dirty site context');await frame().locator('[data-kern-protected=header_html]').waitFor();await activate(addButton('Hide Site Context'),'Hide dirty site context');await frame().locator('[data-kern-protected=header_html]').waitFor({state:'detached'});
  ck('top view switch preserves same dirty heading and unchanged saved body',await h.innerText()==='Native visible heading'&&await h.evaluate(e=>e.closest('[data-block]').getAttribute('data-block'))===headingId&&await addButton('Save draft').isEnabled()&&(await api('/api/v1/content/'+id)).draft.id===before.draft.id);
  await closeRail();ck('collapsing rail retains dirty native content and exact block instance',await h.innerText()==='Native visible heading'&&await h.evaluate(e=>e.closest('[data-block]').getAttribute('data-block'))===headingId&&await addButton('Save draft').isEnabled()&&(await api('/api/v1/content/'+id)).draft.id===before.draft.id);
  // The sole breadcrumb must retain the browser's actual dirty-navigation
  // protection, not silently discard the native working block.
  const editingUrl=p.url(),departure=p.waitForEvent('dialog',{timeout:10000});
  const clickCrumb=p.getByRole('link',{name:'Pages',exact:true}).click({noWaitAfter:true});
  const warning=await departure;assert.equal(warning.type(),'beforeunload');await warning.dismiss();await clickCrumb;
  ck('dirty breadcrumb prompts before leaving and dismissal keeps exact unsaved block',p.url()===editingUrl&&await h.innerText()==='Native visible heading'&&await h.evaluate(e=>e.closest('[data-block]').getAttribute('data-block'))===headingId&&await addButton('Save draft').isEnabled()&&(await api('/api/v1/content/'+id)).draft.id===before.draft.id);
  await openRail('Outline');await outline().waitFor();await selectOutline(headingId);
  ck('actual Heading selection switches right inspector to Block',await inspectorTab('Block').getAttribute('aria-selected')==='true');
  await ensureInspector('Details');ck('Details remain separate with metadata fields',await p.getByLabel('Title',{exact:true}).isVisible()&&await p.getByLabel('Path',{exact:true}).inputValue()==='/home');
  await ensureInspector('Block');
  const headingLevel=inspector().getByRole('combobox',{name:'Heading level',exact:true});await inView(headingLevel,'Selected Heading level');
  await headingLevel.selectOption('3');await frame().locator('h3[contenteditable=true]').waitFor();ck('actual selected Heading settings update native H3 element',await frame().locator('h3[contenteditable=true]').innerText()==='Native visible heading');
  await headingLevel.selectOption('2');await h.waitFor();
  const existing=new Set((await order()).map(x=>x.id));
  await insert('Add after selected block','Paragraph');
  const all=await order(),added=all.find(x=>!existing.has(x.id)&&x.type==='core/paragraph');assert(added);
  assert(all.findIndex(x=>x.id===added.id)===all.findIndex(x=>x.id===headingId)+1,'Outline insert must be exact next sibling');
  const pBlock=frame().locator('[data-block="'+added.id+'"]');await pBlock.click();await p.keyboard.type('Native outline paragraph');
  const selected=await selectOutline(added.id);await shot('outline-1440');
  const row=selected.locator('xpath=ancestor::tr[1]');const up=row.getByRole('button',{name:'Move up',exact:true});await activate(up,'Outline Move up');
  const moved=await order();ck('native outline moves exact selected sibling before heading',moved.findIndex(x=>x.id===added.id)<moved.findIndex(x=>x.id===headingId));
  await selectOutline(added.id);await activate(addButton('Remove selected block'),'Native outline remove');
  await frame().locator('[data-block="'+added.id+'"]').waitFor({state:'detached'});
  ck('native outline remove leaves original heading',await h.innerText()==='Native visible heading');
  await openRail('Add Block');await outline().waitFor({state:'hidden'});
  const asset=await api('/api/v1/media',{title:'Editor tools image',default_alt:'Library alt',file:{name:'primary.png',mimeType:'image/png',buffer:fs.readFileSync(path.join(E.GUARD_MEDIA_FIXTURE_ROOT,'primary.png'))}},true);
  await insert('Add Block','Image');const nativeImage=frame().locator('[data-type="core/image"]').first();
  await nativeImage.getByRole('button',{name:'Media Library',exact:true}).click();
  const picker=p.getByRole('dialog',{name:'Choose an image',exact:true});await picker.waitFor();await picker.getByRole('button',{name:'Select Editor tools image',exact:true}).click();await picker.getByRole('button',{name:'Select image',exact:true}).click();await picker.waitFor({state:'hidden'});await nativeImage.locator('img').waitFor();
  await addButton('Save draft').click();await savedText().waitFor();const saved=await api('/api/v1/content/'+id);assert(saved.draft.body.includes('Native visible heading')&&saved.draft.body.includes(asset.src)&&!saved.draft.body.includes('Native outline paragraph'));
  // At 1280 only one side panel is open by default; explicit inspector
  // selection restores real native settings without changing saved bytes.
  await p.setViewportSize({width:1280,height:900});await p.goto(admin+'/admin/content/'+id);await nativeImage.locator('img').waitFor();
  ck('1280 editor rail visible and inspector collapsed (one panel)',await rail().isVisible()&&!await inspector().isVisible()&&await fit());
  await openRail('Outline');const reopenedHeading=await h.getAttribute('data-block')||await h.evaluate(e=>e.closest('[data-block]').getAttribute('data-block'));await selectOutline(reopenedHeading);
  await ensureInspector('Block');ck('1280 Inspector replaces rail and shows actual Heading control',!await rail().isVisible()&&await inspector().getByRole('combobox',{name:'Heading level',exact:true}).isVisible()&&await fit());
  await shot('editor-1280-inspector');
  await activate(inspector().getByRole('button',{name:'Close inspector',exact:true}),'Close Inspector');
  await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Inspector');
  // Secondary real draft for compact insertion; first-page flow above used UI create.
  const compactDraft=await api('/api/v1/content',{type:'page',title:'Compact insertion',path:'/compact-insertion',fields:{},contract_version:1,body:'<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->'});
  await compactInsert(compactDraft);
  await compact(id,asset);
  ck('no unintended invalid blocks, external requests, browser errors or publication',invalid.length===0&&external.length===0&&errors.length===0&&await api('/api/v1/site/publications/latest')===null);
  console.log('Actual Studio editor discoverability '+checks+'/0; native controls and private revision only.');
 }finally{await ctx.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
