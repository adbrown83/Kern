'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5198');assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password);
const pair=process.env.QUILL_PARAGRAPH_PARITY_ROOT;assert.ok(pair,'Provide the actual native PHP paired Paragraph context/public directory.');
const read=(p)=>fs.readFileSync(path.join(pair,p),'utf8'),body=read('body.html'),hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const measure=els=>els.map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect(),a=e.closest('main').getBoundingClientRect();return {color:s.color,bg:s.backgroundColor,font:s.fontFamily,size:s.fontSize,line:s.lineHeight,mt:s.marginTop,mr:s.marginRight,mb:s.marginBottom,ml:s.marginLeft,pt:s.paddingTop,pr:s.paddingRight,pb:s.paddingBottom,pl:s.paddingLeft,x:r.x-a.x,y:r.y-a.y,w:r.width,h:r.height}});
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});try{
 let comparisons=0;
 for(const theme of ['starter','variant']){
 const context=JSON.parse(read(theme+'/context.json')),html=read(theme+'/public.html'),record=context.block_styles['paragraph-design'];assert.equal(hash(record.bytes),record.sha256);assert.equal(hash(context.stylesheet.bytes),context.stylesheet.sha256);
 const ctx=await browser.newContext({viewport:{width:1474,height:1000}});await ctx.addInitScript(({context,body})=>{window.__quillPressContext=context;localStorage.setItem('quill-phase2-fixture:actualPress',body)},{context,body});
 const editor=await ctx.newPage(),visitor=await ctx.newPage(),errors=[];editor.on('pageerror',e=>errors.push(String(e)));
 await ctx.route(origin.origin+'/paragraph-public',r=>r.fulfill({contentType:'text/html',body:html}));
 for(const s of [record,context.stylesheet])await ctx.route(origin.origin+s.path,r=>r.fulfill({contentType:'text/css',body:s.bytes}));
 await editor.goto(origin.origin+'/?mode=actualPress&paragraphDesign=1&media=1');
 // Native-generated corpus is accepted only within the supported product scope.
 const positive=new Set(['allStyles','backgroundBackground','backgroundText','base','bothColors','linkedMargin','linkedPadding','native-controls-edited','native-controls-reset','originalColors','partialMargin','partialPadding','reset','siblings','styleBoth','textBackground','textDefault','zeroString','dropCapFalse','richText','defaultTextOtherBackground','defaultTextMargin','defaultTextPadding','defaultTextZero','defaultTextBackgroundMargin','defaultTextOtherBackgroundPadding','defaultTextBackgroundZero','nativeSecondCombined']);
 const dir=path.resolve(__dirname,'../../contracts/fixtures/paragraph-style-exploration');
 for(const name of fs.readdirSync(dir)){
  const source=fs.readFileSync(path.join(dir,name),'utf8');
  const checked=await editor.evaluate(source=>window.quillAcceptance.inspectContract(source,{mode:'content',managedMedia:true,paragraphDesign:true}),source);
  assert.equal(checked.isValid,positive.has(name.replace('.html','')),name+' '+checked.issue);
  if(checked.isValid)assert.equal(checked.serialized,source);
 }
 // Canonical collision classes differ only when actual supported spacing is present.
 const combined=fs.readFileSync(path.join(dir,'nativeSecondCombined.html'),'utf8');
 const wrongCombined=combined.replace('has-text-color has-background-background-color has-background','has-text-color has-background-background-color has-text-color has-background');
 const colorsOnly=fs.readFileSync(path.join(dir,'originalColors.html'),'utf8');
 const wrongColorsOnly=colorsOnly.replace('has-background-background-color has-text-color has-background','has-background-background-color has-background');
 for(const forged of [wrongCombined,wrongColorsOnly]){
  const checked=await editor.evaluate(source=>window.quillAcceptance.inspectContract(source,{mode:'content',managedMedia:true,paragraphDesign:true}),forged);
  assert.equal(checked.isValid,false,'Noncanonical duplicate marker shape must not be silently normalized');
 }
 const frame=editor.frameLocator('iframe[name=editor-canvas]');
 await editor.locator('#context-validity').filter({hasText:'Context verified'}).waitFor({timeout:10000});
 await editor.getByRole('button',{name:'Show Site Context',exact:true}).click();
 for(const width of [1440,1280,768,390,320]){
  let outer=width+34;for(let a=0;a<4;a++){await editor.setViewportSize({width:outer,height:1000});const inner=await editor.locator('iframe[name=editor-canvas]').evaluate(i=>i.contentWindow.innerWidth);if(inner===width)break;outer+=width-inner;}
  assert.equal(await editor.locator('iframe[name=editor-canvas]').evaluate(i=>i.contentWindow.innerWidth),width);
  await visitor.setViewportSize({width,height:1000});await visitor.goto(origin.origin+'/paragraph-public');await visitor.evaluate(()=>document.fonts.ready);
  const a=await frame.locator('main p:not(.kern-field)').evaluateAll(measure),b=await visitor.locator('main p:not(.kern-field)').evaluateAll(measure);
  assert.equal(a.length,b.length);assert.ok(a.length>=10);
  a.forEach((v,i)=>{for(const [k,n] of Object.entries(v)){if(typeof n==='number')assert.ok(Math.abs(n-b[i][k])<=1,theme+' '+width+' paragraph '+i+' '+k+' '+n+' vs '+b[i][k]);else assert.equal(n,b[i][k],theme+' '+width+' paragraph '+i+' '+k);comparisons++}});
  console.log('PASS paired exact '+theme+' '+width+'px native/public style and geometry');
 }
 // Actual selected Paragraph GUI. Reset removes overrides without mutating siblings.
 await editor.setViewportSize({width:1474,height:1000});
 const first=frame.locator('main p[data-type="core/paragraph"]').first();await first.click();await editor.getByRole('tab',{name:'Styles',exact:true}).click();const panel=editor.getByRole('tabpanel',{name:'Styles'});
 await panel.getByRole('button',{name:'Reset style overrides',exact:true}).click();
 const reset=await editor.locator('#canonical').inputValue();assert.ok(reset.startsWith('<!-- wp:paragraph -->'));assert.equal(reset.slice(reset.indexOf('<!-- /wp:paragraph -->')+22),body.slice(body.indexOf('<!-- /wp:paragraph -->')+22));
 await panel.getByRole('group',{name:'Text color',exact:true}).getByRole('option',{name:'Background',exact:true}).click();
 await panel.getByRole('group',{name:'Background color',exact:true}).getByRole('option',{name:'Text',exact:true}).click();
 const slider=panel.getByRole('slider',{name:'Top margin',exact:true});await slider.focus();await editor.keyboard.press('ArrowRight');await editor.keyboard.press('Home');
 const changed=await editor.locator('#canonical').inputValue();assert.match(changed,/"margin":\{"top":"0"\}/);
 await editor.getByRole('button',{name:'Save fixture',exact:true}).click();await editor.getByRole('button',{name:'Reopen saved',exact:true}).click();await editor.locator('#harness-status').filter({hasText:'Editor ready / Valid / Clean'}).waitFor();assert.equal(await editor.locator('#canonical').inputValue(),changed);
 assert.deepEqual(errors,[]);await ctx.close();
 // Exact saved styled body must remain untouched when the required frozen style or palette is malformed.
 for(const bad of [{...context,block_styles:undefined},{...context,block_styles:{'paragraph-design':{...record,sha256:'0'.repeat(64)}}},{...context,style_tokens:{...context.style_tokens,palette:context.style_tokens.palette.map((v,i)=>i===0?{...v,color:'#000001'}:v)}}]){
  const badCtx=await browser.newContext();await badCtx.addInitScript(({bad,body})=>{window.__quillPressContext=bad;localStorage.setItem('quill-phase2-fixture:actualPress',body)},{bad,body});
  const p=await badCtx.newPage();await p.goto(origin.origin+'/?mode=actualPress&paragraphDesign=1&media=1');await p.locator('#harness-status').filter({hasText:'Editor ready / Valid / Clean'}).waitFor();await p.getByText('The approved block styles or theme presets could not be verified.',{exact:false}).waitFor();
  assert.equal(await p.locator('#canonical').inputValue(),body);assert.ok(await p.getByRole('button',{name:'Mock publish affordance'}).isDisabled());await badCtx.close();
 }
 console.log('PASS '+theme+' actual native palette, None zero, independent reset/save/reopen');
 }
 console.log(JSON.stringify({comparisons,matchedViewports:10,pairedNativePhpArtifact:true,mockStorage:true}));
 }finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
