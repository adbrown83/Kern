<?php

namespace Tests\Feature;

use App\Domain\Media\ImageProcessor;
use App\Domain\Media\MediaRepository;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

final class KernMediaTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        if (DB::getDriverName()!=='pgsql'||DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
    }
    protected function tearDown(): void
    {
        if (DB::transactionLevel()>0) DB::rollBack();
        parent::tearDown();
    }
    private function actor(): int {return (int)DB::table('users')->where('email','editor@kern.test')->value('id');}
    private function png(int $w,int $h,int $rgb): string
    {
        $chunk=fn($tag,$data)=>pack('N',strlen($data)).$tag.$data.pack('N',crc32($tag.$data));
        $row="\0".str_repeat(substr(pack('N',$rgb),1),$w);
        return "\x89PNG\r\n\x1a\n".$chunk('IHDR',pack('NNCCCCC',$w,$h,8,2,0,0,0)).$chunk('IDAT',gzcompress(str_repeat($row,$h))).$chunk('IEND','');
    }
    public function test_native_decode_immutable_registry_dedup_and_namespaced_membership(): void
    {
        $processor=app(ImageProcessor::class);$repo=app(MediaRepository::class);$author=$this->actor();
        $first=$processor->process($this->png(640,320,0x287850));$second=$processor->process($this->png(960,480,0x287850));
        $one=$repo->import($first,'First','Green plane',$author);$two=$repo->import($second,'Second','Green plane two',$author);
        $this->assertTrue($one['created']);$this->assertTrue($two['created']);
        $a=$one['item'];$b=$two['item'];$this->assertNotSame($a['id'],$b['id']);
        $duplicate=$repo->import($first,'Different title','Not replacement',$author);
        $this->assertFalse($duplicate['created']);$this->assertSame($a,$duplicate['item']);
        $this->assertSame([320],array_column($a['renditions'],'width'));
        $this->assertSame([320,768],array_column($b['renditions'],'width'));
        $this->assertSame($a['renditions'][0]['sha256'],$b['renditions'][0]['sha256']);
        $this->assertNotSame($a['renditions'][0]['path'],$b['renditions'][0]['path']);
        $this->assertNull($repo->readRendition($a['original_sha256'],$b['renditions'][1]['sha256'],'png'));
        $this->assertSame($a['id'],$repo->readRendition($a['original_sha256'],$a['renditions'][0]['sha256'],'png')['id']);
        $this->assertSame($b['id'],$repo->readRendition($b['original_sha256'],$b['renditions'][0]['sha256'],'png')['id']);
        $this->assertSame(4,DB::table('media_blobs')->count());
        $this->assertTrue($repo->retire($a['id'],$author)['retired']);
        $this->assertTrue($repo->retire($a['id'],$author)['retired']);
        $this->assertSame(1,DB::table('media_retirements')->count());
        $this->assertSame(1,$repo->list('','active',1,25)['pagination']['total']);
        $this->assertSame(1,$repo->list('','retired',1,25)['pagination']['total']);
        $this->assertNotNull($repo->readRendition($a['original_sha256'],$a['original_sha256'],'png'));
        foreach (['media_blobs','media_assets','media_renditions','media_retirements'] as $table) {
            DB::beginTransaction();
            try {DB::table($table)->delete();$this->fail('Immutable media delete accepted.');}
            catch (QueryException) {$this->assertTrue(true);}
            finally {DB::rollBack();}
        }
        DB::beginTransaction();
        try {DB::table('media_assets')->where('id',$a['id'])->update(['title'=>'Mutation']);$this->fail('Immutable metadata update accepted.');}
        catch (QueryException) {$this->assertTrue(true);}
        finally {DB::rollBack();}
        $this->assertSame('First',$repo->show($a['id'])['title']);
    }
    public function test_capacity_exact_boundaries_and_database_asset_quota(): void
    {
        MediaRepository::assertCapacity(499,MediaRepository::MAX_LIBRARY_BYTES-1,1);
        foreach ([[500,0,0],[499,MediaRepository::MAX_LIBRARY_BYTES-1,2]] as $args) {
            try {MediaRepository::assertCapacity(...$args);$this->fail('Quota accepted.');}
            catch (ValidationException) {$this->assertTrue(true);}
        }
        // Actual distinct valid 1x1 PNG bytes provide inexpensive DB quota setup,
        // independent of running a decoder process 500 times.
        $author=$this->actor();
        for ($i=0;$i<MediaRepository::MAX_ASSETS;$i++) {
            $bytes=$this->png(1,1,$i);$sha=hash('sha256',$bytes);
            DB::insert("INSERT INTO media_blobs(sha256,mime,width,height,size,bytes) VALUES (?,'image/png',1,1,?,decode(?,'base64'))",[$sha,strlen($bytes),base64_encode($bytes)]);
            DB::table('media_assets')->insert(['original_sha256'=>$sha,'title'=>'Synthetic quota','default_alt'=>'','author_id'=>$author]);
        }
        $this->assertSame(MediaRepository::MAX_ASSETS,DB::table('media_assets')->count());
        $new=app(ImageProcessor::class)->process($this->png(2,2,0x206040));
        try {app(MediaRepository::class)->import($new,'Over quota','',$author);$this->fail('Asset quota accepted.');}
        catch (ValidationException) {$this->assertTrue(true);}
        $this->assertSame(MediaRepository::MAX_ASSETS,DB::table('media_assets')->count());
    }
    /** Actual stock-generated fixture controls remain revision-owned; no media row mutation. */
    public function test_image_control_revisions_preserve_one_immutable_media_identity(): void
    {
        $repo=app(MediaRepository::class);
        $processed=app(ImageProcessor::class)->process($this->png(640,320,0x276f93));
        $asset=$repo->import($processed,'Shared raster','Suggested description',$this->actor())['item'];
        $this->actingAs(\App\Models\User::query()->where('email','editor@kern.test')->firstOrFail());
        $fixture=function(string $name) use($asset):string {
            $body=file_get_contents(base_path('contracts/fixtures/kern-image-control-'.$name.'.html'));
            $this->assertIsString($body);
            $original='5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e';
            return str_replace(['/media/'.$original.'/'.$original.'.png','"id":42','wp-image-42'],[$asset['src'],'"id":'.$asset['id'],'wp-image-'.$asset['id']],$body);
        };
        $first=$fixture('widthCrop');$second=$fixture('cropContain');
        $body=$first."\n\n".$second;
        $created=$this->postJson('/api/v1/content',['type'=>'page','title'=>'Independent image uses','path'=>'/guard-image-controls-native','body'=>$body,'fields'=>[],'contract_version'=>1])->assertCreated()->assertJsonPath('draft.body',$body)->json();
        $baselineMap=$repo->mapForBodies([$body]);$baselineBytes=$repo->bytesForMap($baselineMap);
        $beforeRevisions=DB::table('content_revisions')->where('item_id',$created['id'])->count();
        $next=$fixture('custom')."\n\n".$second;
        $save=['title'=>$created['title'],'path'=>$created['path'],'body'=>$next,'fields'=>[],'seo'=>[],'contract_version'=>1,'base_revision_id'=>$created['draft']['id']];
        $updated=$this->postJson('/api/v1/content/'.$created['id'].'/revisions',$save)->assertCreated()->assertJsonPath('draft.body',$next)->assertJsonPath('published_revision_id',null)->json();
        $this->assertNotSame($created['draft']['id'],$updated['draft']['id']);
        $this->assertSame($body,DB::table('content_revisions')->where('id',$created['draft']['id'])->value('body'));
        $this->assertSame($next,DB::table('content_revisions')->where('id',$updated['draft']['id'])->value('body'));
        $this->assertSame($beforeRevisions+1,DB::table('content_revisions')->where('item_id',$created['id'])->count());
        $this->assertSame($baselineMap,$repo->mapForBodies([$next]));
        $this->assertSame($baselineBytes,$repo->bytesForMap($repo->mapForBodies([$next])));
        $this->assertSame($asset,$repo->show($asset['id']));
        $this->assertSame(1,DB::table('media_assets')->count());
        $save['base_revision_id']=$updated['draft']['id'];
        $save['body']=str_replace('object-position:25% 75%','object-position:99% 99%',$next);
        $this->assertNotSame($next,$save['body']);
        $this->postJson('/api/v1/content/'.$created['id'].'/revisions',$save)->assertUnprocessable()->assertJsonValidationErrors('body');
        $this->assertSame($updated['draft']['id'],DB::table('content_items')->where('id',$created['id'])->value('draft_revision_id'));
        $this->assertSame($beforeRevisions+1,DB::table('content_revisions')->where('item_id',$created['id'])->count());
    }
    /** Gallery occurrence order is revision-owned; only distinct approved asset bytes freeze. */
    public function test_native_gallery_revisions_freeze_exact_asset_closure_and_core_css(): void
    {
        $repo=app(MediaRepository::class); $processor=app(ImageProcessor::class);
        $a=$repo->import($processor->process($this->png(640,320,0x3d7152)),'First gallery raster','First default',$this->actor())['item'];
        $b=$repo->import($processor->process($this->png(960,480,0x255b83)),'Second gallery raster','Second default',$this->actor())['item'];
        $private=$repo->import($processor->process($this->png(12,12,0x935122)),'Unselected raster','Private default',$this->actor())['item'];
        $this->actingAs(\App\Models\User::query()->where('email','editor@kern.test')->firstOrFail());
        $fixture=function(string $name) use($a,$b):string {
            $body=file_get_contents(base_path('contracts/fixtures/kern-gallery-'.$name.'.html'));
            $this->assertIsString($body);
            $first='5f850cb9de1cb25c34561b1cafebe022fcea2b23299de8fc839aea189ddaf45e';
            $second='2459cc10f911534dcf3f5147203beb3c2ca9e43a02eb513fcc923f9123f82df1';
            return strtr($body,[
                '/media/'.$first.'/'.$first.'.png'=>$a['src'],
                '/media/'.$second.'/'.$second.'.png'=>$b['src'],
                '"id":42'=>'"id":'.$a['id'],'wp-image-42'=>'wp-image-'.$a['id'],
                '"id":77'=>'"id":'.$b['id'],'wp-image-77'=>'wp-image-'.$b['id'],
            ]);
        };
        $body=$fixture('threeRepeat'); $next=$fixture('cropPosition');
        $created=$this->postJson('/api/v1/content',['type'=>'page','title'=>'Ordered Gallery','path'=>'/guard-native-gallery','body'=>$body,'fields'=>[],'contract_version'=>1])->assertCreated()->assertJsonPath('draft.body',$body)->json();
        $map=$repo->mapForBodies([$body]); $bytes=$repo->bytesForMap($map);
        $ids=array_unique(array_column(array_filter($map,fn($path)=>str_starts_with($path,'/media/'),ARRAY_FILTER_USE_KEY),'id'));
        sort($ids); $expected=[$a['id'],$b['id']]; sort($expected);
        $this->assertSame($expected,$ids);
        $this->assertArrayNotHasKey($private['src'],$map);
        $this->assertSame($map,$repo->mapForBodies([$next]));
        $this->assertSame($bytes,$repo->bytesForMap($repo->mapForBodies([$next])));
        $styles=\App\Domain\Publishing\BlockStyles::forBodies([$body]);
        $this->assertSame($styles,\App\Domain\Publishing\BlockStyles::validate($styles,[$next]));
        $this->assertSame([],\App\Domain\Publishing\BlockStyles::forBodies(['<!-- wp:paragraph --><p>Simple text</p><!-- /wp:paragraph -->']));
        $css=$styles['gallery'];
        $this->assertSame(hash('sha256',$css['bytes']),$css['sha256']);
        $this->get($css['path'])->assertOk()->assertHeader('Content-Type','text/css; charset=UTF-8')->assertContent($css['bytes']);
        $this->get('/assets/kern-gallery-'.str_repeat('0',64).'.css')->assertNotFound();
        $corrupt=$styles; $corrupt['gallery']['bytes'].=' ';
        try {\App\Domain\Publishing\BlockStyles::validate($corrupt,[$body]);$this->fail('Changed stylesheet accepted.');}
        catch (\App\Domain\Publishing\RenderValidationException) {$this->assertTrue(true);}
        try {\App\Domain\Publishing\BlockStyles::validate($styles,['<!-- wp:paragraph --><p>Plain</p><!-- /wp:paragraph -->']);$this->fail('Unselected stylesheet accepted.');}
        catch (\App\Domain\Publishing\RenderValidationException) {$this->assertTrue(true);}
        $before=DB::table('content_revisions')->where('item_id',$created['id'])->count();
        $save=['title'=>$created['title'],'path'=>$created['path'],'body'=>$next,'fields'=>[],'seo'=>[],'contract_version'=>1,'base_revision_id'=>$created['draft']['id']];
        $updated=$this->postJson('/api/v1/content/'.$created['id'].'/revisions',$save)->assertCreated()->assertJsonPath('draft.body',$next)->assertJsonPath('published_revision_id',null)->json();
        $this->assertNotSame($created['draft']['id'],$updated['draft']['id']);
        $this->assertSame($body,DB::table('content_revisions')->where('id',$created['draft']['id'])->value('body'));
        $this->assertSame($before+1,DB::table('content_revisions')->where('item_id',$created['id'])->count());
        $this->assertSame($a,$repo->show($a['id'])); $this->assertSame($b,$repo->show($b['id']));
        $save['base_revision_id']=$updated['draft']['id'];
        $save['body']=str_replace($a['src'],$private['src'],$next);
        $this->postJson('/api/v1/content/'.$created['id'].'/revisions',$save)->assertUnprocessable()->assertJsonValidationErrors('body');
        $this->assertSame($updated['draft']['id'],DB::table('content_items')->where('id',$created['id'])->value('draft_revision_id'));
        $this->assertSame($before+1,DB::table('content_revisions')->where('item_id',$created['id'])->count());
    }

    public function test_configured_upload_limits_are_exact_lower_only_and_fail_closed(): void
    {
        $defaults=config('kern.media_limits');
        $this->assertSame(['max_upload_bytes'=>8388608,'max_dimension'=>4096,'max_pixels'=>16777216],\App\Domain\Media\MediaLimits::configured()->resource());
        $this->actingAs(\App\Models\User::query()->where('email','editor@kern.test')->firstOrFail());
        $png=$this->png(8,6,0x145678);
        $file=fn()=>\Illuminate\Http\UploadedFile::fake()->createWithContent('synthetic.png',$png);
        $upload=fn()=>$this->post('/api/v1/media',['title'=>'Configured limit','default_alt'=>'','file'=>$file()],['Accept'=>'application/json']);
        try {
            $valid=['max_upload_bytes'=>(string)strlen($png),'max_dimension'=>'8','max_pixels'=>'48'];
            config(['kern.media_limits'=>$valid]);
            $expected=['max_upload_bytes'=>strlen($png),'max_dimension'=>8,'max_pixels'=>48];
            $this->getJson('/api/v1/media/limits')->assertOk()->assertExactJson($expected);
            $this->getJson('/api/v1/media')->assertOk()->assertJsonPath('limits',$expected);
            $asset=$upload()->assertCreated()->json();
            $this->assertSame(1,DB::table('media_assets')->count());
            foreach (['max_upload_bytes'=>(string)(strlen($png)-1),'max_dimension'=>'7','max_pixels'=>'47'] as $key=>$value) {
                config(['kern.media_limits'=>array_replace($valid,[$key=>$value])]);
                $upload()->assertUnprocessable()->assertJsonValidationErrors('file');
                try {app(ImageProcessor::class)->process($png);$this->fail('Decoder accepted over configured limit.');}
                catch (ValidationException) {$this->assertTrue(true);}
                $this->assertSame(1,DB::table('media_assets')->count());
                $this->getJson('/api/v1/media/'.$asset['id'])->assertOk()->assertJsonPath('original_sha256',$asset['original_sha256']);
            }
            $invalid=[
                ['max_upload_bytes','0'],['max_upload_bytes','8388609'],['max_upload_bytes','1e3'],['max_upload_bytes',' 1024'],
                ['max_dimension','4097'],['max_dimension','8.5'],['max_dimension',false],['max_dimension',null],
                ['max_pixels','16777217'],['max_pixels','-1'],['max_pixels','999999999999999999'],
            ];
            foreach ($invalid as $index=>[$key,$value]) {
                // Keep real per-actor rate limiting intact; split the matrix across
                // the two explicitly authorized synthetic upload actors.
                if ($index===7) $this->actingAs(\App\Models\User::query()->where('email','publisher@kern.test')->firstOrFail());
                config(['kern.media_limits'=>array_replace($valid,[$key=>$value])]);
                try {\App\Domain\Media\MediaLimits::configured();$this->fail('Invalid policy accepted.');}
                catch (\InvalidArgumentException) {$this->assertTrue(true);}
                $this->getJson('/api/v1/media/limits')->assertStatus(503);
                $this->getJson('/api/v1/media')->assertStatus(503);
                $upload()->assertStatus(503);
                $this->assertSame(1,DB::table('media_assets')->count());
            }
            // A configuration error cannot damage previously approved media.
            $this->getJson('/api/v1/media/'.$asset['id'])->assertOk()->assertJsonPath('id',$asset['id']);
        } finally { config(['kern.media_limits'=>$defaults]); }
    }
}
