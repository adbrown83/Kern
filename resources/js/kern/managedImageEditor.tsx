import React,{createContext,useContext,useRef,useState,type ComponentType,type ReactNode} from 'react';
import {addFilter} from '@wordpress/hooks';
import apiFetch from '@wordpress/api-fetch';
import {store as coreStore} from '@wordpress/core-data';
import {dispatch,useSelect} from '@wordpress/data';
import {InspectorControls,store as blockEditorStore} from '@wordpress/block-editor';
import {MediaPickerDialog,captureMediaFocus} from './MediaLibrary';
import {readMediaItem,uploadMedia,suggestMediaTitle,MediaApiError,type MediaItem} from './media';
import {allowedImageURL,imageAttributeKeys,validImageAlt,isManagedImagePath,validImageCaption,validImagePresentation,imagePresentationKeys} from './imageContract';

export const ManagedMediaContext=createContext<{enabled:boolean;notice:(message:string)=>void}>({enabled:false,notice:()=>{}});
type MediaSelection={id:number;url:string;alt:string;title:string;width:number;height:number;mime:string;type:'image';sizes:{full:{url:string;width:number;height:number}}};
function selection(item:MediaItem):MediaSelection{
  return {id:item.id,url:item.src,alt:validImageAlt(item.default_alt,false)?item.default_alt:'',title:item.title,width:item.width,height:item.height,mime:item.mime,type:'image',sizes:{full:{url:item.src,width:item.width,height:item.height}}};
}
function attachment(item:MediaItem){
  // Read-only native attachment shape, not a WordPress post/User/REST bridge.
  return {id:item.id,slug:String(item.id),title:{rendered:item.title},alt_text:item.default_alt,source_url:item.src,mime_type:item.mime,media_type:'image',
    media_details:{width:item.width,height:item.height,sizes:{full:{source_url:item.src,width:item.width,height:item.height}}}};
}
type UploadRequest={filesList:ArrayLike<File>;multiple?:boolean;allowedTypes?:string[];onFileChange:(media:Record<string,unknown>[])=>void;onError:(message:string)=>void};
export function managedMediaUpload(request:UploadRequest,notice:(message:string)=>void=()=>{}){
  notice('');
  const fail=(message:string)=>{
    const safe=message.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,400).trim()||'Image upload could not be confirmed.';
    request.onError(safe); // Native Image clears its temporary upload preview.
    notice(safe); // Kern's standalone editor has no WordPress snackbar consumer.
  };
  if(request.filesList.length!==1||request.multiple){fail('Choose one PNG, JPEG or WebP image.');return;}
  const file=request.filesList[0];
  if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)){fail('Choose a PNG, JPEG or WebP image.');return;}
  const input=typeof file.name==='string'?file:new File([file],'image.'+(file.type==='image/jpeg'?'jpg':file.type.split('/')[1]),{type:file.type});
  uploadMedia({file:input,title:suggestMediaTitle(input.name),default_alt:''}).then(({item})=>{
    if(item.retired){fail('That image has been retired. Choose another image.');return;}
    request.onFileChange([selection(item)]);
  }).catch(err=>fail(err instanceof MediaApiError?(err.fieldErrors.file||err.message):'Image upload could not be confirmed.'));
}
type PickerProps={allowedTypes?:string[];multiple?:boolean|string;gallery?:boolean;value?:number|number[];onSelect:(item:MediaSelection)=>void;onClose?:()=>void;render:(args:{open:()=>void})=>ReactNode};
// A stock Replace menu item can unmount or be hidden while its portal
// opens. Capture that exact contextual trigger, otherwise the same selected
// Image block root. Never redirect focus to an unrelated block/body.
function openReplaceTrigger(prior:HTMLElement|null):HTMLElement|null{
  if(!prior?.closest('.block-editor-media-replace-flow__options'))return null;
  const candidates=Array.from(prior.ownerDocument.querySelectorAll<HTMLElement>('button[aria-expanded="true"][aria-haspopup="true"]'))
    .filter(el=>el.closest('.block-editor-block-toolbar')&&['Replace','Add image'].includes(el.textContent?.trim()??''));
  return candidates.length===1?candidates[0]:null;
}
function focusNativeTarget(target:HTMLElement|null):boolean{
  if(!target?.isConnected||!target.getClientRects().length||target.closest('[inert],[aria-hidden="true"]')||target.matches(':disabled'))return false;
  const style=target.ownerDocument.defaultView?.getComputedStyle(target);
  if(style?.visibility==='hidden'||style?.display==='none')return false;
  target.focus({preventScroll:false});
  return target.ownerDocument.activeElement===target;
}
function restoreNativeImageFocus(trigger:HTMLElement|null,clientId:string|null){
  if(focusNativeTarget(trigger)||!clientId)return;
  for(const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[name="editor-canvas"]')){
    const root:HTMLElement|null|undefined=frame.contentDocument?.getElementById('block-'+clientId);
    if(root?.dataset.block===clientId&&root.dataset.type==='core/image'&&focusNativeTarget(root))return;
  }
}
function KernMediaUpload(props:PickerProps){
  const {enabled}=useContext(ManagedMediaContext);
  const [open,setOpen]=useState(false);
  const selectedImageId=useSelect(select=>{
    const editor=select(blockEditorStore),id=editor.getSelectedBlockClientId();
    return id&&editor.getBlockName(id)==='core/image'?id:null;
  },[]);
  const focus=useRef<HTMLElement|null>(null),replaceTrigger=useRef<HTMLElement|null>(null),imageId=useRef<string|null>(null),chosen=useRef<MediaItem|null>(null);
  if(!enabled||props.multiple||props.gallery||props.allowedTypes?.some(t=>t!=='image'&&!t.startsWith('image/')))return null;
  const close=()=>{
    const item=chosen.current;chosen.current=null;setOpen(false);props.onClose?.();
    if(item&&!item.retired)props.onSelect(selection(item));
  };
  return <>{props.render({open:()=>{focus.current=captureMediaFocus();replaceTrigger.current=openReplaceTrigger(focus.current);imageId.current=selectedImageId;chosen.current=null;setOpen(true)}})}
    {open&&<MediaPickerDialog value={typeof props.value==='number'?props.value:null} onSelect={item=>{chosen.current=item;}} onClose={close} restoreFocusTo={focus.current} onRestoreFocus={()=>restoreNativeImageFocus(replaceTrigger.current,imageId.current)}/>}</>;
}
// Public filter types are erased by Gutenberg withFilters; preserve native
// picker/upload/replace props while removing unsupported URL entry controls.
function noRemoteURL(Original:ComponentType<Record<string,unknown>>){
  return function KernManagedMediaOnly(props:Record<string,unknown>){
    // Native MediaReplaceFlow forwards documented Popover props. Shift at the
    // viewport edge rather than resize in place: at 320px the stock menu was
    // clipped on the left, including its focused media-library item.
    const popover=props.popoverProps&&typeof props.popoverProps==='object'?props.popoverProps:{};
    return <Original {...props} onSelectURL={undefined} popoverProps={{...popover,shift:true,resize:false}}/>;
  };
}
function managedPlaceholder(Original:ComponentType<Record<string,unknown>>){
  // Stock MediaPlaceholder still renders its DropZone when media buttons
  // are disabled for an existing image. Keep empty-block upload/drop and
  // explicit Replace, but omit that extra editor-only figure child.
  return function KernManagedPlaceholder(props:Record<string,unknown>){
    return <Original {...props} onSelectURL={undefined} disableDropZone={!!props.disableMediaButtons||!!props.disableDropZone}/>;
  };
}
type EditProps={attributes:Record<string,unknown>;setAttributes:(attrs:Record<string,unknown>)=>void;name?:string;[key:string]:unknown};
function guardedImageEdit(Original:ComponentType<EditProps>){
  return function KernGuardedStockImage(props:EditProps){
    const media=useContext(ManagedMediaContext);
    const attrs=props.attributes??{};
    const validUrl=allowedImageURL(attrs.url,media.enabled);
    const managed=media.enabled&&isManagedImagePath(attrs.url);
    const safeSet=(patch:Record<string,unknown>)=>{
      const proposed={...attrs,...patch};
      const canStyle=media.enabled&&isManagedImagePath(proposed.url);
      const legacyCaption=patch.caption!==undefined&&patch.caption!==null&&patch.caption!=='';
      if(!allowedImageURL(patch.url,media.enabled)||(canStyle?(!validImagePresentation(proposed)||!validImageCaption(proposed.caption,proposed.isDecorative===true)):(legacyCaption||imagePresentationKeys.some(key=>patch[key]!==undefined)))||(patch.linkDestination!==undefined&&patch.linkDestination!=='none')||(patch.sizeSlug!==undefined&&patch.sizeSlug!=='full')||Object.entries(patch).some(([k,v])=>v!==undefined&&v!==null&&!imageAttributeKeys.has(k)&&v!==false)){
        media.notice('This image control is not enabled. Choose an approved image from the media library.');return;
      }
      if(Object.hasOwn(patch,'id')&&patch.id===undefined&&isManagedImagePath(attrs.url)&&!Object.hasOwn(patch,'url')){
        media.notice('Image lookup is unavailable. The original attachment reference is unchanged.');return;
      }
      props.setAttributes(patch);
    };
    return <Original {...props} context={{...(props.context as Record<string,unknown>|undefined),allowResize:managed,imageCrop:false}} attributes={validUrl?attrs:{...attrs,url:undefined,id:undefined}} setAttributes={safeSet}/>;
  };
}
let installed=false;
export function installManagedImageAdapters(){
  if(installed)return;installed=true;
  addFilter('editor.MediaUpload','kern/managed-media',()=>KernMediaUpload);
  addFilter('editor.MediaPlaceholder','kern/managed-media-url-disabled',managedPlaceholder);
  addFilter('editor.MediaReplaceFlow','kern/managed-media-url-disabled',noRemoteURL);
  addFilter('editor.BlockEdit','kern/managed-image-guard',(Original:ComponentType<EditProps>)=>{
    const Guarded=guardedImageEdit(Original);
    return function KernConditionalImageEdit(props:EditProps){return props.name==='core/image'?<Guarded {...props}/>:<Original {...props}/>};
  });
  dispatch(coreStore).addEntities([{name:'attachment',kind:'postType',label:'Kern image',baseURL:'/kern-attachment-read',key:'id',supportsPagination:false}]);
  apiFetch.use(async options=>{
    const raw=options.path??options.url??'';
    const path=new URL(raw,window.location.origin);
    const match=path.pathname.match(/^\/kern-attachment-read\/([1-9][0-9]{0,15})$/);
    if(!match||path.origin!==window.location.origin||(options.method&&options.method!=='GET')||
      [...path.searchParams].some(([k,v])=>!((k==='context'&&v==='view')||(k==='_locale'&&v==='user')))){
      throw Object.assign(new Error('This WordPress data request is not supported by Kern.'),{status:403});
    }
    const id=Number(match[1]);if(!Number.isSafeInteger(id))throw new Error('Invalid attachment id.');
    try{
      const item=await readMediaItem(id,options.signal??undefined),record=attachment(item);
      return options.parse===false?new Response(JSON.stringify(record),{status:200,headers:{'Content-Type':'application/json','Allow':'GET'}}):record;
    }catch{
      // A stock 404 would erase the ID. Retain canonical source even on
      // authorization, missing attachment or transient API failure.
      throw Object.assign(new Error('Attachment could not be verified. Existing source was preserved.'),{status:503});
    }
  });
}
export function ManagedImageContentControls(){
  const {enabled}=useContext(ManagedMediaContext);
  const image=useSelect(select=>{
    const store=select(blockEditorStore),id=store.getSelectedBlockClientId();
    return !!id&&store.getBlockName(id)==='core/image'?store.getBlockAttributes(id):null;
  },[]);
  if(!enabled||!image)return null;
  const presentation=isManagedImagePath(image.url);
  return <section id="kern-image-settings" tabIndex={-1} className={"kern-native-image-content-controls"+(presentation?' has-managed-presentation':'')} aria-label="Image content settings">
    <style>{`body:has(.kern-native-image-content-controls) [aria-label="Align block"],body:has(.kern-native-image-content-controls) [aria-label="Link"],body:has(.kern-native-image-content-controls:not(.has-managed-presentation)) [aria-label="Add caption"],body:has(.kern-native-image-content-controls:not(.has-managed-presentation)) [aria-label="Remove caption"]{display:none!important}`}</style>
    <p>Image settings · describe this specific use or explicitly mark it decorative.</p>
    <InspectorControls.Slot group="content"/>
    {presentation&&<><p>Presentation · crop is a per-use fit, not a change to the original image. Use pixel width and height or a preset aspect ratio. Focal point applies to this image only.</p><InspectorControls.Slot group="dimensions" label="Image presentation"/></>}
  </section>;
}
