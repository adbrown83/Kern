import React,{useEffect,useRef,useState} from 'react';
import type {ContentTypeDescriptor} from './content';
import {StudioShell,StudioIcon} from './StudioShell';
import {createUser,readUsers,UsersApiError,INITIAL_USER_QUERY,validateUser} from './users';
import type {CreateUserInput,UserDirectory as Directory,UserErrors,UserField,UserQuery,UserRecord,UserRole} from './users';

const roleNames:Record<UserRole,string>={publisher:'Publisher',editor:'Editor',viewer:'Viewer'};
const roleHelp:Record<UserRole,string>={
  publisher:'Can create and edit content, publish changes, and manage users.',
  editor:'Can create and edit content drafts, but cannot publish changes or manage users.',
  viewer:'Can sign in, but private Studio editing and management are not available to this role.'
};
function CreateUserDialog({onClose,onCreated,onCheck,onDenied}:{onClose:()=>void;onCreated:(user:UserRecord)=>void;onCheck:(email:string)=>void;onDenied:(error:UsersApiError)=>void}){
  const dialog=useRef<HTMLDialogElement>(null),form=useRef<HTMLFormElement>(null);
  const operation=useRef(false),prior=useRef<HTMLElement|null>(null),mounted=useRef(true);
  const [busy,setBusy]=useState(false),[role,setRole]=useState<UserRole|''>(''),[error,setError]=useState(''),[errors,setErrors]=useState<UserErrors>({}),[uncertain,setUncertain]=useState<string|null>(null);
  useEffect(()=>{
    mounted.current=true;prior.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const current=dialog.current;current?.showModal();form.current?.querySelector<HTMLInputElement>('[name=name]')?.focus();
    return()=>{mounted.current=false;current?.close();prior.current?.isConnected&&prior.current.focus();};
  },[]);
  function clearSecrets(){
    for(const name of ['password','password_confirmation']){
      const input=form.current?.elements.namedItem(name);if(input instanceof HTMLInputElement)input.value='';
    }
  }
  function close(){if(operation.current)return;clearSecrets();onClose();}
  function showErrors(value:UserErrors){
    setErrors(value);
    const first=Object.keys(value)[0];
    requestAnimationFrame(()=>{if(first){const input=form.current?.elements.namedItem(first);if(input instanceof HTMLElement)input.focus();}});
  }
  async function submit(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();if(operation.current||uncertain!==null)return;
    const values=new FormData(e.currentTarget);
    const input=Object.fromEntries(['name','email','role','password','password_confirmation'].map(key=>[key,String(values.get(key)??'')])) as CreateUserInput;
    const invalid=validateUser(input);
    setError('');setErrors({});
    if(Object.keys(invalid).length){setError('Check the highlighted fields.');showErrors(invalid);return;}
    operation.current=true;setBusy(true);
    // Do not store password values in React state. Clear the inputs once sent;
    // a rejected submission requires re-entry of the chosen password.
    clearSecrets();
    try{
      const user=await createUser(input);
      if(mounted.current)onCreated(user);
    }catch(reason){
      if(!mounted.current)return;
      const issue=reason instanceof UsersApiError?reason:new UsersApiError(0,'Creation could not be confirmed. Check the user list before attempting again.',{},true);
      if([401,403,419].includes(issue.status)){onDenied(issue);return;}
      setError(issue.message);
      if(issue.uncertain){setUncertain(input.email.trim().toLowerCase());requestAnimationFrame(()=>dialog.current?.querySelector<HTMLElement>('[data-check-users]')?.focus());}
      else showErrors(issue.fieldErrors);
    }finally{
      // Avoid retaining credentials in application state or displaying them.
      input.password='';input.password_confirmation='';operation.current=false;if(mounted.current)setBusy(false);
    }
  }
  const fieldProps=(name:UserField,hint?:string)=>({id:'new-user-'+name,name,disabled:busy||uncertain!==null,
    'aria-invalid':!!errors[name],'aria-describedby':[hint,errors[name]?'new-user-'+name+'-error':null].filter(Boolean).join(' ')||undefined});
  const fieldError=(name:UserField)=>errors[name]&&<p className="studio-error-text" id={'new-user-'+name+'-error'}>{errors[name]}</p>;
  // Native modal supplies inert background/escape semantics. At a Tab
  // boundary keep keyboard focus in this particular dialog (Chromium may
  // otherwise leave the document for browser chrome). Do not trap globally.
  function wrapTab(event:React.KeyboardEvent<HTMLDialogElement>){
    if(event.key!=='Tab'||event.defaultPrevented)return;
    const current=event.currentTarget;
    const controls=[...current.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]')]
      .filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&!el.closest('[hidden],[inert],[aria-hidden=true]')&&
        el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible');
    const first=controls[0],last=controls[controls.length-1];
    if(!first||!last){event.preventDefault();return;}
    const focused=document.activeElement;
    if(event.shiftKey&&(focused===first||!current.contains(focused))){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&(focused===last||!current.contains(focused))){event.preventDefault();first.focus();}
  }
  return <dialog ref={dialog} className="studio-dialog users-dialog" aria-labelledby="new-user-title" onCancel={e=>{e.preventDefault();close();}} onKeyDown={wrapTab}>
    <form ref={form} onSubmit={submit} noValidate aria-busy={busy}>
      <header><h2 id="new-user-title">Add user</h2><button type="button" className="studio-icon-button" aria-label="Dismiss dialog" onClick={close} disabled={busy}><StudioIcon name="close"/></button></header>
      <div className="studio-dialog-body users-form">
        <p>Create a local account. No invitation or email will be sent.</p>
        {error&&<p role="alert" className="studio-error-text">{error}</p>}
        <label htmlFor="new-user-name" className="studio-field-label">Name</label>
        <input className="studio-input" autoComplete="name" required {...fieldProps('name')}/>{fieldError('name')}
        <label htmlFor="new-user-email" className="studio-field-label">Email</label>
        <input className="studio-input" autoComplete="email" type="email" required {...fieldProps('email')}/>{fieldError('email')}
        <label htmlFor="new-user-role" className="studio-field-label">Role</label>
        <select className="studio-select" required {...fieldProps('role','new-user-role-help')} value={role} onChange={e=>setRole(e.currentTarget.value as UserRole|'')}>
          <option value="">Choose a role</option><option value="publisher">Publisher</option><option value="editor">Editor</option><option value="viewer">Viewer</option>
        </select>{fieldError('role')}
        <div id="new-user-role-help" className="users-role-help">
          {role?<p>{roleHelp[role]}</p>:<dl>{(Object.keys(roleNames) as UserRole[]).map(key=><React.Fragment key={key}><dt>{roleNames[key]}</dt><dd>{roleHelp[key]}</dd></React.Fragment>)}</dl>}
          <p>Layout editing access is not granted when creating an account.</p>
        </div>
        <label className="studio-field-label" htmlFor="new-user-password">Password</label>
        <input className="studio-input" type="password" autoComplete="new-password" required {...fieldProps('password','new-user-password-help')}/>
        <p id="new-user-password-help" className="studio-status-text">At least 14 characters, no more than 72 UTF-8 bytes, and no control characters.</p>{fieldError('password')}
        <label className="studio-field-label" htmlFor="new-user-password_confirmation">Confirm password</label>
        <input className="studio-input" type="password" autoComplete="new-password" required {...fieldProps('password_confirmation')}/>{fieldError('password_confirmation')}
      </div>
      <footer className="studio-dialog-actions">
        {busy&&<span role="status">Creating user…</span>}
        {uncertain!==null?<button type="button" data-check-users className="kern-admin-primary" onClick={()=>{clearSecrets();onCheck(uncertain);}}>Check user list</button>:
          <button type="submit" className="kern-admin-primary" disabled={busy}>Create user</button>}
        <button type="button" className="studio-button" onClick={close} disabled={busy}>Cancel</button>
      </footer>
    </form>
  </dialog>;
}
function formatDate(value:string|null){return value===null?'Not available':new Date(value).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});}
export function UserDirectory({types,canViewLayouts}:{types:ContentTypeDescriptor[];canViewLayouts?:boolean}){
  const [query,setQuery]=useState(INITIAL_USER_QUERY),[search,setSearch]=useState(''),[directory,setDirectory]=useState<Directory|null>(null);
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[denied,setDenied]=useState(false),[creating,setCreating]=useState(false),[status,setStatus]=useState('');
  const request=useRef<AbortController|null>(null),epoch=useRef(0),createButton=useRef<HTMLButtonElement>(null),resultStatus=useRef<HTMLParagraphElement>(null);
  function deny(reason:UsersApiError){
    request.current?.abort();epoch.current++;setDirectory(null);setCreating(false);setDenied(true);setError(reason.message);setLoading(false);
  }
  async function load(next:UserQuery){
    request.current?.abort();const ctrl=new AbortController();request.current=ctrl;const id=++epoch.current;
    setQuery(next);setLoading(true);setError('');setDirectory(null);
    try{
      const result=await readUsers(next,ctrl.signal);
      if(id===epoch.current&&!ctrl.signal.aborted){setDirectory(result);setQuery({...next,page:result.page,per_page:result.per_page});}
    }catch(reason){
      if(id!==epoch.current||ctrl.signal.aborted)return;
      if(reason instanceof UsersApiError&&[401,403,419].includes(reason.status))deny(reason);
      else setError('Unable to load users. Retry the request.');
    }finally{if(id===epoch.current&&!ctrl.signal.aborted)setLoading(false);}
  }
  useEffect(()=>{void load(INITIAL_USER_QUERY);return()=>{request.current?.abort();epoch.current++;};},[]);
  function searchFor(e:React.FormEvent){e.preventDefault();setStatus('');const q=search.trim();if(Array.from(q).length>120){setError('Search must be 120 characters or fewer.');return;}void load({...query,q,page:1});}
  function finish(user:UserRecord){
    setCreating(false);setStatus('User created.');setSearch(user.email);
    void load({...query,q:user.email,page:1}).finally(()=>requestAnimationFrame(()=>resultStatus.current?.focus()));
  }
  function check(email:string){
    setCreating(false);setStatus('Check whether the account exists before attempting creation again.');setSearch(email);
    void load({...query,q:email,page:1}).finally(()=>requestAnimationFrame(()=>resultStatus.current?.focus()));
  }
  const showCreate=!!directory?.capabilities.can_create&&!denied;
  return <StudioShell types={types} usersActive={!denied} canManageUsers={!denied} canViewLayouts={canViewLayouts} topbar={<p className="studio-breadcrumb">Settings <span aria-hidden="true">/</span> <strong>Users</strong></p>}>
    <div className="studio-heading-row"><div><h1>Users</h1><p>Manage access to this site.</p></div>
      {showCreate&&<button ref={createButton} type="button" className="kern-admin-primary" onClick={()=>setCreating(true)}>Add user</button>}
    </div>
    {status&&<p role="status" tabIndex={-1} ref={resultStatus}>{status}</p>}
    {error&&<p role="alert" className="studio-error-text">{error}</p>}
    {denied?<a href="/admin">Return to content list</a>:<>
      <form className="studio-form-controls users-search" onSubmit={searchFor}>
        <div className="studio-search-group"><label className="studio-field-label" htmlFor="users-search">Search users</label>
          <div className="studio-search-input-wrap"><StudioIcon name="search"/><input type="search" id="users-search" className="studio-input" value={search} onChange={e=>setSearch(e.currentTarget.value)} placeholder="Name or email"/></div>
        </div><button className="studio-button" type="submit" disabled={loading}>Search</button>
        <div><label className="studio-field-label" htmlFor="users-page-size">Rows per page</label>
          <select id="users-page-size" className="studio-select" value={query.per_page} disabled={loading} onChange={e=>{setStatus('');void load({...query,page:1,per_page:Number(e.currentTarget.value) as UserQuery['per_page']});}}>
            {[10,25,50,100].map(size=><option key={size}>{size}</option>)}
          </select>
        </div>
      </form>
      {loading?<p role="status">Loading users…</p>:!directory?<button className="studio-button" onClick={()=>void load(query)}>Retry</button>:<>
        <p className="studio-status-text" aria-live="polite">{directory.total===0?'No matching users.':`Showing ${(directory.page-1)*directory.per_page+1}–${(directory.page-1)*directory.per_page+directory.items.length} of ${directory.total} users`}</p>
        {directory.items.length===0?<p>{query.q?'Try another name or email.':'No accounts to display.'}</p>:<div className="studio-table-frame">
          <p className="studio-table-scroll-hint">Scroll horizontally to see all user details.</p>
          <div className="studio-table-region" role="region" aria-label="User table" tabIndex={0}>
            <table className="studio-table users-table" aria-label="Users"><thead><tr>{['Name','Email','Role','Layout access','Created'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
              <tbody>{directory.items.map(user=><tr key={user.id}><th scope="row">{user.name}</th><td>{user.email}</td><td>{roleNames[user.role]}</td><td>{user.layout_edit?'Granted':'Not granted'}</td><td className="studio-date">{formatDate(user.created_at)}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="studio-pagination"><span>Page {directory.page} of {directory.last_page}</span><div className="studio-pagination-controls">
            <button className="studio-button" type="button" disabled={directory.page<=1} onClick={()=>{setStatus('');void load({...query,page:directory.page-1});}}>Previous</button>
            <button className="studio-button" type="button" disabled={directory.page>=directory.last_page} onClick={()=>{setStatus('');void load({...query,page:directory.page+1});}}>Next</button>
          </div></div>
        </div>}
      </>}
    </>}
    {creating&&showCreate&&<CreateUserDialog onClose={()=>setCreating(false)} onCreated={finish} onDenied={deny} onCheck={check}/>}
  </StudioShell>;
}
