// Test-only focus host for the real reusable MediaPickerDialog. No fake editor
// or fake image block: integrated stock Gutenberg coverage is owned by Quill/Guard.
import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {captureMediaFocus,MediaPickerDialog} from '../../resources/js/kern/MediaLibrary';
import type {MediaItem} from '../../resources/js/kern/media';
function Host(){
  const [open,setOpen]=useState(false),[chosen,setChosen]=useState<MediaItem|null>(null);
  const [mode,setMode]=useState<'single'|'multi'|'append'>('single'),[newItems,setNewItems]=useState<MediaItem[]>([]);
  const prior=useRef<HTMLElement|null>(null),fallback=useRef<HTMLButtonElement>(null);
  const [hideMenuTrigger,setHideMenuTrigger]=useState(false);
  function show(){prior.current=captureMediaFocus();setMode('single');setOpen(true);}
  function showMany(next:'multi'|'append'){prior.current=captureMediaFocus();setMode(next);setOpen(true);}
  return <main>
    <button type="button" onClick={show}>Open image picker</button>
    <button type="button" ref={fallback}>Contextual fallback</button>
    <button type="button" onClick={()=>showMany('multi')}>Open multi picker</button>
    <button type="button" onClick={()=>showMany('append')}>Append gallery images</button>
    <button type="button" hidden={hideMenuTrigger} onClick={()=>{show();setHideMenuTrigger(true);}}>Open picker from closing menu</button>
    <iframe title="Synthetic editor focus host" srcDoc={'<!doctype html><html lang="en"><body><button type="button" id="trigger">Choose from canvas</button></body></html>'}
      onLoad={e=>e.currentTarget.contentDocument?.getElementById('trigger')?.addEventListener('click',show)}/>
    {chosen&&<p role="status">Chosen image ID {chosen.id}: {chosen.title}</p>}
    {newItems.length>0&&<p role="status">New image IDs: {newItems.map(i=>i.id).join(', ')}</p>}
    {open&&(mode==='single'?<MediaPickerDialog restoreFocusTo={prior.current} onSelect={setChosen} onClose={()=>setOpen(false)} onRestoreFocus={()=>fallback.current?.focus()}/>:
      <MediaPickerDialog multiple values={mode==='append'?[3,3,2,4,5,6,7,8,9,10]:[]} onSelectMany={setNewItems} restoreFocusTo={prior.current} onClose={()=>setOpen(false)} onRestoreFocus={()=>fallback.current?.focus()}/>)}
  </main>;
}
createRoot(document.getElementById('media-test')!).render(<Host/>);
