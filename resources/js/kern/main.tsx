import React from 'react';
import { createRoot } from 'react-dom/client';
import { AdminPage, saveViaLaravel } from './AdminPage';
import type { PageRecord } from './state.mjs';
import { FixtureEditor } from './FixtureEditor';
import {ContentList} from './ContentDirectory';
import {UserDirectory} from './UserDirectory';
import {ProfilePage} from './ProfilePage';
import {MediaLibrary} from './MediaLibrary';
import {clearStoredBasket} from './review-basket';
import {LayoutEditor,LayoutList} from './LayoutStudio';
import {readSiteTheme,readContentContext,readLayouts,readLayout} from './layouts';
import {parseDirectoryQuery,validatedReturn} from './directory-query.mjs';
import {contentHref,createContent,isContentType,isUuid,readContent,readContentTypes,readDirectory,matchesDescriptor} from './content';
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
import '@wordpress/block-library/build-style/gallery/editor.css';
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
  document.addEventListener('submit',event=>{if(event.target instanceof HTMLFormElement&&new URL(event.target.action,location.href).pathname==='/logout')clearStoredBasket();},true);
  const legacyId = element.dataset.pageId;
  const contentId = element.dataset.contentId;
  const layoutKind=element.dataset.layoutKind,layoutId=element.dataset.layoutId;
  const queryParams=new URLSearchParams(window.location.search);
  const versionRaw=queryParams.get('theme_version');
  const version=versionRaw&&/^[0-9][a-z0-9.-]{0,39}$/i.test(versionRaw)?versionRaw:undefined;
  root.render(<p role="status">Loading content…</p>);
  try {
    if(element.dataset.profileDirectory==='1'){
      const canViewContent=element.dataset.canViewContent==='1';
      // Viewer may access their own profile without reading any CMS API.
      const [types,theme]=canViewContent?await Promise.all([readContentTypes(),readSiteTheme().catch(()=>undefined)]):[[],undefined];
      document.title='My profile · Kern Studio';
      root.render(<ProfilePage types={types} canViewContent={canViewContent} canViewLayouts={theme?.capabilities.can_view_layouts}/>);return;
    }
    if(element.dataset.usersDirectory==='1'){
      if(element.dataset.canManageUsers!=='1')throw new Error('User management access unavailable.');
      const [types,theme]=await Promise.all([readContentTypes(),readSiteTheme().catch(()=>undefined)]);
      document.title='Users · Kern Studio';
      root.render(<UserDirectory types={types} canViewLayouts={theme?.capabilities.can_view_layouts}/>);return;
    }
    if(element.dataset.mediaDirectory==='1'){
      if(element.dataset.canViewMedia!=='1')throw new Error('Media access unavailable.');
      const [types,theme]=await Promise.all([readContentTypes(),readSiteTheme().catch(()=>undefined)]);
      document.title='Media · Kern Studio';
      root.render(<MediaLibrary types={types} canViewLayouts={theme?.capabilities.can_view_layouts}/>);return;
    }
    if(layoutKind&&layoutId){
      if(!['template','part'].includes(layoutKind)||!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(layoutId))throw new Error('Invalid layout identifier.');
      const kind=layoutKind as 'template'|'part';
      const [entry,theme,types,latest]=await Promise.all([readLayout(kind,layoutId,undefined,version),readSiteTheme(undefined,version),
        readContentTypes(),readLatestSitePublication().catch(()=>undefined)]);
      if(!theme.capabilities.can_view_layouts)throw new Error('Layout access unavailable.');
      document.title='Edit '+entry.label+' · Kern Studio';
      root.render(<LayoutEditor initial={entry} theme={theme} types={types} latest={latest} FixtureEditor={FixtureEditor}/>);
      return;
    }
    if(window.location.pathname==='/admin/layouts'){
      const [directory,types,latest]=await Promise.all([readLayouts(undefined,version),readContentTypes(),readLatestSitePublication().catch(()=>undefined)]);
      document.title='Layouts · Kern Studio';
      root.render(<LayoutList directory={directory} types={types} latest={latest}/>);return;
    }
    if(contentId){
      if(!isUuid(contentId))throw new Error('Invalid content identifier.');
      const [page,types,latest,theme]=await Promise.all([
        readContent(contentId),readContentTypes(),readLatestSitePublication().catch(()=>undefined),readSiteTheme().catch(()=>undefined)
      ]);
      const context=await readContentContext(contentId,page.draft.id).catch(()=>undefined);
      const type=types.find(d=>d.type===page.type);
      if(!type||!matchesDescriptor(type,page.fields))throw new Error('Unknown content type or field schema.');
      document.title='Edit '+type.label.toLowerCase()+' · Kern';
      const unavailable=latest===undefined?'Publication status is unavailable. Check the content list before publishing.':
        latest?.status==='pending'?'A site publication is pending. Check its status from the content list.':
        !latest?.active_release_id?'Publish the first site release from the content list, including the homepage and fallback.':undefined;
      root.render(<AdminPage initialPage={page} contentType={type} contentTypes={types} siteTheme={theme} initialContext={context} loadContext={readContentContext}
        returnHref={validatedReturn(queryParams.get('return'),page.type)}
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
    const types=await readContentTypes();
    const query=parseDirectoryQuery(window.location.search,types.map(d=>d.type));
    const [directory,latest,theme]=await Promise.all([readDirectory(undefined,query),readLatestSitePublication().catch(()=>undefined),readSiteTheme().catch(()=>undefined)]);
    const descriptor=directory.types.find(d=>d.type===query.type);if(!descriptor)throw new Error('Unregistered content type.');
    document.title=descriptor.plural_label+' · Kern Studio';
    root.render(<ContentList directory={directory} initialQuery={query} latestPublication={latest} create={createContent}
      canViewLayouts={theme?.capabilities.can_view_layouts??directory.capabilities.can_view_layouts}
      canPublishLayouts={theme?.capabilities.can_publish_layouts??directory.capabilities.can_publish_layouts} themeVersion={theme?.theme_version}
      onCreated={(record,returnHref)=>window.location.assign(contentHref(record.id,returnHref))}/>);
  }catch{
    clearStoredBasket();
    // Don't disclose internal details or report an empty directory on a failed API read.
    root.render(<main className="kern-admin-main" id="main-content">
      <p role="alert">The saved content could not be opened. Sign in again or retry.</p>
      <a href="/admin">Return to content list</a>
      <button type="button" onClick={()=>window.location.reload()}>Retry</button>
    </main>);
  }
}
void boot();
