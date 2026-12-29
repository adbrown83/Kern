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
 const addButton=name=>p.getByRole('button',{name,exact:true});
 const savedText=()=>p.getByText('Draft saved. Not published.',{exact:false});
 const shots=E.FRAME_EDITOR_TOOLS_SCREENSHOTS;if(shots)fs.mkdirSync(shots,{recursive:true});
 async function shot(name){if(shots)await p.screenshot({path:path.join(shots,name+'.png')});}
 async function api(route,data,multipart=false){const options={headers:{accept:'application/json'},maxRedirects:0};if(data){options.headers['x-csrf-token']=await p.locator('meta[name=csrf-token]').getAttribute('content');options[multipart?'multipart':'data']=data;}const r=data?await ctx.request.post(admin+route,options):await ctx.request.get(admin+route,options);assert.equal(r.status(),data?201:200,route);return r.json();}
 async function fit(){return p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.body.scrollWidth<=innerWidth+1);}
 async function inView(loc,name){await loc.scrollIntoViewIfNeeded();const v=p.viewportSize();
 // Native floating popovers animate/reflow briefly after open or search.
 // Require two consecutive actual in-viewport measurements at a stable
 // position before action, or fail with the final exact diagnostics.
 let b=null,shell=false,ok=false,previous=null;
 const deadline=Date.now()+3000;
 while(Date.now()<deadline){b=await loc.boundingBox();shell=await fit();
   const fits=!!b&&b.width>0&&b.height>0&&b.x>=-2&&b.x+b.width<=v.width+2&&b.y<v.height&&b.y+b.height>0&&shell;
   if(fits&&previous&&['x','y','width','height'].every(k=>Math.abs(previous[k]-b[k])<=.5)){ok=true;break;}
   previous=fits?b:null;await p.waitForTimeout(50);
 }
 if(!ok){console.log('Native UI geometry diagnostic '+name+' '+JSON.stringify({box:b,viewport:v,shell,dom:await loc.evaluate(e=>({tag:e.tagName,role:e.getAttribute('role'),className:e.className,overflow:[document.documentElement.scrollWidth,document.body.scrollWidth,innerWidth],rect:e.getBoundingClientRect().toJSON()})),overflowSources:await p.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {tag:e.tagName,role:e.getAttribute('role'),aria:e.getAttribute('aria-label'),cls:typeof e.className==='string'?e.className:'',left:r.left,right:r.right,width:r.width,top:r.top,bottom:r.bottom,position:s.position,overflow:s.overflow,widthCss:s.width,maxWidth:s.maxWidth,visible:s.visibility==='visible'&&s.display!=='none'&&r.width>0&&r.height>0};}).filter(x=>x.visible&&x.right>innerWidth+1&&x.top<innerHeight&&x.bottom>0).sort((a,b)=>b.right-a.right).slice(0,20))}));await shot('failed-'+name.toLowerCase().replace(/[^a-z0-9]+/g,'-'));}
 ck(name+' visible and fits '+v.width+'px',ok);}
 async function activate(loc,name){await inView(loc,name);await loc.focus();await p.keyboard.press('Enter');}
 async function insert(button,label){await activate(addButton(button),button);const pop=p.locator('.block-editor-inserter__popover');await pop.waitFor();const search=pop.getByRole('searchbox',{name:'Search',exact:true});await search.fill(label);const option=pop.getByRole('option',{name:label,exact:true});await option.waitFor();await inView(option,label+' native tile');await option.click();await pop.waitFor({state:'hidden'});}
 async function order(){return rootBlocks().evaluateAll(blocks=>blocks.map(el=>({id:el.getAttribute('data-block'),type:el.getAttribute('data-type')})));}
 async function selectedBlock(id){return frame().locator('[data-block="'+id+'"]').evaluate(e=>e.classList.contains('is-selected')||e.getAttribute('aria-selected')==='true');}
 async function selectOutline(id){const link=outline().locator('a[href="#block-'+id+'"]');await link.waitFor();await activate(link,'Native outline row');for(let i=0;i<30&&!(await selectedBlock(id));i++)await p.waitForTimeout(100);ck('native outline selects exact existing canvas block',await selectedBlock(id));return link;}
 async function compact(id,asset){
  await p.setViewportSize({width:320,height:844});await p.goto(admin+'/admin/content/'+id);const nativeImage=frame().locator('[data-type="core/image"]').first(),h=frame().locator('h2[contenteditable=true]');await nativeImage.locator('img').waitFor();await inView(addButton('Add block'),'Compact persistent Add block');await inView(addButton('Show Site Context'),'Compact context toggle');
  ck('fresh compact reopen default focus mode and exact persisted native heading/image',await protectedParts().count()===0&&await h.innerText()==='Native visible heading'&&await nativeImage.locator('img').getAttribute('src')===asset.src);
  await activate(addButton('Outline'),'Compact Outline');await outline().waitFor();const imageId=await nativeImage.getAttribute('data-block');await selectOutline(imageId);
  await activate(addButton('Block tools'),'Compact Block tools');
  const toolbar=p.getByRole('toolbar',{name:'Block tools',exact:true});await toolbar.waitFor();
  const options=toolbar.getByRole('button',{name:'Options',exact:true});await options.waitFor();
  for(let i=0;i<30&&!(await options.evaluate(el=>el===el.ownerDocument.activeElement));i++)await p.keyboard.press('ArrowRight');
  ck('compact native toolbar keyboard arrows reach last Options control',await options.evaluate(el=>el===el.ownerDocument.activeElement));
  ck('native toolbar focus auto-scroll reveals last option without clipping',await options.evaluate(el=>{
    const bar=el.closest('.block-editor-block-toolbar'),r=el.getBoundingClientRect(),b=bar?.getBoundingClientRect();
    return !!b&&r.left>=b.left-2&&r.right<=b.right+2&&r.left>=-2&&r.right<=innerWidth+2;
  })&&await fit());
  await shot('compact-toolbar-scroll');
  await activate(addButton('Image settings'),'Compact Image settings');const settings=p.locator('#kern-image-settings');await settings.waitFor();await p.waitForFunction(()=>document.activeElement?.id==='kern-image-settings');
  await inView(settings,'Actual Image settings region');await shot('image-settings-320');
  ck('compact native settings reachable without whole-page overflow',await fit());
 }
 try{
  await p.goto(admin+'/login');await p.getByLabel('Email',{exact:true}).fill('editor@kern.test');await p.getByLabel('Password',{exact:true}).fill(E.GUARD_EDITOR_PASSWORD);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');
  await p.getByRole('heading',{name:'No pages yet',exact:true}).waitFor();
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
  await p.getByText(/Start writing in the editable body below, or choose Add block/).waitFor();
  await inView(addButton('Add block'),'Persistent native Add block');
  ck('default focus mode hides all protected context but body is editable',await protectedParts().count()===0&&await frame().locator('main.kern-content p[contenteditable=true]').first().isVisible());
  const bodyStyle=()=>frame().locator('main.kern-content').evaluate(e=>{const s=e.ownerDocument.defaultView.getComputedStyle(e);return [s.width,s.fontFamily,s.color,s.paddingLeft,s.paddingRight];});
  const focusStyle=await bodyStyle();
  await shot('focus-empty-1440');
  await activate(addButton('Show Site Context'),'Show Site Context');await frame().locator('[data-kern-protected=header_html]').waitFor();await frame().locator('[data-kern-protected=footer_html]').waitFor();
  ck('explicit full site context preserves exact content styling',JSON.stringify(await bodyStyle())===JSON.stringify(focusStyle));
  await shot('context-full-1440');
  await activate(addButton('Hide Site Context'),'Hide Site Context');await frame().locator('[data-kern-protected=header_html]').waitFor({state:'detached'});
  const afterToggle=await api('/api/v1/content/'+id);ck('context toggle is purely visual, exact unchanged saved revision/body',afterToggle.draft.id===before.draft.id&&afterToggle.draft.body===before.draft.body&&await addButton('Save draft').isDisabled());
  await insert('Add block','Heading');
  const h=frame().locator('h2[contenteditable=true]');await h.waitFor();await h.click();await p.keyboard.type('Native visible heading');
  const headingId=await h.getAttribute('data-block')||await h.evaluate(e=>e.closest('[data-block]').getAttribute('data-block'));assert(headingId);
  await activate(addButton('Outline'),'Outline');await outline().waitFor();await selectOutline(headingId);
  const headingLevel=p.getByRole('combobox',{name:'Heading level',exact:true});await inView(headingLevel,'Selected Heading level');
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
  await activate(addButton('Outline'),'Close Outline');await outline().waitFor({state:'detached'});
  const asset=await api('/api/v1/media',{title:'Editor tools image',default_alt:'Library alt',file:{name:'primary.png',mimeType:'image/png',buffer:fs.readFileSync(path.join(E.GUARD_MEDIA_FIXTURE_ROOT,'primary.png'))}},true);
  await insert('Add block','Image');const nativeImage=frame().locator('[data-type="core/image"]').first();
  await nativeImage.getByRole('button',{name:'Media Library',exact:true}).click();
  const picker=p.getByRole('dialog',{name:'Choose an image',exact:true});await picker.waitFor();await picker.getByRole('button',{name:'Select Editor tools image',exact:true}).click();await picker.getByRole('button',{name:'Select image',exact:true}).click();await picker.waitFor({state:'hidden'});await nativeImage.locator('img').waitFor();
  await addButton('Save draft').click();await savedText().waitFor();const saved=await api('/api/v1/content/'+id);assert(saved.draft.body.includes('Native visible heading')&&saved.draft.body.includes(asset.src)&&!saved.draft.body.includes('Native outline paragraph'));
  await compact(id,asset);
  ck('no unintended invalid blocks, external requests, browser errors or publication',invalid.length===0&&external.length===0&&errors.length===0&&await api('/api/v1/site/publications/latest')===null);
  console.log('Actual Studio editor discoverability '+checks+'/0; native controls and private revision only.');
 }finally{await ctx.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
