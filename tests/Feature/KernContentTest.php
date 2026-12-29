<?php

namespace Tests\Feature;

use App\Domain\Content\DemoFixture;
use App\Http\Controllers\KernContentController;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class KernContentTest extends TestCase
{
    private string $api='/api/v1/content';

    protected function setUp(): void
    {
        parent::setUp();
        if (DB::getDriverName()!=='pgsql' || DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
    }
    protected function tearDown(): void
    {
        if (DB::transactionLevel()>0) DB::rollBack();
        parent::tearDown();
    }
    private function user(string $role): User { return User::query()->where('email',$role.'@kern.test')->firstOrFail(); }
    private function payload(string $path='/services/new-service'): array
    {
        return ['type'=>'service','title'=>'New Service','path'=>$path,'fields'=>['summary'=>'Fictional service.'],'body'=>'','contract_version'=>1];
    }

    public function test_permissions_and_fixture_list(): void
    {
        $this->getJson($this->api)->assertUnauthorized();
        $this->actingAs($this->user('viewer'))->getJson($this->api)->assertForbidden();
        $this->postJson($this->api,$this->payload())->assertForbidden();
        $this->actingAs($this->user('editor'))->getJson($this->api)->assertOk()->assertJsonCount(14,'items')
            ->assertJsonPath('capabilities.can_create',true)->assertHeader('Cache-Control','max-age=0, no-store, private');
        $this->getJson($this->api.'?type=service')->assertOk()->assertJsonCount(3,'items');
        $this->getJson('/api/v1/content-types')->assertOk()->assertJsonCount(4,'types');
        foreach (DemoFixture::items() as $row) {
            $this->getJson($this->api.'/'.$row['id'])->assertOk()->assertJsonPath('path',$row['path'])
                ->assertJsonPath('draft.id',$row['revision_id'])->assertJsonPath('draft.body',$row['body'])
                ->assertJsonPath('published_revision_id',null);
        }
    }

    public function test_create_and_save_typed_metadata_are_immutable_and_exact(): void
    {
        $this->actingAs($this->user('editor'));
        $created=$this->postJson($this->api,$this->payload())->assertCreated()->assertJsonPath('draft.body',KernContentController::EMPTY_BODY)->json();
        $before=DB::table('content_revisions')->count();
        $save=['title'=>'Updated Service','path'=>'/services/updated','fields'=>['summary'=>'Updated summary'],'seo'=>['description'=>'Fictional updated service','noindex'=>true],
            'body'=>$created['draft']['body'],'contract_version'=>1,'base_revision_id'=>$created['draft']['id']];
        $url=$this->api.'/'.$created['id'];
        $updated=$this->postJson($url.'/revisions',$save)->assertCreated()->assertJsonPath('path',$save['path'])
            ->assertJsonPath('fields.summary',$save['fields']['summary'])->assertJsonPath('seo.noindex',true)->json();
        $this->assertSame($before+1,DB::table('content_revisions')->count());
        $this->getJson($url.'/revisions/'.$created['draft']['id'])->assertOk()->assertJsonPath('path','/services/new-service')
            ->assertJsonPath('fields.summary','Fictional service.');
        $this->getJson($url.'/revisions')->assertOk()->assertJsonCount(2,'revisions');
        $this->postJson($url.'/revisions',$save)->assertConflict()->assertJsonPath('latest_revision_id',$updated['draft']['id']);
        $this->assertSame($before+1,DB::table('content_revisions')->count());
        // A never-published draft rename must not reserve the abandoned slug.
        $this->assertFalse(DB::table('content_routes')->where('path','/services/new-service')->exists());
        $this->postJson($this->api,$this->payload())->assertCreated();
        $this->postJson($url.'/archive',['base_revision_id'=>$updated['draft']['id']])->assertForbidden();
        $this->actingAs($this->user('publisher'))->postJson($url.'/archive',['base_revision_id'=>$updated['draft']['id']])
            ->assertOk()->assertJsonPath('status','archived')->assertJsonPath('published_revision_id',null);
        $save['base_revision_id']=$updated['draft']['id'];
        $this->postJson($url.'/revisions',$save)->assertForbidden();
    }

    public function test_reject_route_collisions_reserved_paths_and_unknown_fields(): void
    {
        $this->actingAs($this->user('editor'));
        $before=DB::table('content_revisions')->count();
        foreach (['/services/field-testing','/admin/h','/api','/assets/a','/404','/A','/a/','//a','/a/../b','/a%2fb','https://evil.invalid'] as $path)
            $this->postJson($this->api,$this->payload($path))->assertUnprocessable()->assertJsonValidationErrors('path');
        $bad=$this->payload(); $bad['fields']['unknown']='injected';
        $this->postJson($this->api,$bad)->assertUnprocessable()->assertJsonValidationErrors('fields.unknown');
        $bad=$this->payload(); $bad['seo']=['canonical_path'=>'https://evil.invalid'];
        $this->postJson($this->api,$bad)->assertUnprocessable()->assertJsonValidationErrors('seo.canonical_path');
        $bad=$this->payload(); $bad['body']='<script>alert(1)</script>';
        $this->postJson($this->api,$bad)->assertUnprocessable()->assertJsonValidationErrors('body');
        $this->assertSame($before,DB::table('content_revisions')->count());
    }
}
