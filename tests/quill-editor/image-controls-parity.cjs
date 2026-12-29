#!/usr/bin/env node
'use strict';
// Compare real managed native canvas and independent renderer public fixture.
// Both servers must be disposable loopback. The paired fixture directory
// contains body.html, context.json, media.json and the actual static public.html.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
function loopback(value){const u=new URL(value);assert.ok(['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&['http:','https:'].includes(u.protocol)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);return u.origin}
const editorOrigin=loopback(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189'),publicOrigin=loopback(process.env.QUILL_PUBLIC_ORIGIN||'http://127.0.0.1:5190');
const fixture=process.env.QUILL_PRESS_IMAGE_FIXTURE;assert.ok(fixture,'Provide the disposable paired actual Press fixture directory');
const read=f=>fs.readFileSync(path.join(fixture,f),'utf8');
const context=JSON.parse(read('context.json')),body=read('body.html'),publicHtml=read('public.html'),map=JSON.parse(read('media.json'));
const primary=Object.keys(map).filter(p=>{const bits=p.split('/');return bits.length===4&&bits[2]===bits[3].split('.')[0]});assert.equal(primary.length,1);
const src=primary[0],asset=map[src],hash=s=>crypto.createHash('sha256').update(s).digest('hex');
assert.equal(hash(context.stylesheet.bytes),context.stylesheet.sha256);
const item={id:asset.id,title:'Synthetic image controls fixture',default_alt:'A simple yellow kernel illustration',mime:asset.mime,width:asset.width,height:asset.height,original_sha256:asset.original_sha256,src,retired:false,created_at:'2026-12-29T00:00:00Z',renditions:asset.renditions.filter(r=>r.path!==src).map(({path,width,height,mime,sha256})=>({path,width,height,mime,sha256}))};
const approvedPaths=new Set([src,...item.renditions.map(r=>r.path)]);
const measureAll=els=>els.map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {w:r.width,h:r.height,display:s.display,objectFit:s.objectFit,objectPosition:s.objectPosition,aspectRatio:s.aspectRatio,mt:s.marginTop,mb:s.marginBottom,font:s.fontSize,line:s.lineHeight,color:s.color,align:s.textAlign}});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 let comparisons=0;
 try{
  const ctx=await browser.newContext({viewport:{width:1474,height:1000}});
  await ctx.addInitScript(({context,body})=>{window.__quillPressContext=context;localStorage.setItem('quill-phase2-fixture:actualPress',body)},{context,body});
  const editor=await ctx.newPage(),visitor=await ctx.newPage(),errors=[],unexpected=[];
  for(const p of [editor,visitor]){
   p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{const u=new URL(r.url());if(![editorOrigin,publicOrigin].includes(u.origin)&&!['data:','blob:','about:'].includes(u.protocol))unexpected.push(u.href)});
  }
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return [editorOrigin,publicOrigin].includes(u.origin)||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()});
  // The local editor media endpoint is a mock returning the actual approved
  // public fixture's bytes: no private file paths or arbitrary URL fetch.
  await editor.route('**/media/**',async r=>{
   const requested=new URL(r.request().url()).pathname;
   assert.ok(approvedPaths.has(requested),requested);const response=await ctx.request.get(publicOrigin+requested);
   assert.equal(response.status(),200);const bytes=await response.body();assert.equal(hash(bytes),requested.split('/').pop().split('.')[0]);
   await r.fulfill({body:bytes,contentType:response.headers()['content-type']});
  });
  await editor.route('**/api/v1/media/'+String(item.id),r=>r.fulfill({json:item}));
  const publicResponse=await visitor.request.get(publicOrigin+'/');assert.equal((await publicResponse.body()).toString(),publicHtml);
  const css=await visitor.request.get(publicOrigin+context.stylesheet.path);assert.equal(hash(await css.body()),context.stylesheet.sha256);
  await editor.goto(editorOrigin+'/?mode=actualPress&media=1');
  const frame=editor.frameLocator('iframe[name=editor-canvas]');await editor.getByRole('button',{name:'Show Site Context',exact:true}).click();await frame.locator('header[data-kern-protected]').waitFor();
  assert.equal(await editor.locator('#canonical').inputValue(),body);
  assert.ok(await frame.locator('style').evaluateAll((els,source)=>els.some(e=>e.textContent.includes(source)),context.stylesheet.bytes));
  for(const width of [1440,1280,768,390,320]){
   let outer=width+34;for(let attempt=0;attempt<4;attempt++){await editor.setViewportSize({width:outer,height:1000});const inner=await editor.locator('iframe[name=editor-canvas]').evaluate(i=>i.contentWindow.innerWidth);if(inner===width)break;outer+=width-inner;}
   assert.equal(await editor.locator('iframe[name=editor-canvas]').evaluate(i=>i.contentWindow.innerWidth),width);
   await visitor.setViewportSize({width,height:1000});await visitor.goto(publicOrigin+'/');assert.equal(await visitor.evaluate(()=>innerWidth),width);
   for(const view of [frame,visitor])await view.locator('figure img').evaluateAll(es=>Promise.all(es.map(i=>i.decode())));
   for(const selector of ['figure.wp-block-image img','figure.wp-block-image','figcaption.wp-element-caption']){
    const a=await frame.locator(selector).evaluateAll(measureAll);
    const b=await visitor.locator(selector).evaluateAll(measureAll);
    assert.ok(a.length&&a.length===b.length,selector);
    a.forEach((value,i)=>{for(const [k,v] of Object.entries(value)){if(typeof v==='number')assert.ok(Math.abs(v-b[i][k])<=1,selector+' '+width+' '+k);else assert.equal(v,b[i][k],selector+' '+width+' '+k);comparisons++}});
   }
   const sources=await visitor.locator('figure img').evaluateAll(es=>es.map(e=>new URL(e.currentSrc).pathname));assert.ok(sources.every(s=>approvedPaths.has(s)));
   assert.equal(await frame.locator('figure.wp-block-image .components-drop-zone').count(),0);
   console.log('PASS matched actual '+width+'px native/public image, figure and caption geometry/styles');
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({comparisons,viewports:5,actualPublicStatic:true,mockMediaAPI:true,contextCssSha256:context.stylesheet.sha256}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
