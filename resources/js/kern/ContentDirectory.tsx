import React,{useEffect,useRef,useState} from 'react';
import {ContentFields} from './ContentFields';
import {ContentApiError,contentHref,labelFor,listHref,suggestedPath,validateFields,readDirectory,archiveContent} from './content';
import type {ContentDirectory as Directory,ContentRecord,ContentTypeDescriptor,CreateContent,FieldErrors,ContentRow,ColumnDescriptor} from './content';
import type {ContentType,TypedFields} from './state.mjs';
import {PublishSelection} from './PublishSelection';
import type {PublicationReview} from './PublishSelection';
import {StudioShell,StudioIcon,ReviewDialog} from './StudioShell';
import {directoryHref,directoryScopeKey,parseDirectoryQuery} from './directory-query.mjs';
import type {DirectoryQuery,DirectorySort} from './directory-query.mjs';
import {publishSite,reconcileSite,readLatestSitePublication,contentPreviewHref} from './site-publication';
import type {SiteReceipt} from './site-publication';
import './admin-shell.css';

export function ContentNav({types,active}:{types:ContentTypeDescriptor[];active:ContentType}){
  return <nav className="kern-content-nav" aria-label="Content types">
    {types.map(d=><a href={listHref(d.type)} key={d.type} aria-current={d.type===active?'page':undefined}>
      {labelFor[d.type].many}</a>)}
  </nav>;
}

type CreateProps={descriptor:ContentTypeDescriptor;create:(input:CreateContent,signal:AbortSignal)=>Promise<ContentRecord>;
  onCancel:()=>void;onCreated:(record:ContentRecord)=>void};
function NewDraft({descriptor,create,onCancel,onCreated}:CreateProps){
  const [title,setTitle]=useState(''),[path,setPath]=useState(''),[pathEdited,setPathEdited]=useState(false);
  const [fields,setFields]=useState<TypedFields>(()=>Object.fromEntries(descriptor.fields.map(f=>[f.name,''])));
  const [errors,setErrors]=useState<FieldErrors>({}),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [unconfirmed,setUnconfirmed]=useState(false);
  const ctrl=useRef<AbortController|null>(null),titleField=useRef<HTMLDialogElement|null>(null);
  const allowUnload=useRef(false);
  const dirty=!!(title||path||Object.values(fields).some(Boolean));
  useEffect(()=>{
    titleField.current?.showModal();
    titleField.current?.querySelector<HTMLInputElement>('input[name=title]')?.focus();
    return ()=>ctrl.current?.abort();
  },[]);
  useEffect(()=>{
    if(!dirty&&!busy)return;
    const warn=(e:BeforeUnloadEvent)=>{if(!allowUnload.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty,busy]);

  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(ctrl.current||unconfirmed)return;
    const validation=validateFields(descriptor,title,path,fields);setErrors(validation);
    if(Object.keys(validation).length){setMessage('Review the highlighted fields before creating the draft.');return;}
    const operation=new AbortController();ctrl.current=operation;
    setBusy(true);setMessage('');
    try{
      const result=await create({type:descriptor.type,title,path,fields:{...fields},contract_version:1},operation.signal);
      if(!operation.signal.aborted){allowUnload.current=true;onCreated(result);}
    }catch(error){
      if(!operation.signal.aborted){
        if(error instanceof ContentApiError){setErrors(error.fieldErrors);setMessage(error.message);setUnconfirmed(error.status>=500);}
        else {setMessage('Creation was not confirmed. Check the content list before trying again.');setUnconfirmed(true);}
      }
    }finally{if(ctrl.current===operation){ctrl.current=null;setBusy(false);}}
  }
  function cancel(){
    if(busy)return;
    if(dirty&&!window.confirm('Discard this unfinished draft?'))return;
    allowUnload.current=true;onCancel();
  }

  return <dialog className="studio-dialog" aria-labelledby="new-draft-heading" ref={titleField} onCancel={e=>{e.preventDefault();cancel();}}>
    <header><h2 id="new-draft-heading">New {labelFor[descriptor.type].one.toLowerCase()}</h2><button type="button" className="studio-icon-button" aria-label="Close new draft" disabled={busy} onClick={cancel}><StudioIcon name="close"/></button></header>
    <div className="studio-dialog-body"><p>Start with the details. The editor opens after the draft is saved.</p>
    {message&&<p role="alert" className="kern-admin-error">{message}</p>}
    <form onSubmit={submit} aria-busy={busy}>
      <ContentFields descriptor={descriptor} title={title} path={path} fields={fields} errors={errors}
        onTitle={value=>{setTitle(value);if(!pathEdited)setPath(suggestedPath(descriptor.type,value));}}
        onPath={value=>{setPath(value);setPathEdited(true);}}
        onField={(name,value)=>setFields(f=>({...f,[name]:value}))} readOnly={busy||unconfirmed} idPrefix="new-content"/>
      <div className="kern-form-actions">
        <button type="submit" className="kern-admin-primary" disabled={busy||unconfirmed}>Create draft</button>
        <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
        {unconfirmed&&<a className="kern-admin-action" href={listHref(descriptor.type)}>Check content list</a>}
        {busy&&<span role="status">Creating draft…</span>}
      </div>
    </form>
  </div></dialog>;
}
function dateLabel(date:string){const parsed=new Date(date);return Number.isNaN(parsed.valueOf())?'Not available':parsed.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});}
const coreColumns:ColumnDescriptor[]=[
  {key:'title',label:'Title',sortable:true},{key:'path',label:'Path',sortable:true},
  {key:'status',label:'Live / draft',sortable:false},{key:'updated_at',label:'Modified',sortable:true},
];
const eligiblePublish=(row:ContentRow)=>row.status==='archived'?!!row.capabilities.can_publish_archive:
  row.capabilities.can_publish&&row.draft_revision_id!==row.published_revision_id;
const eligibleArchive=(row:ContentRow)=>row.status!=='archived'&&!!row.capabilities.can_archive&&!['/','/404','/kern-fixture'].includes(row.path);
const selectable=(row:ContentRow)=>eligibleArchive(row)||eligiblePublish(row);
const scope=(q:DirectoryQuery)=>[q.type,q.status,q.publication,q.q].join('\0');
function rememberScroll(q:DirectoryQuery,id?:string){try{sessionStorage.setItem('kern-studio-scroll:'+directoryScopeKey(q),JSON.stringify({y:window.scrollY,id}));}catch{}}
function restoreScroll(q:DirectoryQuery){try{const key='kern-studio-scroll:'+directoryScopeKey(q),value=sessionStorage.getItem(key);if(value!==null){sessionStorage.removeItem(key);const state=JSON.parse(value);requestAnimationFrame(()=>{const row=typeof state.id==='string'?Array.from(document.querySelectorAll<HTMLElement>('[data-studio-row-id]')).find(el=>el.dataset.studioRowId===state.id):undefined;(row??document.getElementById('main-content'))?.focus({preventScroll:true});window.scrollTo(0,Math.max(0,Number(state.y)||0));});}}catch{}}
function optionalColumns(descriptor:ContentTypeDescriptor){return (descriptor.columns??[]).filter(c=>c.key.startsWith('fields.'));}
function preferredColumns(descriptor:ContentTypeDescriptor){
  const allowed=optionalColumns(descriptor).map(c=>c.key);
  try{const value=JSON.parse(sessionStorage.getItem('kern-studio-cols:'+descriptor.type)??'null');if(Array.isArray(value))return allowed.filter(key=>value.includes(key));}catch{}
  return allowed;
}
function StatusCell({row}:{row:ContentRow}){
  const live=!!row.published_revision_id;
  const changed=live&&row.published_revision_id!==row.draft_revision_id;
  return <div className="studio-status-lines">
    <span className={'studio-status-live'+(live?' is-live':'')}>{live?'Live':'Not live'}</span>
    <span className={'studio-status-draft'+(changed?' is-dirty':'')}>{row.status==='archived'?'Archived':!live?'Draft saved':changed?'Unpublished changes':'In sync'}</span>
  </div>;
}
type ListProps={directory:Directory;initialQuery:DirectoryQuery;create:(input:CreateContent,signal:AbortSignal)=>Promise<ContentRecord>;
  onCreated:(record:ContentRecord,returnHref:string)=>void;latestPublication:SiteReceipt|null|undefined;
  canViewLayouts?:boolean;canPublishLayouts?:boolean;themeVersion?:string};
export function ContentList({directory:initial,initialQuery,create,onCreated,latestPublication,canViewLayouts,canPublishLayouts,themeVersion}:ListProps){
  const [query,setQuery]=useState(initialQuery),[directory,setDirectory]=useState(initial);
  const [latest,setLatest]=useState(latestPublication),[loading,setLoading]=useState(false),[loadError,setLoadError]=useState('');
  const [search,setSearch]=useState(query.q),[notice,setNotice]=useState('');
  const [selected,setSelected]=useState<Map<string,ContentRow>>(new Map()),[creating,setCreating]=useState(false);
  const [review,setReview]=useState<PublicationReview|null>(null),[actionsFor,setActionsFor]=useState<ContentRow|null>(null);
  const [archiveRows,setArchiveRows]=useState<ContentRow[]|null>(null),[archiving,setArchiving]=useState(false);
  const archiveCtrl=useRef<AbortController|null>(null),request=useRef<AbortController|null>(null);
  const newButton=useRef<HTMLButtonElement|null>(null),headerCheckbox=useRef<HTMLInputElement|null>(null),queryRef=useRef(query),abortEpoch=useRef(0);
  const [columns,setColumns]=useState(()=>preferredColumns(initial.types.find(t=>t.type===query.type)??initial.types[0]));
  const [columnsOpen,setColumnsOpen]=useState(false);
  const descriptor=directory.types.find(t=>t.type===query.type);
  const rows=directory.items;
  const pagination=directory.pagination??{page:query.page,per_page:query.per_page,total:rows.length,last_page:1};
  const canPublishContent=directory.capabilities.can_publish??(rows.some(r=>r.capabilities.can_publish||r.capabilities.can_publish_archive)||Array.from(selected.values()).some(eligiblePublish));
  const pageEligible=rows.filter(selectable),allPageSelected=pageEligible.length>0&&pageEligible.every(row=>selected.has(row.id));
  const somePageSelected=pageEligible.some(row=>selected.has(row.id))&&!allPageSelected;
  const selectedRows=[...selected.values()],selectedOnPage=rows.filter(x=>selected.has(x.id)).length;
  const shownColumns=[...coreColumns.slice(0,3),...(descriptor?optionalColumns(descriptor).filter(c=>columns.includes(c.key)):[]),coreColumns[3]];
  const href=directoryHref(query);

  useEffect(()=>{if(headerCheckbox.current)headerCheckbox.current.indeterminate=somePageSelected;},[somePageSelected]);
  useEffect(()=>{window.history.replaceState(null,'',directoryHref(initialQuery));restoreScroll(initialQuery);
    const onBack=()=>{const next=parseDirectoryQuery(window.location.search);void navigate(next,false);};
    window.addEventListener('popstate',onBack);return()=>{window.removeEventListener('popstate',onBack);request.current?.abort();archiveCtrl.current?.abort();};
  },[]);
  useEffect(()=>{
    const current=directory.types.find(t=>t.type===query.type);
    if(current)setColumns(preferredColumns(current));setColumnsOpen(false);
  },[query.type,directory.types]);

  async function refresh(next=queryRef.current){
    request.current?.abort();const ctrl=new AbortController();request.current=ctrl;const epoch=++abortEpoch.current;
    setLoading(true);setLoadError('');
    try{
      const [result,publishing]=await Promise.all([readDirectory(ctrl.signal,next),readLatestSitePublication(ctrl.signal).catch(()=>undefined)]);
      if(ctrl.signal.aborted||epoch!==abortEpoch.current)return;
      // Never label a stale response as a newly requested directory.
      if(!result.pagination){setLoadError('The server did not return a paginated content list.');return;}
      setDirectory(result);setLatest(publishing);
      if(result.pagination.page!==next.page){
        const corrected={...next,page:result.pagination.page};queryRef.current=corrected;setQuery(corrected);
        window.history.replaceState(null,'',directoryHref(corrected));setNotice('Results changed. Showing the available page.');
      }
    }catch(error){if(!ctrl.signal.aborted)setLoadError(error instanceof ContentApiError?error.message:'The requested content list could not be loaded. Retry.');}
    finally{if(request.current===ctrl){request.current=null;setLoading(false);}}
  }
  async function navigate(next:DirectoryQuery,push=true){
    const old=queryRef.current;
    if(scope(old)!==scope(next)){
      setSelected(previous=>{if(previous.size)setNotice('Selection cleared because the content filters changed.');return new Map();});
    }
    queryRef.current=next;setQuery(next);setSearch(next.q);
    if(push)window.history.pushState(null,'',directoryHref(next));
    await refresh(next);
  }
  function patch(change:Partial<DirectoryQuery>){
    void navigate({...queryRef.current,...change,page:change.page??1});
  }
  function toggle(row:ContentRow){
    if(!selectable(row))return;
    setSelected(old=>{const next=new Map(old);next.has(row.id)?next.delete(row.id):next.set(row.id,{...row});return next;});
  }
  function togglePage(){
    setSelected(old=>{const next=new Map(old);const remove=pageEligible.every(x=>next.has(x.id));
      for(const row of pageEligible)if(remove)next.delete(row.id);else next.set(row.id,{...row});return next;});
  }
  function chooseColumn(key:string){
    if(!descriptor)return;setColumns(old=>{const next=old.includes(key)?old.filter(k=>k!==key):[...old,key];
      try{sessionStorage.setItem('kern-studio-cols:'+descriptor.type,JSON.stringify(next));}catch{}return next;});
  }
  function openPublish(items:ContentRow[]){
    if(!items.length)return;
    setActionsFor(null);
    const selection=items.filter(x=>x.status!=='archived').map(x=>({id:x.id,revision_id:x.draft_revision_id}));
    const archive_ids=items.filter(x=>x.status==='archived').map(x=>x.id);
    const first=latest===null||latest?.active_release_id===null;
    const blockedReason=items.some(x=>!eligiblePublish(x))?'Selection contains already-live or unauthorized items. Review only unpublished changes or archived live removals.':
      first&&!(items.some(x=>x.path==='/'&&x.status!=='archived')&&items.some(x=>x.path==='/404'&&x.status!=='archived'))?'The first site release requires the homepage (/) and fallback (/404).':undefined;
    setReview({selection,archive_ids,theme_version:themeVersion,blockedReason,
      entries:items.map(x=>({key:x.id,title:x.title,path:x.path,revisionId:x.draft_revision_id,action:x.status==='archived'?'Remove':'Publish'}))});
  }
  function openArchive(items:ContentRow[]){setActionsFor(null);setArchiveRows(items);}
  async function confirmArchive(){
    if(!archiveRows?.length||archiveCtrl.current||archiveRows.some(x=>!eligibleArchive(x)))return;
    const ctrl=new AbortController();archiveCtrl.current=ctrl;setArchiving(true);
    const succeeded:string[]=[];const failed:string[]=[];
    for(const row of archiveRows){
      try{await archiveContent(row.id,row.draft_revision_id,ctrl.signal);succeeded.push(row.id);}
      catch{failed.push(row.title);if(ctrl.signal.aborted)break;}
    }
    if(!ctrl.signal.aborted){
      setSelected(old=>new Map(Array.from(old).filter(([id])=>!succeeded.includes(id))));
      setArchiveRows(null);setNotice(succeeded.length+' archived. '+(failed.length?'Could not confirm '+failed.join(', ')+'. Review the refreshed list.':'Live entries remain live until an explicit publication removes them.'));
      void refresh(queryRef.current);
    }
    archiveCtrl.current=null;setArchiving(false);
  }
  async function published(){setSelected(new Map());setNotice('Published the explicitly reviewed changes. Selection cleared.');await refresh(queryRef.current);}
  if(!descriptor)return <div role="alert">This content type is unavailable. <a href="/admin">Return to content</a>.</div>;
  return <StudioShell types={directory.types} active={query.type} canViewLayouts={canViewLayouts} onTypeChange={type=>void navigate({...queryRef.current,type,status:'active',publication:'',q:'',page:1})}
    topbar={<p className="studio-breadcrumb"><span>Content</span><span aria-hidden="true">/</span><strong>{labelFor[query.type].many}</strong></p>}>
    <div className="studio-heading-row">
      <div><h1>{labelFor[query.type].many}</h1><p>{loading?'Loading records…':loadError?'Unable to load records':pagination.total+' '+(pagination.total===1?labelFor[query.type].one.toLowerCase():labelFor[query.type].many.toLowerCase())}</p></div>
      {directory.capabilities.can_create&&query.status==='active'&&<button ref={newButton} className="kern-admin-primary" type="button" onClick={()=>setCreating(true)}>New {labelFor[query.type].one.toLowerCase()}</button>}
    </div>
    <div className="studio-list-tools">
      <form className="studio-form-controls" onSubmit={event=>{event.preventDefault();patch({q:search});}}>
        <div className="studio-search-group"><label className="studio-field-label" htmlFor="studio-search">Search content</label>
          <div className="studio-search-input-wrap"><StudioIcon name="search"/><input className="studio-input" id="studio-search" type="search" value={search} maxLength={120}
            placeholder="Search title or path" onChange={e=>setSearch(e.currentTarget.value)}/><button className="studio-button" type="submit">Search</button></div></div>
        <label className="studio-filter-group"><span className="studio-field-label">Lifecycle</span><select className="studio-select" value={query.status} onChange={e=>patch({status:e.currentTarget.value as DirectoryQuery['status']})}><option value="active">Active</option><option value="archived">Archived</option></select></label>
        <label className="studio-filter-group"><span className="studio-field-label">Publication</span><select className="studio-select" value={query.publication} onChange={e=>patch({publication:e.currentTarget.value as DirectoryQuery['publication']})}><option value="">All states</option><option value="draft">Draft only</option><option value="live">Live and in sync</option><option value="changed">Unpublished changes</option></select></label>
        <button type="button" className="studio-button studio-secondary" disabled={!query.q&&!query.publication&&query.status==='active'} onClick={()=>patch({q:'',publication:'',status:'active'})}>Clear filters</button>
        {optionalColumns(descriptor).length>0&&<details className="studio-columns" open={columnsOpen} onToggle={e=>setColumnsOpen(e.currentTarget.open)}><summary className="studio-button">Columns <StudioIcon name="chevron" size={14}/></summary>
          <div className="studio-columns-panel">{optionalColumns(descriptor).map(col=><label key={col.key}><input type="checkbox" checked={columns.includes(col.key)} onChange={()=>chooseColumn(col.key)}/>{col.label}</label>)}</div></details>}
      </form>
    </div>
    {notice&&<p role="status" className="studio-status-text">{notice}</p>}
    {selectedRows.length>0&&<div className="studio-selection-banner"><p role="status">{selectedRows.length} selected{selectedRows.length!==selectedOnPage?' · '+(selectedRows.length-selectedOnPage)+' off this page':''}</p>
      <button className="studio-button" type="button" disabled={selectedRows.some(x=>!eligiblePublish(x))||loading||!!loadError} onClick={()=>openPublish(selectedRows)}>Review selected changes</button>
      <button className="studio-button" type="button" disabled={selectedRows.some(x=>!eligibleArchive(x))||loading||!!loadError} onClick={()=>openArchive(selectedRows)}>Archive selected…</button>
      <button className="studio-button studio-secondary" type="button" onClick={()=>{setSelected(new Map());setNotice('Selection cleared.');}}>Clear selection</button>
    </div>}
    <PublishSelection latest={latest} canPublishContent={canPublishContent} canPublishLayouts={canPublishLayouts}
      review={review} onCloseReview={()=>setReview(null)} onPublished={()=>void published()} publish={publishSite} reconcile={reconcileSite}/>
    {loading?<div className="studio-loading" role="status" aria-live="polite">Loading {labelFor[query.type].many.toLowerCase()}…<div aria-hidden="true" className="studio-skeleton"/><div aria-hidden="true" className="studio-skeleton"/><div aria-hidden="true" className="studio-skeleton"/></div>:
      loadError?<div className="studio-error-state" role="alert"><h2>Content unavailable</h2><p>{loadError}</p><button className="studio-button" type="button" onClick={()=>void refresh()}>Retry</button></div>:
      rows.length===0?<section className="studio-empty-state"><h2>{query.q||query.publication?'No matching records':'No '+labelFor[query.type].many.toLowerCase()+' yet'}</h2><p>{query.q||query.publication?'Try a different search or clear filters.':query.status==='archived'?'Archived items will appear here.':directory.capabilities.can_create?'Create a draft to start adding content.':'You do not have access to create new content.'}</p>
        {query.q||query.publication?<button type="button" className="studio-button" onClick={()=>patch({q:'',publication:''})}>Clear filters</button>:null}</section>:
      <div className="studio-table-frame">
        <div className="studio-table-region" role="region" aria-label={labelFor[query.type].many+' list'} tabIndex={0}>
          <table className="studio-table"><thead><tr>
            <th className="studio-select-col" scope="col"><label className="studio-checkbox-target"><input ref={headerCheckbox} type="checkbox" aria-label="Select all items on this page" checked={allPageSelected} disabled={!pageEligible.length} onChange={togglePage}/></label></th>
            {shownColumns.map(col=><th key={col.key} scope="col" aria-sort={query.sort===col.key?(query.direction==='asc'?'ascending':'descending'):undefined}>
              {col.sortable?<button className="studio-sort-button" type="button" aria-label={'Sort by '+col.label} onClick={()=>patch({sort:col.key as DirectorySort,direction:query.sort===col.key&&query.direction==='asc'?'desc':'asc'})}>{col.label}{query.sort===col.key&&<span aria-hidden="true">{query.direction==='asc'?'↑':'↓'}</span>}</button>:col.label}
            </th>)}<th scope="col"><span className="kern-sr-only">Row actions</span></th>
          </tr></thead><tbody>{rows.map(row=><tr key={row.id} data-selected={selected.has(row.id)}>
            <td className="studio-select-col"><label className="studio-checkbox-target"><input type="checkbox" checked={selected.has(row.id)} disabled={!selectable(row)} aria-label={'Select '+row.title+' ('+row.path+')'} onChange={()=>toggle(row)}/></label></td>
            {shownColumns.map(col=>col.key==='title'?<th scope="row" key={col.key}><a className="studio-row-title" href={contentHref(row.id,href)} data-studio-row-id={row.id} onClick={()=>rememberScroll(query,row.id)}>{row.title}</a></th>:
              col.key==='path'?<td className="studio-path" key={col.key}>{row.path}</td>:
              col.key==='status'?<td key={col.key}><StatusCell row={row}/></td>:
              col.key==='updated_at'?<td className="studio-date" key={col.key}><time dateTime={row.updated_at}>{dateLabel(row.updated_at)}</time></td>:
              <td key={col.key}>{row.fields?.[col.key.slice(7)]??'—'}</td>)}
            <td><button className="studio-icon-button studio-secondary" type="button" aria-label={'Actions for '+row.title+' ('+row.path+')'} onClick={()=>setActionsFor(row)}><StudioIcon name="more"/></button></td>
          </tr>)}</tbody></table>
        </div>
        <div className="studio-pagination">
          <span>Showing {(pagination.page-1)*pagination.per_page+1}–{Math.min(pagination.total,(pagination.page-1)*pagination.per_page+rows.length)} of {pagination.total}</span>
          <div className="studio-pagination-controls">
            <label>Rows <select className="studio-select" aria-label="Rows per page" value={query.per_page} onChange={e=>patch({per_page:Number(e.currentTarget.value) as DirectoryQuery['per_page']})}>{[10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
            <button type="button" className="studio-button" disabled={pagination.page<=1} onClick={()=>patch({page:pagination.page-1})}>Previous</button>
            <span>Page {pagination.page} of {pagination.last_page}</span>
            <button type="button" className="studio-button" disabled={pagination.page>=pagination.last_page} onClick={()=>patch({page:pagination.page+1})}>Next</button>
          </div>
        </div>
      </div>}
    {creating&&<NewDraft descriptor={descriptor} create={create} onCreated={record=>{rememberScroll(query,record.id);onCreated(record,href);}}
      onCancel={()=>{setCreating(false);requestAnimationFrame(()=>newButton.current?.focus());}}/>}
    {actionsFor&&<ReviewDialog title={'Actions for '+actionsFor.title} onClose={()=>setActionsFor(null)}
      actions={<button type="button" className="studio-button" onClick={()=>setActionsFor(null)}>Close</button>}>
      <p>{actionsFor.path}</p><div className="studio-row-action-list">
        <a className="studio-button" href={contentHref(actionsFor.id,href)} onClick={()=>rememberScroll(query,actionsFor.id)}>{actionsFor.capabilities.can_edit?'Edit':'View details'}</a>
        <a className="studio-button" href={contentPreviewHref(actionsFor.id,actionsFor.draft_revision_id)+(themeVersion?'?theme_version='+encodeURIComponent(themeVersion):'')} target="_blank" rel="noopener noreferrer">Preview saved revision <StudioIcon name="external" size={14}/></a>
        {eligiblePublish(actionsFor)&&<button className="studio-button" type="button" onClick={()=>openPublish([actionsFor])}>{actionsFor.status==='archived'?'Review public removal…':'Publish…'}</button>}
        {eligibleArchive(actionsFor)&&<button className="studio-button studio-danger" type="button" onClick={()=>openArchive([actionsFor])}>Archive…</button>}
      </div>
    </ReviewDialog>}
    {archiveRows&&<ReviewDialog title="Review archive" onClose={()=>{if(!archiving)setArchiveRows(null);}}
      actions={<><button className="studio-button" type="button" disabled={archiving} onClick={()=>setArchiveRows(null)}>Cancel</button>
        <button className="studio-button studio-danger" type="button" disabled={archiving||archiveRows.some(x=>!eligibleArchive(x))} onClick={()=>void confirmArchive()}>Archive {archiveRows.length} {archiveRows.length===1?'item':'items'}</button></>}>
      <p>Archive removes records from the active directory, not the public site. Live pages require a separate explicit publication of their removal. This is not deletion.</p>
      <ul className="studio-review-list">{archiveRows.map(x=><li key={x.id}>{x.title}<small>{x.path} · saved revision {x.draft_revision_id}</small></li>)}</ul>
      {archiving&&<p role="status">Archiving exact reviewed items…</p>}
    </ReviewDialog>}
  </StudioShell>;
}
