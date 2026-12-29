<?php

namespace Tests\Feature;

use App\Domain\Content\Fixture;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Tests\TestCase;

final class KernPublicationTest extends TestCase
{
    private string $api;
    private string $releaseRoot;

    protected function setUp(): void
    {
        parent::setUp();
        if (DB::getDriverName() !== 'pgsql' || DB::connection()->getDatabaseName() !== 'kern_test') {
            $this->fail('Run only in a disposable PostgreSQL database named kern_test.');
        }
        DB::beginTransaction();
        $this->api = '/api/v1/pages/'.Fixture::PAGE_ID;
        $this->releaseRoot = sys_get_temp_dir().'/kern-publication-test-'.Str::uuid();
        config(['kern.release_root' => $this->releaseRoot]);
    }

    protected function tearDown(): void
    {
        if (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        if (isset($this->releaseRoot)) {
            File::deleteDirectory($this->releaseRoot); // uniquely generated disposable path only
        }
        parent::tearDown();
    }

    private function asRole(string $role): void
    {
        $this->actingAs(User::query()->where('email', $role.'@kern.test')->firstOrFail());
    }

    private function request(string $revision, ?string $id = null): array
    {
        return ['request_id' => $id ?? (string) Str::uuid(), 'revision_id' => $revision];
    }

    private function draft(string $text): string
    {
        return $this->postJson($this->api.'/revisions', [
            'title' => 'Kern fixture',
            'body' => str_replace('A standalone Gutenberg editor can save and reopen nested content.', $text, Fixture::body()),
            'contract_version' => 1,
            'base_revision_id' => Fixture::REVISION_ID,
        ])->assertCreated()->json('draft.id');
    }

    public function test_preview_and_publication_authorization_replay_and_reconciliation(): void
    {
        $previewPath = $this->api.'/revisions/'.Fixture::REVISION_ID.'/preview';
        $this->getJson($previewPath)->assertUnauthorized();
        $this->asRole('editor');
        $preview = $this->get($previewPath)->assertOk()->assertHeader('Cache-Control', 'max-age=0, no-store, private')->getContent();
        $input = $this->request(Fixture::REVISION_ID);
        $this->postJson($this->api.'/publish', $input)->assertForbidden();
        $this->asRole('publisher');
        $publication = $this->postJson($this->api.'/publish', $input)->assertOk()->assertJsonPath('status', 'published')->json();
        $this->assertSame(Fixture::REVISION_ID, $publication['published_revision_id']);
        $this->assertSame($publication['release_id'], $publication['active_release_id']);
        $this->assertSame($preview, file_get_contents($this->releaseRoot.'/current/index.html'));
        $this->assertSame(hash_file('sha256', public_path('fixtures/kern-sample.png')), hash_file('sha256', $this->releaseRoot.'/current/fixtures/kern-sample.png'));
        $this->assertSame(Fixture::REVISION_ID, DB::table('content_items')->where('id', Fixture::PAGE_ID)->value('published_revision_id'));
        $this->postJson($this->api.'/publish', $input)->assertOk()->assertJsonPath('release_id', $publication['release_id']);
        $this->getJson($this->api.'/publications/'.$input['request_id'])->assertOk()->assertJsonPath('status', 'published');
        $this->getJson($this->api.'/publications/'.Str::uuid())->assertNotFound();
        // Simulate a process crash/DB rollback after verified filesystem activation.
        // This is a recovery-boundary test, not claiming an actual two-system crash.
        DB::table('content_items')->where('id', Fixture::PAGE_ID)->update(['published_revision_id' => null]);
        $this->getJson($this->api)->assertOk()->assertJsonPath('published_revision_id', Fixture::REVISION_ID)->assertJsonPath('latest_publication.status', 'published');
        $this->assertSame(Fixture::REVISION_ID, DB::table('content_items')->where('id', Fixture::PAGE_ID)->value('published_revision_id'));
    }

    public function test_failed_publish_preserves_previous_public_bytes_then_recovers_and_old_request_cannot_reactivate(): void
    {
        $this->asRole('publisher');
        $first = $this->request(Fixture::REVISION_ID);
        $old = $this->postJson($this->api.'/publish', $first)->assertOk()->assertJsonPath('status', 'published')->json();
        $oldHtml = file_get_contents($this->releaseRoot.'/current/index.html');
        $revision = $this->draft('This new saved revision is still private.');
        $this->assertSame($oldHtml, file_get_contents($this->releaseRoot.'/current/index.html'));
        $this->postJson($this->api.'/publish', $this->request(Fixture::REVISION_ID))->assertConflict();
        $this->postJson($this->api.'/publish', $this->request($revision, $first['request_id']))->assertConflict();
        // Real release validation fails on mismatched approved media metadata;
        // no arbitrary corrupt markup is written into the immutable database.
        $validMedia = config('kern.fixture_media');
        config(['kern.fixture_media' => [Fixture::MEDIA_PATH => ['width' => 63, 'height' => 64]]]);
        $failed = $this->request($revision);
        $this->postJson($this->api.'/publish', $failed)->assertUnprocessable()
            ->assertJsonPath('status', 'failed')->assertJsonPath('release_id', null)
            ->assertJsonPath('active_release_id', $old['release_id'])->assertJsonPath('published_revision_id', Fixture::REVISION_ID);
        $this->assertSame($oldHtml, file_get_contents($this->releaseRoot.'/current/index.html'));
        $this->getJson($this->api)->assertOk()->assertJsonPath('published_revision_id', Fixture::REVISION_ID)->assertJsonPath('latest_publication.status', 'failed');
        config(['kern.fixture_media' => $validMedia]);
        $new = $this->postJson($this->api.'/publish', $this->request($revision))->assertOk()->assertJsonPath('status', 'published')->json();
        $this->assertStringContainsString('This new saved revision is still private.', file_get_contents($this->releaseRoot.'/current/index.html'));
        $this->assertNotSame($old['release_id'], $new['release_id']);
        $this->postJson($this->api.'/publish', $first)->assertUnprocessable()->assertJsonPath('status', 'failed')->assertJsonPath('active_release_id', $new['release_id']);
        $this->getJson($this->api)->assertOk()->assertJsonPath('published_revision_id', $revision);
    }
}
