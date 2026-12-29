// Framework-neutral Phase 1 editor state. Canonical markup is opaque to Frame.
export function initEditor(page) {
  return {
    page, workingTitle: page.title, workingBody: page.draft.body,
    editorReady: false, invalidBlocks: false,
    save: { kind: 'idle' }, publication: page.latest_publication?.status === 'pending'
      ? {kind:'unknown',token:page.latest_publication.request_id,requestId:page.latest_publication.request_id,
        pageId:page.id,revisionId:page.latest_publication.revision_id}
      : { kind: 'idle' },
    error: null,
  };
}

export function isDirty(s) {
  return s.workingTitle !== s.page.title || s.workingBody !== s.page.draft.body;
}
export function canSave(s, capability) {
  return capability && s.editorReady && !s.invalidBlocks && isDirty(s)
    && s.save.kind !== 'saving' && s.save.kind !== 'conflict'
    && !['requesting', 'pending', 'unknown', 'stale'].includes(s.publication.kind)
    && s.workingTitle.trim().length > 0;
}
export function canPreview(s) {
  return s.editorReady && !s.invalidBlocks && !isDirty(s) && s.save.kind !== 'saving';
}
export function canPublish(s, capability) {
  return capability && canPreview(s) && s.save.kind !== 'conflict'
    && !['requesting', 'pending', 'unknown', 'stale'].includes(s.publication.kind)
    && s.page.published_revision_id !== s.page.draft.id;
}
export function captureSave(s, token) {
  return {token, pageId: s.page.id, title: s.workingTitle, body: s.workingBody,
    contract_version: 1, base_revision_id: s.page.draft.id};
}
export function capturePublish(s, token) {
  return {token, pageId: s.page.id, revisionId: s.page.draft.id};
}
export function reducer(s, e) {
  switch (e.type) {
    case 'editor_ready': return {...s, editorReady: true};
    case 'editor_invalid': return {...s, invalidBlocks: e.invalid};
    case 'edit_title': return {...s, workingTitle: e.title};
    case 'edit_body': return {...s, workingBody: e.body};
    case 'save_start':
      return {...s, save: {kind: 'saving', ...e.snapshot}, error: null};
    case 'save_ok': {
      if (s.save.kind !== 'saving' || s.save.token !== e.token) return s;
      // The immutable API response must be the exact snapshot, not a mutation.
      const p = e.page;
      if (p.id !== s.save.pageId || p.draft.id === s.save.base_revision_id ||
          p.draft.contract_version !== s.save.contract_version || p.title !== s.save.title ||
          p.draft.body !== s.save.body) {
        return {...s, save:{kind:'conflict'}, error:'The saved response did not match this draft. Your current changes remain here. Reopen the saved version only when ready to discard your local changes.'};
      }
      return {...s, page:p, save:{kind:'saved'}, error:null};
    }
    case 'save_failed':
      if (s.save.kind !== 'saving' || s.save.token !== e.token) return s;
      return {...s, save:{kind:e.conflict ? 'conflict' : 'error'}, error:e.message};
    case 'publish_start':
      return {...s, publication:{kind:'requesting', ...e.snapshot}, error:null};
    case 'publish_status': {
      const j = s.publication;
      if (!['requesting','pending','unknown'].includes(j.kind) || j.token !== e.token) return s;
      if (e.revisionId !== j.revisionId || (j.requestId && e.requestId !== j.requestId)) {
        // An unrelated/stale response is not evidence that this request activated.
        return s;
      }
      if (e.status === 'active') {
        if (!e.activeReleaseId || e.publishedRevisionId !== j.revisionId) {
          return {...s, publication:{...j,kind:'unknown'}, error:'Publication status cannot be confirmed. Check the saved and live versions before retrying.'};
        }
        return {...s,page:{...s.page,published_revision_id:j.revisionId},
          publication:{...j,kind:'active',requestId:e.requestId,releaseId:e.activeReleaseId},error:null};
      }
      if (e.status === 'failed' || e.status === 'stale') {
        return {...s,publication:{...j,kind:e.status,requestId:e.requestId},
          error:e.status === 'failed' ? 'Publish failed. The preceding release remains live.' : 'Publication was superseded. Check which revision is live before retrying.'};
      }
      if (e.status === 'queued' || e.status === 'building') {
        return {...s,publication:{...j,kind:'pending',requestId:e.requestId},error:null};
      }
      return s;
    }
    case 'publish_unknown':
      if (!['requesting','pending','unknown'].includes(s.publication.kind) || s.publication.token !== e.token) return s;
      return {...s,publication:{...s.publication,kind:'unknown'},error:e.message};
    default: throw new Error('Unsupported Frame event');
  }
}
