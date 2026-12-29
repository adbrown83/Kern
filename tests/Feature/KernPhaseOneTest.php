<?php

namespace Tests\Feature;

use App\Domain\Content\Fixture;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

final class KernPhaseOneTest extends TestCase
{
    private string $api;

    protected function setUp(): void
    {
        parent::setUp();
        // These tests rely on a freshly migrated, seeded, isolated PostgreSQL
        // database. Never automatically wipe an arbitrary database.
        if (DB::getDriverName() !== 'pgsql' || DB::connection()->getDatabaseName() !== 'kern_test') {
            $this->fail('Run only in a disposable PostgreSQL database named kern_test.');
        }
        DB::beginTransaction();
        $this->api = '/api/v1/pages/'.Fixture::PAGE_ID;
    }

    protected function tearDown(): void
    {
        if (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        parent::tearDown();
    }

    private function editor(): User
    {
        return User::query()->where('email', 'editor@kern.test')->firstOrFail();
    }

    private function payload(string $base, ?string $body = null): array
    {
        return ['title' => 'Kern fixture', 'body' => $body ?? Fixture::body(), 'contract_version' => 1, 'base_revision_id' => $base];
    }

    public function test_anonymous_and_viewer_cannot_read_or_save_draft(): void
    {
        $this->getJson($this->api)->assertUnauthorized();
        $this->postJson($this->api.'/revisions', $this->payload(Fixture::REVISION_ID))->assertUnauthorized();
        $viewer = User::factory()->create();
        $this->actingAs($viewer)->getJson($this->api)->assertForbidden();
        $this->postJson($this->api.'/revisions', $this->payload(Fixture::REVISION_ID))->assertForbidden();
    }

    public function test_seeded_scope_capabilities_and_exact_canonical_read(): void
    {
        $this->actingAs($this->editor())->getJson($this->api)
            ->assertOk()->assertJsonPath('id', Fixture::PAGE_ID)->assertJsonPath('draft.id', Fixture::REVISION_ID)
            ->assertJsonPath('draft.body', Fixture::body())->assertJsonPath('draft.contract_version', 1)
            ->assertJsonPath('published_revision_id', null)->assertJsonPath('capabilities.can_edit', true)
            ->assertJsonPath('capabilities.can_publish', false)->assertJsonPath('latest_publication', null)
            ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
        $publisher = User::query()->where('email', 'publisher@kern.test')->firstOrFail();
        $this->actingAs($publisher)->getJson($this->api)->assertOk()->assertJsonPath('capabilities.can_publish', true);
        $this->getJson('/api/v1/pages/'.Str::uuid())->assertNotFound();
    }

    public function test_saved_revision_is_new_and_round_trips_exact_bytes_with_stale_conflict(): void
    {
        $this->actingAs($this->editor());
        $before = DB::table('content_revisions')->count();
        $body = " \n".Fixture::body()."\n "; // prove TrimStrings does not alter canonical serialization
        $saved = $this->postJson($this->api.'/revisions', $this->payload(Fixture::REVISION_ID, $body))
            ->assertCreated()->assertJsonPath('draft.body', $body)->assertJsonPath('published_revision_id', null)->json();
        $this->assertNotSame(Fixture::REVISION_ID, $saved['draft']['id']);
        $this->assertSame($before + 1, DB::table('content_revisions')->count());
        $this->assertSame(Fixture::body(), DB::table('content_revisions')->where('id', Fixture::REVISION_ID)->value('body'));
        $this->assertSame($body, DB::table('content_revisions')->where('id', $saved['draft']['id'])->value('body'));
        $this->getJson($this->api)->assertOk()->assertJsonPath('draft.id', $saved['draft']['id'])->assertJsonPath('draft.body', $body);
        $this->postJson($this->api.'/revisions', $this->payload(Fixture::REVISION_ID))
            ->assertConflict()->assertJsonPath('latest_revision_id', $saved['draft']['id']);
        $this->assertSame($before + 1, DB::table('content_revisions')->count());
    }

    public function test_invalid_content_and_contract_do_not_create_revision(): void
    {
        $this->actingAs($this->editor());
        $before = DB::table('content_revisions')->count();
        $variants = [
            str_replace('<p>', '<p onclick="void(0)">', Fixture::body()),
            str_replace('wp:paragraph', 'wp:html', Fixture::body()),
            str_replace('<!-- /wp:group -->', '', Fixture::body()),
            str_replace(Fixture::MEDIA_PATH, 'https://example.invalid/unknown.png', Fixture::body()),
            str_repeat('x', 131073),
        ];
        foreach ($variants as $invalid) {
            $this->postJson($this->api.'/revisions', $this->payload(Fixture::REVISION_ID, $invalid))
                ->assertUnprocessable()->assertJsonValidationErrors('body');
        }
        $wrong = $this->payload(Fixture::REVISION_ID);
        $wrong['contract_version'] = 99;
        $this->postJson($this->api.'/revisions', $wrong)->assertUnprocessable()->assertJsonValidationErrors('contract_version');
        $this->assertSame($before, DB::table('content_revisions')->count());
        $this->getJson($this->api)->assertOk()->assertJsonPath('draft.id', Fixture::REVISION_ID)->assertJsonPath('draft.body', Fixture::body());
    }

    public function test_postgresql_rejects_revision_mutation_and_foreign_page_pointer(): void
    {
        $this->assertSame('pgsql', DB::getDriverName());
        foreach ([
            fn () => DB::table('content_revisions')->where('id', Fixture::REVISION_ID)->update(['title' => 'Unauthorized mutation']),
            fn () => DB::table('content_revisions')->where('id', Fixture::REVISION_ID)->delete(),
        ] as $mutation) {
            try {
                DB::transaction($mutation);
                $this->fail('Database accepted immutable-revision mutation.');
            } catch (QueryException $e) {
                $this->assertSame('55000', $e->errorInfo[0]);
            }
        }
        $another = (string) Str::uuid();
        DB::table('content_items')->insert(['id' => $another, 'slug' => 'test-unrelated']);
        try {
            DB::transaction(fn () => DB::table('content_items')->where('id', $another)->update(['draft_revision_id' => Fixture::REVISION_ID]));
            $this->fail('Database allowed a pointer to another page’s revision.');
        } catch (QueryException $e) {
            $this->assertSame('23503', $e->errorInfo[0]);
        }
        $this->assertSame(Fixture::body(), DB::table('content_revisions')->where('id', Fixture::REVISION_ID)->value('body'));
    }
}
