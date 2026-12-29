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
    (decorative?value==='':/[^\s\p{Z}\p{Cf}]/u.test(value));
}
export const imageAttributeKeys=new Set(['url','alt','caption','sizeSlug','linkDestination','id','isDecorative','blob']);
export function allowedImageURL(value:unknown,managed:boolean):boolean{
  return value===undefined||value===''||value===legacyFixture||managed&&isManagedImagePath(value);
}
