import React,{useEffect,useRef,useState} from 'react';
import {labelFor} from './content';
import type {ContentDirectory} from './content';
import type {SiteOutcome,SiteReceipt,SiteRequest} from './site-publication';
type Action=(request:SiteRequest,onOutcome:(outcome:SiteOutcome)=>void,signal:AbortSignal)=>Promise<void>;
type Props={directory:ContentDirectory;latest:SiteReceipt|null|undefined;publish:Action;reconcile:Action};

export function PublishSelection({directory,latest,publish,reconcile}:Props){
  // undefined distinguishes failed/unavailable status lookup from a confirmed absence of any release.
  const previousPending=latest?.status==='pending'&&latest.archive_ids.length===0&&latest.selection.length>0;
  const [open,setOpen]=useState(false),[selected,setSelected]=useState<string[]>([]);
  const [request,setRequest]=useState<SiteRequest|null>(previousPending?{request_id:latest!.request_id,selection:latest!.selection,archive_ids:[]}:null);
  const [status,setStatus]=useState<'idle'|'busy'|'pending'|'unknown'|'active'|'failed'|'stale'>(previousPending?'unknown':'idle');
  const [activeRelease,setActiveRelease]=useState<string|null|undefined>(latest===undefined?undefined:latest?.active_release_id??null);
  const [durablePending,setDurablePending]=useState(Boolean(previousPending));
  const [message,setMessage]=useState(previousPending?'A site publication is pending. Check its status before publishing again.':'');
  const ctrl=useRef<AbortController|null>(null);
  useEffect(()=>()=>ctrl.current?.abort(),[]);
  const candidates=directory.items.filter(x=>x.capabilities.can_publish&&x.status!=='archived'&&x.draft_revision_id!==x.published_revision_id);
  const chosen=candidates.filter(x=>selected.includes(x.id));
  const firstRelease=activeRelease===null;
  const blocked=['busy','pending','unknown','active','stale'].includes(status)||activeRelease===undefined||
    (latest?.status==='pending'&&!previousPending);
  const includesRequired=chosen.some(x=>x.path==='/')&&chosen.some(x=>x.path==='/404');
  const canInclude=candidates.length>0&&activeRelease!==undefined;
  const canSubmit=!blocked&&chosen.length>0&&(!firstRelease||includesRequired);
  if(!directory.items.some(x=>x.capabilities.can_publish))return null;
  function toggle(id:string){setSelected(all=>all.includes(id)?all.filter(x=>x!==id):[...all,id]);}
  async function handle(action:Action,next:SiteRequest){
    if(ctrl.current)return;
    const c=new AbortController();ctrl.current=c;setRequest(next);setStatus('busy');setMessage('Publishing the selected saved revisions…');
    let terminal=false;
    try{
      await action(next,outcome=>{
        if(c.signal.aborted)return;
        if(outcome.kind==='rejected'){terminal=true;setDurablePending(false);setStatus('failed');setMessage(outcome.message);return;}
        setActiveRelease(outcome.receipt.active_release_id);
        if(outcome.kind==='active'){terminal=true;setDurablePending(false);setStatus('active');setMessage('The selected revisions are live. Refresh the content list to see current status.');}
        else if(outcome.kind==='failed'){terminal=true;setDurablePending(false);setStatus('failed');setMessage('Publication failed. The preceding release remains live.');}
        else if(outcome.kind==='stale'){terminal=true;setDurablePending(false);setStatus('stale');setMessage('Publication was superseded. Refresh the content list before trying again.');}
        else {setDurablePending(true);setStatus('pending');setMessage('Publication is pending. No new release has been confirmed.');}
      },c.signal);
    }catch{}finally{
      if(!c.signal.aborted&&!terminal){setStatus('unknown');setMessage('Publication could not be confirmed. Check the exact request status before trying again.');}
      if(ctrl.current===c)ctrl.current=null;
    }
  }
  function submit(e:React.FormEvent){
    e.preventDefault();
    if(!canSubmit)return;
    void handle(publish,{request_id:crypto.randomUUID(),selection:chosen.map(x=>({id:x.id,revision_id:x.draft_revision_id})),archive_ids:[]});
  }
  return <section className="kern-publish-selection" aria-labelledby="site-publication-heading">
    <h2 id="site-publication-heading">Site publication</h2>
    {activeRelease===undefined&&<p role="alert">Publication status is unavailable. Refresh before publishing.</p>}
    {latest?.status==='pending'&&!previousPending&&<p role="alert">A publication including archive changes is pending. Refresh to check its status.</p>}
    {message&&<p role={['failed','unknown','stale'].includes(status)?'alert':'status'}>{message}</p>}
    {status==='unknown'&&request&&<div className="kern-form-actions">
      <button type="button" onClick={()=>void handle(reconcile,request)}>Check publication status</button>
      {durablePending&&<button type="button" onClick={()=>void handle(publish,request)}>Resume pending publication</button>}
    </div>}
    {status==='unknown'&&request&&durablePending&&<details>
      <summary>Original pending selection (do not change)</summary>
      <p className="kern-field-hint">Resume uses the same request ID and saved revisions; it does not include any newer drafts.</p>
      <p className="kern-admin-meta">Request: <code>{request.request_id}</code></p>
      <ul>{request.selection.map(item=><li key={item.id}>
        {directory.items.find(row=>row.id===item.id)?.title??item.id} · revision <code>{item.revision_id}</code>
      </li>)}</ul>
    </details>}
    {['active','stale'].includes(status)&&<a href={window.location.pathname+window.location.search} className="kern-admin-action">Refresh content list</a>}
    {!blocked&&canInclude&&!open&&<button type="button" onClick={()=>setOpen(true)}>Publish selected drafts</button>}
    {!blocked&&!candidates.length&&<p>No unpublished revisions are available to publish.</p>}
    {open&&<form onSubmit={submit} aria-busy={status==='busy'||status==='pending'}>
      <p>Select the exact saved drafts to make live. All other drafts stay private.
        {firstRelease?' The first release must include the homepage (/) and fallback (/404).':''}</p>
      <fieldset disabled={blocked}><legend>Saved revisions to publish</legend>
        {candidates.map(row=><label key={row.id} className="kern-selection-row">
          <input type="checkbox" checked={selected.includes(row.id)} onChange={()=>toggle(row.id)}
            aria-label={'Select '+row.title+' ('+row.path+') draft for publication'}/>
          <span>{row.title} <small>{labelFor[row.type].one} · {row.path}</small></span>
        </label>)}
      </fieldset>
      <p>{chosen.length} {chosen.length===1?'revision':'revisions'} selected.</p>
      {firstRelease&&!includesRequired&&<p className="kern-field-hint">Select both / and /404 to enable the first release.</p>}
      <div className="kern-form-actions">
        <button type="submit" className="kern-admin-primary" disabled={!canSubmit}>Publish {chosen.length} selected {chosen.length===1?'draft':'drafts'}</button>
        <button type="button" disabled={blocked} onClick={()=>{setOpen(false);setSelected([]);}}>Cancel</button>
      </div>
    </form>}
  </section>;
}
