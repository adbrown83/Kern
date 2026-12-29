import test from 'node:test';
import assert from 'node:assert/strict';
import {initEditor,isDirty,canSave,canPreview,canPublish,captureSave,capturePublish,reducer} from './state.mjs';
const original={id:'page',title:'Example',slug:'fixture',draft:{id:'r1',body:'<!-- wp:paragraph --><p>A</p><!-- /wp:paragraph -->',contract_version:1},published_revision_id:null};
const ready=()=>reducer(initEditor(original),{type:'editor_ready'});
const edit=(s,body)=>reducer(s,{type:'edit_body',body});
const save=(s,token)=>reducer(s,{type:'save_start',snapshot:captureSave(s,token)});
const saved=(s,token,id='r2')=>reducer(s,{type:'save_ok',token,page:{...original,title:s.save.title,draft:{id,body:s.save.body,contract_version:1}}});
test('capabilities and ready gate actual editor; invalid blocks block all mutation',()=>{
 const s=ready(); assert.equal(isDirty(s),false); assert.equal(canSave(s,true),false);
 assert.equal(canPublish(initEditor(original),true),false);
 assert.equal(canPublish(s,false),false);
 const dirty=edit(s,'new'); assert.equal(canSave(dirty,true),true); assert.equal(canSave(dirty,false),false);
 assert.equal(canPreview(dirty),false); assert.equal(canPublish(dirty,true),false);
 const invalid=reducer(dirty,{type:'editor_invalid',invalid:true});
 assert.equal(canSave(invalid,true),false); assert.equal(canPreview(invalid),false); assert.equal(canPublish(invalid,true),false);
});
test('save success uses exact revision and ignores stale response; newer edits stay dirty',()=>{
 let s=save(edit(ready(),'saved body'),'a');
 s=edit(s,'newer local body'); const stale=reducer(s,{type:'save_ok',token:'old',page:original}); assert.equal(stale,s);
 s=saved(s,'a'); assert.equal(s.page.draft.id,'r2'); assert.equal(s.page.draft.body,'saved body');
 assert.equal(s.workingBody,'newer local body'); assert.equal(isDirty(s),true); assert.equal(canPublish(s,true),false);
});
test('conflict retains local title/body; save is blocked until an explicit reopen',()=>{
 let s=save(edit(ready(),'local revision'),'a');
 s=reducer(s,{type:'save_failed',token:'a',conflict:true,message:'New revision on server'});
 assert.equal(s.workingBody,'local revision'); assert.equal(s.page.draft.id,'r1');
 assert.equal(canSave(s,true),false); assert.equal(canPublish(s,true),false);
});
test('failed save can be retried; changed/corrupted response is a conflict',()=>{
 let s=save(edit(ready(),'local'),'a');
 s=reducer(s,{type:'save_failed',token:'a',conflict:false,message:'Network'});
 assert.equal(canSave(s,true),true); assert.equal(s.workingBody,'local');
 s=save(s,'b'); s=reducer(s,{type:'save_ok',token:'b',page:{...original,draft:{id:'r2',body:'not local',contract_version:1}}});
 assert.equal(s.save.kind,'conflict'); assert.equal(s.workingBody,'local');
});
test('queued and building are not live; activation needs exact revision and release',()=>{
 let s=ready(); s=reducer(s,{type:'publish_start',snapshot:capturePublish(s,'p')});
 s=reducer(s,{type:'publish_status',token:'p',revisionId:'r1',requestId:'j1',status:'queued'});
 assert.equal(s.page.published_revision_id,null); assert.equal(canPublish(s,true),false);
 assert.equal(reducer(s,{type:'publish_status',token:'p',revisionId:'wrong',requestId:'j1',status:'active',activeReleaseId:'x',publishedRevisionId:'wrong'}),s);
 s=reducer(s,{type:'publish_status',token:'p',revisionId:'r1',requestId:'j1',status:'active',activeReleaseId:'rel1',publishedRevisionId:'r1'});
 assert.equal(s.page.published_revision_id,'r1'); assert.equal(s.publication.kind,'active'); assert.equal(canPublish(s,true),false);
});
test('publication failure or ambiguity never changes previous published pointer',()=>{
 let s=ready(); s={...s,page:{...s.page,published_revision_id:'old'}};
 s=reducer(s,{type:'publish_start',snapshot:capturePublish(s,'p')});
 const failed=reducer(s,{type:'publish_status',token:'p',revisionId:'r1',requestId:'j1',status:'failed'});
 assert.equal(failed.page.published_revision_id,'old'); assert.equal(canPublish(failed,true),true);
 const unknown=reducer(s,{type:'publish_unknown',token:'p',message:'Lost connection'});
 assert.equal(unknown.page.published_revision_id,'old'); assert.equal(canPublish(unknown,true),false);
 const incomplete=reducer(s,{type:'publish_status',token:'p',revisionId:'r1',requestId:'j1',status:'active'});
 assert.equal(incomplete.publication.kind,'unknown'); assert.equal(incomplete.page.published_revision_id,'old');
});
test('pending request survives reload and can reconcile exact activation',()=>{
  let s=reducer(initEditor({...original,latest_publication:{request_id:'pending-token',revision_id:'r1',status:'pending',release_id:null}}),{type:'editor_ready'});
  assert.equal(s.publication.kind,'unknown');assert.equal(canPublish(s,true),false);
  s=reducer(s,{type:'publish_status',token:'pending-token',revisionId:'r1',requestId:'pending-token',status:'active',activeReleaseId:'live-release',publishedRevisionId:'r1'});
  assert.equal(s.page.published_revision_id,'r1');
  assert.equal(reducer(s,{type:'publish_unknown',token:'pending-token',message:'Late timeout'}),s);
});
test('superseded request requires refresh rather than duplicate retry',()=>{
  let s=ready();s=reducer(s,{type:'publish_start',snapshot:capturePublish(s,'p')});
  s=reducer(s,{type:'publish_status',token:'p',revisionId:'r1',requestId:'p',status:'stale'});
  assert.equal(canPublish(s,true),false);
});

const typed={...original,type:'service',path:'/services/example',fields:{summary:'Description'},seo:{},schema_version:1};
function readyTyped(){return reducer(initEditor(typed),{type:'editor_ready'});}
test('path, typed field and SEO values are revision-owned and gate publish',()=>{
  let s=readyTyped();
  s=reducer(s,{type:'edit_field',name:'summary',value:'Changed summary'});
  s=reducer(s,{type:'edit_path',path:'/services/new-example'});
  s=reducer(s,{type:'edit_seo',name:'noindex',value:true});
  assert.equal(isDirty(s),true);assert.equal(canSave(s,true),true);
  assert.equal(canPreview(s),false);assert.equal(canPublish(s,true),false);
  const snap=captureSave(s,'typed');
  assert.equal(snap.path,'/services/new-example');
  assert.deepEqual(snap.fields,{summary:'Changed summary'});
  assert.deepEqual(snap.seo,{title:'',description:'',canonical_path:'',noindex:true});
  s=reducer(s,{type:'save_start',snapshot:snap});
  s=reducer(s,{type:'save_ok',token:'typed',page:{...typed,path:snap.path,fields:snap.fields,seo:{noindex:true},draft:{...typed.draft,id:'r2'}}});
  assert.equal(isDirty(s),false);assert.equal(canPreview(s),true);
});
test('path/field/SEO save response mismatch cannot silently replace local data',()=>{
  let s=reducer(readyTyped(),{type:'edit_path',path:'/services/new'});
  s=reducer(s,{type:'save_start',snapshot:captureSave(s,'x')});
  s=reducer(s,{type:'save_ok',token:'x',page:{...typed,path:'/services/other',draft:{...typed.draft,id:'r2'}}});
  assert.equal(s.save.kind,'conflict');assert.equal(s.workingPath,'/services/new');
  let f=reducer(readyTyped(),{type:'edit_seo',name:'title',value:'Exact title'});
  f=reducer(f,{type:'save_start',snapshot:captureSave(f,'y')});
  f=reducer(f,{type:'save_ok',token:'y',page:{...typed,seo:{title:'Different title'},draft:{...typed.draft,id:'r2'}}});
  assert.equal(f.save.kind,'conflict');assert.equal(f.workingSeo.title,'Exact title');
});
test('save snapshot is isolated from subsequent edits; newer details remain dirty after success',()=>{
  let s=reducer(readyTyped(),{type:'edit_field',name:'summary',value:'First edit'});
  const snap=captureSave(s,'edit');s=reducer(s,{type:'save_start',snapshot:snap});
  s=reducer(s,{type:'edit_field',name:'summary',value:'Later edit'});
  s=reducer(s,{type:'save_ok',token:'edit',page:{...typed,fields:snap.fields,draft:{...typed.draft,id:'r2'}}});
  assert.equal(s.page.fields.summary,'First edit');assert.equal(s.workingFields.summary,'Later edit');assert.equal(isDirty(s),true);
});
test('validation errors retain the draft and are cleared by the next successful save',()=>{
  let s=reducer(readyTyped(),{type:'edit_path',path:'/invalid path'});
  s=reducer(s,{type:'validation_errors',fieldErrors:{path:'Invalid path'}});
  assert.equal(s.fieldErrors.path,'Invalid path');assert.equal(s.workingPath,'/invalid path');
  s=reducer(s,{type:'edit_path',path:'/services/valid'});
  const snap=captureSave(s,'p');s=reducer(s,{type:'save_start',snapshot:snap});
  s=reducer(s,{type:'save_ok',token:'p',page:{...typed,path:snap.path,draft:{...typed.draft,id:'r2'}}});
  assert.deepEqual(s.fieldErrors,{});assert.equal(isDirty(s),false);
});

test('checking or resuming a durable unknown request preserves exact token and revision',()=>{
  let s=ready();
  s=reducer(s,{type:'publish_start',snapshot:capturePublish(s,'original-request')});
  s=reducer(s,{type:'publish_status',token:'original-request',requestId:'original-request',revisionId:'r1',status:'queued'});
  s=reducer(s,{type:'publish_unknown',token:'original-request',message:'Not confirmed'});
  s=reducer(s,{type:'publish_check',token:'original-request'});
  assert.equal(s.publication.kind,'requesting');
  assert.equal(s.publication.token,'original-request');
  assert.equal(s.publication.requestId,'original-request');
  assert.equal(s.publication.revisionId,'r1');
  assert.equal(canPublish(s,true),false);
});
test('template choice is revision-owned and cannot be silently substituted',()=>{
  let s=reducer(initEditor({...typed,template_id:null,draft:{...typed.draft,template_id:null}}),{type:'editor_ready'});
  s=reducer(s,{type:'edit_template',id:'service-detail'});
  assert.equal(isDirty(s),true);assert.equal(canPublish(s,true),false);
  const snap=captureSave(s,'layout');assert.equal(snap.template_id,'service-detail');
  s=reducer(s,{type:'save_start',snapshot:snap});
  s=reducer(s,{type:'save_ok',token:'layout',page:{...typed,template_id:'page',draft:{...typed.draft,id:'r2',template_id:'page'}}});
  assert.equal(s.save.kind,'conflict');assert.equal(s.workingTemplateId,'service-detail');
});

test('developer-defined optional field removal is exact and does not persist an empty key',()=>{
 const custom={...original,type:'case-study',path:'/work/example',fields:{industry:'Manufacturing',subtitle:'Optional value'},seo:{},schema_version:1};
 let s=reducer(initEditor(custom),{type:'editor_ready'});s=reducer(s,{type:'edit_field',name:'subtitle',value:'',omit:true});
 assert.equal(isDirty(s),true);const snap=captureSave(s,'custom');assert.deepEqual(snap.fields,{industry:'Manufacturing'});
 s=reducer(s,{type:'save_start',snapshot:snap});s=reducer(s,{type:'save_ok',token:'custom',page:{...custom,fields:{industry:'Manufacturing'},draft:{...custom.draft,id:'custom-next'}}});
 assert.equal(s.save.kind,'saved');assert.equal(isDirty(s),false);
});
