'use strict';
// Shared disposable synthetic fixture adapter for actual native tests only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function loopback(value){const u=new URL(value);assert.ok(['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&['http:','https:'].includes(u.protocol)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);return u.origin}
const editorOrigin=loopback(process.env.QUILL_EDITOR_ORIGIN||'http://127.0.0.1:5189'),publicOrigin=loopback(process.env.QUILL_PUBLIC_ORIGIN||'http://127.0.0.1:5190');
const fixture=process.env.QUILL_PRESS_GALLERY_FIXTURE;assert.ok(fixture,'Provide disposable exact paired Press Gallery fixture directory');
const read=name=>fs.readFileSync(path.join(fixture,name),'utf8'),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const body=read('body.html'),context=JSON.parse(read('context.json')),publicHtml=read('public.html'),map=JSON.parse(read('media.json'));
const limits={max_upload_bytes:8388608,max_dimension:4096,max_pixels:16777216};
const sourceById=new Map(Object.entries(map).filter(([src])=>{const a=src.split('/');return a.length===4&&a[2]===a[3].split('.')[0]}).map(([src,m])=>[m.id,{id:m.id,title:m.id===42?'Kernel sample':'Wide sample',default_alt:m.id===42?'A simple yellow kernel illustration':'Synthetic wide landscape',mime:m.mime,width:m.width,height:m.height,src,original_sha256:m.original_sha256,renditions:m.renditions.filter(r=>r.path!==src).map(({path,width,height,mime,sha256})=>({path,width,height,mime,sha256})),retired:false,created_at:'2026-12-29T00:00:00Z'}]));
assert.ok(sourceById.has(42)&&sourceById.has(77));
const wide=sourceById.get(77),thirdRendition=wide.renditions.find(r=>r.width===320);assert.ok(thirdRendition);
const third={id:88,title:'Third sample',default_alt:'Synthetic third asset',mime:thirdRendition.mime,width:thirdRendition.width,height:thirdRendition.height,src:'/media/'+thirdRendition.sha256+'/'+thirdRendition.sha256+'.png',original_sha256:thirdRendition.sha256,renditions:[],retired:false,created_at:'2026-12-29T00:00:00Z'};
sourceById.set(third.id,third);
async function routeMedia(page,ctx){
 await page.route(editorOrigin+'/api/v1/media**',r=>{const u=new URL(r.request().url()),m=u.pathname.match(/\/(\d+)$/);if(m){const item=sourceById.get(Number(m[1]));assert.ok(item);return r.fulfill({json:item})}if(u.pathname.endsWith('/limits'))return r.fulfill({json:limits});return r.fulfill({json:{limits,items:[...sourceById.values()],pagination:{page:1,per_page:25,total:3,last_page:1},capabilities:{can_upload:true,can_retire:true}}})});
 await page.route(editorOrigin+'/media/**',async r=>{
  const requested=new URL(r.request().url()).pathname,originPath=requested===third.src?thirdRendition.path:requested;assert.ok(map[originPath],originPath);
  const response=await ctx.request.get(publicOrigin+originPath);assert.equal(response.status(),200);
  const bytes=await response.body();assert.equal(hash(bytes),requested.split('/').pop().split('.')[0]);await r.fulfill({body:bytes,contentType:response.headers()['content-type']});
 });
}
module.exports={editorOrigin,publicOrigin,body,context,publicHtml,map,sourceById,routeMedia,hash};
