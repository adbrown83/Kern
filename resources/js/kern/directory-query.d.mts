import type {ContentType} from './state.mjs';
export type DirectorySort='updated_at'|'title'|'path';
export type DirectoryQuery={type:ContentType;status:'active'|'archived';publication:''|'draft'|'live'|'changed';q:string;sort:DirectorySort;direction:'asc'|'desc';page:number;per_page:10|25|50|100};
export function parseDirectoryQuery(search?:string,registeredTypes?:readonly ContentType[]):DirectoryQuery;
export function directorySearch(query:DirectoryQuery):string;
export function directoryHref(query:DirectoryQuery):string;
export function validatedReturn(raw:unknown,type:ContentType):string;
export function directoryScopeKey(query:DirectoryQuery):string;
