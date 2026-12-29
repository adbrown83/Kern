export type HeadingStyleTokens={version:1;palette:{slug:'text'|'background';name:string;color:string}[];spacing:{slug:string;name:string;size:string}[]};
export const headingDesignKeys=['textColor','backgroundColor','style'];
export const physicalSides=['top','right','bottom','left'] as const;
export type SpacingSides=Partial<Record<typeof physicalSides[number],string>>;
export type HeadingSpacing=Partial<Record<'margin'|'padding',SpacingSides>>;
export const spacingToken=(v:unknown):v is string=>typeof v==='string'&&(v==='0'||/^var:preset\|spacing\|[1-4]$/.test(v));
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const colorSlug=(v:unknown)=>v==='text'||v==='background';
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const name=(v:unknown)=>typeof v==='string'&&v.trim()!==''&&v.length<=100&&!/[\p{Cc}\p{Cf}]/u.test(v);
export const hasHeadingDesign=(attrs:Record<string,unknown>)=>headingDesignKeys.some(k=>attrs[k]!==undefined);
export function validHeadingDesign(attrs:Record<string,unknown>):boolean{
 for(const key of ['textColor','backgroundColor'])if(attrs[key]!==undefined&&!colorSlug(attrs[key]))return false;
 if(attrs.style===undefined)return true;
 if(!object(attrs.style)||!exact(attrs.style,['spacing'])||!object(attrs.style.spacing))return false;
 const spacing=attrs.style.spacing;
 return Object.keys(spacing).length>0&&Object.entries(spacing).every(([kind,sides])=>
  (kind==='margin'||kind==='padding')&&object(sides)&&Object.keys(sides).length>0&&Object.entries(sides).every(([side,value])=>physicalSides.includes(side as typeof physicalSides[number])&&spacingToken(value)));
}
/** The exact token values must also occur in the generated immutable theme CSS
 * suffix. A different theme/digest must not retain previous swatch values. */
export function verifiedHeadingStyleTokens(input:unknown,css:string):HeadingStyleTokens|null{
 if(!object(input)||!exact(input,['version','palette','spacing'])||input.version!==1||!Array.isArray(input.palette)||!Array.isArray(input.spacing)||input.palette.length!==2||input.spacing.length!==4)return null;
 const palette=input.palette,spacing=input.spacing;
 if(!palette.every(v=>object(v)&&exact(v,['slug','name','color'])&&colorSlug(v.slug)&&name(v.name)&&typeof v.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(v.color))||new Set(palette.map(v=>v.slug)).size!==2)return null;
 if(!spacing.every(v=>object(v)&&exact(v,['slug','name','size'])&&/^[1-4]$/.test(String(v.slug))&&typeof v.slug==='string'&&name(v.name)&&typeof v.size==='string'&&/^(?:0\.[0-9]{1,2}|[1-4](?:\.[0-9]{1,2})?|0)rem$/.test(v.size))||new Set(spacing.map(v=>v.slug)).size!==4)return null;
 const finalCss=css.slice(css.lastIndexOf('.kern-content {'));
 if(!palette.every(v=>finalCss.includes('--kern-color-'+v.slug+':'+v.color+';'))||!spacing.every(v=>finalCss.includes('--kern-space-'+v.slug+':'+v.size+';')))return null;
 return input as HeadingStyleTokens;
}
