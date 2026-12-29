'use strict';
/** Actual editor/static parity helper. Requires real browser pages, not mock
 * HTML. Match actual iframe inner viewport; screenshots optional private. */
const assert=require('node:assert/strict');
const path=require('node:path');const fs=require('node:fs');const {createHash}=require('node:crypto');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const normalized=s=>(s??'').replace(/\s+/g,' ').trim();
const innerSelector='iframe[name=editor-canvas]';
const cssNames=['fontFamily','fontSize','fontWeight','lineHeight','color','backgroundColor','maxWidth','paddingTop','paddingRight','paddingBottom','paddingLeft','gap','rowGap','columnGap','display'];
const textStyles=['fontFamily','fontSize','fontWeight','lineHeight','color','backgroundColor','maxWidth','marginTop','marginBottom','paddingTop','paddingBottom'];
const regionStyles=['fontFamily','fontSize','fontWeight','lineHeight','color','backgroundColor','maxWidth','paddingTop','paddingRight','paddingBottom','paddingLeft','gap','rowGap','columnGap','display'];
async function measure(locator,keys){
  return locator.evaluate((el,styles)=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {style:Object.fromEntries(styles.map(k=>[k,s[k]])),rect:{x:r.x,y:r.y,w:r.width,h:r.height},text:el.textContent,clientWidth:document.documentElement.clientWidth,viewport:innerWidth,...(el instanceof HTMLImageElement?{naturalWidth:el.naturalWidth,naturalHeight:el.naturalHeight,src:el.getAttribute('src'),alt:el.alt}: {})}},keys);
}
function closeRect(actual,expected,keys,label,tolerance=1){for(const k of keys)assert.ok(Math.abs(actual.rect[k]-expected.rect[k])<=tolerance,`${label} geometry ${k}: editor ${actual.rect[k]} vs public ${expected.rect[k]}`)}
function styles(actual,expected,label){assert.deepEqual(actual.style,expected.style,label+' computed presentation');}
async function settle(locator){await locator.evaluate(async el=>{await (el.ownerDocument.fonts?.ready??Promise.resolve());await new Promise(r=>el.ownerDocument.defaultView.requestAnimationFrame(()=>el.ownerDocument.defaultView.requestAnimationFrame(r)));});}
async function matchViewport(editorPage,publicPage,target,height=900){
  const frame=editorPage.frameLocator(innerSelector);let outer=target;let actual=0;
  for(let i=0;i<7;i++){
    await editorPage.setViewportSize({width:outer,height});await settle(frame.locator('main.kern-content'));
    actual=await editorPage.locator(innerSelector).evaluate(e=>e.contentWindow.innerWidth);
    if(Math.abs(actual-target)<=1)break;
    const next=outer+target-actual;
    if(next<320||next>2600||next===outer)break;outer=next;
  }
  assert.ok(Math.abs(actual-target)<=1,`Cannot demonstrate actual native canvas at ${target}px; observed ${actual}px. Separate preview is not a substitute.`);
  await publicPage.setViewportSize({width:actual,height});await settle(publicPage.locator('main.kern-content'));
  assert.equal(await publicPage.evaluate(()=>innerWidth),actual,'matched actual page/iframe CSS viewport');
  return {target,outer,actual,editorPageOverflow:await editorPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth)};
}
function captureDir(value){if(!value)return null;const d=path.resolve(value);assert(fs.statSync(d).isDirectory(),'explicit existing disposable screenshot directory required');return d;}
async function screenshots(dir,editorPage,publicPage,tag){if(!dir)return;for(const [page,role] of [[editorPage,'editor'],[publicPage,'public']]){const f=path.join(dir,`kern-b1-${tag}-${role}.png`);assert(!fs.existsSync(f),'refuse overwrite of existing screenshot');await page.screenshot({path:f,animations:'disabled'});}}

async function assertFrozenStyles(context,publicPage,visitorContext,pub){
  assert(context&&context.stylesheet&&typeof context.stylesheet.bytes==='string');const expected=context.stylesheet.sha256;
  assert.match(expected,/^[a-f0-9]{64}$/);assert.equal(sha(Buffer.from(context.stylesheet.bytes)),expected,'exact authenticated context stylesheet bytes');
  assert.equal(context.stylesheet.path,`/assets/theme-${expected}.css`);
  const link=await publicPage.locator(`link[rel=stylesheet][href="${context.stylesheet.path}"]`).count();assert.equal(link,1,'static exact frozen stylesheet link');
  const response=await visitorContext.request.get(pub+context.stylesheet.path,{maxRedirects:0});assert.equal(response.status(),200);assert.equal(sha(await response.body()),expected,'actual static frozen stylesheet hash');
}

async function verifyProtected(editorPage){
  const frame=editorPage.frameLocator(innerSelector);const regions=frame.locator('[data-kern-protected]');assert(await regions.count()>=2,'visible protected layout context required in actual native editor');
  assert(await regions.evaluateAll(els=>els.every(e=>e.inert&&e.getAttribute('contenteditable')==='false'&&!e.querySelector('[contenteditable=true]')&&!e.querySelector('[data-type]'))),'each protected region inert, not a canonical Gutenberg block');
  assert.equal(await frame.locator('header[data-kern-protected=header_html]').count(),1);assert.equal(await frame.locator('footer[data-kern-protected=footer_html]').count(),1);
  const headerLink=frame.locator('header[data-kern-protected] a').first();if(await headerLink.count()){
    assert.equal(await headerLink.getAttribute('tabindex'),'-1');const url=editorPage.url();await headerLink.scrollIntoViewIfNeeded();const box=await headerLink.boundingBox();assert(box,'visible real protected header link');
    // Physical pointer over locked header, not a synthetic element click.
    await editorPage.mouse.click(box.x+box.width/2,box.y+box.height/2);assert.equal(editorPage.url(),url,'protected header cannot navigate admin away');
    assert(await frame.locator('header[data-kern-protected]').evaluate(e=>!e.contains(e.ownerDocument.activeElement)),'protected region did not capture editable focus');
    await editorPage.keyboard.press('Tab');assert(await regions.evaluateAll(els=>els.every(e=>!e.contains(e.ownerDocument.activeElement))),'keyboard navigation never focuses protected region');
  }
}

/** compare real native block rendering and public static output for one exact
 * published revision. `selectors` must identify actual matching authored text,
 * not merely shell placeholders. `geometry` includes x/width/height for leaf
 * blocks (main height may include native editor-only appender controls). */
async function compareCanvas({editorPage,publicPage,visitorContext,pub,context,viewports=[1440,1280,768,390],selectors,screenshotDir,tag='service',onPass=()=>{}}){
  const frame=editorPage.frameLocator(innerSelector);const shots=captureDir(screenshotDir);
  await frame.locator('header[data-kern-protected]').waitFor({timeout:60000});await publicPage.locator('header.kern-site-header').waitFor({timeout:60000});
  await assertFrozenStyles(context,publicPage,visitorContext,pub);
  // The actual editor iframe receives the context CSS in its native BlockCanvas.
  assert(await frame.locator('style').evaluateAll((els,css)=>els.some(el=>el.textContent.includes(css)),context.stylesheet.bytes),'actual native editor iframe loaded approved exact theme CSS bytes');
  await verifyProtected(editorPage);onPass('frozen theme stylesheet hash and protected native editor regions');
  const out=[];
  for(const target of viewports){
    const viewport=await matchViewport(editorPage,publicPage,target);assert.equal(viewport.editorPageOverflow,false,`${target}px actual Studio shell horizontal overflow`);const result={...viewport,metrics:{}};
    const pairs=[
      {name:'header',a:'header[data-kern-protected=header_html]',b:'header.kern-site-header',styles:regionStyles,geometry:['x','w','h'],compareText:true},
      {name:'main',a:'main.kern-content',b:'main.kern-content',styles:regionStyles,geometry:['x','w']},
      {name:'footer',a:'footer[data-kern-protected=footer_html]',b:'footer.kern-site-footer',styles:regionStyles,geometry:['x','w','h'],compareText:true},
      ...selectors.map(x=>({...x,styles:x.styles??textStyles,geometry:x.geometry??['x','w','h']}))
    ];
    for(const q of pairs){
      const a=frame.locator(q.a).first(),b=publicPage.locator(q.b).first();await a.waitFor({timeout:20000});await b.waitFor({timeout:20000});
      const am=await measure(a,q.styles),bm=await measure(b,q.styles);styles(am,bm,`${target}px ${q.name}`);closeRect(am,bm,q.geometry,`${target}px ${q.name}`);
      if(q.compareText)assert.equal(normalized(am.text),normalized(bm.text),`${q.name} exact rendered text`);
      if(q.image){assert(am.naturalWidth>0&&bm.naturalWidth>0,'actual image loads in both origins');assert.equal(am.src,bm.src);assert.equal(am.alt,bm.alt);assert.equal(am.naturalWidth,bm.naturalWidth);assert.equal(am.naturalHeight,bm.naturalHeight);}
      result.metrics[q.name]={editor:am,public:bm};
    }
    const navA=frame.locator('header nav ul').first(),navB=publicPage.locator('header nav ul').first();if(await navA.count()&&await navB.count())assert.equal(await navA.evaluate(e=>getComputedStyle(e).display),await navB.evaluate(e=>getComputedStyle(e).display),'same actual nav breakpoint');
    // Region spacing: compare header→main gap; footer absolute y can include
    // explicit native editor appender/chrome, never mask authored geometry.
    const hm=result.metrics.header,mm=result.metrics.main;
    const ga=mm.editor.rect.y-(hm.editor.rect.y+hm.editor.rect.h),gb=mm.public.rect.y-(hm.public.rect.y+hm.public.rect.h);assert.ok(Math.abs(ga-gb)<=1,`${target}px actual header/main gap ${ga} vs ${gb}`);
    result.footerGap={editor:result.metrics.footer.editor.rect.y-(mm.editor.rect.y+mm.editor.rect.h),public:result.metrics.footer.public.rect.y-(mm.public.rect.y+mm.public.rect.h)};
    assert.ok(Math.abs(result.footerGap.editor-result.footerGap.public)<=1,`${target}px actual main/footer gap differs`);
    await screenshots(shots,editorPage,publicPage,`${tag}-${target}`);out.push(result);onPass(`actual ${target}px native editing canvas/public stylesheet, landmark and authored geometry parity`);
  }
  return out;
}
module.exports={compareCanvas,verifyProtected,assertFrozenStyles,matchViewport,measure,cssNames,textStyles,regionStyles};
