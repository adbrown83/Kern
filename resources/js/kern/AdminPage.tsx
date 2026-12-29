// Isolated integration scaffold, not a second editor. The actual editor and
// publish API are provided as adapters by Quill / Mill / Press.
import React, {useCallback, useEffect, useReducer, useRef} from 'react';
import {
  initEditor,reducer,isDirty,canSave,canPreview,canPublish,captureSave,capturePublish
} from './state.mjs';
import type {PageRecord,PublishStatus,PublishSnapshot,SaveSnapshot} from './state.mjs';
import './admin-shell.css';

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
  FixtureEditor:React.ComponentType<FixtureEditorProps>;
  saveRevision:(snapshot:SaveSnapshot,signal:AbortSignal)=>Promise<PageRecord>;
  // This adapter MUST verify status from the server, and return only after a
  // terminal status or throw for unknown/timeout; no raw HTML injection here.
  publishRevision:(snapshot:PublishSnapshot,onStatus:(status:PublishStatus)=>void,signal:AbortSignal)=>Promise<void>;
  previewHref:(pageId:string,revisionId:string)=>string;
  reconcilePublication?:(snapshot:PublishSnapshot,onStatus:(status:PublishStatus)=>void,signal:AbortSignal)=>Promise<void>;
};
export class SaveError extends Error {
  constructor(public readonly status:number,message:string) {super(message);}
}
export async function saveViaLaravel(snapshot:SaveSnapshot,signal:AbortSignal):Promise<PageRecord> {
  const csrfToken = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if (!csrfToken) throw new SaveError(419,'Your session could not be verified. Your changes remain in this editor.');
  const response = await fetch('/api/v1/pages/'+encodeURIComponent(snapshot.pageId)+'/revisions',{
    method:'POST',signal,credentials:'same-origin',
    headers:{'Content-Type':'application/json','Accept':'application/json','X-CSRF-TOKEN':csrfToken},
    body:JSON.stringify({
      title:snapshot.title,body:snapshot.body,contract_version:snapshot.contract_version,
      base_revision_id:snapshot.base_revision_id
    })
  });
  if (response.status===409 || response.status===412)
    throw new SaveError(response.status,'A newer draft exists. Your changes are still here; reload only if you want to discard them.');
  if (response.status===401 || response.status===403 || response.status===419)
    throw new SaveError(response.status,'Cannot save with this session or permission. Your changes remain in the editor.');
  if (response.status===422)
    throw new SaveError(response.status,'The server rejected this draft. Review the supported blocks and title before saving again.');
  if (response.status!==201)
    throw new SaveError(response.status,'The draft save was not confirmed. Retry to check for a newer revision.');
  const p = await response.json();
  if (!p || typeof p.id!=='string' || typeof p.title!=='string'
    || typeof p.slug!=='string' || typeof p.draft?.id!=='string'
    || typeof p.draft?.body!=='string' || typeof p.draft?.contract_version!=='number'
    || !(p.published_revision_id === null || typeof p.published_revision_id === 'string'))
    throw new SaveError(409,'The saved response could not be verified. Reopen the draft only when ready to discard local changes.');
  return p as PageRecord;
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
  const allowSave = canSave(s,props.canEdit) && !publicationUnresolved;
  const allowPublish = canPublish(s,props.canPublish) && !publicationUnresolved;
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
    const ctrl = new AbortController(), snap = captureSave(s,crypto.randomUUID());
    operation.current = ctrl;
    dispatch({type:'save_start',snapshot:snap});
    try {
      const page = await props.saveRevision(snap,ctrl.signal);
      if (!ctrl.signal.aborted) dispatch({type:'save_ok',page,token:snap.token});
    } catch (error) {
      if (!ctrl.signal.aborted) dispatch({type:'save_failed',token:snap.token,
        conflict:error instanceof SaveError && [409,412].includes(error.status),
        message:error instanceof SaveError?error.message:'Save response not confirmed. Your changes remain here. Retry to reconcile.'});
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
    await performPublishRequest({token:s.publication.token,pageId:s.page.id,revisionId:s.publication.revisionId},ctrl,props.reconcilePublication);
  }
  async function performPublishRequest(snap:PublishSnapshot,ctrl:AbortController,request:Props['publishRevision']) {
    let terminalConfirmed=false;
    let observedRequestId:string|undefined;
    try {
      await request(snap,(r)=>{
        if (ctrl.signal.aborted || r.revisionId !== snap.revisionId || (observedRequestId && r.requestId !== observedRequestId)) return;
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

  const status = !s.editorReady ? 'Opening the editor…'
    : s.invalidBlocks ? 'One or more blocks are invalid. Resolve them before saving.'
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
      <h1>Edit fixture page</h1>
      <div className="kern-admin-status">
        <p role="status" aria-live="polite" aria-atomic="true">{status}</p>
        {s.error && <p role="alert" className="kern-admin-error">{s.error}</p>}
        {s.publication.kind==='unknown' && props.reconcilePublication && <button type="button" onClick={reconcilePublication} disabled={Boolean(operation.current)}>Check publication status</button>}
        {(s.save.kind==='conflict'||s.publication.kind==='stale')&&
          <button type="button" onClick={reloadDraft} disabled={publicationBusy||s.save.kind==='saving'}>Reload saved draft</button>}
      </div>
      <label htmlFor="kern-page-title">Page title</label>
      <input id="kern-page-title" value={s.workingTitle}
        onChange={e=>dispatch({type:'edit_title',title:e.currentTarget.value})}
        readOnly={!props.canEdit}/>
      <section aria-label="Page content">
        <FixtureEditor key={s.page.id} initialMarkup={initialMarkup.current}
          onPersistentMarkupChange={onMarkup} onReady={onReady} onInvalidBlocks={onInvalid}
          readOnly={!props.canEdit}/>
      </section>
      <p className="kern-admin-meta">Saved revision: <code>{s.page.draft.id}</code></p>
      <p className="kern-admin-meta">Live revision: <code>{s.page.published_revision_id??'None yet'}</code></p>
    </main>
  </div>;
}
