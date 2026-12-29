<?php

namespace Tests\Feature;

use App\Domain\Content\DemoFixture;
use App\Domain\Content\Fixture;
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\SiteSnapshot;
use App\Domain\Publishing\StaticReleaseStore;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Tests\TestCase;

final class KernSitePublicationTest extends TestCase
{
    private string $root;
    private string $api='/api/v1/site/publications';
    protected function setUp(): void
    {
        parent::setUp();
        if (DB::getDriverName()!=='pgsql'||DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
        $this->root=sys_get_temp_dir().'/kern-site-publication-test-'.Str::uuid();
        config(['kern.release_root'=>$this->root]);
        $this->actingAs(User::query()->where('email','publisher@kern.test')->firstOrFail());
    }
    protected function tearDown(): void
    {
        if(DB::transactionLevel()>0) DB::rollBack();
        if(isset($this->root)) File::deleteDirectory($this->root);
        parent::tearDown();
    }
    private function selection(): array
    {
        return array_map(fn($r)=>['id'=>$r['id'],'revision_id'=>$r['revision_id']],array_slice(DemoFixture::items(),0,12));
    }
    private function request(array $selection,array $archive=[]): array
    {
        return ['request_id'=>(string)Str::uuid(),'selection'=>$selection,'archive_ids'=>$archive];
    }
    private function save(array $item,string $title,?string $path=null,?array $seo=null): string
    {
        $input=['title'=>$title,'body'=>$item['body'],'contract_version'=>1,'base_revision_id'=>$item['revision_id'],
            'path'=>$path??$item['path'],'fields'=>$item['fields'],'seo'=>$seo??$item['seo']];
        return $this->postJson('/api/v1/content/'.$item['id'].'/revisions',$input)->assertCreated()->json('draft.id');
    }
    private function manifest(): array { return (new StaticReleaseStore($this->root,app(BlockRenderer::class)))->active(); }

    public function test_real_site_release_exact_selection_rename_reconcile_and_rollback(): void
    {
        $demo=DemoFixture::items();
        $first=$this->request($this->selection());
        $receipt=$this->postJson($this->api,$first)->assertOk()->assertJsonPath('status','published')->json();
        $this->assertCount(12,$receipt['published_revisions']);
        $this->assertSame($receipt['release_id'],$receipt['active_release_id']);
        $this->assertFileExists($this->root.'/current/index.html');
        $this->assertFileExists($this->root.'/current/services/field-testing/index.html');
        $this->assertFileDoesNotExist($this->root.'/current/news/guard-private/index.html');
        $this->assertStringNotContainsString('/news/guard-private',file_get_contents($this->root.'/current/sitemap.xml'));
        $preview=$this->get('/api/v1/content/'.$demo[3]['id'].'/revisions/'.$demo[3]['revision_id'].'/preview')
            ->assertOk()->assertHeader('Cache-Control','max-age=0, no-store, private')->getContent();
        $this->assertSame(file_get_contents($this->root.'/current/services/field-testing/index.html'),$preview);
        $oldHome=file_get_contents($this->root.'/current/index.html');
        $this->postJson($this->api,$first)->assertOk()->assertJsonPath('release_id',$receipt['release_id']);
        $this->assertSame(1,DB::table('site_publication_requests')->count());
        // Simulate DB projection loss after verified activation.
        DB::table('content_items')->update(['published_revision_id'=>null]);
        $this->getJson($this->api.'/latest')->assertOk()->assertJsonPath('status','published');
        $this->assertSame(12,DB::table('content_items')->whereNotNull('published_revision_id')->count());
        $private=$this->save($demo[1],'PRIVATE UNRELATED DRAFT');
        $new=$this->save($demo[3],'New Service Name','/services/field-testing-v2');
        $second=$this->request([['id'=>$demo[3]['id'],'revision_id'=>$new]]);
        $updated=$this->postJson($this->api,$second)->assertOk()->assertJsonPath('status','published')->json();
        $this->assertSame($demo[1]['revision_id'],$updated['published_revisions'][$demo[1]['id']]);
        $this->assertSame($new,$updated['published_revisions'][$demo[3]['id']]);
        $this->assertSame($private,DB::table('content_items')->where('id',$demo[1]['id'])->value('draft_revision_id'));
        $this->assertStringNotContainsString('PRIVATE UNRELATED DRAFT',file_get_contents($this->root.'/current/about/index.html'));
        $this->assertFileDoesNotExist($this->root.'/current/services/field-testing/index.html');
        $this->assertFileExists($this->root.'/current/services/field-testing-v2/index.html');
        $this->assertSame(['status'=>301,'location'=>'/services/field-testing-v2'],$this->manifest()['redirects']['/services/field-testing']);
        $this->postJson($this->api,$first)->assertUnprocessable()->assertJsonPath('active_release_id',$updated['release_id']);
        $this->postJson('/api/v1/pages/'.Fixture::PAGE_ID.'/publish',[
            'revision_id'=>Fixture::REVISION_ID,'request_id'=>(string)Str::uuid()])->assertConflict();
        $rollback=['request_id'=>(string)Str::uuid(),'release_id'=>$receipt['release_id']];
        $rolled=$this->postJson('/api/v1/site/rollbacks',$rollback)->assertOk()->assertJsonPath('status','published')->json();
        $this->assertSame($receipt['snapshot_id'],$rolled['snapshot_id']);
        $this->assertNotSame($receipt['release_id'],$rolled['release_id']);
        $this->assertSame($receipt['published_revisions'],$rolled['published_revisions']);
        $this->assertSame($oldHome,file_get_contents($this->root.'/current/index.html'));
        $this->assertSame($new,DB::table('content_items')->where('id',$demo[3]['id'])->value('draft_revision_id'));
        $this->postJson('/api/v1/site/rollbacks',$rollback)->assertOk()->assertJsonPath('release_id',$rolled['release_id']);
        $this->assertTrue((bool)DB::table('content_routes')->where('path','/services/field-testing-v2')->value('ever_published'));
    }

    public function test_historical_alias_reclaimed_as_draft_then_moved_remains_reserved(): void
    {
        $demo=DemoFixture::items(); $service=$demo[3]; $a=$service['path'];
        $this->postJson($this->api,$this->request($this->selection()))->assertOk();
        $b=$this->save($service,'B','/services/path-b');
        $this->postJson($this->api,$this->request([['id'=>$service['id'],'revision_id'=>$b]]))->assertOk();
        $service['revision_id']=$b;
        $reclaim=$this->save($service,'Reclaim A',$a);
        $service['revision_id']=$reclaim;
        $c=$this->save($service,'C','/services/path-c');
        $this->assertSame('retained',DB::table('content_routes')->where('path',$a)->value('kind'));
        $this->assertTrue((bool)DB::table('content_routes')->where('path',$a)->value('ever_published'));
        $this->postJson('/api/v1/content',['type'=>'page','title'=>'Competing route','path'=>$a,'fields'=>[],'body'=>'','contract_version'=>1])
            ->assertUnprocessable()->assertJsonValidationErrors('path');
        $this->assertSame(['status'=>301,'location'=>'/services/path-b'],$this->manifest()['redirects'][$a]);
        $this->postJson($this->api,$this->request([['id'=>$service['id'],'revision_id'=>$c]]))->assertOk();
        $manifest=$this->manifest();
        $this->assertSame(['status'=>301,'location'=>'/services/path-c'],$manifest['redirects'][$a]);
        $this->assertSame(['status'=>301,'location'=>'/services/path-c'],$manifest['redirects']['/services/path-b']);
    }

    public function test_failed_release_keeps_live_exact_bytes_and_auth_archive_explicit(): void
    {
        $first=$this->postJson($this->api,$this->request($this->selection()))->assertOk()->json();
        $old=file_get_contents($this->root.'/current/index.html');
        $demo=DemoFixture::items(); $service=$demo[3];
        $new=$this->save($service,'Changed service');
        $selection=[['id'=>$service['id'],'revision_id'=>$new]];
        $media=config('kern.fixture_media');
        config(['kern.fixture_media'=>[Fixture::MEDIA_PATH=>['width'=>63,'height'=>64]]]);
        $failed=$this->postJson($this->api,$this->request($selection))->assertUnprocessable()->assertJsonPath('status','failed')
            ->assertJsonPath('active_release_id',$first['release_id'])->json();
        $this->assertSame($old,file_get_contents($this->root.'/current/index.html'));
        config(['kern.fixture_media'=>$media]);
        $next=$this->postJson($this->api,$this->request($selection))->assertOk()->assertJsonPath('status','published')->json();
        $this->assertSame($new,$next['published_revisions'][$service['id']]);
        // Archive an unlinked newly published staff page; seeded directory
        // links remain resolved and renderer rejects dangling links elsewhere.
        $staff=$this->postJson('/api/v1/content',['type'=>'staff','title'=>'Archive sample','path'=>'/staff/archive-sample',
            'fields'=>['role'=>'Synthetic role'],'body'=>'<!-- wp:paragraph -->'."\n<p>Sample staff.</p>\n<!-- /wp:paragraph -->",'contract_version'=>1])
            ->assertCreated()->json();
        $staffId=$staff['id']; $staffRev=$staff['draft']['id'];
        $this->postJson($this->api,$this->request([['id'=>$staffId,'revision_id'=>$staffRev]]))->assertOk();
        $this->postJson('/api/v1/content/'.$staffId.'/archive',['base_revision_id'=>$staffRev])->assertOk()
            ->assertJsonPath('status','archived')->assertJsonPath('published_revision_id',$staffRev);
        $this->assertFileExists($this->root.'/current/staff/archive-sample/index.html');
        $gone=$this->postJson($this->api,$this->request([],[$staffId]))->assertOk()->json();
        $this->assertArrayNotHasKey($staffId,$gone['published_revisions']);
        $this->assertFileDoesNotExist($this->root.'/current/staff/archive-sample/index.html');
    }

    public function test_interrupted_before_build_is_terminal_failed_without_changing_active_origin(): void
    {
        $first=$this->postJson($this->api,$this->request($this->selection()))->assertOk()->json();
        $old=file_get_contents($this->root.'/current/index.html');
        $previous=DB::table('site_publication_requests')->first();
        $id=(string)Str::uuid(); $snapshot=(string)Str::uuid();
        // Represent a real persisted request interrupted before filesystem
        // registration. The status entry point must detect exclusive orphan.
        DB::table('site_publication_requests')->insert([
            'request_id'=>$id,'snapshot_id'=>$snapshot,'kind'=>'publish','fingerprint'=>str_repeat('a',64),
            'snapshot'=>$previous->snapshot,'selection'=>'[]','archive_ids'=>'[]','author_id'=>$previous->author_id,
            'theme_sha256'=>$previous->theme_sha256,'image_sha256'=>$previous->image_sha256,'media_metadata'=>$previous->media_metadata,
        ]);
        $this->getJson($this->api.'/'.$id)->assertOk()->assertJsonPath('status','failed')->assertJsonPath('error_reason','interrupted_before_build')
            ->assertJsonPath('active_release_id',$first['release_id']);
        $this->assertSame($old,file_get_contents($this->root.'/current/index.html'));
    }
}
