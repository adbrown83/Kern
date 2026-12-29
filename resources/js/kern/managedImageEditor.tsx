import React,{createContext,useContext,useRef,useState,type ComponentType,type ReactNode} from 'react';
import {addFilter} from '@wordpress/hooks';
import apiFetch from '@wordpress/api-fetch';
import {store as coreStore} from '@wordpress/core-data';
import {dispatch,useSelect,useDispatch} from '@wordpress/data';
import {createBlock,parse,serialize} from '@wordpress/blocks';
import {RadioControl,RangeControl,ToggleControl} from '@wordpress/components';
import {InspectorControls,store as blockEditorStore} from '@wordpress/block-editor';
import {MediaPickerDialog,captureMediaFocus} from './MediaLibrary';
import {readMediaItem,uploadMedia,suggestMediaTitle,MediaApiError,type MediaItem} from './media';
import {validGalleryAttributes,MAX_GALLERY_IMAGES,MAX_GALLERY_COLUMNS} from './galleryContract';
import {allowedImageURL,imageAttributeKeys,validImageAlt,missingManagedImageAlt,isManagedImagePath,validImageCaption,validImagePresentation,imagePresentationKeys} from './imageContract';

export const ManagedMediaContext=createContext<{enabled:boolean;notice:(message:string)=>void}>({enabled:false,notice:()=>{}});
type MediaSelection={id:number;url:string;alt:string;title:string;width:number;height:number;mime:string;type:'image';sizes:{full:{url:string;width:number;height:number}}};
function selection(item:MediaItem):MediaSelection{
  return {id:item.id,url:item.src,alt:validImageAlt(item.default_alt,false)?item.default_alt:'',title:item.title,width:item.width,height:item.height,mime:item.mime,type:'image',sizes:{full:{url:item.src,width:item.width,height:item.height}}};
}
function attachment(item:MediaItem){
  // Read-only native attachment shape, not a WordPress post/User/REST bridge.
  return {id:item.id,slug:String(item.id),title:{rendered:item.title},caption:{raw:''},alt_text:item.default_alt,source_url:item.src,mime_type:item.mime,media_type:'image',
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
function openReplaceTrigger(prior:HTMLElement|null,gallery=false):HTMLElement|null{
  if(!prior?.closest('.block-editor-media-replace-flow__options'))return null;
  const candidates=Array.from(prior.ownerDocument.querySelectorAll<HTMLElement>('button[aria-expanded="true"][aria-haspopup="true"]'))
    .filter(el=>el.closest('.block-editor-block-toolbar')&&(gallery?['Add']:['Replace','Add image']).includes(el.textContent?.trim()??''));
  return candidates.length===1?candidates[0]:null;
}
function focusNativeTarget(target:HTMLElement|null):boolean{
  if(!target?.isConnected||!target.getClientRects().length||target.closest('[inert],[aria-hidden="true"]')||target.matches(':disabled'))return false;
  const style=target.ownerDocument.defaultView?.getComputedStyle(target);
  if(style?.visibility==='hidden'||style?.display==='none')return false;
  target.focus({preventScroll:false});
  return target.ownerDocument.activeElement===target;
}
function restoreNativeImageFocus(trigger:HTMLElement|null,clientId:string|null,type='core/image'){
  if(focusNativeTarget(trigger)||!clientId)return;
  for(const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[name="editor-canvas"]')){
    const root:HTMLElement|null|undefined=frame.contentDocument?.getElementById('block-'+clientId);
    if(root?.dataset.block===clientId&&root.dataset.type===type&&focusNativeTarget(root))return;
  }
}
function KernMediaUpload(props:PickerProps){
  const {enabled,notice}=useContext(ManagedMediaContext);
  const [open,setOpen]=useState(false);
  const selected=useSelect(select=>{
    const editor=select(blockEditorStore),id=editor.getSelectedBlockClientId();
    return {id,type:id?editor.getBlockName(id):null,children:id&&editor.getBlockName(id)==='core/gallery'?editor.getBlocks(id):[]};
  },[]);
  const {getBlocks,getBlockName}=useSelect(blockEditorStore);
  const {insertBlocks,updateBlockAttributes}=useDispatch(blockEditorStore);
  const multi=!!(props.multiple||props.gallery);
  const focus=useRef<HTMLElement|null>(null),replaceTrigger=useRef<HTMLElement|null>(null),imageId=useRef<string|null>(null),chosen=useRef<MediaItem|null>(null);
  const gallery=useRef<{id:string;childIds:string[];assetIds:number[]}|null>(null),chosenMany=useRef<MediaItem[]|null>(null);
  if(!enabled||props.allowedTypes?.some(t=>t!=='image'&&!t.startsWith('image/'))||multi&&selected.type!=='core/gallery'&&!open)return null;
  function append(items:MediaItem[]){
    const captured=gallery.current;
    if(!captured||getBlockName(captured.id)!=='core/gallery')return notice('The original gallery changed. Reopen its image picker.');
    const existing=getBlocks(captured.id);
    if(existing.length!==captured.childIds.length||existing.some((b,i)=>b.clientId!==captured.childIds[i])||
      !items.length||existing.length+items.length>MAX_GALLERY_IMAGES||new Set(items.map(i=>i.id)).size!==items.length||
      items.some(i=>i.retired||captured.assetIds.includes(i.id)||!isManagedImagePath(i.src)))return notice('Gallery selection changed or exceeds the allowed image count. Reopen the picker.');
    // Stock Gallery updateImages sorts ALL existing occurrences by an asset-ID
    // map; interleaved duplicate IDs would be regrouped. Append only new
    // native stock Image blocks, leaving all existing client IDs and fields
    // intact. Native parse/serialize retains their exact source content, so
    // stock Gallery's settings sync does not alter their per-use attributes.
    const blocks=items.flatMap(item=>parse(serialize([createBlock('core/image',{id:item.id,url:item.src,alt:selection(item).alt,sizeSlug:'full',linkDestination:'none'})])));
    if(blocks.length!==items.length)return notice('The approved images could not be inserted. Try again.');
    if(!existing.length)updateBlockAttributes(captured.id,{sizeSlug:'full',linkTo:'none',captionPosition:'outside'});
    insertBlocks(blocks,existing.length,captured.id,true);
  }
  const close=()=>{
    const item=chosen.current,items=chosenMany.current;chosen.current=null;chosenMany.current=null;setOpen(false);props.onClose?.();
    if(multi){if(items)append(items);}
    else if(item&&!item.retired)props.onSelect(selection(item));
  };
  const launch=()=>{
    focus.current=captureMediaFocus();replaceTrigger.current=openReplaceTrigger(focus.current,multi);imageId.current=selected.id??null;chosen.current=null;chosenMany.current=null;
    if(multi){
      if(!selected.id||selected.type!=='core/gallery')return;
      const assetIds=selected.children.map(b=>b.attributes.id);
      if(selected.children.length>=MAX_GALLERY_IMAGES||selected.children.some(b=>b.name!=='core/image'||!isManagedImagePath(b.attributes.url)||!Number.isSafeInteger(b.attributes.id)||Number(b.attributes.id)<=0)){
        notice('Finish or remove incomplete gallery images before adding more. Each gallery supports up to 12 images.');return;
      }
      gallery.current={id:selected.id,childIds:selected.children.map(b=>b.clientId),assetIds:assetIds as number[]};
    }
    setOpen(true);
  };
  const restore=()=>restoreNativeImageFocus(replaceTrigger.current,imageId.current,multi?'core/gallery':'core/image');
  return <>{props.render({open:launch})}
    {open&&(multi?<MediaPickerDialog multiple values={gallery.current?.assetIds??[]} maxSelection={MAX_GALLERY_IMAGES}
      onSelectMany={items=>{chosenMany.current=items}} onClose={close} restoreFocusTo={focus.current} onRestoreFocus={restore}/>:
      <MediaPickerDialog value={typeof props.value==='number'?props.value:null} onSelect={item=>{chosen.current=item}} onClose={close} restoreFocusTo={focus.current} onRestoreFocus={restore}/>)}</>;
}
// Public filter types are erased by Gutenberg withFilters; preserve native
// picker/upload/replace props while removing unsupported URL entry controls.
function noRemoteURL(Original:ComponentType<Record<string,unknown>>){
  return function KernManagedMediaOnly(props:Record<string,unknown>){
    // Native MediaReplaceFlow forwards documented Popover props. Shift at the
    // viewport edge rather than resize in place: at 320px the stock menu was
    // clipped on the left, including its focused media-library item.
    const media=useContext(ManagedMediaContext);
    const popover=props.popoverProps&&typeof props.popoverProps==='object'?props.popoverProps:{};
    return <Original {...props} onSelectURL={undefined} {...(props.multiple?{onSelect:()=>media.notice('Add gallery images from the approved media library.')}: {})} popoverProps={{...popover,shift:true,resize:false}}/>;
  };
}
function managedPlaceholder(Original:ComponentType<Record<string,unknown>>){
  // Stock MediaPlaceholder still renders its DropZone when media buttons
  // are disabled for an existing image. Keep empty-block upload/drop and
  // explicit Replace, but omit that extra editor-only figure child.
  return function KernManagedPlaceholder(props:Record<string,unknown>){
    const media=useContext(ManagedMediaContext);
    return <Original {...props} onSelectURL={undefined} {...(props.multiple?{children:undefined,labels:{...(props.labels as Record<string,unknown>|undefined),instructions:'Choose ready images from your managed media library.'},onSelect:()=>media.notice('Add gallery images from the approved media library.')}: {})} disableDropZone={!!props.multiple||!!props.disableMediaButtons||!!props.disableDropZone}/>;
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
function guardedGalleryEdit(Original:ComponentType<EditProps>){
  return function KernGuardedStockGallery(props:EditProps){
    const media=useContext(ManagedMediaContext);
    const safeSet=(patch:Record<string,unknown>)=>{
      const proposed={...props.attributes,...patch};
      if(!media.enabled||(patch.sizeSlug!==undefined&&patch.sizeSlug!=='full')||(patch.linkTo!==undefined&&patch.linkTo!=='none')||!validGalleryAttributes({...proposed,sizeSlug:proposed.sizeSlug==='large'?'full':proposed.sizeSlug,linkTo:proposed.linkTo??'none'})){
        media.notice('That gallery setting is not supported. Use the ordered static gallery controls.');return;
      }
      props.setAttributes(patch);
    };
    return <Original {...props} setAttributes={safeSet}/>;
  };
}
let installed=false;
export function installManagedImageAdapters(){
  if(installed)return;installed=true;
  addFilter('blocks.registerBlockType','kern/gallery-static-transforms',(settings:Record<string,unknown>,name:string)=>{
    if(name==='core/gallery')return {...settings,variations:[],transforms:{from:[],to:[]}};
    if(name==='core/image'&&settings.transforms&&typeof settings.transforms==='object'){
      const transforms=settings.transforms as {to?:Array<{blocks?:string[]}>};
      return {...settings,transforms:{...transforms,to:transforms.to?.filter(t=>!t.blocks?.includes('core/gallery'))}};
    }
    return settings;
  });
  addFilter('editor.MediaUpload','kern/managed-media',()=>KernMediaUpload);
  addFilter('editor.MediaPlaceholder','kern/managed-media-url-disabled',managedPlaceholder);
  addFilter('editor.MediaReplaceFlow','kern/managed-media-url-disabled',noRemoteURL);
  addFilter('editor.BlockEdit','kern/managed-image-guard',(Original:ComponentType<EditProps>)=>{
    const Guarded=guardedImageEdit(Original),Gallery=guardedGalleryEdit(Original);
    return function KernConditionalImageEdit(props:EditProps){return props.name==='core/image'?<Guarded {...props}/>:props.name==='core/gallery'?<Gallery {...props}/>:<Original {...props}/>};

  });
  dispatch(coreStore).addEntities([{name:'attachment',kind:'postType',label:'Kern image',baseURL:'/kern-attachment-read',key:'id',supportsPagination:false}]);
  apiFetch.use(async options=>{
    const raw=options.path??options.url??'';
    const path=new URL(raw,window.location.origin);
    const match=path.pathname.match(/^\/kern-attachment-read\/([1-9][0-9]{0,15})$/);
    const collection=path.pathname==='/kern-attachment-read'&&path.searchParams.get('per_page')==='-1';
    const allowedKeys=collection?new Set(['include','per_page','context','_locale']):new Set(['context','_locale']);
    const query=[...path.searchParams];
    const commonValid=path.origin===window.location.origin&&(!options.method||options.method==='GET')&&
      new Set(query.map(([k])=>k)).size===query.length&&query.every(([k,v])=>allowedKeys.has(k)&&(k!=='context'||v==='view')&&(k!=='_locale'||v==='user'));
    const ids=match?[match[1]]:collection?(path.searchParams.get('include')??'').split(','):[];
    if(!commonValid||(!match&&!collection)||!ids.length||ids.length>MAX_GALLERY_IMAGES||ids.some(id=>!(/^[1-9][0-9]{0,15}$/).test(id)||!Number.isSafeInteger(Number(id)))){
      throw Object.assign(new Error('This WordPress data request is not supported by Kern.'),{status:403});
    }
    try{
      const records=await Promise.all([...new Set(ids)].map(id=>readMediaItem(Number(id),options.signal??undefined).then(attachment)));
      const value=match?records[0]:records;
      return options.parse===false?new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json','Allow':'GET'}}):value;
    }catch{
      // A stock 404 would erase the ID. Retain canonical source even on
      // authorization, missing attachment or transient API failure.
      throw Object.assign(new Error('Attachment could not be verified. Existing source was preserved.'),{status:503});
    }
  });
}
export function ManagedImageContentControls(){
  const {enabled}=useContext(ManagedMediaContext);
  const selected=useSelect(select=>{
    const store=select(blockEditorStore),id=store.getSelectedBlockClientId();
    return !!id&&store.getBlockName(id)==='core/image'?{id,attrs:store.getBlockAttributes(id),galleryChild:store.getBlockName(store.getBlockRootClientId(id)??'')==='core/gallery'}:null;
  },[]);
  const {updateBlockAttributes}=useDispatch(blockEditorStore);
  if(!enabled||!selected?.attrs)return null;
  const presentation=isManagedImagePath(selected.attrs.url);
  const childFit=selected.galleryChild&&presentation&&typeof selected.attrs.aspectRatio==='string'&&selected.attrs.aspectRatio!=='auto'&&
    (selected.attrs.scale==='cover'||selected.attrs.scale==='contain');
  return <section id="kern-image-settings" tabIndex={-1} className={"kern-native-image-content-controls"+(presentation?' has-managed-presentation':'')+(selected.galleryChild?' is-gallery-child':'')} aria-label="Image content settings">
    <style>{`body:has(.kern-native-image-content-controls) [aria-label="Align block"],body:has(.kern-native-image-content-controls) [aria-label="Link"],body:has(.kern-native-image-content-controls:not(.has-managed-presentation)) [aria-label="Add caption"],body:has(.kern-native-image-content-controls:not(.has-managed-presentation)) [aria-label="Remove caption"],.kern-native-image-content-controls.is-gallery-child .components-tools-panel-item:has(button[aria-label="Fit"]){display:none!important}`}</style>
    <p>Image settings · describe this specific use or explicitly mark it decorative.</p>
    {missingManagedImageAlt(selected.attrs)&&<p className="kern-image-alt-warning" role="status">Accessibility warning: this image has no alternative text and is not marked decorative. You can save and publish it, but adding a description helps people using screen readers.</p>}
    <InspectorControls.Slot group="content"/>
    {presentation&&<><p>{selected.galleryChild?'Presentation · choose a preset aspect ratio and image fit; gallery columns determine width. Focal point applies only to this image.':'Presentation · crop is a per-use fit, not a change to the original image. Use pixel width and height or a preset aspect ratio. Focal point applies to this image only.'}</p><InspectorControls.Slot group="dimensions" label="Image presentation"/>
      {childFit&&<RadioControl label="Image fit" selected={selected.attrs.scale as string}
        options={[{label:'Cover',value:'cover'},{label:'Contain',value:'contain'}]}
        onChange={value=>{if(value==='cover'||value==='contain')updateBlockAttributes(selected.id,{scale:value});}}/>}
      </>}
  </section>;
}

export function ManagedGalleryControls(){
  const {enabled}=useContext(ManagedMediaContext);
  const current=useSelect(select=>{
    const editor=select(blockEditorStore),id=editor.getSelectedBlockClientId();
    return id&&editor.getBlockName(id)==='core/gallery'?{id,attrs:editor.getBlockAttributes(id),count:editor.getBlocks(id).length}:null;
  },[]);
  const {updateBlockAttributes}=useDispatch(blockEditorStore);
  if(!enabled||!current||!current.count)return null;
  const value=typeof current.attrs?.columns==='number'?current.attrs.columns:Math.min(3,current.count);
  const columns=Math.max(value,Math.min(MAX_GALLERY_COLUMNS,current.count));
  return <section id="kern-gallery-settings" tabIndex={-1} className="kern-gallery-settings" aria-label="Gallery settings">
    <style>{`body:has(.kern-gallery-settings) [aria-label="Align block"],body:has(.kern-gallery-settings) [aria-label="Link"],body:has(.kern-gallery-settings) .block-editor-media-replace-flow__options .components-form-file-upload{display:none!important}`}</style>
    <p>Gallery settings · add, move or duplicate images with the native block controls. Each image retains its own description and presentation.</p>
    <RangeControl label="Columns" value={value} min={1} max={columns} onChange={n=>{if(n!==undefined&&Number.isInteger(n)&&n>=1&&n<=columns)updateBlockAttributes(current.id,{columns:n});}}/>
    <ToggleControl label="Crop images to fit" checked={current.attrs?.imageCrop!==false} onChange={v=>updateBlockAttributes(current.id,{imageCrop:v})}/>
  </section>;
}
