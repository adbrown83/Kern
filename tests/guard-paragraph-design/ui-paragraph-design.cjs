'use strict';
/** Actual native Paragraph controls, exact canonical sibling scope, saved
 * context validation, actual authenticated preview & public release. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const {matchViewport,assertFrozenStyles}=require('../guard-phase2b/canvas-parity.cjs');
const E=process.env,C='/api/v1/content',P='/api/v1/site/publications',F=path.resolve(__dirname,'../../contracts/fixtures/paragraph-style-exploration');
const local=x=>{const u=new URL(x);assert(['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);return u.origin;};
const hash=x=>createHash('sha256').update(x).digest('hex');
const fixture=name=>fs.readFileSync(path.join(F,name+'.html'),'utf8');
let count=0;const ck=(s,v)=>{assert(v,s);count++;console.log('PASS '+s)};
const paragraph=(body)=>[...body.matchAll(/<!-- wp:paragraph(?: (\{[^\n]*\}))? -->\n([^]*?)\n<!-- \/wp:paragraph -->/g)].map(m=>({raw:m[0],attrs:m[1]?JSON.parse(m[1]):{},html:m[2]}));
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');
 const admin=local(E.GUARD_ADMIN_ORIGIN),pub=local(E.GUARD_STATIC_ORIGIN);assert(admin!==pub);
 const browser=await launchBrowser(),contexts=[],errors=[],external=[];
 async function ctx(){const c=await browser.newContext({viewport:{width:1440,height:1000}});contexts.push(c);await c.route('**/*',r=>{const u=new URL(r.request().url());if([admin,pub].includes(u.origin)||['data:','blob:','about:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort()});return c;}
 async function login(role,password){const c=await ctx(),p=await c.newPage();watch(p);await p.goto(admin+'/login');await p.getByLabel('Email',{exact:true}).fill(role+'@kern.test');await p.getByLabel('Password',{exact:true}).fill(password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');return {c,p};}
 function watch(p){p.on('pageerror',()=>errors.push('browser error'));p.on('console',m=>{if(/invalid block|block validation failed|unexpected or invalid content/i.test(m.text()))errors.push('invalid canonical block')});}
 async function get(s,url){const r=await s.c.request.get(admin+url,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(r.status(),200,url);return r.json();}
 async function post(s,url,body,status=201){const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content');const r=await s.c.request.post(admin+url,{headers:{accept:'application/json','x-csrf-token':token},data:body,maxRedirects:0});assert.equal(r.status(),status,url);return r.json();}
 const detail=(s,id)=>get(s,C+'/'+id);
 const create=(s,title,p,body)=>post(s,C,{type:'page',title,path:p,fields:{},body,contract_version:1,...(p==='/404'?{seo:{noindex:true}}:{})});
 const frame=p=>p.frameLocator('iframe[name=editor-canvas]');
 const paragraphs=p=>frame(p).locator('main.kern-content p[data-type="core/paragraph"]');
 async function open(s,id){await s.p.goto(admin+'/admin/content/'+id);await paragraphs(s.p).first().waitFor({timeout:60000});}
 async function bytes(v,p){const r=await v.request.get(pub+p,{maxRedirects:0});assert.equal(r.status(),200,p);return r.body();}
 async function showStyles(p,index){
   // Actual native Outline selects the exact same paragraph ID, not a duplicate
   // editor tree or direct store action. Open existing native Inspector tabs.
   const el=paragraphs(p).nth(index),id=await el.getAttribute('data-block');assert.ok(id);
   const rail=p.locator('#kern-content-editor-rail'),toggle=p.getByRole('button',{name:'Editing tools',exact:true});
   if(await toggle.getAttribute('aria-expanded')!=='true'){await toggle.focus();await toggle.press('Enter');}
   await rail.getByRole('tab',{name:'Outline',exact:true}).click();await rail.locator('a[href="#block-'+id+'"]').click();
   assert(await el.evaluate(e=>e.classList.contains('is-selected')||e.getAttribute('aria-selected')==='true'));
   const inspector=p.getByRole('button',{name:'Inspector',exact:true});if(await inspector.getAttribute('aria-expanded')!=='true'){await inspector.focus();await inspector.press('Enter');}
   await p.getByRole('tab',{name:'Block',exact:true}).click();
   const tabs=p.getByRole('tablist',{name:'Paragraph controls',exact:true}),regular=tabs.getByRole('tab',{name:'Settings',exact:true}),styles=tabs.getByRole('tab',{name:'Styles',exact:true});await tabs.waitFor();
   if(await styles.getAttribute('aria-selected')!=='true'){await regular.focus();await regular.press('ArrowRight');}
   assert.equal(await styles.getAttribute('aria-selected'),'true');
   const panel=p.getByRole('tabpanel',{name:'Styles',exact:true});await panel.waitFor();
   return {el,id,panel};
 }
 const palette=(panel,group,name)=>panel.getByRole('group',{name:group,exact:true}).getByRole('option',{name,exact:true});
 async function slide(p,panel,name,keys){const slider=panel.getByRole('slider',{name,exact:true});await slider.waitFor();await slider.focus();for(const key of keys)await p.keyboard.press(key);}
 async function save(s,item){const p=s.p,wait=p.waitForResponse(r=>r.url()===admin+C+'/'+item.id+'/revisions'&&r.request().method()==='POST',{timeout:30000});const button=p.getByRole('button',{name:'Save draft',exact:true});await button.click();const r=await wait;if(r.status()!==201){const canonical=r.request().postDataJSON().body;assert.equal(typeof canonical,'string');assert(canonical.includes('First paragraph')&&canonical.includes('Second paragraph'));console.error('Disposable native Paragraph save rejection, exact synthetic body '+JSON.stringify(canonical)+' response '+JSON.stringify(await r.json()));}assert.equal(r.status(),201);const saved=await detail(s,item.id);ck('exact actual native immutable draft persisted, live pointer unchanged',saved.draft.id!==item.draft.id&&saved.draft.body===r.request().postDataJSON().body&&saved.published_revision_id===item.published_revision_id);return saved;}
 async function publish(s,item){const p=s.p;await open(s,item.id);const review=p.getByRole('button',{name:'Review changes',exact:true});await review.waitFor();await review.click();const d=p.getByRole('dialog',{name:'Review changes',exact:true});await d.waitFor();assert((await d.innerText()).includes(item.draft.id));const wait=p.waitForResponse(r=>r.url()===admin+P&&r.request().method()==='POST');await d.getByRole('button',{name:'Publish',exact:true}).click();const r=await wait;assert.equal(r.status(),200);const body=await r.json();ck('actual Publisher reviews exact selected Paragraph revision and activates release',body.status==='published'&&body.published_revisions[item.id]===item.draft.id&&r.request().postDataJSON().selection.length===1);return body;}
 const styles=['color','backgroundColor','fontFamily','fontSize','fontWeight','lineHeight','marginTop','marginRight','marginBottom','marginLeft','paddingTop','paddingRight','paddingBottom','paddingLeft','boxSizing'];
 async function measure(locator){return locator.evaluateAll((els,styles)=>els.map(el=>{const css=getComputedStyle(el),r=el.getBoundingClientRect(),main=el.closest('main.kern-content').getBoundingClientRect();return {style:Object.fromEntries(styles.map(k=>[k,css[k]])),rect:{x:r.x-main.x,y:r.y-main.y,w:r.width,h:r.height},text:el.textContent};}),styles);}
 async function parity(s,item,visitor,version='0.1.0'){
   const p=s.p;await open(s,item.id);await p.getByRole('button',{name:'Show Site Context',exact:true}).click();
   const context=(await get(s,C+'/'+item.id+'/context?revision_id='+item.draft.id)).context,block=context.block_styles['paragraph-design'];
   assert.equal(hash(Buffer.from(block.bytes)),block.sha256);assert.equal(block.path,'/assets/kern-paragraph-design-'+block.sha256+'.css');
   const publicPage=await visitor.newPage(),previewPage=await s.c.newPage();watch(publicPage);watch(previewPage);
   assert.equal((await publicPage.goto(pub+item.path)).status(),200);
   assert.equal((await previewPage.goto(admin+C+'/'+item.id+'/revisions/'+item.draft.id+'/preview')).status(),200);
   await assertFrozenStyles(context,publicPage,visitor,pub);
   const css=await visitor.request.get(pub+block.path);assert.equal(css.status(),200);assert.equal(hash(await css.body()),block.sha256);
   assert(await frame(p).locator('style').evaluateAll((els,bytes)=>els.some(e=>e.textContent.includes(bytes)),block.bytes));
   const firstExpected=version==='0.1.0'?{color:'rgb(255, 255, 255)',backgroundColor:'rgb(27, 37, 32)',marginTop:'8px',marginBottom:'0px',paddingTop:'16px',paddingBottom:'16px',paddingLeft:'24px'}:{color:'rgb(236, 228, 198)',backgroundColor:'rgb(38, 54, 91)',marginTop:'12px',marginBottom:'0px',paddingTop:'20px',paddingBottom:'20px',paddingLeft:'28px'};
   const secondExpected=version==='0.1.0'?{color:'rgb(27, 37, 32)',backgroundColor:'rgb(255, 255, 255)',paddingLeft:'32px',paddingRight:'32px'}:{color:'rgb(38, 54, 91)',backgroundColor:'rgb(236, 228, 198)',paddingLeft:'36px',paddingRight:'36px'};
   for(const width of [1440,1280,768,390,320]){
     const vp=await matchViewport(p,publicPage,width,1000);assert(!vp.editorPageOverflow);
     await previewPage.setViewportSize({width:vp.actual,height:1000});await previewPage.locator('main.kern-content').evaluate(async e=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
     const [a,b,c]=await Promise.all([measure(paragraphs(p)),measure(publicPage.locator('main.kern-content p')),measure(previewPage.locator('main.kern-content p'))]);
     assert.equal(a.length,2);assert.equal(b.length,2);assert.equal(c.length,2);
     for(let i=0;i<2;i++){
       assert.equal(a[i].text,b[i].text);assert.equal(c[i].text,b[i].text);assert.deepEqual(a[i].style,b[i].style,width+' native selected Paragraph computed tokens');assert.deepEqual(c[i].style,b[i].style,width+' saved preview computed tokens');
       for(const k of ['x','y','w','h']){assert.ok(Math.abs(a[i].rect[k]-b[i].rect[k])<=1,width+' native authored relative '+k);assert.ok(Math.abs(c[i].rect[k]-b[i].rect[k])<=1,width+' preview authored relative '+k);}
       for(const [k,v] of Object.entries(i?secondExpected:firstExpected))assert.equal(b[i].style[k],v,width+' exact selected token '+k);
     }
     ck('actual '+width+'px exact native Paragraph/public/authorized preview style and geometry parity '+version,true);
   }
   await publicPage.close();await previewPage.close();
 }
 try{
   const editor=await login('editor',E.GUARD_EDITOR_PASSWORD),publisher=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),visitor=await ctx(),p=editor.p;
   const base=fixture('native-controls-reset'),home=await create(editor,'Guard Paragraph design home','/',base),fallback=await create(editor,'Guard fallback','/404','<!-- wp:paragraph -->\n<p>Guard not found.</p>\n<!-- /wp:paragraph -->');
   const initial=await post(publisher,P,{request_id:randomUUID(),selection:[home,fallback].map(x=>({id:x.id,revision_id:x.draft.id})),archive_ids:[],layout_selection:[],theme_version:'0.1.0'},200);assert.equal(initial.status,'published');
   const old=await bytes(visitor,'/'),before=await detail(editor,home.id);await open(editor,home.id);
   const first=await showStyles(p,0),panel=first.panel;
   await palette(panel,'Text color','Background').click();await palette(panel,'Background color','Text').click();
   await slide(p,panel,'Vertical margin',['ArrowRight','ArrowRight']);
   await panel.getByRole('button',{name:'Unlink sides',exact:true}).first().click();await slide(p,panel,'Top margin',['ArrowLeft']);await slide(p,panel,'Bottom margin',['Home']);
   await slide(p,panel,'Vertical padding',['ArrowRight','ArrowRight']);await panel.getByRole('button',{name:'Unlink sides',exact:true}).last().click();await slide(p,panel,'Left padding',['ArrowRight','ArrowRight','ArrowRight']);
   const second=await showStyles(p,1);assert.notEqual(first.id,second.id);const secondPanel=second.panel;
   await palette(secondPanel,'Text color','Text').click();await palette(secondPanel,'Background color','Background').click();
   await slide(p,secondPanel,'Horizontal padding',['ArrowRight','ArrowRight','ArrowRight','ArrowRight']);
   await slide(p,secondPanel,'Vertical margin',['ArrowRight','ArrowRight','ArrowRight']);
   ck('two exact native selected Paragraph siblings independently styled',await paragraphs(p).nth(0).evaluate(e=>getComputedStyle(e).marginBottom==='0px'&&getComputedStyle(e).paddingLeft==='24px')&&await paragraphs(p).nth(1).evaluate(e=>getComputedStyle(e).paddingRight==='32px'&&getComputedStyle(e).color==='rgb(27, 37, 32)'));
   const saved=await save(editor,before),parts=paragraph(saved.draft.body),expected=paragraph(fixture('native-controls-edited'));
   ck('first native canonical Paragraph matches independently measured real control fixture',parts.length===2&&parts[0].raw===expected[0].raw);
   ck('second native exact independently measured canonical palette and spacing sibling',parts[1].raw===fixture('nativeSecondCombined')&&parts[1].attrs.textColor==='text'&&parts[1].attrs.backgroundColor==='background'&&parts[1].attrs.style.spacing.padding.left==='var:preset|spacing|4'&&parts[1].attrs.style.spacing.padding.right==='var:preset|spacing|4'&&parts[1].attrs.style.spacing.margin.top==='var:preset|spacing|3');
   assert.deepEqual(await bytes(visitor,'/'),old);
   await open(editor,home.id);ck('fresh actual native reopen exact canonical style bytes',(await detail(editor,home.id)).draft.body===saved.draft.body&&await paragraphs(p).nth(0).evaluate(e=>getComputedStyle(e).marginBottom==='0px')&&await paragraphs(p).nth(1).evaluate(e=>getComputedStyle(e).paddingRight==='32px'));
   // Fault injection only into actual authenticated context responses,
   // not backend, saved revision or static origin.
   const pp=publisher.p,match='**'+C+'/'+home.id+'/context?*';
   for(const fault of ['missing','hash','tokens']){
     const handler=async route=>{const response=await route.fetch();assert.equal(response.status(),200);const j=await response.json();if(fault==='missing')delete j.context.block_styles;else if(fault==='hash')j.context.block_styles['paragraph-design'].sha256='0'.repeat(64);else j.context.style_tokens.palette[0].color='#123456';await route.fulfill({response,json:j});};
     await pp.route(match,handler);await open(publisher,home.id);await pp.getByText('The exact site canvas has not been verified.',{exact:false}).waitFor({timeout:20000});
     ck('actual '+fault+' style/token context fail-closed Review retains exact preview',await pp.getByRole('button',{name:'Review changes',exact:true}).isDisabled()&&(await pp.getByRole('link',{name:/^Preview/}).getAttribute('href')).includes(saved.draft.id)&&(await detail(editor,home.id)).draft.body===saved.draft.body);
     await pp.unroute(match,handler);
   }
   await pp.getByRole('button',{name:'Retry site context',exact:true}).click();const review=pp.getByRole('button',{name:'Review changes',exact:true});for(let i=0;i<80&&await review.isDisabled();i++)await pp.waitForTimeout(100);ck('actual exact context retry restores saved Review without publication',await review.isEnabled()&&hash(await bytes(visitor,'/'))===hash(old));
   const released=await publish(publisher,saved);const styledBytes=await bytes(visitor,'/');
   await parity(editor,saved,visitor);
   // Explicit real theme version change keeps authored token IDs and exact
   // core stylesheet, then native/public/preview compute the new values.
   const install=require('node:child_process').spawnSync('php',['artisan','kern:theme:import','generic-add'],{cwd:path.resolve(__dirname,'../..'),env:E,encoding:'utf8'});assert.equal(install.status,0);
   const upgraded=await post(publisher,P,{request_id:randomUUID(),selection:[],archive_ids:[],layout_selection:[],theme_version:'0.2.0'},200);assert.equal(upgraded.published_revisions[home.id],saved.draft.id);
   await parity(editor,saved,visitor,'0.2.0');
   const restored=await post(publisher,'/api/v1/site/rollbacks',{request_id:randomUUID(),release_id:released.release_id},200);assert.equal(restored.status,'published');assert.deepEqual(await bytes(visitor,'/'),styledBytes);
   // Reset through actual selected native settings. First sibling inherits,
   // second remains exact. Reset is absence, not explicit default/None.
   await p.setViewportSize({width:1440,height:1000});await open(editor,home.id);const current=await detail(editor,home.id);
   const resetFirst=await showStyles(p,0);await resetFirst.panel.getByRole('button',{name:'Reset style overrides',exact:true}).click();const reset=await save(editor,current),after=paragraph(reset.draft.body);
   ck('actual reset removes first own overrides and retains byte-exact second sibling',after.length===2&&after[0].raw===paragraph(base)[0].raw&&after[1].raw===parts[1].raw&&hash(await bytes(visitor,'/'))===hash(styledBytes));
   // Compact actual keyboard inspector and Reset, no global page overflow.
   await p.setViewportSize({width:320,height:844});await open(editor,home.id);const compact=await showStyles(p,1);const resetBtn=compact.panel.getByRole('button',{name:'Reset style overrides',exact:true});await resetBtn.focus();await resetBtn.press('Enter');
   ck('320px actual keyboard selected Paragraph Reset and no whole page overflow',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)&&await p.getByRole('button',{name:'Save draft',exact:true}).isEnabled());
   const allReset=await save(editor,reset);ck('both real resets restore exact historical canonical body',allReset.draft.body===base);
   await publish(publisher,allReset);ck('selected reset restores exact preceding plain public HTML',hash(await bytes(visitor,'/'))===hash(old));
   const oldAgain=await post(publisher,'/api/v1/site/rollbacks',{request_id:randomUUID(),release_id:initial.release_id},200);assert.equal(oldAgain.status,'published');ck('actual historical rollback exact plain bytes and no new style',hash(await bytes(visitor,'/'))===hash(old)&&!((await bytes(visitor,'/')).toString().includes('kern-paragraph-design-')));
   ck('no unexpected nonlocal requests, invalid blocks or actual browser errors',errors.length===0&&external.length===0);
   console.log('GUARD PARAGRAPH DESIGN UI SUMMARY '+count+' passed; zero raised failures.');
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{console.error('GUARD PARAGRAPH DESIGN UI NOT PASSED after '+count+': '+e.message);process.exitCode=1});
