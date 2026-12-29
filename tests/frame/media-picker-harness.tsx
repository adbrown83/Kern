// Test-only focus host for the real reusable MediaPickerDialog. No fake editor
// or fake image block: integrated stock Gutenberg coverage is owned by Quill/Guard.
import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {captureMediaFocus,MediaPickerDialog} from '../../resources/js/kern/MediaLibrary';
import type {MediaItem} from '../../resources/js/kern/media';
function Host(){
  const [open,setOpen]=useState(false),[chosen,setChosen]=useState<MediaItem|null>(null);
  const prior=useRef<HTMLElement|null>(null);
  function show(){prior.current=captureMediaFocus();setOpen(true);}
  return <main>
    <button type="button" onClick={show}>Open image picker</button>
    <iframe title="Synthetic editor focus host" srcDoc={'<!doctype html><html lang="en"><body><button type="button" id="trigger">Choose from canvas</button></body></html>'}
      onLoad={e=>e.currentTarget.contentDocument?.getElementById('trigger')?.addEventListener('click',show)}/>
    {chosen&&<p role="status">Chosen image ID {chosen.id}: {chosen.title}</p>}
    {open&&<MediaPickerDialog restoreFocusTo={prior.current} onSelect={setChosen} onClose={()=>setOpen(false)}/>}
  </main>;
}
createRoot(document.getElementById('media-test')!).render(<Host/>);
