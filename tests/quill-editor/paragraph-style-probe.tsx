/** Disposable native control investigation only: no product runtime change. */
import React,{useState} from 'react';
import {BlockCanvas,BlockEditorProvider,BlockList,__experimentalSpacingSizesControl as SpacingSizesControl,store as blockEditorStore} from '@wordpress/block-editor';
import {ColorPalette,SlotFillProvider} from '@wordpress/components';
import {useSelect,useDispatch} from '@wordpress/data';
import {createBlock,serialize} from '@wordpress/blocks';
import {initialize} from '../../resources/js/kern/fixture';
initialize();
const palette=[{slug:'text',name:'Text',color:'#1b2520'},{slug:'background',name:'Background',color:'#ffffff'}];
const spacing=[{slug:'1',name:'Small',size:'0.5rem'},{slug:'2',name:'Medium',size:'1rem'},{slug:'3',name:'Large',size:'1.5rem'},{slug:'4',name:'Extra large',size:'2rem'}];
const token=(s:unknown)=>typeof s==='string'&&(s==='0'||/^var:preset\|spacing\|[1-4]$/.test(s));
const sides=['top','right','bottom','left'] as const;
const settings={allowedBlockTypes:['core/paragraph'],disableCustomColors:true,disableCustomSpacingSizes:true,disableCustomGradients:true,disableCustomFontSizes:true,
 __experimentalFeatures:{color:{palette:{theme:palette},defaultPalette:false,custom:false},spacing:{spacingSizes:{theme:spacing},defaultSpacingSizes:false,units:['rem'],padding:true,margin:true}}};
const css='.kern-content{--wp--preset--spacing--1:.5rem;--wp--preset--spacing--2:1rem;--wp--preset--spacing--3:1.5rem;--wp--preset--spacing--4:2rem;color:#1b2520;background:#fff;max-width:44rem;margin:auto;padding:1rem}.kern-content p{margin:1rem 0}.kern-content .has-background-color.has-text-color{color:#fff}.kern-content .has-text-color:not(.has-background-color){color:#1b2520}.kern-content .has-text-background-color.has-background{background-color:#1b2520}.kern-content .has-background-background-color.has-background{background-color:#fff}';
function Controls(){
 const selected=useSelect(select=>{const st=select(blockEditorStore),id=st.getSelectedBlockClientId();return id&&st.getBlockName(id)==='core/paragraph'?{id,attrs:st.getBlockAttributes(id)}:null},[]);
 const {updateBlockAttributes}=useDispatch(blockEditorStore);const [latest,setLatest]=useState('');
 if(!selected?.attrs)return <p>Select native paragraph.</p>;
 const attrs=selected.attrs as Record<string,any>;const style=attrs.style??{};
 function color(key:'textColor'|'backgroundColor',value?:string,slug?:string){
  if(value===undefined)updateBlockAttributes(selected!.id,{[key]:undefined});
  else if(palette.some(p=>p.slug===slug&&p.color===value))updateBlockAttributes(selected!.id,{[key]:slug});
  setLatest(JSON.stringify({key,value,slug}));
 }
 function changeSpacing(prop:'margin'|'padding',next:Record<string,unknown>){
  setLatest(JSON.stringify({prop,next}));const normalized=Object.fromEntries(sides.filter(k=>token(next[k])).map(k=>[k,next[k]]));
  const result={...(style.spacing??{})};if(Object.keys(normalized).length)result[prop]=normalized;else delete result[prop];
  updateBlockAttributes(selected!.id,{style:Object.keys(result).length?{spacing:result}:undefined});
 }
 return <section key={selected.id} aria-label="Native style probe controls">
  <fieldset><legend>Text color</legend><ColorPalette colors={palette} value={palette.find(p=>p.slug===attrs.textColor)?.color} selectedSlug={attrs.textColor} onChange={(v,_i,s)=>color('textColor',v,s)} disableCustomColors clearable/></fieldset>
  <fieldset><legend>Background color</legend><ColorPalette colors={palette} value={palette.find(p=>p.slug===attrs.backgroundColor)?.color} selectedSlug={attrs.backgroundColor} onChange={(v,_i,s)=>color('backgroundColor',v,s)} disableCustomColors clearable/></fieldset>
  <SpacingSizesControl label="Margin" values={style.spacing?.margin} onChange={v=>changeSpacing('margin',v)} minimumCustomValue={0}/>
  <button type="button" onClick={()=>changeSpacing('margin',{})}>Reset margin</button>
  <SpacingSizesControl label="Padding" values={style.spacing?.padding} onChange={v=>changeSpacing('padding',v)} minimumCustomValue={0}/>
  <button type="button" onClick={()=>changeSpacing('padding',{})}>Reset padding</button>
  <button type="button" onClick={()=>updateBlockAttributes(selected.id,{textColor:undefined,backgroundColor:undefined,style:undefined})}>Reset style overrides</button>
  <pre id="style-event">{latest}</pre>
 </section>
}
export function ParagraphStyleProbe(){const [blocks,setBlocks]=useState(()=>[createBlock('core/paragraph',{content:'First paragraph'}),createBlock('core/paragraph',{content:'Second paragraph'})]);return <div className="test-shell"><SlotFillProvider><BlockEditorProvider value={blocks} settings={settings} onInput={setBlocks} onChange={setBlocks}><Controls/><BlockCanvas height="500px" styles={[{css}]}><main className="kern-content"><BlockList/></main></BlockCanvas></BlockEditorProvider></SlotFillProvider><textarea id="style-canonical" readOnly value={serialize(blocks)} rows={12}/></div>}
