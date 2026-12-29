#!/usr/bin/env node
'use strict';
// Run against the built disposable harness. All bytes are produced by the
// installed pinned Gutenberg createBlock/serialize, not HTML templates.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password);
const root=path.resolve(__dirname,'../..');
const hash=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'public/fixtures/kern-sample.png'))).digest('hex');
const base={id:42,sizeSlug:'full',linkDestination:'none',alt:'A simple yellow kernel illustration',url:'/media/'+hash+'/'+hash+'.png'};
const variants={
 caption:{caption:'A <strong>kernel</strong> &amp; <em>grain</em>.'},
 width:{width:'320px'},height:{width:'auto',height:'80px'},
 custom:{width:'320px',height:'180px',scale:'cover',focalPoint:{x:.25,y:.75}},
 cropWide:{aspectRatio:'16/9',scale:'cover',focalPoint:{x:.25,y:.75}},
 cropContain:{aspectRatio:'4/3',scale:'contain',focalPoint:{x:.75,y:.25}},
 square:{aspectRatio:'1',scale:'cover'},
 widthCrop:{width:'320px',aspectRatio:'16/9',scale:'cover',focalPoint:{x:.335,y:.665},caption:'A <strong>kernel</strong>.'},
 dimAuto:{width:'320px',height:'auto'},reset:{},
 focalOnly:{focalPoint:{x:.25,y:.75}},
 dec:{alt:'',isDecorative:true,aspectRatio:'1',scale:'cover',focalPoint:{x:0,y:1}},
 bothAuto:{width:'auto',height:'auto'},
 // Stock serializer permits this corner; Kern's policy must reject it.
 captionDec:{alt:'',isDecorative:true,caption:'unexpected'},
};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try {
  const page=await browser.newPage();await page.goto(origin.origin+'/?mode=managedImage');await page.locator('#harness-status').waitFor();
  for(const [name,attrs] of Object.entries(variants)){
   const markup=await page.evaluate(attrs=>window.quillAcceptance.nativeImageMarkup(attrs),{...base,...attrs});
   const file=path.join(root,'contracts/fixtures/kern-image-control-'+name+'.html');
   if(process.env.QUILL_WRITE_FIXTURES==='1')fs.writeFileSync(file,markup);
   else assert.equal(fs.readFileSync(file,'utf8'),markup,'exact native '+name);
   console.log(name,crypto.createHash('sha256').update(markup).digest('hex'));
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
