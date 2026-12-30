import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BlockCanvas, BlockEditorProvider, BlockList, Inserter, __experimentalLibrary as NativeLibrary, __experimentalListView as NativeListView, store as blockEditorStore } from '@wordpress/block-editor';
import { useSelect, useDispatch } from '@wordpress/data';
import { SlotFillProvider, SelectControl } from '@wordpress/components';
import { createBlock, getBlockType, parse, serialize } from '@wordpress/blocks';
import { allowedBlockTypes, compatibilityIssue, missingManagedImageAltCount, inspectMarkup, emptyParagraphMarkup, savedNeedsHeadingDesignStyle, savedNeedsParagraphDesignStyle } from './fixture';
import { createHistory, recordHistory, undoHistory, redoHistory } from './editorHistory';
import type { EditorHistory } from './editorHistory';
import { LayoutContractContext, permittedLayoutBlocks, type LayoutContract } from './layoutBlocks';
import { protectedContext, verifiedStylesheet, verifiedCoreBlockStylesheet, type SiteEditorContext, type ThemeEditorStylesheet } from './siteContext';
export type {SiteEditorContext,ThemeEditorStylesheet} from './siteContext';
import {ManagedMediaContext,ManagedImageContentControls,ManagedGalleryControls,managedMediaUpload} from './managedImageEditor';
import {allowedImageURL,managedImageRatios} from './imageContract';
import themeCss from '../../../themes/starter/theme.css?inline';
import {HeadingDesignControls} from './HeadingDesignControls';
import {verifiedHeadingStyleTokens,type HeadingStyleTokens} from './headingDesignContract';
import paragraphCss from '../../../resources/kern/paragraph-design-v1.css?raw';
import headingCss from '../../../resources/kern/heading-design-v1.css?raw';
import galleryCss from '../../../resources/kern/gallery-v1.css?raw';

export type FixtureEditorProps = LayoutContract & {
  siteContext?: SiteEditorContext;
  layoutStylesheet?: ThemeEditorStylesheet;
  enableManagedMedia?: boolean;
  expectsGalleryStyle?: boolean;
  enableHeadingDesign?:boolean;
  expectsHeadingDesignStyle?:boolean;
  enableParagraphDesign?:boolean;
  expectsParagraphDesignStyle?:boolean;
  /** undefined retains inline tools for layout/legacy; null waits for typed shell mount. */
  editorRailTarget?: HTMLElement|null;
  onEditorRailInsert?: ()=>void;
  onEditorRailClose?: ()=>void;
  editorInspectorTarget?: HTMLElement|null;
  editorContextToggleTarget?: HTMLElement|null;
  onEditorInspectorOpen?: ()=>void;
  onEditorSelectionChange?: (id:string|null)=>void;
  initialMarkup: string;
  onPersistentMarkupChange: (markup: string) => void;
  onReady?: () => void;
  onInvalidBlocks?: (invalid: boolean) => void;
  onContextValidity?: (valid: boolean) => void;
  readOnly?: boolean;
};

const settings = {
  allowedBlockTypes: [...allowedBlockTypes],
  hasFixedToolbar: false,
  disableCustomColors: true,
  disableCustomFontSizes: true,
  disableCustomGradients: true,
  supportsLayout: true,
  canLockBlocks: false,
  // No media upload, WP REST entity emulation, inspector style controls or
  // arbitrary design attributes in this deliberately constrained block set.
};

// Native pinned API: Gutenberg's exported Library and List View are explicitly
// experimental. Keep them behind this adapter; both docked portals share the
// one BlockEditorProvider, native selection, history and canonical source. No
// private store unlock, duplicate tree/editor or reimplemented block picker.
function EditorTools({empty,managedMedia,headingDesign,paragraphDesign,headingTokens,siteContextControl,siteContextAvailable,showSiteContext,onToggleSiteContext,onPaste,onDrop,editorRailTarget,onEditorRailInsert,onEditorRailClose,editorInspectorTarget,editorContextToggleTarget,onEditorInspectorOpen,onEditorSelectionChange}:{empty:boolean;managedMedia:boolean;headingDesign:boolean;paragraphDesign:boolean;headingTokens:HeadingStyleTokens|null;siteContextControl:boolean;siteContextAvailable:boolean;showSiteContext:boolean;onToggleSiteContext:()=>void;onPaste:React.ClipboardEventHandler<HTMLDivElement>;onDrop:React.DragEventHandler<HTMLDivElement>;editorRailTarget?:HTMLElement|null;onEditorRailInsert?:()=>void;onEditorRailClose?:()=>void;editorInspectorTarget?:HTMLElement|null;editorContextToggleTarget?:HTMLElement|null;onEditorInspectorOpen?:()=>void;onEditorSelectionChange?:(id:string|null)=>void}) {
  const [outline,setOutline]=useState(false);
  const [railTab,setRailTab]=useState<'add'|'outline'>('add');
  const docked=editorRailTarget!==undefined;
  const settingsDocked=editorInspectorTarget!==undefined;
  const justInserted=useRef(false);
  const addTab=useRef<HTMLButtonElement>(null),outlineTab=useRef<HTMLButtonElement>(null);
  const chooseTab=(tab:'add'|'outline',focus=false)=>{if(tab!==railTab)hideInsertionPoint();setRailTab(tab);if(focus)(tab==='add'?addTab: outlineTab).current?.focus()};
  const railKeys=(event:React.KeyboardEvent)=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();
    const next=event.key==='Home'?'add':event.key==='End'?'outline':railTab==='add'?'outline':'add';chooseTab(next,true);
  };
  const panel=useRef<HTMLDivElement>(null);
  const {updateBlockAttributes,removeBlocks,hideInsertionPoint}=useDispatch(blockEditorStore);
  const selected=useSelect(select=>{
    const editor=select(blockEditorStore),id=editor.getSelectedBlockClientId();
    const name=id?editor.getBlockName(id):null;
    const root=id?editor.getBlockRootClientId(id):null;
    const siblings=id&&editor.hasInserterItems(root??'');
    const inside=id&&name&&['core/group','core/columns','core/column','core/list','core/list-item','core/buttons','core/quote'].includes(name)&&editor.hasInserterItems(id);
    return {id,name,root,siblings:!!siblings,inside:!!inside,canRemove:!!id&&editor.canRemoveBlock(id),level:name==='core/heading'&&id?editor.getBlockAttributes(id)?.level??2:2};
  },[]);
  useEffect(()=>{onEditorSelectionChange?.(selected.id??null)},[selected.id,onEditorSelectionChange]);
  const label=selected.name?getBlockType(selected.name)?.title??selected.name:null;
  function focusToolbar(){
    const editor=panel.current?.closest('.kern-editor');
    if(!editor||!selected.id)return;
    const iframe=editor.querySelector<HTMLIFrameElement>('iframe[name="editor-canvas"]');
    const docs=[document,iframe?.contentDocument].filter(Boolean) as Document[];
    const focus=()=>{
      for(const doc of docs){
        const target=Array.from(doc.querySelectorAll<HTMLElement>('.block-editor-block-toolbar button:not(:disabled)')).find(el=>el.getClientRects().length&&!el.closest('[inert],[aria-hidden="true"]'));
        if(target){target.focus();if(doc.activeElement===target)return true;}
      }
      return false;
    };
    if(!focus()){
      iframe?.contentDocument?.getElementById('block-'+selected.id)?.focus();
      requestAnimationFrame(focus);
    }
  }
  const headingLevel=selected.id&&selected.name==='core/heading'&&<div id="kern-heading-settings" tabIndex={-1} className="kern-selected-settings" aria-label="Heading settings">
      <SelectControl label="Heading level" value={String(selected.level)} options={[1,2,3,4,5,6].map(level=>({label:`H${level}`,value:String(level)}))} onChange={value=>{
        const level=Number(value);if(selected.id&&Number.isInteger(level)&&level>=1&&level<=6)updateBlockAttributes(selected.id,{level});
      }}/>
    </div>;
  const headingSettings=selected.id&&selected.name==='core/heading'&&(headingDesign?<HeadingDesignControls key={selected.id} clientId={selected.id} tokens={headingTokens} settings={headingLevel}/>:headingLevel);
  const paragraphSettings=selected.id&&selected.name==='core/paragraph'&&paragraphDesign&&<HeadingDesignControls key={selected.id} clientId={selected.id} tokens={headingTokens} blockLabel="Paragraph" settings={<p>Use the block toolbar to edit the paragraph text.</p>}/>;
  const managedSettings=managedMedia&&(selected.name==='core/image'||selected.name==='core/gallery');
  const inspector=editorInspectorTarget?createPortal(<div className="kern-docked-block-settings" id="kern-block-settings" tabIndex={-1} aria-label="Selected block settings" onPasteCapture={onPaste} onDropCapture={onDrop}>
    {headingSettings}{paragraphSettings}
    <ManagedImageContentControls/>
    <ManagedGalleryControls/>
    {!selected.id?<p>Select a block in the canvas or Outline to see its settings.</p>:!headingSettings&&!paragraphSettings&&!managedSettings?<p>Use the block toolbar for available controls. This block has no additional supported settings.</p>:null}
  </div>,editorInspectorTarget):null;
  const focusSettings=(id:string)=>{
    if(settingsDocked){
      onEditorInspectorOpen?.();
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const target=editorInspectorTarget?.querySelector<HTMLElement>('#'+id);target?.focus();target?.scrollIntoView({block:'nearest'});
      }));
    }else{
      const target=panel.current?.closest('.kern-editor')?.querySelector<HTMLElement>('#'+id);target?.focus();target?.scrollIntoView({block:'nearest'});
    }
  };
  const outlineContent=<div className="kern-block-outline" id="kern-block-outline" aria-label="Block outline">
      <p>Choose a block to edit it. Use the native movers or the insertion and removal controls below. Styles, custom block names, locks and visibility are not supported.</p>
      <div className="kern-outline-tree"><NativeListView showBlockMovers isExpanded focusOnMount={!docked} description="Page block hierarchy"/></div>
      <div className="kern-editor-actions">
        {selected.siblings&&selected.id&&<Inserter clientId={selected.id} rootClientId={selected.root??''} shouldDirectInsert={false} toggleProps={{className:'block-editor-inserter__toggle kern-editor-tool',label:'Add before selected block',children:'Add before selected block'}}/>}
        {selected.siblings&&<Inserter rootClientId={selected.root??''} shouldDirectInsert={false} toggleProps={{className:'block-editor-inserter__toggle kern-editor-tool',label:'Add after selected block',children:'Add after selected block'}}/>}
        {selected.canRemove&&selected.id&&<button className="kern-editor-tool" type="button" onClick={()=>{if(selected.id)removeBlocks([selected.id],true)}}>Remove selected block</button>}
        {selected.inside&&selected.id&&<Inserter rootClientId={selected.id} isAppender shouldDirectInsert={false} toggleProps={{className:'block-editor-inserter__toggle kern-editor-tool',label:'Add inside selected block',children:'Add inside selected block'}}/>}
      </div>
    </div>;
  const rail=editorRailTarget?createPortal(<div className="kern-docked-editor-tools" onPasteCapture={onPaste} onDropCapture={onDrop}>
    <div className="kern-editor-rail-tabs" role="tablist" aria-label="Editing tools" onKeyDown={railKeys}>
      <button ref={addTab} type="button" role="tab" id="kern-rail-add-tab" aria-selected={railTab==='add'} aria-controls="kern-rail-add-panel" tabIndex={railTab==='add'?0:-1} onClick={()=>chooseTab('add')}>Add Block</button>
      <button ref={outlineTab} type="button" role="tab" id="kern-rail-outline-tab" aria-selected={railTab==='outline'} aria-controls="kern-rail-outline-panel" tabIndex={railTab==='outline'?0:-1} onClick={()=>chooseTab('outline')}>Outline</button>
    </div>
    {/* Native Library focuses Search on mount. Keeping both actual panels
        mounted but hidden prevents it from stealing keyboard tab focus and
        preserves search/outline state while only one panel is accessible. */}
    <div className="kern-editor-rail-panel" role="tabpanel" id="kern-rail-add-panel" aria-labelledby="kern-rail-add-tab" hidden={railTab!=='add'}>
      <NativeLibrary shouldFocusBlock showInserterHelpPanel={false} onSelect={blocks=>{if(blocks){justInserted.current=true;onEditorRailInsert?.();queueMicrotask(()=>{justInserted.current=false})}}} onClose={()=>{if(!justInserted.current){if(onEditorRailClose)onEditorRailClose();else chooseTab('outline',true)}}}/>
    </div>
    <div className="kern-editor-rail-panel" role="tabpanel" id="kern-rail-outline-panel" aria-labelledby="kern-rail-outline-tab" hidden={railTab!=='outline'}>
      {outlineContent}
    </div>
  </div>,editorRailTarget):null;
  const contextToggle=siteContextControl?<button className={docked?'studio-button studio-secondary':'kern-editor-tool'} type="button" disabled={!siteContextAvailable} aria-pressed={showSiteContext} onClick={onToggleSiteContext}>{showSiteContext?'Hide Site Context':'Show Site Context'}</button>:null;
  const dockedContextToggle=editorContextToggleTarget&&contextToggle?createPortal(contextToggle,editorContextToggleTarget):null;
  // The typed Studio already has rail, native block toolbar and right Block
  // inspector. Do not repeat them in the document canvas; legacy and layout
  // editors retain their existing inline affordances.
  return <>{rail}{inspector}{dockedContextToggle}{(!docked||empty)&&<div className="kern-editor-tools" ref={panel} onPasteCapture={onPaste} onDropCapture={onDrop}>
    {!docked&&<div className="kern-editor-actions" aria-label="Block editor actions">
      <Inserter shouldDirectInsert={false} toggleProps={{className:'block-editor-inserter__toggle kern-editor-tool',label:'Add block',children:'Add block'}}/>
      <button className="kern-editor-tool" type="button" aria-expanded={outline} aria-controls="kern-block-outline" onClick={()=>setOutline(v=>!v)}>Outline</button>
      <button className="kern-editor-tool" type="button" disabled={!selected.id} onClick={focusToolbar}>Block tools</button>
      {managedMedia&&selected.name==='core/image'&&<button className="kern-editor-tool" type="button" onClick={()=>focusSettings('kern-image-settings')}>Image settings</button>}
      {managedMedia&&selected.name==='core/gallery'&&<button className="kern-editor-tool" type="button" onClick={()=>focusSettings('kern-gallery-settings')}>Gallery settings</button>}
      {settingsDocked&&selected.id&&!managedSettings&&<button className="kern-editor-tool" type="button" onClick={()=>focusSettings(selected.name==='core/heading'?'kern-heading-settings':'kern-block-settings')}>Block settings</button>}
      {editorContextToggleTarget===undefined&&contextToggle}
      <span aria-live="polite">{label?`${label} selected`:'Select a block to edit its settings.'}</span>
    </div>}
    {!settingsDocked&&<>{headingSettings}{paragraphSettings}</>}
    {empty&&<p className="kern-empty-content-hint">{docked?'Start writing in the editable body below, or choose Add Block in the editing rail. Open Outline to navigate, move or remove blocks.':'Start writing in the editable body below, or choose Add block. Open Outline to navigate, move or remove blocks.'}</p>}
    {!docked&&outline&&outlineContent}
  </div>}</>;
}

export function FixtureEditor({ initialMarkup, onPersistentMarkupChange, onReady, onInvalidBlocks, onContextValidity, readOnly = false, mode='content',layoutFields,layoutParts,layoutEntryId,siteContext,layoutStylesheet,enableManagedMedia=false,expectsGalleryStyle,enableHeadingDesign=false,expectsHeadingDesignStyle,enableParagraphDesign=false,expectsParagraphDesignStyle,editorRailTarget,onEditorRailInsert,onEditorRailClose,editorInspectorTarget,editorContextToggleTarget,onEditorInspectorOpen,onEditorSelectionChange }: FixtureEditorProps) {
  const managedMedia=enableManagedMedia&&mode==='content';
  const headingDesign=enableHeadingDesign&&mode==='content';
  const paragraphDesign=enableParagraphDesign&&mode==='content';
  const contract:LayoutContract={mode,layoutFields,layoutParts,layoutEntryId,managedMedia,headingDesign,paragraphDesign};
  const sourceStyle=mode==='content'?siteContext?.stylesheet:layoutStylesheet??siteContext?.stylesheet;
  const stylePath=sourceStyle?.path,styleHash=sourceStyle?.sha256,styleBytes=sourceStyle?.bytes;
  const [approvedStyle,setApprovedStyle]=useState<{path:string;sha256:string;bytes:string;css:string|null}|null>(null);
  useEffect(()=>{
    if(stylePath===undefined||styleHash===undefined||styleBytes===undefined)return;
    let active=true;
    const source={path:stylePath,sha256:styleHash,bytes:styleBytes};
    verifiedStylesheet(source).then(css=>{if(active)setApprovedStyle({...source,css})},()=>{if(active)setApprovedStyle({...source,css:null})});
    return ()=>{active=false};
  },[stylePath,styleHash,styleBytes]);
  const checked=approvedStyle!==null&&approvedStyle.path===stylePath&&approvedStyle.sha256===styleHash&&approvedStyle.bytes===styleBytes;
  const context=useMemo(()=>protectedContext(mode==='content'&&checked&&approvedStyle?.css?siteContext:undefined),[mode,siteContext,checked,approvedStyle]);
  const css=checked?approvedStyle.css??themeCss:themeCss;
  const styleShape=typeof stylePath==='string'&&typeof styleHash==='string'&&typeof styleBytes==='string';
  const hasContextOrStyle=!!siteContext||!!layoutStylesheet;
  const stylePending=hasContextOrStyle&&styleShape&&!checked;
  const styleIssue=hasContextOrStyle&&(!styleShape||(checked&&approvedStyle.css===null));
  const [uploadNotice,setUploadNotice]=useState('');
  const [showSiteContext,setShowSiteContext]=useState(false);
  const headingTokens=useMemo(()=>(headingDesign||paragraphDesign)&&checked&&approvedStyle?.css?verifiedHeadingStyleTokens(siteContext?.style_tokens,approvedStyle.css):null,[headingDesign,paragraphDesign,checked,approvedStyle,siteContext?.style_tokens]);
  const allowedSettings=useMemo(()=>({...settings,allowedBlockTypes:[...allowedBlockTypes.filter(n=>n!=='core/gallery'||managedMedia),...permittedLayoutBlocks({mode,layoutEntryId})],
    ...(managedMedia&&!readOnly?{mediaUpload:(request:Parameters<typeof managedMediaUpload>[0])=>managedMediaUpload(request,setUploadNotice),allowedMimeTypes:{png:'image/png',jpg:'image/jpeg',webp:'image/webp'},imageDefaultSize:'full',imageSizes:[{slug:'full',name:'Full size'}],imageEditing:false}:{}),
    ...((headingDesign||paragraphDesign)?{disableCustomSpacingSizes:true}:{}),
    __experimentalFeatures:{...(managedMedia&&!readOnly?{dimensions:{defaultAspectRatios:false,aspectRatios:{theme:managedImageRatios}}}:{}),
      ...(headingTokens?{spacing:{spacingSizes:{theme:headingTokens.spacing},defaultSpacingSizes:false,units:['rem'],padding:true,margin:true}}:{})}
  }),[mode,layoutEntryId,managedMedia,readOnly,headingDesign,paragraphDesign,headingTokens]);
  // Intentionally read markup only as a mount input; parent remounts for a deliberate reopen.
  const [initial] = useState(() => inspectMarkup(initialMarkup,contract));
  const [blocks, setBlocks] = useState(initial.blocks);
  const missingAlt=missingManagedImageAltCount(blocks,contract);
  const [issue,setIssue] = useState(initial.issue ?? (initial.blocks.length===0 ? 'Add at least one block before saving.' : null));
  const [pasteNotice,setPasteNotice]=useState('');
  const [history,setHistory] = useState(()=>createHistory(initialMarkup));
  const historyRef=useRef(history);
  const ready=useRef(false);
  // The containing typed editor may gate its publication affordance on the
  // actual verified context. Save/edit and authorized exact preview are
  // independent. Invalidate synchronously before paint on pending/new unsafe
  // context; never treat fallback style/body as a successful context.
  const blockStyles=siteContext?.block_styles;
  const gallerySource=blockStyles?.gallery, headingSource=blockStyles?.['heading-design'],paragraphSource=blockStyles?.['paragraph-design'];
  const [verified,setVerified]=useState<{gallery:typeof gallerySource;heading:typeof headingSource;paragraph:typeof paragraphSource;galleryValid:boolean;headingValid:boolean;paragraphValid:boolean}|null>(null);
  const galleryNeedsStyle=managedMedia&&(expectsGalleryStyle??initialMarkup.includes('<!-- wp:gallery'));
  const headingNeedsStyle=headingDesign&&(expectsHeadingDesignStyle??savedNeedsHeadingDesignStyle(initialMarkup));
  const paragraphNeedsStyle=paragraphDesign&&(expectsParagraphDesignStyle??savedNeedsParagraphDesignStyle(initialMarkup));
  useEffect(()=>{
    let active=true;
    Promise.all([gallerySource?verifiedCoreBlockStylesheet('gallery',gallerySource,galleryCss):Promise.resolve(false),headingSource?verifiedCoreBlockStylesheet('heading-design',headingSource,headingCss):Promise.resolve(false),paragraphSource?verifiedCoreBlockStylesheet('paragraph-design',paragraphSource,paragraphCss):Promise.resolve(false)]).then(([galleryValid,headingValid,paragraphValid])=>{if(active)setVerified({gallery:gallerySource,heading:headingSource,paragraph:paragraphSource,galleryValid,headingValid,paragraphValid})},()=>{if(active)setVerified({gallery:gallerySource,heading:headingSource,paragraph:paragraphSource,galleryValid:false,headingValid:false,paragraphValid:false})});
    return ()=>{active=false};
  },[gallerySource,headingSource,paragraphSource]);
  const requiredStyles=[...(galleryNeedsStyle?['gallery']:[]),...(headingNeedsStyle?['heading-design']:[]),...(paragraphNeedsStyle?['paragraph-design']:[])];
  const actualStyles=blockStyles===undefined?[]:blockStyles&&typeof blockStyles==='object'?Object.keys(blockStyles):['invalid'];
  const styleRecordsValid=actualStyles.length===requiredStyles.length&&requiredStyles.every(key=>actualStyles.includes(key))&&
    (!galleryNeedsStyle||(verified?.gallery===gallerySource&&verified?.galleryValid===true))&&
    (!headingNeedsStyle||(verified?.heading===headingSource&&verified?.headingValid===true))&&
    (!paragraphNeedsStyle||(verified?.paragraph===paragraphSource&&verified?.paragraphValid===true));
  const tokenContextValid=(!headingDesign&&!paragraphDesign)||(!headingNeedsStyle&&!paragraphNeedsStyle&&siteContext?.style_tokens===undefined)||!!headingTokens;
  const contextValid=styleRecordsValid&&tokenContextValid&&mode==='content'&&!readOnly&&initial.isValid&&!!context.sections&&checked&&approvedStyle.css!==null;
  useLayoutEffect(()=>{onContextValidity?.(contextValid);},[contextValid,siteContext,onContextValidity]);

  useEffect(() => {
    onInvalidBlocks?.(!initial.isValid || initial.blocks.length===0);
    if (initial.isValid && !ready.current) {
      onReady?.();
      ready.current = true;
    }
  }, [initial,onReady,onInvalidBlocks]);

  const applyIssue=(nextIssue: string|null) => {
    setIssue(nextIssue);
    onInvalidBlocks?.(nextIssue!==null);
  };
  const update = (next: ReturnType<typeof parse>) => {
    if (readOnly || !initial.isValid) return;
    const unsafe=(nodes:ReturnType<typeof parse>):boolean=>nodes.some(b=>(b.name==='core/image'&&!allowedImageURL(b.attributes.url,managedMedia))||unsafe(b.innerBlocks??[]));
    if(unsafe(next)){setPasteNotice('External image URLs are not supported. Use the approved media library.');return;}
    setBlocks(next);
    setPasteNotice('');
    const error=compatibilityIssue(next,contract) ?? (next.length===0 ? 'Add at least one block before saving.' : null);
    applyIssue(error);
    if (error) return; // Keep incomplete/unsupported changes visible for correction; never emit a lossy body.
    const body=serialize(next);
    if (new TextEncoder().encode(body).length>131072) {
      applyIssue('The document exceeds 128 KiB. Reduce the body before saving.');
      return;
    }
    const nextHistory=recordHistory(historyRef.current,body);
    if(nextHistory!==historyRef.current) {
      historyRef.current=nextHistory;setHistory(nextHistory);setUploadNotice('');
      onPersistentMarkupChange(body);
    }
  };

  const applySnapshot=(nextHistory: EditorHistory) => {
    const snapshot=inspectMarkup(nextHistory.present,contract);
    if (!snapshot.isValid) return; // Should never occur: history only records verified supported snapshots.
    historyRef.current=nextHistory;setHistory(nextHistory);
    setBlocks(snapshot.blocks);
    applyIssue(snapshot.blocks.length===0?'Add at least one block before saving.':null);
    setPasteNotice('');setUploadNotice('');
    onPersistentMarkupChange(nextHistory.present);
  };
  const undo=()=>{
    if(readOnly||!initial.isValid)return;
    // Explicit Undo may discard an incomplete editing transition, but its last
    // valid canonical body and any server-side saved revision remain intact.
    if(issue) applySnapshot(historyRef.current);
    else { const previous=undoHistory(historyRef.current);if(previous!==historyRef.current)applySnapshot(previous); }
  };
  const redo=()=>{
    if(readOnly||issue||!initial.isValid)return;
    const next=redoHistory(historyRef.current);if(next!==historyRef.current)applySnapshot(next);
  };
  const onHistoryKey=(event:React.KeyboardEvent<HTMLDivElement>)=>{
    if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
    const key=event.key.toLowerCase();
    if(key==='z'||key==='y'){
      event.preventDefault();event.stopPropagation();
      if(key==='y'||event.shiftKey)redo();else undo();
    }
  };
  const onPaste=(event:React.ClipboardEvent<HTMLDivElement>)=>{
    // If the clipboard explicitly contains serialized block markup in the
    // plain-text MIME slot, refuse unsupported/corrupt input instead of
    // allowing Gutenberg's paste transforms to silently salvage it.
    const text=event.clipboardData.getData('text/plain');
    const html=event.clipboardData.getData('text/html');
    if(/<img\b/i.test(html)||event.clipboardData.types.includes('text/uri-list')){
      event.preventDefault();event.stopPropagation();
      setPasteNotice('Use the approved media library; external image pastes are not supported.');return;
    }
    if(text.trimStart().startsWith('<!-- wp:')&&!inspectMarkup(text,contract).isValid){
      event.preventDefault();event.stopPropagation();
      setPasteNotice('Unsupported block markup was not pasted. Your clipboard and document are unchanged.');
    }
  };

  const rejectExternalDrop=(event:React.DragEvent<HTMLDivElement>)=>{
    const types=Array.from(event.dataTransfer.types);
    if(types.includes('Files')&&!types.includes('text/uri-list')){
      if(typeof (event.target as Element|null)?.closest==='function'&&(event.target as Element).closest('[data-type="core/gallery"]')){
        event.preventDefault();event.stopPropagation();setPasteNotice('Add gallery images from the approved media library.');
      }
      return;
    }
    const text=event.dataTransfer.getData('text/uri-list')+' '+event.dataTransfer.getData('text/html')+' '+event.dataTransfer.getData('text/plain');
    if(types.includes('text/uri-list')||/<img\b|wp:image|https?:\/\//i.test(text)){
      event.preventDefault();event.stopPropagation();setPasteNotice('Use the approved media library; external image drops are not supported.');
    }
  };
  if (!initial.isValid) return (
    <section aria-label="Read-only original document">
      <p role="alert">This document cannot be edited safely. {initial.issue} Its original markup remains unchanged.</p>
      <details><summary>Original saved markup (read-only)</summary>
        <textarea aria-label="Original saved markup" readOnly value={initialMarkup} rows={8} style={{width:'100%'}}/>
      </details>
    </section>
  );
  if (readOnly) return <p role="status">Editor is temporarily read-only.</p>;

  return (
    <div className="kern-editor" data-invalid-blocks={issue!==null}>
      <div className="kern-editor-history" aria-label="Editor history">
        <button type="button" onClick={undo} disabled={history.past.length===0&&(!issue||history.present==='')}>Undo</button>
        <button type="button" onClick={redo} disabled={issue!==null||history.future.length===0}>Redo</button>
        {editorRailTarget===undefined&&blocks.length===0&&<button type="button" onClick={()=>update([createBlock('core/paragraph',{content:''})])}>Add paragraph</button>}
      </div>
      {issue&&<p role="alert">{issue} Finish the block or undo the change before saving.</p>}
      {missingAlt>0&&<p className="kern-image-alt-summary" role="status">Accessibility warning: {missingAlt===1?'1 image has':`${missingAlt} images have`} no alternative text and {missingAlt===1?'is':'are'} not marked decorative. Saving and publishing are still available; open Inspector → Block to add descriptions where appropriate.</p>}
      {pasteNotice&&<p role="status">{pasteNotice}</p>}
      {uploadNotice&&<p role="status">{uploadNotice}</p>}
      {stylePending&&<p role="status">Checking saved layout style…</p>}
      {styleIssue&&<p role="status">The approved theme stylesheet could not be verified. Showing editable body with default styles; use the saved-revision preview to inspect the effective theme.</p>}
      {context.issue&&<p role="status">{context.issue}</p>}
      {siteContext&&(!styleRecordsValid||!tokenContextValid)&&<p role="status">{galleryNeedsStyle&&!headingNeedsStyle&&!paragraphNeedsStyle?'The approved Gallery stylesheet could not be verified.':'The approved block styles or theme presets could not be verified.'} Saving remains available; review the exact saved-revision preview.</p>}
      {context.sections&&<p className="kern-context-status">{showSiteContext?'Saved site layout · header, footer and layout bindings are protected. Only the body is editable here.':'Editing page content · shared site layout is verified but hidden. Show Site Context to view it.'}</p>}
      <SlotFillProvider>
        <ManagedMediaContext.Provider value={{enabled:managedMedia&&!readOnly,notice:setPasteNotice}}>
        <LayoutContractContext.Provider value={contract}>
        <BlockEditorProvider value={blocks} settings={allowedSettings}
          onInput={(next) => update(next)} onChange={(next) => update(next)}>
          <EditorTools empty={blocks.length===0||(blocks.length===1&&blocks[0].name==='core/paragraph'&&serialize(blocks)===emptyParagraphMarkup())} managedMedia={managedMedia} headingDesign={headingDesign} paragraphDesign={paragraphDesign} headingTokens={headingTokens} siteContextControl={mode==='content'} siteContextAvailable={mode==='content'&&!!context.sections} showSiteContext={showSiteContext} onToggleSiteContext={()=>setShowSiteContext(v=>!v)} onPaste={onPaste} onDrop={rejectExternalDrop} editorRailTarget={editorRailTarget} onEditorRailInsert={onEditorRailInsert} onEditorRailClose={onEditorRailClose} editorInspectorTarget={editorInspectorTarget} editorContextToggleTarget={editorContextToggleTarget} onEditorInspectorOpen={onEditorInspectorOpen} onEditorSelectionChange={onEditorSelectionChange}/>
          <BlockCanvas height="640px" styles={[...(managedMedia?[{css:galleryCss}]:[]),...(headingDesign?[{css:headingCss}]:[]),...(paragraphDesign?[{css:paragraphCss}]:[]),{ css },{css: `.kern-layout-slot{display:grid;gap:.35rem;padding:1rem;border:1px dashed #74837b;background:#f6f7f5;color:#172720}.kern-layout-slot small{font-size:.75em}.kern-layout-slot label{display:grid;gap:.25rem}.kern-layout-slot select{max-width:100%}[data-kern-protected]{pointer-events:none;user-select:none}.kern-content .wp-block-image .components-resizable-box__handle{display:none!important}.kern-content [data-type="core/gallery"] .block-editor-media-placeholder__upload-button{display:none!important}`}] }>
            {showSiteContext&&context.sections?.header_html}
            <main className="kern-content" onKeyDownCapture={onHistoryKey} onPasteCapture={onPaste} onDropCapture={rejectExternalDrop}>
              {showSiteContext&&context.sections?.before_html}
              <BlockList />
              {showSiteContext&&context.sections?.after_html}
            </main>
            {showSiteContext&&context.sections?.footer_html}
          </BlockCanvas>
          {editorInspectorTarget===undefined&&<><ManagedImageContentControls/><ManagedGalleryControls/></>}
        </BlockEditorProvider>
        </LayoutContractContext.Provider>
        </ManagedMediaContext.Provider>
      </SlotFillProvider>
    </div>
  );
}
