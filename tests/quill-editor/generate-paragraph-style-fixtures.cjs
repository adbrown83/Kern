'use strict';
// Pinned actual browser serializer evidence, not acceptance of arbitrary attrs.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require(process.env.QUILL_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189');assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.pathname==='/'&&!origin.username&&!origin.password);
const token=n=>`var:preset|spacing|${n}`;
const all=value=>({top:value,right:value,bottom:value,left:value});
const corpus={
 defaultTextOtherBackground:{content:'Independent paragraph',textColor:'text',backgroundColor:'text'},
 defaultTextMargin:{content:'Independent paragraph',textColor:'text',style:{spacing:{margin:{top:token(1)}}}},
 defaultTextPadding:{content:'Independent paragraph',textColor:'text',style:{spacing:{padding:{left:token(2)}}}},
 defaultTextZero:{content:'Independent paragraph',textColor:'text',style:{spacing:{margin:{bottom:'0'}}}},
 defaultTextBackgroundMargin:{content:'Independent paragraph',textColor:'text',backgroundColor:'background',style:{spacing:{margin:{top:token(1)}}}},
 defaultTextOtherBackgroundPadding:{content:'Independent paragraph',textColor:'text',backgroundColor:'text',style:{spacing:{padding:{left:token(2)}}}},
 defaultTextBackgroundZero:{content:'Independent paragraph',textColor:'text',backgroundColor:'background',style:{spacing:{padding:{top:'0'}}}},
 nativeSecondCombined:{content:'Second paragraph',backgroundColor:'background',textColor:'text',style:{spacing:{padding:{right:token(4),left:token(4)},margin:{top:token(3),bottom:token(3)}}}},
 base:{content:'Independent paragraph'},
 dropCapFalse:{content:'Independent paragraph',dropCap:false},
 dropCapTrue:{content:'Independent paragraph',dropCap:true},
 direction:{content:'Independent paragraph',direction:'rtl'},
 anchor:{content:'Independent paragraph',anchor:'custom'},
 richText:{content:'A <strong>strong</strong> and <em>emphasized</em> paragraph.'},
 textDefault:{content:'Independent paragraph',textColor:'text'},
 textBackground:{content:'Independent paragraph',textColor:'background'},
 backgroundText:{content:'Independent paragraph',backgroundColor:'text'},
 backgroundBackground:{content:'Independent paragraph',backgroundColor:'background'},
 bothColors:{content:'Independent paragraph',textColor:'background',backgroundColor:'text'},
 originalColors:{content:'Independent paragraph',textColor:'text',backgroundColor:'background'},
 partialMargin:{content:'Independent paragraph',style:{spacing:{margin:{top:token(1),bottom:token(3)}}}},
 partialPadding:{content:'Independent paragraph',style:{spacing:{padding:{left:token(2),right:token(4)}}}},
 linkedPadding:{content:'Independent paragraph',style:{spacing:{padding:all(token(2))}}},
 linkedMargin:{content:'Independent paragraph',style:{spacing:{margin:all(token(4))}}},
 zeroPreset:{content:'Independent paragraph',style:{spacing:{padding:{top:token(0)},margin:{bottom:token(0)}}}},
 zeroString:{content:'Independent paragraph',style:{spacing:{padding:{top:'0'},margin:{bottom:'0'}}}},
 zeroPx:{content:'Independent paragraph',style:{spacing:{padding:{top:'0px'},margin:{bottom:'0px'}}}},
 styleBoth:{content:'Independent paragraph',backgroundColor:'text',textColor:'background',style:{spacing:{margin:{bottom:token(3),top:token(1)},padding:{left:token(2),right:token(4)}}}},
 allStyles:{content:'Independent paragraph',textColor:'background',backgroundColor:'text',style:{spacing:{padding:all(token(1)),margin:all(token(2))}}},
 rgbaUnsupported:{content:'Independent paragraph',style:{color:{text:'#011223'}}},
 arbitrarySpacing:{content:'Independent paragraph',style:{spacing:{padding:{top:'12px'},margin:{bottom:'-1rem'}}}},
 unknownToken:{content:'Independent paragraph',textColor:'custom',style:{spacing:{margin:{top:token(99)}}}},
 arbitraryTypography:{content:'Independent paragraph',style:{typography:{fontSize:'24px'}}},
 arbitraryGradient:{content:'Independent paragraph',style:{color:{gradient:'linear-gradient(red, blue)'}}},
 emptyStyle:{content:'Independent paragraph',style:{}},
 emptySpacing:{content:'Independent paragraph',style:{spacing:{}}},
 reset:{content:'Independent paragraph'}
};
(async()=>{const b=await chromium.launch({headless:true,executablePath:process.env.QUILL_CHROMIUM_PATH||undefined,args:['--no-sandbox']});try{const page=await b.newPage({viewport:{width:1440,height:900}});await page.goto(origin.origin+'/?mode=emptyParagraph');await page.waitForFunction(()=>!!window.quillAcceptance?.nativeStyleMarkup);const results=await page.evaluate(corpus=>Object.fromEntries(Object.entries(corpus).map(([key,attrs])=>{const markup=window.quillAcceptance.nativeStyleMarkup('core/paragraph',attrs);return [key,{markup,roundtrip:window.quillAcceptance.nativeStyleRoundtrip(markup)}]})),corpus);
 const out=path.resolve(__dirname,'../../contracts/fixtures/paragraph-style-exploration');fs.mkdirSync(out,{recursive:true});for(const [k,v] of Object.entries(results)){assert.equal(v.markup,v.roundtrip,k);fs.writeFileSync(path.join(out,k+'.html'),v.markup);console.log(k,crypto.createHash('sha256').update(v.markup).digest('hex'),v.markup)}
 const sibling=results.styleBoth.markup+'\n\n'+results.base.markup;assert.equal(await page.evaluate(markup=>window.quillAcceptance.nativeStyleRoundtrip(markup),sibling),sibling);fs.writeFileSync(path.join(out,'siblings.html'),sibling);console.log('SIBLINGS',sibling);assert.equal(results.base.markup,results.reset.markup);console.log('PASS Exact native pinned serialize/parse roundtrip '+(Object.keys(results).length+1)+' fixtures; not permission to accept all exploratory attrs.');
 }finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
