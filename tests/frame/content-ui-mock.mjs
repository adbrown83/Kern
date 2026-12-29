// Browser smoke of the real Phase 2 Frame + Gutenberg bundle against SYNTHETIC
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
const types=[
  {type:'page',label:'Page',plural_label:'Pages',path_prefix:'/',schema_version:1,fields:[]},{type:'service',label:'Service',plural_label:'Services',path_prefix:'/services',schema_version:1,fields:[{name:'summary',type:'string',required:true,max_length:500}]},
  {type:'staff',label:'Staff member',plural_label:'Staff',path_prefix:'/staff',schema_version:1,fields:[{name:'role',type:'string',required:true,max_length:160}]},
  {type:'article',label:'Article',plural_label:'Articles',path_prefix:'/news',schema_version:1,fields:[{name:'summary',type:'string',required:true,max_length:500},{name:'published_on',type:'date',required:true}]},
];
let contributor=false,failNextSave=false,failNextPreflight=false,failNextBuild=false,holdNextPublication=false,latest=null,activeRelease=null,pendingInput=null;
let requestLog=[],previewRead=null,newId=null;
const records=new Map();
const emptyBody='<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->';
const caps=()=>({can_edit:true,can_publish:!contributor,can_archive:!contributor});
const add=(type,title,path,fields={},body=emptyBody)=>{
  const record={id:randomUUID(),type,title,slug:path.slice(1).split('/').at(-1)||'',path,locale:'en',status:'active',
    schema_version:1,fields,seo:{},draft:{id:randomUUID(),body,contract_version:1},published_revision_id:null,latest_publication:null};
  records.set(record.id,record);return record;
};
const home=add('page','Homepage','/'),fallback=add('page','Not found','/404');
const privateDraft=add('service','Private draft','/services/private-draft',{summary:'Not selected'});
const row=r=>({id:r.id,type:r.type,title:r.title,path:r.path,locale:r.locale,status:r.status,draft_revision_id:r.draft.id,
  published_revision_id:r.published_revision_id,updated_at:'2026-12-29T10:00:00Z',capabilities:caps()});
const response=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
const html=(res,status,body)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(body);};
const getBody=async request=>{let text='';for await(const chunk of request){text+=chunk;assert(text.length<1000000);} return JSON.parse(text);};
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  try{
    if(url.pathname==='/admin'||/^\/admin\/content\/[a-f0-9-]{36}$/.test(url.pathname)){
      const contentId=url.pathname==='/admin'?'':url.pathname.split('/').at(-1);
      return html(res,200,'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="csrf-token" content="synthetic-test-only">'+
        (bundle.css||[]).map(c=>'<link rel="stylesheet" href="/build/'+c+'">').join('')+'</head><body><div id="kern-app" data-content-id="'+contentId+'"></div><script type="module" src="/build/'+bundle.file+'"></script></body></html>');
    }
    if(url.pathname==='/api/v1/content-types')return response(res,200,{types});
    if(url.pathname==='/api/v1/content'&&req.method==='GET')return response(res,200,{items:Array.from(records.values(),row),types,capabilities:{can_create:!contributor},latest_publication:latest});
    if(url.pathname==='/api/v1/content'&&req.method==='POST'){
      const input=await getBody(req);assert.equal(req.headers['x-csrf-token'],'synthetic-test-only');assert(!contributor);
      requestLog.push({kind:'create',input});
      const r=add(input.type,input.title,input.path,input.fields);newId=r.id;
      return response(res,201,{...r,capabilities:caps()});
    }
    const match=url.pathname.match(/^\/api\/v1\/content\/([a-f0-9-]{36})(.*)$/);
    if(match){
      const r=records.get(match[1]);if(!r)return response(res,404,{});
      if(match[2]===''&&req.method==='GET')return response(res,200,{...r,capabilities:caps(),latest_publication:latest});
      if(match[2]==='/revisions'&&req.method==='POST'){
        const input=await getBody(req);assert.equal(req.headers['x-csrf-token'],'synthetic-test-only');
        requestLog.push({kind:'save',id:r.id,input});
        if(failNextSave){failNextSave=false;return response(res,409,{message:'Synthetic conflict'});}
        assert.equal(input.base_revision_id,r.draft.id);
        Object.assign(r,{title:input.title,path:input.path,fields:input.fields,seo:input.seo,draft:{id:randomUUID(),body:input.body,contract_version:1}});
        return response(res,201,{...r,capabilities:caps()});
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
      for(const item of input.selection){const r=records.get(item.id);assert.equal(item.revision_id,r.draft.id);r.published_revision_id=item.revision_id;}
      activeRelease=createHash('sha256').update(input.request_id).digest('hex');
      latest={request_id:input.request_id,snapshot_id:randomUUID(),status:'published',release_id:activeRelease,active_release_id:activeRelease,
        selection:input.selection,archive_ids:[],published_revisions:Object.fromEntries([...records.values()].filter(x=>x.published_revision_id).map(x=>[x.id,x.published_revision_id])),error_reason:null};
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
  const context=await browser.newContext({viewport:{width:1100,height:840}});
  const errors=[],external=[];
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===base||['blob:','data:','about:'].includes(url.protocol))return route.continue();
    external.push(url.origin);return route.abort();
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/admin');
  await page.getByRole('heading',{name:'Pages',exact:true}).waitFor({timeout:60000});
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('href')),'#main-content');
  await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement?.id),'main-content');
  await page.getByRole('button',{name:'Publish selected drafts',exact:true}).click();
  await page.getByRole('checkbox',{name:'Select Homepage (/) draft for publication',exact:true}).check();
  assert.equal(await page.getByRole('button',{name:'Publish 1 selected draft',exact:true}).isDisabled(),true);
  await page.getByRole('checkbox',{name:'Select Not found (/404) draft for publication',exact:true}).check();
  failNextPreflight=true;
  await page.getByRole('button',{name:'Publish 2 selected drafts',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'The site rejected this selection before publishing'}).waitFor();
  assert.equal(activeRelease,null);
  holdNextPublication=true;
  await page.getByRole('button',{name:'Publish 2 selected drafts',exact:true}).click();
  await page.getByText('Publication could not be confirmed.',{exact:false}).waitFor();
  assert.equal(activeRelease,null);
  const firstPending=structuredClone(pendingInput);
  // A global pending site receipt must not be mistaken for a legacy item receipt.
  await page.getByRole('link',{name:'Homepage',exact:true}).click();
  await page.getByRole('heading',{name:'Edit page',exact:true}).waitFor();
  await page.getByRole('button',{name:'Inspector',exact:true}).click();
  assert.equal(await page.getByLabel('Path',{exact:true}).getAttribute('readonly'),'');
  assert(await page.getByRole('button',{name:'Publish',exact:true}).isDisabled());
  assert.equal(await page.getByRole('button',{name:'Check publication status',exact:true}).count(),0);
  await page.getByRole('link',{name:'Pages',exact:true}).click();
  await page.getByRole('button',{name:'Resume pending publication',exact:true}).click();
  await page.getByText('The selected revisions are live.',{exact:false}).waitFor();
  const batch=requestLog.filter(x=>x.kind==='publish').at(-1).input;
  assert.deepEqual(batch,firstPending);
  assert.deepEqual(batch.selection.map(x=>x.id).sort(),[home.id,fallback.id].sort());assert.equal(privateDraft.published_revision_id,null);
  await page.getByRole('link',{name:'Refresh content list'}).click();
  await page.getByRole('heading',{name:'Pages',exact:true}).waitFor();
  await page.getByRole('link',{name:'Staff',exact:true}).click();await page.getByText('No staff yet.',{exact:false}).waitFor();
  await page.getByRole('link',{name:'Services',exact:true}).click();
  await page.getByRole('heading',{name:'Services',exact:true}).waitFor();
  await page.getByRole('button',{name:'New service',exact:true}).click();
  await page.getByLabel('Title',{exact:true}).fill('Consulting example');
  assert.equal(await page.getByLabel('Path',{exact:true}).inputValue(),'/services/consulting-example');
  await page.getByLabel('Summary',{exact:true}).fill('Synthetic service summary');
  await page.getByRole('button',{name:'Create draft',exact:true}).click();
  await page.getByRole('heading',{name:'Edit service',exact:true}).waitFor({timeout:60000});
  await page.getByRole('button',{name:'Inspector',exact:true}).click();
  assert.ok(newId&&page.url().endsWith('/admin/content/'+newId));
  const status=page.locator('.kern-admin-status [role=status]');
  await status.filter({hasText:'Draft saved. Not published.'}).waitFor({timeout:60000});
  const save=page.getByRole('button',{name:'Save draft',exact:true});
  const publish=page.getByRole('button',{name:'Publish',exact:true});
  await page.getByLabel('Summary',{exact:true}).fill('Updated service summary');
  await page.getByLabel('Path',{exact:true}).fill('/services/consulting-revised');
  await page.getByText('Search and indexing settings',{exact:true}).click();
  await page.getByLabel('SEO title',{exact:true}).fill('Search title');
  await page.getByLabel('Meta description',{exact:true}).fill('Synthetic meta description');
  await page.getByLabel('Canonical path',{exact:true}).fill('/services/consulting-revised');
  await page.getByLabel('Exclude from search indexing (noindex)',{exact:true}).check();
  const editor=page.frameLocator('iframe[name=editor-canvas]');
  const p=editor.locator('p[contenteditable=true]').first();
  await p.waitFor({timeout:60000});await p.click();await page.keyboard.type(' Latest Gutenberg text');
  assert(await publish.isDisabled());await save.click();
  await status.filter({hasText:'Draft saved. Not published.'}).waitFor();
  const created=records.get(newId),savedReq=requestLog.filter(x=>x.kind==='save').at(-1).input;
  assert.equal(savedReq.path,'/services/consulting-revised');assert.equal(savedReq.fields.summary,'Updated service summary');
  assert.deepEqual(savedReq.seo,{title:'Search title',description:'Synthetic meta description',canonical_path:'/services/consulting-revised',noindex:true});
  assert(savedReq.body.includes('Latest Gutenberg text'));assert.equal(created.draft.body,savedReq.body);
  const popupWait=context.waitForEvent('page');
  await page.getByRole('link',{name:'Preview',exact:false}).click();const preview=await popupWait;
  await preview.getByRole('heading',{name:'Synthetic exact-revision preview'}).waitFor();await preview.close();
  assert.deepEqual(previewRead,{id:newId,revision:created.draft.id});
  holdNextPublication=true;
  await publish.click();await page.getByRole('alert').filter({hasText:'Could not confirm publication'}).waitFor();
  assert.equal(created.published_revision_id,null);const onePending=structuredClone(pendingInput);
  await page.getByRole('button',{name:'Resume pending publication',exact:true}).click();
  await status.filter({hasText:'This saved revision is live.'}).waitFor();
  const one=requestLog.filter(x=>x.kind==='publish').at(-1).input;assert.deepEqual(one,onePending);
  assert.deepEqual(one.selection,[{id:newId,revision_id:created.draft.id}]);
  assert.equal(privateDraft.published_revision_id,null);assert(home.published_revision_id);
  const previouslyLive=created.published_revision_id;
  await page.getByRole('tab',{name:'Details',exact:true}).click();
  await page.getByLabel('Summary',{exact:true}).fill('New draft for failed build');await save.click();
  await status.filter({hasText:'Draft saved. Not published.'}).waitFor();
  failNextBuild=true;await publish.click();
  await page.getByRole('alert').filter({hasText:'Publish failed. The preceding release remains live.'}).waitFor();
  assert.equal(created.published_revision_id,previouslyLive);
  assert.equal(await publish.isDisabled(),false);
  await page.getByLabel('Summary',{exact:true}).fill('Local unsaved conflict');
  failNextSave=true;await save.click();
  await page.getByRole('alert').filter({hasText:'A newer draft exists'}).waitFor();
  assert.equal(await page.getByLabel('Summary',{exact:true}).inputValue(),'Local unsaved conflict');
  assert(await publish.isDisabled());assert(await save.isDisabled());
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile editor horizontal page overflow');
  contributor=true;
  const cpage=await context.newPage();
  await cpage.goto(base+'/admin?type=service');await cpage.getByRole('heading',{name:'Services',exact:true}).waitFor();
  assert.equal(await cpage.getByRole('button',{name:'New service',exact:true}).count(),0);
  assert.equal(await cpage.getByRole('button',{name:'Publish selected drafts',exact:true}).count(),0);
  await cpage.getByRole('link',{name:'Consulting example',exact:true}).click();
  await cpage.getByRole('heading',{name:'Edit service',exact:true}).waitFor();
  assert(await cpage.getByRole('button',{name:'Publish',exact:true}).isDisabled());
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS real bundled shell + Gutenberg with mocked HTTP: keyboard, explicit first publication, same-ID/selection durable resume across reopen + editor, protected paths, preflight rejection and durable failed 422 retention, draft privacy, empty/list/create, typed field/path/SEO exact save, last keystroke, preview revision, single selection, conflict and contributor controls, responsive smoke.');
  console.log('NOT tested here: real Laravel auth, Postgres storage, Press output, renderer security, WCAG conformance.');
  await context.close();
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
