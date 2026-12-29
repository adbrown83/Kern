import test from 'node:test';
import assert from 'node:assert/strict';
import {createHistory,recordHistory,undoHistory,redoHistory} from './editorHistory.ts';
test('exact canonical input changes are undoable and redoable without duplicate events',()=>{
  let h=createHistory('original');
  assert.equal(recordHistory(h,'original'),h);
  h=recordHistory(h,'one');h=recordHistory(h,'two');
  assert.equal(recordHistory(h,'two'),h);
  h=undoHistory(h);assert.equal(h.present,'one');
  h=undoHistory(h);assert.equal(h.present,'original');
  assert.equal(undoHistory(h),h);
  h=redoHistory(h);assert.equal(h.present,'one');
  h=recordHistory(h,'alternate');assert.equal(h.future.length,0);
});
test('history bounded to 40 distinct snapshots, never silently changes saved revision',()=>{
  let h=createHistory('original');
  for(let i=0;i<50;i++)h=recordHistory(h,String(i));
  assert.equal(h.past.length,40);
  assert.equal(h.present,'49');
  assert.equal(undoHistory(h).present,'48');
});
