import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDirectoryQuery,directoryHref,validatedReturn,directoryScopeKey} from './directory-query.mjs';
test('Studio defaults to pages, modified descending, 25 per page',()=>{
  assert.deepEqual(parseDirectoryQuery(),{type:'page',status:'active',publication:'',q:'',sort:'updated_at',direction:'desc',page:1,per_page:25});
});
test('search, filters, sort, page and size round trip canonically',()=>{
  const q=parseDirectoryQuery('?type=service&q=Testing+%26+design&publication=changed&status=active&sort=title&direction=asc&page=4&per_page=50');
  assert.deepEqual(parseDirectoryQuery(directoryHref(q).split('?')[1]),q);
  assert.equal(directoryScopeKey(q),directoryScopeKey({...q}));
});
test('invalid query fields are discarded and unsafe return paths rejected',()=>{
  const q=parseDirectoryQuery('type=unknown&sort=private&direction=xxx&per_page=10000&page=-1&status=bad&publication=secret',['page','article']);
  assert.deepEqual(q,parseDirectoryQuery());
  assert.equal(validatedReturn('https://example.invalid/admin?type=service','service'),directoryHref(parseDirectoryQuery('type=service')));
  assert.equal(validatedReturn('/admin/content/other','service'),directoryHref(parseDirectoryQuery('type=service')));
  assert.equal(validatedReturn('/admin?type=service&page=3&q=test','service'),directoryHref(parseDirectoryQuery('type=service&page=3&q=test')));
});

test('registry-backed custom type round-trips, unsupported or malformed IDs are not selected',()=>{
  const registry=['page','article','case-study'];
  const q=parseDirectoryQuery('type=case-study&page=3',registry);assert.equal(q.type,'case-study');assert.equal(q.page,3);
  assert.equal(parseDirectoryQuery('type=service',registry).type,'page');assert.equal(parseDirectoryQuery('type=constructor',registry).type,'page');
  assert.equal(parseDirectoryQuery('type=%3Cscript%3E').type,'page');
  assert.equal(validatedReturn('/admin?type=case-study&page=4','case-study'),directoryHref(parseDirectoryQuery('type=case-study&page=4')));
});
