/**
 * Local-only disposable browser harness importing the exact product component.
 * This file is never included in Laravel's production editor Vite entry.
 */
import React,{useCallback,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createBlock,parse,serialize} from '@wordpress/blocks';
import {addFilter} from '@wordpress/hooks';
import {FixtureEditor} from '../../resources/js/kern/FixtureEditor';
import {expandedFixtureMarkup,fixtureMarkup,emptyParagraphMarkup,savedNeedsHeadingDesignStyle,savedNeedsParagraphDesignStyle,equalColumnsMarkup,inspectMarkup,layoutFixtureMarkup,partFixtureMarkup} from '../../resources/js/kern/fixture';
import '@wordpress/components/build-style/style.css';
import '@wordpress/block-editor/build-style/style.css';
import '@wordpress/block-library/build-style/common.css';
import '@wordpress/block-library/build-style/reset.css';
import '@wordpress/block-library/build-style/paragraph/style.css';
import '@wordpress/block-library/build-style/paragraph/editor.css';
import '@wordpress/block-library/build-style/heading/style.css';
import '@wordpress/block-library/build-style/image/style.css';
import '@wordpress/block-library/build-style/image/editor.css';
import '@wordpress/block-library/build-style/gallery/editor.css';
import '@wordpress/block-library/build-style/group/style.css';
import '@wordpress/block-library/build-style/group/editor.css';
import '@wordpress/block-library/build-style/list/style.css';
import '@wordpress/block-library/build-style/buttons/style.css';
import '@wordpress/block-library/build-style/buttons/editor.css';
import '@wordpress/block-library/build-style/button/style.css';
import '@wordpress/block-library/build-style/button/editor.css';
import '@wordpress/block-library/build-style/columns/style.css';
import '@wordpress/block-library/build-style/columns/editor.css';
import '@wordpress/block-library/build-style/quote/style.css';
import '@wordpress/block-library/build-style/separator/style.css';
import '@wordpress/block-library/build-style/separator/editor.css';
import '@wordpress/block-library/build-style/spacer/style.css';
import '@wordpress/block-library/build-style/spacer/editor.css';
import './harness.css';
import {ParagraphStyleProbe} from './paragraph-style-probe';
import {StyleProbe} from './style-probe';
import type {LayoutContract} from '../../resources/js/kern/layoutBlocks';
import type {SiteEditorContext} from '../../resources/js/kern/siteContext';
import {protectedContext,verifiedStylesheet} from '../../resources/js/kern/siteContext';

const query=new URLSearchParams(location.search);
const mode=query.get('mode')??'expanded';
const dock=query.get('dock')==='1',compact=query.get('compact')==='1';
const entryId=query.get('entry')??'header';
const key='quill-phase2-fixture:'+mode;
const defaults:Record<string,string>={
  expanded:expandedFixtureMarkup(),phase1:fixtureMarkup(),emptyParagraph:emptyParagraphMarkup(),
  managedImage:emptyParagraphMarkup(),emptyDocument:'',equalColumns:equalColumnsMarkup(),layout:layoutFixtureMarkup(),part:partFixtureMarkup(),context:fixtureMarkup(),badContext:fixtureMarkup(),badStyle:fixtureMarkup(),actualPress:expandedFixtureMarkup(),
};
const load=()=>localStorage.getItem(key)??defaults[mode]??defaults.expanded;
const cssFixture=`.kern-content {font-family: Georgia, serif; color:#244a36;background:#faf9f3;max-width:42rem;margin-inline:auto;line-height:1.5}.kern-content p{margin-block:1.125rem}.kern-content h2{font-size:1.75rem}.kern-site-header,.kern-site-footer{background:#eef1e6}.kern-site-header nav ul{display:flex;gap:1rem;list-style:none;padding:0}@media(max-width:480px){.kern-content{max-width:100%;font-size:15px}.kern-site-header nav ul{display:block}}`;
const sha256='3882b785380908d4e0de3f74ce2778d745d0b71b4c64a3b8e89da63adc37d8df';
const ctx:SiteEditorContext={version:1,theme_id:'synthetic-test',theme_version:'1.0.0',stylesheet:{path:'/assets/theme-'+sha256+'.css',sha256,bytes:cssFixture},
 header_html:'<header class="kern-site-header kern-content"><p>Protected site title</p><nav aria-label="Primary"><ul><li><a href="/">Home</a></li><li><a href="/about">About</a></li></ul></nav></header>',
 before_html:'<h1 class="wp-block-heading">Saved page title</h1><p class="kern-field">Saved typed field</p>',
 after_html:'<p>Shared after-body note.</p>', footer_html:'<footer class="kern-site-footer kern-content"><p>Protected footer text</p></footer>'};
const badCtx={...ctx,header_html:'<header><img src="https://example.invalid/guard" alt="bad" onerror="alert(1)"></header>'};
const badStyle={...ctx,stylesheet:{...ctx.stylesheet,sha256:'0'.repeat(64)}};
const sourceContract:LayoutContract|undefined=JSON.parse(sessionStorage.getItem('quill-layout-contract:'+entryId)??'null')??undefined;
const layoutFields=sourceContract?.layoutFields??['published_on','summary'];const layoutParts=sourceContract?.layoutParts??['header','footer'];
const editorMode=mode==='layout'?'template':mode==='part'?'part':'content';
function Harness(){
  const [initial,setInitial]=useState(load);
  const [dirtyBody,setDirtyBody]=useState(initial);
  const [saved,setSaved]=useState(initial);
  const [mount,setMount]=useState(0);
  const [ready,setReady]=useState(false);
  const [invalid,setInvalid]=useState(false);
  const [contextValid,setContextValid]=useState(false);
  const [overrideContext,setOverrideContext]=useState<SiteEditorContext|undefined>(undefined);
  const [rail,setRail]=useState<HTMLDivElement|null>(null),[inspector,setInspector]=useState<HTMLDivElement|null>(null);
  const [railVisible,setRailVisible]=useState(true);
  const [lastSelection,setLastSelection]=useState<string|null>(null),[railInsertions,setRailInsertions]=useState(0),[inspectorOpens,setInspectorOpens]=useState(0);
  const onRailInsert=useCallback(()=>{setRailInsertions(n=>n+1);if(compact)setRailVisible(false)},[]),onInspectorOpen=useCallback(()=>setInspectorOpens(n=>n+1),[]);
  const markReady=useCallback(()=>setReady(true),[]);
  const save=()=>{if(ready&&!invalid){localStorage.setItem(key,dirtyBody);setSaved(dirtyBody)}};
  const reopen=()=>{const next=load();setReady(false);setInvalid(false);setInitial(next);setDirtyBody(next);setSaved(next);setMount(n=>n+1)};
  return <div className={mode==='actualPress'?'test-shell theme-parity-shell':'test-shell'}>
    <h1>Quill local acceptance (mock storage only)</h1>
    <button type="button" onClick={save} disabled={!ready||invalid||dirtyBody===saved}>Save fixture</button>
    <button type="button" onClick={reopen}>Reopen saved</button>
    <button type="button" disabled={!contextValid}>Mock publish affordance</button>
    <p id="context-validity">{contextValid?'Context verified':'Context unavailable or checking'}</p>
    {mode==='context'&&<><button type="button" onClick={()=>setOverrideContext(badStyle)}>Use invalid stylesheet</button>
      <button type="button" onClick={()=>setOverrideContext(badCtx)}>Use invalid fragment</button>
      <button type="button" onClick={()=>setOverrideContext(ctx)}>Restore verified context</button></>}
    <p id="harness-status" role="status">{ready?'Editor ready':'Editor not ready'} / {invalid?'Invalid':'Valid'} / {dirtyBody===saved?'Clean':'Dirty'}</p>
    {dock&&<p id="dock-observation" data-selected={lastSelection??''} data-insertions={railInsertions} data-inspector-opens={inspectorOpens}>Synthetic mount observations, not a second editor.</p>}
    <div className={dock?'test-dock-shell'+(compact?' test-dock-compact':''):undefined}>
      {dock&&<aside hidden={!railVisible} aria-label="Synthetic editing rail"><div id="test-editor-rail" ref={setRail}/></aside>}
      <div className="test-dock-canvas"><FixtureEditor key={mount} initialMarkup={initial} enableParagraphDesign={query.get('paragraphDesign')==='1'} expectsParagraphDesignStyle={savedNeedsParagraphDesignStyle(saved)} enableHeadingDesign={query.get('headingDesign')==='1'} expectsHeadingDesignStyle={savedNeedsHeadingDesignStyle(saved)} enableManagedMedia={mode==='managedImage'||query.get('media')==='1'} mode={editorMode} layoutFields={layoutFields} layoutParts={layoutParts} layoutEntryId={sourceContract?.layoutEntryId??(mode==='part'?entryId:undefined)} siteContext={overrideContext??(mode==='actualPress'?(window as unknown as {__quillPressContext?:SiteEditorContext}).__quillPressContext:mode==='context'||mode==='layout'||mode==='part'?ctx:mode==='badContext'?badCtx:mode==='badStyle'?badStyle:undefined)} onPersistentMarkupChange={setDirtyBody} onReady={markReady} onInvalidBlocks={setInvalid} onContextValidity={setContextValid} editorRailTarget={dock?rail:undefined} onEditorRailInsert={dock?onRailInsert:undefined} editorInspectorTarget={dock?inspector:undefined} onEditorInspectorOpen={dock?onInspectorOpen:undefined} onEditorSelectionChange={dock?setLastSelection:undefined}/></div>
      {dock&&<aside aria-label="Synthetic block inspector"><div id="test-block-inspector" ref={setInspector}/></aside>}
    </div>
    <label htmlFor="canonical">Working canonical body</label><textarea id="canonical" readOnly value={dirtyBody} rows={6}/>
  </div>;
}
// Isolated test-only reproduction of the original stock Gallery picker
// callback. Native MediaReplaceFlow supplies its actual onSelect closure;
// a synthetic ordered media selection invokes it through the real menu.
// This is deliberately NOT used by the product adapter or its acceptance.
if(query.get('stockGalleryProbe')==='1'){
  let stockSelect:((items:unknown[])=>void)|undefined;
  addFilter('editor.MediaReplaceFlow','quill/stock-gallery-order-probe',(Original:React.ComponentType<Record<string,unknown>>)=>
    function ProbeCapture(props:Record<string,unknown>){
      if(props.multiple&&typeof props.onSelect==='function')stockSelect=props.onSelect as (items:unknown[])=>void;
      return <Original {...props}/>;
    },20);
  addFilter('editor.MediaUpload','quill/stock-gallery-order-probe',(Original:React.ComponentType<Record<string,unknown>>)=>
    function ProbeSelection(props:Record<string,unknown>){
      const selected=(window as unknown as {__quillStockGalleryProbe?:unknown[]}).__quillStockGalleryProbe;
      if(props.multiple&&stockSelect&&selected&&typeof props.render==='function'){
        const render=props.render as (v:{open:()=>void})=>React.ReactNode;
        return <>{render({open:()=>stockSelect?.(selected)})}</>;
      }
      return <Original {...props}/>;
    },20);
}
Object.assign(window,{quillAcceptance:{
  fixtures:defaults,
  siteContext:ctx,
  buildCustomLayout:(keys:string[])=>serialize([
    createBlock('kern/part',{id:'header'}),createBlock('kern/title'),
    ...keys.map(key=>createBlock('kern/field',{key})),
    createBlock('kern/content'),createBlock('core/paragraph',{content:'Developer-defined layout note.'}),createBlock('kern/part',{id:'footer'})
  ]),
  nativeStyleMarkup:(name:string,attrs:Record<string,unknown>)=>{
    const inner=name==='core/group'?[createBlock('core/heading',{content:'Nested sample'})]:[];
    return serialize([createBlock(name,attrs,inner)]);
  },
  nativeStyleRoundtrip:(markup:string)=>serialize(parse(markup)),
  nativeGalleryMarkup:(attrs:Record<string,unknown>,children:Record<string,unknown>[])=>serialize([createBlock('core/gallery',attrs,children.map(a=>createBlock('core/image',a)))]),
  nativeImageMarkup:(attrs:Record<string,unknown>)=>serialize([createBlock('core/image',attrs)]),
  inspectContract:(markup:string,contract:Parameters<typeof inspectMarkup>[1])=>{const r=inspectMarkup(markup,contract);return {isValid:r.isValid,issue:r.issue,serialized:r.serialized}},
  inspectLayout:(markup:string,kind:'content'|'template'|'part')=>{const r=inspectMarkup(markup,{mode:kind,layoutFields,layoutParts,layoutEntryId:kind==='part'?'header':undefined});return {isValid:r.isValid,issue:r.issue,serialized:r.serialized}},
  inspectContext:(value:SiteEditorContext)=>protectedContext(value).issue,
  checkStyle:async(value:SiteEditorContext['stylesheet'])=>{try{await verifiedStylesheet(value);return true}catch{return false}},
  inspect:(markup:string)=>{const r=inspectMarkup(markup);return {isValid:r.isValid,issue:r.issue,serialized:r.serialized,names:r.blocks.map(b=>b.name)}},
  negatives:{
    orphan:serialize([createBlock('core/button',{text:'Invalid parent',url:'/services'})]),
    external:serialize([createBlock('core/buttons',{},[createBlock('core/button',{text:'Unsafe destination',url:'https://example.invalid/'})])]),
    reserved:serialize([createBlock('core/buttons',{},[createBlock('core/button',{text:'Internal admin build path',url:'/build/assets'})])]),
    spacer:serialize([createBlock('core/spacer',{height:'257px'})]),
    mixedColumnWidths:serialize([createBlock('core/columns',{},[
      createBlock('core/column',{width:'50%'},[createBlock('core/paragraph',{content:'A'})]),
      createBlock('core/column',{},[createBlock('core/paragraph',{content:'B'})])
    ])]),
  },
}});
createRoot(document.getElementById('harness')!).render(mode==='paragraphStyleProbe'?<ParagraphStyleProbe/>:mode==='styleProbe'?<StyleProbe/>:<Harness/>);
