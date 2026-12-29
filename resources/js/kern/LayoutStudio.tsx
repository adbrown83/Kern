import React,{useCallback,useEffect,useRef,useState} from 'react';
import {StudioShell,StudioIcon,ReviewDialog} from './StudioShell';
import {PublishSelection} from './PublishSelection';
import type {PublicationReview} from './PublishSelection';
import {layoutHref,layoutPreviewHref,readLayout,saveLayout,resetLayout} from './layouts';
import type {LayoutDirectory,LayoutEntry,SiteTheme,ThemeStylesheet} from './layouts';
import {publishSite,reconcileSite,readLatestSitePublication} from './site-publication';
import type {SiteReceipt,LayoutKind} from './site-publication';
import type {ContentTypeDescriptor} from './content';
import {ContentApiError} from './content';
import './studio.css';
import {BasketBanner,useReviewBasket,layoutRef,basketKey,resolveBasket} from './review-basket';
function modeName(kind:LayoutKind){return kind==='template'?'Template':'Shared part';}
function LayoutVersionPicker({theme,onSelect}:{theme:SiteTheme;onSelect:(value:string)=>void}){
  const versions=theme.available_versions??[];
  if(versions.length<2)return <p className="studio-status-text">Theme version {theme.theme_version}</p>;
  return <label className="studio-filter-group"><span className="studio-field-label">Theme version</span>
    <select className="studio-select" aria-label="Theme version" value={theme.theme_version} onChange={e=>onSelect(e.currentTarget.value)}>
      {versions.map(v=><option key={v.version} value={v.version}>{v.version}</option>)}
    </select></label>;
}
export function LayoutList({directory,types,latest}:{
  directory:LayoutDirectory;types:ContentTypeDescriptor[];latest:SiteReceipt|null|undefined}){
  const theme=directory.theme,entries=directory.entries,basket=useReviewBasket();
  const [review,setReview]=useState<PublicationReview|null>(null),[checking,setChecking]=useState(false),[reviewError,setReviewError]=useState('');
  useEffect(()=>{if(!theme.capabilities.can_publish_layouts&&basket.refs.length)basket.clear();},[theme.capabilities.can_publish_layouts]);
  async function reviewBasket(){if(checking||!basket.refs.length)return;setChecking(true);setReviewError('');
    try{const result=await resolveBasket(basket.refs,latest,theme.theme_version,types);if(result.unauthorized.length)basket.remove(result.unauthorized);setReview(result.review);}
    catch{setReviewError('Could not verify the selected exact revisions. Retry before publishing.');}
    finally{setChecking(false);}
  }
  return <StudioShell types={types} layoutActive canViewLayouts={theme.capabilities.can_view_layouts}
    topbar={<p className="studio-breadcrumb">Website <span aria-hidden="true">/</span><strong>Layouts</strong></p>}>
    <div className="studio-heading-row"><div><h1>Layouts</h1><p>Developer-defined templates and shared parts. Overrides are saved as drafts, not live changes.</p></div>
      <LayoutVersionPicker theme={theme} onSelect={version=>window.location.assign('/admin/layouts?theme_version='+encodeURIComponent(version))}/></div>
    {theme.available_versions&&theme.available_versions.length>1&&<p className="studio-status-text">Review a specific theme version; selecting a version does not activate it.</p>}
    {theme.capabilities.can_publish_layouts&&<BasketBanner types={types} basket={basket} shownKeys={entries.map(x=>x.kind+':'+x.id)} disabled={checking}
      onReview={()=>void reviewBasket()}/>}
    {checking&&<p role="status">Verifying exact selected revisions…</p>}{reviewError&&<p role="alert">{reviewError}</p>}
    <PublishSelection latest={latest} canPublishContent={theme.capabilities.can_publish_layouts} canPublishLayouts={theme.capabilities.can_publish_layouts}
      review={review} onCloseReview={()=>setReview(null)} onPublished={()=>{basket.clear();window.location.reload();}} publish={publishSite} reconcile={reconcileSite}/>
    {(['template','part'] as const).map(kind=><section className="studio-layout-directory-group" key={kind} aria-labelledby={'studio-'+kind+'-heading'}>
      <h2 id={'studio-'+kind+'-heading'}>{kind==='template'?'Templates':'Shared parts'}</h2>
      {entries.filter(x=>x.kind===kind).length===0?<p className="studio-empty-state">No compatible {kind==='template'?'templates':'parts'} registered.</p>:<div className="studio-table-frame">
        <div role="region" aria-label={kind==='template'?'Templates':'Shared parts'} className="studio-table-region" tabIndex={0}><table className="studio-table">
          <thead><tr><th scope="col"><span className="kern-sr-only">Selection</span></th><th scope="col">Layout</th><th scope="col">Role / scope</th><th scope="col">Status</th><th scope="col">Theme source</th><th scope="col"><span className="kern-sr-only">Action</span></th></tr></thead>
          <tbody>{entries.filter(x=>x.kind===kind).map(entry=>{const ref=layoutRef(entry),key=entry.kind+':'+entry.id;return <tr key={entry.id} data-selected={basket.has(key)}>
            <td className="studio-select-col"><label className="studio-checkbox-target"><input type="checkbox" aria-label={'Select '+entry.label+' ('+entry.kind+': '+entry.id+')'} checked={basket.has(key)} disabled={!ref&&!basket.has(key)} onChange={()=>{if(basket.has(key))basket.remove([key]);else if(ref)basket.toggle(ref,entry.label);}}/></label></td>
            <th scope="row"><a className="studio-row-title" href={layoutHref(entry.kind,entry.id,theme.theme_version)}>{entry.label}</a><small className="studio-status-text"> {entry.id}</small></th>
            <td>{entry.kind==='part'?entry.region??'Shared':entry.roles.join(', ')}{entry.compatible_types.length>0&&<small className="studio-status-text studio-block">{entry.compatible_types.join(', ')}</small>}</td>
            <td><Status entry={entry}/>{entry.source_changed&&<small className="studio-warning studio-block">Source changed · review</small>}</td>
            <td>{entry.source.theme_version}</td><td><a className="studio-button studio-secondary" href={layoutHref(entry.kind,entry.id,theme.theme_version)}>{entry.capabilities.can_edit?'Edit layout':'View layout'}</a></td>
          </tr>;})}</tbody>
        </table></div></div>}
    </section>)}
  </StudioShell>;
}
function Status({entry}:{entry:{draft_revision_id:string|null;published_revision_id:string|null}}){
  return <div className="studio-status-lines">
    <span className={'studio-status-live'+(entry.published_revision_id?' is-live':'')}>{entry.published_revision_id?'Published revision':'Theme default'}</span>
    {entry.draft_revision_id&&<span className={'studio-status-draft'+(entry.draft_revision_id!==entry.published_revision_id?' is-dirty':'')}>{entry.draft_revision_id===entry.published_revision_id?'In sync':'Unpublished draft'}</span>}
  </div>;
}
type EditorProps={initialMarkup:string;onPersistentMarkupChange:(markup:string)=>void;onReady:()=>void;onInvalidBlocks:(invalid:boolean)=>void;readOnly:boolean;
  mode?:'template'|'part'|'content';layoutFields?:readonly string[];layoutParts?:readonly string[];layoutEntryId?:string;layoutStylesheet?:ThemeStylesheet};
export function LayoutEditor({initial,theme,types,latest:initialLatest,FixtureEditor}:{
  initial:LayoutEntry;theme:SiteTheme;types:ContentTypeDescriptor[];latest:SiteReceipt|null|undefined;FixtureEditor:React.ComponentType<EditorProps>;}){
  const [entry,setEntry]=useState(initial),[body,setBody]=useState(initial.draft?.body??initial.source.body);
  const [mount,setMount]=useState(0),[ready,setReady]=useState(false),[invalid,setInvalid]=useState(false);
  const [saving,setSaving]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
  const [reviewed,setReviewed]=useState(false),[resetOpen,setResetOpen]=useState(false),[review,setReview]=useState<PublicationReview|null>(null);
  const basket=useReviewBasket();
  const [latest,setLatest]=useState(initialLatest),[inspector,setInspector]=useState(()=>window.matchMedia('(min-width:769px)').matches);
  const inspectorToggle=useRef<HTMLButtonElement>(null);
  function showInspector(open:boolean){setInspector(open);if(!window.matchMedia('(max-width:768px)').matches)return;
    requestAnimationFrame(()=>{const target=open?document.getElementById('layout-inspector-heading'):inspectorToggle.current;
      target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});});
  }
  const initialBody=useRef(initial.draft?.body??initial.source.body),operation=useRef<AbortController|null>(null),allowUnload=useRef(false);
  const current=entry.draft?.body??entry.source.body,dirty=body!==current;
  const needsReview=entry.source_changed;
  const editable=entry.capabilities.can_edit&&!!theme.stylesheet;
  const canSave=editable&&ready&&!invalid&&!conflict&&!saving&&(dirty||needsReview&&reviewed)&&(!needsReview||reviewed);
  const canPreview=!!entry.draft&&(!editable||ready)&&!dirty&&!invalid&&!saving&&!needsReview&&!conflict&&!!theme.stylesheet;
  const canSelect=canPreview&&entry.capabilities.can_publish&&entry.draft?.id!==entry.published_revision_id&&latest!==undefined&&latest?.status!=='pending';
  const canPublish=canSelect&&!!latest?.active_release_id;
  const onReady=useCallback(()=>setReady(true),[]),onInvalid=useCallback((value:boolean)=>setInvalid(value),[]),onBody=useCallback((value:string)=>setBody(value),[]);
  useEffect(()=>()=>operation.current?.abort(),[]);
  useEffect(()=>{
    if(!dirty&&!saving)return;
    const warn=(e:BeforeUnloadEvent)=>{if(!allowUnload.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[dirty,saving]);
  async function save(){
    if(!canSave||operation.current)return;
    const ctrl=new AbortController();operation.current=ctrl;setSaving(true);setError('');
    const snap={body,base:entry.draft?.id??null,live:entry.published_revision_id,source:entry.source.sha256};
    try{
      const result=await saveLayout(entry.kind,entry.id,snap.body,snap.base,theme.theme_version,ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(!result.draft||result.draft.id===snap.base||result.draft.body!==snap.body||
        result.draft.base_theme_version!==theme.theme_version||result.draft.base_source_sha256!==snap.source||result.published_revision_id!==snap.live)
        throw new ContentApiError(409,'The saved layout response could not be verified. Your working layout remains here.');
      setEntry(result);setReviewed(false);
    }catch(e){if(!ctrl.signal.aborted){setError(e instanceof ContentApiError?e.message:'Save not confirmed. The working layout remains here.');setConflict(e instanceof ContentApiError&&[409,412].includes(e.status));}}
    finally{if(operation.current===ctrl){operation.current=null;setSaving(false);}}
  }
  async function reset(){
    if(!entry.capabilities.can_reset||operation.current||saving)return;
    const ctrl=new AbortController();operation.current=ctrl;setSaving(true);setError('');
    // Reset response must preserve current live pointer and return a new exact source revision.
    const base=entry.draft?.id??null,source=entry.source,live=entry.published_revision_id;
    try{
      const result=await resetLayout(entry.kind,entry.id,base,theme.theme_version,ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(!result.draft||result.draft.id===base||result.draft.mode!=='default'||result.draft.body!==source.body||
        result.draft.base_source_sha256!==source.sha256||result.draft.base_theme_version!==theme.theme_version||result.published_revision_id!==live)
        throw new ContentApiError(409,'The reset result could not be verified. The working layout remains here.');
      setEntry(result);initialBody.current=result.draft.body;setBody(result.draft.body);
      setReady(false);setInvalid(false);setMount(x=>x+1);setConflict(false);setReviewed(false);setResetOpen(false);
    }catch(e){if(!ctrl.signal.aborted){setError(e instanceof ContentApiError?e.message:'Reset not confirmed. Your working layout remains here.');setConflict(e instanceof ContentApiError&&[409,412].includes(e.status));setResetOpen(false);}}
    finally{if(operation.current===ctrl){operation.current=null;setSaving(false);}}
  }
  function reviewLayout(){
    if(!canPublish||!entry.draft)return;
    setReview({selection:[],archive_ids:[],layout_selection:[{kind:entry.kind,id:entry.id,revision_id:entry.draft.id}],theme_version:theme.theme_version,
      entries:[{key:entry.kind+':'+entry.id,title:entry.label,path:modeName(entry.kind),revisionId:entry.draft.id,action:'Layout'}]});
  }
  async function onPublished(){
    try{
      const [record,publishing]=await Promise.all([readLayout(entry.kind,entry.id,undefined,theme.theme_version),readLatestSitePublication()]);
      setLatest(publishing);
      if(record.draft?.id!==entry.draft?.id){setConflict(true);setError('A newer layout draft exists. Your working layout remains here. Reopen to review it.');}
      else setEntry(record);
    }catch{setError('Published status changed, but the layout could not be refreshed. Reopen before making another change.');setConflict(true);}
  }
  function reload(){if(dirty&&!window.confirm('Discard the unfinished working layout and reopen its saved version?'))return;allowUnload.current=true;window.location.reload();}
  const status=invalid?'Unsupported or invalid layout blocks.':editable&&!ready?'Opening layout editor…':saving?'Saving layout draft…':dirty?'Unsaved layout changes':entry.draft?entry.draft.id===entry.published_revision_id?'This layout revision is live.':'Layout draft saved. Not live.':'Theme default (no override draft)';
  return <StudioShell types={types} layoutActive canViewLayouts mainId="main-editor" editor
    topbar={<><div><p className="studio-breadcrumb">Website <span aria-hidden="true">/</span><a href={'/admin/layouts?theme_version='+encodeURIComponent(theme.theme_version)}>Layouts</a><span aria-hidden="true">/</span><strong>{entry.label}</strong></p>
      <p role="status" className="studio-status-text">{status}</p></div>
      <div className="studio-editor-actions" aria-label="Editor actions">
        {canPreview&&entry.draft?<a className="studio-button" href={layoutPreviewHref(entry.kind,entry.id,entry.draft.id,theme.theme_version)} target="_blank" rel="noopener noreferrer"><StudioIcon name="external" size={16}/>Preview</a>:<button className="studio-button" disabled>Preview</button>}
        {entry.capabilities.can_edit&&<button className="studio-button" type="button" disabled={!canSave} onClick={()=>void save()}>Save draft</button>}
        {entry.capabilities.can_publish&&<><button className="studio-button" type="button" disabled={!canSelect} onClick={()=>{const ref=layoutRef(entry);if(ref)basket.toggle(ref,entry.label);}}>{basket.has(entry.kind+':'+entry.id)?'Remove from review basket':'Add to review basket'}</button>
          <button className="kern-admin-primary" type="button" disabled={!canPublish} onClick={reviewLayout}>Review changes</button></>}
      </div></>}>
    <h1 className="kern-sr-only">Edit {entry.label} layout</h1>
    <div className="studio-editor-subbar"><a className="studio-button studio-secondary" href={'/admin/layouts?theme_version='+encodeURIComponent(theme.theme_version)}><StudioIcon name="back"/>Back to layouts</a>
      <div className="studio-context-label">Layout mode <small>{modeName(entry.kind)} · theme {theme.theme_version} · shared site impact</small></div>
      <button type="button" className="studio-button studio-secondary" ref={inspectorToggle} aria-controls="layout-inspector" aria-expanded={inspector} onClick={()=>showInspector(!inspector)}><StudioIcon name="details"/>Details</button>
    </div>
    {!theme.stylesheet&&<p className="studio-context-notice" role="alert">The approved theme stylesheet could not be verified. Layout editing is unavailable.</p>}
    {error&&<div role="alert" className="studio-context-notice">{error}{conflict&&<button className="studio-button" onClick={reload}>Reload saved layout</button>}</div>}
    {needsReview&&<div className="studio-context-notice"><p>This override was saved against an older theme source. Review the original body against theme {theme.theme_version}; no automatic overwrite.</p>
      {editable&&<label><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.currentTarget.checked)}/> I reviewed this override for the selected theme version.</label>}</div>}
    <PublishSelection latest={latest} canPublishContent={false} canPublishLayouts={entry.capabilities.can_publish} review={review}
      onCloseReview={()=>setReview(null)} onPublished={()=>void onPublished()} publish={publishSite} reconcile={reconcileSite}/>
    <div className={'studio-editor-grid'+(inspector?'':' studio-inspector-collapsed')}>
      <div className="studio-canvas-column"><section className="studio-canvas-frame" aria-label="Layout content">
        {editable?<FixtureEditor key={entry.kind+':'+entry.id+':'+mount} initialMarkup={initialBody.current} mode={entry.kind} layoutEntryId={entry.id}
          layoutFields={entry.layout_fields} layoutParts={entry.layout_parts} layoutStylesheet={theme.stylesheet}
          readOnly={false} onReady={onReady} onInvalidBlocks={onInvalid} onPersistentMarkupChange={onBody}/>:<div className="studio-context-notice">
          <p>This layout is read-only for your account. Review the exact saved revision using Preview; editing and reset require layout permissions.</p>
          {entry.draft?<details><summary>Saved layout markup (read-only)</summary><pre className="studio-readonly-markup">{entry.draft.body}</pre></details>:<p>No override draft exists.</p>}
        </div>}
      </section></div>
      {inspector&&<aside id="layout-inspector" className="studio-inspector" aria-labelledby="layout-inspector-heading"><div className="studio-inspector-heading"><h2 id="layout-inspector-heading" tabIndex={-1}>Layout details</h2><button type="button" className="studio-button studio-inspector-return" onClick={()=>showInspector(false)}>Back to editor</button></div><p>{entry.label}</p>
        <dl className="studio-layout-metadata"><dt>Kind</dt><dd>{modeName(entry.kind)}</dd><dt>Theme source</dt><dd>{entry.source.theme_version}</dd>
          <dt>Scope</dt><dd>{entry.kind==='part'?entry.region??'Shared part':entry.roles.join(', ')}</dd>
          <dt>Draft</dt><dd>{entry.draft?.mode??'No override'}</dd><dt>Live</dt><dd>{entry.published_revision_id?'Published revision':'Theme default'}</dd></dl>
        <p className="studio-status-text">This layout is shared. Content records are not edited here. Preview and publish the exact saved layout separately.</p>
        {entry.capabilities.can_reset&&<button type="button" className="studio-button" disabled={saving} onClick={()=>setResetOpen(true)}>Reset to theme default…</button>}
        <details className="studio-layout-choice"><summary>Revision information</summary><p className="kern-admin-meta">Saved: <code>{entry.draft?.id??'None'}</code></p><p className="kern-admin-meta">Live: <code>{entry.published_revision_id??'None'}</code></p></details>
      </aside>}
    </div>
    {resetOpen&&<ReviewDialog title="Reset to theme default" onClose={()=>{if(!saving)setResetOpen(false);}} actions={<>
      <button className="studio-button" disabled={saving} onClick={()=>setResetOpen(false)}>Cancel</button>
      <button className="kern-admin-primary" disabled={saving} onClick={()=>void reset()}>Create default draft</button></>}>
      <p>Creates a new draft from {entry.label} in theme {theme.theme_version}. The existing live layout and history remain unchanged until explicit publication.</p>
      {dirty&&<p role="alert">Unsaved working layout changes will be discarded only after the reset succeeds.</p>}
    </ReviewDialog>}
  </StudioShell>;
}
