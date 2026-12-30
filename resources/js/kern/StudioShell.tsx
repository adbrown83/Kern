import React,{useEffect,useRef,useState} from 'react';
import type {ContentTypeDescriptor} from './content';
import type {ContentType} from './state.mjs';
import {listHref} from './content';
import './studio.css';
import {AccountMenu} from './AccountMenu';

type IconName='page'|'content'|'article'|'media'|'layout'|'search'|'chevron'|'back'|'more'|'external'|'menu'|'details'|'check'|'close'|'users';
export function StudioIcon({name,size=18}:{name:IconName;size?:number}){
  const paths:Record<IconName,React.ReactNode>={
    page:<><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h4"/></>,
    content:<><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></>,
    article:<><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></>,
    media:<><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 3-3 4 4"/></>,
    layout:<><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 8h18M9 21h6M12 18v3"/></>,
    search:<><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></>,
    chevron:<path d="m8 10 4 4 4-4"/>,
    back:<path d="m11 6-6 6 6 6M5 12h15"/>,
    more:<><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    external:<><path d="M13 4h7v7m0-7-9 9"/><path d="M19 13v6H5V5h6"/></>,
    menu:<path d="M4 6h16M4 12h16M4 18h16"/>,
    details:<><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></>,
    check:<path d="m5 12 4 4 10-10"/>,
    close:<path d="m6 6 12 12M18 6 6 18"/>,
    users:<><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M17 5a3 3 0 0 1 0 6M21 20v-2a6 6 0 0 0-3-5"/></>,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
type EditorRail={open:boolean;onMount:(node:HTMLDivElement|null)=>void;onClose:()=>void};
type Props={types:ContentTypeDescriptor[];active?:ContentType;layoutActive?:boolean;mediaActive?:boolean;usersActive?:boolean;canManageUsers?:boolean;canViewLayouts?:boolean;canViewContent?:boolean;
  onTypeChange?:(type:ContentType)=>void;topbar:React.ReactNode;children:React.ReactNode;mainId?:string;editor?:boolean;editorRail?:EditorRail};
export function StudioShell({types,active,layoutActive,mediaActive,usersActive,canManageUsers,canViewLayouts,canViewContent=true,onTypeChange,topbar,children,mainId='main-content',editor,editorRail}:Props){
  const [navOpen,setNavOpen]=useState(false);
  const toggle=useRef<HTMLButtonElement>(null);
  const firstLink=useRef<HTMLElement|null>(null);
  const nav=useRef<HTMLDivElement>(null);
  const railShell=useRef<HTMLDivElement>(null),railTopbar=useRef<HTMLElement>(null);
  useEffect(()=>{
    const shell=railShell.current,header=railTopbar.current;
    if(!editorRail||!shell||!header)return;
    const update=()=>shell.style.setProperty('--kern-editor-topbar-height',header.getBoundingClientRect().height+'px');
    update();
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(update);observer.observe(header);return()=>observer.disconnect();
  },[!!editorRail]);
  useEffect(()=>{
    if(!navOpen)return;
    nav.current?.querySelector<HTMLAnchorElement>('a')?.focus();
    const onEscape=(e:KeyboardEvent)=>{if(e.key==='Escape'){setNavOpen(false);toggle.current?.focus();}};
    document.addEventListener('keydown',onEscape);return()=>document.removeEventListener('keydown',onEscape);
  },[navOpen]);
  // Typed content editing has a dedicated rail, not the general site
  // directory navigation. The portal mount remains stable when collapsed.
  if(editorRail)return <div ref={railShell} className={'kern-admin kern-studio studio-editor-mode studio-editor-rail-mode'+(editorRail.open?'':' studio-editor-rail-collapsed')}>
    <a className="kern-admin-skip studio-skip" href={'#'+mainId}>Skip to editor</a>
    <header ref={railTopbar} className="studio-topbar studio-editor-topbar"><div className="studio-topbar-content">{topbar}</div><AccountMenu/></header>
    <aside id="studio-editor-rail" className="studio-editor-rail" aria-label="Editing tools" hidden={!editorRail.open}
      onKeyDown={e=>{if(e.key==='Escape'&&!e.defaultPrevented&&window.matchMedia('(max-width:900px)').matches&&e.currentTarget.contains(e.target as Node)&&!(e.target as Element).closest('[role=menu],[role=dialog]')){e.preventDefault();editorRail.onClose();}}}>
      <div className="studio-editor-rail-heading"><h2 id="studio-editor-rail-heading" tabIndex={-1}>Editing tools</h2><button type="button" className="studio-icon-button" aria-label="Close editing tools" onClick={editorRail.onClose}><StudioIcon name="close"/></button></div>
      <div id="kern-content-editor-rail" className="studio-editor-rail-content" ref={editorRail.onMount}/>
    </aside>
    <main id={mainId} tabIndex={-1} className="studio-main studio-main-editor">{children}</main>
  </div>;
  return <div className={'kern-admin kern-studio'+(editor?' studio-editor-mode':'')}>
    <a className="kern-admin-skip studio-skip" href={'#'+mainId}>Skip to {editor?'editor':'content'}</a>
    <aside className={'studio-nav-pane'+(navOpen?' studio-nav-open':'')} aria-label="Site workspace">
      <div className="studio-brand-line"><a className="studio-wordmark" href={canViewContent?"/admin":"/admin/profile"} aria-label="Kern Studio home">Kern<span className="studio-wordmark-dot" aria-hidden="true">.</span></a>
        {canViewContent&&<button ref={toggle} type="button" className="studio-mobile-nav studio-icon-button" aria-controls="studio-nav-items" aria-expanded={navOpen}
          aria-label={navOpen?'Close navigation':'Open navigation'} onClick={()=>setNavOpen(x=>!x)}><StudioIcon name={navOpen?'close':'menu'}/></button>}</div>
      {canViewContent&&<div id="studio-nav-items" ref={nav}>
        <p className="studio-site-label">Site workspace</p>
        <p className="studio-nav-label">Content</p>
        <nav aria-label="Content types" className="studio-nav-links">
          {types.map((type,i)=><a key={type.type} ref={i===0?el=>{firstLink.current=el;}:undefined} href={listHref(type.type)} aria-current={active===type.type&&!layoutActive&&!mediaActive&&!usersActive?'page':undefined}
            onClick={onTypeChange?e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.button===0){e.preventDefault();setNavOpen(false);onTypeChange(type.type);}}:undefined}>
            <StudioIcon name={type.type==='page'||type.type==='article'?type.type:'content'}/><span>{type.plural_label}</span>
          </a>)}
        </nav>
        {(mediaActive||document.getElementById('kern-app')?.dataset.canViewMedia==='1')&&<nav aria-label="Content resources" className="studio-nav-links"><a href="/admin/media" aria-current={mediaActive?'page':undefined}><StudioIcon name="media"/><span>Media</span></a></nav>}
        {canViewLayouts&&<><p className="studio-nav-label studio-nav-separator">Website</p>
          <nav aria-label="Website" className="studio-nav-links"><a href="/admin/layouts" aria-current={layoutActive?'page':undefined}><StudioIcon name="layout"/><span>Layouts</span></a></nav></>}
        {(canManageUsers??document.getElementById('kern-app')?.dataset.canManageUsers==='1')&&<><p className="studio-nav-label studio-nav-separator">Settings</p>
          <nav aria-label="Settings" className="studio-nav-links"><a href="/admin/users" aria-current={usersActive?'page':undefined}><StudioIcon name="users"/><span>Users</span></a></nav></>}
      </div>}
    </aside>
    <div className="studio-workspace">
      <header className="studio-topbar"><div className="studio-topbar-content">{topbar}</div><AccountMenu/></header>
      <main id={mainId} tabIndex={-1} className={editor?'studio-main studio-main-editor':'studio-main studio-main-directory'}>{children}</main>
    </div>
  </div>;
}

export function ReviewDialog({title,children,onClose,actions}:{title:string;children:React.ReactNode;onClose:()=>void;actions:React.ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null),prior=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    prior.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    dialog.current?.showModal();
    return()=>{if(dialog.current?.open)dialog.current.close();prior.current?.isConnected&&prior.current.focus();};
  },[]);
  return <dialog ref={dialog} className="studio-dialog" aria-label={title} onCancel={e=>{e.preventDefault();onClose();}}>
    <header><h2>{title}</h2><button type="button" aria-label="Dismiss dialog" className="studio-icon-button" onClick={onClose}><StudioIcon name="close"/></button></header>
    <div className="studio-dialog-body">{children}</div>
    <footer className="studio-dialog-actions">{actions}</footer>
  </dialog>;
}
