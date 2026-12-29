<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Content\DemoFixture;
use App\Domain\Content\Fixture;
use App\Domain\Publishing\BlockStyles;
use App\Domain\Publishing\RenderValidationException;
use App\Domain\Publishing\SiteSnapshot;
use App\Domain\Publishing\SiteReleasePlanner;
use App\Domain\Theme\ThemeRepository;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class KernHeadingDesignTest extends TestCase
{
    protected function setUp():void
    {
        parent::setUp();
        if(DB::getDriverName()!=='pgsql'||DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
        $this->actingAs(User::query()->where('email','publisher@kern.test')->firstOrFail());
    }
    protected function tearDown():void
    {
        if(DB::transactionLevel()>0) DB::rollBack();
        parent::tearDown();
    }
    private function fixture(string $name):string
    {return file_get_contents(base_path('contracts/fixtures/heading-style-exploration/'.$name.'.html'));}

    public function test_body_style_closure_is_exact_and_per_page_preserves_independent_styles():void
    {
        $heading=$this->fixture('native-controls-edited');$reset=$this->fixture('native-controls-reset');
        $gallery=file_get_contents(base_path('contracts/fixtures/kern-gallery-defaultTwo.html'));
        $this->assertTrue(BlockStyles::containsHeadingDesign($heading));
        $this->assertFalse(BlockStyles::containsHeadingDesign($reset));
        $this->assertSame([],BlockStyles::forBodies([$reset]));
        $styles=BlockStyles::forBodies([$heading,$gallery]);
        $this->assertSame(['gallery','heading-design'],array_keys($styles));
        $this->assertSame($styles,BlockStyles::validate(array_reverse($styles,true),[$heading,$gallery]));
        $this->assertSame(['heading-design'=>$styles['heading-design']],BlockStyles::forPage($styles,$heading));
        $this->assertSame(['gallery'=>$styles['gallery']],BlockStyles::forPage($styles,$gallery));
        $this->assertSame([],BlockStyles::forPage($styles,$reset));
        foreach ($styles as $style) {
            $this->assertSame($style['sha256'],hash('sha256',$style['bytes']));
            $this->assertArrayNotHasKey('bytes',BlockStyles::metadata(['record'=>$style])['record']);
        }
        $bad=$styles;$bad['heading-design']['path']='/assets/unapproved.css';
        foreach ([[], $bad, $styles+['extra'=>$styles['gallery']]] as $supplied) {
            try {BlockStyles::validate($supplied,[$heading,$gallery]);$this->fail('Invalid frozen style map accepted.');}
            catch(RenderValidationException $e){$this->assertSame('invalid_block_styles',$e->reason);}
        }
        try {BlockStyles::forPage(['gallery'=>$styles['gallery']],$heading);$this->fail('Missing required page style accepted.');}
        catch(RenderValidationException $e){$this->assertSame('invalid_block_styles',$e->reason);}
    }

    public function test_themed_demo_heading_requires_schema_three_without_registered_media_and_legacy_denies():void
    {
        $heading=$this->fixture('native-controls-edited');
        $legacy=DB::table('content_items')->where('id',Fixture::PAGE_ID)->first();
        $this->postJson('/api/v1/pages/'.Fixture::PAGE_ID.'/revisions',[
            'title'=>'Legacy unsupported style','body'=>$heading,'contract_version'=>1,'base_revision_id'=>$legacy->draft_revision_id,
        ])->assertUnprocessable()->assertJsonValidationErrors('body');
        $created=$this->postJson('/api/v1/content',['type'=>'page','title'=>'Heading style proof','path'=>'/heading-style-proof','fields'=>[],
            'body'=>$heading,'contract_version'=>1])->assertCreated()->json();
        $this->assertSame($heading,$created['draft']['body']);
        $selection=array_map(fn($row)=>['id'=>$row['id'],'revision_id'=>$row['revision_id']],array_slice(DemoFixture::items(),0,12));
        $selection[]=['id'=>$created['id'],'revision_id'=>$created['draft']['id']];
        $package=app(ThemeRepository::class)->package(ThemeRepository::BASE_VERSION);
        $snapshot=app(SiteSnapshot::class)->freeze($selection,[],[],$package);
        $this->assertSame(3,$snapshot['schema_version']);
        $this->assertSame(['heading-design'],array_keys($snapshot['block_styles']));
        $this->assertArrayHasKey('media',$snapshot);
        $this->assertSame($heading,array_column($snapshot['items'],null,'id')[$created['id']]['body']);
        $plan=app(SiteReleasePlanner::class)->validate($snapshot);
        $this->assertSame($snapshot['block_styles'],$plan['block_styles']);
        $style=BlockStyles::headingDesign();
        $this->get($style['path'])->assertOk()->assertHeader('Content-Type','text/css; charset=UTF-8')->assertSee($style['bytes'],false);
        $this->get('/assets/kern-heading-design-'.str_repeat('0',64).'.css')->assertNotFound();
        $this->getJson('/api/v1/content/'.$created['id'].'/context?revision_id='.$created['draft']['id'])->assertOk()
            ->assertJsonPath('context.block_styles.heading-design.sha256',$style['sha256'])
            ->assertJsonPath('context.style_tokens.version',1);
    }
}
