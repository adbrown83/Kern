/**
 * Local-only disposable browser harness importing the exact product component.
 * This file is never included in Laravel's production editor Vite entry.
 */
import React,{useCallback,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createBlock,serialize} from '@wordpress/blocks';
import {FixtureEditor} from '../../resources/js/kern/FixtureEditor';
import {expandedFixtureMarkup,fixtureMarkup,emptyParagraphMarkup,equalColumnsMarkup,inspectMarkup} from '../../resources/js/kern/fixture';
import '@wordpress/components/build-style/style.css';
import '@wordpress/block-editor/build-style/style.css';
import '@wordpress/block-library/build-style/common.css';
import '@wordpress/block-library/build-style/reset.css';
import '@wordpress/block-library/build-style/paragraph/style.css';
import '@wordpress/block-library/build-style/paragraph/editor.css';
import '@wordpress/block-library/build-style/heading/style.css';
import '@wordpress/block-library/build-style/image/style.css';
import '@wordpress/block-library/build-style/image/editor.css';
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

const mode=new URLSearchParams(location.search).get('mode')??'expanded';
const key='quill-phase2-fixture:'+mode;
const defaults:Record<string,string>={
  expanded:expandedFixtureMarkup(),phase1:fixtureMarkup(),emptyParagraph:emptyParagraphMarkup(),
  emptyDocument:'',equalColumns:equalColumnsMarkup(),
};
const load=()=>localStorage.getItem(key)??defaults[mode]??defaults.expanded;
function Harness(){
  const [initial,setInitial]=useState(load);
  const [dirtyBody,setDirtyBody]=useState(initial);
  const [saved,setSaved]=useState(initial);
  const [mount,setMount]=useState(0);
  const [ready,setReady]=useState(false);
  const [invalid,setInvalid]=useState(false);
  const markReady=useCallback(()=>setReady(true),[]);
  const save=()=>{if(ready&&!invalid){localStorage.setItem(key,dirtyBody);setSaved(dirtyBody)}};
  const reopen=()=>{const next=load();setReady(false);setInvalid(false);setInitial(next);setDirtyBody(next);setSaved(next);setMount(n=>n+1)};
  return <div className="test-shell">
    <h1>Quill local acceptance (mock storage only)</h1>
    <button type="button" onClick={save} disabled={!ready||invalid||dirtyBody===saved}>Save fixture</button>
    <button type="button" onClick={reopen}>Reopen saved</button>
    <p id="harness-status" role="status">{ready?'Editor ready':'Editor not ready'} / {invalid?'Invalid':'Valid'} / {dirtyBody===saved?'Clean':'Dirty'}</p>
    <FixtureEditor key={mount} initialMarkup={initial} onPersistentMarkupChange={setDirtyBody} onReady={markReady} onInvalidBlocks={setInvalid}/>
    <label htmlFor="canonical">Working canonical body</label><textarea id="canonical" readOnly value={dirtyBody} rows={6}/>
  </div>;
}
Object.assign(window,{quillAcceptance:{
  fixtures:defaults,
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
createRoot(document.getElementById('harness')!).render(<Harness/>);
