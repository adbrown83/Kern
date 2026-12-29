<?php

namespace Tests\Feature;

use App\Domain\Content\RouteRegistry;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

final class KernDirectoryTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        if (DB::getDriverName()!=='pgsql'||DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
        $this->actingAs(User::query()->where('email','editor@kern.test')->firstOrFail());
    }
    protected function tearDown(): void
    {
        if(DB::transactionLevel()>0) DB::rollBack();
        parent::tearDown();
    }

    public function test_paging_more_than_100_rows_search_tie_break_and_access(): void
    {
        $author=User::query()->where('email','publisher@kern.test')->value('id');
        for($i=1;$i<=125;$i++) {
            $id=(string)Str::uuid(); $revision=(string)Str::uuid();
            $slug=sprintf('directory-test-%03d',$i); $path='/services/'.$slug;
            DB::table('content_items')->insert(['id'=>$id,'slug'=>$slug,'type'=>'service','translation_group_id'=>$id,'status'=>'active','created_at'=>now(),'updated_at'=>now()]);
            DB::table('content_revisions')->insert(['id'=>$revision,'item_id'=>$id,'author_id'=>$author,
                'path'=>$path,'title'=>'Equal title','body'=>"<!-- wp:paragraph -->\n<p>Directory fixture.</p>\n<!-- /wp:paragraph -->",
                'fields'=>json_encode(['summary'=>'Literal % lookup '.$i],JSON_THROW_ON_ERROR),'contract_version'=>1]);
            DB::table('content_items')->where('id',$id)->update(['draft_revision_id'=>$revision]);
            RouteRegistry::reserve($id,$path,null,null);
        }
        $url='/api/v1/content?type=service&q=directory-test&sort=title&direction=asc&per_page=25';
        $ids=[];
        for($p=1;$p<=5;$p++){
            $data=$this->getJson($url.'&page='.$p)->assertOk()->assertJsonPath('pagination.total',125)
                ->assertJsonPath('pagination.last_page',5)->assertJsonCount(25,'items')->json();
            $ids=array_merge($ids,array_column($data['items'],'id'));
        }
        $sorted=$ids; sort($sorted);
        $this->assertSame($sorted,$ids);
        $this->assertCount(125,array_unique($ids));
        $this->getJson($url.'&page=6')->assertOk()->assertJsonCount(0,'items');
        $this->getJson('/api/v1/content?type=service&q=%25&per_page=100')->assertOk()->assertJsonPath('pagination.total',125);
        $this->getJson('/api/v1/content?sort=fields.summary')->assertUnprocessable()->assertJsonValidationErrors('sort');
        $this->getJson('/api/v1/content?per_page=101')->assertUnprocessable()->assertJsonValidationErrors('per_page');
        $this->getJson('/api/v1/content?direction=drop')->assertUnprocessable()->assertJsonValidationErrors('direction');
        $this->actingAs(User::query()->where('email','viewer@kern.test')->firstOrFail())->getJson($url)->assertForbidden();
    }
}
