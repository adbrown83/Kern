import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePublicationStatus } from './publication.ts';
const snapshot={pageId:'page1',token:'request1',revisionId:'revision1'};
const successful={
  request_id:'request1',revision_id:'revision1',status:'published',
  release_id:'release1',active_release_id:'release1',published_revision_id:'revision1',
};
test('exact request, release and revision must all be currently active',()=>{
  assert.equal(normalizePublicationStatus(successful,snapshot)?.status,'active');
  assert.equal(normalizePublicationStatus({...successful,request_id:'request2'},snapshot),null);
  assert.equal(normalizePublicationStatus({...successful,revision_id:'revision2'},snapshot),null);
  assert.equal(normalizePublicationStatus({...successful,active_release_id:'release2'},snapshot)?.status,'stale');
  assert.equal(normalizePublicationStatus({...successful,published_revision_id:'revision2'},snapshot)?.status,'stale');
  assert.equal(normalizePublicationStatus({...successful,active_release_id:undefined},snapshot),null);
});
test('pending, renderer rejection and superseded request remain distinct',()=>{
  assert.equal(normalizePublicationStatus({...successful,status:'pending'},snapshot)?.status,'queued');
  assert.equal(normalizePublicationStatus({...successful,status:'failed',error_reason:'render validation'},snapshot)?.status,'failed');
  assert.equal(normalizePublicationStatus({...successful,status:'failed',error_reason:'superseded'},snapshot)?.status,'stale');
});
