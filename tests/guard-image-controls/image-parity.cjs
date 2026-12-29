'use strict';
// Actual native Image editor/public parity. Both pages are real application /
// static-origin pages with the same saved, published revision; no mock API.
const assert=require('node:assert/strict');
const {matchViewport,assertFrozenStyles,verifyProtected}=require('../guard-phase2b/canvas-parity.cjs');
const imageStyles=['aspectRatio','objectFit','objectPosition','width','height','maxWidth','maxHeight','display','marginTop','marginBottom','marginLeft','marginRight'];
const captionStyles=['fontSize','fontFamily','fontWeight','lineHeight','color','textAlign','display','marginTop','marginBottom','paddingTop','paddingBottom'];
const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}};
const normalized=s=>(s||'').replace(/\s+/g,' ').trim();
async function probe(locator){
  return locator.evaluate(async (root,{imageStyles,captionStyles})=>{
    const img=root.querySelector('img');if(!img)throw Error('Actual authored image missing');
    await img.decode();await root.ownerDocument.fonts.ready;
    await new Promise(r=>root.ownerDocument.defaultView.requestAnimationFrame(()=>root.ownerDocument.defaultView.requestAnimationFrame(r)));
    const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}};
    const style=(e,keys)=>{const s=getComputedStyle(e);return Object.fromEntries(keys.map(k=>[k,s[k]]));};
    const cap=root.querySelector('figcaption');
    return {figure:rect(root),image:rect(img),imageStyle:style(img,imageStyles),src:img.getAttribute('src'),currentSrc:img.currentSrc,alt:img.getAttribute('alt'),natural:[img.naturalWidth,img.naturalHeight],
      caption:cap?{rect:rect(cap),style:style(cap,captionStyles),text:cap.textContent}:null};
  },{imageStyles,captionStyles});
}
function same(a,b,label,tolerance=1){assert.ok(Math.abs(a-b)<=tolerance,`${label}: editor ${a} vs public ${b}`);}
function clean(s){return new URL(s).pathname;}
async function compareImageControls({editorPage,publicPage,visitorContext,pub,context,asset,uses,onPass=()=>{},viewports=[1440,1280,768,390,320]}){
  const frame=editorPage.frameLocator('iframe[name=editor-canvas]');
  await frame.locator('header[data-kern-protected]').waitFor({timeout:60000});
  await publicPage.locator('header.kern-site-header').waitFor({timeout:60000});
  await assertFrozenStyles(context,publicPage,visitorContext,pub);
  await verifyProtected(editorPage);
  const editor=frame.locator('main.kern-content figure.wp-block-image'),live=publicPage.locator('main.kern-content figure.wp-block-image');
  assert.equal(await editor.count(),uses.length);assert.equal(await live.count(),uses.length);
  const authorized=new Set([asset.src,...asset.renditions.map(r=>r.path)]);
  const receipts=[];
  for(const target of viewports){
    const viewport=await matchViewport(editorPage,publicPage,target);assert.equal(viewport.editorPageOverflow,false,`${target}px editor shell overflow`);
    assert(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${target}px public overflow`);
    const record={viewport,uses:[]};
    for(let i=0;i<uses.length;i++){
      const expected=uses[i],a=await probe(editor.nth(i)),b=await probe(live.nth(i));
      assert.equal(a.src,b.src);assert.equal(a.src,asset.src);
      assert(authorized.has(clean(a.currentSrc))&&authorized.has(clean(b.currentSrc)),'only approved selected rendition bytes');
      assert(a.natural[0]>0&&a.natural[1]>0&&b.natural[0]>0&&b.natural[1]>0,'actual pixels loaded both origins');
      // Responsive srcset may choose a different real rendition. Compare
      // computed visual box and aspect/focal fit, not equal natural resolution.
      assert.deepEqual(a.imageStyle,b.imageStyle,`${target}px managed image ${i} computed presentation`);
      for(const key of ['x','w','h'])same(a.image[key],b.image[key],`${target}px image ${i} ${key}`);
      same(a.image.y-a.figure.y,b.image.y-b.figure.y,`${target}px image ${i} offset within figure`);
      // Native appender/toolbar may sit outside authored figure. Compare
      // figure x/width and caption offset, never mask image box differences.
      for(const key of ['x','w'])same(a.figure[key],b.figure[key],`${target}px figure ${i} ${key}`);
      assert(a.image.x>=-1&&a.image.x+a.image.w<=viewport.actual+1,`${target}px authored image escapes viewport`);
      for(const [key,value] of Object.entries(expected.styles||{}))assert.equal(b.imageStyle[key],value,`${target}px exact user-selected ${key}`);
      assert.equal(b.alt,expected.alt,'public exact per-use alt');
      if(expected.caption){
        assert(a.caption&&b.caption,'native and public figcaption required');
        assert.equal(normalized(a.caption.text),expected.caption);assert.equal(normalized(b.caption.text),expected.caption);
        assert.deepEqual(a.caption.style,b.caption.style,`${target}px caption computed presentation`);
        for(const key of ['x','w','h'])same(a.caption.rect[key],b.caption.rect[key],`${target}px caption ${key}`);
        same(a.caption.rect.y-(a.image.y+a.image.h),b.caption.rect.y-(b.image.y+b.image.h),`${target}px authored caption gap`);
      }else assert(!b.caption,'unselected caption never introduced to public output');
      record.uses.push({a,b});
    }
    receipts.push(record);onPass(`actual ${target}px managed image fit/geometry/selected rendition/caption parity`,true);
  }
  return receipts;
}
module.exports={compareImageControls};
