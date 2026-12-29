// Studio list navigation. Serialize only allowlisted query parameters; no draft data.
const validType=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(v);
const SORTS=['updated_at','title','path'];
const SIZES=[10,25,50,100];
const enumValue=(v,values,fallback)=>values.includes(v)?v:fallback;
const positive=v=>/^\d+$/.test(v??'')&&Number(v)>0&&Number(v)<=1000000?Number(v):1;
export function parseDirectoryQuery(search='',registeredTypes){
  const raw=new URLSearchParams(search),sort=enumValue(raw.get('sort'),SORTS,'updated_at');
  const size=Number(raw.get('per_page'));
  const type=raw.get('type');
  const fallback=registeredTypes?.includes('page')?'page':registeredTypes?.[0]??'page';
  const known=validType(type)&&(!registeredTypes||registeredTypes.includes(type));
  return {
    type:known?type:fallback,status:enumValue(raw.get('status'),['active','archived'],'active'),
    publication:enumValue(raw.get('publication'),['draft','live','changed'],''),
    q:Array.from(raw.get('q')??'').slice(0,120).join(''),sort,
    direction:enumValue(raw.get('direction'),['asc','desc'],sort==='updated_at'?'desc':'asc'),
    page:positive(raw.get('page')),per_page:SIZES.includes(size)?size:25,
  };
}
export function directorySearch(query){
  const keys=['type','status','publication','q','sort','direction','page','per_page'];
  return new URLSearchParams(keys.filter(k=>query[k]!=='').map(k=>[k,String(query[k])])).toString();
}
export function directoryHref(query){return '/admin?'+directorySearch(query);}
export function validatedReturn(raw,type){
  if(typeof raw!=='string'||!(raw==='/admin'||raw.startsWith('/admin?')))return directoryHref(parseDirectoryQuery('type='+encodeURIComponent(type)));
  const q=parseDirectoryQuery(raw.slice('/admin'.length));
  return q.type===type?directoryHref(q):directoryHref(parseDirectoryQuery('type='+encodeURIComponent(type)));
}
export function directoryScopeKey(query){
  // Hash URL scope, not search text in durable client storage. Only a scroll number is stored.
  return Array.from(directorySearch(query)).reduce((h,c)=>Math.imul(h^c.charCodeAt(0),16777619)>>>0,2166136261).toString(16);
}
