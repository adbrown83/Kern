'use strict';
// Actual normal core installation, approved managed media, native editor
// warning-only empty contextual alt. Real saved revisions and publish routes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env,M='/api/v1/media',C='/api/v1/content',P='/api/v1/site/publications',fix=path.resolve(E.GUARD_MEDIA_FIXTURE_ROOT||'missing');
const local=x=>{const u=new URL(x);assert(['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);return u.origin;};
const empty='<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->';
const para=s=>'<!-- wp:paragraph -->\n<p>'+s+'</p>\n<!-- /wp:paragraph -->';
let count=0;const ck=(s,v)=>{assert(v,s);count++;console.log('PASS '+s)};
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');
 const admin=local(E.GUARD_ADMIN_ORIGIN),publicOrigin=local(E.GUARD_STATIC_ORIGIN);assert.notEqual(admin,publicOrigin);
 const browser=await launchBrowser(),contexts=[],errors=[],external=[];
 async function ctx(){const c=await browser.newContext({viewport:{width:1440,height:900}});contexts.push(c);await c.route('**/*',r=>{const u=new URL(r.request().url());if([admin,publicOrigin].includes(u.origin)||['data:','blob:','about:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort()});return c;}
 async function login(role,password){const c=await ctx(),p=await c.newPage();p.on('pageerror',()=>errors.push('browser error'));await p.goto(admin+'/login');await p.getByLabel('Email',{exact:true}).fill(role+'@kern.test');await p.getByLabel('Password',{exact:true}).fill(password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');return {c,p};}
 async function get(s,url){const r=await s.c.request.get(admin+url,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(r.status(),200,url);return r.json();}
 async function post(s,url,body,status=201){const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content');const r=await s.c.request.post(admin+url,{headers:{accept:'application/json','x-csrf-token':token},data:body,maxRedirects:0});assert.equal(r.status(),status,url);return r.json();}
 const create=(s,title,p,body=empty)=>post(s,C,{type:'page',title,path:p,fields:{},body,contract_version:1,...(p==='/404'?{seo:{noindex:true}}:{})});
 async function upload(s,file,title){const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content'),r=await s.c.request.post(admin+M,{headers:{accept:'application/json','x-csrf-token':token},multipart:{title,default_alt:'',file:{name:file,mimeType:'image/png',buffer:fs.readFileSync(path.join(fix,file))}}});assert.equal(r.status(),201);return r.json();}
 const frame=p=>p.frameLocator('iframe[name=editor-canvas]');
 async function open(s,id){await s.p.goto(admin+'/admin/content/'+id);await frame(s.p).locator('main.kern-content [data-type]').first().waitFor({timeout:60000});}
 async function staticHtml(visitor,p,status=200){const r=await visitor.request.get(publicOrigin+p,{maxRedirects:0});assert.equal(r.status(),status,p);return r.text();}
 function gallery(a,b){const src=fs.readFileSync(path.resolve(__dirname,'../../contracts/fixtures/kern-gallery-threeRepeat.html'),'utf8');return src.replace(/"id":42/g,'"id":FIRST').replace(/wp-image-42/g,'wp-image-FIRST').replace(/"id":77/g,'"id":SECOND').replace(/wp-image-77/g,'wp-image-SECOND').replace(/FIRST/g,String(a.id)).replace(/SECOND/g,String(b.id)).replace(/\/media\/5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e\/5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e.png/g,a.src).replace('/media/2459cc10f911534dcf3f5147203beb3c2ca9e43a02eb513fcc923f9123f82df1/2459cc10f911534dcf3f5147203beb3c2ca9e43a02eb513fcc923f9123f82df1.png',b.src).replace('alt="A simple yellow kernel illustration"','alt=""').replace('alt="Synthetic wide landscape"','alt=""');}
 try{
  const editor=await login('editor',E.GUARD_EDITOR_PASSWORD),publisher=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),visitor=await ctx(),p=editor.p;
  const a=await upload(editor,'primary.png','Guard empty-alt sample'),b=await upload(editor,'collision-a.png','Guard second empty-alt sample');
  assert.equal(a.default_alt,'');const home=await create(editor,'Guard warning home','/'),fallback=await create(editor,'Guard warning fallback','/404',para('Guard not found'));
  const before=await post(publisher,P,{request_id:randomUUID(),selection:[home,fallback].map(x=>({id:x.id,revision_id:x.draft.id})),archive_ids:[],layout_selection:[],theme_version:'0.1.0'},200);assert.equal(before.status,'published');
  const old=await staticHtml(visitor,'/');await open(editor,home.id);
  const rail=p.locator('#kern-content-editor-rail');await rail.getByRole('tab',{name:'Add Block',exact:true}).click();
  const search=rail.getByRole('searchbox');await search.waitFor();await search.fill('Image');const option=rail.getByRole('option',{name:'Image',exact:true});await option.click();
  const native=frame(p).locator('[data-type="core/image"]').first();await native.getByRole('button',{name:'Media Library',exact:true}).click();
  const picker=p.getByRole('dialog',{name:'Choose an image',exact:true});await picker.waitFor();await picker.getByRole('button',{name:'Select '+a.title,exact:true}).click();await picker.getByRole('button',{name:'Select image',exact:true}).click();await picker.waitFor({state:'hidden'});
  const image=native.locator('img');await image.waitFor();assert.equal(await image.getAttribute('role'),null);
  // Stock Gutenberg may announce an empty authored alt via its own editing
  // DOM accessibility fallback. Verify the actual native authored inspector
  // value and exact canonical/public bytes instead of conflating that text
  // with persisted content.
  await native.click();
  const inspectorToggle=p.getByRole('button',{name:'Inspector',exact:true});
  if(await inspectorToggle.getAttribute('aria-expanded')!=='true'){await inspectorToggle.focus();await inspectorToggle.press('Enter');}
  await p.getByRole('tab',{name:'Block',exact:true}).click();
  const altInput=p.getByLabel('Alternative text',{exact:true});await altInput.waitFor();
  ck('actual native authored alt remains empty and explicit Decorative unchecked',await altInput.inputValue()===''&&!(await p.getByLabel('Mark as decorative',{exact:true}).isChecked()));
  const warning=p.getByText(/Accessibility warning: 1 image has no alternative text/);await warning.waitFor();const save=p.getByRole('button',{name:'Save draft',exact:true});ck('actual selected managed native Image with empty alt warns, but save enabled',await save.isEnabled()&&await image.getAttribute('src')===a.src);
  ck('typed editor omits duplicate center Block tools/settings, context toggle lives in top action slot',await p.getByRole('button',{name:'Block tools',exact:true}).count()===0&&await p.getByRole('button',{name:'Image settings',exact:true}).count()===0&&await p.locator('#kern-content-context-toggle').getByRole('button',{name:'Show Site Context',exact:true}).count()===1);
  const wait=p.waitForResponse(r=>r.url()===admin+C+'/'+home.id+'/revisions'&&r.request().method()==='POST');await save.click();const r=await wait;assert.equal(r.status(),201);const saved=await get(editor,C+'/'+home.id);
  ck('actual empty alt exact immutable canonical bytes, no automatic decoration or publication',saved.draft.id!==home.draft.id&&saved.draft.body===r.request().postDataJSON().body&&saved.draft.body.includes('alt=""')&&!saved.draft.body.includes('isDecorative')&&!saved.draft.body.includes('role="none"')&&saved.published_revision_id===home.draft.id&&await staticHtml(visitor,'/')===old);
  await open(editor,home.id);await warning.waitFor();
  const reopened=await get(editor,C+'/'+home.id);ck('actual saved reopen retains exact empty contextual alt and nonblocking document warning',reopened.draft.body===saved.draft.body&&reopened.draft.body.includes('alt=""')&&!reopened.draft.body.includes('This image has an empty alt attribute')&&await p.getByRole('button',{name:'Save draft',exact:true}).isDisabled());
  const unrelated=await create(editor,'Guard unrelated private missing alt','/guard-private-alt',gallery(a,b));
  await open(publisher,home.id);const pp=publisher.p,review=pp.getByRole('button',{name:'Review changes',exact:true});await review.waitFor();await review.click();
  const dialog=pp.getByRole('dialog',{name:'Review changes',exact:true});await dialog.waitFor();
  ck('direct actual Publisher review warns for exact saved selected page only, publish enabled',(await dialog.innerText()).includes(saved.draft.id)&&(await dialog.innerText()).includes('1 image lacks alternative text')&&!(await dialog.innerText()).includes(unrelated.draft.id)&&await dialog.getByRole('button',{name:'Publish',exact:true}).isEnabled());
  const published=pp.waitForResponse(x=>x.url()===admin+P&&x.request().method()==='POST');await dialog.getByRole('button',{name:'Publish',exact:true}).click();const response=await published;assert.equal(response.status(),200);const result=await response.json();assert.equal(result.published_revisions[saved.id],saved.draft.id);
  const live=await staticHtml(visitor,'/');ck('actual public selected normal empty alt rendered without decorative role',/alt=""/.test(live)&&!live.includes('role="none"')&&live.includes(a.src));await staticHtml(visitor,unrelated.path,404);
  // Nested Gallery counts two normal empty uses and excludes explicit decorative.
  await open(editor,unrelated.id);await p.getByText(/Accessibility warning: 2 images have no alternative text/).waitFor();
  const gallerySource=(await get(editor,C+'/'+unrelated.id)).draft.body;
  const galleryImages=frame(p).locator('[data-type="core/gallery"] [data-type="core/image"]');
  assert.equal(await galleryImages.count(),3);
  // Inspect actual selected native child and exact saved canonical bytes;
  // the editor-only img DOM has its own accessible display semantics.
  const third=galleryImages.nth(2),thirdId=await third.getAttribute('data-block');
  assert.ok(thirdId);const galleryRail=p.locator('#kern-content-editor-rail');
  const editingTools=p.getByRole('button',{name:'Editing tools',exact:true});if(await editingTools.getAttribute('aria-expanded')!=='true')await editingTools.click();
  await galleryRail.getByRole('tab',{name:'Outline',exact:true}).click();await galleryRail.locator('a[href="#block-'+thirdId+'"]').click();
  assert(await third.evaluate(el=>el.classList.contains('is-selected')||el.getAttribute('aria-selected')==='true'));
  const galleryInspector=p.getByRole('button',{name:'Inspector',exact:true});if(await galleryInspector.getAttribute('aria-expanded')!=='true')await galleryInspector.click();
  await p.getByRole('tab',{name:'Block',exact:true}).click();
  const decorative=p.getByLabel('Mark as decorative',{exact:true});await decorative.waitFor();
  ck('nested actual Gallery warning counts two normal empty occurrences, not explicit decorative',await decorative.isChecked()&&gallerySource===unrelated.draft.body&&([...gallerySource.matchAll(/alt=""/g)].length===3)&&([...gallerySource.matchAll(/"isDecorative":true/g)].length===1)&&([...gallerySource.matchAll(/role="none"/g)].length===1));
  const omit=await create(editor,'Guard still private empty alt page','/guard-omit-alt',saved.draft.body);
  await pp.goto(admin+'/admin');await pp.getByRole('table').waitFor();await pp.getByRole('checkbox',{name:'Select '+unrelated.title+' ('+unrelated.path+')',exact:true}).check();await pp.getByRole('button',{name:'Review selected changes',exact:true}).click();
  const basket=pp.getByRole('dialog',{name:'Review changes',exact:true});await basket.waitFor();
  ck('actual basket review warns exact selected saved Gallery only, not another unselected draft',(await basket.innerText()).includes(unrelated.draft.id)&&(await basket.innerText()).includes('2 images lack alternative text')&&!(await basket.innerText()).includes(omit.draft.id));
  const wb=pp.waitForResponse(x=>x.url()===admin+P&&x.request().method()==='POST');await basket.getByRole('button',{name:'Publish 1 selected change',exact:true}).click();const rb=await wb;assert.equal(rb.status(),200);
  const gg=await staticHtml(visitor,unrelated.path);ck('actual selected Gallery public has two normal empty alt uses and one explicit decorative',([...gg.matchAll(/<img\b[^>]*alt=""[^>]*>/g)].length===3)&&([...gg.matchAll(/<img\b[^>]*role="none"[^>]*>/g)].length===1));await staticHtml(visitor,omit.path,404);
  ck('no unexpected browser errors or nonlocal requests',errors.length===0&&external.length===0);
  console.log('GUARD ALT WARNING UI SUMMARY '+count+' passed; zero raised failures.');
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{console.error('GUARD ALT WARNING UI NOT PASSED after '+count+': '+e.message);process.exitCode=1});
