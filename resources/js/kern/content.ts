// Phase 2A same-origin content API adapter. The server owns validation and all permissions.
import type {ContentType,PageRecord,SeoValues,TypedFields} from './state.mjs';
import {directorySearch} from './directory-query.mjs';
import type {DirectoryQuery} from './directory-query.mjs';
export const CONTENT_TYPES = ['page','service','staff','article'] as const;
export const labelFor = {
  page:{one:'Page',many:'Pages',prefix:''},
  service:{one:'Service',many:'Services',prefix:'/services'},
  staff:{one:'Staff member',many:'Staff',prefix:'/staff'},
  article:{one:'Article',many:'Articles',prefix:'/news'},
} as const;
export type FieldDescriptor={name:string;type:'string'|'date';required:boolean;max_length?:number};
export type ColumnDescriptor={key:string;label:string;sortable:boolean};
export type ContentTypeDescriptor={type:ContentType;label:string;schema_version:1;fields:FieldDescriptor[];columns?:ColumnDescriptor[]};
export type ContentRow={id:string;type:ContentType;title:string;path:string;locale:string;status:string;
  draft_revision_id:string;published_revision_id:string|null;updated_at:string;fields?:TypedFields;template_id?:string|null;
  capabilities:{can_edit:boolean;can_publish:boolean;can_archive?:boolean;can_publish_archive?:boolean}};
export type Pagination={page:number;per_page:number;total:number;last_page:number};
export type ContentDirectory={items:ContentRow[];types:ContentTypeDescriptor[];capabilities:{can_create:boolean;can_publish?:boolean;can_view_layouts?:boolean;can_edit_layouts?:boolean;can_publish_layouts?:boolean};pagination?:Pagination};
export type CreateContent={type:ContentType;title:string;path:string;fields:TypedFields;seo?:SeoValues;body?:string;contract_version:1};
export type FieldErrors=Record<string,string>;
export type ContentRecord=PageRecord & {type:ContentType;path:string;locale:string;status:string;schema_version:number;fields:TypedFields;capabilities:NonNullable<PageRecord['capabilities']>};

export class ContentApiError extends Error {
  readonly status:number; readonly fieldErrors:FieldErrors;
  constructor(status:number,message:string,fieldErrors:FieldErrors={}) {super(message);this.status=status;this.fieldErrors=fieldErrors;}
}
export const isContentType=(value:unknown):value is ContentType=>(CONTENT_TYPES as readonly unknown[]).includes(value);
export const isUuid=(value:unknown):value is string=> typeof value==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const object=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
const isNullableId=(value:unknown)=>value===null||isUuid(value);
const stringFields=(value:unknown):value is TypedFields=>object(value)&&Object.values(value).every(v=>typeof v==='string');
const knownFields=['summary','role','published_on'];
const templateId=(v:unknown)=>v===null||typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,79}$/.test(v);
function isDescriptor(value:unknown):value is ContentTypeDescriptor {
  if(!object(value)||!isContentType(value.type)||typeof value.label!=='string'||value.schema_version!==1||!Array.isArray(value.fields))return false;
  const names=new Set<string>();
  if(value.columns!==undefined){
    if(!Array.isArray(value.columns))return false;
    const cols=new Set<string>();
    const allowed=['title','path','status','updated_at',...knownFields.map(x=>'fields.'+x)];
    if(!value.columns.every(c=>object(c)&&typeof c.key==='string'&&allowed.includes(c.key)&&!cols.has(c.key)&&
      typeof c.label==='string'&&typeof c.sortable==='boolean'&&(!c.sortable||['title','path','updated_at'].includes(c.key))&&!!cols.add(c.key)))return false;
  }
  return value.fields.every(f=>{
    if(!object(f)||typeof f.name!=='string'||!knownFields.includes(f.name)||names.has(f.name)
      ||!['string','date'].includes(String(f.type))||typeof f.required!=='boolean'
      ||(f.max_length!==undefined&&(!Number.isInteger(f.max_length)||Number(f.max_length)<1)))return false;
    names.add(f.name);return true;
  });
}
function caps(value:unknown):boolean {
  return object(value)&&typeof value.can_edit==='boolean'&&typeof value.can_publish==='boolean'&&
    (value.can_archive===undefined||typeof value.can_archive==='boolean')&&
    (value.can_publish_archive===undefined||typeof value.can_publish_archive==='boolean');
}
export function isContentRecord(value:unknown,id?:string):value is ContentRecord {
  if(!object(value)||!isUuid(value.id)||(id!==undefined&&id!==value.id)||!isContentType(value.type)
    ||typeof value.title!=='string'||typeof value.slug!=='string'||typeof value.path!=='string'
    ||typeof value.locale!=='string'||typeof value.status!=='string'||value.schema_version!==1
    ||!stringFields(value.fields)||!object(value.draft)||!isUuid(value.draft.id)||typeof value.draft.body!=='string'
    ||value.draft.contract_version!==1||!isNullableId(value.published_revision_id)||!caps(value.capabilities))return false;
  if(value.template_id!==undefined&&(!templateId(value.template_id)||!object(value.draft)||value.draft.template_id!==value.template_id))return false;
  if(value.allowed_template_ids!==undefined&&(!Array.isArray(value.allowed_template_ids)||!value.allowed_template_ids.every(x=>typeof x==='string'&&templateId(x))))return false;
  if(value.seo!==undefined&&value.seo!==null){
    if(!object(value.seo))return false;
    for(const key of ['title','description','canonical_path'])if(value.seo[key]!==undefined&&value.seo[key]!==null&&typeof value.seo[key]!=='string')return false;
    if(value.seo.noindex!==undefined&&value.seo.noindex!==null&&typeof value.seo.noindex!=='boolean')return false;
  }
  return true;
}
function isContentRow(value:unknown):value is ContentRow {
  return object(value)&&isUuid(value.id)&&isContentType(value.type)&&typeof value.title==='string'&&typeof value.path==='string'&&
    typeof value.status==='string'&&typeof value.locale==='string'&&typeof value.updated_at==='string'&&
    isUuid(value.draft_revision_id)&&isNullableId(value.published_revision_id)&&caps(value.capabilities)&&
    (value.fields===undefined||stringFields(value.fields));
}
export function isDirectory(value:unknown):value is ContentDirectory {
  return object(value)&&Array.isArray(value.items)&&value.items.every(isContentRow)&&Array.isArray(value.types)&&
    value.types.every(isDescriptor)&&new Set(value.types.map(t=>t.type)).size===value.types.length&&
    object(value.capabilities)&&typeof value.capabilities.can_create==='boolean'&&
    (value.pagination===undefined||(object(value.pagination)&&
      ['page','per_page','total','last_page'].every(k=>Number.isInteger((value.pagination as Record<string,unknown>)[k]))&&
      Number(value.pagination.page)>=1&&Number(value.pagination.per_page)>=1&&Number(value.pagination.total)>=0&&Number(value.pagination.last_page)>=1));
}
const acceptedErrorKeys=new Set(['title','path','body','contract_version','base_revision_id','template_id',
  ...knownFields.map(f=>'fields.'+f),'seo.title','seo.description','seo.canonical_path','seo.noindex']);
export function extractFieldErrors(value:unknown):FieldErrors {
  if(!object(value)||!object(value.errors))return {};
  const result:FieldErrors={};
  for(const key of Object.keys(value.errors)){
    if(!acceptedErrorKeys.has(key))continue;
    const messages=value.errors[key];
    if(Array.isArray(messages)&&typeof messages[0]==='string')result[key]=messages[0].slice(0,300);
  }
  return result;
}
const jsonHeaders={Accept:'application/json'};
const csrfHeaders=()=>{
  const csrf=document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if(!csrf)throw new ContentApiError(419,'Your session could not be verified. Your changes remain here.');
  return {...jsonHeaders,'Content-Type':'application/json','X-CSRF-TOKEN':csrf};
};
async function decode(response:Response):Promise<unknown> {
  try{return await response.json();}catch{return null;}
}
export async function readContentTypes(signal?:AbortSignal):Promise<ContentTypeDescriptor[]>{
  const response=await fetch('/api/v1/content-types',{credentials:'same-origin',cache:'no-store',headers:jsonHeaders,signal});
  if(!response.ok)throw new ContentApiError(response.status,'The supported content types could not be loaded.');
  const result=await decode(response);
  if(!object(result)||!Array.isArray(result.types)||!result.types.every(isDescriptor)||new Set(result.types.map(t=>t.type)).size!==result.types.length)
    throw new ContentApiError(500,'The supported content types did not match the known schema.');
  return result.types;
}
export async function readDirectory(signal?:AbortSignal,query?:DirectoryQuery):Promise<ContentDirectory>{
  const response=await fetch('/api/v1/content'+(query?'?'+directorySearch(query):''),{credentials:'same-origin',cache:'no-store',headers:jsonHeaders,signal});
  if(!response.ok)throw new ContentApiError(response.status,'The content list could not be loaded. Sign in again or retry.');
  const result=await decode(response);
  if(!isDirectory(result)||(query&&!result.pagination))throw new ContentApiError(500,'The content list did not match the supported paging schema.');
  return result;
}
export async function readContent(id:string,signal?:AbortSignal):Promise<ContentRecord>{
  const response=await fetch('/api/v1/content/'+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store',headers:jsonHeaders,signal});
  if(!response.ok)throw new ContentApiError(response.status,'The saved content could not be opened. Sign in again or retry.');
  const result=await decode(response);
  if(!isContentRecord(result,id))throw new ContentApiError(500,'The saved content did not match the supported schema.');
  // Global site request statuses are read separately, not treated as legacy page receipts.
  return {...result,latest_publication:null};
}
export async function createContent(input:CreateContent,signal:AbortSignal):Promise<ContentRecord>{
  const response=await fetch('/api/v1/content',{method:'POST',credentials:'same-origin',headers:csrfHeaders(),body:JSON.stringify(input),signal});
  const result=await decode(response);
  if(response.status===422||response.status===409)throw new ContentApiError(response.status,'Review the new draft fields. The path may already belong to another item.',extractFieldErrors(result));
  if([401,403,419].includes(response.status))throw new ContentApiError(response.status,'The new draft could not be created with this session or permission.');
  if(response.status!==201||!isContentRecord(result)||result.type!==input.type||result.title!==input.title||result.path!==input.path)
    throw new ContentApiError(500,'Creation was not confirmed. Check the content list before retrying.');
  return result;
}

export async function archiveContent(id:string,baseRevisionId:string,signal:AbortSignal):Promise<ContentRecord>{
  const response=await fetch('/api/v1/content/'+encodeURIComponent(id)+'/archive',{method:'POST',credentials:'same-origin',
    headers:csrfHeaders(),body:JSON.stringify({base_revision_id:baseRevisionId}),signal});
  const result=await decode(response);
  if(response.status===409||response.status===422)throw new ContentApiError(response.status,'Archive was rejected. Refresh this item and review the latest saved revision.');
  if(response.status!==200||!isContentRecord(result,id)||result.status!=='archived')throw new ContentApiError(response.status,'Archive could not be confirmed. Refresh the list before retrying.');
  return {...result,latest_publication:null};
}
export function contentHref(id:string,returnHref?:string){return '/admin/content/'+encodeURIComponent(id)+(returnHref?'?return='+encodeURIComponent(returnHref):'');}
export function listHref(type:ContentType){return '/admin?type='+encodeURIComponent(type);}
export function suggestedPath(type:ContentType,title:string){
  const slug=title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
  return slug ? labelFor[type].prefix+'/'+slug : '';
}
export function isLocalPath(path:string){
  return path==='/'||/^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(path);
}
export function validateFields(descriptor:ContentTypeDescriptor,title:string,path:string,fields:TypedFields,seo?:SeoValues):FieldErrors{
  const errors:FieldErrors={};
  if(!title.trim())errors.title='Enter a title.';
  else if(title!==title.trim())errors.title='Remove leading or trailing spaces from the title.';
  if(!isLocalPath(path))errors.path='Use a local path with lowercase letters, numbers and hyphens, starting with /.';
  for(const f of descriptor.fields){
    const value=fields[f.name]??'';
    if(f.required&&!value.trim())errors['fields.'+f.name]='This field is required.';
    else if(f.max_length!==undefined&&value.length>f.max_length)errors['fields.'+f.name]='Use '+f.max_length+' characters or fewer.';
    else if(f.type==='date'&&value&&!/^\d{4}-\d{2}-\d{2}$/.test(value))errors['fields.'+f.name]='Use a date in YYYY-MM-DD format.';
  }
  if(seo?.canonical_path&&!isLocalPath(seo.canonical_path))errors['seo.canonical_path']='Use a local path, beginning with /, or leave it empty.';
  return errors;
}
