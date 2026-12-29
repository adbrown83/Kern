import React,{useEffect,useRef,useState} from 'react';
import {ContentFields} from './ContentFields';
import {ContentApiError,contentHref,labelFor,listHref,suggestedPath,validateFields} from './content';
import type {ContentDirectory as Directory,ContentRecord,ContentTypeDescriptor,CreateContent,FieldErrors} from './content';
import type {ContentType,TypedFields} from './state.mjs';
import {PublishSelection} from './PublishSelection';
import {publishSite,reconcileSite} from './site-publication';
import type {SiteReceipt} from './site-publication';
import './admin-shell.css';

export function ContentNav({types,active}:{types:ContentTypeDescriptor[];active:ContentType}){
  return <nav className="kern-content-nav" aria-label="Content types">
    {types.map(d=><a href={listHref(d.type)} key={d.type} aria-current={d.type===active?'page':undefined}>
      {labelFor[d.type].many}</a>)}
  </nav>;
}

type CreateProps={descriptor:ContentTypeDescriptor;create:(input:CreateContent,signal:AbortSignal)=>Promise<ContentRecord>;
  onCancel:()=>void;onCreated:(record:ContentRecord)=>void};
function NewDraft({descriptor,create,onCancel,onCreated}:CreateProps){
  const [title,setTitle]=useState(''),[path,setPath]=useState(''),[pathEdited,setPathEdited]=useState(false);
  const [fields,setFields]=useState<TypedFields>(()=>Object.fromEntries(descriptor.fields.map(f=>[f.name,''])));
  const [errors,setErrors]=useState<FieldErrors>({}),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [unconfirmed,setUnconfirmed]=useState(false);
  const ctrl=useRef<AbortController|null>(null),titleField=useRef<HTMLDivElement|null>(null);
  const allowUnload=useRef(false);
  const dirty=!!(title||path||Object.values(fields).some(Boolean));
  useEffect(()=>{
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

  return <section className="kern-new-draft" aria-labelledby="new-draft-heading" ref={titleField}>
    <h2 id="new-draft-heading">New {labelFor[descriptor.type].one.toLowerCase()}</h2>
    <p>Start with the details. The editor opens after the draft is saved.</p>
    {message&&<p role="alert" className="kern-admin-error">{message}</p>}
    <form onSubmit={submit} aria-busy={busy}>
      <ContentFields descriptor={descriptor} title={title} path={path} fields={fields} errors={errors}
        onTitle={value=>{setTitle(value);if(!pathEdited)setPath(suggestedPath(descriptor.type,value));}}
        onPath={value=>{setPath(value);setPathEdited(true);}}
        onField={(name,value)=>setFields(f=>({...f,[name]:value}))} readOnly={busy||unconfirmed} idPrefix="new-content"/>
      <div className="kern-form-actions">
        <button type="submit" className="kern-admin-primary" disabled={busy||unconfirmed}>Create draft</button>
        <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
        {unconfirmed&&<a className="kern-admin-action" href={listHref(descriptor.type)}>Check content list</a>}
        {busy&&<span role="status">Creating draft…</span>}
      </div>
    </form>
  </section>;
}
function statusLabel(row:Directory['items'][number]){
  if(row.status==='archived')return 'Archived';
  if(!row.published_revision_id)return 'Draft';
  return row.draft_revision_id===row.published_revision_id?'Published':'Published · unpublished changes';
}
function dateLabel(date:string){const parsed=new Date(date);return Number.isNaN(parsed.valueOf())?'Not available':parsed.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});}
export function ContentList({directory,active,create,onCreated,latestPublication}:{
  directory:Directory;active:ContentType;create:(input:CreateContent,signal:AbortSignal)=>Promise<ContentRecord>;onCreated:(record:ContentRecord)=>void;latestPublication:SiteReceipt|null|undefined;
}){
  const [creating,setCreating]=useState(false);
  const newButton=useRef<HTMLButtonElement|null>(null);
  const descriptor=directory.types.find(t=>t.type===active);
  const rows=directory.items.filter(row=>row.type===active);
  if(!descriptor)return <div role="alert">This content type is unavailable. <a href="/admin">Return to content</a>.</div>;
  return <div className="kern-admin">
    <a className="kern-admin-skip" href="#main-content">Skip to content</a>
    <header className="kern-admin-header"><div className="kern-admin-brand" aria-label="Kern CMS">Kern <small>· Content</small></div></header>
    <main className="kern-admin-main" id="main-content" tabIndex={-1}>
      <ContentNav types={directory.types} active={active}/>
      <div className="kern-list-heading">
        <div><h1>{labelFor[active].many}</h1><p>{rows.length} {rows.length===1?labelFor[active].one.toLowerCase():labelFor[active].many.toLowerCase()}</p></div>
        {directory.capabilities.can_create&&!creating&&<button ref={newButton} className="kern-admin-primary" onClick={()=>setCreating(true)}>New {labelFor[active].one.toLowerCase()}</button>}
      </div>
      {creating&&<NewDraft descriptor={descriptor} create={create} onCreated={onCreated}
        onCancel={()=>{setCreating(false);requestAnimationFrame(()=>newButton.current?.focus());}}/>}
      <PublishSelection directory={directory} latest={latestPublication} publish={publishSite} reconcile={reconcileSite}/>
      {rows.length===0?<p className="kern-empty">No {labelFor[active].many.toLowerCase()} yet.
        {directory.capabilities.can_create?' Create a draft to get started.':''}</p>:
        <div className="kern-table-scroll" role="region" aria-label={labelFor[active].many+' list'} tabIndex={0}>
          <table className="kern-content-table"><thead><tr><th scope="col">Title</th><th scope="col">Path</th><th scope="col">Status</th><th scope="col">Updated</th></tr></thead>
            <tbody>{rows.map(row=><tr key={row.id}>
              <th scope="row"><a href={contentHref(row.id)}>{row.title}</a></th>
              <td><code>{row.path}</code></td><td>{statusLabel(row)}</td><td><time dateTime={row.updated_at}>{dateLabel(row.updated_at)}</time></td>
            </tr>)}</tbody></table>
        </div>}
    </main>
  </div>;
}
