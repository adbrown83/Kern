// Own authenticated profile; never accept an account ID or role mutation.
import type {UserRole} from './users';
const PROFILE_ROLES:readonly UserRole[]=['publisher','editor','viewer'];
export type Profile={id:number;name:string;email:string;role:UserRole;layout_edit:boolean};
export type PasswordInput={current_password:string;password:string;password_confirmation:string};
export type PasswordField=keyof PasswordInput;
export type PasswordErrors=Partial<Record<PasswordField,string>>;
const fields=['current_password','password','password_confirmation'] as const;
const object=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
export function isProfile(value:unknown):value is Profile{
  return object(value)&&Object.keys(value).length===5&&Number.isSafeInteger(value.id)&&Number(value.id)>0&&
    typeof value.name==='string'&&!!value.name.trim()&&Array.from(value.name).length<=120&&typeof value.email==='string'&&
    value.email===value.email.trim()&&value.email.length<=254&&/^[\x21-\x7e]+@[\x21-\x7e]+$/.test(value.email)&&
    typeof value.role==='string'&&PROFILE_ROLES.includes(value.role as UserRole)&&typeof value.layout_edit==='boolean';
}
export function validatePasswordChange(input:PasswordInput):PasswordErrors{
  const errors:PasswordErrors={};
  if(!input.current_password||new TextEncoder().encode(input.current_password).length>1024)errors.current_password='Enter your current password (up to 1,024 UTF-8 bytes).';
  if(!input.password.trim()||Array.from(input.password).length<14||new TextEncoder().encode(input.password).length>72||/[\u0000-\u001f\u007f-\u009f]/u.test(input.password))
    errors.password='Use at least 14 characters, at most 72 UTF-8 bytes, and no control characters.';
  else if(input.password===input.current_password)errors.password='Choose a different password.';
  if(!input.password_confirmation||input.password_confirmation!==input.password)errors.password_confirmation='Enter the same new password again.';
  return errors;
}
export class ProfileApiError extends Error{
  readonly status:number;readonly fieldErrors:PasswordErrors;readonly uncertain:boolean;
  constructor(status:number,message:string,fieldErrors:PasswordErrors={},uncertain=false){super(message);this.status=status;this.fieldErrors=fieldErrors;this.uncertain=uncertain;}
}
async function json(response:Response):Promise<unknown>{try{return await response.json();}catch{return null;}}
const headers={Accept:'application/json'};
const endpoint='/api/v1/profile';
function safeFields(value:unknown):PasswordErrors{
  if(!object(value)||!object(value.errors))return {};
  const copy:Record<PasswordField,string>={
    current_password:'Check your current password.',
    password:'Check the new password requirements. Choose a different password.',
    password_confirmation:'Enter the same new password again.'
  };
  const result:PasswordErrors={};
  for(const key of fields)if(Object.hasOwn(value.errors,key))result[key]=copy[key];
  return result;
}
export async function readProfile(signal?:AbortSignal):Promise<Profile>{
  const response=await fetch(endpoint,{credentials:'same-origin',cache:'no-store',headers,signal});
  if([401,403,419].includes(response.status))throw new ProfileApiError(response.status,'Your session is no longer available. Sign in again.');
  if(!response.ok)throw new ProfileApiError(response.status,'Your profile could not be loaded. Retry the request.');
  const record=await json(response);
  if(!isProfile(record))throw new ProfileApiError(response.status,'Your profile could not be verified. Retry the request.');
  return record;
}
export async function changePassword(input:PasswordInput):Promise<void>{
  const errors=validatePasswordChange(input);
  if(Object.keys(errors).length)throw new ProfileApiError(422,'Check the highlighted fields.',errors);
  const token=document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if(!token)throw new ProfileApiError(419,'Your session is no longer available. Sign in again.');
  let response:Response;
  try{response=await fetch(endpoint+'/password',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{...headers,'Content-Type':'application/json','X-CSRF-TOKEN':token},
    body:JSON.stringify({current_password:input.current_password,password:input.password,password_confirmation:input.password_confirmation})});}
  catch{throw new ProfileApiError(0,'Password change could not be confirmed. Sign in again to check your account before trying another change.',{},true);}
  const body=await json(response);
  if([401,403,419].includes(response.status))throw new ProfileApiError(response.status,'Your session is no longer available. Sign in again.');
  if(response.status===422)throw new ProfileApiError(422,'The password was not changed. Check the highlighted fields.',safeFields(body));
  if(response.status===429)throw new ProfileApiError(429,'Too many password-change attempts. Wait one minute before trying again.');
  if(response.status===503)throw new ProfileApiError(503,'Password changes are unavailable for this site configuration. Contact your site administrator.');
  if(response.status!==200||!object(body)||Object.keys(body).length!==2||body.message!=='Password changed. Sign in again.'||body.redirect!=='/login')
    throw new ProfileApiError(response.status,'Password change could not be confirmed. Sign in again to check your account before trying another change.',{},true);
}
