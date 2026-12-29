export type ContentType = string; // Stable server-registered content type ID, not a fixed enum.
export type TypedFields = Record<string,string>;
export type SeoValues = {title:string;description:string;canonical_path:string;noindex:boolean};
export type SeoInput = {title?:string|null;description?:string|null;canonical_path?:string|null;noindex?:boolean|null};
export interface PageRecord {
  id: string; title: string; slug: string;
  type?:ContentType; path?:string; locale?:string; status?:string; schema_version?:number; fields?:TypedFields; seo?:SeoInput;template_id?:string|null;allowed_template_ids?:string[];
  draft: {id:string;body:string;contract_version:number;template_id?:string|null};
  published_revision_id: string|null;
  capabilities?:{can_edit:boolean;can_publish:boolean;can_archive?:boolean};
  latest_publication?: {request_id:string;revision_id:string;status:'published'|'pending'|'failed';release_id:string|null;active_release_id?:string|null;published_revision_id?:string|null;error_reason?:string|null}|null;
}
export type SaveSnapshot = {token:string;pageId:string;title:string;body:string;contract_version:1;base_revision_id:string;path?:string;fields?:TypedFields;seo?:SeoValues;template_id?:string|null};
export type PublishSnapshot = {token:string;pageId:string;revisionId:string;themeVersion?:string};
export type PublishStatus = {
  requestId:string; revisionId:string;
  status:'queued'|'building'|'active'|'failed'|'stale';
  activeReleaseId?:string; publishedRevisionId?:string; message?:string;
};
export type EditorState = {
  page:PageRecord;workingTitle:string;workingBody:string;workingPath:string;workingFields:TypedFields;workingSeo:SeoValues;workingTemplateId:string|null;fieldErrors:Record<string,string>;
  editorReady:boolean;invalidBlocks:boolean;error:string|null;
  save:{kind:'idle'|'saving'|'saved'|'conflict'|'error';token?:string};
  publication:{kind:'idle'|'requesting'|'pending'|'unknown'|'active'|'failed'|'stale';token?:string;requestId?:string;releaseId?:string;revisionId?:string;themeVersion?:string};
};
export function initEditor(page: PageRecord):EditorState;
export function reducer(state:EditorState,event:
  |{type:'editor_ready'}
  |{type:'editor_invalid';invalid:boolean}
  |{type:'edit_title';title:string}
  |{type:'edit_body';body:string}
  |{type:'edit_path';path:string}
  |{type:'edit_field';name:string;value:string;omit?:boolean}
  |{type:'edit_seo';name:keyof SeoValues;value:string|boolean}
  |{type:'edit_template';id:string|null}
  |{type:'validation_errors';fieldErrors:Record<string,string>}
  |{type:'save_start';snapshot:SaveSnapshot}
  |{type:'save_ok';token:string;page:PageRecord}
  |{type:'save_failed';token:string;conflict:boolean;message:string;fieldErrors?:Record<string,string>}
  |{type:'publish_start';snapshot:PublishSnapshot}
  |{type:'publish_check';token:string}
  |({type:'publish_status';token:string}&PublishStatus)
  |{type:'publish_unknown';token:string;message:string}
):EditorState;
export function isDirty(state:EditorState):boolean;
export function canSave(state:EditorState,capability:boolean):boolean;
export function canPreview(state:EditorState):boolean;
export function canPublish(state:EditorState,capability:boolean):boolean;
export function captureSave(state:EditorState,token:string):SaveSnapshot;
export function capturePublish(state:EditorState,token:string):PublishSnapshot;

export function fieldsEqual(a?:TypedFields,b?:TypedFields):boolean;
export function normalizedSeo(seo?:SeoInput|null):SeoValues;
export function seoEqual(a?:SeoInput|null,b?:SeoInput|null):boolean;
