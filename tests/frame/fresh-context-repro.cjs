'use strict';
// Disposable actual fresh install, no seeded demo content, no active release.
const assert=require('node:assert/strict');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env;
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');
 const admin=new URL(E.GUARD_ADMIN_ORIGIN);assert.equal(admin.hostname,'127.0.0.1');assert.equal(admin.pathname,'/');
 const browser=await launchBrowser(),ctx=await browser.newContext({viewport:{width:1280,height:900}});
 const errors=[],externals=[];
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===admin.origin||['about:','blob:','data:'].includes(u.protocol))return r.continue();externals.push(u.origin);return r.abort();});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));
 async function api(route,data){const options={headers:{accept:'application/json'},maxRedirects:0};if(data){options.headers['x-csrf-token']=await p.locator('meta[name=csrf-token]').getAttribute('content');options.data=data;}return data?ctx.request.post(admin.origin+route,options):ctx.request.get(admin.origin+route,options);}
 async function create(title,path){const r=await api('/api/v1/content',{type:'page',title,path,fields:{},body:'<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->',contract_version:1,...(path==='/404'?{seo:{noindex:true}}:{})});assert.equal(r.status(),201);return r.json();}
 try{
   await p.goto(admin.origin+'/login');await p.getByLabel('Email',{exact:true}).fill('editor@kern.test');await p.getByLabel('Password',{exact:true}).fill(E.GUARD_EDITOR_PASSWORD);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');
   await p.getByRole('heading',{name:'No pages yet',exact:true}).waitFor();
   const latest=await api('/api/v1/site/publications/latest');assert.equal(latest.status(),200);assert.equal(await latest.json(),null);
   await p.getByRole('button',{name:'New page',exact:true}).click();const form=p.getByRole('dialog');await form.getByLabel('Title',{exact:true}).fill('Fresh first page');await form.getByLabel('Path',{exact:true}).fill('/about');
   await form.getByRole('button',{name:'Create draft',exact:true}).click();
   await p.waitForURL(u=>/^\/admin\/content\/[a-f0-9-]{36}$/.test(u.pathname));
   const id=new URL(p.url()).pathname.split('/').at(-1);
   const state=await api('/api/v1/content/'+id);assert.equal(state.status(),200);const record=await state.json();
   assert.equal(record.path,'/about');assert.equal(record.published_revision_id,null);
   const context=await api('/api/v1/content/'+id+'/context?revision_id='+record.draft.id);const details=await context.json();
   console.log('Fresh first page actual context HTTP '+context.status());
   const notice=p.getByText('The saved site context could not be loaded. Your body stays editable.',{exact:true});
   if(E.FRAME_EXPECT_CONTEXT_BUG==='1'){
     assert.equal(context.status(),422);assert.match(JSON.stringify(details),/homepage|fallback|required route/i);
     await notice.waitFor();
     await p.frameLocator('iframe[name=editor-canvas]').locator('p[contenteditable=true]').first().waitFor();
     console.log('PASS reproduced actual user-visible context error on a fresh core install first ordinary page, while native body remains editable.');
     await create('Home','/');await create('Fallback','/404');
     await p.getByRole('button',{name:'Retry site context',exact:true}).click();
     await notice.waitFor({state:'hidden'});
     await p.frameLocator('iframe[name=editor-canvas]').locator('[data-kern-protected=header_html]').waitFor();
     console.log('PASS creating / and /404 draft records without publication and Retry site context restores exact context and native protected header.');
   }else{
     assert.equal(context.status(),200);assert(details.context?.header_html&&details.template_id==='page');
     const frame=p.frameLocator('iframe[name=editor-canvas]');
     const show=p.getByRole('button',{name:'Show Site Context',exact:true});await show.waitFor();
     assert.equal(await frame.locator('[data-kern-protected=header_html]').count(),0);
     await show.click();await frame.locator('[data-kern-protected=header_html]').waitFor();
     assert.equal(await notice.count(),0);
     const paragraph=frame.locator('p[contenteditable=true]').first();await paragraph.waitFor();assert(await paragraph.isVisible());
     await paragraph.click();await p.keyboard.type('Fresh page native paragraph');
     await p.keyboard.press('End');await p.keyboard.press('Enter');await p.keyboard.type('/heading');
     await p.waitForFunction(()=>{const canvas=document.querySelector('iframe[name=editor-canvas]'),doc=canvas?.contentDocument;
       const visibleOption=d=>[...d.querySelectorAll('[role=option]')].some(e=>e.textContent?.trim()==='Heading'&&e.getClientRects().length);
       return !!doc&&document.activeElement===canvas&&!!doc.activeElement?.closest('[contenteditable=true]')&&(visibleOption(doc)||visibleOption(document));});
     await p.keyboard.press('Enter');
     const heading=frame.locator('h2[contenteditable=true]');await heading.waitFor();await p.keyboard.type('Fresh heading block');
     await p.getByRole('button',{name:'Save draft',exact:true}).click();await p.getByText('Draft saved. Not published.',{exact:false}).waitFor();
     const saved=await (await api('/api/v1/content/'+id)).json();assert.match(saved.draft.body,/Fresh page native paragraph/);assert.match(saved.draft.body,/<!-- wp:heading -->[\s\S]*Fresh heading block/);assert.notEqual(saved.draft.id,record.draft.id);
     await p.reload();await frame.locator('p[contenteditable=true]').first().waitFor();assert.match(await frame.locator('p[contenteditable=true]').first().innerText(),/Fresh page native paragraph/);
     await p.getByRole('button',{name:'Show Site Context',exact:true}).click();await frame.locator('[data-kern-protected=header_html]').waitFor();await frame.locator('h2[contenteditable=true]').waitFor();assert.equal(await frame.locator('h2[contenteditable=true]').innerText(),'Fresh heading block');
     console.log('PASS first ordinary page has actual protected context and visible native Gutenberg paragraph, keyboard edit, slash Heading insertion, Save draft and exact saved reopen without Home, fallback or active publication.');
   }
   const end=await api('/api/v1/site/publications/latest');assert.equal(await end.json(),null);
   assert.deepEqual(externals,[]);assert.deepEqual(errors,[]);
   console.log('Actual fresh-context reproduction complete; no publication.');
 }finally{await ctx.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
