import React,{useState,useRef} from 'react';
import {ColorPalette} from '@wordpress/components';
import {__experimentalSpacingSizesControl as SpacingSizesControl,store as blockEditorStore} from '@wordpress/block-editor';
import {useSelect,useDispatch} from '@wordpress/data';
import {physicalSides,spacingToken,validHeadingDesign,type HeadingStyleTokens,type HeadingSpacing} from './headingDesignContract';

export function HeadingDesignControls({tokens,clientId,settings,blockLabel='Heading'}:{tokens:HeadingStyleTokens|null;clientId:string;settings:React.ReactNode;blockLabel?:'Heading'|'Paragraph'}){
 const [tab,setTab]=useState<'settings'|'styles'>('settings');
 const regularTab=useRef<HTMLButtonElement>(null),stylesTab=useRef<HTMLButtonElement>(null);
 const attrs=useSelect(select=>select(blockEditorStore).getBlockAttributes(clientId)??{},[clientId]) as Record<string,unknown>;
 const {updateBlockAttributes}=useDispatch(blockEditorStore);
 const spacing=(attrs.style as {spacing?:HeadingSpacing}|undefined)?.spacing??{};
 const changeSpacing=(kind:'margin'|'padding',next:Record<string,unknown>)=>{
  if(!validHeadingDesign(attrs)||Object.entries(next).some(([side,v])=>v!==undefined&&(!physicalSides.includes(side as typeof physicalSides[number])||!spacingToken(v))))return;
  const cleaned=Object.fromEntries(physicalSides.filter(k=>spacingToken(next[k])).map(k=>[k,next[k]]));
  const result={...spacing};if(Object.keys(cleaned).length)result[kind]=cleaned;else delete result[kind];
  updateBlockAttributes(clientId,{style:Object.keys(result).length?{spacing:result}:undefined});
 };
 const choose=(next:'settings'|'styles',focus=false)=>{setTab(next);if(focus)(next==='settings'?regularTab:stylesTab).current?.focus()};
 const color=(key:'textColor'|'backgroundColor',value?:string,slug?:string)=>{
  if(value===undefined)updateBlockAttributes(clientId,{[key]:undefined});
  else if(tokens?.palette.some(p=>p.slug===slug&&p.color===value))updateBlockAttributes(clientId,{[key]:slug});
 };
 return <>
  <div className="kern-heading-style-tabs" role="tablist" aria-label={blockLabel+" controls"} onKeyDown={e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();choose(e.key==='Home'?'settings':e.key==='End'?'styles':tab==='settings'?'styles':'settings',true);
  }}>
   <button ref={regularTab} type="button" role="tab" id="kern-heading-settings-tab" aria-selected={tab==='settings'} aria-controls="kern-heading-settings-panel" tabIndex={tab==='settings'?0:-1} onClick={()=>choose('settings')}>Settings</button>
   <button ref={stylesTab} type="button" role="tab" id="kern-heading-styles-tab" aria-selected={tab==='styles'} aria-controls="kern-heading-styles-panel" tabIndex={tab==='styles'?0:-1} onClick={()=>choose('styles')}>Styles</button>
  </div>
  <div role="tabpanel" id="kern-heading-settings-panel" aria-labelledby="kern-heading-settings-tab" hidden={tab!=='settings'}>{settings}</div>
  <div role="tabpanel" id="kern-heading-styles-panel" aria-labelledby="kern-heading-styles-tab" hidden={tab!=='styles'}>
   {!tokens?<p>Style overrides require a verified theme context. Retry site context to access the approved theme presets.</p>:!validHeadingDesign(attrs)?<p>Undo unsupported style changes before editing design presets.</p>:<>
    <p>Overrides affect only this {blockLabel.toLowerCase()}. Use Reset to inherit theme styles; None is an explicit zero spacing value.</p>
    {(['textColor','backgroundColor'] as const).map(key=><fieldset key={key}><legend>{key==='textColor'?'Text color':'Background color'}</legend>
      {attrs[key]===undefined&&<small>Inherits theme</small>}
      <ColorPalette colors={tokens.palette} value={tokens.palette.find(p=>p.slug===attrs[key])?.color} selectedSlug={typeof attrs[key]==='string'?attrs[key]:undefined} onChange={(value,_i,slug)=>color(key,value,slug)} disableCustomColors clearable/>
    </fieldset>)}
    {(['margin','padding'] as const).map(kind=><div key={kind} className="kern-heading-spacing">
      {!spacing[kind]&&<small>{kind==='margin'?'Margin':'Padding'} inherits theme</small>}
      <SpacingSizesControl label={kind==='margin'?'Margin':'Padding'} values={spacing[kind]} onChange={values=>changeSpacing(kind,values)} minimumCustomValue={0}/>
      <button type="button" onClick={()=>changeSpacing(kind,{})}>Reset {kind}</button>
    </div>)}
    <button type="button" onClick={()=>updateBlockAttributes(clientId,{textColor:undefined,backgroundColor:undefined,style:undefined})}>Reset style overrides</button>
   </>}
  </div>
 </>;
}
