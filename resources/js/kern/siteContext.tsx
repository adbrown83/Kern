import React from 'react';
import type {HeadingStyleTokens} from './headingDesignContract';
import {fixtureImage} from './fixture';

/** Only server-resolved, saved revision context. HTML is parsed in an inert
 * detached template and reconstructed as a narrow React element vocabulary. */
export type ThemeEditorStylesheet = {path:string;sha256:string;bytes:string};
export type SiteEditorContext = {
  version: 1;
  theme_id: string;
  theme_version: string;
  header_html: string;
  before_html: string;
  after_html: string;
  footer_html: string;
  stylesheet: ThemeEditorStylesheet;
  style_tokens?:HeadingStyleTokens;
  block_styles?:Partial<Record<'gallery'|'heading-design'|'paragraph-design',{version:1;path:string;sha256:string;bytes:string}>>;
};
type Section = 'header_html' | 'before_html' | 'after_html' | 'footer_html';
const sections:Section[]=['header_html','before_html','after_html','footer_html'];
const allowedTags=new Set(['header','footer','nav','div','section','p','h1','h2','h3','h4','h5','h6','ul','ol','li','figure','img','blockquote','cite','a','time','span','strong','em','s','code','sub','sup','br','hr']);
const voidTags=new Set(['img','br','hr']);
const localPath=(value:string)=>value==='/'||/^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(value);
const className=(value:string)=>/^[a-zA-Z0-9_-]+(?: [a-zA-Z0-9_-]+)*$/.test(value)&&value.length<=512;
const integer=(value:string)=>/^[1-9][0-9]{0,3}$/.test(value);
const boundedStyle=(tag:string,value:string):React.CSSProperties|null=>{
  if(tag==='div' && /^height:(0|[1-9][0-9]{0,2})px;?$/.test(value) && Number.parseInt(value.slice(7))<=256)return {height:value.slice(7).replace(';','')};
  if(tag==='div' && /^flex-basis:(100|[1-9][0-9]?)%;?$/.test(value))return {flexBasis:value.slice(11).replace(';','')};
  return null;
};

function reconstruct(html:string,section:Section):React.ReactNode[] {
  if(typeof html!=='string'||new TextEncoder().encode(html).length>131072)throw new Error('Invalid protected site context.');
  // template.content is inert and never appended to a live document. Its parsed
  // nodes are not reused, so event handlers, active elements and attributes never run.
  const parsed=document.createElement('template');
  parsed.innerHTML=html;
  let count=0;
  function node(n:Node,key:string,depth:number):React.ReactNode {
    if(++count>1024||depth>16)throw new Error('Protected context exceeds its safe structure.');
    if(n.nodeType===Node.TEXT_NODE){if(depth===0&&n.textContent?.trim())throw new Error('Unexpected unwrapped context text.');return n.textContent;}
    if(n.nodeType!==Node.ELEMENT_NODE)throw new Error('Unknown protected context node.');
    const e=n as HTMLElement; const tag=e.localName;
    if(e.namespaceURI!=='http://www.w3.org/1999/xhtml'||!allowedTags.has(tag))throw new Error('Unknown protected context element.');
    if((tag==='header'||tag==='footer') && (depth!==0||section!==tag+'_html'))throw new Error('Unexpected site landmark.');
    const props:Record<string,unknown>={key};
    if(depth===0){props.inert='';props['data-kern-protected']=section;props['contentEditable']=false;}
    for(const attr of Array.from(e.attributes)){
      const {name,value}=attr;
      if(name==='class'&&className(value))props.className=value;
      else if(name==='aria-label'&&tag==='nav'&&value.length<=128)props[name]=value;
      else if(name==='aria-hidden'&&value==='true')props[name]=true;
      else if(name==='aria-current'&&tag==='a'&&value==='page')props[name]=value;
      else if(name==='href'&&tag==='a'&&localPath(value)){
        // Keep link styling but do not navigate, even if inert is unavailable.
        props.href=value;props.tabIndex=-1;props.onClick=(event:React.MouseEvent)=>event.preventDefault();
      } else if(name==='src'&&tag==='img'&&value===fixtureImage)props.src=value;
      else if(name==='alt'&&tag==='img'&&value.length<=1024)props.alt=value;
      else if(['width','height'].includes(name)&&tag==='img'&&integer(value))props[name]=Number(value);
      else if(name==='loading'&&tag==='img'&&['lazy','eager'].includes(value))props.loading=value;
      else if(name==='decoding'&&tag==='img'&&['async','sync','auto'].includes(value))props.decoding=value;
      else if(name==='datetime'&&tag==='time'&&/^\d{4}-\d{2}-\d{2}$/.test(value))props.dateTime=value;
      else if(name==='style'){
        const style=boundedStyle(tag,value);if(!style)throw new Error('Unsupported protected style.');props.style=style;
      } else throw new Error('Unknown protected context attribute.');
    }
    if(tag==='img'&&(!props.src||typeof props.alt!=='string'))throw new Error('Incomplete protected image.');
    const children=Array.from(e.childNodes).map((child,i)=>node(child,`${key}.${i}`,depth+1));
    return React.createElement(tag,props,voidTags.has(tag)?undefined:children);
  }
  const result=Array.from(parsed.content.childNodes).map((child,i)=>node(child,`${section}.${i}`,0));
  // Header/footer are explicit previously resolved sibling landmarks, not shell substitutes.
  if(section==='header_html'||section==='footer_html'){
    const elements=Array.from(parsed.content.children);
    if(elements.length!==1||elements[0].localName!==section.replace('_html',''))throw new Error('Missing protected site landmark.');
  }
  return result;
}

/** Exact approved package CSS from authenticated frozen resolver. No arbitrary
 * runtime style URLs/imports in this bounded gate; asset-aware themes follow later. */
export async function verifiedStylesheet(value:SiteEditorContext['stylesheet']):Promise<string> {
  if(!value||typeof value.path!=='string'||value.path!=='/assets/theme-'+value.sha256+'.css'||
    typeof value.bytes!=='string'||new TextEncoder().encode(value.bytes).length>262144||
    typeof value.sha256!=='string'||!/^[0-9a-f]{64}$/.test(value.sha256)||/url\s*\(|@import|<\/style|\\/i.test(value.bytes))throw new Error('Unsupported stylesheet.');
  const bytes=new TextEncoder().encode(value.bytes);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');
  if(digest!==value.sha256)throw new Error('Approved stylesheet hash mismatch.');
  return value.bytes;
}

export function protectedContext(value:SiteEditorContext|undefined):{sections:Record<Section,React.ReactNode[]>;issue:null}|{sections:null;issue:string|null} {
  if(!value)return {sections:null,issue:null};
  try {
    if(value.version!==1||typeof value.theme_id!=='string'||typeof value.theme_version!=='string'||!value.theme_id||!value.theme_version)throw new Error('Invalid context version.');
    return {sections:Object.fromEntries(sections.map(section=>[section,reconstruct(value[section],section)])) as Record<Section,React.ReactNode[]>,issue:null};
  }catch{return {sections:null,issue:'Saved layout context could not be displayed safely. The editable body is preserved; use the authorized saved-revision preview to inspect the complete page.'};}
}

/** Separate trusted block stylesheet, frozen independently of theme CSS.
 * Compare exact bundled version bytes and content-addressed digest. */
export async function verifiedCoreBlockStylesheet(key:'gallery'|'heading-design'|'paragraph-design',value:unknown,bundled:string):Promise<boolean>{
  if(typeof value!=='object'||!value)return false;
  const record=value as Record<string,unknown>;
  if(Object.keys(record).length!==4||record.version!==1||record.bytes!==bundled||typeof record.sha256!=='string'||!/^[0-9a-f]{64}$/.test(record.sha256)||record.path!=='/assets/kern-'+key+'-'+record.sha256+'.css')return false;
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(bundled)))).map(n=>n.toString(16).padStart(2,'0')).join('');
  return digest===record.sha256;
}

export const verifiedGalleryStylesheet=(value:unknown,bundled:string)=>verifiedCoreBlockStylesheet('gallery',value,bundled);
