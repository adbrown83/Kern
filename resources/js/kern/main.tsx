import React from 'react';
import { createRoot } from 'react-dom/client';
import { AdminPage, saveViaLaravel } from './AdminPage';
import type { PageRecord } from './state.mjs';
import { FixtureEditor } from './FixtureEditor';
import { previewHref, publishRevision, reconcilePublication } from './publication';
import '@wordpress/components/build-style/style.css';
import '@wordpress/block-editor/build-style/style.css';
import '@wordpress/block-library/build-style/common.css';
import '@wordpress/block-library/build-style/reset.css';
import '@wordpress/block-library/build-style/paragraph/style.css';
import '@wordpress/block-library/build-style/paragraph/editor.css';
import '@wordpress/block-library/build-style/heading/style.css';
import '@wordpress/block-library/build-style/image/style.css';
import '@wordpress/block-library/build-style/image/editor.css';
import '@wordpress/block-library/build-style/group/style.css';
import '@wordpress/block-library/build-style/group/editor.css';
import '@wordpress/block-library/build-style/list/style.css';
import '@wordpress/block-library/build-style/buttons/style.css';
import '@wordpress/block-library/build-style/buttons/editor.css';
import '@wordpress/block-library/build-style/button/style.css';
import '@wordpress/block-library/build-style/button/editor.css';
import '@wordpress/block-library/build-style/columns/style.css';
import '@wordpress/block-library/build-style/columns/editor.css';
import '@wordpress/block-library/build-style/quote/style.css';
import '@wordpress/block-library/build-style/separator/style.css';
import '@wordpress/block-library/build-style/separator/editor.css';
import '@wordpress/block-library/build-style/spacer/style.css';
import '@wordpress/block-library/build-style/spacer/editor.css';

function isPage(value: unknown, id: string): value is PageRecord {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as Partial<PageRecord>;
  return p.id === id && typeof p.title === 'string' && typeof p.slug === 'string' &&
    typeof p.draft?.id === 'string' && typeof p.draft?.body === 'string' && p.draft?.contract_version === 1 &&
    (p.published_revision_id === null || typeof p.published_revision_id === 'string') &&
    typeof p.capabilities?.can_edit === 'boolean' && typeof p.capabilities?.can_publish === 'boolean';
}

async function boot() {
  const element = document.getElementById('kern-app');
  if (!element) return;
  const root = createRoot(element);
  const id = element.dataset.pageId;
  root.render(<p role="status">Loading editor…</p>);
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) {
    root.render(<p role="alert">The page identifier is unavailable.</p>);
    return;
  }
  try {
    const response = await fetch('/api/v1/pages/'+encodeURIComponent(id), {
      credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error('Unable to open page.');
    const page: unknown = await response.json();
    if (!isPage(page, id)) throw new Error('Invalid page response.');
    root.render(<AdminPage initialPage={page} canEdit={page.capabilities!.can_edit}
      canPublish={page.capabilities!.can_publish} FixtureEditor={FixtureEditor}
      saveRevision={saveViaLaravel} previewHref={previewHref} publishRevision={publishRevision}
      reconcilePublication={reconcilePublication}/>);
  } catch {
    // Don't disclose internal details or assume that a failed API read means no content.
    root.render(<div role="alert">The saved page could not be opened. Sign in again or retry.</div>);
  }
}
void boot();
