import React,{useEffect,useRef,useState} from 'react';
import type {ContentTypeDescriptor} from './content';
import {StudioShell} from './StudioShell';
import {readProfile,changePassword,ProfileApiError,validatePasswordChange,type Profile,type PasswordInput,type PasswordField,type PasswordErrors} from './profile';
import {clearStoredBasket} from './review-basket';

function PasswordForm({onAuthLost}:{onAuthLost:(message:string)=>void}){
  const form=useRef<HTMLFormElement>(null),operation=useRef(false),mounted=useRef(true);
  const [busy,setBusy]=useState(false),[errors,setErrors]=useState<PasswordErrors>({}),[message,setMessage]=useState(''),[uncertain,setUncertain]=useState(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  function clearSecrets(){for(const name of ['current_password','password','password_confirmation']){
    const field=form.current?.elements.namedItem(name);if(field instanceof HTMLInputElement)field.value='';
  }}
  function markErrors(value:PasswordErrors){setErrors(value);const first=Object.keys(value)[0];
    requestAnimationFrame(()=>{if(first){const field=form.current?.elements.namedItem(first);if(field instanceof HTMLElement)field.focus();}});
  }
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();if(operation.current||uncertain)return;
    const values=new FormData(event.currentTarget);
    const input={current_password:String(values.get('current_password')??''),password:String(values.get('password')??''),password_confirmation:String(values.get('password_confirmation')??'')} as PasswordInput;
    const invalid=validatePasswordChange(input);setErrors({});setMessage('');
    if(Object.keys(invalid).length){setMessage('Check the highlighted fields.');markErrors(invalid);return;}
    operation.current=true;setBusy(true);clearSecrets();
    try{
      await changePassword(input);
      if(mounted.current){clearStoredBasket();window.location.assign('/login');}
    }catch(reason){
      if(!mounted.current)return;
      const issue=reason instanceof ProfileApiError?reason:new ProfileApiError(0,'Password change could not be confirmed. Sign in again before trying another change.',{},true);
      if([401,403,419].includes(issue.status)){clearStoredBasket();onAuthLost(issue.message);return;}
      setMessage(issue.message);setUncertain(issue.uncertain);markErrors(issue.fieldErrors);
      if(issue.uncertain)requestAnimationFrame(()=>form.current?.querySelector<HTMLElement>('[data-profile-check-signin]')?.focus());
    }finally{
      input.current_password='';input.password='';input.password_confirmation='';operation.current=false;if(mounted.current)setBusy(false);
    }
  }
  const field=(name:PasswordField,label:string,hint?:string)=> <div className="profile-password-field">
    <label htmlFor={'profile-'+name} className="studio-field-label">{label}</label>
    <input id={'profile-'+name} className="studio-input" type="password" name={name} required autoComplete={name==='current_password'?'current-password':'new-password'}
      disabled={busy||uncertain} aria-invalid={!!errors[name]} aria-describedby={[hint,errors[name]?'profile-'+name+'-error':null].filter(Boolean).join(' ')||undefined}/>
    {errors[name]&&<p id={'profile-'+name+'-error'} className="studio-error-text">{errors[name]}</p>}
  </div>;
  return <form ref={form} className="profile-password-form" onSubmit={submit} noValidate aria-label="Change password" aria-busy={busy}>
    <h2>Change password</h2>
    <p>You'll be signed out after changing your password. Other sessions will also be signed out. Sign in again with your new password.</p>
    {message&&<p role="alert" className="studio-error-text">{message}</p>}
    {field('current_password','Current password')}
    {field('password','New password','profile-password-hint')}
    <p id="profile-password-hint" className="studio-status-text">At least 14 characters, no more than 72 UTF-8 bytes, and no control characters.</p>
    {field('password_confirmation','Confirm new password')}
    <div className="profile-password-actions">
      {uncertain?<><a href="/login" className="studio-button" data-profile-check-signin>Check sign-in</a><p className="studio-status-text">If your session is still open, use Log out from the account menu before signing in.</p></>:
        <button type="submit" className="kern-admin-primary" disabled={busy}>Change password</button>}
      {busy&&<span role="status">Changing password…</span>}
    </div>
  </form>;
}

export function ProfilePage({types,canViewLayouts,canViewContent}:{types:ContentTypeDescriptor[];canViewLayouts?:boolean;canViewContent:boolean}){
  const [profile,setProfile]=useState<Profile|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[authLost,setAuthLost]=useState(false);
  const request=useRef<AbortController|null>(null),epoch=useRef(0);
  async function load(){
    request.current?.abort();const ctrl=new AbortController();request.current=ctrl;const next=++epoch.current;
    setLoading(true);setError('');setProfile(null);
    try{const record=await readProfile(ctrl.signal);if(next===epoch.current&&!ctrl.signal.aborted)setProfile(record);}
    catch(reason){if(next!==epoch.current||ctrl.signal.aborted)return;
      if(reason instanceof ProfileApiError&&[401,403,419].includes(reason.status)){setAuthLost(true);clearStoredBasket();setError(reason.message);}
      else setError('Your profile could not be loaded. Retry the request.');
    }finally{if(next===epoch.current&&!ctrl.signal.aborted)setLoading(false);}
  }
  useEffect(()=>{void load();return()=>{request.current?.abort();epoch.current++;};},[]);
  return <StudioShell types={authLost?[]:types} canViewContent={canViewContent&&!authLost} canViewLayouts={!authLost&&canViewLayouts} canManageUsers={authLost?false:undefined}
    topbar={<p className="studio-breadcrumb">Account <span aria-hidden="true">/</span> <strong>My profile</strong></p>}>
    <div className="studio-heading-row"><div><h1>My profile</h1><p>Your account for this site.</p></div></div>
    {loading?<p role="status">Loading profile…</p>:error?<><p role="alert" className="studio-error-text">{error}</p>{authLost?<a className="studio-button" href="/login">Sign in again</a>:<button type="button" className="studio-button" onClick={()=>void load()}>Retry</button>}</>:profile&&<div className="studio-profile-surface">
      <section aria-labelledby="profile-account-details" className="profile-details">
        <h2 id="profile-account-details">Account details</h2>
        <dl><dt>Name</dt><dd>{profile.name}</dd><dt>Email</dt><dd>{profile.email}</dd><dt>Role</dt><dd>{profile.role==='publisher'?'Publisher':profile.role==='editor'?'Editor':'Viewer'}</dd><dt>Layout access</dt><dd>{profile.layout_edit?'Granted':'Not granted'}</dd></dl>
        <p className="studio-status-text">Your account details and access are managed separately from changing your password.</p>
      </section>
      <PasswordForm onAuthLost={message=>{setAuthLost(true);setProfile(null);setError(message);}}/>
    </div>}
  </StudioShell>;
}
