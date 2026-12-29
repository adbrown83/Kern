#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const {editorOrigin,publicOrigin,body,context,publicHtml,map,routeMedia,hash}=require('./gallery-test-fixture.cjs');
const measureAll=els=>els.map(x=>{
 const r=x.getBoundingClientRect(),s=getComputedStyle(x),g=x.closest('figure.wp-block-gallery'),anchor=g===x?x.closest('main.kern-content'):g,ref=anchor?.getBoundingClientRect();
 return {w:r.width,h:r.height,x:r.x-(ref?.x??0),y:r.y-(ref?.y??0),
  display:s.display,grid:s.gridTemplateColumns,gap:s.gap,mt:s.marginTop,mb:s.marginBottom,
  aspect:s.aspectRatio,fit:s.objectFit,pos:s.objectPosition,font:s.fontSize,line:s.lineHeight};
});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 let comparisons=0;
 try{
  const block=context.block_styles.gallery;
  assert.equal(block.version,1);assert.equal(hash(block.bytes),block.sha256);assert.equal(hash(context.stylesheet.bytes),context.stylesheet.sha256);
  const ctx=await browser.newContext({viewport:{width:1474,height:1000}});
  await ctx.addInitScript(({context,body})=>{window.__quillPressContext=context;localStorage.setItem('quill-phase2-fixture:actualPress',body)},{context,body});
  const editor=await ctx.newPage(),visitor=await ctx.newPage(),errors=[],unexpected=[];
  for(const p of [editor,visitor]){p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{const u=new URL(r.url());if(![editorOrigin,publicOrigin].includes(u.origin)&&!['data:','blob:','about:'].includes(u.protocol)||/\/wp(?:-json|-admin|\/v2)\/|kern-attachment-read/.test(u.pathname))unexpected.push(u.href)})}
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return [editorOrigin,publicOrigin].includes(u.origin)||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()});await routeMedia(editor,ctx);
  const publicResponse=await visitor.request.get(publicOrigin+'/');assert.equal((await publicResponse.body()).toString(),publicHtml);
  for(const sheet of [block,context.stylesheet]){
   const r=await visitor.request.get(publicOrigin+sheet.path);assert.equal(r.status(),200);assert.equal(hash(await r.body()),sheet.sha256);
  }
  await editor.goto(editorOrigin+'/?mode=actualPress&media=1');const frame=editor.frameLocator('iframe[name=editor-canvas]');
  await editor.locator('#context-validity').filter({hasText:'Context verified'}).waitFor({timeout:10000});
  assert.equal(await frame.locator('[data-kern-protected]').count(),0);
  await editor.getByRole('button',{name:'Show Site Context',exact:true}).click();
  await frame.locator('header[data-kern-protected]').waitFor();
  assert.equal(await editor.locator('#canonical').inputValue(),body);
  for(const sheet of [block,context.stylesheet])assert.ok(await frame.locator('style').evaluateAll((els,source)=>els.some(e=>e.textContent.includes(source)),sheet.bytes));
  for(const width of [1440,1280,768,390,320]){
   let outer=width+34;for(let a=0;a<4;a++){await editor.setViewportSize({width:outer,height:1000});const inner=await editor.locator('iframe[name=editor-canvas]').evaluate(i=>i.contentWindow.innerWidth);if(inner===width)break;outer+=width-inner;}
   assert.equal(await editor.locator('iframe[name=editor-canvas]').evaluate(i=>i.contentWindow.innerWidth),width);
   await visitor.setViewportSize({width,height:1000});await visitor.goto(publicOrigin+'/');assert.equal(await visitor.evaluate(()=>innerWidth),width);
   for(const view of [frame,visitor])await view.locator('figure.wp-block-gallery img').evaluateAll(es=>Promise.all(es.map(i=>i.decode())));
   for(const [selector,count] of [['figure.wp-block-gallery',3],['figure.wp-block-gallery > figure.wp-block-image',8],['figure.wp-block-gallery img',8],['figure.wp-block-gallery figcaption',5]]){
    const a=await frame.locator(selector).evaluateAll(measureAll),b=await visitor.locator(selector).evaluateAll(measureAll);
    assert.equal(a.length,count);assert.equal(b.length,count);
    a.forEach((v,i)=>{for(const [k,n] of Object.entries(v)){if(typeof n==='number')assert.ok(Math.abs(n-b[i][k])<=1,width+' '+selector+' '+i+' '+k+' '+n+' vs '+b[i][k]);else assert.equal(n,b[i][k],width+' '+selector+' '+i+' '+k);comparisons++}});
   }
   const canonicalPaths=await frame.locator('figure.wp-block-gallery img').evaluateAll(es=>es.map(e=>e.getAttribute('src')));
   const publicPaths=await visitor.locator('figure.wp-block-gallery img').evaluateAll(es=>es.map(e=>({src:e.getAttribute('src'),current:new URL(e.currentSrc).pathname,alt:e.getAttribute('alt'),role:e.getAttribute('role')})));
   assert.deepEqual(publicPaths.map(x=>x.src),canonicalPaths);assert.ok(publicPaths.every(x=>Object.hasOwn(map,x.current)));
   assert.ok(publicPaths.some(x=>x.role==='none'&&x.alt===''));
   assert.deepEqual(await frame.locator('figure.wp-block-gallery figcaption').allTextContents(),await visitor.locator('figure.wp-block-gallery figcaption').allTextContents());
   console.log('PASS actual '+width+'px native/public Gallery, child, image and caption parity, order and approved rendition paths');
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  // Explicit saved-source context tamper and missing record must fail closed.
  for(const invalid of [{...context,block_styles:undefined},{...context,block_styles:{gallery:{...block,sha256:'0'.repeat(64)}}}]){
   const badCtx=await browser.newContext();await badCtx.addInitScript(({invalid,body})=>{window.__quillPressContext=invalid;localStorage.setItem('quill-phase2-fixture:actualPress',body)},{invalid,body});
   const bad=await badCtx.newPage();await routeMedia(bad,badCtx);await bad.goto(editorOrigin+'/?mode=actualPress&media=1');await bad.locator('text=The approved Gallery stylesheet could not be verified.').waitFor();
   assert.equal(await bad.locator('#canonical').inputValue(),body);assert.ok(await bad.getByRole('button',{name:'Mock publish affordance'}).isDisabled());await badCtx.close();
  }
  console.log(JSON.stringify({comparisons,matchedViewports:5,actualPublicStatic:true,blockStyleSha256:block.sha256,savedMissingOrTamperedStyleRejected:true,mockEditorMediaAPI:true}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
