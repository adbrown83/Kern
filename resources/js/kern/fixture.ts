import { createBlock, parse, serialize, setDefaultBlockName, setGroupingBlockName, setUnregisteredTypeHandlerName } from '@wordpress/blocks';
import { init as initParagraph } from '@wordpress/block-library/build-module/paragraph/index.mjs';
import { init as initHeading } from '@wordpress/block-library/build-module/heading/index.mjs';
import { init as initImage } from '@wordpress/block-library/build-module/image/index.mjs';
import { init as initGroup } from '@wordpress/block-library/build-module/group/index.mjs';
import { init as initMissing } from '@wordpress/block-library/build-module/missing/index.mjs';

export const allowedBlockTypes = ['core/paragraph', 'core/heading', 'core/image', 'core/group'] as const;
export const fixtureImage = '/fixtures/kern-sample.png';
export const fixtureAlt = 'A simple yellow kernel illustration';

let initialized = false;
export function initialize() {
  if (initialized) return;
  // The package README explicitly documents per-block index.mjs init imports.
  initParagraph(); initHeading(); initImage(); initGroup(); initMissing();
  setDefaultBlockName('core/paragraph');
  setGroupingBlockName('core/group');
  setUnregisteredTypeHandlerName('core/missing');
  initialized = true;
}

export const buildFixture = () => [
  createBlock('core/group', { layout: { type: 'constrained' } }, [
    createBlock('core/heading', { level: 2, content: 'Kern fixture' }),
    createBlock('core/paragraph', { content: 'A standalone Gutenberg editor can save and reopen nested content.' }),
    createBlock('core/image', { url: fixtureImage, alt: fixtureAlt, sizeSlug: 'full', linkDestination: 'none' })
  ])
];
export function fixtureMarkup() {
  initialize();
  return serialize(buildFixture());
}

type Block = ReturnType<typeof parse>[number];
export function hasInvalidBlocks(blocks: Block[]): boolean {
  return blocks.some((block) =>
    !block.isValid || !(allowedBlockTypes as readonly string[]).includes(block.name) ||
    hasInvalidBlocks(block.innerBlocks ?? []));
}
export function inspectMarkup(markup: string) {
  initialize();
  const blocks = parse(markup);
  const serialized = serialize(blocks);
  // Kern v1 accepts its own canonical saved body only; refuse lossy repair/unknown content.
  return { blocks, isValid: !hasInvalidBlocks(blocks) && serialized === markup, serialized };
}
