// Site-wide publishing adapter: a request explicitly selects saved revision IDs.
// No selected draft is inferred; other active revisions remain server-owned.
import type {PublishSnapshot,PublishStatus} from './state.mjs';
import {isUuid} from './content';
export type Selection={id:string;revision_id:string};
export type LayoutKind='template'|'part';
export type LayoutSelection={kind:LayoutKind;id:string;revision_id:string};
export type SiteRequest={request_id:string;selection:Selection[];archive_ids:string[];layout_selection?:LayoutSelection[];theme_version?:string};
export type SiteReceipt={request_id:string;snapshot_id:string;status:'pending'|'failed'|'published';
  release_id:string|null;active_release_id:string|null;selection:Selection[];archive_ids:string[];
  published_revisions:Record<string,string>;error_reason:string|null;
  layout_selection?:LayoutSelection[];published_layout_revisions?:Record<string,string>;theme_id?:string|null;theme_version?:string|null;
  requested_theme_version?:string|null};
export type SiteOutcome={kind:'pending'|'active'|'failed'|'stale';receipt:SiteReceipt}|{kind:'rejected';message:string};
const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const maybeRelease=(v:unknown)=>v===null||(typeof v==='string'&&/^[a-f0-9]{64}$/.test(v));
const endpoint='/api/v1/site/publications';
const headers={Accept:'application/json'};
function validSelection(v:unknown):v is Selection[]{
  return Array.isArray(v)&&v.every(x=>record(x)&&isUuid(x.id)&&isUuid(x.revision_id))
    && new Set(v.map(x=>x.id)).size===v.length;
}
const validLayoutId=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,79}$/.test(v);
function validLayoutSelection(v:unknown):v is LayoutSelection[]{
  return Array.isArray(v)&&v.every(x=>record(x)&&(x.kind==='template'||x.kind==='part')&&validLayoutId(x.id)&&isUuid(x.revision_id))&&
    new Set(v.map(x=>x.kind+':'+x.id)).size===v.length;
}
const validLayoutKey=(key:string)=>/^(template|part):[a-z0-9][a-z0-9_-]{0,79}$/.test(key);
function sameArchive(a:string[],b:string[]){return a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));}
function sameLayouts(a:LayoutSelection[],b:LayoutSelection[]){
  if(a.length!==b.length)return false;
  const map=new Map(a.map(x=>[x.kind+':'+x.id,x.revision_id]));
  return b.every(x=>map.get(x.kind+':'+x.id)===x.revision_id);
}
export function isSiteReceipt(v:unknown):v is SiteReceipt{
  return record(v)&&isUuid(v.request_id)&&isUuid(v.snapshot_id)&&
    ['pending','failed','published'].includes(String(v.status))&&maybeRelease(v.release_id)&&maybeRelease(v.active_release_id)&&
    validSelection(v.selection)&&Array.isArray(v.archive_ids)&&v.archive_ids.every(isUuid)&&
    record(v.published_revisions)&&Object.entries(v.published_revisions).every(([id,rev])=>isUuid(id)&&isUuid(rev))&&
    (v.error_reason===null||typeof v.error_reason==='string')&&
    (v.layout_selection===undefined||validLayoutSelection(v.layout_selection))&&
    (v.published_layout_revisions===undefined||(record(v.published_layout_revisions)&&
      Object.entries(v.published_layout_revisions).every(([key,rev])=>validLayoutKey(key)&&isUuid(rev))))&&
    (v.theme_version===undefined||v.theme_version===null||typeof v.theme_version==='string')&&
    (v.requested_theme_version===undefined||v.requested_theme_version===null||typeof v.requested_theme_version==='string');
}
export function matchesSelection(actual:Selection[],expected:Selection[]){
  if(actual.length!==expected.length)return false;
  const byId=new Map(actual.map(x=>[x.id,x.revision_id]));
  return expected.every(x=>byId.get(x.id)===x.revision_id);
}
export function normalizeSiteOutcome(v:unknown,request:SiteRequest):SiteOutcome|null{
  if(!isSiteReceipt(v)||v.request_id!==request.request_id||(v.requested_theme_version??null)!==(request.theme_version??null)||!matchesSelection(v.selection,request.selection)||!sameArchive(v.archive_ids,request.archive_ids)||!sameLayouts(v.layout_selection??[],request.layout_selection??[]))return null;
  if(v.status==='pending')return {kind:'pending',receipt:v};
  if(v.status==='failed')return {kind:typeof v.error_reason==='string'&&/stale|supersed|newer/i.test(v.error_reason)?'stale':'failed',receipt:v};
  if(!v.release_id||v.release_id!==v.active_release_id||
    !request.selection.every(x=>v.published_revisions[x.id]===x.revision_id)||
    request.archive_ids.some(id=>id in v.published_revisions)||
    !(request.layout_selection??[]).every(x=>v.published_layout_revisions?.[x.kind+':'+x.id]===x.revision_id)||
    (request.theme_version!==undefined&&request.theme_version!==v.theme_version))return {kind:'stale',receipt:v};
  return {kind:'active',receipt:v};
}
async function readJson(response:Response):Promise<unknown>{try{return await response.json();}catch{return undefined;}}
export async function readLatestSitePublication(signal?:AbortSignal):Promise<SiteReceipt|null>{
  const response=await fetch(endpoint+'/latest',{credentials:'same-origin',cache:'no-store',headers,signal});
  if(!response.ok)throw new Error('Could not confirm site publication status.');
  const result=await readJson(response);
  if(result===null)return null;
  if(!isSiteReceipt(result))throw new Error('Invalid site publication status.');
  return result;
}
async function getExact(request:SiteRequest,signal:AbortSignal):Promise<SiteOutcome|null>{
  const response=await fetch(endpoint+'/'+encodeURIComponent(request.request_id),{credentials:'same-origin',cache:'no-store',headers,signal});
  if(response.status===404)return null;
  if(!response.ok)throw new Error('Could not confirm exact publication request.');
  return normalizeSiteOutcome(await readJson(response),request);
}
async function wait(ms:number,signal:AbortSignal){
  if(signal.aborted)throw new DOMException('Aborted','AbortError');
  await new Promise<void>((resolve,reject)=>{
    const onAbort=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',onAbort);resolve();},ms);
    signal.addEventListener('abort',onAbort,{once:true});
  });
}
export async function reconcileSite(request:SiteRequest,onOutcome:(outcome:SiteOutcome)=>void,signal:AbortSignal){
  // Never create a new request when the previous response is unknown.
  for(let i=0;i<8;i++){
    const outcome=await getExact(request,signal);
    if(outcome){onOutcome(outcome);if(outcome.kind!=='pending')return;}
    if(i<7)await wait(500,signal);
  }
  throw new Error('Exact publication status not confirmed.');
}
export async function publishSite(request:SiteRequest,onOutcome:(outcome:SiteOutcome)=>void,signal:AbortSignal){
  const csrf=document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if(!csrf)throw new Error('Cannot verify session.');
  try{
    const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',signal,headers:{...headers,'Content-Type':'application/json','X-CSRF-TOKEN':csrf},
      body:JSON.stringify(request)});
    // Both durable failed receipts and ordinary preflight validation may use 422.
    // Prefer the exact matching ledger receipt. Only a regular Laravel validation
    // error with no ledger fields proves this request was rejected before acceptance.
    const raw=await readJson(response);
    const outcome=normalizeSiteOutcome(raw,request);
    if(outcome&&(response.ok||outcome.kind==='failed'||outcome.kind==='stale')){
      onOutcome(outcome);if(outcome.kind!=='pending')return;
    }
    if(response.status===422&&record(raw)&&typeof raw.message==='string'&&record(raw.errors)
      && !['request_id','snapshot_id','status','selection','release_id','active_release_id','published_revisions','layout_selection','theme_version'].some(key=>key in raw)){
      onOutcome({kind:'rejected',message:'The site rejected this selection before publishing. Check the required pages and saved revisions.'});return;
    }
    // Ambiguous or malformed receipt: reconcile the original request ID only.
  }catch(error){if(signal.aborted)throw error;}
  await reconcileSite(request,onOutcome,signal);
}

export function contentPreviewHref(id:string,revisionId:string){
  return '/api/v1/content/'+encodeURIComponent(id)+'/revisions/'+encodeURIComponent(revisionId)+'/preview';
}
const singleRequest=(snapshot:PublishSnapshot,themeVersion?:string):SiteRequest=>({request_id:snapshot.token,selection:[{id:snapshot.pageId,revision_id:snapshot.revisionId}],archive_ids:[],...(themeVersion?{theme_version:themeVersion}:{})});
function forItem(snapshot:PublishSnapshot,outcome:SiteOutcome):PublishStatus{
  if(outcome.kind==='rejected')return {requestId:snapshot.token,revisionId:snapshot.revisionId,status:'failed',message:outcome.message};
  const {kind,receipt}=outcome;
  return {requestId:receipt.request_id,revisionId:snapshot.revisionId,
    status:kind==='active'?'active':kind==='pending'?'queued':kind,
    ...(kind==='active'&&receipt.active_release_id?{activeReleaseId:receipt.active_release_id,publishedRevisionId:snapshot.revisionId}:{})};
}
export async function publishContentRevision(snapshot:PublishSnapshot,onStatus:(status:PublishStatus)=>void,signal:AbortSignal,themeVersion?:string){
  await publishSite(singleRequest(snapshot,themeVersion??snapshot.themeVersion),o=>onStatus(forItem(snapshot,o)),signal);
}
export async function reconcileContentRevision(snapshot:PublishSnapshot,onStatus:(status:PublishStatus)=>void,signal:AbortSignal,themeVersion?:string){
  await reconcileSite(singleRequest(snapshot,themeVersion??snapshot.themeVersion),o=>onStatus(forItem(snapshot,o)),signal);
}
