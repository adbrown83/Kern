'use strict';
// Actual disposable core user management, real authenticated Publisher,
// no mocked endpoint responses. Transport loss is deliberately injected
// only after a real committed account creation on this isolated server.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {launchBrowser}=require('../browser-tools/launch.cjs');
const E=process.env,U='/api/v1/users',secrets=[];
let count=0;
const ck=(message,value)=>{assert(value,message);count++;console.log('PASS '+message)};
function account(i,role){const password='Guard-'+randomBytes(20).toString('hex')+'!';secrets.push(password);return {name:'Guard UI user '+i,email:'guard-ui-user-'+i+'@kern.test',role,password,password_confirmation:password};}
const exact=['id','name','email','role','layout_edit','created_at'].sort();
(async()=>{
 assert.equal(E.GUARD_DISPOSABLE,'1');assert.equal(E.DB_DATABASE,'kern_test');
 const admin=new URL(E.GUARD_ADMIN_ORIGIN);assert.equal(admin.hostname,'127.0.0.1');assert.equal(admin.pathname,'/');
 const browser=await launchBrowser(),contexts=[],external=[],errors=[],requests=[];
 async function context(){const c=await browser.newContext({viewport:{width:1440,height:900}});contexts.push(c);await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===admin.origin||['about:','blob:','data:'].includes(u.protocol))return r.continue();external.push(u.origin);return r.abort();});return c;}
 async function login(email,password){const c=await context(),p=await c.newPage();p.on('pageerror',()=>errors.push('browser error'));p.on('request',r=>{if(r.url()===admin.origin+U&&r.method()==='POST')requests.push(1)});await p.goto(admin.origin+'/login');await p.getByLabel('Email',{exact:true}).fill(email);await p.getByLabel('Password',{exact:true}).fill(password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(u=>u.pathname!='/login');return {c,p};}
 async function get(c,path){const r=await c.request.get(admin.origin+path,{headers:{accept:'application/json'},maxRedirects:0});assert.equal(r.status(),200);return r.json();}
 const focused=loc=>loc.evaluate(el=>el===el.ownerDocument.activeElement||el.contains(el.ownerDocument.activeElement));
 async function activate(loc){await loc.waitFor();await loc.focus();assert(await focused(loc));await loc.press('Enter');}
 async function row(p,email,role){const record=p.getByRole('row').filter({hasText:email});await record.waitFor();const cells=await record.getByRole('cell').allTextContents();assert(cells.includes(email)&&cells.includes(role[0].toUpperCase()+role.slice(1))&&cells.includes('Not granted'));return record;}
 async function open(p){const add=p.getByRole('button',{name:'Add user',exact:true});await activate(add);const d=p.getByRole('dialog',{name:'Add user',exact:true});await d.waitFor();await d.locator('input[name=name]').waitFor();ck('actual dialog begins with Name focus and no default role',await focused(d.getByLabel('Name',{exact:true}))&&await d.getByLabel('Role',{exact:true}).inputValue()==='');return d;}
 async function fill(d,a,{confirm=a.password_confirmation}={}){await d.getByLabel('Name',{exact:true}).fill(a.name);await d.getByLabel('Email',{exact:true}).fill(a.email);await d.getByLabel('Role',{exact:true}).selectOption(a.role);await d.getByLabel('Password',{exact:true}).fill(a.password);await d.getByLabel('Confirm password',{exact:true}).fill(confirm);}
 async function create(p,a){const d=await open(p);await fill(d,a);const wait=p.waitForResponse(r=>r.url()===admin.origin+U&&r.request().method()==='POST');await activate(d.getByRole('button',{name:'Create user',exact:true}));const response=await wait;assert.equal(response.status(),201);const body=await response.json();ck('actual create response exact safe role, no credentials/layout access',JSON.stringify(Object.keys(body).sort())===JSON.stringify(exact)&&body.email===a.email&&body.role===a.role&&body.layout_edit===false&&!(await response.text()).includes(a.password));await d.waitFor({state:'hidden'});await row(p,a.email,a.role);const status=p.getByRole('status').filter({hasText:'User created.'});await status.waitFor();ck('new account shown after actual reload and no secret in rendered confirmation',await p.getByLabel('Search users',{exact:true}).inputValue()===a.email&&!(await p.locator('body').innerText()).includes(a.password));return body;}
 try{
  const pub=await login('publisher@kern.test',E.GUARD_PUBLISHER_PASSWORD),p=pub.p;
  const nav=p.getByRole('link',{name:'Users',exact:true});await nav.waitFor();await activate(nav);await p.getByRole('heading',{name:'Users',exact:true}).waitFor();await p.getByRole('table',{name:'Users',exact:true}).waitFor();
  ck('Publisher normal workspace Users navigation and safe initial four rows',await p.getByRole('navigation',{name:'Content types'}).count()===1&&await p.locator('table[aria-label=Users] tbody tr').count()===4&&await p.getByRole('button',{name:/^(Delete|Edit|Disable|Invite)$/i}).count()===0);
  // Compact native modal focus containment, cancel/Escape, no POST.
  for(const width of [390,320]){
    await p.setViewportSize({width,height:844});const before=requests.length,d=await open(p),box=await d.boundingBox();assert(box);
    ck('actual '+width+'px modal contained within viewport and no page overflow',box.x>=0&&box.x+box.width<=width+1&&await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    for(const direction of ['Tab','Shift+Tab'])for(let i=0;i<14;i++){
      await p.keyboard.press(direction);
      const focus=await d.evaluate(el=>{const target=document.activeElement;return {inside:el.contains(target)||el===target,tag:target?.tagName,id:target?.id||null};});
      assert(focus.inside,'native modal '+direction+' focus escaped dialog at step '+i+': '+JSON.stringify(focus));
    }
    await p.keyboard.press('Escape');await d.waitFor({state:'hidden'});ck('actual '+width+'px Escape returns Add user focus and never creates account',await focused(p.getByRole('button',{name:'Add user',exact:true}))&&requests.length===before);
  }
  await p.setViewportSize({width:1440,height:900});
  const users=[account(1,'publisher'),account(2,'editor'),account(3,'viewer'),account(4,'viewer'),account(5,'viewer'),account(6,'viewer'),account(7,'viewer')];
  // Actual browser-side confirmation preflight must send no request.
  let d=await open(p);const beforeMismatch=requests.length;await fill(d,users[0],{confirm:'independent wrong confirmation'});await activate(d.getByRole('button',{name:'Create user',exact:true}));await d.getByRole('alert').waitFor();
  ck('mismatched confirmation is client-side and preserves correction focus with no POST',requests.length===beforeMismatch&&await d.getByLabel('Confirm password',{exact:true}).getAttribute('aria-invalid')==='true'&&await focused(d.getByLabel('Confirm password',{exact:true})));
  await d.getByRole('button',{name:'Cancel',exact:true}).click();await d.waitFor({state:'hidden'});
  for(const a of users.slice(0,3))await create(p,a);
  // Actual server duplicate rejection must clear both password inputs and
  // preserve the entered non-secret account metadata.
  d=await open(p);await fill(d,users[1]);let wait=p.waitForResponse(r=>r.url()===admin.origin+U&&r.request().method()==='POST');await activate(d.getByRole('button',{name:'Create user',exact:true}));const duplicate=await wait;assert.equal(duplicate.status(),422);await d.getByRole('alert').waitFor();
  ck('actual duplicate error is accessible and passwords cleared',await d.getByLabel('Email',{exact:true}).getAttribute('aria-invalid')==='true'&&await d.getByLabel('Password',{exact:true}).inputValue()===''&&await d.getByLabel('Confirm password',{exact:true}).inputValue()===''&&await d.getByLabel('Email',{exact:true}).inputValue()===users[1].email&&!(await duplicate.text()).includes(users[1].password));
  await activate(d.getByRole('button',{name:'Cancel',exact:true}));await d.waitFor({state:'hidden'});
  for(const a of users.slice(3,6))await create(p,a);
  // Simulate loss of a real committed server response, not fake success:
  // the UI must verify existing account by list rather than repeat POST.
  let committed=0;const loss=async route=>{const r=await route.fetch();assert.equal(r.status(),201);committed++;await route.abort('failed');};
  await p.route(admin.origin+U,loss);d=await open(p);await fill(d,users[6]);const prior=requests.length;await activate(d.getByRole('button',{name:'Create user',exact:true}));await d.getByRole('button',{name:'Check user list',exact:true}).waitFor({timeout:30000});
  ck('uncertain committed response offers exact list verification not blind retry',committed===1&&requests.length===prior+1&&await d.getByRole('button',{name:'Create user',exact:true}).count()===0&&await d.getByLabel('Password',{exact:true}).inputValue()==='');
  await p.unroute(admin.origin+U,loss);await activate(d.getByRole('button',{name:'Check user list',exact:true}));await d.waitFor({state:'hidden'});await row(p,users[6].email,users[6].role);
  ck('verified uncertain real account exists once without replay',requests.length===prior+1&&(await get(pub.c,U+'?q='+encodeURIComponent(users[6].email))).total===1);
  // Actual server-backed search and pagination; 4 originals + 7 new.
  await p.getByLabel('Search users',{exact:true}).fill('');await activate(p.getByRole('button',{name:'Search',exact:true}));await p.getByText(/of 11 users/).waitFor();
  await p.getByLabel('Rows per page',{exact:true}).selectOption('10');await p.getByText('Showing 1–10 of 11 users',{exact:true}).waitFor();
  const first=await p.locator('table[aria-label=Users] tbody tr').allTextContents();await activate(p.getByRole('button',{name:'Next',exact:true}));await p.getByText('Showing 11–11 of 11 users',{exact:true}).waitFor();const last=await p.locator('table[aria-label=Users] tbody tr').allTextContents();
  ck('actual Users directory server pagination exact distinct rows',first.length===10&&last.length===1&&!first.includes(last[0]));
  await activate(p.getByRole('button',{name:'Previous',exact:true}));await p.getByText('Showing 1–10 of 11 users',{exact:true}).waitFor();assert.deepEqual(await p.locator('table[aria-label=Users] tbody tr').allTextContents(),first);
  await p.getByLabel('Search users',{exact:true}).fill('GUARD-UI-USER-2@KERN.TEST');await activate(p.getByRole('button',{name:'Search',exact:true}));await row(p,users[1].email,'editor');ck('actual case-insensitive directory search returns exact record',await p.locator('table[aria-label=Users] tbody tr').count()===1);
  // Created users authenticate independently through the real login form.
  for(const a of users.slice(0,3)){
    const s=await login(a.email,a.password);
    ck('created '+a.role+' real login lands in permitted workspace',new URL(s.p.url()).pathname===(a.role==='viewer'?'/admin/profile':'/admin'));
    const response=await s.p.goto(admin.origin+'/admin/users',{waitUntil:'domcontentloaded'});
    if(a.role==='publisher'){assert.equal(response.status(),200);await s.p.getByRole('heading',{name:'Users',exact:true}).waitFor();await s.p.getByRole('table',{name:'Users',exact:true}).waitFor();ck('created Publisher actual Users account access',await s.p.getByRole('button',{name:'Add user',exact:true}).isVisible());}
    else{ck('created '+a.role+' direct private Users page denied',response.status()===403);
      await s.p.goto(admin.origin+'/admin',{waitUntil:'domcontentloaded'});
      if(a.role==='viewer'){
        await s.p.waitForURL(u=>u.pathname==='/admin/profile');
        await s.p.getByRole('heading',{name:'My profile',exact:true}).waitFor({timeout:30000});
        const own=s.p.getByRole('region',{name:'Account details',exact:true});await own.waitFor();
        ck('created Viewer normal workspace redirects own profile only without user or content data',(await own.innerText()).includes(a.email)&&await s.p.getByRole('table').count()===0&&await s.p.getByRole('link',{name:'Users',exact:true}).count()===0&&await s.p.getByRole('navigation',{name:'Content types'}).count()===0);
        const menu=s.p.getByRole('button',{name:'Account menu',exact:true});await activate(menu);
        const logout=s.p.locator('#studio-account-options').getByRole('button',{name:'Log out',exact:true});await activate(logout);
        await s.p.waitForURL(u=>u.pathname==='/login');
        ck('created Viewer actual native account logout invalidates private profile',(await s.c.request.get(admin.origin+'/api/v1/profile',{headers:{accept:'application/json'},maxRedirects:0})).status()===401);
      }else{
        await s.p.getByRole('heading',{name:'Pages',exact:true}).waitFor({timeout:30000});
        ck('created Editor normal content workspace no Users navigation',await s.p.getByRole('navigation',{name:'Content types'}).count()===1&&await s.p.getByRole('link',{name:'Users',exact:true}).count()===0);
      }
    }
  }
  ck('no unintended publication, browser errors, external traffic or exposed secret',await get(pub.c,'/api/v1/site/publications/latest')===null&&errors.length===0&&external.length===0&&secrets.every(x=>!first.join(' ').includes(x)&&!last.join(' ').includes(x)));
  console.log('GUARD USERS UI SUMMARY '+count+' passed; zero raised failures; private-only actual accounts.');
 }finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();}
})().catch(e=>{let msg=String(e.message||e);for(const s of secrets)msg=msg.split(s).join('[synthetic secret removed]');console.error('GUARD USERS UI NOT PASSED after '+count+': '+msg);process.exitCode=1});
