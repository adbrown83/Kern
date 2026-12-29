'use strict';
// Pinned actual browser serializer evidence, not acceptance of arbitrary attrs.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password);
const token=n=>`var:preset|spacing|${n}`;
const all=value=>({top:value,right:value,bottom:value,left:value});
const corpus={
 base:{content:'Independent heading'},
 textDefault:{content:'Independent heading',textColor:'text'},
 textBackground:{content:'Independent heading',textColor:'background'},
 backgroundText:{content:'Independent heading',backgroundColor:'text'},
 backgroundBackground:{content:'Independent heading',backgroundColor:'background'},
 bothColors:{content:'Independent heading',textColor:'background',backgroundColor:'text'},
 originalColors:{content:'Independent heading',textColor:'text',backgroundColor:'background'},
 partialMargin:{content:'Independent heading',style:{spacing:{margin:{top:token(1),bottom:token(3)}}}},
 partialPadding:{content:'Independent heading',style:{spacing:{padding:{left:token(2),right:token(4)}}}},
 linkedPadding:{content:'Independent heading',style:{spacing:{padding:all(token(2))}}},
 linkedMargin:{content:'Independent heading',style:{spacing:{margin:all(token(4))}}},
 zeroPreset:{content:'Independent heading',style:{spacing:{padding:{top:token(0)},margin:{bottom:token(0)}}}},
 zeroString:{content:'Independent heading',style:{spacing:{padding:{top:'0'},margin:{bottom:'0'}}}},
 zeroPx:{content:'Independent heading',style:{spacing:{padding:{top:'0px'},margin:{bottom:'0px'}}}},
 styleBoth:{content:'Independent heading',backgroundColor:'text',textColor:'background',style:{spacing:{margin:{bottom:token(3),top:token(1)},padding:{left:token(2),right:token(4)}}}},
 allStyles:{content:'Independent heading',textColor:'background',backgroundColor:'text',style:{spacing:{padding:all(token(1)),margin:all(token(2))}}},
 rgbaUnsupported:{content:'Independent heading',style:{color:{text:'#011223'}}},
 arbitrarySpacing:{content:'Independent heading',style:{spacing:{padding:{top:'12px'},margin:{bottom:'-1rem'}}}},
 unknownToken:{content:'Independent heading',textColor:'custom',style:{spacing:{margin:{top:token(99)}}}},
 arbitraryTypography:{content:'Independent heading',style:{typography:{fontSize:'24px'}}},
 arbitraryGradient:{content:'Independent heading',style:{color:{gradient:'linear-gradient(red, blue)'}}},
 emptyStyle:{content:'Independent heading',style:{}},
 emptySpacing:{content:'Independent heading',style:{spacing:{}}},
 reset:{content:'Independent heading'}
};
(async()=>{const b=await chromium.launch({headless:true,executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});try{const page=await b.newPage({viewport:{width:1440,height:900}});await page.goto(origin.origin+'/?mode=emptyParagraph');await page.waitForFunction(()=>!!window.quillAcceptance?.nativeStyleMarkup);const results=await page.evaluate(corpus=>Object.fromEntries(Object.entries(corpus).map(([key,attrs])=>{const markup=window.quillAcceptance.nativeStyleMarkup('core/heading',attrs);return [key,{markup,roundtrip:window.quillAcceptance.nativeStyleRoundtrip(markup)}]})),corpus);
 const out=path.resolve(__dirname,'../../contracts/fixtures/heading-style-exploration');fs.mkdirSync(out,{recursive:true});for(const [k,v] of Object.entries(results)){assert.equal(v.markup,v.roundtrip,k);fs.writeFileSync(path.join(out,k+'.html'),v.markup);console.log(k,crypto.createHash('sha256').update(v.markup).digest('hex'),v.markup)}
 const extra=await page.evaluate(({partial,combined})=>Object.fromEntries([['paragraph',window.quillAcceptance.nativeStyleMarkup('core/paragraph',partial)],['group',window.quillAcceptance.nativeStyleMarkup('core/group',{...combined,layout:{type:'constrained'}})]].map(([key,markup])=>[key,{markup,roundtrip:window.quillAcceptance.nativeStyleRoundtrip(markup)}])),{partial:corpus.styleBoth,combined:{textColor:'background',backgroundColor:'text',style:corpus.allStyles.style}});for(const [k,v] of Object.entries(extra)){assert.equal(v.markup,v.roundtrip,k);fs.writeFileSync(path.join(out,k+'.html'),v.markup);console.log(k,v.markup)}
 const sibling=results.styleBoth.markup+'\n\n'+results.base.markup;assert.equal(await page.evaluate(markup=>window.quillAcceptance.nativeStyleRoundtrip(markup),sibling),sibling);fs.writeFileSync(path.join(out,'siblings.html'),sibling);console.log('SIBLINGS',sibling);assert.equal(results.base.markup,results.reset.markup);console.log('PASS Exact native pinned serialize/parse roundtrip '+(Object.keys(results).length+Object.keys(extra).length+1)+' fixtures; not permission to accept all exploratory attrs.');
 }finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
