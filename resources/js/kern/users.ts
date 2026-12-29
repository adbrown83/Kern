// Site-local Publisher-only account management. Never carry credentials in list DTOs.
export const USER_ROLES=['publisher','editor','viewer'] as const;
export type UserRole=typeof USER_ROLES[number];
export type UserRecord={id:number;name:string;email:string;role:UserRole;layout_edit:boolean;created_at:string|null};
export type UserQuery={q:string;page:number;per_page:10|25|50|100};
export type UserDirectory={items:UserRecord[];page:number;per_page:UserQuery['per_page'];total:number;last_page:number;capabilities:{can_create:true}};
export type CreateUserInput={name:string;email:string;role:string;password:string;password_confirmation:string};
export type UserField=keyof CreateUserInput;
export type UserErrors=Partial<Record<UserField,string>>;
const fields=['name','email','role','password','password_confirmation'] as const;
const endpoint='/api/v1/users';
const headers={Accept:'application/json'};
const own=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const safeInt=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const chars=(v:string)=>Array.from(v).length;
const controls=/[\u0000-\u001f\u007f-\u009f]/u;
const isRole=(v:unknown):v is UserRole=>typeof v==='string'&&USER_ROLES.includes(v as UserRole);
export const INITIAL_USER_QUERY:UserQuery={q:'',page:1,per_page:25};
export function isUserRecord(value:unknown):value is UserRecord{
  return own(value)&&Object.keys(value).length===6&&safeInt(value.id,1)&&
    typeof value.name==='string'&&!!value.name.trim()&&chars(value.name)<=120&&
    typeof value.email==='string'&&value.email===value.email.trim()&&value.email.length<=254&&
    /^[\x21-\x7e]+@[\x21-\x7e]+$/.test(value.email)&&isRole(value.role)&&typeof value.layout_edit==='boolean'&&
    (value.created_at===null||(typeof value.created_at==='string'&&Number.isFinite(Date.parse(value.created_at))));
}
export function isUserDirectory(value:unknown):value is UserDirectory{
  return own(value)&&Object.keys(value).length===6&&Array.isArray(value.items)&&value.items.every(isUserRecord)&&
    safeInt(value.page,1,100000)&&[10,25,50,100].includes(Number(value.per_page))&&typeof value.per_page==='number'&&
    safeInt(value.total,0)&&safeInt(value.last_page,1)&&value.items.length<=value.per_page&&
    value.items.length<=value.total&&new Set(value.items.map(r=>r.id)).size===value.items.length&&
    own(value.capabilities)&&Object.keys(value.capabilities).length===1&&value.capabilities.can_create===true;
}
export function validateUser(input:CreateUserInput):UserErrors{
  const errors:UserErrors={};
  if(!input.name.trim()||chars(input.name.trim())>120)errors.name='Enter a name of 1–120 characters.';
  const email=input.email.trim();
  if(email.length>254||!/^[-!#$%&'*+./=?^_`{|}~a-zA-Z0-9]+@[a-zA-Z0-9.-]+$/.test(email))errors.email='Enter a valid email address.';
  if(!isRole(input.role))errors.role='Choose a role.';
  if(!input.password.trim()||chars(input.password)<14||new TextEncoder().encode(input.password).length>72||controls.test(input.password))errors.password='Use at least 14 characters, at most 72 UTF-8 bytes, and no control characters.';
  if(input.password!==input.password_confirmation||!input.password_confirmation)errors.password_confirmation='Enter the same password again.';
  return errors;
}
export class UsersApiError extends Error{
  readonly status:number;readonly fieldErrors:UserErrors;readonly uncertain:boolean;
  constructor(status:number,message:string,fieldErrors:UserErrors={},uncertain=false){super(message);this.status=status;this.fieldErrors=fieldErrors;this.uncertain=uncertain;}
}
// Use our fixed copy, never echo arbitrary response strings that could contain credentials.
function fieldErrors(value:unknown):UserErrors{
  if(!own(value)||!own(value.errors))return {};
  const copy:Record<UserField,string>={
    name:'Check the name (1–120 characters).',
    email:'Check the email address. It may already be in use.',
    role:'Choose an available role.',
    password:'Check the password requirements and confirmation.',
    password_confirmation:'Enter the same password again.'
  };
  const result:UserErrors={};
  for(const key of fields)if(Object.hasOwn(value.errors,key))result[key]=copy[key];
  return result;
}
async function json(response:Response):Promise<unknown>{try{return await response.json();}catch{return null;}}
function authFailure(status:number):UsersApiError{
  return new UsersApiError(status,status===403?'You do not have permission to manage users.':'Your session is no longer valid. Sign in again.');
}
export async function readUsers(query:UserQuery,signal?:AbortSignal):Promise<UserDirectory>{
  const params=new URLSearchParams({q:query.q.trim(),page:String(query.page),per_page:String(query.per_page)});
  const response=await fetch(endpoint+'?'+params,{credentials:'same-origin',cache:'no-store',headers,signal});
  if([401,403,419].includes(response.status))throw authFailure(response.status);
  if(!response.ok)throw new UsersApiError(response.status,'Unable to load users. Retry the request.');
  const record=await json(response);
  if(!isUserDirectory(record))throw new UsersApiError(response.status,'Unable to verify the user list. Retry the request.');
  return record;
}
export async function createUser(input:CreateUserInput):Promise<UserRecord>{
  const errors=validateUser(input);
  if(Object.keys(errors).length)throw new UsersApiError(422,'Check the highlighted fields.',errors);
  const token=document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if(!token)throw authFailure(419);
  let response:Response;
  try{response=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{...headers,'Content-Type':'application/json','X-CSRF-TOKEN':token},body:JSON.stringify({...input,name:input.name.trim(),email:input.email.trim().toLowerCase()})});}
  catch{throw new UsersApiError(0,'Creation could not be confirmed. Check the refreshed user list for the email before attempting again.',{},true);}
  const record=await json(response);
  if([401,403,419].includes(response.status))throw authFailure(response.status);
  if(response.status===422)throw new UsersApiError(422,'The user was not created. Check the highlighted fields.',fieldErrors(record));
  if(response.status!==201||!isUserRecord(record)||record.email!==input.email.trim().toLowerCase()||
    record.name!==input.name.trim()||record.role!==input.role||record.layout_edit){
    throw new UsersApiError(response.status,'Creation could not be confirmed. Check the refreshed user list for the email before attempting again.',{},true);
  }
  return record;
}
