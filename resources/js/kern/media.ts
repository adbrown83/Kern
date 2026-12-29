// B2a authenticated media contract. No arbitrary image URL or filesystem path
// may reach the library/editor through this adapter.
export type MediaMime='image/png'|'image/jpeg'|'image/webp';
export type MediaRendition={path:string;width:number;height:number;mime:MediaMime;sha256:string};
export type MediaItem={id:number;title:string;default_alt:string;mime:MediaMime;width:number;height:number;src:string;
  original_sha256:string;renditions:MediaRendition[];retired:boolean;created_at:string};
export type MediaCapabilities={can_upload:boolean;can_retire:boolean};
export type MediaStatus='active'|'retired'|'all';
export type MediaQuery={q:string;status:MediaStatus;page:number;per_page:number};
export type MediaLimits={max_upload_bytes:number;max_dimension:number;max_pixels:number};
export type MediaDirectory={limits:MediaLimits;items:MediaItem[];pagination:{page:number;per_page:number;total:number;last_page:number};capabilities:MediaCapabilities};
export type MediaUploadInput={file:File;title:string;default_alt:string};
export type MediaUploadProgress={phase:'checking'}|{phase:'uploading';loaded:number;total?:number}|{phase:'processing'};
export type MediaUploadResult={item:MediaItem;outcome:'created'|'existing'};
export type MediaFieldErrors=Partial<Record<'file'|'title'|'default_alt',string>>;
export const MEDIA_MAX_BYTES=8*1024*1024;
const MAX_DIMENSION=4096,MAX_PIXELS=16_777_216;
export function isMediaLimits(value:unknown):value is MediaLimits{
  return object(value)&&Object.keys(value).length===3&&integer(value.max_upload_bytes,1,MEDIA_MAX_BYTES)&&
    integer(value.max_dimension,1,MAX_DIMENSION)&&integer(value.max_pixels,1,MAX_PIXELS);
}
export function mediaByteLimitLabel(bytes:number):string{
  if(bytes%(1024*1024)===0)return String(bytes/(1024*1024))+' MiB';
  if(bytes%1024===0)return (bytes/1024).toLocaleString()+' KiB';
  return bytes.toLocaleString()+' bytes';
}
export const MEDIA_ACCEPT='image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';
const mimeExt:Record<MediaMime,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const object=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
const integer=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const isMime=(v:unknown):v is MediaMime=>typeof v==='string'&&Object.hasOwn(mimeExt,v);
const validDimensions=(w:unknown,h:unknown):boolean=>integer(w,1,MAX_DIMENSION)&&integer(h,1,MAX_DIMENSION)&&w*h<=MAX_PIXELS;
const MEDIA_PATH=/^\/media\/([a-f0-9]{64})\/([a-f0-9]{64})\.(png|jpg|webp)$/;
export function mediaPath(value:unknown):{original:string;rendition:string;extension:string}|null{
  if(typeof value!=='string')return null;
  const m=value.match(MEDIA_PATH);
  return m?{original:m[1],rendition:m[2],extension:m[3]}:null;
}
export function isMediaItem(value:unknown):value is MediaItem{
  if(!object(value)||!integer(value.id,1)||typeof value.title!=='string'||!value.title.trim()||Array.from(value.title).length>200||
    typeof value.default_alt!=='string'||Array.from(value.default_alt).length>500||!isMime(value.mime)||!validDimensions(value.width,value.height)||
    typeof value.retired!=='boolean'||typeof value.created_at!=='string'||!Number.isFinite(Date.parse(value.created_at))||
    !Array.isArray(value.renditions)||value.renditions.length>3)return false;
  const primary=mediaPath(value.src);
  if(!primary||primary.original!==primary.rendition||primary.extension!==mimeExt[value.mime]||
    value.original_sha256!==primary.original)return false;
  // The primary is represented by item.src/dimensions, not repeated among
  // companions. Match the renderer's exact ordered widths and bounded ratio.
  const widths=[320,768,1280].filter(w=>w<Number(value.width));
  if(value.renditions.length!==widths.length)return false;
  const seen=new Set<string>();
  return value.renditions.every((r,index)=>{
    if(!object(r)||typeof r.path!=='string'||r.path===value.src||seen.has(r.path)||!hash(r.sha256)||r.mime!==value.mime||!validDimensions(r.width,r.height)||
      r.width!==widths[index]||Math.abs(Number(r.height)-Math.round(Number(value.height)*Number(r.width)/Number(value.width)))>1)return false;
    const path=mediaPath(r.path);
    if(!path||path.original!==primary.original||path.rendition!==r.sha256||path.extension!==mimeExt[value.mime as MediaMime])return false;
    seen.add(r.path);return true;
  });
}
export class MediaApiError extends Error{
  constructor(public readonly status:number,message:string,public readonly fieldErrors:MediaFieldErrors={},public readonly uncertain=false){super(message);}
}
function errors(value:unknown):MediaFieldErrors{
  if(!object(value)||!object(value.errors))return {};
  const out:MediaFieldErrors={};
  for(const key of ['file','title','default_alt'] as const){
    const err=value.errors[key];if(Array.isArray(err)&&typeof err[0]==='string')out[key]=err[0].slice(0,400);
  }
  return out;
}
const headers={Accept:'application/json'};
async function json(response:Response){try{return await response.json() as unknown;}catch{return null;}}
const endpoint='/api/v1/media';
export const defaultMediaQuery:MediaQuery={q:'',status:'active',page:1,per_page:25};
export function mediaSearch(query:MediaQuery):string{
  return new URLSearchParams({q:Array.from(query.q).slice(0,120).join(''),status:query.status,page:String(query.page),per_page:String(query.per_page)}).toString();
}
export async function readMedia(query:MediaQuery=defaultMediaQuery,signal?:AbortSignal):Promise<MediaDirectory>{
  const response=await fetch(endpoint+'?'+mediaSearch(query),{credentials:'same-origin',cache:'no-store',headers,signal});
  if(!response.ok)throw new MediaApiError(response.status,'Media library could not be loaded. Sign in again or retry.');
  const value=await json(response);
  if(!object(value)||!isMediaLimits(value.limits)||!Array.isArray(value.items)||!value.items.every(isMediaItem)||
    new Set(value.items.map(r=>r.id)).size!==value.items.length||!object(value.pagination)||!object(value.capabilities)||
    !integer(value.pagination.page,1,10000)||!integer(value.pagination.per_page,10,100)||!integer(value.pagination.total,0)||
    !integer(value.pagination.last_page,1)||value.pagination.page>value.pagination.last_page||value.items.length>value.pagination.per_page||
    typeof value.capabilities.can_upload!=='boolean'||typeof value.capabilities.can_retire!=='boolean'||
    (query.status==='active'&&value.items.some(r=>r.retired))||(query.status==='retired'&&value.items.some(r=>!r.retired)))
      throw new MediaApiError(500,'Media library returned unsupported data. Nothing has been selected; retry.');
  return value as MediaDirectory;
}
export async function readMediaLimits(signal?:AbortSignal):Promise<MediaLimits>{
  let response:Response;
  try{response=await fetch(endpoint+'/limits',{credentials:'same-origin',cache:'no-store',headers,signal});}
  catch(e){if(signal?.aborted)throw e;throw new MediaApiError(0,'Current upload limits could not be verified. No upload was started. Retry after refreshing the library.');}
  if(!response.ok)throw new MediaApiError(response.status,'Current upload limits could not be verified. No upload was started. Retry after refreshing the library.');
  const value=await json(response);
  if(!isMediaLimits(value))throw new MediaApiError(500,'Current upload limits could not be verified. No upload was started. Retry after refreshing the library.');
  return value;
}
export async function readMediaItem(id:number,signal?:AbortSignal):Promise<MediaItem>{
  if(!integer(id,1))throw new MediaApiError(400,'Invalid media selection.');
  const response=await fetch(endpoint+'/'+String(id),{credentials:'same-origin',cache:'no-store',headers,signal});
  if(!response.ok)throw new MediaApiError(response.status,'The selected image could not be verified. Reopen the library.');
  const value=await json(response);
  if(!isMediaItem(value)||value.id!==id)throw new MediaApiError(500,'Media selection could not be verified. Choose another image.');
  return value;
}
export function suggestMediaTitle(filename:string):string{
  return (filename.replace(/\.(?:png|jpe?g|webp)$/i,'').replace(/[_-]+/g,' ').replace(/[\x00-\x1f\x7f]/g,'').trim()||'Untitled image').slice(0,200);
}
export function validateMediaUpload(input:MediaUploadInput,limits:MediaLimits):MediaFieldErrors{
  const result:MediaFieldErrors={};const {file,title,default_alt}=input;
  if(!file||file.size<=0)result.file='Choose a nonempty PNG, JPEG or WebP image.';
  else if(!isMediaLimits(limits))result.file='Current upload limits could not be verified.';
  else if(file.size>limits.max_upload_bytes)result.file='Choose an image up to '+mediaByteLimitLabel(limits.max_upload_bytes)+'.';
  else if(file.type&&!isMime(file.type))result.file='Choose a PNG, JPEG or WebP image.';
  if(!title.trim())result.title='Enter an image title.';
  else if(title!==title.trim()||Array.from(title).length>200||/[\x00-\x1f\x7f]/.test(title))result.title='Use a title up to 200 characters without leading/trailing spaces or controls.';
  if(Array.from(default_alt).length>500||/[\x00-\x1f\x7f]/.test(default_alt))result.default_alt='Use up to 500 characters without controls.';
  return result;
}
function csrf(){const token=document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  if(!token)throw new MediaApiError(419,'Your session could not be verified. Sign in again.');return token;}
export async function uploadMedia(input:MediaUploadInput,signal?:AbortSignal,onProgress?:(progress:MediaUploadProgress)=>void,onLimits?:(limits:MediaLimits)=>void):Promise<MediaUploadResult>{
  // Both the library and native stock upload path verify current deployment
  // limits immediately before multipart POST. No cached or assumed smaller cap.
  onProgress?.({phase:'checking'});
  const limits=await readMediaLimits(signal);onLimits?.(limits);
  const invalid=validateMediaUpload(input,limits);if(Object.keys(invalid).length)throw new MediaApiError(422,'Review the image fields before uploading.',invalid);
  const token=csrf();
  if(signal?.aborted)throw new DOMException('Upload cancelled','AbortError');
  return new Promise((resolve,reject)=>{
    const request=new XMLHttpRequest();
    const abort=()=>request.abort();
    const done=()=>signal?.removeEventListener('abort',abort);
    request.open('POST',endpoint,true);request.responseType='json';request.setRequestHeader('Accept','application/json');request.setRequestHeader('X-CSRF-TOKEN',token);
    request.upload.onprogress=event=>onProgress?.({phase:'uploading',loaded:event.loaded,...(event.lengthComputable?{total:event.total}:{})});
    request.upload.onload=()=>onProgress?.({phase:'processing'});
    request.onload=()=>{
      done();const v=request.response as unknown;
      if((request.status===201||request.status===200)&&isMediaItem(v))resolve({item:v,outcome:request.status===201?'created':'existing'});
      else if(request.status===422)reject(new MediaApiError(422,'The server rejected this image. Review its format, dimensions or metadata.',errors(v)));
      else if(request.status===413)reject(new MediaApiError(413,'The server rejected this upload before image validation (HTTP 413). The file met the last verified '+mediaByteLimitLabel(limits.max_upload_bytes)+' configured cap. Check the server or proxy upload limit, or try a smaller file.'));
      else if([401,403,419].includes(request.status))reject(new MediaApiError(request.status,'This session cannot upload media. Sign in again or check your permissions.'));
      else reject(new MediaApiError(request.status||500,'Upload could not be confirmed. Refresh the library before trying again.',{},true));
    };
    request.onerror=()=>{done();reject(new MediaApiError(0,'Upload could not be confirmed. Refresh the library before trying again.',{},true));};
    request.ontimeout=request.onerror;
    request.onabort=()=>{done();reject(new DOMException('Upload cancelled','AbortError'));};
    signal?.addEventListener('abort',abort,{once:true});
    const form=new FormData();form.append('file',input.file);form.append('title',input.title);form.append('default_alt',input.default_alt);
    onProgress?.({phase:'uploading',loaded:0});
    request.send(form);
  });
}
export async function retireMedia(id:number,signal?:AbortSignal):Promise<MediaItem>{
  if(!integer(id,1))throw new MediaApiError(400,'Invalid media selection.');
  const response=await fetch(endpoint+'/'+String(id)+'/retire',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{...headers,'X-CSRF-TOKEN':csrf()},signal});
  const value=await json(response);
  if(response.status!==200||!isMediaItem(value)||value.id!==id||!value.retired)throw new MediaApiError(response.status,'Retirement could not be confirmed. Refresh the library before retrying.');
  return value;
}
