import React,{useEffect,useState} from 'react';
import {ContentApiError,isContentType,isUuid,typeLabel,readContent} from './content';
import type {ContentRow,ContentTypeDescriptor} from './content';
import type {ContentType} from './state.mjs';
import {readLayout} from './layouts';
import type {LayoutSummary} from './layouts';
import type {LayoutKind,SiteReceipt} from './site-publication';
import type {PublicationReview} from './PublishSelection';
import {savedMissingManagedImageAltCount} from './fixture';

// Persist only explicitly selected opaque identities and immutable revision IDs
// in this tab. Titles, bodies, fields and permission decisions are never stored.
export type BasketRef =
  | {kind:'content';id:string;type:ContentType;revision_id:string;intent:'publish'|'remove'|'archive-only'}
  | {kind:'layout';id:string;layoutKind:LayoutKind;revision_id:string;themeVersion:string};
const STORAGE='kern-studio-review-basket-v1';
const LIMIT=100;
export const basketKey=(r:BasketRef)=>r.kind==='content'?r.id:r.layoutKind+':'+r.id;
export const contentRef=(r:ContentRow):BasketRef=>({kind:'content',id:r.id,type:r.type,revision_id:r.draft_revision_id,
  intent:r.status==='archived'?'remove':r.capabilities.can_publish&&r.draft_revision_id!==r.published_revision_id?'publish':'archive-only'});
export const layoutRef=(r:LayoutSummary):BasketRef|null=>r.draft_revision_id&&r.capabilities.can_publish&&!r.source_changed&&r.draft_revision_id!==r.published_revision_id?
  {kind:'layout',id:r.id,layoutKind:r.kind,revision_id:r.draft_revision_id,themeVersion:r.theme_version}:null;
const valid=(x:unknown):x is BasketRef=>{
  if(typeof x!=='object'||x===null)return false;
  const r=x as Partial<BasketRef>;
  return isUuid(r.revision_id)&&(
    r.kind==='content'&&isUuid(r.id)&&isContentType(r.type)&&['publish','remove','archive-only'].includes(r.intent??'')||
    r.kind==='layout'&&typeof r.id==='string'&&/^[a-z0-9][a-z0-9_-]{0,79}$/.test(r.id)&&['template','part'].includes(r.layoutKind??'')&&typeof r.themeVersion==='string'&&/^[0-9][a-z0-9.-]{0,39}$/i.test(r.themeVersion));
};
function load():BasketRef[]{try{
  const value:unknown=JSON.parse(sessionStorage.getItem(STORAGE)??'[]');
  if(!Array.isArray(value)||value.length>LIMIT||!value.every(valid)||new Set(value.map(basketKey)).size!==value.length)return [];
  return value.map(r=>r.kind==='content'?{kind:'content',id:r.id,type:r.type,revision_id:r.revision_id,intent:r.intent}:
    {kind:'layout',layoutKind:r.layoutKind,id:r.id,revision_id:r.revision_id,themeVersion:r.themeVersion});
}catch{return [];}}
function persist(value:BasketRef[]){try{sessionStorage.setItem(STORAGE,JSON.stringify(value));}catch{}}
export function clearStoredBasket(){try{sessionStorage.removeItem(STORAGE);}catch{}}
export function useReviewBasket(){
  const [refs,setRefs]=useState(load);
  const [labels,setLabels]=useState<Record<string,string>>({});
  const [limitError,setLimitError]=useState('');
  function update(fn:(old:BasketRef[])=>BasketRef[]){setRefs(old=>{const next=fn(old);persist(next);return next;});}
  function toggle(ref:BasketRef,label:string){
    const key=basketKey(ref);if(!refs.some(x=>basketKey(x)===key)&&refs.length>=LIMIT){setLimitError('Select up to 100 exact changes per release. Remove a selection before adding another.');return;}setLimitError('');setLabels(old=>({...old,[key]:label}));
    update(old=>old.some(x=>basketKey(x)===key)?old.filter(x=>basketKey(x)!==key):[...old,ref]);
  }
  function toggleAll(items:{ref:BasketRef;label:string}[]){
    const keys=new Set(items.map(x=>basketKey(x.ref)));const additions=items.filter(x=>!refs.some(y=>basketKey(y)===basketKey(x.ref))).length;if(refs.length+additions>LIMIT){setLimitError('Selecting this page would exceed 100 changes. Select fewer individual items.');return;}setLimitError('');setLabels(old=>({...old,...Object.fromEntries(items.map(x=>[basketKey(x.ref),x.label]))}));
    update(old=>items.every(x=>old.some(y=>basketKey(y)===basketKey(x.ref)))?old.filter(x=>!keys.has(basketKey(x))):
      [...old,...items.filter(x=>!old.some(y=>basketKey(y)===basketKey(x.ref))).map(x=>x.ref)]);
  }
  function remove(keys:string[]){setLimitError('');update(old=>old.filter(x=>!keys.includes(basketKey(x))));}
  function clear(){setLimitError('');clearStoredBasket();setRefs([]);setLabels({});}
  useEffect(()=>{const logout=(e:Event)=>{if(e.target instanceof HTMLFormElement&&new URL(e.target.action,location.href).pathname==='/logout')clearStoredBasket();};
    document.addEventListener('submit',logout,true);return()=>document.removeEventListener('submit',logout,true);},[]);
  return {refs,labels,limitError,toggle,toggleAll,remove,clear,has:(key:string)=>refs.some(x=>basketKey(x)===key)};
}
export type ReviewBasket=ReturnType<typeof useReviewBasket>;
function refType(r:BasketRef,types:ContentTypeDescriptor[]){return r.kind==='content'?typeLabel(types,r.type):'Layouts';}
export function BasketBanner({types,basket,onReview,onArchive,disabled,shownKeys=[]}:{types:ContentTypeDescriptor[];basket:ReviewBasket;onReview:()=>void;onArchive?:()=>void;disabled?:boolean;shownKeys?:string[]}){
  if(!basket.refs.length)return null;
  const onPage=basket.refs.filter(x=>shownKeys.includes(basketKey(x))).length;
  const selectedTypes=[...new Set(basket.refs.map(r=>refType(r,types)))];
  return <div className="studio-selection-banner" aria-label="Review basket">
    <p role="status">{basket.refs.length} selected{basket.refs.length!==onPage?' · '+(basket.refs.length-onPage)+' off this page':''}</p>
    <span className="studio-status-text">{selectedTypes.join(' · ')}</span>
    {basket.limitError&&<p role="alert" className="studio-error-text">{basket.limitError}</p>}
    <button className="studio-button" type="button" disabled={disabled} onClick={onReview}>Review selected changes</button>
    {onArchive&&<button className="studio-button" type="button" disabled={disabled||basket.refs.some(x=>x.kind==='layout'||x.intent==='remove')} onClick={onArchive}>Archive selected…</button>}
    <button className="studio-button studio-secondary" type="button" disabled={disabled} onClick={basket.clear}>Clear selection</button>
    <details className="studio-basket-items"><summary>View selected items</summary>
      <p>Selections retain their original saved revision across content types and filters.</p>
      <ul className="studio-review-list">{basket.refs.map(r=><li key={basketKey(r)}><strong>{basket.labels[basketKey(r)]??refType(r,types)+' · '+r.id.slice(-8)}</strong>
        <small>{r.kind==='layout'?'Theme '+r.themeVersion:'Saved revision'} · {r.revision_id}</small>
        <button className="studio-button studio-secondary" type="button" disabled={disabled} onClick={()=>basket.remove([basketKey(r)])}>Remove {basket.labels[basketKey(r)]??r.id.slice(-8)}</button>
      </li>)}</ul>
    </details>
  </div>;
}
export async function resolveContent(ref:Extract<BasketRef,{kind:'content'}>,warn=false):Promise<ContentRow&{missingAltCount:number}>{
  const r=await readContent(ref.id);
  if(r.type!==ref.type||r.draft.id!==ref.revision_id)throw new Error(r.title+': A newer saved revision exists. Remove and reselect this item.');
  return {id:r.id,type:r.type,title:r.title,path:r.path,locale:r.locale,status:r.status,draft_revision_id:r.draft.id,
    published_revision_id:r.published_revision_id,updated_at:'',capabilities:r.capabilities,fields:r.fields,missingAltCount:warn?savedMissingManagedImageAltCount(r.draft.body):0};
}
export async function resolveBasket(refs:BasketRef[],latest:SiteReceipt|null|undefined,defaultVersion:string|undefined,types:ContentTypeDescriptor[]):Promise<{review:PublicationReview;unauthorized:string[]}>{
  const selection:PublicationReview['selection']=[],archive_ids:string[]=[],layout_selection:NonNullable<PublicationReview['layout_selection']>=[],entries:PublicationReview['entries']=[];
  const issues:string[]=[],unauthorized:string[]=[],paths:string[]=[];
  const versions=[...new Set(refs.filter((r):r is Extract<BasketRef,{kind:'layout'}>=>r.kind==='layout').map(r=>r.themeVersion))];
  const theme_version=versions[0]??defaultVersion;
  if(!theme_version)issues.push('An approved theme version is required.');
  if(versions.length>1)issues.push('Layouts from different theme versions cannot be combined. Remove those not matching the selected version.');
  for(const ref of refs){
    const key=basketKey(ref);
    try{
      if(ref.kind==='content'){
        if(!types.some(d=>d.type===ref.type&&d.active!==false))throw new Error('This content type is unavailable in the active theme. Remove the selection.');
        const r=await resolveContent(ref,ref.intent==='publish');
        const removal=ref.intent==='remove';
        entries.push({key,title:r.title,path:r.path,revisionId:ref.revision_id,action:removal?'Remove':'Publish',missingAltCount:removal?undefined:r.missingAltCount});
        if(removal){if(r.status!=='archived'||!r.capabilities.can_publish_archive){issues.push(r.title+': removal is no longer authorized.');continue;}archive_ids.push(r.id);}
        else if(ref.intent==='archive-only'||r.status==='archived'||!r.capabilities.can_publish||r.published_revision_id===r.draft_revision_id){issues.push(r.title+': not an authorized unpublished change.');continue;}
        else{selection.push({id:r.id,revision_id:ref.revision_id});paths.push(r.path);}
      }else{
        const r=await readLayout(ref.layoutKind,ref.id,undefined,ref.themeVersion);
        entries.push({key,title:r.label,path:ref.layoutKind+': '+ref.id,revisionId:ref.revision_id,action:'Layout'});
        if(!r.capabilities.can_publish||r.source_changed||r.draft?.id!==ref.revision_id||r.published_revision_id===ref.revision_id)issues.push(r.label+': layout revision changed or is no longer authorized. Remove and reselect.');
        else layout_selection.push({kind:ref.layoutKind,id:ref.id,revision_id:ref.revision_id});
      }
    }catch(e){
      if(e instanceof ContentApiError&&[401,403,419].includes(e.status))unauthorized.push(key);
      issues.push(refType(ref,types)+' · '+ref.id.slice(-8)+': '+(e instanceof Error?e.message:'Could not verify selection. Remove and reselect.'));
      // Show the original opaque revision, never replace it with a newer draft.
      entries.push({key,title:refType(ref,types)+' · '+ref.id.slice(-8),path:'Selection not verified',revisionId:ref.revision_id,action:ref.kind==='layout'?'Layout':ref.intent==='remove'?'Remove':'Publish'});
    }
  }
  if(!latest?.active_release_id&&(!paths.includes('/')||!paths.includes('/404')))issues.push('The first site release requires the homepage (/) and fallback (/404).');
  return {review:{selection,archive_ids,layout_selection,theme_version,entries,blockedReason:issues.length?issues.join(' '):undefined},unauthorized};
}
