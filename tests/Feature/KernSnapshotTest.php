<?php

namespace Tests\Feature;

use App\Domain\Content\DemoFixture;
use App\Domain\Publishing\SiteSnapshot;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

final class KernSnapshotTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        if (DB::getDriverName()!=='pgsql' || DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
        $this->actingAs(User::query()->where('email','publisher@kern.test')->firstOrFail());
    }
    protected function tearDown(): void
    {
        if (DB::transactionLevel()>0) DB::rollBack();
        parent::tearDown();
    }

    public function test_snapshot_includes_explicit_selection_only_and_keeps_previous_revision_bytes(): void
    {
        $demo=DemoFixture::items();
        $selection=array_map(fn($row)=>['id'=>$row['id'],'revision_id'=>$row['revision_id']],array_slice($demo,0,12));
        $snapshot=app(SiteSnapshot::class)->freeze($selection,[],[]);
        $this->assertCount(12,$snapshot['items']);
        $this->assertNotContains('/news/guard-private',array_column($snapshot['items'],'path'));
        $this->assertNotContains('/kern-fixture',array_column($snapshot['items'],'path'));
        $map=array_column($snapshot['items'],'revision_id','id');
        $service=$demo[3]; $about=$demo[1];
        // Save a newer draft on an unrelated item; then select only service.
        $aboutSave=['title'=>'PRIVATE LATER DRAFT','body'=>$about['body'],'path'=>$about['path'],'fields'=>[],
            'base_revision_id'=>$about['revision_id'],'contract_version'=>1];
        $saved=$this->postJson('/api/v1/content/'.$about['id'].'/revisions',$aboutSave)->assertCreated()->json();
        $serviceSave=['title'=>'Renamed testing','body'=>$service['body'],'path'=>'/services/field-testing-v2',
            'fields'=>$service['fields'],'base_revision_id'=>$service['revision_id'],'contract_version'=>1];
        // Simulate prior live path projection for focused capture test only.
        DB::table('content_routes')->where('path',$service['path'])->update(['ever_published'=>true]);
        $new=$this->postJson('/api/v1/content/'.$service['id'].'/revisions',$serviceSave)->assertCreated()->json();
        $next=app(SiteSnapshot::class)->freeze([['id'=>$service['id'],'revision_id'=>$new['draft']['id']]],[],$map);
        $byId=array_column($next['items'],null,'id');
        $this->assertSame($about['revision_id'],$byId[$about['id']]['revision_id']);
        $this->assertSame($about['title'],$byId[$about['id']]['title']);
        $this->assertNotSame($saved['draft']['id'],$byId[$about['id']]['revision_id']);
        $this->assertSame($new['draft']['id'],$byId[$service['id']]['revision_id']);
        $this->assertSame([['source'=>$service['path'],'destination'=>$serviceSave['path'],'status'=>301]],$next['redirects']);
        try {
            app(SiteSnapshot::class)->freeze([['id'=>$service['id'],'revision_id'=>$service['revision_id']]],[],$map);
            $this->fail('Accepted stale selected revision.');
        } catch (HttpException $e) { $this->assertSame(409,$e->getStatusCode()); }
    }

    public function test_initial_site_requires_explicit_home_and_fallback_and_publisher(): void
    {
        $demo=DemoFixture::items();
        $this->actingAs(User::query()->where('email','editor@kern.test')->firstOrFail());
        $this->postJson('/api/v1/site/publications',['request_id'=>'44444444-4444-4444-8444-444444444444','selection'=>[]])->assertForbidden();
        $this->actingAs(User::query()->where('email','publisher@kern.test')->firstOrFail());
        $latest=$this->getJson('/api/v1/site/publications/latest')->assertOk()->assertHeader('Cache-Control','max-age=0, no-store, private');
        $this->assertSame('null',$latest->getContent());
        $this->postJson('/api/v1/site/publications',['request_id'=>'44444444-4444-4444-8444-444444444444',
            'selection'=>[['id'=>$demo[0]['id'],'revision_id'=>$demo[0]['revision_id']]]])->assertUnprocessable()->assertJsonValidationErrors('selection');
        $this->assertSame(0,DB::table('site_publication_requests')->count());
    }
}
