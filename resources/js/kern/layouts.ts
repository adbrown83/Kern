// Server-authoritative theme/layout API. The shell never parses or inserts raw rendered HTML.
import {isUuid,ContentApiError} from './content';
import type {ContentType} from './state.mjs';
import type {LayoutKind} from './site-publication';
const obj=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const stableId=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,79}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export type TemplateDescriptor={id:string;file:string;roles:string[];compatible_types:ContentType[];admin_editable:boolean};
export type PartDescriptor={id:string;file:string;region:string;admin_editable:boolean};
export type ThemeManifest={id:string;version:string;templates:TemplateDescriptor[];parts:PartDescriptor[];
  role_defaults:Record<string,string>;content_type_defaults:Record<string,string>};
export type ThemeStylesheet={path:string;sha256:string;bytes:string};
export type AvailableThemeVersion={id:string;version:string;digest:string};
export type SiteTheme={theme_id:string;theme_version:string;digest:string;manifest:ThemeManifest;
  capabilities:{can_view_layouts:boolean;can_edit_layouts:boolean;can_publish_layouts:boolean};available_versions?:AvailableThemeVersion[];stylesheet?:ThemeStylesheet};
export type SiteEditorContext={version:1;theme_id:string;theme_version:string;header_html:string;before_html:string;after_html:string;footer_html:string;
  stylesheet:ThemeStylesheet};
export type ContextReceipt={context:SiteEditorContext;template_id:string;theme_version:string};
export type LayoutCapabilities={can_edit:boolean;can_reset:boolean;can_publish:boolean};
export type LayoutSummary={theme_id:string;kind:LayoutKind;id:string;label:string;theme_version:string;roles:string[];compatible_types:string[];layout_fields:string[];layout_parts:string[];region?:string|null;admin_editable:boolean;source_changed:boolean;draft_revision_id:string|null;published_revision_id:string|null;source:{theme_version:string;sha256:string};capabilities:LayoutCapabilities};
export type LayoutEntry=LayoutSummary & {
  source:{theme_version:string;sha256:string;body:string};
  draft:{id:string;body:string;mode:string;base_theme_version:string;base_source_sha256:string}|null;
  published_revision_id:string|null;published?:{id:string;body:string;mode:string;base_theme_version:string;base_source_sha256:string}|null;capabilities:LayoutCapabilities};
export type LayoutDirectory={entries:LayoutSummary[];theme:SiteTheme;capabilities:SiteTheme['capabilities']};
const jsonHeaders={Accept:'application/json'};
async function json(url:string,signal?:AbortSignal){
  const response=await fetch(url,{credentials:'same-origin',cache:'no-store',headers:jsonHeaders,signal});
  if(!response.ok)throw new ContentApiError(response.status,'The requested layout or theme context could not be opened.');
  return response.json() as Promise<unknown>;
}
function themeCaps(v:unknown):v is SiteTheme['capabilities']{
  return obj(v)&&typeof v.can_view_layouts==='boolean'&&typeof v.can_edit_layouts==='boolean'&&typeof v.can_publish_layouts==='boolean';
}
function validStylesheet(v:unknown):v is ThemeStylesheet{return obj(v)&&sha(v.sha256)&&v.path==='/assets/theme-'+v.sha256+'.css'&&typeof v.bytes==='string';}
function validTheme(v:unknown):v is SiteTheme {
  if(!obj(v)||!stableId(v.theme_id)||typeof v.theme_version!=='string'||!sha(v.digest)||!themeCaps(v.capabilities)||!obj(v.manifest)||(v.stylesheet!==undefined&&!validStylesheet(v.stylesheet))||
    (v.available_versions!==undefined&&(!Array.isArray(v.available_versions)||!v.available_versions.every(x=>obj(x)&&stableId(x.id)&&typeof x.version==='string'&&sha(x.digest)))))return false;
  const m=v.manifest;
  return stableId(m.id)&&m.id===v.theme_id&&m.version===v.theme_version&&Array.isArray(m.templates)&&
    m.templates.every(t=>obj(t)&&stableId(t.id)&&typeof t.file==='string'&&Array.isArray(t.roles)&&t.roles.every(x=>typeof x==='string')&&
      Array.isArray(t.compatible_types)&&t.compatible_types.every(x=>typeof x==='string')&&typeof t.admin_editable==='boolean')&&
    Array.isArray(m.parts)&&m.parts.every(t=>obj(t)&&stableId(t.id)&&typeof t.file==='string'&&typeof t.region==='string'&&typeof t.admin_editable==='boolean')&&
    obj(m.role_defaults)&&obj(m.content_type_defaults);
}
const themeQuery=(version?:string)=>version?'?theme_version='+encodeURIComponent(version):'';
export async function readSiteTheme(signal?:AbortSignal,version?:string):Promise<SiteTheme>{
  const result=await json('/api/v1/site/theme'+themeQuery(version),signal);
  if(!validTheme(result))throw new ContentApiError(500,'The theme descriptor is not compatible with this editor.');
  return result;
}
export function validContext(v:unknown):v is SiteEditorContext{
  return obj(v)&&v.version===1&&stableId(v.theme_id)&&typeof v.theme_version==='string'&&
    ['header_html','before_html','after_html','footer_html'].every(key=>typeof v[key]==='string'&&(v[key] as string).length<=524288)&&
    validStylesheet(v.stylesheet);
}
export async function readContentContext(id:string,revisionId:string,signal?:AbortSignal):Promise<ContextReceipt>{
  const result=await json('/api/v1/content/'+encodeURIComponent(id)+'/context?revision_id='+encodeURIComponent(revisionId),signal);
  if(!obj(result)||!validContext(result.context)||!stableId(result.template_id)||typeof result.theme_version!=='string'||
    result.theme_version!==result.context.theme_version)
      throw new ContentApiError(500,'The saved site context could not be verified.');
  return result as ContextReceipt;
}
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string');
function validSummary(v:unknown):v is LayoutSummary{
  return obj(v)&&stableId(v.theme_id)&&(v.kind==='template'||v.kind==='part')&&stableId(v.id)&&typeof v.label==='string'&&
    typeof v.theme_version==='string'&&strings(v.roles)&&strings(v.compatible_types)&&strings(v.layout_fields)&&strings(v.layout_parts)&&
    typeof v.admin_editable==='boolean'&&typeof v.source_changed==='boolean'&&
    obj(v.source)&&typeof v.source.theme_version==='string'&&sha(v.source.sha256)&&
    (v.draft_revision_id===null||isUuid(v.draft_revision_id))&&(v.published_revision_id===null||isUuid(v.published_revision_id))&&
    obj(v.capabilities)&&typeof v.capabilities.can_edit==='boolean'&&typeof v.capabilities.can_reset==='boolean'&&typeof v.capabilities.can_publish==='boolean';
}
function validLayout(v:unknown):v is LayoutEntry {
  if(!validSummary(v))return false;
  const r=v as unknown as Record<string,unknown>;
  return obj(r.source)&&typeof r.source.body==='string'&&
    (r.draft===null||(obj(r.draft)&&isUuid(r.draft.id)&&r.draft.id===v.draft_revision_id&&typeof r.draft.body==='string'&&
      ['override','default'].includes(String(r.draft.mode))&&typeof r.draft.base_theme_version==='string'&&sha(r.draft.base_source_sha256)));
}
export async function readLayouts(signal?:AbortSignal,version?:string):Promise<LayoutDirectory>{
  const result=await json('/api/v1/layouts'+themeQuery(version),signal);
  if(!obj(result)||!Array.isArray(result.entries)||!result.entries.every(validSummary)||!validTheme(result.theme)||!themeCaps(result.capabilities))
    throw new ContentApiError(500,'The layout list did not match the supported theme schema.');
  return result as LayoutDirectory;
}
const layoutBase=(kind:LayoutKind,id:string)=>'/api/v1/layouts/'+encodeURIComponent(kind)+'/'+encodeURIComponent(id);
export async function readLayout(kind:LayoutKind,id:string,signal?:AbortSignal,version?:string):Promise<LayoutEntry>{
  const result=await json(layoutBase(kind,id)+themeQuery(version),signal);
  if(!validLayout(result)||result.id!==id||result.kind!==kind)throw new ContentApiError(500,'The selected layout could not be verified.');
  return result;
}
async function writeLayout(kind:LayoutKind,id:string,endpoint:string,input:Record<string,unknown>,signal:AbortSignal):Promise<LayoutEntry>{
  const csrf=document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if(!csrf)throw new ContentApiError(419,'Your session could not be verified. The working layout remains here.');
  const response=await fetch(layoutBase(kind,id)+'/'+endpoint,{method:'POST',credentials:'same-origin',signal,
    headers:{...jsonHeaders,'Content-Type':'application/json','X-CSRF-TOKEN':csrf},body:JSON.stringify(input)});
  if(response.status===409||response.status===412)throw new ContentApiError(response.status,'The layout or theme version changed. Your working layout remains here; reopen the current version before retrying.');
  if(response.status===422)throw new ContentApiError(422,'The server rejected the layout. Check the supported slots, parts and theme version.');
  if(!response.ok)throw new ContentApiError(response.status,'The layout change could not be confirmed. Your working layout remains here.');
  const result:unknown=await response.json();
  if(!validLayout(result)||result.kind!==kind||result.id!==id||!result.draft)
    throw new ContentApiError(409,'The saved layout response could not be verified. Your working layout remains here.');
  return result;
}
export function saveLayout(kind:LayoutKind,id:string,body:string,baseRevisionId:string|null,themeVersion:string,signal:AbortSignal){
  return writeLayout(kind,id,'revisions',{body,base_revision_id:baseRevisionId,theme_version:themeVersion,contract_version:1},signal);
}
export function resetLayout(kind:LayoutKind,id:string,baseRevisionId:string|null,themeVersion:string,signal:AbortSignal){
  return writeLayout(kind,id,'reset',{base_revision_id:baseRevisionId,theme_version:themeVersion},signal);
}
export function layoutHref(kind:LayoutKind,id:string,version?:string){return '/admin/layouts/'+encodeURIComponent(kind)+'/'+encodeURIComponent(id)+themeQuery(version);}
export function layoutPreviewHref(kind:LayoutKind,id:string,revisionId:string,version?:string){return layoutBase(kind,id)+'/revisions/'+encodeURIComponent(revisionId)+'/preview'+themeQuery(version);}
