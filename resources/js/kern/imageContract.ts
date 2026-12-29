// Only primary immutable references are canonical; derivatives are generated
// by the renderer, never stored as an arbitrary editor URL.
export const legacyFixture='/fixtures/kern-sample.png';
export function isManagedImagePath(value:unknown):value is string{
  if(typeof value!=='string')return false;
  const parts=value.match(/^\/media\/([a-f0-9]{64})\/([a-f0-9]{64})\.(png|jpg|webp)$/);
  return !!parts&&parts[1]===parts[2];
}
export function validImageAlt(value:unknown,decorative:boolean):boolean{
  return typeof value==='string'&&new TextEncoder().encode(value).length<=500&&!/[\x00-\x1f\x7f]/.test(value)&&
    (decorative?value==='':value===''||/[^\s\p{Z}\p{Cf}]/u.test(value));
}
// An explicit empty description is valid but distinct from intentional
// decoration. Do not invent alt text or silently set the decorative flag.
export function missingManagedImageAlt(attrs:Record<string,unknown>):boolean{
  return isManagedImagePath(attrs.url)&&Number.isSafeInteger(attrs.id)&&Number(attrs.id)>0&&attrs.alt===''&&attrs.isDecorative!==true;
}
export const imageAttributeKeys=new Set(['url','alt','caption','sizeSlug','linkDestination','id','isDecorative','blob','width','height','aspectRatio','scale','focalPoint']);
export function allowedImageURL(value:unknown,managed:boolean):boolean{
  return value===undefined||value===''||value===legacyFixture||managed&&isManagedImagePath(value);
}

// This is the finite native stock Image presentation contract, not a CSS parser.
export const managedImageRatios = [
  {name:'Square (1:1)',slug:'square',ratio:'1'},
  {name:'Standard (4:3)',slug:'four-three',ratio:'4/3'},
  {name:'Classic (3:2)',slug:'three-two',ratio:'3/2'},
  {name:'Wide (16:9)',slug:'wide',ratio:'16/9'},
  {name:'Portrait (2:3)',slug:'two-three',ratio:'2/3'},
  {name:'Portrait (3:4)',slug:'three-four',ratio:'3/4'},
  {name:'Tall (9:16)',slug:'tall',ratio:'9/16'},
];
export const imagePresentationKeys=['width','height','aspectRatio','scale','focalPoint'] as const;
const aspectRatios=new Set(['auto',...managedImageRatios.map(r=>r.ratio)]);
export function validImagePresentation(attrs:Record<string,unknown>):boolean{
  const dimension=(v:unknown)=>v===undefined||v==='auto'||(typeof v==='string'&&/^[1-9][0-9]{0,3}px$/.test(v)&&parseInt(v,10)<=4096);
  const focal=attrs.focalPoint;
  const coordinate=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
  return dimension(attrs.width)&&dimension(attrs.height)&&
    (attrs.aspectRatio===undefined||(typeof attrs.aspectRatio==='string'&&aspectRatios.has(attrs.aspectRatio)))&&
    (attrs.scale===undefined||attrs.scale==='cover'||attrs.scale==='contain')&&
    (focal===undefined||(typeof focal==='object'&&focal!==null&&Object.keys(focal).length===2&&
      Object.hasOwn(focal,'x')&&Object.hasOwn(focal,'y')&&coordinate((focal as Record<string,unknown>).x)&&coordinate((focal as Record<string,unknown>).y)));
}
export function validImageCaption(value:unknown,decorative=false):boolean{
  const html=typeof value==='string'?value:value==null?'':typeof value==='object'&&typeof (value as {toHTMLString?:unknown}).toHTMLString==='function'?(value as {toHTMLString:()=>string}).toHTMLString():null;
  if(html===null||new TextEncoder().encode(html).length>2000)return false;
  if(html==='')return true;
  if(decorative||html.replace(/<\/?(?:strong|em|s|code|sub|sup)>|<br\s*\/?>/gi,'').includes('<'))return false;
  return /[^\s\p{Z}\p{Cf}]/u.test(new DOMParser().parseFromString(html,'text/html').body.textContent??'');
}
