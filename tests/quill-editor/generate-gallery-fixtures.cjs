#!/usr/bin/env node
'use strict';
// Stock pinned Gallery serializer catalogue; generated in the actual browser
// by Gutenberg createBlock/serialize. Two synthetic managed asset identities.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password);
const root=path.resolve(__dirname,'../..');
const h1=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'public/fixtures/kern-sample.png'))).digest('hex');
const h2='2459cc10f911534dcf3f5147203beb3c2ca9e43a02eb513fcc923f9123f82df1',url=h=>'/media/'+h+'/'+h+'.png';
const first={id:42,sizeSlug:'full',linkDestination:'none',url:url(h1),alt:'A simple yellow kernel illustration'};
const second={id:77,sizeSlug:'full',linkDestination:'none',url:url(h2),alt:'Synthetic wide landscape',caption:'A <strong>wide sample</strong>.'};
const repeat={...first,alt:'',isDecorative:true,aspectRatio:'1',scale:'cover',focalPoint:{x:0,y:1}};
const positioned={...first,alt:'A second use of the kernel',aspectRatio:'16/9',scale:'contain',focalPoint:{x:.75,y:.25},width:'320px',caption:'Different <em>context</em>.'};
const base={sizeSlug:'full',linkTo:'none'};
const cases={
 defaultTwo:[base,[first,second]],
 columnsTwo:[{...base,columns:2,imageCrop:false},[first,second]],
 threeRepeat:[{...base,columns:2,imageCrop:false,captionPosition:'outside',caption:'Gallery <strong>caption</strong>.'},[first,second,repeat]],
 cropPosition:[{...base,columns:3,captionPosition:'outside'},[positioned,second,repeat]],
 explicitFlex:[{...base,layout:{type:'flex'},columns:1,imageCrop:false},[first]],
 defaultStock:[{},[first,second]],grid:[{...base,layout:{type:'grid'}},[first,second]],
 random:[{...base,randomOrder:true},[first,second]],dynamic:[{...base,dynamicContent:{source:'attached-media'}},[first,second]],
 outsideCaption:[{...base,captionPosition:'outside',caption:'One <em>gallery</em> caption.'},[first,second]],
};
(async()=>{const browser=await chromium.launch({executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{const page=await browser.newPage();await page.goto(origin.origin+'/?mode=managedImage');await page.locator('#harness-status').waitFor();
  for(const [name,[attrs,children]] of Object.entries(cases)){
   const markup=await page.evaluate(({attrs,children})=>window.quillAcceptance.nativeGalleryMarkup(attrs,children),{attrs,children});
   const file=path.join(root,'contracts/fixtures/kern-gallery-'+name+'.html');
   if(process.env.QUILL_WRITE_FIXTURES==='1')fs.writeFileSync(file,markup);else assert.equal(fs.readFileSync(file,'utf8'),markup,'exact '+name);
   console.log(name,crypto.createHash('sha256').update(markup).digest('hex'));
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
