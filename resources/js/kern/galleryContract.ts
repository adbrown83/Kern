// Exact curated stock static Gallery. Default-valued upstream metadata is
// tolerated in parsed block attributes, not arbitrary persisted attributes.
import {validImageCaption} from './imageContract';
export const MAX_GALLERY_IMAGES=12;
export const MAX_GALLERY_COLUMNS=8;
const keys=new Set(['images','ids','shortCodeTransforms','navigationButtonType','randomOrder','fixedHeight','allowResize','aspectRatio','columns','caption','captionPosition','imageCrop','linkTo','sizeSlug','layout']);
const emptyArray=(v:unknown)=>v===undefined||Array.isArray(v)&&v.length===0;
export function validGalleryAttributes(a:Record<string,unknown>):boolean{
  return Object.entries(a).every(([k,v])=>v===undefined||keys.has(k))&&
    emptyArray(a.images)&&emptyArray(a.ids)&&emptyArray(a.shortCodeTransforms)&&
    (a.navigationButtonType===undefined||a.navigationButtonType==='icon')&&
    (a.randomOrder===undefined||a.randomOrder===false)&&
    (a.fixedHeight===undefined||a.fixedHeight===true)&&
    (a.allowResize===undefined||a.allowResize===false)&&
    (a.aspectRatio===undefined||a.aspectRatio==='auto')&&
    (a.columns===undefined||(Number.isInteger(a.columns)&&Number(a.columns)>=1&&Number(a.columns)<=MAX_GALLERY_COLUMNS))&&
    (a.captionPosition===undefined||a.captionPosition==='outside')&&
    (a.imageCrop===undefined||typeof a.imageCrop==='boolean')&&
    a.linkTo==='none'&&a.sizeSlug==='full'&&
    (a.layout===undefined||typeof a.layout==='object'&&a.layout!==null&&Object.keys(a.layout).length===1&&(a.layout as {type?:unknown}).type==='flex')&&
    validImageCaption(a.caption);
}
