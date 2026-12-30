'use strict';
const assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env,A='/api/v1/profile',PW=A+'/password',C='/api/v1/content';
const secret='Guard-'+randomBytes(20).toString('hex')+'!';
const sensitive=[secret,E.GUARD_PUBLISHER_PASSWORD,E.GUARD_EDITOR_PASSWORD,E.GUARD_DENIED_PASSWORD,E.GUARD_LAYOUT_ADMIN_PASSWORD];
let count=0;const ck=(m,v)=>{assert(v,m);count++;console.log('PASS '+m)};
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');
 const admin=new URL(E.GUARD_ADMIN_ORIGIN);assert.equal(admin.hostname,'127.0.0.1');
 const browser=await launchBrowser(),contexts=[],errors=[],external=[];
 async function login(role,password){const c=await browser.newContext({viewport:{width:1440,height:900}});contexts.push(c);await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===admin.origin||['about:','data:','blob:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort()});const p=await c.newPage();p.on('pageerror',()=>errors.push('browser error'));await p.goto(admin.origin+'/login');await p.getByLabel('Email',{exact:true}).fill(role+'@kern.test');await p.getByLabel('Password',{exact:true}).fill(password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');return {c,p};}
 async function req(s,path){return s.c.request.get(admin.origin+path,{headers:{accept:'application/json'},maxRedirects:0});}
 async function post(s,path,data){const t=await s.p.locator('meta[name=csrf-token]').getAttribute('content');return s.c.request.post(admin.origin+path,{headers:{accept:'application/json','X-CSRF-TOKEN':t},data,maxRedirects:0});}
 const menu=p=>p.getByRole('button',{name:'Account menu',exact:true});
 const options=p=>p.locator('#studio-account-options');
 async function openMenu(p){const m=menu(p);await m.waitFor();if(await m.getAttribute('aria-expanded')!=='true'){await m.focus();await m.press('Enter');}await options(p).waitFor();}
 async function esc(p){await p.keyboard.press('Escape');await options(p).waitFor({state:'hidden'});assert(await menu(p).evaluate(e=>e===document.activeElement));}
 async function profile(s,role){await openMenu(s.p);await options(s.p).getByRole('link',{name:'My profile',exact:true}).click();await s.p.waitForURL(u=>u.pathname==='/admin/profile');await s.p.getByRole('heading',{name:'My profile',exact:true}).waitFor();const details=s.p.getByRole('region',{name:'Account details',exact:true});await details.waitFor();ck('actual own profile renders '+role+' safe account identity',(await details.innerText()).includes(role+'@kern.test'));}
 async function fill(p,current,next,confirmation=next){const form=p.getByRole('form',{name:'Change password',exact:true});await form.getByLabel('Current password',{exact:true}).fill(current);await form.getByLabel('New password',{exact:true}).fill(next);await form.getByLabel('Confirm new password',{exact:true}).fill(confirmation);return form;}
 try{
  const publisher=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),duplicate=await login('publisher',E.GUARD_PUBLISHER_PASSWORD),editor=await login('editor',E.GUARD_EDITOR_PASSWORD),viewer=await login('viewer',E.GUARD_DENIED_PASSWORD),p=publisher.p;
  ck('successful Publisher and Editor login retain normal Studio landing',new URL(p.url()).pathname==='/admin'&&new URL(editor.p.url()).pathname==='/admin');
  await viewer.p.getByRole('heading',{name:'My profile',exact:true}).waitFor();
  ck('successful Viewer login lands directly on own profile',new URL(viewer.p.url()).pathname==='/admin/profile'&&await menu(viewer.p).isVisible());
  for(const route of ['/admin','/admin/media','/admin/layouts','/admin/users']){
    assert.equal((await p.goto(admin.origin+route)).status(),200);await menu(p).waitFor();
    await openMenu(p);ck('persistent actual Publisher account disclosure in '+route,await options(p).getByRole('link',{name:'My profile',exact:true}).count()===1&&await options(p).getByRole('button',{name:'Log out',exact:true}).count()===1);await esc(p);
  }
  await menu(p).hover();await options(p).waitFor();ck('actual mouse hover reveals account options',await menu(p).getAttribute('aria-expanded')==='true');await p.getByRole('heading',{name:'Users',exact:true}).click();await options(p).waitFor({state:'hidden'});
  const layout=await login('layout-admin',E.GUARD_LAYOUT_ADMIN_PASSWORD);
  assert.equal((await layout.p.goto(admin.origin+'/admin/layouts/part/header')).status(),200);
  await layout.p.getByRole('heading',{name:'Edit Header layout',exact:true}).waitFor();
  await openMenu(layout.p);
  ck('persistent account menu inside authorized shared-part editor',await options(layout.p).getByRole('link',{name:'My profile',exact:true}).count()===1&&await options(layout.p).getByRole('button',{name:'Log out',exact:true}).count()===1);await esc(layout.p);
  await profile(layout,'layout-admin');
  await profile(publisher,'publisher');
  for(const width of [390,320]){
    await p.setViewportSize({width,height:844});await openMenu(p);const box=await options(p).boundingBox();
    ck('actual '+width+'px account disclosure contained, no viewport overflow',box&&box.x>=-1&&box.x+box.width<=width+1&&await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await menu(p).focus();await p.keyboard.press('Tab');assert(await options(p).getByRole('link',{name:'My profile',exact:true}).evaluate(e=>e===document.activeElement));await p.keyboard.press('Tab');assert(await options(p).getByRole('button',{name:'Log out',exact:true}).evaluate(e=>e===document.activeElement));await esc(p);
    ck('compact menu native focus order and Escape restored',true);
  }
  await p.setViewportSize({width:1440,height:900});let form=await fill(p,E.GUARD_PUBLISHER_PASSWORD,secret,'different confirmation');
  let posts=0;p.on('request',r=>{if(r.url()===admin.origin+PW&&r.method()==='POST')posts++});await form.getByRole('button',{name:'Change password',exact:true}).click();await form.getByRole('alert').waitFor();ck('confirmation mismatch prevents password mutation request',posts===0);
  form=await fill(p,'wrong synthetic current',secret);const failure=p.waitForResponse(r=>r.url()===admin.origin+PW&&r.request().method()==='POST');await form.getByRole('button',{name:'Change password',exact:true}).click();assert.equal((await failure).status(),422);await form.getByRole('alert').waitFor();
  ck('actual server credential rejection clears all submitted fields',await form.getByLabel('Current password',{exact:true}).inputValue()===''&&await form.getByLabel('New password',{exact:true}).inputValue()===''&&await form.getByLabel('Confirm new password',{exact:true}).inputValue()==='');
  form=await fill(p,E.GUARD_PUBLISHER_PASSWORD,secret);const success=p.waitForResponse(r=>r.url()===admin.origin+PW&&r.request().method()==='POST');await form.getByRole('button',{name:'Change password',exact:true}).click();assert.equal((await success).status(),200);await p.waitForURL(u=>u.pathname==='/login');
  ck('actual password change forces fresh sign-in and other same-user browser session revoked',(await req(publisher,A)).status()===401&&(await req(duplicate,A)).status()===401&&(await req(editor,A)).status()===200);
  const renewed=await login('publisher',secret);await profile(renewed,'publisher');ck('new credential authenticates same exact role',(await(await req(renewed,A)).json()).role==='publisher');
  await viewer.p.goto(admin.origin+'/admin');await viewer.p.waitForURL(u=>u.pathname==='/admin/profile');await viewer.p.getByRole('heading',{name:'My profile',exact:true}).waitFor();await menu(viewer.p).waitFor();
  ck('Viewer actual own profile only, no normal CMS nav or Users',await viewer.p.getByRole('navigation',{name:'Content types'}).count()===0&&await viewer.p.getByRole('link',{name:'Users',exact:true}).count()===0&&(await req(viewer,C)).status()===403);
  await openMenu(viewer.p);await options(viewer.p).getByRole('button',{name:'Log out',exact:true}).click();await viewer.p.waitForURL(u=>u.pathname==='/login');ck('actual Viewer account-menu logout revokes own session',(await req(viewer,A)).status()===401);
  // Real editor unsaved page and native authoritative CSRF form logout.
  const ep=editor.p,r=await post(editor,C,{type:'page',title:'Guard dirty profile test',path:'/guard-dirty-profile',fields:{},body:'<!-- wp:paragraph -->\n<p>Guard synthetic paragraph.</p>\n<!-- /wp:paragraph -->',contract_version:1});assert.equal(r.status(),201);const page=await r.json();
  await ep.goto(admin.origin+'/admin/content/'+page.id);const para=ep.frameLocator('iframe[name=editor-canvas]').locator('p[contenteditable=true]').first();await para.waitFor();await para.click();await ep.keyboard.press('End');await ep.keyboard.type(' Dirty unsaved test');await ep.getByRole('button',{name:'Save draft',exact:true}).waitFor();assert(await ep.getByRole('button',{name:'Save draft',exact:true}).isEnabled());
  let logouts=0;ep.on('request',r=>{if(r.url()===admin.origin+'/logout'&&r.method()==='POST')logouts++});
  await openMenu(ep);const cancel=ep.waitForEvent('dialog');const action=options(ep).getByRole('button',{name:'Log out',exact:true}).click({noWaitAfter:true});const dialog=await cancel;assert(dialog.type()==='beforeunload'||dialog.type()==='confirm');await dialog.dismiss();await action;
  ck('dirty logout cancel sends no POST, retains actual dirty editor and session',logouts===0&&(await req(editor,A)).status()===200&&await ep.getByRole('button',{name:'Save draft',exact:true}).isEnabled());
  await openMenu(ep);const confirm=ep.waitForEvent('dialog');const leave=options(ep).getByRole('button',{name:'Log out',exact:true}).click({noWaitAfter:true});const d=await confirm;await d.accept();await leave;await ep.waitForURL(u=>u.pathname==='/login');
  ck('confirmed real logout POST invalidates authenticated session',logouts===1&&(await req(editor,A)).status()===401&&(await req(renewed,A)).status()===200);
  ck('no unexpected browser errors or nonlocal traffic',errors.length===0&&external.length===0);
  console.log('GUARD PROFILE UI SUMMARY '+count+' passed; zero raised failures; private-only.');
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{let m=String(e.message||e);for(const s of sensitive)if(s)m=m.split(s).join('[synthetic secret removed]');console.error('GUARD PROFILE UI NOT PASSED after '+count+': '+m);process.exitCode=1});
