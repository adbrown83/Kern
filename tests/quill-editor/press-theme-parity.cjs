#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash,'Disposable loopback only');
const props=['display','flexDirection','flexWrap','flexBasis','flexGrow','gap','alignItems','justifyContent','marginTop','marginBottom','marginLeft','marginRight','paddingTop','paddingBottom','paddingLeft','paddingRight','fontFamily','fontSize','fontWeight','lineHeight','color','backgroundColor','borderLeftWidth','borderTopWidth','borderRadius','maxWidth','width','height','listStyleType'];
const selectors={
 columns:'.wp-block-columns',column:'.wp-block-column',buttons:'.wp-block-buttons',button:'.wp-block-button__link',
 list:'.wp-block-list',quote:'.wp-block-quote',spacer:'.wp-block-spacer',separator:'.wp-block-separator',image:'.wp-block-image img',
 figure:'.wp-block-image',heading:'main h2',paragraph:'main p:not(.kern-field)',main:'main.kern-content',header:'header.kern-content',
 nav:'header nav ul',footer:'footer.kern-content',
};
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const metrics=(el,props)=>{const s=getComputedStyle(el);return Object.fromEntries(props.map(k=>[k,s[k]]))};
const geometry=el=>{const main=el.ownerDocument.querySelector('main.kern-content').getBoundingClientRect();const r=el.getBoundingClientRect();return {x:r.x-main.x,y:r.y-main.y,width:r.width,height:r.height}};
const columns=el=>Array.from(el.children).filter(c=>c.classList.contains('wp-block-column')).map(c=>{const r=c.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width}});
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.QUILL_CHROMIUM_PATH?{executablePath:process.env.QUILL_CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
 let comparisons=0;
 try{
 for(const variant of ['current','variant','custom']){
   const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'dist/press-theme',variant,'context.json'),'utf8'));
   assert.equal(hash(manifest.stylesheet.bytes),manifest.stylesheet.sha256);
   const ctx=await browser.newContext({viewport:{width:1480,height:1000}});
   await ctx.addInitScript(context=>window.__quillPressContext=context,manifest);
   const editor=await ctx.newPage(),visitor=await ctx.newPage();const errors=[],external=[];
   for(const p of [editor,visitor]){
     p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{const u=new URL(r.url());if(u.origin!==origin.origin&&!['blob:','data:','about:'].includes(u.protocol))external.push(r.url());if(/\/wp(?:-json|-admin|\/v2)\//.test(u.pathname))external.push(u.pathname)});
   }
   await ctx.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===origin.origin||['blob:','data:','about:'].includes(u.protocol))await route.continue();else await route.abort()});
   await editor.goto(origin.origin+'/?mode=actualPress'+(process.env.QUILL_MANAGED_MEDIA==='1'?'&media=1':''),{waitUntil:'networkidle'});
   const canvas=editor.frameLocator('iframe[name=editor-canvas]');
   await editor.getByRole('button',{name:'Show Site Context',exact:true}).click();
   await canvas.locator('header[data-kern-protected]').waitFor();
   assert.match(await editor.locator('#harness-status').innerText(),/Editor ready \/ Valid \/ Clean/);
   const canonical=await editor.locator('#canonical').inputValue();
   assert.equal(canonical,fs.readFileSync(path.join(__dirname,'../../contracts/fixtures/kern-phase2a.html'),'utf8'));
   for(const width of [1440,1280,768,390,320]){
     let outer=width+34;
     for(let attempt=0;attempt<3;attempt++){
       await editor.setViewportSize({width:outer,height:1000});
       const inner=await editor.locator('iframe[name=editor-canvas]').evaluate(e=>e.contentWindow.innerWidth);
       if(inner===width)break;outer+=width-inner;
     }
     assert.equal(await editor.locator('iframe[name=editor-canvas]').evaluate(e=>e.contentWindow.innerWidth),width,'exact matched iframe width');
     await visitor.setViewportSize({width,height:1000});
     const response=await visitor.goto(origin.origin+'/press-theme/'+variant+'/public.html',{waitUntil:'networkidle'});
     assert.equal(response.status(),200);
     assert.equal(await visitor.evaluate(()=>window.innerWidth),width);
     const stylesheet=await visitor.locator('link[rel=stylesheet]').getAttribute('href');assert.equal(stylesheet,manifest.stylesheet.path);
     const cssResponse=await visitor.request.get(origin.origin+stylesheet);assert.equal(hash(await cssResponse.body()),manifest.stylesheet.sha256);
     assert.equal(await canvas.locator('main h1[data-kern-protected]').innerText(),await visitor.locator('main h1').innerText());
     assert.equal(await canvas.locator('main time').innerText(),await visitor.locator('main time').innerText());
     if(variant==='custom'){
       const fields=await canvas.locator('main p.kern-field[data-kern-protected]').allInnerTexts();
       assert.deepEqual(fields,['R&D <sample>','2026-12-29'],'String safely escaped, date rendered, absent optional field omitted.');
       assert.deepEqual(fields,await visitor.locator('main p.kern-field').allInnerTexts());
       assert.equal(await canvas.locator('main time').getAttribute('datetime'),'2026-12-29');
       assert.equal(await editor.locator('#context-validity').innerText(),'Context verified');
     }
     assert.equal(await canvas.locator('header[data-kern-protected]').innerText(),await visitor.locator('header').innerText());
     assert.equal(await canvas.locator('footer[data-kern-protected]').innerText(),await visitor.locator('footer').innerText());
     for(const [name,sel] of Object.entries(selectors)){
       const edited=canvas.locator(sel).first(),published=visitor.locator(sel).first();
       assert.deepEqual(await edited.evaluate(metrics,props),await published.evaluate(metrics,props),variant+' '+width+' '+name+' styles');
       const a=await edited.evaluate(geometry),b=await published.evaluate(geometry);
       for(const k of ['x','y','width','height'])assert.ok(Math.abs(a[k]-b[k])<=2,variant+' '+width+' '+name+' '+k+': '+a[k]+' vs '+b[k]);
       comparisons+=props.length+4;
     }
     for(const scope of [canvas,visitor]){
       const c=await scope.locator('.wp-block-columns').first().evaluate(columns);assert.equal(c.length,2);
       if(width>781){assert.ok(c[1].x>c[0].x+c[0].width-1&&Math.abs(c[0].y-c[1].y)<2);assert.ok(Math.abs(c[0].width-c[1].width)<=1)}
       else{assert.ok(c[1].y>c[0].y&&Math.abs(c[0].x-c[1].x)<2);assert.ok(Math.abs(c[0].width-c[1].width)<=1)}
       assert.ok(await scope.locator('.wp-block-image img').first().evaluate(i=>i.complete&&i.naturalWidth===64&&i.naturalHeight===64));
       assert.equal(await scope.locator('.wp-block-spacer').first().evaluate(e=>e.getBoundingClientRect().height),48);
       assert.ok(await scope.locator('main.kern-content').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'no content horizontal overflow');
     }
     console.log('PASS',variant,width,'actual 13 stock blocks, shared layout and protected bindings, exact CSS hash, computed styles/geometry, intended responsive columns and image/spacer size');
   }
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   await ctx.close();
 }
 console.log('PASS',comparisons,'computed style/geometry comparisons, three actual PHP-generated approved theme variants including generic developer type, five matched viewport widths each; isolated same editor/mock storage and pure renderer, not integrated publish.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
