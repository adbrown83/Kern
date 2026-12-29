import React from 'react';
import { createRoot } from 'react-dom/client';
import { AdminPage, saveViaLaravel } from './AdminPage';
import type { PageRecord } from './state.mjs';
import { FixtureEditor } from './FixtureEditor';
import {ContentList} from './ContentDirectory';
import {contentHref,createContent,isContentType,isUuid,readContent,readContentTypes,readDirectory,labelFor} from './content';
import {contentPreviewHref,publishContentRevision,reconcileContentRevision,readLatestSitePublication} from './site-publication';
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
  const legacyId = element.dataset.pageId;
  const contentId = element.dataset.contentId;
  root.render(<p role="status">Loading content…</p>);
  try {
    if(contentId){
      if(!isUuid(contentId))throw new Error('Invalid content identifier.');
      const [page,types,latest]=await Promise.all([
        readContent(contentId),readContentTypes(),readLatestSitePublication().catch(()=>undefined)
      ]);
      const type=types.find(d=>d.type===page.type);
      if(!type)throw new Error('Unknown content type.');
      document.title='Edit '+labelFor[page.type].one.toLowerCase()+' · Kern';
      const unavailable=latest===undefined?'Publication status is unavailable. Check the content list before publishing.':
        latest?.status==='pending'?'A site publication is pending. Check its status from the content list.':
        !latest?.active_release_id?'Publish the first site release from the content list, including the homepage and fallback.':undefined;
      root.render(<AdminPage initialPage={page} contentType={type} contentTypes={types}
        canEdit={page.capabilities.can_edit} canPublish={page.capabilities.can_publish&&!unavailable}
        publishUnavailableReason={page.capabilities.can_publish?unavailable:undefined} FixtureEditor={FixtureEditor}
        saveRevision={saveViaLaravel} previewHref={contentPreviewHref} publishRevision={publishContentRevision}
        reconcilePublication={reconcileContentRevision}/>);
      return;
    }
    if(legacyId){
      if(!isUuid(legacyId))throw new Error('Invalid page identifier.');
      const response=await fetch('/api/v1/pages/'+encodeURIComponent(legacyId),{
        credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}
      });
      if(!response.ok)throw new Error('Unable to open page.');
      const page:unknown=await response.json();
      if(!isPage(page,legacyId))throw new Error('Invalid page response.');
      root.render(<AdminPage initialPage={page} canEdit={page.capabilities!.can_edit}
        canPublish={page.capabilities!.can_publish} FixtureEditor={FixtureEditor}
        saveRevision={saveViaLaravel} previewHref={previewHref} publishRevision={publishRevision}
        reconcilePublication={reconcilePublication}/>);
      return;
    }
    const [directory,latest]=await Promise.all([readDirectory(),readLatestSitePublication().catch(()=>undefined)]);
    const requested=new URLSearchParams(window.location.search).get('type');
    const active=isContentType(requested)?requested:directory.types[0]?.type;
    if(!active)throw new Error('No supported content types returned.');
    document.title=labelFor[active].many+' · Kern';
    root.render(<ContentList directory={directory} active={active} latestPublication={latest} create={createContent}
      onCreated={record=>window.location.assign(contentHref(record.id))}/>);
  }catch{
    // Don't disclose internal details or report an empty directory on a failed API read.
    root.render(<main className="kern-admin-main" id="main-content">
      <p role="alert">The saved content could not be opened. Sign in again or retry.</p>
      <a href="/admin">Return to content list</a>
      <button type="button" onClick={()=>window.location.reload()}>Retry</button>
    </main>);
  }
}
void boot();
