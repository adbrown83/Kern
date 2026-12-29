export interface PageRecord {
  id: string; title: string; slug: string;
  draft: {id:string;body:string;contract_version:number};
  published_revision_id: string|null;
  capabilities?:{can_edit:boolean;can_publish:boolean};
  latest_publication?: {request_id:string;revision_id:string;status:'published'|'pending'|'failed';release_id:string|null;active_release_id?:string|null;published_revision_id?:string|null;error_reason?:string|null}|null;
}
export type SaveSnapshot = {token:string;pageId:string;title:string;body:string;contract_version:1;base_revision_id:string};
export type PublishSnapshot = {token:string;pageId:string;revisionId:string};
export type PublishStatus = {
  requestId:string; revisionId:string;
  status:'queued'|'building'|'active'|'failed'|'stale';
  activeReleaseId?:string; publishedRevisionId?:string;
};
export type EditorState = {
  page:PageRecord;workingTitle:string;workingBody:string;
  editorReady:boolean;invalidBlocks:boolean;error:string|null;
  save:{kind:'idle'|'saving'|'saved'|'conflict'|'error';token?:string};
  publication:{kind:'idle'|'requesting'|'pending'|'unknown'|'active'|'failed'|'stale';token?:string;requestId?:string;releaseId?:string;revisionId?:string};
};
export function initEditor(page: PageRecord):EditorState;
export function reducer(state:EditorState,event:
  |{type:'editor_ready'}
  |{type:'editor_invalid';invalid:boolean}
  |{type:'edit_title';title:string}
  |{type:'edit_body';body:string}
  |{type:'save_start';snapshot:SaveSnapshot}
  |{type:'save_ok';token:string;page:PageRecord}
  |{type:'save_failed';token:string;conflict:boolean;message:string}
  |{type:'publish_start';snapshot:PublishSnapshot}
  |({type:'publish_status';token:string}&PublishStatus)
  |{type:'publish_unknown';token:string;message:string}
):EditorState;
export function isDirty(state:EditorState):boolean;
export function canSave(state:EditorState,capability:boolean):boolean;
export function canPreview(state:EditorState):boolean;
export function canPublish(state:EditorState,capability:boolean):boolean;
export function captureSave(state:EditorState,token:string):SaveSnapshot;
export function capturePublish(state:EditorState,token:string):PublishSnapshot;
