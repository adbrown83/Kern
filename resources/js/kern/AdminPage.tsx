// Admin chrome, not a second editor. The actual editor and
// publish API are provided as adapters by Quill / Mill / Press.
import React, {useCallback, useEffect, useReducer, useRef} from 'react';
import {
  initEditor,reducer,isDirty,canSave,canPreview,canPublish,captureSave,capturePublish
} from './state.mjs';
import type {PageRecord,PublishStatus,PublishSnapshot,SaveSnapshot} from './state.mjs';
import './admin-shell.css';
import {ContentFields,SeoFields} from './ContentFields';
import {ContentNav} from './ContentDirectory';
import {isContentRecord,extractFieldErrors,labelFor,listHref,validateFields} from './content';
import type {ContentTypeDescriptor,FieldErrors} from './content';

type FixtureEditorProps = {
  initialMarkup:string;
  onPersistentMarkupChange:(markup:string)=>void;
  onReady:()=>void;
  onInvalidBlocks:(invalid:boolean)=>void;
  readOnly:boolean;
};
type Props = {
  initialPage:PageRecord;
  canEdit:boolean;canPublish:boolean;
  contentType?:ContentTypeDescriptor;contentTypes?:ContentTypeDescriptor[];publishUnavailableReason?:string;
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
      ...(snapshot.path!==undefined?{path:snapshot.path,fields:snapshot.fields,seo:snapshot.seo}:{})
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
  const dirty = isDirty(s);
  const publicationBusy = ['requesting','pending'].includes(s.publication.kind);
  const savedButNotLive = s.page.draft.id !== s.page.published_revision_id;
  const publicationUnresolved = ['unknown','stale'].includes(s.publication.kind);
  const editable = s.page.capabilities?.can_edit??props.canEdit;
  const publishingAllowed = props.canPublish&&(s.page.capabilities?.can_publish??true);
  const allowSave = canSave(s,editable) && !publicationUnresolved;
  const allowPublish = canPublish(s,publishingAllowed) && !publicationUnresolved;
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
    const ctrl=new AbortController(), snap=capturePublish(s,crypto.randomUUID());
    operation.current=ctrl;
    dispatch({type:'publish_start',snapshot:snap});
    await performPublishRequest(snap,ctrl,props.publishRevision);
  }
  async function reconcilePublication() {
    if (!props.reconcilePublication || !s.publication.token || !s.publication.revisionId || operation.current) return;
    const ctrl=new AbortController(); operation.current=ctrl;
    dispatch({type:'publish_check',token:s.publication.token});
    await performPublishRequest({token:s.publication.token,pageId:s.page.id,revisionId:s.publication.revisionId},ctrl,props.reconcilePublication);
  }
  async function resumePublication() {
    if(!props.contentType||s.publication.kind!=='unknown'||!s.publication.token||
       s.publication.requestId!==s.publication.token||!s.publication.revisionId||operation.current)return;
    const ctrl=new AbortController();operation.current=ctrl;
    dispatch({type:'publish_check',token:s.publication.token});
    await performPublishRequest({token:s.publication.token,pageId:s.page.id,revisionId:s.publication.revisionId},ctrl,props.publishRevision);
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

  const status = s.invalidBlocks ? 'One or more blocks are invalid. Resolve them before saving.'
    : !s.editorReady ? 'Opening the editor…'
    : s.save.kind==='saving' ? 'Saving draft…'
    : publicationBusy ? 'Publishing saved revision…'
    : publicationUnresolved ? 'Publication status needs confirmation.'
    : dirty ? 'Unsaved changes'
    : savedButNotLive ? 'Draft saved. Not published.'
    : 'This saved revision is live.';
  const FixtureEditor=props.FixtureEditor;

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
      {props.contentType&&props.contentTypes&&<ContentNav types={props.contentTypes} active={props.contentType.type}/>}
      {props.contentType&&<p><a href={listHref(props.contentType.type)}>Back to {labelFor[props.contentType.type].many.toLowerCase()}</a></p>}
      <h1>{props.contentType?'Edit '+labelFor[props.contentType.type].one.toLowerCase():'Edit fixture page'}</h1>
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
        onField={(name,value)=>dispatch({type:'edit_field',name,value})}/>:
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
