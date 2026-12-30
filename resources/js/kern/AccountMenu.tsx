import React,{useEffect,useRef,useState} from 'react';

// Shared disclosure, not an ARIA application menu. Native links, form submit,
// Tab order and Escape work independently of mouse hover.
export function AccountMenu(){
  const account=document.getElementById('kern-app')?.dataset;
  const name=account?.accountName,role=account?.accountRole;
  const fallback=document.getElementById('kern-logout-fallback');
  const available=!!name&&['publisher','editor','viewer'].includes(role??'')&&fallback instanceof HTMLFormElement;
  const [mode,setMode]=useState<'hover'|'explicit'|null>(null);
  const disclosure=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const cancelTimer=()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}};
  useEffect(()=>{
    if(!available||!fallback)return;
    const previous=fallback.hidden;fallback.hidden=true;
    return()=>{fallback.hidden=previous;cancelTimer();};
  },[available,fallback]);
  useEffect(()=>{
    if(!mode)return;
    function outside(event:PointerEvent){if(!disclosure.current?.contains(event.target as Node)){cancelTimer();setMode(null);}}
    document.addEventListener('pointerdown',outside);
    return()=>document.removeEventListener('pointerdown',outside);
  },[mode]);
  if(!available)return null;
  const initials=Array.from(name!.trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]??'').join('')).join('').toUpperCase().slice(0,3)||'A';
  function mouseEnter(event:React.PointerEvent){if(event.pointerType!=='mouse')return;cancelTimer();if(!mode)timer.current=setTimeout(()=>setMode(old=>old??'hover'),180);}
  function mouseLeave(event:React.PointerEvent){if(event.pointerType!=='mouse')return;cancelTimer();if(mode==='hover'&&!disclosure.current?.contains(document.activeElement))timer.current=setTimeout(()=>setMode(old=>old==='hover'?null:old),220);}
  return <div className="studio-account-menu" ref={disclosure} onPointerEnter={mouseEnter} onPointerLeave={mouseLeave}
    onBlur={event=>{if(event.relatedTarget instanceof Node&&!event.currentTarget.contains(event.relatedTarget)){cancelTimer();setMode(null);}}}
    onKeyDown={event=>{if(event.key==='Escape'&&mode){event.preventDefault();event.stopPropagation();cancelTimer();setMode(null);button.current?.focus();}}}>
    <button ref={button} type="button" className="studio-button studio-account-toggle" aria-label="Account menu"
      aria-expanded={mode!==null} aria-controls="studio-account-options" aria-describedby="studio-account-name"
      onClick={()=>{cancelTimer();setMode(old=>old==='explicit'?null:'explicit');}}>
      <span className="studio-account-initials" aria-hidden="true">{initials}</span>
      <span className="studio-account-name" id="studio-account-name">{name}</span>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m4 6 4 4 4-4"/></svg>
    </button>
    <div id="studio-account-options" className="studio-account-options" hidden={mode===null}>
      <div className="studio-account-identity"><strong>{name}</strong><span>{role==='publisher'?'Publisher':role==='editor'?'Editor':'Viewer'}</span></div>
      <a href="/admin/profile" aria-current={location.pathname==='/admin/profile'?'page':undefined}>My profile</a>
      {/* The original owner-authorized Laravel CSRF form remains authoritative.
          Native HTML form association preserves ordinary navigation guards. */}
      <button type="submit" form="kern-logout-fallback">Log out</button>
    </div>
  </div>;
}
