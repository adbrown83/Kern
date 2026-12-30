import React, {createContext, useContext} from 'react';
import {registerBlockType} from '@wordpress/blocks';
import {useBlockProps} from '@wordpress/block-editor';

export type EditorMode = 'content' | 'template' | 'part';
export type LayoutContract = {
  headingDesign?:boolean;
  paragraphDesign?:boolean;
  mode?: EditorMode;
  managedMedia?: boolean;
  layoutFields?: readonly string[];
  layoutParts?: readonly string[];
  layoutEntryId?: string;
};
export const layoutBlockTypes=['kern/content','kern/title','kern/field','kern/part','kern/navigation'] as const;
const templateBlocks=layoutBlockTypes.filter(name=>name!=='kern/navigation');
export function permittedLayoutBlocks(contract:LayoutContract): string[] {
  return contract.mode==='template' ? [...templateBlocks] : contract.mode==='part' ? ['kern/part',...(contract.layoutEntryId==='header'?['kern/navigation']:[])] : [];
}
export const LayoutContractContext=createContext<LayoutContract>({mode:'content'});
const titles:Record<typeof layoutBlockTypes[number],string>={
  'kern/content':'Content slot', 'kern/title':'Content title', 'kern/field':'Typed field',
  'kern/part':'Template part', 'kern/navigation':'Site navigation',
};

export function registerLayoutBlocks() {
  for(const name of layoutBlockTypes) {
    const key=name==='kern/field'?'key':name==='kern/part'?'id':null;
    registerBlockType(name,{
      apiVersion:3,
      title:titles[name],
      category:'design',
      icon:'layout',
      attributes:key ? {[key]:{type:'string'}} : {},
      supports:{html:false,customClassName:false,anchor:false,align:false,reusable:false},
      edit:({attributes,setAttributes,isSelected})=>{
        const contract=useContext(LayoutContractContext);
        const props=useBlockProps({className:'kern-layout-slot','data-kern-slot':name});
        const options=key==='key'?contract.layoutFields??[]:(contract.layoutParts??[]).filter(id=>contract.mode!=='part'||(id!==contract.layoutEntryId&&id!=='header'&&id!=='footer'));
        return <div {...props}>
          <strong>{titles[name]}</strong>
          {key ? <>
            <span>{typeof attributes[key]==='string'?attributes[key]:'Choose a binding'}</span>
            {isSelected&&<label>{key==='key'?'Field key':'Part ID'}
              <select aria-label={key==='key'?'Field key':'Part ID'} value={String(attributes[key]??'')} onChange={e=>setAttributes({[key]:e.target.value||undefined})}>
                <option value="">Select…</option>{options.map(v=><option value={v} key={v}>{v}</option>)}
              </select></label>}
          </> : <span>{name==='kern/content'?'The content body is inserted here.':name==='kern/title'?'Bound to the selected content title.':'Resolved from the selected published menu.'}</span>}
          <small>Layout binding · content is not edited here</small>
        </div>;
      },
      save:()=>null,
    });
  }
}
