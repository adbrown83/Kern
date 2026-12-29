<?php

namespace App\Domain\Publishing;

use App\Domain\Content\Fixture;
use App\Domain\Content\RouteRegistry;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use RuntimeException;
use stdClass;

/**
 * One-page Phase 1 publication adapter. The active filesystem manifest is
 * authoritative for the live public document. Database state is a reconciled
 * pointer for the admin API, not a second publication commit point.
 */
final class PublicationService
{
    public function __construct(private readonly BlockRenderer $renderer) {}

    public function themeCss(): string
    {
        $bytes = file_get_contents(base_path('themes/starter/theme.css'));
        if (! is_string($bytes) || $bytes === '') {
            throw new RuntimeException('Trusted theme stylesheet unavailable.');
        }
        return $bytes;
    }

    public function preview(string $pageId, string $revisionId): string
    {
        $revision = $this->revision($pageId, $revisionId);
        return $this->renderer->renderPage($revision->title, $revision->body, config('kern.fixture_media'), $this->themeCss());
    }

    public function snapshot(string $pageId): array
    {
        return DB::transaction(function () use ($pageId): array {
            RouteRegistry::lock();
            $item = $this->lockItem($pageId);
            $store = $this->store();
            $manifest=$store->active();
            if (isset($manifest['snapshot_id'])) {
                $site=app(SitePublicationService::class)->liveState();
                return ['published_revision_id'=>$site['published_revisions'][$pageId]??null,'latest_publication'=>null];
            }
            $active = $this->reconcile($item, $store);
            $state = $store->latest();
            return [
                'published_revision_id' => $active['revision_id'] ?? null,
                'latest_publication' => $state === null ? null : $this->responseState($state, $active),
            ];
        });
    }

    public function publish(string $pageId, string $revisionId, string $requestId): array
    {
        return DB::transaction(function () use ($pageId, $revisionId, $requestId): array {
            RouteRegistry::lock();
            abort_if(DB::table('site_publication_requests')->exists(),409,'Use site publication after a site request has been created.');
            $item = $this->lockItem($pageId);
            $store = $this->store();
            // Serialize the API's synchronous writers under this row lock.
            // Press's filesystem lock separately prevents stale activation.
            $active = $this->reconcile($item, $store);
            $known = $this->findStatus($store, $requestId);
            if ($known !== null) {
                if ($known['revision_id'] !== $revisionId) {
                    abort(409, 'Publication request ID already belongs to another revision.');
                }
                return $this->responseState($known, $active);
            }
            if ($item->draft_revision_id !== $revisionId) {
                abort(409, 'Only the current saved draft may be requested for publication.');
            }
            $revision = $this->revision($pageId, $revisionId);
            $imageBytes = file_get_contents(public_path(ltrim(Fixture::MEDIA_PATH, '/')));
            if (! is_string($imageBytes)) {
                throw new RuntimeException('Approved fixture media unavailable.');
            }
            $state = $store->publish(
                $requestId, $revisionId, $revision->title, $revision->body,
                config('kern.fixture_media'), [Fixture::MEDIA_PATH => $imageBytes], $this->themeCss(),
            );
            // If Laravel/PG fails after the symlink activation but before the
            // DB transaction commits, a later authorized status/read reconciles
            // this pointer from the active manifest. Never claim atomicity
            // across PostgreSQL and POSIX filesystems or replay blindly.
            $active = $this->reconcile($item, $store);
            return $this->responseState($state, $active);
        });
    }

    public function status(string $pageId, string $requestId): array
    {
        return DB::transaction(function () use ($pageId, $requestId): array {
            RouteRegistry::lock();
            $item = $this->lockItem($pageId);
            $store = $this->store();
            abort_if(isset($store->active()['snapshot_id']),409,'Use site publication status for the current site release.');
            $active = $this->reconcile($item, $store);
            $state = $this->findStatus($store, $requestId);
            abort_if($state === null, 404);
            return $this->responseState($state, $active);
        });
    }

    private function revision(string $pageId, string $revisionId): stdClass
    {
        $revision = DB::table('content_revisions')->where('item_id', $pageId)->where('id', $revisionId)->first();
        abort_if($revision === null, 404);
        return $revision;
    }

    private function lockItem(string $pageId): stdClass
    {
        // This prototype has one dedicated origin and one page only.
        abort_unless($pageId === Fixture::PAGE_ID, 404);
        $item = DB::table('content_items')->where('id', $pageId)->lockForUpdate()->first();
        abort_if($item === null, 404);
        return $item;
    }

    private function store(): StaticReleaseStore
    {
        return new StaticReleaseStore(config('kern.release_root'), $this->renderer);
    }

    private function reconcile(stdClass $item, StaticReleaseStore $store): ?array
    {
        $active = $store->active();
        if ($active === null) {
            if ($item->published_revision_id !== null) {
                // The local origin disappeared unexpectedly. Do not silently
                // fabricate an unpublished state or overwrite historical truth.
                throw new RuntimeException('Active release missing; publication state requires recovery.');
            }
            return null;
        }
        $id = $active['revision_id'] ?? null;
        if (! is_string($id) || ! DB::table('content_revisions')->where('item_id', $item->id)->where('id', $id)->exists()) {
            throw new RuntimeException('Active release has no matching site revision.');
        }
        if ($item->published_revision_id !== $id) {
            DB::table('content_items')->where('id', $item->id)->update(['published_revision_id' => $id, 'updated_at' => now()]);
            $item->published_revision_id = $id;
        }
        return $active;
    }

    private function findStatus(StaticReleaseStore $store, string $requestId): ?array
    {
        try {
            return $store->status($requestId);
        } catch (InvalidArgumentException $e) {
            if ($e->getMessage() === 'Unknown publication request.') {
                return null;
            }
            throw $e;
        }
    }

    private function responseState(array $state, ?array $active): array
    {
        $confirmed = $state['status'] === 'active'
            && $active !== null
            && ($active['request_id'] ?? null) === $state['request_id']
            && ($active['revision_id'] ?? null) === $state['revision_id']
            && ($active['release_id'] ?? null) === $state['release_id'];
        $status = $confirmed ? 'published' : match ($state['status']) {
            'building', 'prepared', 'active' => 'pending',
            default => 'failed',
        };
        return [
            'request_id' => $state['request_id'],
            'revision_id' => $state['revision_id'],
            'status' => $status,
            // A candidate hash is never presented as an active release ID.
            'release_id' => $confirmed ? $state['release_id'] : null,
            'active_release_id' => $active['release_id'] ?? null,
            'published_revision_id' => $active['revision_id'] ?? null,
            'error_reason' => $status === 'failed' ? ($state['error_reason'] ?? $state['status']) : null,
        ];
    }
}
