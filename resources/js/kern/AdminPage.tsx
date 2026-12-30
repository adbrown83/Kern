// Admin chrome, not a second editor. The actual editor and
// publish API are provided as adapters by Quill / Mill / Press.
import React, {useCallback, useEffect, useReducer, useRef, useState} from 'react';
import {
  initEditor,reducer,isDirty,canSave,canPreview,canPublish,captureSave,capturePublish
} from './state.mjs';
import type {PageRecord,PublishStatus,PublishSnapshot,SaveSnapshot} from './state.mjs';
import './admin-shell.css';
import {ContentFields,SeoFields} from './ContentFields';
import {StudioShell,StudioIcon,ReviewDialog} from './StudioShell';
import type {ContextReceipt,SiteEditorContext,SiteTheme} from './layouts';
import {isContentRecord,extractFieldErrors,listHref,validateFields} from './content';
import type {ContentTypeDescriptor,FieldErrors} from './content';
import {savedMissingManagedImageAltCount,savedNeedsHeadingDesignStyle,savedNeedsParagraphDesignStyle} from './fixture';

type FixtureEditorProps = {
  initialMarkup:string;
  onPersistentMarkupChange:(markup:string)=>void;
  onReady:()=>void;
  onInvalidBlocks:(invalid:boolean)=>void;
  readOnly:boolean;siteContext?:SiteEditorContext;onContextValidity?:(valid:boolean)=>void;enableManagedMedia?:boolean;expectsGalleryStyle?:boolean;enableHeadingDesign?:boolean;expectsHeadingDesignStyle?:boolean;enableParagraphDesign?:boolean;expectsParagraphDesignStyle?:boolean;editorRailTarget?:HTMLElement|null;editorInspectorTarget?:HTMLElement|null;editorContextToggleTarget?:HTMLElement|null;onEditorRailInsert?:()=>void;onEditorRailClose?:()=>void;onEditorInspectorOpen?:()=>void;onEditorSelectionChange?:(id:string|null)=>void;
};
type Props = {
  initialPage:PageRecord;
  canEdit:boolean;canPublish:boolean;
  contentType?:ContentTypeDescriptor;contentTypes?:ContentTypeDescriptor[];publishUnavailableReason?:string;
  returnHref?:string;siteTheme?:SiteTheme;initialContext?:ContextReceipt;
  loadContext?:(id:string,revisionId:string,signal:AbortSignal)=>Promise<ContextReceipt>;
  FixtureEditor:React.ComponentType<FixtureEditorProps>;
  saveRevision:(snapshot:SaveSnapshot,signal:AbortSignal)=>Promise<PageRecord>;
  // This adapter MUST verify status from the server, and return only after a
  // terminal status or throw for unknown/timeout; no raw HTML injection here.
  publishRevision:(snapshot:PublishSnapshot,onStatus:(status:PublishStatus)=>void,signal:AbortSignal)=>Promise<void>;
  previewHref:(pageId:string,revisionId:string)=>string;
  reconcilePublication?:(snapshot:PublishSnapshot,onStatus:(status:PublishStatus)=>void,signal:AbortSignal)=>Promise<void>;
};
export class SaveError extends Error {
  constructor(public readonly status:number,message:string,public readonly fieldErrors:FieldErrors={}) {super(message);}
}
export async function saveViaLaravel(snapshot:SaveSnapshot,signal:AbortSignal):Promise<PageRecord> {
  const csrfToken = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if (!csrfToken) throw new SaveError(419,'Your session could not be verified. Your changes remain in this editor.');
  const response = await fetch((snapshot.path!==undefined?'/api/v1/content/':'/api/v1/pages/')+encodeURIComponent(snapshot.pageId)+'/revisions',{
    method:'POST',signal,credentials:'same-origin',
    headers:{'Content-Type':'application/json','Accept':'application/json','X-CSRF-TOKEN':csrfToken},
    body:JSON.stringify({
      title:snapshot.title,body:snapshot.body,contract_version:snapshot.contract_version,
      base_revision_id:snapshot.base_revision_id,
      ...(snapshot.path!==undefined?{path:snapshot.path,fields:snapshot.fields,seo:snapshot.seo,...(snapshot.template_id!==undefined?{template_id:snapshot.template_id}:{})}:{})
    })
  });
  if (response.status===409 || response.status===412)
    throw new SaveError(response.status,'A newer draft exists. Your changes are still here; reload only if you want to discard them.');
  if (response.status===401 || response.status===403 || response.status===419)
    throw new SaveError(response.status,'Cannot save with this session or permission. Your changes remain in the editor.');
  if (response.status===422) {
    let fieldErrors:FieldErrors={};try{fieldErrors=extractFieldErrors(await response.json());}catch{}
    throw new SaveError(response.status,'The server rejected this draft. Review the highlighted fields and supported blocks.',fieldErrors);
  }
  if (response.status!==201)
    throw new SaveError(response.status,'The draft save was not confirmed. Retry to check for a newer revision.');
  const p = await response.json();
  if (!p || typeof p.id!=='string' || typeof p.title!=='string'
    || typeof p.slug!=='string' || typeof p.draft?.id!=='string'
    || typeof p.draft?.body!=='string' || typeof p.draft?.contract_version!=='number'
    || !(p.published_revision_id === null || typeof p.published_revision_id === 'string'))
    throw new SaveError(409,'The saved response could not be verified. Reopen the draft only when ready to discard local changes.');
  if(snapshot.path!==undefined&&!isContentRecord(p,snapshot.pageId))
    throw new SaveError(409,'The saved content response could not be verified. Your local changes remain here.');
  // Typed content reports global site publication state, not the legacy per-page receipt.
  return snapshot.path!==undefined?{...p,latest_publication:null} as PageRecord:p as PageRecord;
}

export function AdminPage(props:Props) {
  const [s,dispatch] = useReducer(reducer,props.initialPage,initEditor);
  const initialMarkup = useRef(props.initialPage.draft.body); // Never reset the editor after Save.
  const operation = useRef<AbortController|null>(null);
  const allowUnload = useRef(false);
  const [inspectorOpen,setInspectorOpen]=useState(()=>window.matchMedia('(min-width: 1281px)').matches);
  const [inspectorPanel,setInspectorPanel]=useState<'details'|'block'>('details');
  const [editorRailOpen,setEditorRailOpen]=useState(()=>window.matchMedia('(min-width: 901px)').matches);
  const [editorRailTarget,setEditorRailTarget]=useState<HTMLDivElement|null>(null);
  const [editorInspectorTarget,setEditorInspectorTarget]=useState<HTMLDivElement|null>(null);
  const [editorContextToggleTarget,setEditorContextToggleTarget]=useState<HTMLDivElement|null>(null);
  const inspectorToggle=useRef<HTMLButtonElement>(null),railToggle=useRef<HTMLButtonElement>(null);
  const detailsTab=useRef<HTMLButtonElement>(null),blockTab=useRef<HTMLButtonElement>(null);
  const showRail=useCallback((open:boolean)=>{
    setEditorRailOpen(open);
    if(open&&window.matchMedia('(max-width: 1280px)').matches)setInspectorOpen(false);
    requestAnimationFrame(()=>{if(!open){railToggle.current?.focus({preventScroll:true});return;}
      if(window.matchMedia('(max-width: 900px)').matches){
        const target=document.querySelector<HTMLElement>('#kern-content-editor-rail [role=tab][aria-selected=true]')??document.getElementById('studio-editor-rail-heading');
        target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});
      }});
  },[]);
  const closeRailAfterInsert=useCallback(()=>{if(window.matchMedia('(max-width: 900px)').matches)setEditorRailOpen(false);},[]);
  const closeRail=useCallback(()=>showRail(false),[showRail]);
  const showInspector=useCallback((open:boolean)=>{
    setInspectorOpen(open);
    if(open&&window.matchMedia('(max-width: 1280px)').matches)setEditorRailOpen(false);
    requestAnimationFrame(()=>{
      if(!open){inspectorToggle.current?.focus({preventScroll:true});return;}
      if(window.matchMedia('(max-width: 1280px)').matches){
        const target=document.getElementById('studio-inspector-heading');target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});
      }});
  },[]);
  const openBlockInspector=useCallback(()=>{setInspectorPanel('block');showInspector(true);},[showInspector]);
  const selectedNativeId=useRef<string|null>(null);
  const onEditorSelection=useCallback((id:string|null)=>{
    if(selectedNativeId.current===id)return;selectedNativeId.current=id;
    if(id)setInspectorPanel('block');
  },[]);
  useEffect(()=>{
    const compact=window.matchMedia('(max-width: 1280px)');
    const changed=(e:MediaQueryListEvent)=>{if(e.matches)setInspectorOpen(false);};
    compact.addEventListener('change',changed);return()=>compact.removeEventListener('change',changed);
  },[]);
  useEffect(()=>{
    if(!Object.keys(s.fieldErrors).length)return;
    // Metadata save errors remain visible and recoverable even when the
    // current native selection had switched the inspector to Block.
    setInspectorPanel('details');setInspectorOpen(true);
    if(window.matchMedia('(max-width: 1280px)').matches)setEditorRailOpen(false);
  },[s.fieldErrors]);
  function chooseInspectorTab(panel:'details'|'block',focus=false){setInspectorPanel(panel);if(focus)requestAnimationFrame(()=>{(panel==='details'?detailsTab:blockTab).current?.focus();});}
  function inspectorTabKey(e:React.KeyboardEvent){if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();chooseInspectorTab(e.key==='Home'?'details':e.key==='End'?'block':inspectorPanel==='details'?'block':'details',true);}}
  const [reviewOpen,setReviewOpen]=useState(false);
  const [context,setContext]=useState(props.initialContext);
  const [contextLoading,setContextLoading]=useState(false);
  const [contextVerified,setContextVerified]=useState(false);
  const [contextError,setContextError]=useState(props.loadContext&&!props.initialContext?'The saved site context could not be loaded. Your body stays editable.':'');
  const contextCtrl=useRef<AbortController|null>(null),contextRevision=useRef(s.page.draft.id);
  const loadContextRef=useRef(props.loadContext);
  async function refreshContext(revisionId=s.page.draft.id){
    const load=loadContextRef.current;if(!load)return;
    contextCtrl.current?.abort();const ctrl=new AbortController();contextCtrl.current=ctrl;
    setContextLoading(true);setContextError('');setContextVerified(false);setContext(undefined);
    try{
      const result=await load(s.page.id,revisionId,ctrl.signal);
      if(!ctrl.signal.aborted)setContext(result);
    }catch{if(!ctrl.signal.aborted)setContextError('The saved site context could not be loaded. Your body stays editable; the whole-site layout is unavailable.');}
    finally{if(contextCtrl.current===ctrl){contextCtrl.current=null;setContextLoading(false);}}
  }
  useEffect(()=>{if(contextRevision.current!==s.page.draft.id){contextRevision.current=s.page.draft.id;void refreshContext(s.page.draft.id);}},[s.page.draft.id]);
  useEffect(()=>()=>contextCtrl.current?.abort(),[]);
  const dirty = isDirty(s);
  const publicationBusy = ['requesting','pending'].includes(s.publication.kind);
  const savedButNotLive = s.page.draft.id !== s.page.published_revision_id;
  const publicationUnresolved = ['unknown','stale'].includes(s.publication.kind);
  const editable = props.contentType?.active!==false&&(s.page.capabilities?.can_edit??props.canEdit);
  const publishingAllowed = props.contentType?.active!==false&&props.canPublish&&(s.page.capabilities?.can_publish??true);
  const allowSave = canSave(s,editable) && !publicationUnresolved;
  const allowPublish = canPublish(s,publishingAllowed) && !publicationUnresolved&&(!props.loadContext||!!context&&!contextLoading&&contextVerified);
  const allowPreview = canPreview(s);
  const onReady = useCallback(()=>dispatch({type:'editor_ready'}),[]);
  const onInvalid = useCallback((invalid:boolean)=>dispatch({type:'editor_invalid',invalid}),[]);
  const onMarkup = useCallback((body:string)=>dispatch({type:'edit_body',body}),[]);
  // Unmount cancels local requests, not server work. Never imply abort undoes a publish.
  useEffect(()=>()=>operation.current?.abort(),[]);
  useEffect(()=>{
    if (!dirty) return;
    function warn(e:BeforeUnloadEvent) {if (!allowUnload.current) {e.preventDefault();e.returnValue='';}}
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);

  async function save() {
    if (!allowSave || operation.current) return;
    if(props.contentType){
      const errors=validateFields(props.contentType,s.workingTitle,s.workingPath,s.workingFields,s.workingSeo);
      if(Object.keys(errors).length){dispatch({type:'validation_errors',fieldErrors:errors});return;}
    }
    const ctrl = new AbortController(), snap = captureSave(s,crypto.randomUUID());
    operation.current = ctrl;
    dispatch({type:'save_start',snapshot:snap});
    try {
      const page = await props.saveRevision(snap,ctrl.signal);
      if (!ctrl.signal.aborted) dispatch({type:'save_ok',page,token:snap.token});
    } catch (error) {
      if (!ctrl.signal.aborted) dispatch({type:'save_failed',token:snap.token,
        conflict:error instanceof SaveError && [409,412].includes(error.status),
        message:error instanceof SaveError?error.message:'Save response not confirmed. Your changes remain here. Retry to reconcile.',
        fieldErrors:error instanceof SaveError?error.fieldErrors:{}});
    } finally {if(operation.current===ctrl) operation.current=null;}
  }
  async function publish() {
    if(!allowPublish||operation.current) return;
    const ctrl=new AbortController(), snap={...capturePublish(s,crypto.randomUUID()),...(context?{themeVersion:context.theme_version}:{})};
    operation.current=ctrl;
    dispatch({type:'publish_start',snapshot:snap});
    await performPublishRequest(snap,ctrl,props.publishRevision);
  }
  async function reconcilePublication() {
    if (!props.reconcilePublication || !s.publication.token || !s.publication.revisionId || operation.current) return;
    const ctrl=new AbortController(); operation.current=ctrl;
    dispatch({type:'publish_check',token:s.publication.token});
    await performPublishRequest({token:s.publication.token,pageId:s.page.id,revisionId:s.publication.revisionId,themeVersion:s.publication.themeVersion},ctrl,props.reconcilePublication);
  }
  async function resumePublication() {
    if(!props.contentType||s.publication.kind!=='unknown'||!s.publication.token||
       s.publication.requestId!==s.publication.token||!s.publication.revisionId||operation.current)return;
    const ctrl=new AbortController();operation.current=ctrl;
    dispatch({type:'publish_check',token:s.publication.token});
    await performPublishRequest({token:s.publication.token,pageId:s.page.id,revisionId:s.publication.revisionId,themeVersion:s.publication.themeVersion},ctrl,props.publishRevision);
  }
  async function performPublishRequest(snap:PublishSnapshot,ctrl:AbortController,request:Props['publishRevision']) {
    let terminalConfirmed=false;
    let observedRequestId:string|undefined;
    try {
      await request(snap,(r)=>{
        if (ctrl.signal.aborted || r.requestId!==snap.token || r.revisionId !== snap.revisionId || (observedRequestId && r.requestId !== observedRequestId)) return;
        observedRequestId = r.requestId;
        if (r.revisionId===snap.revisionId && (r.status==='failed' || r.status==='stale' ||
          (r.status==='active'&&r.activeReleaseId&&r.publishedRevisionId===snap.revisionId)))
          terminalConfirmed=true;
        dispatch({type:'publish_status',token:snap.token,...r});
      },ctrl.signal);
    } catch {
      // Status may have changed at the origin despite a dropped browser response.
    } finally {
      if (!terminalConfirmed && !ctrl.signal.aborted) dispatch({type:'publish_unknown',token:snap.token,
        message:'Could not confirm publication. Check the latest request status before trying again.'});
      if(operation.current===ctrl) operation.current=null;
    }
  }

  function reloadDraft() {
    if (dirty && !window.confirm('Discard the current unsaved changes and reopen the saved draft?')) return;
    allowUnload.current=true;
    window.location.reload();
  }

  const status = props.contentType?.active===false ? 'Read-only retained content.' : s.invalidBlocks ? 'One or more blocks are invalid. Resolve them before saving.'
    : !s.editorReady ? 'Opening the editor…'
    : s.save.kind==='saving' ? 'Saving draft…'
    : publicationBusy ? 'Publishing saved revision…'
    : publicationUnresolved ? 'Publication status needs confirmation.'
    : dirty ? 'Unsaved changes'
    : savedButNotLive ? 'Draft saved. Not published.'
    : 'This saved revision is live.';
  const FixtureEditor=props.FixtureEditor;

  const statusRegion=<div className="kern-admin-status">
    <p role="status" aria-live="polite" aria-atomic="true">{status}</p>
    {s.error&&<div role="alert" className="kern-admin-error"><p>{s.error}</p>{s.fieldErrors.body&&<p>{s.fieldErrors.body}</p>}</div>}
    {props.publishUnavailableReason&&<p className="kern-field-hint">{props.publishUnavailableReason}</p>}
    {s.publication.kind==='unknown'&&props.reconcilePublication&&<button type="button" onClick={reconcilePublication} disabled={Boolean(operation.current)}>Check publication status</button>}
    {props.contentType&&s.publication.kind==='unknown'&&s.publication.requestId===s.publication.token&&s.publication.revisionId&&
      <><button type="button" onClick={resumePublication} disabled={Boolean(operation.current)}>Resume pending publication</button>
      <p className="kern-field-hint">Resume uses original request <code>{s.publication.token}</code> with revision <code>{s.publication.revisionId}</code>, not newer drafts.</p></>}
    {(s.save.kind==='conflict'||s.publication.kind==='stale')&&<button type="button" onClick={reloadDraft} disabled={publicationBusy||s.save.kind==='saving'}>Reload saved draft</button>}
  </div>;
  const missingSavedAlt=reviewOpen?savedMissingManagedImageAltCount(s.page.draft.body):0;
  const previewUrl=props.previewHref(s.page.id,s.page.draft.id)+(context?'?theme_version='+encodeURIComponent(context.theme_version):'');
  const bodyEditor=<section aria-label="Page content" className="studio-canvas-frame">
    <FixtureEditor key={s.page.id} initialMarkup={initialMarkup.current}
      onPersistentMarkupChange={onMarkup} onReady={onReady} onInvalidBlocks={onInvalid}
      readOnly={!editable} siteContext={context?.context} onContextValidity={setContextVerified} enableManagedMedia={!!props.contentType} expectsGalleryStyle={/<!-- wp:gallery(?:\s|-->)/.test(s.page.draft.body)}
      enableHeadingDesign={!!props.contentType} expectsHeadingDesignStyle={!!props.contentType&&savedNeedsHeadingDesignStyle(s.page.draft.body)} enableParagraphDesign={!!props.contentType} expectsParagraphDesignStyle={!!props.contentType&&savedNeedsParagraphDesignStyle(s.page.draft.body)}
      editorRailTarget={props.contentType&&props.contentTypes?editorRailTarget:undefined}
      editorInspectorTarget={props.contentType&&props.contentTypes?editorInspectorTarget:undefined}
      editorContextToggleTarget={props.contentType&&props.contentTypes?editorContextToggleTarget:undefined}
      onEditorRailInsert={closeRailAfterInsert} onEditorRailClose={closeRail}
      onEditorInspectorOpen={openBlockInspector} onEditorSelectionChange={onEditorSelection}/>
  </section>;
  if(props.contentType&&props.contentTypes){
    const type=props.contentType.type;
    const back=props.returnHref??listHref(type);
    const templateOptions=s.page.allowed_template_ids??[];
    const compatible=props.siteTheme?.manifest.templates.filter(t=>templateOptions.includes(t.id))??[];
    const effective=context?.template_id;
    const title=s.workingTitle.trim()||s.page.title;
    return <StudioShell types={props.contentTypes} active={type} canViewLayouts={props.siteTheme?.capabilities.can_view_layouts}
      mainId="main-editor" editor editorRail={{open:editable&&editorRailOpen,onMount:setEditorRailTarget,onClose:closeRail}} topbar={<>
        <div className="studio-editor-heading"><p className="studio-breadcrumb"><span>Content</span><span aria-hidden="true">/</span><a href={back}>{props.contentType.plural_label}</a><span aria-hidden="true">/</span><strong>{title}</strong></p>
          <div className="studio-compact-status" data-state={s.invalidBlocks||s.error||publicationUnresolved?'error':dirty||savedButNotLive?'draft':'live'}>{statusRegion}</div>
          {context&&<small className="studio-editor-context-summary">Saved layout · {context.template_id} · theme {context.theme_version}</small>}</div>
        <div className="studio-editor-actions" aria-label="Editor actions">
          {editable&&<button ref={railToggle} type="button" className="studio-button studio-secondary" aria-expanded={editorRailOpen} aria-controls="studio-editor-rail" onClick={()=>showRail(!editorRailOpen)}><StudioIcon name="menu"/>Editing tools</button>}
          <button className="studio-button studio-secondary" type="button" ref={inspectorToggle} aria-expanded={inspectorOpen} aria-controls="studio-inspector" onClick={()=>showInspector(!inspectorOpen)}><StudioIcon name="details"/>Inspector</button>
          <div id="kern-content-context-toggle" className="studio-context-toggle" ref={setEditorContextToggleTarget}/>
          {allowPreview?<a className="studio-button" href={previewUrl} target="_blank" rel="noopener noreferrer">
            <StudioIcon name="external" size={15}/>Preview <span className="kern-sr-only">(opens saved revision in a new tab)</span></a>:<button className="studio-button" type="button" disabled title="Save draft before previewing.">Preview</button>}
          <button type="button" className="studio-button" onClick={save} disabled={!allowSave} aria-busy={s.save.kind==='saving'}>Save draft</button>
          {publishingAllowed&&<button className="kern-admin-primary" type="button" onClick={()=>setReviewOpen(true)} disabled={!allowPublish} aria-busy={publicationBusy}>Review changes</button>}
        </div></>}>
      <h1 className="kern-sr-only">Edit {props.contentType.label.toLowerCase()}</h1>
      {props.contentType.active===false&&<p role="status" className="studio-context-notice">Unavailable in active theme. Existing records are retained. Editing and publication require reactivating a compatible approved theme.</p>}
      {props.contentType.active!==false&&(contextLoading||contextError||(!contextVerified&&editable&&!!context))&&<div className="studio-context-notice">
        {contextLoading?<p role="status">Loading the exact saved site context…</p>:<><p role="alert">{contextError||"The exact site canvas has not been verified. Saving and exact saved-revision preview remain available; review is unavailable until the site context is verified."}</p><button className="studio-button" type="button" onClick={()=>void refreshContext()}>Retry site context</button></>}
      </div>}
      <div className={'studio-editor-grid'+(inspectorOpen?'':' studio-inspector-collapsed')}>
        <div className="studio-canvas-column">{bodyEditor}</div>
        <aside className="studio-inspector studio-editor-inspector" id="studio-inspector" aria-labelledby="studio-inspector-heading" hidden={!inspectorOpen}>
          <div className="studio-inspector-heading"><h2 tabIndex={-1} id="studio-inspector-heading">Inspector</h2><button type="button" className="studio-icon-button studio-inspector-close" aria-label="Close inspector" onClick={()=>showInspector(false)}><StudioIcon name="close"/></button></div>
          <div role="tablist" aria-label="Inspector panels" className="studio-inspector-tabs" onKeyDown={inspectorTabKey}>
            <button type="button" id="studio-inspector-details-tab" role="tab" ref={detailsTab} aria-selected={inspectorPanel==='details'} aria-controls="studio-inspector-details-panel" tabIndex={inspectorPanel==='details'?0:-1} onClick={()=>chooseInspectorTab('details')}>Details</button>
            <button type="button" id="studio-inspector-block-tab" role="tab" ref={blockTab} aria-selected={inspectorPanel==='block'} aria-controls="studio-inspector-block-panel" tabIndex={inspectorPanel==='block'?0:-1} onClick={()=>chooseInspectorTab('block')}>Block</button>
          </div>
          <div id="studio-inspector-details-panel" role="tabpanel" aria-labelledby="studio-inspector-details-tab" hidden={inspectorPanel!=='details'}>
          <ContentFields descriptor={props.contentType} title={s.workingTitle} path={s.workingPath} fields={s.workingFields} errors={s.fieldErrors}
            readOnly={!editable} pathReadOnly={['/','/404','/kern-fixture'].includes(s.page.path??'')}
            onTitle={title=>dispatch({type:'edit_title',title})} onPath={path=>dispatch({type:'edit_path',path})}
            onField={(name,value)=>dispatch({type:'edit_field',name,value,omit:value===''&&props.contentType?.fields.find(f=>f.name===name)?.required===false})}/>
          <SeoFields seo={s.workingSeo} errors={s.fieldErrors} readOnly={!editable} onChange={(name,value)=>dispatch({type:'edit_seo',name,value})}/>
          <details className="studio-layout-choice" open>
            <summary>Template</summary>
            {compatible.length>0?<><label className="studio-field-label" htmlFor="studio-template">Compatible template</label>
              <select id="studio-template" className="studio-select" value={s.workingTemplateId??''} disabled={!editable}
                onChange={e=>dispatch({type:'edit_template',id:e.currentTarget.value||null})} aria-invalid={!!s.fieldErrors.template_id}>
                <option value="">Theme default{effective?' · '+effective:''}</option>
                {s.workingTemplateId&&!compatible.some(t=>t.id===s.workingTemplateId)&&<option value={s.workingTemplateId} disabled>{s.workingTemplateId} (unavailable)</option>}
                {compatible.map(t=><option key={t.id} value={t.id}>{t.id.replace(/[-_]+/g,' ').replace(/^./,c=>c.toUpperCase())}</option>)}
              </select>
              {s.fieldErrors.template_id&&<p className="studio-error-text">{s.fieldErrors.template_id}</p>}
              <p className="kern-field-hint">The canvas displays the saved layout until changes are saved.</p></>:
              <p className="kern-field-hint">{effective?'Saved template: '+effective:'The theme determines the compatible template.'}</p>}
            {props.siteTheme?.capabilities.can_view_layouts&&<a className="studio-layout-link" href="/admin/layouts">Manage shared layouts</a>}
          </details>
          <details className="studio-layout-choice"><summary>Revision information</summary>
            <p className="kern-admin-meta">Saved revision: <code>{s.page.draft.id}</code></p>
            <p className="kern-admin-meta">Live revision: <code>{s.page.published_revision_id??'None yet'}</code></p>
          </details>
          </div>
          <div id="studio-inspector-block-panel" role="tabpanel" aria-labelledby="studio-inspector-block-tab" hidden={inspectorPanel!=='block'}>
            {!editable&&<p className="studio-status-text">Block editing is unavailable for this record.</p>}
            <div id="kern-content-block-inspector" className="studio-block-inspector-content" ref={setEditorInspectorTarget}/>
          </div>
        </aside>
      </div>
      {reviewOpen&&<ReviewDialog title="Review changes" onClose={()=>setReviewOpen(false)} actions={<><button className="studio-button" onClick={()=>setReviewOpen(false)}>Cancel</button><button type="button" className="kern-admin-primary" disabled={!allowPublish} onClick={()=>{setReviewOpen(false);void publish();}}>Publish</button></>}>
        <p>Publish the exact saved revision below. Other unpublished drafts and layout overrides will not be selected.</p>
        <ul className="studio-review-list"><li><strong>{s.page.title}</strong><small>{s.page.path} · revision {s.page.draft.id}</small></li></ul>
        {context&&<p className="studio-status-text">Saved layout {context.template_id} · theme {context.theme_version}</p>}
        {missingSavedAlt>0&&<p className="studio-status-text" role="status">Accessibility warning: {missingSavedAlt} {missingSavedAlt===1?'image lacks':'images lack'} alternative text and {missingSavedAlt===1?'is':'are'} not marked decorative. Publication can proceed.</p>}
      </ReviewDialog>}
    </StudioShell>;
  }

  return <div className="kern-admin">
    <a className="kern-admin-skip" href="#main-editor">Skip to editor</a>
    <header className="kern-admin-header">
      <div className="kern-admin-brand" aria-label="Kern CMS">Kern <small>· Editor</small></div>
      <div className="kern-admin-actions" aria-label="Page actions">
        <button type="button" onClick={save} disabled={!allowSave} aria-busy={s.save.kind==='saving'}>Save draft</button>
        {allowPreview ? <a className="kern-admin-action" href={props.previewHref(s.page.id,s.page.draft.id)}
          target="_blank" rel="noopener noreferrer">Preview <span className="kern-sr-only">(opens in a new tab)</span></a>
          : <button type="button" disabled>Preview</button>}
        <button className="kern-admin-primary" type="button" onClick={publish} disabled={!allowPublish}
          aria-busy={publicationBusy}>Publish</button>
      </div>
    </header>
    <main id="main-editor" className="kern-admin-main" tabIndex={-1}>

      {props.contentType&&<p><a href={listHref(props.contentType.type)}>Back to {props.contentType.plural_label.toLowerCase()}</a></p>}
      <h1>{props.contentType?'Edit '+props.contentType.label.toLowerCase():'Edit fixture page'}</h1>
      <div className="kern-admin-status">
        <p role="status" aria-live="polite" aria-atomic="true">{status}</p>
        {s.error && <div role="alert" className="kern-admin-error"><p>{s.error}</p>{s.fieldErrors.body&&<p>{s.fieldErrors.body}</p>}</div>}
        {props.publishUnavailableReason&&<p className="kern-field-hint">{props.publishUnavailableReason}</p>}
        {s.publication.kind==='unknown' && props.reconcilePublication &&
          <button type="button" onClick={reconcilePublication} disabled={Boolean(operation.current)}>Check publication status</button>}
        {props.contentType&&s.publication.kind==='unknown'&&s.publication.requestId===s.publication.token&&s.publication.revisionId&&
          <><button type="button" onClick={resumePublication} disabled={Boolean(operation.current)}>Resume pending publication</button>
          <p className="kern-field-hint">Resume uses original request <code>{s.publication.token}</code> with revision <code>{s.publication.revisionId}</code>, not newer drafts.</p></>}
        {(s.save.kind==='conflict'||s.publication.kind==='stale')&&
          <button type="button" onClick={reloadDraft} disabled={publicationBusy||s.save.kind==='saving'}>Reload saved draft</button>}
      </div>
      {props.contentType?<ContentFields descriptor={props.contentType} title={s.workingTitle} path={s.workingPath}
        fields={s.workingFields} errors={s.fieldErrors} readOnly={!editable}
        pathReadOnly={['/','/404','/kern-fixture'].includes(s.page.path??'')}
        onTitle={title=>dispatch({type:'edit_title',title})} onPath={path=>dispatch({type:'edit_path',path})}
        onField={(name,value)=>dispatch({type:'edit_field',name,value,omit:value===''&&props.contentType?.fields.find(f=>f.name===name)?.required===false})}/>:
        <><label htmlFor="kern-page-title">Page title</label>
        <input id="kern-page-title" value={s.workingTitle}
          onChange={e=>dispatch({type:'edit_title',title:e.currentTarget.value})}
          readOnly={!editable}/></>}
      {props.contentType&&<SeoFields seo={s.workingSeo} errors={s.fieldErrors} readOnly={!editable}
        onChange={(name,value)=>dispatch({type:'edit_seo',name,value})}/>}
      <section aria-label="Page content">
        <FixtureEditor key={s.page.id} initialMarkup={initialMarkup.current}
          onPersistentMarkupChange={onMarkup} onReady={onReady} onInvalidBlocks={onInvalid}
          readOnly={!editable}/>
      </section>
      <p className="kern-admin-meta">Saved revision: <code>{s.page.draft.id}</code></p>
      <p className="kern-admin-meta">Live revision: <code>{s.page.published_revision_id??'None yet'}</code></p>
    </main>
  </div>;
}
