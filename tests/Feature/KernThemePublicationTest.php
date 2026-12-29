<?php

namespace Tests\Feature;

use App\Domain\Content\DemoFixture;
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\StaticReleaseStore;
use App\Domain\Publishing\ThemePackage;
use App\Domain\Theme\ThemeRepository;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Tests\TestCase;

final class KernThemePublicationTest extends TestCase
{
    private string $root;
    private string $api='/api/v1/site/publications';
    private string $header='/api/v1/layouts/part/header';
    private const HEADER="<!-- wp:paragraph -->\n<p>Authorized shared header override</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:kern/navigation /-->";

    protected function setUp(): void
    {
        parent::setUp();
        if (DB::getDriverName()!=='pgsql'||DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
        $this->root=sys_get_temp_dir().'/kern-theme-test-'.Str::uuid();
        config(['kern.release_root'=>$this->root]);
    }
    protected function tearDown(): void
    {
        if(DB::transactionLevel()>0) DB::rollBack();
        if(isset($this->root)) File::deleteDirectory($this->root);
        parent::tearDown();
    }
    private function role(string $role): void { $this->actingAs(User::query()->where('email',$role.'@kern.test')->firstOrFail()); }
    private function selection(): array { return array_map(fn($r)=>['id'=>$r['id'],'revision_id'=>$r['revision_id']],array_slice(DemoFixture::items(),0,12)); }
    private function publication(array $selection=[],array $layouts=[],?string $version=null): array
    {
        $data=['request_id'=>(string)Str::uuid(),'selection'=>$selection,'archive_ids'=>[],'layout_selection'=>$layouts];
        if ($version!==null) $data['theme_version']=$version;
        return $data;
    }
    private function header(string $rev): array { return ['kind'=>'part','id'=>'header','revision_id'=>$rev]; }
    private function saveHeader(?string $base,string $body=self::HEADER,string $version='0.1.0'): string
    {
        return $this->postJson($this->header.'/revisions',['base_revision_id'=>$base,'body'=>$body,'theme_version'=>$version,'contract_version'=>1])->assertCreated()
            ->assertJsonPath('draft.body',$body)->json('draft.id');
    }
    private function manifest(): array { return (new StaticReleaseStore($this->root,app(BlockRenderer::class)))->active(); }
    private function liveHtml(string $path='index.html'): string { return file_get_contents($this->root.'/current/'.$path); }

    public function test_three_roles_exact_layout_revisions_private_context_and_explicit_live_selection(): void
    {
        $home=DemoFixture::items()[0]; $context='/api/v1/content/'.$home['id'].'/context?revision_id='.$home['revision_id'];
        $this->getJson($this->header)->assertUnauthorized();
        $this->role('editor');
        $this->getJson('/api/v1/site/theme')->assertOk()->assertJsonPath('theme_version','0.1.0')->assertJsonCount(1,'available_versions')
            ->assertJsonPath('capabilities.can_view_layouts',false);
        $this->getJson($this->header)->assertForbidden();
        $this->postJson($this->header.'/revisions',['base_revision_id'=>null,'body'=>self::HEADER,'theme_version'=>'0.1.0','contract_version'=>1])->assertForbidden();
        $original=$this->getJson($context)->assertOk()->assertJsonPath('template_id','home')->assertJsonPath('theme_version','0.1.0')->json('context');
        $this->assertStringNotContainsString('Authorized shared header override',$original['header_html']);
        $this->assertSame($original['stylesheet']['sha256'],hash('sha256',$original['stylesheet']['bytes']));
        $this->role('publisher');
        $this->getJson($this->header)->assertOk()->assertJsonPath('capabilities.can_publish',true)->assertJsonPath('capabilities.can_edit',false);
        $this->postJson($this->header.'/reset',['base_revision_id'=>null,'theme_version'=>'0.1.0'])->assertForbidden();
        $this->role('layout-admin');
        $this->getJson($this->header)->assertOk()->assertJsonPath('capabilities.can_edit',true)->assertJsonPath('capabilities.can_publish',false)
            ->assertJsonPath('draft_revision_id',null);
        $count=DB::table('layout_revisions')->count();
        foreach (['<script>alert(1)</script>','<!-- wp:kern/content /-->','<!-- wp:kern/part {"id":"header"} /-->'] as $invalid) {
            $this->postJson($this->header.'/revisions',['base_revision_id'=>null,'body'=>$invalid,'theme_version'=>'0.1.0','contract_version'=>1])->assertUnprocessable();
        }
        $this->assertSame($count,DB::table('layout_revisions')->count());
        $header=$this->saveHeader(null);
        $this->postJson($this->header.'/revisions',['base_revision_id'=>null,'body'=>self::HEADER,'theme_version'=>'0.1.0','contract_version'=>1])->assertConflict();
        $this->postJson($this->api,$this->publication($this->selection(),[$this->header($header)],'0.1.0'))->assertForbidden();
        $preview=$this->get($this->header.'/revisions/'.$header.'/preview')->assertOk()->assertHeader('Cache-Control','max-age=0, no-store, private')->getContent();
        $this->assertStringContainsString('Authorized shared header override',$preview);
        $this->role('editor');
        $this->getJson($this->header.'/revisions/'.$header.'/preview')->assertForbidden();
        $this->assertSame($original,$this->getJson($context)->assertOk()->json('context'));
        $this->role('publisher');
        $first=$this->postJson($this->api,$this->publication($this->selection(),[],'0.1.0'))->assertOk()->assertJsonPath('status','published')->assertJsonPath('theme_version','0.1.0')->json();
        $this->assertStringNotContainsString('Authorized shared header override',$this->liveHtml());
        $this->assertSame('kern-starter',$this->manifest()['theme']['id']);
        $selected=$this->publication([],[$this->header($header)]);
        $second=$this->postJson($this->api,$selected)->assertOk()->assertJsonPath('status','published')->assertJsonPath('published_layout_revisions.part:header',$header)->json();
        $this->assertSame($header,DB::table('layout_entries')->where('kind','part')->where('entry_id','header')->value('published_revision_id'));
        $this->assertStringContainsString('Authorized shared header override',$this->liveHtml());
        $this->assertStringContainsString('Authorized shared header override',$this->liveHtml('services/index.html'));
        $this->assertSame($first['published_revisions'],$second['published_revisions']);
        $this->postJson($this->api,$selected)->assertOk()->assertJsonPath('release_id',$second['release_id']);
        $this->role('layout-admin');
        $later=$this->saveHeader($header,str_replace('Authorized shared','PRIVATE later',self::HEADER));
        $this->role('editor');
        $current=$this->getJson($context)->assertOk()->json('context');
        $this->assertStringContainsString('Authorized shared header override',$current['header_html']);
        $this->assertStringNotContainsString('PRIVATE later',$current['header_html']);
        $css=$this->get($current['stylesheet']['path'])->assertOk()->getContent();
        $this->assertSame($current['stylesheet']['bytes'],$css);
        $this->role('publisher');
        $this->postJson($this->api,$this->publication([['id'=>$home['id'],'revision_id'=>$home['revision_id']]]))->assertOk()
            ->assertJsonPath('published_layout_revisions.part:header',$header);
        $this->assertSame($later,DB::table('layout_entries')->where('kind','part')->where('entry_id','header')->value('draft_revision_id'));
        $this->assertStringNotContainsString('PRIVATE later',$this->liveHtml());
        $this->assertSame($this->get('/api/v1/content/'.$home['id'].'/revisions/'.$home['revision_id'].'/preview')->assertOk()->getContent(),$this->liveHtml());
    }

    public function test_upgrade_preserves_override_additional_compatible_binding_reset_and_rollback(): void
    {
        $this->role('layout-admin'); $header=$this->saveHeader(null);
        $this->role('publisher');
        $first=$this->postJson($this->api,$this->publication($this->selection(),[$this->header($header)],'0.1.0'))->assertOk()->json();
        $oldHtml=$this->liveHtml(); $oldCss=$this->manifest()['theme']['stylesheet']['sha256'];
        $upgrade=$this->postJson($this->api,$this->publication([],[],'0.2.0'))->assertOk()->assertJsonPath('theme_version','0.2.0')
            ->assertJsonPath('published_layout_revisions.part:header',$header)->json();
        $this->assertStringContainsString('Authorized shared header override',$this->liveHtml());
        $this->assertStringNotContainsString('Updated source header',$this->liveHtml());
        $this->assertNotSame($oldCss,$this->manifest()['theme']['stylesheet']['sha256']);
        $service=DemoFixture::items()[3]; $page=DemoFixture::items()[1]; $staff=DemoFixture::items()[7];
        $this->role('editor');
        $this->assertContains('special',$this->getJson('/api/v1/content/'.$service['id'])->assertOk()->json('allowed_template_ids'));
        $this->assertNotContains('special',$this->getJson('/api/v1/content/'.$staff['id'])->assertOk()->json('allowed_template_ids'));
        $selected=[];
        foreach ([$service,$page,$staff] as $item) {
            $data=['title'=>$item['title'],'body'=>$item['body'],'path'=>$item['path'],'fields'=>$item['fields'],'seo'=>$item['seo'],
                'base_revision_id'=>$item['revision_id'],'contract_version'=>1,'template_id'=>'special'];
            $response=$this->postJson('/api/v1/content/'.$item['id'].'/revisions',$data);
            if($item['id']===$staff['id']) {$response->assertUnprocessable()->assertJsonValidationErrors('template_id');continue;}
            $selected[]=['id'=>$item['id'],'revision_id'=>$response->assertCreated()->assertJsonPath('draft.template_id','special')->json('draft.id')];
        }
        $this->role('publisher');
        $this->postJson($this->api,$this->publication($selected))->assertOk();
        $this->assertStringContainsString('Special compatible layout',$this->liveHtml('services/field-testing/index.html'));
        $this->assertStringContainsString('Special compatible layout',$this->liveHtml('about/index.html'));
        $this->assertSame('special',$this->manifest()['theme']['item_templates']['/about']['id']);
        $this->role('layout-admin');
        $this->getJson($this->header.'?theme_version=0.2.0')->assertOk()->assertJsonPath('source_changed',true);
        $source=app(ThemeRepository::class)->source(app(ThemeRepository::class)->package('0.2.0'),'part','header');
        $reset=$this->postJson($this->header.'/reset',['base_revision_id'=>$header,'theme_version'=>'0.2.0'])->assertCreated()
            ->assertJsonPath('draft.mode','default')->assertJsonPath('draft.body',$source['body'])->assertJsonPath('draft.base_source_sha256',$source['sha256'])->json('draft.id');
        $this->assertNotSame($header,$reset);
        $this->assertStringContainsString('Authorized shared header override',$this->liveHtml());
        $this->role('publisher');
        $release=$this->postJson($this->api,$this->publication([],[$this->header($reset)]))->assertOk()
            ->assertJsonPath('published_layout_revisions.part:header',$reset)->json();
        $this->assertStringContainsString('Updated source header 0.2.0',$this->liveHtml());
        $this->assertStringNotContainsString('Authorized shared header override',$this->liveHtml());
        $restored=$this->postJson('/api/v1/site/rollbacks',['request_id'=>(string)Str::uuid(),'release_id'=>$first['release_id']])->assertOk()
            ->assertJsonPath('theme_version','0.1.0')->assertJsonPath('published_layout_revisions.part:header',$header)->json();
        $this->assertSame($oldHtml,$this->liveHtml());
        $this->assertSame($oldCss,$this->manifest()['theme']['stylesheet']['sha256']);
        $this->assertSame($reset,DB::table('layout_entries')->where('kind','part')->where('entry_id','header')->value('draft_revision_id'));
        $this->assertSame($selected[0]['revision_id'],DB::table('content_items')->where('id',$service['id'])->value('draft_revision_id'));
    }

    public function test_old_default_reset_upgrade_requires_explicit_new_reset_and_immutable_storage(): void
    {
        $this->role('layout-admin');
        $reset=$this->postJson($this->header.'/reset',['base_revision_id'=>null,'theme_version'=>'0.1.0'])->assertCreated()->json('draft.id');
        $this->role('publisher');
        $first=$this->postJson($this->api,$this->publication($this->selection(),[$this->header($reset)],'0.1.0'))->assertOk()->json();
        $old=$this->liveHtml(); $prior=$this->manifest()['theme'];
        $this->postJson($this->api,$this->publication([],[],'0.2.0'))->assertUnprocessable()->assertJsonValidationErrors('layout_selection');
        $this->assertSame($old,$this->liveHtml());
        $this->assertSame($prior,$this->manifest()['theme']);
        $this->role('layout-admin');
        $new=$this->postJson($this->header.'/reset',['base_revision_id'=>$reset,'theme_version'=>'0.2.0'])->assertCreated()->json('draft.id');
        $this->role('publisher');
        $this->postJson($this->api,$this->publication([],[$this->header($new)],'0.2.0'))->assertOk()->assertJsonPath('published_layout_revisions.part:header',$new);
        // SQL-level immutability/own-revision association remain enforced.
        foreach ([
            fn()=>DB::table('theme_versions')->where('version','0.1.0')->update(['digest'=>str_repeat('0',64)]),
            fn()=>DB::table('layout_revisions')->where('id',$new)->update(['body'=>'tampered']),
            fn()=>DB::table('layout_revisions')->where('id',$reset)->delete(),
        ] as $attempt) {
            try { DB::transaction($attempt); $this->fail('Immutable mutation accepted'); }
            catch(QueryException $e) {$this->assertSame('55000',$e->errorInfo[0]);}
        }
        try { DB::transaction(fn()=>DB::table('layout_entries')->where('kind','part')->where('entry_id','footer')->update(['draft_revision_id'=>$new])); $this->fail('Cross-entry pointer accepted'); }
        catch(QueryException $e){$this->assertSame('23503',$e->errorInfo[0]);}
        $this->assertSame('0.1.0',DB::table('layout_revisions')->where('id',$reset)->value('base_theme_version'));
    }

    public function test_import_version_immutability_and_missing_selected_template_blocks_upgrade(): void
    {
        $repository=app(ThemeRepository::class);$package=$repository->package('0.2.0');
        $this->assertFalse($repository->import($package)['installed']);
        $changed=$package;
        $file='parts/header.html'; $changed['files'][$file]=self::HEADER;
        $changed['manifest']['sha256'][$file]=hash('sha256',$changed['files'][$file]);
        $changed['digest']=ThemePackage::digest($changed['manifest'],$changed['files']);
        try {$repository->import($changed);$this->fail('Mutable reused theme version accepted.');}
        catch(\InvalidArgumentException){$this->assertSame($package['digest'],$repository->package('0.2.0')['digest']);}
        $removed=$package;
        $removed['manifest']['version']='0.3.0';
        $removed['manifest']['templates']=array_values(array_filter($removed['manifest']['templates'],fn($row)=>$row['id']!=='special'));
        unset($removed['files']['templates/special.html'],$removed['manifest']['sha256']['templates/special.html']);
        $removed['digest']=ThemePackage::digest($removed['manifest'],$removed['files']);
        $this->assertTrue($repository->import($removed)['installed']);
        $this->role('publisher');
        $this->postJson($this->api,$this->publication($this->selection(),[],'0.2.0'))->assertOk();
        $item=DemoFixture::items()[1];
        $r=$this->postJson('/api/v1/content/'.$item['id'].'/revisions',[
            'title'=>$item['title'],'body'=>$item['body'],'path'=>$item['path'],'fields'=>$item['fields'],'seo'=>$item['seo'],
            'base_revision_id'=>$item['revision_id'],'contract_version'=>1,'template_id'=>'special'])->assertCreated()->json('draft.id');
        $this->postJson($this->api,$this->publication([['id'=>$item['id'],'revision_id'=>$r]]))->assertOk();
        $prior=$this->manifest(); $bytes=$this->liveHtml('about/index.html');
        $this->postJson($this->api,$this->publication([],[],'0.3.0'))->assertUnprocessable()->assertJsonValidationErrors('selection');
        $this->assertSame($prior,$this->manifest());
        $this->assertSame($bytes,$this->liveHtml('about/index.html'));
    }
}
