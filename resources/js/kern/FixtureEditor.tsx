import React, { useEffect, useRef, useState } from 'react';
import { BlockCanvas, BlockEditorProvider, BlockList } from '@wordpress/block-editor';
import { SlotFillProvider } from '@wordpress/components';
import { parse, serialize } from '@wordpress/blocks';
import { allowedBlockTypes, hasInvalidBlocks, inspectMarkup } from './fixture';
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
  // No media upload, editing external entities, or WordPress REST emulation in this spike.

};

export function FixtureEditor({ initialMarkup, onPersistentMarkupChange, onReady, onInvalidBlocks, readOnly = false }: FixtureEditorProps) {
  // Intentionally read markup only as a mount input; the parent remounts for a deliberate reopen.
  const [initial] = useState(() => inspectMarkup(initialMarkup));
  const [blocks, setBlocks] = useState(initial.blocks);
  const [invalid, setInvalid] = useState(!initial.isValid);
  const ready = useRef(false);
  useEffect(() => {
    onInvalidBlocks?.(!initial.isValid);
    if (initial.isValid && !ready.current) {
      onReady?.();
      ready.current = true;
    }
  }, [initial, onReady, onInvalidBlocks]);
  const update = (next: ReturnType<typeof parse>) => {
    if (readOnly || !initial.isValid) return;
    setBlocks(next);
    const bad = hasInvalidBlocks(next);
    setInvalid(bad);
    onInvalidBlocks?.(bad);
    if (!bad) onPersistentMarkupChange(serialize(next));
  };
  if (!initial.isValid) return (
    <div role="alert">This document contains unsupported or invalid blocks. Its original markup remains unchanged.</div>
  );
  if (readOnly) return <p role="status">Editor is temporarily read-only.</p>;

  return (
    <div className="kern-editor" data-invalid-blocks={invalid}>
      <SlotFillProvider>
        <BlockEditorProvider value={blocks} settings={settings}
          onInput={(next) => update(next)} onChange={(next) => update(next)}>
          <BlockCanvas height="640px" styles={[{ css: themeCss }]}><div className="kern-content"><BlockList /></div></BlockCanvas>
        </BlockEditorProvider>
      </SlotFillProvider>
    </div>
  );
}
