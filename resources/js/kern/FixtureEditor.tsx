import React, { useEffect, useRef, useState } from 'react';
import { BlockCanvas, BlockEditorProvider, BlockList } from '@wordpress/block-editor';
import { SlotFillProvider } from '@wordpress/components';
import { createBlock, parse, serialize } from '@wordpress/blocks';
import { allowedBlockTypes, compatibilityIssue, inspectMarkup } from './fixture';
import { createHistory, recordHistory, undoHistory, redoHistory } from './editorHistory';
import type { EditorHistory } from './editorHistory';
import themeCss from '../../../themes/starter/theme.css?inline';

export type FixtureEditorProps = {
  initialMarkup: string;
  onPersistentMarkupChange: (markup: string) => void;
  onReady?: () => void;
  onInvalidBlocks?: (invalid: boolean) => void;
  readOnly?: boolean;
};

const settings = {
  allowedBlockTypes: [...allowedBlockTypes],
  hasFixedToolbar: false,
  disableCustomColors: true,
  disableCustomFontSizes: true,
  disableCustomGradients: true,
  supportsLayout: true,
  // No media upload, WP REST entity emulation, inspector style controls or
  // arbitrary design attributes in this deliberately constrained block set.
};

export function FixtureEditor({ initialMarkup, onPersistentMarkupChange, onReady, onInvalidBlocks, readOnly = false }: FixtureEditorProps) {
  // Intentionally read markup only as a mount input; parent remounts for a deliberate reopen.
  const [initial] = useState(() => inspectMarkup(initialMarkup));
  const [blocks, setBlocks] = useState(initial.blocks);
  const [issue,setIssue] = useState(initial.issue ?? (initial.blocks.length===0 ? 'Add at least one block before saving.' : null));
  const [pasteNotice,setPasteNotice]=useState('');
  const [history,setHistory] = useState(()=>createHistory(initialMarkup));
  const historyRef=useRef(history);
  const ready=useRef(false);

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
    setBlocks(next);
    setPasteNotice('');
    const error=compatibilityIssue(next) ?? (next.length===0 ? 'Add at least one block before saving.' : null);
    applyIssue(error);
    if (error) return; // Keep incomplete/unsupported changes visible for correction; never emit a lossy body.
    const body=serialize(next);
    if (new TextEncoder().encode(body).length>131072) {
      applyIssue('The document exceeds 128 KiB. Reduce the body before saving.');
      return;
    }
    const nextHistory=recordHistory(historyRef.current,body);
    if(nextHistory!==historyRef.current) {
      historyRef.current=nextHistory;setHistory(nextHistory);
      onPersistentMarkupChange(body);
    }
  };

  const applySnapshot=(nextHistory: EditorHistory) => {
    const snapshot=inspectMarkup(nextHistory.present);
    if (!snapshot.isValid) return; // Should never occur: history only records verified supported snapshots.
    historyRef.current=nextHistory;setHistory(nextHistory);
    setBlocks(snapshot.blocks);
    applyIssue(snapshot.blocks.length===0?'Add at least one block before saving.':null);
    setPasteNotice('');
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
    if(text.trimStart().startsWith('<!-- wp:')&&!inspectMarkup(text).isValid){
      event.preventDefault();event.stopPropagation();
      setPasteNotice('Unsupported block markup was not pasted. Your clipboard and document are unchanged.');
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
        {blocks.length===0&&<button type="button" onClick={()=>update([createBlock('core/paragraph',{content:''})])}>Add paragraph</button>}
      </div>
      {issue&&<p role="alert">{issue} Finish the block or undo the change before saving.</p>}
      {pasteNotice&&<p role="status">{pasteNotice}</p>}
      <SlotFillProvider>
        <BlockEditorProvider value={blocks} settings={settings}
          onInput={(next) => update(next)} onChange={(next) => update(next)}>
          <BlockCanvas height="640px" styles={[{ css: themeCss }]}>
            <div className="kern-content" onKeyDownCapture={onHistoryKey} onPasteCapture={onPaste}><BlockList /></div>
          </BlockCanvas>
        </BlockEditorProvider>
      </SlotFillProvider>
    </div>
  );
}
