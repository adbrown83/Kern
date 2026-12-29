'use strict';
// Compare the actual native Gallery canvas and an independently served
// selected public revision. No mocks, DOM style overrides, forced events,
// or preview substituted for the editor iframe.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const {matchViewport,assertFrozenStyles,verifyProtected}=require('../guard-phase2b/canvas-parity.cjs');
const galleryStyles=['display','flexDirection','flexWrap','alignItems','justifyContent','gap','columnGap','rowGap','gridTemplateColumns','gridAutoRows','maxWidth'];
const childStyles=['display','flexGrow','flexShrink','flexBasis','alignSelf','maxWidth'];
const imageStyles=['aspectRatio','objectFit','objectPosition','width','height','maxWidth','maxHeight','display'];
const captionStyles=['fontSize','fontFamily','fontWeight','lineHeight','color','textAlign','display','marginTop','marginBottom','paddingTop','paddingBottom'];
const clean=v=>(v||'').replace(/\s+/g,' ').trim();
const relative=(a,b)=>({x:a.x-b.x,y:a.y-b.y,w:a.w,h:a.h});
function close(a,b,label,tolerance=1){assert(Math.abs(a-b)<=tolerance,`${label}: editor ${a} vs public ${b}`);}
async function probe(loc){
  return loc.evaluate(async(root,{galleryStyles,childStyles,imageStyles,captionStyles})=>{
    const style=(e,names)=>{const s=getComputedStyle(e);return Object.fromEntries(names.map(k=>[k,s[k]]));};
    const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
    const figures=[...root.querySelectorAll('figure.wp-block-image')].filter(el=>el.closest('.wp-block-gallery')===root);
    const images=figures.map(e=>e.querySelector('img'));
    if(images.some(i=>!i))throw Error('Missing actual Gallery image');
    await Promise.all(images.map(i=>i.decode()));
    await root.ownerDocument.fonts.ready;
    await new Promise(r=>root.ownerDocument.defaultView.requestAnimationFrame(()=>root.ownerDocument.defaultView.requestAnimationFrame(r)));
    const caption=el=>el?{box:rect(el),style:style(el,captionStyles),text:el.textContent}:null;
    const ownCaption=[...root.querySelectorAll('figcaption')].find(el=>!el.closest('.wp-block-image')&&el.closest('.wp-block-gallery')===root);
    return {box:rect(root),style:style(root,galleryStyles),caption:caption(ownCaption),children:figures.map((f,i)=>{const img=images[i];return {box:rect(f),style:style(f,childStyles),image:rect(img),imageStyle:style(img,imageStyles),src:img.getAttribute('src'),currentSrc:img.currentSrc,alt:img.getAttribute('alt'),role:img.getAttribute('role'),natural:[img.naturalWidth,img.naturalHeight],caption:caption(f.querySelector('figcaption'))};})};
  },{galleryStyles,childStyles,imageStyles,captionStyles});
}
function captionParity(a,b,label,expected,baseA,baseB){
  if(expected==null){assert(!b,label+' unexpected public caption');return;}
  assert(a&&b,label+' actual caption missing');assert.equal(clean(a.text),expected);assert.equal(clean(b.text),expected);
  assert.deepEqual(a.style,b.style,label+' computed caption presentation');
  const ar=relative(a.box,baseA),br=relative(b.box,baseB);
  for(const k of ['x','y','w','h'])close(ar[k],br[k],label+' relative caption '+k);
}
async function compareGallery({editorPage,publicPage,visitorContext,pub,context,uses,caption=null,onPass=()=>{},viewports=[1440,1280,768,390,320]}){
  const frame=editorPage.frameLocator('iframe[name=editor-canvas]');
  await frame.locator('header[data-kern-protected]').waitFor({timeout:60000});
  await publicPage.locator('header.kern-site-header').waitFor({timeout:60000});
  await assertFrozenStyles(context,publicPage,visitorContext,pub);await verifyProtected(editorPage);
  const record=context.block_styles?.gallery;
  assert(record&&record.version===1&&/^[a-f0-9]{64}$/.test(record.sha256)&&record.path===`/assets/kern-gallery-${record.sha256}.css`&&sha(Buffer.from(record.bytes))===record.sha256,'verified exact Gallery stylesheet in actual selected context');
  const cssLink=publicPage.locator(`link[rel=stylesheet][href="${record.path}"]`);
  assert.equal(await cssLink.count(),1,'exact separate selected public Gallery stylesheet link');
  assert(await publicPage.locator('link[rel=stylesheet]').evaluateAll((els,p)=>els.findIndex(e=>e.getAttribute('href')===p)<els.findIndex(e=>e.getAttribute('href')?.startsWith('/assets/theme-')),record.path),'Gallery stylesheet precedes approved theme');
  const cssResponse=await visitorContext.request.get(pub+record.path,{maxRedirects:0});
  assert.equal(cssResponse.status(),200);assert.equal(sha(await cssResponse.body()),record.sha256);
  assert(await frame.locator('style').evaluateAll((els,css)=>els.some(el=>el.textContent.includes(css)),record.bytes),'actual native iframe contains same exact approved Gallery CSS bytes');
  onPass('actual selected Gallery stylesheet context/public/native exact hash and precedence',true);
  const aLoc=frame.locator('main.kern-content .wp-block-gallery'),bLoc=publicPage.locator('main.kern-content .wp-block-gallery');
  assert.equal(await aLoc.count(),1);assert.equal(await bLoc.count(),1);
  const receipts=[];
  for(const width of viewports){
    const view=await matchViewport(editorPage,publicPage,width);
    assert.equal(view.editorPageOverflow,false,`${width}px actual Studio shell overflow`);
    assert(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${width}px public document overflow`);
    const a=await probe(aLoc),b=await probe(bLoc);
    assert.equal(a.children.length,uses.length);assert.equal(b.children.length,uses.length);
    assert.deepEqual(a.style,b.style,`${width}px Gallery computed layout`);
    close(a.box.x,b.box.x,`${width}px Gallery x`);close(a.box.w,b.box.w,`${width}px Gallery width`);
    // Public-only skip navigation and native append controls can affect
    // absolute document position or total wrapper height. Do not hide any
    // difference in authored relative child/caption geometry.
    for(let i=0;i<uses.length;i++){
      const e=uses[i],x=a.children[i],y=b.children[i],label=`${width}px Gallery child ${i}`;
      assert.equal(x.src,e.asset.src);assert.equal(y.src,e.asset.src);
      const allowed=new Set([e.asset.src,...e.asset.renditions.map(r=>r.path)]);
      assert(allowed.has(new URL(x.currentSrc).pathname)&&allowed.has(new URL(y.currentSrc).pathname),label+' approved selected rendition');
      assert(x.natural[0]>0&&x.natural[1]>0&&y.natural[0]>0&&y.natural[1]>0,label+' decoded actual pixels');
      const ar=relative(x.box,a.box),br=relative(y.box,b.box),ai=relative(x.image,x.box),bi=relative(y.image,y.box);
      for(const k of ['x','y','w','h']){close(ar[k],br[k],label+' child relative '+k);close(ai[k],bi[k],label+' image relative '+k);}
      assert.deepEqual(x.style,y.style,label+' computed child presentation');assert.deepEqual(x.imageStyle,y.imageStyle,label+' computed image presentation');
      assert.equal(y.alt,e.alt,label+' contextual alt');assert.equal(y.role==='none',e.decorative,label+' decorative semantics');
      for(const [k,v] of Object.entries(e.styles||{}))assert.equal(y.imageStyle[k],v,label+' user selected '+k);
      captionParity(x.caption,y.caption,label,e.caption??null,x.image,y.image);
      assert(x.image.x>=-1&&x.image.x+x.image.w<=view.actual+1,label+' authored image bounds');
    }
    captionParity(a.caption,b.caption,`${width}px Gallery`,caption,a.box,b.box);
    receipts.push({view,a,b});onPass(`actual ${width}px native Gallery/public ordered child geometry, fit, caption and approved responsive assets`,true);
  }
  return receipts;
}
module.exports={compareGallery};
