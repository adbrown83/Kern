import React,{useEffect,useRef,useState} from 'react';
import {ReviewDialog} from './StudioShell';
import type {SiteOutcome,SiteReceipt,SiteRequest} from './site-publication';
export type PublicationReview={
  selection:SiteRequest['selection'];archive_ids:SiteRequest['archive_ids'];layout_selection?:SiteRequest['layout_selection'];theme_version?:string;
  entries:Array<{key:string;title:string;path:string;revisionId?:string;action:'Publish'|'Remove'|'Layout';missingAltCount?:number}>;
  blockedReason?:string;
};
type Action=(request:SiteRequest,onOutcome:(outcome:SiteOutcome)=>void,signal:AbortSignal)=>Promise<void>;
type Props={latest:SiteReceipt|null|undefined;canPublishContent:boolean;canPublishLayouts?:boolean;
  review:PublicationReview|null;onCloseReview:()=>void;onPublished:()=>void;publish:Action;reconcile:Action};
type Status='idle'|'busy'|'pending'|'unknown'|'active'|'failed'|'stale';
function requestFromReceipt(receipt:SiteReceipt):SiteRequest {
  // Effective theme_version is not necessarily the original requested override.
  // Only the explicitly echoed requested value participates in the resume fingerprint.
  return {request_id:receipt.request_id,selection:receipt.selection,archive_ids:receipt.archive_ids,
    ...(receipt.layout_selection?.length?{layout_selection:receipt.layout_selection}:{}),
    ...(typeof receipt.requested_theme_version==='string'?{theme_version:receipt.requested_theme_version}:{})};
}
export function PublishSelection({latest,canPublishContent,canPublishLayouts=false,review,onCloseReview,onPublished,publish,reconcile}:Props){
  const pending=latest?.status==='pending';
  const [request,setRequest]=useState<SiteRequest|null>(pending?requestFromReceipt(latest):null);
  const [status,setStatus]=useState<Status>(pending?'unknown':'idle');
  const [durablePending,setDurablePending]=useState(Boolean(pending));
  const [message,setMessage]=useState(pending?'A site publication is pending. Check its status before publishing again.':'');
  const ctrl=useRef<AbortController|null>(null),localRequest=useRef<string|null>(null);
  useEffect(()=>()=>ctrl.current?.abort(),[]);
  useEffect(()=>{
    if(!ctrl.current&&!localRequest.current&&latest?.status==='pending'){
      setRequest(requestFromReceipt(latest));setStatus('unknown');setDurablePending(true);
      setMessage('A site publication is pending. Check its status before publishing again.');
    }
  },[latest?.request_id,latest?.status]);
  const canAct=canPublishContent||canPublishLayouts;
  function allowed(next:SiteRequest){
    return (!next.selection.length&&!next.archive_ids.length||canPublishContent)&&
      (!(next.layout_selection?.length)||canPublishLayouts);
  }
  const blocked=['busy','pending','unknown','stale'].includes(status)||latest===undefined||
    (latest?.status==='pending'&&status==='idle');
  async function handle(action:Action,next:SiteRequest){
    if(ctrl.current||!allowed(next))return;
    const c=new AbortController();ctrl.current=c;localRequest.current=next.request_id;setRequest(next);setStatus('busy');
    setMessage('Publishing the selected saved revisions…');
    let terminal=false;
    try{
      await action(next,outcome=>{
        if(c.signal.aborted)return;
        if(outcome.kind==='rejected'){terminal=true;setDurablePending(false);setStatus('failed');setMessage(outcome.message);return;}
        if(outcome.kind==='active'){
          terminal=true;setDurablePending(false);setStatus('active');setMessage('The selected revisions are live.');
          onCloseReview();onPublished();
        } else if(outcome.kind==='failed'){terminal=true;setDurablePending(false);setStatus('failed');setMessage('Publication failed. The preceding release remains live.');}
        else if(outcome.kind==='stale'){terminal=true;setDurablePending(false);setStatus('stale');setMessage('Publication was superseded. Refresh the content list before trying again.');}
        else {setDurablePending(true);setStatus('pending');setMessage('Publication is pending. No new release has been confirmed.');}
      },c.signal);
    }catch{}finally{
      if(!c.signal.aborted&&!terminal){setStatus('unknown');setMessage('Publication could not be confirmed. Check the exact request status before trying again.');}
      if(ctrl.current===c)ctrl.current=null;
      if(terminal)localRequest.current=null;
    }
  }
  function submit(){
    if(!review||blocked||review.blockedReason)return;
    const next:SiteRequest={request_id:crypto.randomUUID(),selection:review.selection.map(x=>({...x})),archive_ids:[...review.archive_ids],
      ...(review.layout_selection?.length?{layout_selection:review.layout_selection.map(x=>({...x}))}:{}),
      ...(review.theme_version?{theme_version:review.theme_version}:{})};
    void handle(publish,next);
  }
  const pendingControls=status==='unknown'&&request&&allowed(request)&&<div className="studio-dialog-actions studio-inline-actions">
    <button type="button" className="studio-button" onClick={()=>void handle(reconcile,request)}>Check publication status</button>
    {durablePending&&<button type="button" className="studio-button" onClick={()=>void handle(publish,request)}>Resume pending publication</button>}
  </div>;
  const statusMessage=message&&<p className={['failed','unknown','stale'].includes(status)?'studio-error-text':'studio-status-text'}
    role={['failed','unknown','stale'].includes(status)?'alert':'status'}>{message}</p>;
  const pendingDetails=status==='unknown'&&request&&durablePending&&<details className="studio-pending-details">
    <summary>Original pending selection</summary>
    <p>Resume uses the same request and exact saved revision IDs; newer drafts are not included.</p>
    <ul className="studio-review-list">
      {request.selection.map(x=><li key={x.id}>Content <code>{x.id}</code><small>Revision {x.revision_id}</small></li>)}
      {request.archive_ids.map(id=><li key={id}>Remove <code>{id}</code></li>)}
      {request.layout_selection?.map(x=><li key={x.kind+':'+x.id}>Layout {x.kind}: {x.id}<small>Revision {x.revision_id}</small></li>)}
    </ul>
  </details>;
  if(!canAct&&!pending)return null;
  return <>
    {(statusMessage||latest===undefined||pendingDetails)&&!review&&<section className="studio-publication-status" aria-label="Site publication">
      {latest===undefined&&<p role="alert" className="studio-error-text">Publication status is unavailable. Refresh before publishing.</p>}
      {statusMessage}{pendingControls}{pendingDetails}
      {status==='stale'&&<button type="button" className="studio-button" onClick={()=>window.location.reload()}>Refresh content list</button>}
    </section>}
    {review&&<ReviewDialog title="Review changes" onClose={onCloseReview}
      actions={<><button type="button" className="studio-button" onClick={onCloseReview}>Close review</button>
        <button type="button" className="kern-admin-primary" disabled={blocked||!!review.blockedReason||!review.entries.length} onClick={submit}>Publish {review.entries.length} selected {review.entries.length===1?'change':'changes'}</button></>}>
      <p>Only the saved revisions and removals below are selected. Unselected newer drafts remain private.</p>
      {review.theme_version&&<p className="studio-status-text">Approved theme version: <strong>{review.theme_version}</strong>. This exact version will be used for the release.</p>}
      <ul className="studio-review-list">{review.entries.map(entry=><li key={entry.key}><strong>{entry.title}</strong>
        <small>{entry.action} · {entry.path}{entry.revisionId?' · revision '+entry.revisionId:''}</small>
        {!!entry.missingAltCount&&<small className="studio-status-text">Accessibility warning: {entry.missingAltCount===1?'1 image lacks':`${entry.missingAltCount} images lack`} alternative text and {entry.missingAltCount===1?'is':'are'} not marked decorative. Publication can proceed.</small>}</li>)}</ul>
      {review.layout_selection?.length?<p>Shared layout changes may affect all routes using the selected template or part. Publication rebuilds the coherent site.</p>:null}
      {review.blockedReason&&<p role="alert" className="studio-error-text">{review.blockedReason}</p>}
      {latest===undefined&&<p role="alert">Publication status is unavailable. Refresh before publishing.</p>}
      {statusMessage}{pendingControls}{pendingDetails}
    </ReviewDialog>}
  </>;
}
