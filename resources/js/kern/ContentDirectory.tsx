import React,{useEffect,useRef,useState} from 'react';
import {ContentFields} from './ContentFields';
import {ContentApiError,contentHref,listHref,suggestedPath,validateFields,readDirectory,readContentTypes,archiveContent} from './content';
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
import {BasketBanner,useReviewBasket,contentRef,basketKey,resolveBasket,resolveContent} from './review-basket';
import type {BasketRef} from './review-basket';
import {readSiteTheme} from './layouts';

export function ContentNav({types,active}:{types:ContentTypeDescriptor[];active:ContentType}){
  return <nav className="kern-content-nav" aria-label="Content types">
    {types.map(d=><a href={listHref(d.type)} key={d.type} aria-current={d.type===active?'page':undefined}>
      {d.plural_label}</a>)}
  </nav>;
}

type CreateProps={descriptor:ContentTypeDescriptor;create:(input:CreateContent,signal:AbortSignal)=>Promise<ContentRecord>;
  onCancel:()=>void;onCreated:(record:ContentRecord)=>void};
function NewDraft({descriptor,create,onCancel,onCreated}:CreateProps){
  const [title,setTitle]=useState(''),[path,setPath]=useState(''),[pathEdited,setPathEdited]=useState(false);
  const [fields,setFields]=useState<TypedFields>(()=>Object.fromEntries(descriptor.fields.filter(f=>f.required).map(f=>[f.name,''])));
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
    <header><h2 id="new-draft-heading">New {descriptor.label.toLowerCase()}</h2><button type="button" className="studio-icon-button" aria-label="Close new draft" disabled={busy} onClick={cancel}><StudioIcon name="close"/></button></header>
    <div className="studio-dialog-body"><p>Start with the details. The editor opens after the draft is saved.</p>
    {message&&<p role="alert" className="kern-admin-error">{message}</p>}
    <form onSubmit={submit} aria-busy={busy}>
      <ContentFields descriptor={descriptor} title={title} path={path} fields={fields} errors={errors}
        onTitle={value=>{setTitle(value);if(!pathEdited)setPath(suggestedPath(descriptor,value));}}
        onPath={value=>{setPath(value);setPathEdited(true);}}
        onField={(name,value)=>setFields(old=>{const next={...old};if(value===''&&descriptor.fields.find(f=>f.name===name)?.required===false)delete next[name];else next[name]=value;return next;})} readOnly={busy||unconfirmed} idPrefix="new-content"/>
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
  const [activeThemeVersion,setActiveThemeVersion]=useState(themeVersion);
  const [latest,setLatest]=useState(latestPublication),[loading,setLoading]=useState(false),[loadError,setLoadError]=useState('');
  const [search,setSearch]=useState(query.q),[notice,setNotice]=useState('');
  const basket=useReviewBasket(),[creating,setCreating]=useState(false),[resolving,setResolving]=useState(false);
  const [review,setReview]=useState<PublicationReview|null>(null),[actionsFor,setActionsFor]=useState<ContentRow|null>(null);
  const [archiveRows,setArchiveRows]=useState<ContentRow[]|null>(null),[archiving,setArchiving]=useState(false);
  const archiveCtrl=useRef<AbortController|null>(null),request=useRef<AbortController|null>(null);
  const newButton=useRef<HTMLButtonElement|null>(null),headerCheckbox=useRef<HTMLInputElement|null>(null),queryRef=useRef(query),registeredTypes=useRef(initial.types.map(d=>d.type)),abortEpoch=useRef(0);
  const [columns,setColumns]=useState(()=>preferredColumns(initial.types.find(t=>t.type===query.type)??initial.types[0]));
  const [columnsOpen,setColumnsOpen]=useState(false);
  const descriptor=directory.types.find(t=>t.type===query.type);
  const rows=directory.items;
  const pagination=directory.pagination??{page:query.page,per_page:query.per_page,total:rows.length,last_page:1};
  const canPublishContent=directory.capabilities.can_publish??(rows.some(r=>r.capabilities.can_publish||r.capabilities.can_publish_archive));
  const pageEligible=descriptor?.active===false?[]:rows.filter(selectable),allPageSelected=pageEligible.length>0&&pageEligible.every(row=>basket.has(row.id));
  const somePageSelected=pageEligible.some(row=>basket.has(row.id))&&!allPageSelected;
  const shownColumns=[...coreColumns.slice(0,3),...(descriptor?optionalColumns(descriptor).filter(c=>columns.includes(c.key)):[]),coreColumns[3]];
  const href=directoryHref(query);

  useEffect(()=>{if(!canPublishContent&&!canPublishLayouts&&basket.refs.length)basket.clear();},[canPublishContent,canPublishLayouts]);
  useEffect(()=>{if(headerCheckbox.current)headerCheckbox.current.indeterminate=somePageSelected;},[somePageSelected]);
  useEffect(()=>{window.history.replaceState(null,'',directoryHref(initialQuery));restoreScroll(initialQuery);
    const onBack=()=>{const next=parseDirectoryQuery(window.location.search,registeredTypes.current);void navigate(next,false);};
    window.addEventListener('popstate',onBack);return()=>{window.removeEventListener('popstate',onBack);request.current?.abort();archiveCtrl.current?.abort();};
  },[]);
  useEffect(()=>{
    const current=directory.types.find(t=>t.type===query.type);
    if(current){setColumns(preferredColumns(current));document.title=current.plural_label+' · Kern Studio';}setColumnsOpen(false);
  },[query.type,directory.types]);

  async function refresh(next=queryRef.current){
    request.current?.abort();const ctrl=new AbortController();request.current=ctrl;const epoch=++abortEpoch.current;
    setLoading(true);setLoadError('');
    try{
      const [result,publishing,approvedTheme]=await Promise.all([readDirectory(ctrl.signal,next),readLatestSitePublication(ctrl.signal).catch(()=>undefined),readSiteTheme(ctrl.signal).catch(()=>undefined)]);
      if(ctrl.signal.aborted||epoch!==abortEpoch.current)return;
      // Never label a stale response as a newly requested directory.
      if(!result.pagination){setLoadError('The server did not return a paginated content list.');return;}
      registeredTypes.current=result.types.map(d=>d.type);setDirectory(result);setLatest(publishing);setActiveThemeVersion(approvedTheme?.theme_version);
      if(result.pagination.page!==next.page){
        const corrected={...next,page:result.pagination.page};queryRef.current=corrected;setQuery(corrected);
        window.history.replaceState(null,'',directoryHref(corrected));setNotice('Results changed. Showing the available page.');
      }
    }catch(error){if(!ctrl.signal.aborted)setLoadError(error instanceof ContentApiError?error.message:'The requested content list could not be loaded. Retry.');}
    finally{if(request.current===ctrl){request.current=null;setLoading(false);}}
  }
  async function navigate(next:DirectoryQuery,push=true){
    queryRef.current=next;setQuery(next);setSearch(next.q);
    if(push)window.history.pushState(null,'',directoryHref(next));
    await refresh(next);
  }
  function patch(change:Partial<DirectoryQuery>){
    void navigate({...queryRef.current,...change,page:change.page??1});
  }
  function toggle(row:ContentRow){if(descriptor?.active!==false&&selectable(row)||basket.has(row.id))basket.toggle(contentRef(row),row.title);}
  function togglePage(){basket.toggleAll(pageEligible.map(r=>({ref:contentRef(r),label:r.title})));}
  function chooseColumn(key:string){
    if(!descriptor)return;setColumns(old=>{const next=old.includes(key)?old.filter(k=>k!==key):[...old,key];
      try{sessionStorage.setItem('kern-studio-cols:'+descriptor.type,JSON.stringify(next));}catch{}return next;});
  }
  async function openPublish(items:ContentRow[]|null){
    const refs=items?items.map(contentRef):basket.refs;
    if(!refs.length||resolving)return;
    setActionsFor(null);setResolving(true);
    try{
      // Re-read the active registry/theme at review time rather than accidentally
      // requesting the version present when this mounted directory opened.
      const [approvedTheme,publishing,registered]=await Promise.all([readSiteTheme(),readLatestSitePublication(),readContentTypes()]);
      setActiveThemeVersion(approvedTheme.theme_version);setLatest(publishing);registeredTypes.current=registered.map(d=>d.type);
      const result=await resolveBasket(refs,publishing,approvedTheme.theme_version,registered);
      if(result.unauthorized.length)basket.remove(result.unauthorized);
      setReview(result.review);
    }catch{setNotice('The selected revisions could not be verified. Retry before publishing.');}
    finally{setResolving(false);}
  }
  async function openSelectedArchive(){
    if(resolving||basket.refs.some(r=>r.kind!=='content'))return;
    setResolving(true);
    try{const records=await Promise.all(basket.refs.map(r=>resolveContent(r as Extract<BasketRef,{kind:'content'}>)));
      if(records.some(r=>!eligibleArchive(r)))throw new Error('One or more selections cannot be archived. Remove protected or unauthorized items.');
      openArchive(records);
    }catch(e){setNotice(e instanceof Error?e.message:'The selections could not be verified.');}
    finally{setResolving(false);}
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
      basket.remove(succeeded);
      setArchiveRows(null);setNotice(succeeded.length+' archived. '+(failed.length?'Could not confirm '+failed.join(', ')+'. Review the refreshed list.':'Live entries remain live until an explicit publication removes them.'));
      void refresh(queryRef.current);
    }
    archiveCtrl.current=null;setArchiving(false);
  }
  async function published(){basket.clear();setNotice('Published the explicitly reviewed changes. Selection cleared.');await refresh(queryRef.current);}
  if(!descriptor)return <div role="alert">This content type is unavailable. <a href="/admin">Return to content</a>.</div>;
  return <StudioShell types={directory.types} active={query.type} canViewLayouts={canViewLayouts} onTypeChange={type=>void navigate({...queryRef.current,type,status:'active',publication:'',q:'',page:1})}
    topbar={<p className="studio-breadcrumb"><span>Content</span><span aria-hidden="true">/</span><strong>{descriptor.plural_label}</strong></p>}>
    <div className="studio-heading-row">
      <div><h1>{descriptor.plural_label}</h1><p>{loading?'Loading records…':loadError?'Unable to load records':pagination.total+' '+(pagination.total===1?descriptor.label.toLowerCase():descriptor.plural_label.toLowerCase())}</p></div>
      {directory.capabilities.can_create&&descriptor.active!==false&&query.status==='active'&&<button ref={newButton} className="kern-admin-primary" type="button" onClick={()=>setCreating(true)}>New {descriptor.label.toLowerCase()}</button>}
    </div>
    {descriptor.active===false&&<p role="status" className="studio-context-notice">Unavailable in active theme. Existing records are retained for review. Creation, editing and publication require reactivating a compatible approved theme.</p>}
    <div className="studio-list-tools">
      <form className="studio-form-controls" onSubmit={event=>{event.preventDefault();patch({q:search});}}>
        <div className="studio-search-group"><label className="studio-field-label" htmlFor="studio-search">Search content</label>
          <div className="studio-search-input-wrap"><StudioIcon name="search"/><input className="studio-input" id="studio-search" type="search" value={search} maxLength={120}
            placeholder="Search title or path" onChange={e=>setSearch(e.currentTarget.value)}/><button className="studio-button" type="submit">Search</button></div></div>
        <label className="studio-filter-group"><span className="studio-field-label">Lifecycle</span><select className="studio-select" aria-label="Lifecycle" value={query.status} onChange={e=>patch({status:e.currentTarget.value as DirectoryQuery['status']})}><option value="active">Active</option><option value="archived">Archived</option></select></label>
        <label className="studio-filter-group"><span className="studio-field-label">Publication</span><select className="studio-select" aria-label="Publication" value={query.publication} onChange={e=>patch({publication:e.currentTarget.value as DirectoryQuery['publication']})}><option value="">All states</option><option value="draft">Draft only</option><option value="live">Live and in sync</option><option value="changed">Unpublished changes</option></select></label>
        <button type="button" className="studio-button studio-secondary" disabled={!query.q&&!query.publication&&query.status==='active'} onClick={()=>patch({q:'',publication:'',status:'active'})}>Clear filters</button>
        {optionalColumns(descriptor).length>0&&<details className="studio-columns" open={columnsOpen} onToggle={e=>setColumnsOpen(e.currentTarget.open)}><summary className="studio-button">Columns <StudioIcon name="chevron" size={14}/></summary>
          <div className="studio-columns-panel">{optionalColumns(descriptor).map(col=><label key={col.key}><input type="checkbox" checked={columns.includes(col.key)} onChange={()=>chooseColumn(col.key)}/>{col.label}</label>)}</div></details>}
      </form>
    </div>
    {notice&&<p role="status" className="studio-status-text">{notice}</p>}
    {(canPublishContent||canPublishLayouts)&&<BasketBanner types={directory.types} basket={basket} shownKeys={rows.map(x=>x.id)} disabled={loading||!!loadError||resolving}
      onReview={()=>void openPublish(null)} onArchive={()=>void openSelectedArchive()}/>}
    {resolving&&<p role="status" className="studio-status-text">Verifying exact selected revisions…</p>}
    <PublishSelection latest={latest} canPublishContent={canPublishContent} canPublishLayouts={canPublishLayouts}
      review={review} onCloseReview={()=>setReview(null)} onPublished={()=>void published()} publish={publishSite} reconcile={reconcileSite}/>
    {loading?<div className="studio-loading" role="status" aria-live="polite">Loading {descriptor.plural_label.toLowerCase()}…<div aria-hidden="true" className="studio-skeleton"/><div aria-hidden="true" className="studio-skeleton"/><div aria-hidden="true" className="studio-skeleton"/></div>:
      loadError?<div className="studio-error-state" role="alert"><h2>Content unavailable</h2><p>{loadError}</p><button className="studio-button" type="button" onClick={()=>void refresh()}>Retry</button></div>:
      rows.length===0?<section className="studio-empty-state"><h2>{query.q||query.publication?'No matching records':'No '+descriptor.plural_label.toLowerCase()+' yet'}</h2><p>{query.q||query.publication?'Try a different search or clear filters.':query.status==='archived'?'Archived items will appear here.':directory.capabilities.can_create&&descriptor.active!==false?'Create a draft to start adding content.':'You do not have access to create new content.'}</p>
        {query.q||query.publication?<button type="button" className="studio-button" onClick={()=>patch({q:'',publication:''})}>Clear filters</button>:null}</section>:
      <div className="studio-table-frame">
        <p id="studio-table-scroll-hint" className="studio-table-scroll-hint">Scroll horizontally for publication state, modified date and row actions.</p>
        <div className="studio-table-region" role="region" aria-label={descriptor.plural_label+' list'} aria-describedby="studio-table-scroll-hint" tabIndex={0}>
          <table className="studio-table"><thead><tr>
            <th className="studio-select-col" scope="col"><label className="studio-checkbox-target"><input ref={headerCheckbox} type="checkbox" aria-label="Select all items on this page" checked={allPageSelected} disabled={!pageEligible.length} onChange={togglePage}/></label></th>
            {shownColumns.map(col=><th key={col.key} scope="col" aria-sort={query.sort===col.key?(query.direction==='asc'?'ascending':'descending'):undefined}>
              {col.sortable?<button className="studio-sort-button" type="button" aria-label={'Sort by '+col.label} onClick={()=>patch({sort:col.key as DirectorySort,direction:query.sort===col.key&&query.direction==='asc'?'desc':'asc'})}>{col.label}{query.sort===col.key&&<span aria-hidden="true">{query.direction==='asc'?'↑':'↓'}</span>}</button>:col.label}
            </th>)}<th scope="col"><span className="kern-sr-only">Row actions</span></th>
          </tr></thead><tbody>{rows.map(row=><tr key={row.id} data-selected={basket.has(row.id)}>
            <td className="studio-select-col"><label className="studio-checkbox-target"><input type="checkbox" checked={basket.has(row.id)} disabled={(descriptor.active===false||!selectable(row))&&!basket.has(row.id)} aria-label={'Select '+row.title+' ('+row.path+')'} onChange={()=>toggle(row)}/></label></td>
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
        <a className="studio-button" href={contentHref(actionsFor.id,href)} onClick={()=>rememberScroll(query,actionsFor.id)}>{descriptor.active!==false&&actionsFor.capabilities.can_edit?'Edit':'View details'}</a>
        {activeThemeVersion?<a className="studio-button" href={contentPreviewHref(actionsFor.id,actionsFor.draft_revision_id)+'?theme_version='+encodeURIComponent(activeThemeVersion)} target="_blank" rel="noopener noreferrer">Preview saved revision <StudioIcon name="external" size={14}/></a>:<button className="studio-button" type="button" disabled>Preview unavailable: refresh active theme</button>}
        {descriptor.active!==false&&eligiblePublish(actionsFor)&&<button className="studio-button" type="button" onClick={()=>openPublish([actionsFor])}>{actionsFor.status==='archived'?'Review public removal…':'Publish…'}</button>}
        {descriptor.active!==false&&eligibleArchive(actionsFor)&&<button className="studio-button studio-danger" type="button" onClick={()=>openArchive([actionsFor])}>Archive…</button>}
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
