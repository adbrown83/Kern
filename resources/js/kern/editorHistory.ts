/** Bounded session-local canonical undo/redo; never a persisted revision. */
export type EditorHistory = { past: string[]; present: string; future: string[] };
const limit=40;
export const createHistory = (body: string): EditorHistory => ({past:[],present:body,future:[]});
export function recordHistory(history: EditorHistory, body: string): EditorHistory {
  if (history.present===body) return history;
  return {past:[...history.past,history.present].slice(-limit),present:body,future:[]};
}
export function undoHistory(history: EditorHistory): EditorHistory {
  if(!history.past.length) return history;
  return {past:history.past.slice(0,-1),present:history.past[history.past.length-1],
    future:[history.present,...history.future].slice(0,limit)};
}
export function redoHistory(history: EditorHistory): EditorHistory {
  if(!history.future.length) return history;
  return {past:[...history.past,history.present].slice(-limit),present:history.future[0],future:history.future.slice(1)};
}
