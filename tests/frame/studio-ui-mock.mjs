// Browser smoke of the real Phase 2B1 Studio + Gutenberg bundle against SYNTHETIC
// same-origin API responses. This is NOT Laravel/Postgres/Press integration evidence.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const publicDir=path.join(project,'public');
const manifest=JSON.parse(await readFile(path.join(publicDir,'build/manifest.json'),'utf8'));
const bundle=manifest['resources/js/kern/main.tsx'];
assert(bundle,'Build the actual frontend first with npm run build.');
const coreTypes=[
  {type:'page',label:'Page',plural_label:'Pages',path_prefix:'/',schema_version:1,fields:[]},
  {type:'article',label:'Article',plural_label:'Articles',path_prefix:'/news',schema_version:1,fields:[{name:'summary',type:'string',required:true,max_length:500},{name:'published_on',type:'date',required:true}]},
];
const demoTypes=[
  {type:'service',label:'Service',plural_label:'Services',path_prefix:'/services',schema_version:1,fields:[{name:'summary',type:'string',required:true,max_length:500}]},
  {type:'staff',label:'Staff member',plural_label:'Staff',path_prefix:'/staff',schema_version:1,fields:[{name:'role',type:'string',required:true,max_length:160}]},
  {type:'case-study',label:'Case study',plural_label:'Case studies',path_prefix:'/work',schema_version:1,fields:[
    {name:'industry',type:'string',required:true,max_length:100},{name:'caption',type:'string',required:false,max_length:300},{name:'review_date',type:'date',required:false}]},
];
let demoEnabled=false,inactiveCaseStudy=false,activeThemeVersion='0.1.0';
const registry=()=> (demoEnabled?[...coreTypes,...demoTypes]:coreTypes).map(t=>({...t,active:!(inactiveCaseStudy&&t.type==='case-study')}));
let contributor=false,failNextSave=false,failNextPreflight=false,failNextBuild=false,holdNextPublication=false,latest=null,activeRelease=null,pendingInput=null;
let requestLog=[],previewRead=null,newId=null;
const records=new Map();
const digest=x=>createHash('sha256').update(x).digest('hex');
const stylesheetBytes='.kern-content{max-width:64rem;margin:auto;}';
const stylesheet={path:'/assets/theme-'+digest(stylesheetBytes)+'.css',sha256:digest(stylesheetBytes),bytes:stylesheetBytes};
const capsTheme=()=>({can_view_layouts:!contributor,can_edit_layouts:!contributor,can_publish_layouts:!contributor});
const theme=(version=activeThemeVersion)=>({theme_id:'kern-starter',theme_version:version,digest:digest('test-theme'+version),stylesheet,capabilities:capsTheme(),available_versions:['0.1.0','0.2.0'].map(v=>({id:'kern-starter',version:v,digest:digest('test-theme'+v)})),manifest:{id:'kern-starter',version,templates:[{id:'page',file:'page.html',roles:['detail'],compatible_types:registry().filter(t=>t.active).map(t=>t.type),admin_editable:true}],parts:[{id:'header',file:'header.html',region:'header',admin_editable:true}],role_defaults:{detail:'page'},content_type_defaults:Object.fromEntries(registry().filter(t=>t.active).map(t=>[t.type,'page']))}});
const emptyBody='<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->';
const caps=(r)=>{const active=registry().find(d=>d.type===r?.type)?.active??false;
 return {can_edit:active,can_publish:active&&!contributor&&r?.status!=='archived',can_archive:active&&!contributor,can_publish_archive:active&&!contributor&&r?.status==='archived'&&!!r.published_revision_id};};
const add=(type,title,path,fields={},body=emptyBody)=>{
  const record={id:randomUUID(),type,title,slug:path.slice(1).split('/').at(-1)||'',path,locale:'en',status:'active',
    schema_version:1,fields,seo:{},template_id:null,allowed_template_ids:['page'],draft:{id:randomUUID(),body,contract_version:1,template_id:null},published_revision_id:null,latest_publication:null};
  records.set(record.id,record);return record;
};
const home=add('page','Homepage','/'),fallback=add('page','Not found','/404');
let privateDraft,service,staff;
const article=add('article','Selected article','/news/selected',{summary:'Selected',published_on:'2026-12-29'});
const layoutBody='<!-- wp:paragraph -->\n<p>Synthetic header override</p>\n<!-- /wp:paragraph -->';
const header={theme_id:'kern-starter',kind:'part',id:'header',label:'Header',theme_version:'0.1.0',roles:[],compatible_types:[],layout_fields:[],layout_parts:[],region:'header',admin_editable:true,source_changed:false,
  source:{theme_version:'0.1.0',sha256:digest(emptyBody),body:emptyBody},draft_revision_id:randomUUID(),published_revision_id:null,capabilities:{can_edit:true,can_reset:true,can_publish:true}};
header.draft={id:header.draft_revision_id,body:layoutBody,mode:'override',base_theme_version:'0.1.0',base_source_sha256:header.source.sha256};
for(let n=1;n<=123;n++)add('page','Example page '+String(n).padStart(3,'0'),'/example-'+n);
for(const t of [...coreTypes,...demoTypes]){t.columns=[{key:'title',label:'Title',sortable:true},{key:'path',label:'Path',sortable:true},{key:'status',label:'Live / draft',sortable:false},{key:'updated_at',label:'Modified',sortable:true},...t.fields.map(f=>({key:'fields.'+f.name,label:f.name==='caption'?'Optional caption':f.name.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase()),sortable:false}))];}
home.published_revision_id=home.draft.id;fallback.published_revision_id=fallback.draft.id;
activeRelease=digest('test-live');
latest={request_id:randomUUID(),snapshot_id:randomUUID(),status:'published',release_id:activeRelease,active_release_id:activeRelease,selection:[{id:home.id,revision_id:home.draft.id},{id:fallback.id,revision_id:fallback.draft.id}],archive_ids:[],published_revisions:{[home.id]:home.draft.id,[fallback.id]:fallback.draft.id},error_reason:null,requested_theme_version:'0.1.0',theme_version:'0.1.0',theme_id:'kern-starter'};
const row=r=>({id:r.id,type:r.type,title:r.title,path:r.path,locale:r.locale,status:r.status,draft_revision_id:r.draft.id,
  published_revision_id:r.published_revision_id,updated_at:'2026-12-29T10:00:00Z',fields:r.fields,template_id:r.template_id,capabilities:caps(r)});
const response=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
const html=(res,status,body)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(body);};
const getBody=async request=>{let text='';for await(const chunk of request){text+=chunk;assert(text.length<1000000);} return JSON.parse(text);};
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  try{
    if(url.pathname==='/admin'||url.pathname==='/admin/layouts'||/^\/admin\/content\/[a-f0-9-]{36}$/.test(url.pathname)){
      const contentId=['/admin','/admin/layouts'].includes(url.pathname)?'':url.pathname.split('/').at(-1);
      return html(res,200,'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="csrf-token" content="synthetic-test-only">'+
        (bundle.css||[]).map(c=>'<link rel="stylesheet" href="/build/'+c+'">').join('')+'</head><body><div id="kern-app" data-content-id="'+contentId+'"></div><script type="module" src="/build/'+bundle.file+'"></script></body></html>');
    }
    if(url.pathname==='/api/v1/content-types')return response(res,200,{types:registry()});
    if(url.pathname==='/api/v1/site/theme')return response(res,200,theme(url.searchParams.get('theme_version')||activeThemeVersion));
    if(url.pathname==='/api/v1/layouts')return response(res,200,{entries:[header],theme:theme(url.searchParams.get('theme_version')||activeThemeVersion),capabilities:capsTheme()});
    if(url.pathname==='/api/v1/layouts/part/header')return response(res,200,header);
    if(url.pathname==='/api/v1/content'&&req.method==='GET'){
      const q=url.searchParams, type=q.get('type')||'page',status=q.get('status')||'active',query=(q.get('q')||'').toLowerCase();
      if(!registry().some(d=>d.type===type))return response(res,422,{message:'Unregistered test type'});
      const result=[...records.values()].filter(r=>r.type===type&&r.status===status&&[r.title,r.path,...Object.values(r.fields)].some(v=>v.toLowerCase().includes(query)));
      const sort=q.get('sort')||'title',direction=q.get('direction')==='desc'?-1:1;
      result.sort((a,b)=>direction*(String(a[sort]||'').localeCompare(String(b[sort]||'')))||a.id.localeCompare(b.id));
      const per_page=Number(q.get('per_page')||25),last_page=Math.max(1,Math.ceil(result.length/per_page)),page=Math.min(last_page,Number(q.get('page')||1));
      return response(res,200,{items:result.slice((page-1)*per_page,page*per_page).map(row),types:registry(),capabilities:{can_create:!contributor,can_publish:!contributor,...capsTheme()},latest_publication:latest,pagination:{page,per_page,total:result.length,last_page}});
    }
    if(url.pathname==='/api/v1/content'&&req.method==='POST'){
      const input=await getBody(req);assert.equal(req.headers['x-csrf-token'],'synthetic-test-only');assert(!contributor);
      assert(registry().some(d=>d.type===input.type&&d.active));requestLog.push({kind:'create',input});
      const r=add(input.type,input.title,input.path,input.fields);newId=r.id;
      return response(res,201,{...r,capabilities:caps(r)});
    }
    const match=url.pathname.match(/^\/api\/v1\/content\/([a-f0-9-]{36})(.*)$/);
    if(match){
      const r=records.get(match[1]);if(!r||!registry().some(d=>d.type===r.type))return response(res,404,{});
      if(match[2]==='/context'&&req.method==='GET'){assert.equal(url.searchParams.get('revision_id'),r.draft.id);return response(res,200,{theme_version:activeThemeVersion,template_id:'page',context:{version:1,theme_id:'kern-starter',theme_version:activeThemeVersion,header_html:'<header>Synthetic site</header>',before_html:'<h1>'+r.title+'</h1>',after_html:'',footer_html:'<footer>Synthetic site footer</footer>',stylesheet}});}
      if(match[2]===''&&req.method==='GET')return response(res,200,{...r,capabilities:caps(r),latest_publication:latest});
      if(match[2]==='/revisions'&&req.method==='POST'){
        const input=await getBody(req);assert.equal(req.headers['x-csrf-token'],'synthetic-test-only');
        requestLog.push({kind:'save',id:r.id,input});
        if(failNextSave){failNextSave=false;return response(res,409,{message:'Synthetic conflict'});}
        assert.equal(input.base_revision_id,r.draft.id);
        Object.assign(r,{title:input.title,path:input.path,fields:input.fields,seo:input.seo,template_id:input.template_id??null,draft:{id:randomUUID(),body:input.body,contract_version:1,template_id:input.template_id??null}});
        return response(res,201,{...r,capabilities:caps(r)});
      }
      const preview=match[2].match(/^\/revisions\/([a-f0-9-]{36})\/preview$/);
      if(preview){assert.equal(preview[1],r.draft.id);previewRead={id:r.id,revision:preview[1]};return html(res,200,'<!doctype html><title>Synthetic preview</title><h1>Synthetic exact-revision preview</h1>');}
    }
    const pub='/api/v1/site/publications';
    if(url.pathname===pub+'/latest')return response(res,200,latest);
    if(url.pathname===pub&&req.method==='POST'){
      assert(!contributor);assert.equal(req.headers['x-csrf-token'],'synthetic-test-only');
      const input=await getBody(req);requestLog.push({kind:'publish',input});
      if(failNextPreflight){failNextPreflight=false;return response(res,422,{message:'Synthetic preflight rejection',errors:{selection:['Required pages']}});}
      assert.deepEqual(input.archive_ids,[]);assert(input.selection.length>0);
      if(pendingInput){assert.deepEqual(input,pendingInput,'Resume must send exact original request and selection');pendingInput=null;}
      if(holdNextPublication){
        holdNextPublication=false;pendingInput=structuredClone(input);
        latest={request_id:input.request_id,snapshot_id:randomUUID(),status:'pending',release_id:null,
          active_release_id:activeRelease,selection:input.selection,archive_ids:[],
          published_revisions:Object.fromEntries([...records.values()].filter(x=>x.published_revision_id).map(x=>[x.id,x.published_revision_id])),error_reason:null};
        return response(res,202,latest);
      }
      if(failNextBuild){
        failNextBuild=false;
        latest={request_id:input.request_id,snapshot_id:randomUUID(),status:'failed',release_id:null,
          active_release_id:activeRelease,selection:input.selection,archive_ids:[],
          published_revisions:Object.fromEntries([...records.values()].filter(x=>x.published_revision_id).map(x=>[x.id,x.published_revision_id])),error_reason:'Synthetic renderer failure'};
        return response(res,422,latest);
      }
      if(!activeRelease)assert(input.selection.some(x=>x.id===home.id)&&input.selection.some(x=>x.id===fallback.id));
      for(const r of input.layout_selection??[]){assert.deepEqual(r,{kind:'part',id:'header',revision_id:header.draft_revision_id});header.published_revision_id=r.revision_id;}
      for(const item of input.selection){const r=records.get(item.id);assert.equal(item.revision_id,r.draft.id);r.published_revision_id=item.revision_id;}
      activeRelease=createHash('sha256').update(input.request_id).digest('hex');if(input.theme_version)activeThemeVersion=input.theme_version;
      latest={request_id:input.request_id,snapshot_id:randomUUID(),status:'published',release_id:activeRelease,active_release_id:activeRelease,
        selection:input.selection,archive_ids:[],layout_selection:input.layout_selection??[],published_layout_revisions:header.published_revision_id?{'part:header':header.published_revision_id}:{},requested_theme_version:input.theme_version??null,theme_version:input.theme_version??null,theme_id:'kern-starter',published_revisions:Object.fromEntries([...records.values()].filter(x=>x.published_revision_id).map(x=>[x.id,x.published_revision_id])),error_reason:null};
      return response(res,200,latest);
    }
    if(url.pathname.startsWith(pub+'/'))return response(res,latest&&url.pathname===pub+'/'+latest.request_id?200:404,latest??{});
    const file=path.resolve(publicDir,'.'+url.pathname);
    if(file.startsWith(publicDir+path.sep)&&url.pathname.startsWith('/build/')){
      const mime=url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.css')?'text/css':'application/octet-stream';
      res.writeHead(200,{'Content-Type':mime});return res.end(await readFile(file));
    }
    res.writeHead(404);res.end();
  }catch(error){
    console.error('Synthetic API test failed:',error.message);res.writeHead(500);res.end('Synthetic API error');
  }
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
  const {chromium}=await import(process.env.FRAME_PLAYWRIGHT_MODULE||'playwright');
  const chromiumPack=process.env.FRAME_CHROMIUM_ARGS_MODULE?(await import(process.env.FRAME_CHROMIUM_ARGS_MODULE)).default:null;
  browser=await chromium.launch({headless:true,...(process.env.FRAME_CHROMIUM_BIN?{executablePath:process.env.FRAME_CHROMIUM_BIN}:{}),
    ...(chromiumPack?{args:chromiumPack.args.filter(a=>a!=='--single-process')}:{})});
  const context=await browser.newContext({viewport:{width:1586,height:992}});
  const errors=[],external=[];
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===base||['blob:','data:','about:'].includes(url.protocol))return route.continue();
    external.push(url.origin);return route.abort();
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  const {mkdir}=await import('node:fs/promises');
  const screenshotDir=process.env.FRAME_SCREENSHOTS;
  if(screenshotDir)await mkdir(screenshotDir,{recursive:true});
  const shot=async name=>{if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,name+'.png')});};
  await page.goto(base+'/admin?type=page&sort=title&direction=asc');
  await page.getByRole('heading',{name:'Pages',exact:true}).waitFor({timeout:60000});
  await page.getByText('Showing 1–25 of 125',{exact:true}).waitFor();
  const nav=page.getByRole('navigation',{name:'Content types'});
  assert.deepEqual(await nav.getByRole('link').allTextContents(),['Pages','Articles']);
  // Unknown-but-valid IDs cannot activate unregistered content types.
  await page.goto(base+'/admin?type=service');
  await page.getByRole('heading',{name:'Pages',exact:true}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('type'),'page');
  await page.goto(base+'/admin?type=page&sort=title&direction=asc');await page.getByText('Showing 1–25 of 125',{exact:true}).waitFor();
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('href')),'#main-content');
  await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement?.id),'main-content');
  await shot('directory-desktop');
  const first=page.getByRole('checkbox',{name:'Select Example page 001 (/example-1)',exact:true});await first.check();
  await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('Showing 26–50 of 125',{exact:true}).waitFor();
  await page.getByRole('checkbox',{name:'Select Example page 030 (/example-30)',exact:true}).check();
  await page.getByRole('button',{name:'Review selected changes'}).click();
  const review=page.getByRole('dialog',{name:'Review changes'});await review.waitFor();
  assert(await review.getByText('Example page 001',{exact:true}).count());assert(await review.getByText('Example page 030',{exact:true}).count());
  await review.getByRole('button',{name:'Publish 2 selected changes'}).click();
  await page.getByText('The selected revisions are live.',{exact:false}).waitFor();
  const batch=requestLog.filter(x=>x.kind==='publish').at(-1).input;
  assert.equal(batch.selection.length,2);assert.equal(batch.theme_version,'0.1.0');
  assert.equal([...records.values()].find(r=>r.title==='Example page 123').published_revision_id,null);
  await page.getByLabel('Search content').fill('Example page 123');
  await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('Showing 1–1 of 1',{exact:true}).waitFor();
  const returnUrl=page.url();await page.getByRole('link',{name:'Example page 123',exact:true}).click();
  await page.getByRole('button',{name:'Save draft',exact:true}).waitFor({timeout:60000});
  const frame=page.frameLocator('iframe[name=editor-canvas]');const paragraph=frame.locator('p[contenteditable=true]').first();
  await paragraph.waitFor({timeout:60000});await paragraph.click();await page.keyboard.type('Studio content edit');await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByText('Draft saved. Not published.',{exact:false}).waitFor();
  assert(requestLog.filter(x=>x.kind==='save').at(-1).input.body.includes('Studio content edit'));
  await shot('editor-desktop');
  await page.setViewportSize({width:390,height:844});await shot('editor-mobile');
  const details=page.getByRole('button',{name:'Details',exact:true});if(await details.getAttribute('aria-expanded')==='true')await details.click();
  await details.click();await page.waitForFunction(()=>document.activeElement?.id==='studio-inspector-heading');
  await page.getByRole('button',{name:'Back to editor',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Details');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile editor overflow');
  await page.getByRole('link',{name:'Back to pages',exact:true}).click();
  await page.getByRole('link',{name:'Example page 123',exact:true}).waitFor();assert.equal(page.url(),returnUrl);
  await page.waitForFunction(()=>document.activeElement?.textContent==='Example page 123');
  await page.getByRole('button',{name:'Clear filters'}).click();await page.getByText('Showing 1–25 of 125',{exact:true}).waitFor();
  await shot('directory-mobile');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile directory overflow');
  // Explicit demo/test opt-in: register optional types and one unrelated
  // developer type whose ID, labels, fields and path are not in the runtime.
  demoEnabled=true;
  privateDraft=add('service','Private draft','/services/private-draft',{summary:'Not selected'});
  service=add('service','Selected service','/services/selected',{summary:'Selected'});
  staff=add('staff','Selected staff','/staff/selected',{role:'Sample'});
  await page.setViewportSize({width:1586,height:992});await page.goto(base+'/admin?type=case-study');
  await page.getByRole('heading',{name:'Case studies',exact:true}).waitFor();
  await page.getByRole('button',{name:'New case study',exact:true}).click();
  const customDialog=page.getByRole('dialog',{name:'New case study'});await customDialog.waitFor();
  await customDialog.getByLabel('Title',{exact:true}).fill('Registry driven example');
  assert.equal(await customDialog.getByLabel('Path',{exact:true}).inputValue(),'/work/registry-driven-example');
  await customDialog.getByLabel('Industry',{exact:true}).fill('Fictional industry');
  await customDialog.getByRole('button',{name:'Create draft',exact:true}).click();
  await page.getByRole('heading',{name:'Edit case study',exact:true}).waitFor();const custom=records.get(newId);
  assert.deepEqual(custom.fields,{industry:'Fictional industry'});
  await page.getByLabel('Optional caption (optional)',{exact:true}).fill('Optional caption example');
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByText('Draft saved. Not published.',{exact:false}).waitFor();
  assert.equal(custom.fields.caption,'Optional caption example');
  await page.getByLabel('Optional caption (optional)',{exact:true}).fill('');
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByText('Draft saved. Not published.',{exact:false}).waitFor();
  assert.deepEqual(custom.fields,{industry:'Fictional industry'});
  await page.reload();await page.getByLabel('Industry',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Optional caption (optional)',{exact:true}).inputValue(),'');
  await page.getByRole('link',{name:'Back to case studies',exact:true}).click();
  await page.getByRole('link',{name:'Registry driven example',exact:true}).waitFor();
  assert(await page.getByRole('columnheader',{name:'Industry'}).count());
  // A fresh synthetic site has no release. First explicit mixed content/layout
  // basket must keep selected exact IDs across types, search and full navigation.
  latest=null;activeRelease=null;activeThemeVersion='0.1.0';for(const r of records.values())r.published_revision_id=null;
  await page.setViewportSize({width:1586,height:992});await page.goto(base+'/admin?type=page&q=Homepage');
  const homeSelect=page.getByRole('checkbox',{name:'Select Homepage (/)',exact:true});
  await homeSelect.check();
  const oldHome=home.draft.id;home.draft.id=randomUUID();
  await page.getByRole('button',{name:'Review selected changes',exact:true}).click();
  const stale=page.getByRole('dialog',{name:'Review changes'});await stale.getByRole('alert').filter({hasText:'A newer saved revision exists'}).waitFor();
  assert(await stale.getByRole('button',{name:'Publish 1 selected change',exact:true}).isDisabled());
  assert(await stale.getByText(oldHome,{exact:false}).count());
  await stale.getByRole('button',{name:'Close review',exact:true}).click();
  await page.reload();await homeSelect.uncheck();await homeSelect.check();
  await page.getByLabel('Search content').fill('Not found');await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('checkbox',{name:'Select Not found (/404)',exact:true}).check();
  for(const [name,label] of [['Services','Select Selected service (/services/selected)'],['Staff','Select Selected staff (/staff/selected)'],['Articles','Select Selected article (/news/selected)'],['Case studies','Select Registry driven example (/work/registry-driven-example)']]){
    await page.getByRole('link',{name,exact:true}).click();await page.getByRole('checkbox',{name:label,exact:true}).check();
  }
  await page.getByRole('link',{name:'Layouts',exact:true}).click();
  // Saved override for a deliberately selected newer approved version.
  header.theme_version='0.2.0';header.source.theme_version='0.2.0';header.draft.base_theme_version='0.2.0';
  await page.getByRole('combobox',{name:'Theme version',exact:true}).selectOption('0.2.0');
  await page.getByRole('checkbox',{name:'Select Header (part: header)',exact:true}).check();
  // Review from the content directory, which stays mounted after publication.
  await page.getByRole('link',{name:'Pages',exact:true}).click();
  await page.getByRole('button',{name:'Review selected changes',exact:true}).click();
  const mixed=page.getByRole('dialog',{name:'Review changes'});await mixed.waitFor();
  for(const title of ['Homepage','Not found','Selected service','Selected staff','Selected article','Registry driven example','Header'])assert(await mixed.getByText(title,{exact:true}).count());
  assert(await mixed.getByText('Approved theme version:',{exact:false}).count());
  const finished=page.waitForResponse(r=>r.url().endsWith('/api/v1/site/publications')&&r.request().method()==='POST');
  await mixed.getByRole('button',{name:'Publish 7 selected changes',exact:true}).click();
  const actual=await finished;assert.equal(actual.status(),200);
  const last=requestLog.filter(x=>x.kind==='publish').at(-1).input;
  assert.deepEqual(last.selection.map(x=>x.id).sort(),[home.id,fallback.id,service.id,staff.id,article.id,custom.id].sort());
  assert.deepEqual(last.layout_selection,[{kind:'part',id:'header',revision_id:header.draft_revision_id}]);assert.equal(last.theme_version,'0.2.0');
  assert.equal(privateDraft.published_revision_id,null);assert.equal(header.published_revision_id,header.draft_revision_id);
  // The content list mounted on 0.1.0 now reviews against newly activated
  // 0.2.0, not its old boot version. No previously selected revision leaks.
  await page.getByText('The selected revisions are live.',{exact:false}).waitFor();
  await page.getByLabel('Search content').fill('Example page 001');await page.getByRole('button',{name:'Search',exact:true}).click();
  const one=page.getByRole('checkbox',{name:'Select Example page 001 (/example-1)',exact:true});await one.waitFor();
  await page.getByRole('button',{name:'Actions for Example page 001 (/example-1)',exact:true}).click();
  const rowAction=page.getByRole('dialog',{name:'Actions for Example page 001',exact:true});
  assert(new URL(await rowAction.getByRole('link',{name:'Preview saved revision',exact:true}).getAttribute('href'),base).searchParams.get('theme_version')==='0.2.0');
  await rowAction.getByRole('button',{name:'Close',exact:true}).click();
  await one.check();await page.getByRole('button',{name:'Review selected changes',exact:true}).click();
  const contentOnly=page.getByRole('dialog',{name:'Review changes'});
  await contentOnly.getByText('Approved theme version:',{exact:false}).waitFor();
  assert.equal(await contentOnly.getByText('0.2.0',{exact:true}).count(),1);
  const contentDone=page.waitForResponse(r=>r.url().endsWith('/api/v1/site/publications')&&r.request().method()==='POST');
  await contentOnly.getByRole('button',{name:'Publish 1 selected change',exact:true}).click();assert.equal((await contentDone).status(),200);
  const followup=requestLog.filter(x=>x.kind==='publish').at(-1).input;
  const selectedPage=[...records.values()].find(r=>r.title==='Example page 001');
  assert.deepEqual(followup.selection,[{id:selectedPage.id,revision_id:selectedPage.draft.id}]);assert.deepEqual(followup.layout_selection??[],[]);
  assert.equal(followup.theme_version,'0.2.0');
  // Historical optional content survives when the active theme no longer
  // registers its schema. It is visible but cannot be created or modified.
  inactiveCaseStudy=true;
  await page.goto(base+'/admin?type=case-study');
  await page.getByText('Unavailable in active theme.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'New case study',exact:true}).count(),0);
  assert(await page.getByRole('checkbox',{name:'Select Registry driven example (/work/registry-driven-example)',exact:true}).isDisabled());
  await page.getByRole('link',{name:'Registry driven example',exact:true}).click();
  await page.getByText('Unavailable in active theme.',{exact:false}).waitFor();
  assert.equal(await page.getByLabel('Title',{exact:true}).getAttribute('readonly'),'');
  assert(await page.getByRole('button',{name:'Save draft',exact:true}).isDisabled());
  assert.equal(await page.getByRole('button',{name:'Review changes',exact:true}).count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS actual bundled Studio directory/editor via synthetic API: 125 records, server-paged search, 2-page exact selection review/publish, unselected draft privacy, native Gutenberg save, keyboard skip and return row focus, mobile inspector focus/return and no page overflow; stale original revision blocked; default core-only navigation, unregistered type falls back, explicit demo plus custom descriptor path/fields/create/save/optional removal/reopen, inactive historical record read-only, refreshed exact active theme after mixed release, initial explicit mixed six content records and one layout (private record excluded).');
  console.log('Not integration or theme parity evidence. Test adapter simulates backend and prior release.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
