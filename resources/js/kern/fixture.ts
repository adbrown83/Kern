import {installManagedImageAdapters} from './managedImageEditor';
import {isManagedImagePath,validImageAlt,missingManagedImageAlt,validImageCaption,validImagePresentation,imagePresentationKeys} from './imageContract';
import {hasHeadingDesign,headingDesignKeys,validHeadingDesign} from './headingDesignContract';
import {validGalleryAttributes,MAX_GALLERY_IMAGES} from './galleryContract';
import { registerLayoutBlocks, permittedLayoutBlocks, type LayoutContract } from './layoutBlocks';
import { createBlock, parse, serialize, setDefaultBlockName, setGroupingBlockName, setUnregisteredTypeHandlerName, unregisterBlockVariation } from '@wordpress/blocks';
import { init as initParagraph } from '@wordpress/block-library/build-module/paragraph/index.mjs';
import { init as initHeading } from '@wordpress/block-library/build-module/heading/index.mjs';
import { init as initGallery } from '@wordpress/block-library/build-module/gallery/index.mjs';
import { init as initImage } from '@wordpress/block-library/build-module/image/index.mjs';
import { init as initGroup } from '@wordpress/block-library/build-module/group/index.mjs';
import { init as initMissing } from '@wordpress/block-library/build-module/missing/index.mjs';

import { init as initList } from '@wordpress/block-library/build-module/list/index.mjs';
import { init as initListItem } from '@wordpress/block-library/build-module/list-item/index.mjs';
import { init as initButtons } from '@wordpress/block-library/build-module/buttons/index.mjs';
import { init as initButton } from '@wordpress/block-library/build-module/button/index.mjs';
import { init as initColumns } from '@wordpress/block-library/build-module/columns/index.mjs';
import { init as initColumn } from '@wordpress/block-library/build-module/column/index.mjs';
import { init as initQuote } from '@wordpress/block-library/build-module/quote/index.mjs';
import { init as initSeparator } from '@wordpress/block-library/build-module/separator/index.mjs';
import { init as initSpacer } from '@wordpress/block-library/build-module/spacer/index.mjs';

export const allowedBlockTypes = ['core/paragraph', 'core/heading', 'core/image', 'core/gallery', 'core/group', 'core/list', 'core/list-item', 'core/buttons', 'core/button', 'core/columns', 'core/column', 'core/quote', 'core/separator', 'core/spacer'] as const;
export const fixtureImage = '/fixtures/kern-sample.png';
export const fixtureAlt = 'A simple yellow kernel illustration';

let initialized = false;
export function initialize() {
  if (initialized) return;
  // The package README explicitly documents per-block index.mjs init imports.
  installManagedImageAdapters();
  initParagraph(); initHeading(); initImage(); initGallery(); initGroup(); initMissing();
  initList(); initListItem(); initButtons(); initButton(); initColumns(); initColumn(); initQuote(); initSeparator(); initSpacer();
  // Only constrained Group is in Kern's canonical renderer contract.
  // Remove native alternate layouts from the newly visible inserter.
  for(const variation of ['group-row','group-stack','group-grid','group-canvas']) unregisterBlockVariation('core/group',variation);
  registerLayoutBlocks();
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

export const buildExpandedFixture = () => [
  createBlock('core/group', { layout: { type: 'constrained' } }, [
    createBlock('core/heading', { level: 2, content: 'Kern studio' }),
    createBlock('core/paragraph', { content: 'A curated collection of <strong>native blocks</strong>.' }),
    createBlock('core/list', {}, [
      createBlock('core/list-item', { content: 'First item' }),
      createBlock('core/list-item', { content: 'Nested item' }, [
        createBlock('core/list', { ordered: true }, [
          createBlock('core/list-item', { content: 'Nested ordered entry' })
        ])
      ])
    ]),
    createBlock('core/buttons', {}, [
      createBlock('core/button', { text: 'Explore services', url: '/services' }),
      createBlock('core/button', { text: 'Contact us', url: '/contact' }),
    ]),
    createBlock('core/columns', {}, [
      createBlock('core/column', {}, [
        createBlock('core/heading', { level: 3, content: 'Our approach' }),
        createBlock('core/paragraph', { content: 'Focused delivery.' }),
      ]),
      createBlock('core/column', {}, [
        createBlock('core/image', { url: fixtureImage, alt: fixtureAlt, sizeSlug: 'full', linkDestination: 'none' })
      ])
    ]),
    createBlock('core/quote', { citation: 'Kern sample' }, [
      createBlock('core/paragraph', { content: 'Build for people and <em>keep it simple</em>.' }),
    ]),
    createBlock('core/separator'),
    createBlock('core/spacer', { height: '48px' })
  ])
];

export function expandedFixtureMarkup() {
  initialize();
  return serialize(buildExpandedFixture());
}
export function emptyParagraphMarkup() {
  initialize();
  return serialize([createBlock('core/paragraph', { content: '' })]);
}
export function equalColumnsMarkup() {
  initialize();
  return serialize([createBlock('core/columns', {}, [
    createBlock('core/column', { width: '50%' }, [createBlock('core/paragraph', { content: 'First half' })]),
    createBlock('core/column', { width: '50%' }, [createBlock('core/paragraph', { content: 'Second half' })])
  ])]);
}

type Block = ReturnType<typeof parse>[number];
// Client compatibility preflight for the intentionally small Phase 2A
// contract. It is NOT a security boundary: PHP independently validates every
// body and rejects unsafe markup, path collisions and unpublished link targets.
const known = new Set<string>(allowedBlockTypes);
const restrictedParents: Record<string,string> = {
  'core/list-item': 'core/list', 'core/button': 'core/buttons', 'core/column': 'core/columns',
};
const reserved = new Set(['admin','api','login','logout','assets','fixtures','media','forms','search','health','storage','vendor','releases','build','up','404']);
const rootTypes = new Set(allowedBlockTypes.filter(n => !(n in restrictedParents)));
const inlineTagPattern = /<\/?(?:strong|em|s|code|sub|sup)>|<br\s*\/?>/gi;

function asHtml(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  if (typeof value === 'object' && typeof (value as {toHTMLString?: unknown}).toHTMLString === 'function') {
    return (value as {toHTMLString:()=>string}).toHTMLString();
  }
  return null;
}
function inline(value: unknown, required = false): boolean {
  const html = asHtml(value);
  if (html === null || html.replace(inlineTagPattern, '').includes('<')) return false;
  return !required || html.replace(inlineTagPattern, '').replace(/&nbsp;|&#160;/gi, '').trim() !== '';
}
function only(attrs: Record<string,unknown>, keys: string[]): boolean {
  return Object.entries(attrs).every(([key,value])=>value === undefined || keys.includes(key));
}
function localRoute(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (value === '/') return true;
  if (!/^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(value)) return false;
  return !reserved.has(value.split('/')[1]);
}
const percentage = (v: unknown) => typeof v === 'string' && /^(?:100|[1-9][0-9]?)%$/.test(v);
const spacerHeight = (v: unknown) => typeof v === 'string' && /^(?:0|[1-9][0-9]{0,2})px$/.test(v) && Number.parseInt(v, 10) <= 256;
const constrainedLayout = (v: unknown) => v === undefined || (typeof v === 'object' && v !== null &&
  Object.keys(v).length === 1 && (v as {type?:unknown}).type === 'constrained');

function blockIssue(block: Block, parent: string|undefined, contract:LayoutContract): string | null {
  const { name, isValid, attributes: a = {}, innerBlocks: children = [] } = block;
  if (!isValid) return 'Unrecognized or invalid block.';
  if (name.startsWith('kern/')) {
    if (parent || !permittedLayoutBlocks(contract).includes(name) || children.length) return 'This layout binding is not allowed here.';
    if (name==='kern/field') return only(a,['key']) && typeof a.key==='string' && (contract.layoutFields??[]).includes(a.key) ? null : 'Choose a supported field binding.';
    if (name==='kern/part') return only(a,['id']) && typeof a.id==='string' && (contract.layoutParts??[]).includes(a.id) && (contract.mode!=='part'||(a.id!=='header'&&a.id!=='footer'&&a.id!==contract.layoutEntryId)) ? null : 'Choose a supported template part.';
    return only(a,[]) ? null : 'This layout binding has unsupported attributes.';
  }
  if (!known.has(name)) return 'Unrecognized or invalid block.';
  if (restrictedParents[name] && restrictedParents[name] !== parent) return 'This block is outside its required container.';
  const leaf = () => children.length===0;
  const container = () => children.length>0 && children.every(c=>rootTypes.has(c.name as typeof allowedBlockTypes[number]));
  let supported = false;
  switch (name) {
    case 'core/paragraph':
      supported=only(a,['content','dropCap',...(contract.mode==='content'&&contract.paragraphDesign===true?headingDesignKeys:[])]) && validHeadingDesign(a) && (a.dropCap===undefined||a.dropCap===false) && inline(a.content) && leaf(); break;
    case 'core/heading':
      supported=only(a,['content','level',...(contract.mode==='content'&&contract.headingDesign===true?headingDesignKeys:[])]) && validHeadingDesign(a) && Number.isInteger(a.level??2) && Number(a.level??2)>=1 && Number(a.level??2)<=6 && inline(a.content) && leaf(); break;
    case 'core/image':
      if(contract.managedMedia===true&&contract.mode==='content'){
        if(a.url===undefined||a.url==='')return 'Choose an image from the Media Library or upload an approved image.';
        if(isManagedImagePath(a.url)&&(!Number.isSafeInteger(a.id)||Number(a.id)<=0))return 'Choose or replace this image with an approved Media Library asset.';
        if(isManagedImagePath(a.url)&&!validImageAlt(a.alt,a.isDecorative===true))return a.isDecorative===true?'A decorative image must have empty alternative text.':'Alternative text must be a valid description or empty. Clear invalid whitespace or characters, or mark the image decorative if appropriate.';
      }
      supported=only(a,['url','alt','caption','sizeSlug','linkDestination','id','isDecorative',...imagePresentationKeys]) &&
        ((a.url===fixtureImage&&asHtml(a.caption)===''&&imagePresentationKeys.every(key=>a[key]===undefined)&&typeof a.alt==='string'&&(a.isDecorative!==true||a.alt==='')&&(a.id===undefined||(Number.isSafeInteger(a.id)&&Number(a.id)>0)))||
         (contract.managedMedia===true&&contract.mode==='content'&&isManagedImagePath(a.url)&&Number.isSafeInteger(a.id)&&Number(a.id)>0&&validImageAlt(a.alt,a.isDecorative===true)&&validImageCaption(a.caption,a.isDecorative===true)&&validImagePresentation(a))) && (a.sizeSlug===undefined||a.sizeSlug==='full') &&
        (a.linkDestination===undefined||a.linkDestination==='none') &&
        (a.isDecorative===undefined||typeof a.isDecorative==='boolean') && leaf(); break;
    case 'core/gallery':
      supported=contract.managedMedia===true&&contract.mode==='content'&&validGalleryAttributes(a)&&
        children.length>=1&&children.length<=MAX_GALLERY_IMAGES&&children.every(c=>c.name==='core/image'&&isManagedImagePath(c.attributes.url)); break;
    case 'core/group':
      supported=only(a,['tagName','layout']) && (a.tagName===undefined||a.tagName==='div') && constrainedLayout(a.layout) && container(); break;
    case 'core/list':
      supported=only(a,['ordered','values']) && (a.ordered===undefined||typeof a.ordered==='boolean') &&
        (a.values===undefined||a.values==='') && children.length>0 && children.every(c=>c.name==='core/list-item'); break;
    case 'core/list-item':
      supported=only(a,['content']) && inline(a.content,true) && children.length<=1 && children.every(c=>c.name==='core/list'); break;
    case 'core/buttons':
      supported=only(a,[]) && children.length>0 && children.every(c=>c.name==='core/button'); break;
    case 'core/button':
      supported=only(a,['tagName','type','url','text']) && (a.tagName===undefined||a.tagName==='a') &&
        (a.type===undefined||a.type==='button') && localRoute(a.url) && inline(a.text,true) && leaf(); break;
    case 'core/columns': {
      const widths=children.map(c=>c.attributes.width);
      const allDefault=widths.every(w=>w===undefined);
      const allExplicit=widths.every(percentage) && widths.reduce<number>((sum,w)=>sum+Number.parseInt(String(w),10),0)===100;
      supported=only(a,['isStackedOnMobile']) && (a.isStackedOnMobile===undefined||a.isStackedOnMobile===true) &&
        children.length>=1 && children.length<=6 && children.every(c=>c.name==='core/column') && (allDefault||allExplicit); break;
    }
    case 'core/column':
      supported=only(a,['width']) && (a.width===undefined||percentage(a.width)) && container(); break;
    case 'core/quote':
      supported=only(a,['value','citation']) && (a.value===undefined||a.value==='') &&
        inline(a.citation) && children.length>0 && children.every(c=>c.name==='core/paragraph'); break;
    case 'core/separator':
      supported=only(a,['opacity','tagName']) && (a.opacity===undefined||a.opacity==='alpha-channel') &&
        (a.tagName===undefined||a.tagName==='hr') && leaf(); break;
    case 'core/spacer':
      supported=only(a,['height']) && spacerHeight(a.height??'100px') && leaf(); break;
  }
  return supported ? null : 'The '+name.replace('core/','')+' block uses an unsupported setting or incomplete content.';
}
export function missingManagedImageAltCount(blocks:Block[],contract:LayoutContract={}):number{
  if(contract.mode!=='content'||contract.managedMedia!==true)return 0;
  const count=(nodes:Block[]):number=>nodes.reduce((total,b)=>total+Number(b.name==='core/image'&&missingManagedImageAlt(b.attributes))+count(b.innerBlocks??[]),0);
  return count(blocks);
}
export function compatibilityIssue(blocks: Block[], contract: LayoutContract = {}): string | null {
  const contentSlots=blocks.filter(b=>b.name==='kern/content').length;
  if(contract.mode==='template') {
    if(contentSlots!==1)return 'This template requires exactly one direct content slot.';
    if(blocks.filter(b=>b.name==='kern/title').length>1)return 'This template can contain at most one title binding.';
    const first=blocks[0],last=blocks.at(-1);
    const partRefs=blocks.filter(b=>b.name==='kern/part');
    if(first?.name!=='kern/part'||first.attributes.id!=='header'||last?.name!=='kern/part'||last.attributes.id!=='footer'||
       partRefs.filter(b=>b.attributes.id==='header').length!==1||partRefs.filter(b=>b.attributes.id==='footer').length!==1)return 'Templates must begin with the header part and end with the footer part, once each.';
  }
  if(contract.mode==='part' && blocks.filter(b=>b.name==='kern/navigation').length>1)return 'The header can contain at most one primary navigation binding.';
  let count=0;
  function walk(nodes: Block[], parent: string|undefined, depth: number): string | null {
    if (depth>8 && nodes.length) return 'The document exceeds eight levels of supported nesting.';
    for(const block of nodes) {
      if (++count>128) return 'The document exceeds 128 supported blocks.';
      const own=blockIssue(block,parent,contract);
      if (own) return own;
      const nested=walk(block.innerBlocks??[],block.name,depth+1);
      if (nested) return nested;
    }
    return null;
  }
  return walk(blocks,undefined,1);
}
export function hasInvalidBlocks(blocks: Block[]): boolean {
  return compatibilityIssue(blocks)!==null;
}
export function inspectMarkup(markup: string, contract:LayoutContract = {}) {
  initialize();
  // Exact bytes are retained even if Gutenberg recognizes a repair or migration.
  // Do not silently canonicalize an API/imported body. A reviewed migration can
  // create a separate revision later; the original must remain unchanged.
  try {
    const blocks = parse(markup);
    const serialized = serialize(blocks);
    const issue = compatibilityIssue(blocks, contract) ??
      (serialized !== markup ? 'The stored document is not byte-canonical for this editor version.' : null);
    return { blocks, isValid: issue === null, serialized, issue };
  } catch {
    return { blocks: [] as Block[], isValid: false, serialized: '', issue: 'The stored document could not be parsed safely.' };
  }
}

// Review warnings only describe a verified exact saved revision; a parser
// recovery or dirty editor state never substitutes for the selected body.
export function savedMissingManagedImageAltCount(markup:string):number{
  const contract:LayoutContract={mode:'content',managedMedia:true,headingDesign:true,paragraphDesign:true};
  const inspected=inspectMarkup(markup,contract);
  return inspected.isValid?missingManagedImageAltCount(inspected.blocks,contract):0;
}

export function layoutFixtureMarkup() {
  initialize();
  return serialize([
    createBlock('kern/part',{id:'header'}),
    createBlock('kern/title'),
    createBlock('kern/field',{key:'published_on'}),
    createBlock('kern/content'),
    createBlock('core/paragraph',{content:'A shared layout note.'}),
    createBlock('kern/part',{id:'footer'}),
  ]);
}
export function partFixtureMarkup() {
  initialize();
  return serialize([
    createBlock('core/heading',{level:2,content:'Kern fixture'}),
    createBlock('kern/navigation'),
    createBlock('core/paragraph',{content:'A shared header note.'}),
  ]);
}

// Inspect actual parsed saved block tree, never dirty editor state.
export function savedNeedsHeadingDesignStyle(markup:string):boolean{
 initialize();
 const needs=(nodes:Block[]):boolean=>nodes.some(b=>(b.name==='core/heading'&&hasHeadingDesign(b.attributes))||needs(b.innerBlocks??[]));
 try{return needs(parse(markup))}catch{return false}
}

export function savedNeedsParagraphDesignStyle(markup:string):boolean{
 initialize();
 const needs=(nodes:Block[]):boolean=>nodes.some(b=>(b.name==='core/paragraph'&&hasHeadingDesign(b.attributes))||needs(b.innerBlocks??[]));
 try{return needs(parse(markup))}catch{return false}
}
