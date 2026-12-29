import React from 'react';
import type {ContentTypeDescriptor,FieldErrors} from './content';
import type {SeoValues,TypedFields} from './state.mjs';

const fieldsLabels:Record<string,string>={summary:'Summary',role:'Role',published_on:'Published on'};
function ErrorText({id,error}:{id:string;error?:string}) {
  return error?<p className="kern-field-error" id={id}>{error}</p>:null;
}

type Props={descriptor:ContentTypeDescriptor;title:string;path:string;fields:TypedFields;
  onTitle:(value:string)=>void;onPath:(value:string)=>void;onField:(name:string,value:string)=>void;
  errors:FieldErrors;readOnly:boolean;pathReadOnly?:boolean;idPrefix?:string};
export function ContentFields({
  descriptor,title,path,fields,onTitle,onPath,onField,errors,readOnly,pathReadOnly,idPrefix='kern-content'
}:Props) {
  function common(key:string) {
    const error=errors[key];
    return {'aria-invalid':!!error,'aria-describedby':error?idPrefix+'-'+key+'-error':undefined,readOnly};
  }
  return <div className="kern-content-fields">
    <div className="kern-field">
      <label htmlFor={idPrefix+'-title'}>Title</label>
      <input id={idPrefix+'-title'} name="title" value={title} required onChange={e=>onTitle(e.currentTarget.value)}
        {...common('title')}/>
      <ErrorText id={idPrefix+'-title-error'} error={errors.title}/>
    </div>
    <div className="kern-field">
      <label htmlFor={idPrefix+'-path'}>Path</label>
      <input id={idPrefix+'-path'} name="path" autoCapitalize="none" spellCheck={false}
        autoComplete="off" value={path} required onChange={e=>onPath(e.currentTarget.value)}
        {...common('path')} readOnly={readOnly||pathReadOnly} aria-describedby={idPrefix+'-path-hint'+(errors.path?' '+idPrefix+'-path-error':'')}/>
      <p className="kern-field-hint" id={idPrefix+'-path-hint'}>{pathReadOnly?'This reserved path cannot be changed.':'The public URL path. It takes effect only when the saved revision is published.'}</p>
      <ErrorText id={idPrefix+'-path-error'} error={errors.path}/>
    </div>
    {descriptor.fields.map(field=>{
      const id=idPrefix+'-fields.'+field.name;
      const props={id,name:'fields.'+field.name,required:field.required,maxLength:field.max_length,
        value:fields[field.name]??'',...common('fields.'+field.name)};
      return <div className="kern-field" key={field.name}>
        <label htmlFor={id}>{fieldsLabels[field.name]??field.name}{!field.required?' (optional)':''}</label>
        {field.type==='date'?<input type="date" {...props} onChange={e=>onField(field.name,e.currentTarget.value)}/>:
          field.name==='summary'?<textarea rows={3} {...props} onChange={e=>onField(field.name,e.currentTarget.value)}/>:
            <input type="text" {...props} onChange={e=>onField(field.name,e.currentTarget.value)}/>}
        <ErrorText id={id+'-error'} error={errors['fields.'+field.name]}/>
      </div>;
    })}
  </div>;
}
export function SeoFields({seo,onChange,errors,readOnly}:{seo:SeoValues;onChange:(key:keyof SeoValues,value:string|boolean)=>void;errors:FieldErrors;readOnly:boolean}){
  const settingsError=Object.keys(errors).some(k=>k.startsWith('seo.'));
  function textProps(key:'title'|'description'|'canonical_path') {
    return {id:'kern-seo-'+key,name:'seo.'+key,value:seo[key],readOnly,
      'aria-invalid':!!errors['seo.'+key],'aria-describedby':errors['seo.'+key]?'kern-seo-'+key+'-error':undefined};
  }
  return <details className="kern-seo" open={settingsError||undefined}>
    <summary>Search and indexing settings</summary>
    <p className="kern-field-hint">Optional overrides for this saved revision. Leave them empty to use the site defaults.</p>
    <div className="kern-field">
      <label htmlFor="kern-seo-title">SEO title</label>
      <input {...textProps('title')} onChange={e=>onChange('title',e.currentTarget.value)}/>
      <ErrorText id="kern-seo-title-error" error={errors['seo.title']}/>
    </div>
    <div className="kern-field">
      <label htmlFor="kern-seo-description">Meta description</label>
      <textarea rows={3} {...textProps('description')} onChange={e=>onChange('description',e.currentTarget.value)}/>
      <ErrorText id="kern-seo-description-error" error={errors['seo.description']}/>
    </div>
    <div className="kern-field">
      <label htmlFor="kern-seo-canonical_path">Canonical path</label>
      <input {...textProps('canonical_path')} placeholder="/example" autoCapitalize="none" spellCheck={false}
        onChange={e=>onChange('canonical_path',e.currentTarget.value)}/>
      <p className="kern-field-hint">Optional local path for the preferred URL. Leave blank to use this item's published path.</p>
      <ErrorText id="kern-seo-canonical_path-error" error={errors['seo.canonical_path']}/>
    </div>
    <div className="kern-field kern-checkbox-field">
      <input id="kern-seo-noindex" name="seo.noindex" type="checkbox" checked={seo.noindex}
        disabled={readOnly} aria-describedby="kern-seo-noindex-hint"
        onChange={e=>onChange('noindex',e.currentTarget.checked)}/>
      <label htmlFor="kern-seo-noindex">Exclude from search indexing (noindex)</label>
      <p id="kern-seo-noindex-hint" className="kern-field-hint">This is not an access restriction. Published content remains public.</p>
      <ErrorText id="kern-seo-noindex-error" error={errors['seo.noindex']}/>
    </div>
  </details>;
}
