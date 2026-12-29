import React,{useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {ContentTypeDescriptor} from './content';
import {ReviewDialog,StudioIcon,StudioShell} from './StudioShell';
import {defaultMediaQuery,MEDIA_ACCEPT,MediaApiError,readMedia,readMediaItem,retireMedia,suggestMediaTitle,uploadMedia,mediaByteLimitLabel} from './media';
import type {MediaDirectory,MediaFieldErrors,MediaItem,MediaLimits,MediaQuery,MediaStatus,MediaUploadProgress,MediaUploadResult} from './media';
import './media.css';

const format=(mime:MediaItem['mime'])=>mime==='image/jpeg'?'JPEG':mime==='image/png'?'PNG':'WebP';
const date=(value:string)=>new Date(value).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
function thumbnail(item:MediaItem){
  return item.renditions.slice().sort((a,b)=>a.width-b.width).find(r=>r.width>=320)?.path??item.src;
}
function identity(item:MediaItem){return {id:item.id,src:item.src};}
export function captureMediaFocus():HTMLElement|null{
  // Native Gutenberg's trigger may be inside the same-origin editing iframe.
  let node:Element|null=document.activeElement;
  try{while(node?.tagName==='IFRAME'){const inner=(node as HTMLIFrameElement).contentDocument?.activeElement;if(!inner||inner.tagName==='BODY')break;node=inner;}}catch{}
  return node&&typeof (node as HTMLElement).focus==='function'&&node.tagName!=='BODY'?(node as HTMLElement):null;
}

function useMediaDirectory(picker:boolean){
  const [query,setQuery]=useState<MediaQuery>({...defaultMediaQuery});
  const [result,setResult]=useState<MediaDirectory|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const request=useRef<AbortController|null>(null),epoch=useRef(0);
  async function load(next:MediaQuery=query){
    request.current?.abort();const ctrl=new AbortController(),generation=++epoch.current;request.current=ctrl;
    setLoading(true);setError('');
    try{
      const data=await readMedia({...next,status:picker?'active':next.status},ctrl.signal);
      if(ctrl.signal.aborted||generation!==epoch.current)return false;
      setResult(data);return true;
    }catch(e){if(!ctrl.signal.aborted&&generation===epoch.current)setError(e instanceof MediaApiError?e.message:'Could not load the media library. Retry.');return false;}
    finally{if(request.current===ctrl){request.current=null;setLoading(false);}}
  }
  useEffect(()=>{void load(query);return()=>request.current?.abort();},[query]);
  return {query,setQuery,result,loading,error,load};
}

function ImageUpload({limits,onUploaded,onBusy,onRefresh,onCancel}:{limits:MediaLimits;onUploaded:(result:MediaUploadResult)=>void;onBusy:(busy:boolean)=>void;onRefresh:()=>Promise<boolean>;onCancel:()=>void}){
  const prefix=useId();
  const [file,setFile]=useState<File|null>(null),[title,setTitle]=useState(''),[alt,setAlt]=useState(''),[edited,setEdited]=useState(false);
  const [currentLimits,setCurrentLimits]=useState(limits);
  useEffect(()=>setCurrentLimits(limits),[limits]);
  const [progress,setProgress]=useState<MediaUploadProgress|null>(null),[fieldErrors,setFieldErrors]=useState<MediaFieldErrors>({});
  const [error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[checking,setChecking]=useState(false);
  const input=useRef<HTMLInputElement>(null),operation=useRef<AbortController|null>(null),mounted=useRef(true);
  const busy=progress!==null;
  useEffect(()=>()=>{mounted.current=false;operation.current?.abort();onBusy(false);},[]);
  useEffect(()=>{input.current?.focus();},[]);
  function choose(f:File|null){setFile(f);setFieldErrors({});setError('');if(f&&!edited)setTitle(suggestMediaTitle(f.name));}
  async function submit(e:React.FormEvent){
    e.preventDefault();if(operation.current||uncertain||checking)return;
    if(!file){setFieldErrors({file:'Choose a PNG, JPEG or WebP image.'});input.current?.focus();return;}
    const data={file,title,default_alt:alt};
    setFieldErrors({});
    const ctrl=new AbortController();operation.current=ctrl;setProgress({phase:'checking'});onBusy(true);setError('');
    try{
      const result=await uploadMedia(data,ctrl.signal,value=>{if(mounted.current)setProgress(value);},value=>{if(mounted.current)setCurrentLimits(value);});
      if(mounted.current){setFile(null);setTitle('');setAlt('');setEdited(false);if(input.current)input.current.value='';onUploaded(result);}
    }catch(e){
      if(!mounted.current)return;
      if(ctrl.signal.aborted){setError('Upload cancelled locally. Refresh the library to check whether the image was saved before retrying.');setUncertain(true);}
      else if(e instanceof MediaApiError){setError(e.message);setFieldErrors(e.fieldErrors);setUncertain(e.uncertain);}
      else{setError('Upload could not be confirmed. Refresh the library before retrying.');setUncertain(true);}
    }finally{if(operation.current===ctrl){operation.current=null;if(mounted.current){setProgress(null);onBusy(false);}}}
  }
  async function refresh(){setChecking(true);const ok=await onRefresh();if(mounted.current){setChecking(false);if(ok){setUncertain(false);setError('');}}}
  const common=(name:'file'|'title'|'default_alt')=>({'aria-invalid':!!fieldErrors[name],'aria-describedby':fieldErrors[name]?prefix+'-'+name+'-error':undefined});
  return <form className="media-upload-form" onSubmit={submit} aria-label="Upload image">
    <div className="media-upload-heading"><h2>Upload an image</h2><button type="button" className="studio-button studio-secondary" disabled={busy||checking||uncertain} onClick={onCancel}>Close upload</button></div>
    <p className="studio-status-text">PNG, JPEG or WebP, up to {mediaByteLimitLabel(currentLimits.max_upload_bytes)}. Maximum {currentLimits.max_dimension.toLocaleString()} px per side and {currentLimits.max_pixels.toLocaleString()} total pixels. Animated files are not supported.</p>
    <label className="studio-field-label" htmlFor={prefix+'-file'}>Image file</label>
    <input ref={input} id={prefix+'-file'} name="file" type="file" accept={MEDIA_ACCEPT} disabled={busy||checking} onChange={e=>choose(e.currentTarget.files?.[0]??null)} {...common('file')}/>
    {fieldErrors.file&&<p id={prefix+'-file-error'} className="studio-error-text">{fieldErrors.file}</p>}
    <label className="studio-field-label" htmlFor={prefix+'-title'}>Image title</label>
    <input className="studio-input" id={prefix+'-title'} name="title" value={title} maxLength={200} disabled={busy||checking} onChange={e=>{setEdited(true);setTitle(e.currentTarget.value);}} {...common('title')}/>
    {fieldErrors.title&&<p id={prefix+'-title-error'} className="studio-error-text">{fieldErrors.title}</p>}
    <label className="studio-field-label" htmlFor={prefix+'-alt'}>Default alt text (optional)</label>
    <textarea className="studio-input" id={prefix+'-alt'} name="default_alt" value={alt} rows={2} maxLength={500} disabled={busy||checking} onChange={e=>setAlt(e.currentTarget.value)} aria-describedby={prefix+'-hint'+(fieldErrors.default_alt?' '+prefix+'-default_alt-error':'')} aria-invalid={!!fieldErrors.default_alt}/>
    <p id={prefix+'-hint'} className="studio-status-text">A suggestion for new image uses. Existing blocks keep their own alt text.</p>
    {fieldErrors.default_alt&&<p id={prefix+'-default_alt-error'} className="studio-error-text">{fieldErrors.default_alt}</p>}
    {progress&&<div className="media-upload-progress" role="status">
      {progress.phase==='checking'?<><progress aria-label="Checking image upload limits"/> <span>Checking current upload limits…</span></>:progress.phase==='processing'?<><progress aria-label="Processing and validating image"/> <span>Upload sent; awaiting server validation and renditions…</span></>:
        <><progress aria-label="Uploading image" {...(progress.total?{max:progress.total,value:progress.loaded}:{})}/> <span>{progress.total?'Uploading '+Math.min(100,Math.round(progress.loaded/progress.total*100))+'%…':'Uploading image…'}</span></>}
    </div>}
    {error&&<p className="studio-error-text" role="alert">{error}</p>}
    <div className="media-upload-actions">
      <button type="submit" className="kern-admin-primary media-primary" disabled={busy||uncertain||checking}>Upload file</button>
      {busy&&<button type="button" className="studio-button" onClick={()=>operation.current?.abort()}>Cancel upload</button>}
      {uncertain&&<button type="button" className="studio-button" disabled={checking} onClick={()=>void refresh()}>Refresh library</button>}
    </div>
  </form>;
}
function AssetButton({item,selected,onChoose,picker,disabled=false,compact=false}:{item:MediaItem;selected:boolean;onChoose:()=>void;picker:boolean;disabled?:boolean;compact?:boolean}){
  return <button type="button" className={'media-asset-button'+(compact?' media-asset-inline':'')} aria-pressed={selected}
    aria-label={(picker?'Select ':'View ')+item.title} disabled={disabled||picker&&item.retired} onClick={onChoose}>
    <span className="media-thumbnail"><img src={thumbnail(item)} alt="" loading="lazy" decoding="async"/></span>
    <span className="media-asset-name">{item.title}</span>
    {!compact&&<span className="media-card-meta">{item.width} × {item.height} · {format(item.mime)}{item.retired?' · Retired':''}</span>}
    {selected&&<span className="media-asset-selected"><StudioIcon name="check" size={14}/><span className="kern-sr-only">Selected</span></span>}
  </button>;
}
function AssetDetails({item,canRetire,onRetire,headingRef,onBack}:{item:MediaItem;canRetire:boolean;onRetire:()=>void;headingRef?:React.Ref<HTMLHeadingElement>;onBack?:()=>void}){
  return <aside className="media-details" aria-label="Image details">
    <div className="media-detail-heading"><h2 ref={headingRef} tabIndex={-1}>Image details</h2>{onBack&&<button type="button" className="studio-button media-detail-back" onClick={onBack}>Back to images</button>}</div>
    <div className="media-detail-preview"><img src={thumbnail(item)} alt=""/></div>
    <h3>{item.title}</h3>
    <dl className="media-meta"><dt>Status</dt><dd>{item.retired?'Retired':'Ready'}</dd><dt>Dimensions</dt><dd>{item.width} × {item.height} px</dd>
      <dt>Format</dt><dd>{format(item.mime)}</dd><dt>Added</dt><dd>{date(item.created_at)}</dd>
      <dt>Renditions</dt><dd>{[...item.renditions.map(r=>r.width+' px'),item.width+' px (original)'].join(', ')}</dd></dl>
    <h4>Default alt text</h4><p className="media-alt-value">{item.default_alt||'No default alt text'}</p>
    <p className="studio-status-text">Each image block has its own alt text. This is only the insertion suggestion.</p>
    {item.retired&&<p className="studio-status-text">Unavailable for new selections. Existing uses are unchanged.</p>}
    {canRetire&&!item.retired&&<button type="button" className="studio-button studio-danger" onClick={onRetire}>Retire image…</button>}
  </aside>;
}
type BrowserProps={picker?:boolean;value?:number|null;multiple?:boolean;values?:readonly number[];maxSelection?:number;onSelect?:(item:MediaItem)=>void;onSelectMany?:(items:MediaItem[])=>void;onCancel?:()=>void;onBusyChange?:(busy:boolean)=>void};
const EMPTY_IDS:readonly number[]=[];
function MediaBrowser({picker=false,value,multiple=false,values=EMPTY_IDS,maxSelection=12,onSelect,onSelectMany,onCancel,onBusyChange}:BrowserProps){
  const directory=useMediaDirectory(picker);
  const {query,setQuery,result,loading,error,load}=directory;
  const [search,setSearch]=useState(query.q),[view,setView]=useState<'grid'|'list'>('grid');
  const [selected,setSelected]=useState<MediaItem|null>(null),[uploadOpen,setUploadOpen]=useState(false);
  // Add Images is an append operation: preserve all prior stock Gallery
  // children, including retired assets, and allow reorder only of new picks.
  const existing=useRef([...values]).current;
  const [ordered,setOrdered]=useState<MediaItem[]>([]);
  const existingValid=existing.every(id=>Number.isSafeInteger(id)&&id>0)&&Number.isInteger(maxSelection)&&maxSelection>0&&maxSelection<=12&&existing.length<=maxSelection;
  const maxNew=Math.max(0,maxSelection-existing.length);
  const isPicked=(item:MediaItem)=>multiple?ordered.some(i=>i.id===item.id)||existing.includes(item.id):selected?.id===item.id;
  const addDisabled=(item:MediaItem)=>multiple&&(!existingValid||existing.includes(item.id)||!isPicked(item)&&ordered.length>=maxNew);
  const orderHeading=useRef<HTMLHeadingElement>(null);
  const [uploadBusy,setUploadBusy]=useState(false),[selectBusy,setSelectBusy]=useState(false),[retireBusy,setRetireBusy]=useState(false),[retireOpen,setRetireOpen]=useState(false);
  const [notice,setNotice]=useState(''),[problem,setProblem]=useState('');
  const selectionTouched=useRef(false),selectionRequest=useRef<AbortController|null>(null),retirementRequest=useRef<AbortController|null>(null);
  const searchRef=useRef<HTMLInputElement>(null),uploadToggle=useRef<HTMLButtonElement>(null),detailHeading=useRef<HTMLHeadingElement>(null),priorCard=useRef<HTMLElement|null>(null);
  const busy=uploadBusy||selectBusy||retireBusy;
  const searchId=useId(),statusId=useId();
  useEffect(()=>{onBusyChange?.(busy);},[busy,onBusyChange]);
  useEffect(()=>()=>{selectionRequest.current?.abort();retirementRequest.current?.abort();},[]);
  // Existing selection is an optional convenience for replacement, not new
  // authorization. A retired prior use remains valid but cannot be selected anew.
  useEffect(()=>{
    if(!picker||multiple||!value)return;
    const ctrl=new AbortController();
    readMediaItem(value,ctrl.signal).then(item=>{if(!ctrl.signal.aborted&&!item.retired&&!selectionTouched.current)setSelected(item);}).catch(()=>{});
    return()=>ctrl.abort();
  },[picker,multiple,value]);
  function patch(change:Partial<MediaQuery>){setNotice('');setQuery(old=>({...old,...change,page:change.page??1,status:picker?'active':change.status??old.status}));}
  function choose(item:MediaItem){
    if(busy||picker&&item.retired)return;
    selectionTouched.current=true;setProblem('');
    if(multiple){
      if(addDisabled(item))return;
      setOrdered(previous=>previous.some(i=>i.id===item.id)?previous.filter(i=>i.id!==item.id):[...previous,item]);
      return;
    }
    setSelected(item);
    if(!picker&&window.matchMedia('(max-width:768px)').matches){
      priorCard.current=captureMediaFocus();
      requestAnimationFrame(()=>{detailHeading.current?.focus({preventScroll:true});detailHeading.current?.scrollIntoView({block:'start'});});
    }
  }
  function backToImages(){const target=priorCard.current?.isConnected?priorCard.current:searchRef.current;
    target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});
  }
  function movePick(item:MediaItem,offset:number){
    setOrdered(current=>{const copy=[...current],index=copy.findIndex(i=>i.id===item.id),next=index+offset;
      if(index<0||next<0||next>=copy.length)return current;
      [copy[index],copy[next]]=[copy[next],copy[index]];return copy;});
    requestAnimationFrame(()=>orderHeading.current?.focus({preventScroll:true}));
  }
  function removePick(item:MediaItem){
    setOrdered(current=>current.filter(i=>i.id!==item.id));
    requestAnimationFrame(()=>orderHeading.current?.focus({preventScroll:true}));
  }
  async function confirmMany(){
    if(!onSelectMany||!existingValid||!ordered.length||ordered.length>maxNew||busy)return;
    const ctrl=new AbortController();selectionRequest.current=ctrl;setSelectBusy(true);setProblem('');
    try{
      const items:MediaItem[]=[];
      for(const pick of ordered){
        const item=await readMediaItem(pick.id,ctrl.signal);
        if(item.retired||item.src!==pick.src){
          setOrdered(current=>current.filter(i=>i.id!==pick.id));
          throw new MediaApiError(409,'An image is no longer available for new use and was removed from the selection. Review your remaining images.');
        }
        items.push(item);
      }
      // Only verified NEW items reach the caller. It appends to the exact
      // existing native child list rather than reconstituting old children.
      if(!ctrl.signal.aborted)onSelectMany(items);
    }catch(e){if(!ctrl.signal.aborted)setProblem(e instanceof Error?e.message:'Could not verify the images. Try again.');}
    finally{if(selectionRequest.current===ctrl){selectionRequest.current=null;setSelectBusy(false);}}
  }
  async function confirmSelection(){
    if(multiple){await confirmMany();return;}
    if(!onSelect||!selected||selected.retired||busy)return;
    const ctrl=new AbortController();selectionRequest.current=ctrl;setSelectBusy(true);setProblem('');
    try{const exact=identity(selected),item=await readMediaItem(exact.id,ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(item.retired||item.src!==exact.src){setSelected(null);throw new MediaApiError(409,'This image is no longer available for new use. Choose another image.');}
      onSelect(item);
    }catch(e){if(!ctrl.signal.aborted)setProblem(e instanceof Error?e.message:'Could not verify the image. Try again.');}
    finally{if(selectionRequest.current===ctrl){selectionRequest.current=null;setSelectBusy(false);}}
  }
  function uploaded(upload:MediaUploadResult){
    selectionTouched.current=true;setUploadOpen(false);setProblem('');setSearch('');setQuery({...defaultMediaQuery});
    if(upload.item.retired){if(!multiple)setSelected(picker?null:upload.item);setNotice('An identical retired asset already exists. Its bytes and metadata remain unchanged; choose another image for a new use.');}
    else{
      if(multiple){setOrdered(current=>existingValid&&!existing.includes(upload.item.id)&&!current.some(i=>i.id===upload.item.id)&&current.length<maxNew?[...current,upload.item]:current);}
      else setSelected(upload.item);
      setNotice(upload.outcome==='created'?'Image added to the library.':'An identical image already exists. Its original title and default alt text were retained.');
    }
    requestAnimationFrame(()=>searchRef.current?.focus());
  }
  async function confirmRetire(){
    if(!selected||selected.retired||retirementRequest.current||!result?.capabilities.can_retire)return;
    const ctrl=new AbortController();retirementRequest.current=ctrl;setRetireBusy(true);setProblem('');
    try{
      const item=await retireMedia(selected.id,ctrl.signal);if(ctrl.signal.aborted)return;
      setSelected(item);setRetireOpen(false);setNotice('Image retired. Existing uses remain unchanged.');await load(query);
      requestAnimationFrame(()=>searchRef.current?.focus());
    }catch(e){if(!ctrl.signal.aborted){setRetireOpen(false);setProblem(e instanceof Error?e.message:'Retirement could not be confirmed. Refresh the library.');}}
    finally{if(retirementRequest.current===ctrl){retirementRequest.current=null;setRetireBusy(false);}}
  }
  const rows=result?.items??[],pagination=result?.pagination;
  const canUpload=!!result?.capabilities.can_upload,canRetire=!picker&&!!result?.capabilities.can_retire;
  const range=pagination&&pagination.total>0&&rows.length?'Showing '+((pagination.page-1)*pagination.per_page+1)+'–'+Math.min(pagination.total,(pagination.page-1)*pagination.per_page+rows.length)+' of '+pagination.total:'0 images';
  return <section className="media-browser" aria-label={picker?'Site image picker':'Media library'}>
    <div className="media-toolbar">
      <form onSubmit={e=>{e.preventDefault();patch({q:search});}} className="media-search-form">
        <label className="studio-field-label" htmlFor={searchId}>Search media</label>
        <div className="media-search-input"><StudioIcon name="search"/><input ref={searchRef} id={searchId} type="search" autoComplete="off" className="studio-input" placeholder="Search image titles" value={search} maxLength={120} disabled={busy} onChange={e=>setSearch(e.currentTarget.value)}/>
          <button type="submit" className="studio-button" disabled={busy}>Search</button></div>
      </form>
      {!picker&&<div className="studio-filter-group"><label className="studio-field-label" htmlFor={statusId}>Media state</label><select className="studio-select" id={statusId} value={query.status} onChange={e=>patch({status:e.currentTarget.value as MediaStatus})} disabled={busy}><option value="active">Active</option><option value="retired">Retired</option><option value="all">All images</option></select></div>}
      <div className="media-view-switch" role="group" aria-label="Media view">
        <button type="button" className="studio-button" aria-pressed={view==='grid'} onClick={()=>setView('grid')}>Grid</button>
        <button type="button" className="studio-button" aria-pressed={view==='list'} onClick={()=>setView('list')}>List</button>
      </div>
      {canUpload&&!uploadOpen&&<button ref={uploadToggle} type="button" className="kern-admin-primary media-primary" disabled={busy} onClick={()=>setUploadOpen(true)}>Upload image</button>}
    </div>
    {uploadOpen&&canUpload&&result&&<ImageUpload limits={result.limits} onUploaded={uploaded} onBusy={setUploadBusy} onRefresh={()=>load()} onCancel={()=>{setUploadOpen(false);requestAnimationFrame(()=>uploadToggle.current?.focus());}}/>}
    {notice&&<p role="status" className="media-notice">{notice}</p>}
    {problem&&<p role="alert" className="studio-error-text">{problem}</p>}
    {multiple&&<section className="media-ordered-selection" aria-label="Selected images">
      <h2 ref={orderHeading} tabIndex={-1}>Selected images</h2>
      {!existingValid?<p role="alert">The existing gallery cannot safely use this picker. Edit its images individually.</p>:
        <p className="studio-status-text" aria-live="polite">{ordered.length} new {ordered.length===1?'image':'images'} selected{existing.length?' · '+existing.length+' existing images stay in their current order':''}. {maxNew-ordered.length} more available.</p>}
      {ordered.length>0&&<ol>{ordered.map((item,index)=><li key={item.id}>
        <span className="media-order-name">{item.title}</span>
        <div className="media-order-actions">
          <button type="button" className="studio-button" aria-label={'Move '+item.title+' earlier'} disabled={busy||index===0} onClick={()=>movePick(item,-1)}>Earlier</button>
          <button type="button" className="studio-button" aria-label={'Move '+item.title+' later'} disabled={busy||index===ordered.length-1} onClick={()=>movePick(item,1)}>Later</button>
          <button type="button" className="studio-button" aria-label={'Remove '+item.title} disabled={busy} onClick={()=>removePick(item)}>Remove</button>
        </div>
      </li>)}</ol>}
    </section>}
    <div className={'media-workspace'+(selected?' with-details':'')}>
      <div className="media-results">
        <div className="media-range" role="status">{loading?'Loading images…':error?'Images unavailable.':range+' · Newest first'}</div>
        {loading?<div className="studio-loading" aria-label="Loading images"><div className="studio-skeleton"/><div className="studio-skeleton"/></div>:
          error?<div role="alert" className="studio-error-state"><h2>Media unavailable</h2><p>{error}</p><button type="button" className="studio-button" onClick={()=>void load()}>Retry</button></div>:
          !rows.length?<div className="studio-empty-state"><h2>{query.q?'No matching images':query.status==='retired'?'No retired images':'No images yet'}</h2><p>{query.q?'Try a different search.':canUpload?'Upload a supported image to get started.':'There are no selectable images to show.'}</p>
            {query.q&&<button type="button" className="studio-button" onClick={()=>{setSearch('');patch({q:''});}}>Clear search</button>}</div>:
          view==='grid'?<ul className="media-grid">{rows.map(item=><li key={item.id}><AssetButton item={item} selected={isPicked(item)} onChoose={()=>choose(item)} picker={picker} disabled={busy||addDisabled(item)}/></li>)}</ul>:
            <div className="studio-table-region media-list-region" role="region" aria-label="Image list" tabIndex={0}><table className="studio-table media-list-table"><thead><tr><th scope="col">Image</th><th scope="col">Dimensions</th><th scope="col">Format</th><th scope="col">Status</th><th scope="col">Added</th></tr></thead>
              <tbody>{rows.map(item=><tr key={item.id} data-selected={isPicked(item)}><th scope="row"><AssetButton item={item} selected={isPicked(item)} onChoose={()=>choose(item)} picker={picker} disabled={busy||addDisabled(item)} compact/></th><td>{item.width} × {item.height}</td><td>{format(item.mime)}</td><td>{item.retired?'Retired':'Ready'}</td><td>{date(item.created_at)}</td></tr>)}</tbody></table></div>}
        {!loading&&!error&&pagination&&pagination.total>0&&<div className="media-pagination"><label>Images per page <select className="studio-select" aria-label="Images per page" value={query.per_page} disabled={busy} onChange={e=>patch({per_page:Number(e.currentTarget.value)})}>{[10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
          <button type="button" className="studio-button" disabled={busy||pagination.page<=1} onClick={()=>patch({page:pagination.page-1})}>Previous</button><span>Page {pagination.page} of {pagination.last_page}</span><button type="button" className="studio-button" disabled={busy||pagination.page>=pagination.last_page} onClick={()=>patch({page:pagination.page+1})}>Next</button></div>}
      </div>
      {selected&&<AssetDetails item={selected} canRetire={canRetire} headingRef={detailHeading} onBack={!picker?backToImages:undefined} onRetire={()=>{if(!busy)setRetireOpen(true);}}/>}
    </div>
    {picker&&<footer className="media-picker-footer"><p aria-live="polite">{multiple?(ordered.length+' new '+(ordered.length===1?'image':'images')+' selected'):selected?'Selected: '+selected.title:'Choose one ready image.'}</p>
      <div><button type="button" className="studio-button" disabled={busy} onClick={onCancel}>Cancel</button><button type="button" className="kern-admin-primary media-primary" disabled={busy||(multiple?!existingValid||!ordered.length||ordered.length>maxNew:!selected||selected.retired)} onClick={()=>void confirmSelection()}>{selectBusy?(multiple?'Verifying images…':'Verifying image…'):multiple?((existing.length?'Add ':'Select ')+ordered.length+(ordered.length===1?' image':' images')):'Select image'}</button></div></footer>}
    {retireOpen&&selected&&<ReviewDialog title="Retire image" onClose={()=>{if(!retireBusy)setRetireOpen(false);}} actions={<><button type="button" className="studio-button" disabled={retireBusy} onClick={()=>setRetireOpen(false)}>Cancel</button><button type="button" className="studio-button studio-danger" disabled={retireBusy} onClick={()=>void confirmRetire()}>Retire image</button></>}>
      <p>Retire <strong>{selected.title}</strong> from new image selections? Existing drafts and retained public releases continue to reference their immutable image bytes. This does not delete the image.</p>{retireBusy&&<p role="status">Retiring image…</p>}
    </ReviewDialog>}
  </section>;
}
type MediaPickerShared={onClose:()=>void;restoreFocusTo?:HTMLElement|null;onRestoreFocus?:()=>void};
export type MediaPickerProps=MediaPickerShared&({multiple?:false;value?:number|null;onSelect:(item:MediaItem)=>void;values?:never;maxSelection?:never;onSelectMany?:never}|{multiple:true;values?:readonly number[];maxSelection?:number;onSelectMany:(items:MediaItem[])=>void;value?:never;onSelect?:never});
export function MediaPickerDialog({value,onSelect,onClose,restoreFocusTo,onRestoreFocus,multiple=false,values,maxSelection,onSelectMany}:MediaPickerProps){
  const dialog=useRef<HTMLDialogElement>(null),prior=useRef(restoreFocusTo??captureMediaFocus());
  const titleId=useId();
  const [busy,setBusy]=useState(false),[closeNotice,setCloseNotice]=useState('');
  useEffect(()=>{
    const el=dialog.current;if(!el)return;el.showModal();
    el.querySelector<HTMLInputElement>('input[type=search]')?.focus();
    return()=>{if(el.open)el.close();requestAnimationFrame(()=>{
      const target=prior.current;
      // A native popover menu item can remain connected while its menu is
      // dismissed. Do not mistake a failed focus() on that hidden item for
      // successful restoration; return to the caller's contextual fallback.
      if(target?.isConnected&&target.getClientRects().length&&
        target.ownerDocument.defaultView?.getComputedStyle(target).visibility==='visible'){
        target.focus({preventScroll:true});
        if(captureMediaFocus()===target)return;
      }
      onRestoreFocus?.();
    });};
  },[]);
  function close(){if(busy){setCloseNotice('Wait for the current operation or cancel the upload before closing.');return;}onClose();}
  return createPortal(<dialog ref={dialog} className="studio-dialog kern-media-dialog" aria-labelledby={titleId}
      onCancel={e=>{e.preventDefault();close();}}>
    <header><div><h2 id={titleId}>{multiple?'Choose images':'Choose an image'}</h2><p className="studio-status-text">{multiple?'Select ready site images in the order you want to add them.':'Select a ready image from this site’s media library.'}</p></div><button type="button" className="studio-icon-button" aria-label="Dismiss image picker" onClick={close} disabled={busy}><StudioIcon name="close"/></button></header>
    {closeNotice&&busy&&<p className="studio-status-text" role="status">{closeNotice}</p>}
    <div className="media-picker-body"><MediaBrowser picker value={value} multiple={multiple} values={values} maxSelection={maxSelection} onSelect={item=>{onSelect?.(item);onClose();}} onSelectMany={items=>{onSelectMany?.(items);onClose();}} onCancel={close} onBusyChange={setBusy}/></div>
  </dialog>,document.body);
}
export function MediaLibrary({types,canViewLayouts}:{types:ContentTypeDescriptor[];canViewLayouts?:boolean}){
  return <StudioShell types={types} mediaActive canViewLayouts={canViewLayouts}
    topbar={<p className="studio-breadcrumb"><span>Content</span><span aria-hidden="true">/</span><strong>Media</strong></p>}>
    <div className="studio-heading-row"><div><h1>Media</h1><p>Manage ready site images. Retire images from new use without changing existing content.</p></div></div>
    <MediaBrowser/>
  </StudioShell>;
}
