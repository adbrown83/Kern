// Exact Mill / Press publication endpoint adapter for Phase 1.
import type {PageRecord,PublishSnapshot,PublishStatus} from './state.mjs';

function pageUrl(pageId:string) {return '/api/v1/pages/'+encodeURIComponent(pageId);}
export function previewHref(pageId:string,revisionId:string) {
  return pageUrl(pageId)+'/revisions/'+encodeURIComponent(revisionId)+'/preview';
}
type Raw = NonNullable<PageRecord['latest_publication']>;
export function normalizePublicationStatus(raw:unknown,snapshot:PublishSnapshot):PublishStatus|null {
  if (!raw||typeof raw!=='object') return null;
  const r=raw as Partial<Raw>;
  if (r.request_id!==snapshot.token||r.revision_id!==snapshot.revisionId) return null;
  if (r.status==='published') {
    if(typeof r.release_id!=='string'||!r.release_id) return null;
    if ((typeof r.active_release_id!=='string' && r.active_release_id!==null) ||
        (typeof r.published_revision_id!=='string' && r.published_revision_id!==null)) return null;
    // An older successful request is not evidence it is still active.
    if(r.active_release_id!==r.release_id || r.published_revision_id!==snapshot.revisionId)
      return {requestId:r.request_id,revisionId:r.revision_id,status:'stale'};
    return {requestId:r.request_id,revisionId:r.revision_id,status:'active',
      activeReleaseId:r.active_release_id,publishedRevisionId:r.published_revision_id};
  }
  if(r.status==='pending') return {requestId:r.request_id,revisionId:r.revision_id,status:'queued'};
  if(r.status==='failed') return {requestId:r.request_id,revisionId:r.revision_id,
    status: typeof r.error_reason==='string' && /stale|supersed|newer/i.test(r.error_reason) ? 'stale' : 'failed'};
  return null;
}
const headers={Accept:'application/json'};
async function getExact(snapshot:PublishSnapshot,signal:AbortSignal):Promise<PublishStatus|null> {
  const response=await fetch(pageUrl(snapshot.pageId)+'/publications/'+encodeURIComponent(snapshot.token),
    {credentials:'same-origin',headers,signal,cache:'no-store'});
  if (response.status===404) return null; // exact request is not yet known; never initiate another publish here
  if (!response.ok) throw new Error('Could not read exact publication status.');
  return normalizePublicationStatus(await response.json(),snapshot);
}
async function wait(ms:number,signal:AbortSignal) {
  if(signal.aborted) throw new DOMException('Aborted','AbortError');
  await new Promise<void>((resolve,reject)=>{
    const onAbort=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',onAbort);resolve();},ms);
    signal.addEventListener('abort',onAbort,{once:true});
  });
}
export async function reconcilePublication(snapshot:PublishSnapshot,onStatus:(status:PublishStatus)=>void,signal:AbortSignal) {
  // Poll matching authoritative request only; bounded check; no new publish.
  for(let i=0;i<8;i++) {
    const status=await getExact(snapshot,signal);
    if(status) {onStatus(status);if(status.status==='active'||status.status==='failed'||status.status==='stale') return;}
    if(i<7) await wait(500,signal);
  }
  throw new Error('Exact publication status is unavailable.');
}
export async function publishRevision(snapshot:PublishSnapshot,onStatus:(status:PublishStatus)=>void,signal:AbortSignal) {
  const csrf=document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if(!csrf) throw new Error('Cannot verify session.');
  try {
    const response=await fetch(pageUrl(snapshot.pageId)+'/publish',{
      method:'POST',credentials:'same-origin',signal,
      headers:{...headers,'Content-Type':'application/json','X-CSRF-TOKEN':csrf},
      body:JSON.stringify({revision_id:snapshot.revisionId,request_id:snapshot.token}),
    });
    // Only a successful exact response is direct evidence of activation.
    // A validated failed response can report failure; all other cases reconcile via GET.
    const status=normalizePublicationStatus(await response.json(),snapshot);
    if(status && (response.ok||status.status==='failed'||status.status==='stale')) {
      onStatus(status);
      if(status.status==='failed'||status.status==='active'||status.status==='stale') return;
    }
  } catch(error) {
    if(signal.aborted) throw error;
  }
  await reconcilePublication(snapshot,onStatus,signal);
}
