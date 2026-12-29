#!/usr/bin/env node
'use strict';
/** Real clean generic Studio, explicit approved developer source, and dynamic
 * custom type. Fresh synthetic isolated runtime only, no mocked endpoints. */
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env,root=path.resolve(__dirname,'../..');
const local=x=>{const u=new URL(x);assert(['http:','https:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);return u.origin;};
const sorted=a=>[...a].sort();
let count=0;const ck=(s,v)=>{assert(v,s);count++;console.log('PASS '+s);};
const body=s=>'<!-- wp:paragraph -->\n<p>'+s+'</p>\n<!-- /wp:paragraph -->';
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');
 assert(['local','testing'].includes(E.APP_ENV)&&['127.0.0.1','localhost','::1'].includes(E.DB_HOST));
 const admin=local(E.GUARD_ADMIN_ORIGIN),pub=local(E.GUARD_STATIC_ORIGIN);assert.notEqual(admin,pub);
 const browser=await launchBrowser(),contexts=[],errors=[],invalid=[],external=[];
 async function ctx(){const c=await browser.newContext({viewport:{width:1280,height:900}});contexts.push(c);await c.route('**/*',r=>{const u=new URL(r.request().url());if([admin,pub].includes(u.origin)||['data:','blob:','about:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort();});return c;}
 function watch(p){p.on('pageerror',e=>errors.push(String(e)));p.on('console',m=>{if(/invalid block|block validation failed|unexpected or invalid content/i.test(m.text()))invalid.push(m.text());});}
 async function login(role,pw){const c=await ctx(),p=await c.newPage();watch(p);await p.goto(admin+'/login');await p.getByLabel('Email',{exact:true}).fill(role+'@kern.test');await p.getByLabel('Password',{exact:true}).fill(pw);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');return {c,p};}
 async function get(s,p){const r=await s.c.request.get(admin+p,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(r.status(),200,p);return r.json();}
 async function post(s,p,data,expected=201){const token=await s.p.locator('meta[name=csrf-token]').getAttribute('content');assert(token);const r=await s.c.request.post(admin+p,{headers:{accept:'application/json','x-csrf-token':token},data,maxRedirects:0});assert.equal(r.status(),expected,p);return r.json();}
 const api='/api/v1/content',release='/api/v1/site/publications';
 const detail=(s,id)=>get(s,api+'/'+id);
 const create=(s,title,p)=>post(s,api,{type:'page',title,path:p,fields:{},body:body(title),contract_version:1,...(p==='/404'?{seo:{noindex:true}}:{})});
 const publish=(s,items,version)=>post(s,release,{request_id:randomUUID(),selection:items.map(x=>({id:x.id,revision_id:x.draft.id})),archive_ids:[],layout_selection:[],theme_version:version},200);
 const nav=p=>p.getByRole('navigation',{name:'Content types'});
 const navLinks=p=>nav(p).getByRole('link').allTextContents();
 const status=async(v,p,n)=>{const r=await v.request.get(pub+p,{maxRedirects:0});assert.equal(r.status(),n,p);return r.text();};
 try{
   const editor=await login('editor',E.GUARD_EDITOR_PASSWORD),publisher=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),designer=await login('layout-admin',E.GUARD_LAYOUT_ADMIN_PASSWORD),visitor=await ctx();
   const p=editor.p;await p.goto(admin+'/admin');await p.getByRole('heading',{name:'No pages yet',exact:true}).waitFor({timeout:30000});
   ck('fresh actual Studio only Pages and Articles with empty directory',JSON.stringify(sorted(await navLinks(p)))===JSON.stringify(['Articles','Pages'])&&(await get(editor,api)).items.length===0);
   await nav(p).getByRole('link',{name:'Articles',exact:true}).click();await p.getByRole('heading',{name:'No articles yet',exact:true}).waitFor();
   ck('fresh actual Articles directory empty, no Service/Staff links',await nav(p).getByRole('link',{name:/Staff|Services/i}).count()===0);
   await designer.p.goto(admin+'/admin/layouts');await designer.p.getByRole('heading',{name:'Layouts',exact:true}).waitFor();
   const baseline=await get(designer,'/api/v1/site/theme');ck('actual fresh approved theme exposes five templates and two shared parts',JSON.stringify(sorted(baseline.manifest.templates.map(t=>t.id)))===JSON.stringify(['archive','article','home','not-found','page'])&&baseline.manifest.parts.length===2);
   const home=await create(editor,'Guard generic home','/'),fallback=await create(editor,'Guard generic fallback','/404');
   const first=await publish(publisher,[home,fallback],'0.1.0');ck('first real core-only explicit release uses only selected pages',Object.keys(first.published_revisions).length===2&&first.theme_version==='0.1.0');
   const before=await status(visitor,'/',200);ck('fresh generic public content lacks fictional navigation/name',!before.includes('Kern Demo Company')&&!before.includes('/staff')&&!before.includes('/services'));
   const importResult=spawnSync('php',['artisan','kern:theme:import','generic-add'],{cwd:root,stdio:'ignore',timeout:45000});assert.equal(importResult.status,0);
   await p.goto(admin+'/admin');await p.getByRole('table').waitFor();ck('mere import does not show unauthorized unactivated custom type',await nav(p).getByRole('link',{name:'Field Notes',exact:true}).count()===0);
   const added=await publish(publisher,[],'0.2.0');assert.equal(added.theme_version,'0.2.0');await p.goto(admin+'/admin');await nav(p).getByRole('link',{name:'Field Notes',exact:true}).waitFor();
   ck('actual active generic type appears dynamically with descriptor plural label',JSON.stringify(sorted(await navLinks(p)))===JSON.stringify(['Articles','Field Notes','Pages']));
   await nav(p).getByRole('link',{name:'Field Notes',exact:true}).click();await p.getByRole('heading',{name:'No field notes yet',exact:true}).waitFor();
   await p.getByRole('button',{name:'New field note',exact:true}).click();const dialog=p.getByRole('dialog');await dialog.waitFor();await dialog.getByLabel('Title',{exact:true}).fill('Guard field note');
   const target='/notes/guard-field-note';
   ck('descriptor path prefix used by actual generic create form',await dialog.getByLabel('Path',{exact:true}).inputValue()===target);
   await dialog.getByLabel('Observation',{exact:true}).fill('Guard custom observation text');
   await dialog.getByLabel('Observed on',{exact:true}).fill('2027-01-02');
   const pending=p.waitForResponse(r=>r.url()===admin+api&&r.request().method()==='POST');await dialog.getByRole('button',{name:'Create draft',exact:true}).click();const response=await pending;assert.equal(response.status(),201);
   await p.waitForURL(u=>/^\/admin\/content\/[a-f0-9-]{36}$/.test(u.pathname));const id=new URL(p.url()).pathname.split('/').at(-1);
   const saved=await detail(editor,id);
   ck('real dynamic create request exact generic type/field values and immutable private draft',saved.type==='field-note'&&saved.path===target&&saved.fields.observation==='Guard custom observation text'&&saved.fields.observed_on==='2027-01-02'&&saved.published_revision_id===null&&response.request().postDataJSON().type==='field-note');
   const frame=p.frameLocator('iframe[name=editor-canvas]');await frame.locator('p[contenteditable=true]').first().waitFor({timeout:60000});
   ck('actual content canvas contains declared custom template and locked typed field',await frame.getByText('Guard field note layout',{exact:true}).count()===1&&await frame.getByText('Guard custom observation text',{exact:true}).count()===1);
   const para=frame.locator('p[contenteditable=true]').first();await para.click();await p.keyboard.type('Guard native note body.');
   const saving=p.waitForResponse(r=>r.url()===admin+api+'/'+id+'/revisions'&&r.request().method()==='POST');await p.getByRole('button',{name:'Save draft',exact:true}).click();const sr=await saving;assert.equal(sr.status(),201);const revised=await detail(editor,id);
   ck('actual native Gutenberg saved exact generic draft, no implicit publication',revised.draft.id!==saved.draft.id&&revised.draft.body===sr.request().postDataJSON().body&&revised.draft.body.includes('Guard native note body.')&&revised.published_revision_id===null);
   await status(visitor,target,404);
   await p.getByRole('link',{name:'Back to field notes',exact:true}).click();await p.getByRole('table').waitFor();
   ck('dynamic directory table exposes declared generic fields and exact row',await p.getByRole('columnheader',{name:'Observation',exact:true}).count()===1&&await p.getByRole('row').filter({hasText:target}).count()===1);
   await p.getByRole('searchbox',{name:'Search content'}).fill('custom observation text');await p.getByRole('button',{name:'Search',exact:true}).click();await p.getByRole('row').filter({hasText:target}).waitFor();
   ck('actual dynamic directory search finds declared custom field',await p.getByRole('row').filter({hasText:target}).count()===1);
   await publisher.p.goto(admin+'/admin?type=field-note');await publisher.p.getByRole('table').waitFor();
   await publisher.p.getByRole('checkbox',{name:'Select Guard field note ('+target+')',exact:true}).check();await publisher.p.getByRole('button',{name:'Review selected changes',exact:true}).click();const review=publisher.p.getByRole('dialog',{name:'Review changes',exact:true});await review.waitFor();
   ck('actual generic item review exact revision ID/path', (await review.innerText()).includes(revised.draft.id)&&(await review.innerText()).includes(target));
   const ready=publisher.p.waitForResponse(r=>r.url()===admin+release&&r.request().method()==='POST');await review.getByRole('button',{name:'Publish 1 selected change',exact:true}).click();const published=await ready;assert.equal(published.status(),200);const receipt=await published.json();
   ck('actual authorized selected custom type publication exact ID',receipt.published_revisions[id]===revised.draft.id&&receipt.theme_version==='0.2.0');
   const live=await status(visitor,target,200);ck('actual independent public custom template fields/body match',live.includes('Guard field note layout')&&live.includes('Guard custom observation text')&&live.includes('Guard native note body.'));
   await status(visitor,'/staff',404);await status(visitor,'/services',404);
   const rolled=await post(publisher,'/api/v1/site/rollbacks',{request_id:randomUUID(),release_id:first.release_id},200);assert.equal(rolled.status,'published');assert.equal(rolled.theme_version,'0.1.0');
   await status(visitor,target,404);
   await p.goto(admin+'/admin?type=field-note');await p.getByRole('table').waitFor();ck('actual rollback leaves custom type visible as explicitly inactive history',await p.getByText('Unavailable in active theme',{exact:false}).count()>0&&await p.getByRole('button',{name:'New field note',exact:true}).count()===0);
   await p.getByRole('link',{name:'Guard field note',exact:true}).click();await p.waitForURL(u=>u.pathname==='/admin/content/'+id);
   await p.getByText('Unavailable in active theme',{exact:false}).first().waitFor();const inactive=await detail(editor,id);
   ck('actual inactive history is readable exact draft but cannot save or publish',inactive.draft.id===revised.draft.id&&!inactive.capabilities.can_edit&&!inactive.capabilities.can_publish&&await p.getByRole('button',{name:'Save draft',exact:true}).isDisabled()&&await p.getByRole('button',{name:'Review changes',exact:true}).count()===0);
   ck('no unexpected actual browser errors or nonlocal requests',errors.length===0&&invalid.length===0&&external.length===0);
   console.log(`GUARD GENERIC UI SUMMARY ${count} passed; zero raised failures. Native and server-side lifecycle separately.`);
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{console.error(`GUARD GENERIC UI NOT PASSED after ${count}: ${e.message}`);process.exitCode=1;});
