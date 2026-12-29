<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Users\UserDirectory;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

final class KernUsersTest extends TestCase
{
    private const API='/api/v1/users';
    protected function setUp():void
    {
        parent::setUp();
        if (DB::getDriverName()!=='pgsql'||DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
    }
    protected function tearDown():void
    {
        if (DB::transactionLevel()>0) DB::rollBack();
        parent::tearDown();
    }
    private function actor(string $role):User {return User::query()->where('email',$role.'@kern.test')->firstOrFail();}
    private function payload(string $email='New.User@example.test',string $role='editor',string $password='Synthetic passphrase 24'):array
    {return ['name'=>'Synthetic account','email'=>$email,'role'=>$role,'password'=>$password,'password_confirmation'=>$password];}

    public function test_publisher_creation_is_canonical_safe_and_never_grants_layout_edit():void
    {
        $publisher=$this->actor('publisher');$this->actingAs($publisher);
        $response=$this->postJson(self::API,$this->payload('  New.User@example.test  ','publisher'));
        $response->assertCreated()->assertJsonPath('email','new.user@example.test')->assertJsonPath('role','publisher')->assertJsonPath('layout_edit',false)
            ->assertJsonStructure(['id','name','email','role','layout_edit','created_at']);
        $item=$response->json();$keys=array_keys($item);sort($keys);$this->assertSame(['created_at','email','id','layout_edit','name','role'],$keys);
        $row=DB::table('users')->where('id',$item['id'])->first();
        $this->assertNotSame('Synthetic passphrase 24',$row->password);
        $this->assertTrue(Hash::check('Synthetic passphrase 24',$row->password));
        $this->assertNull($row->remember_token);$this->assertNull($row->email_verified_at);$this->assertFalse($row->kern_layout_edit);
        $this->assertAuthenticatedAs($publisher);
        $this->postJson(self::API,$this->payload('NEW.USER@example.test'))->assertUnprocessable()->assertJsonValidationErrors('email');
        $this->assertSame(1,DB::table('users')->whereRaw('LOWER(email) = ?', ['new.user@example.test'])->count());
        DB::table('users')->insert(['name'=>'Existing mixed case','email'=>'Legacy.Mixed@example.test','password'=>Hash::make('Synthetic old passphrase'),'kern_role'=>'viewer','kern_layout_edit'=>false]);
        $this->postJson(self::API,$this->payload('legacy.mixed@EXAMPLE.TEST'))->assertUnprocessable()->assertJsonValidationErrors('email');
        $this->assertTrue(DB::table('users')->where('email','Legacy.Mixed@example.test')->exists());
        $list=$this->getJson(self::API.'?q=NEW.USER')->assertOk()->assertJsonPath('total',1)->assertJsonPath('items.0.id',$item['id']);
        $this->assertStringNotContainsString($row->password,$list->getContent());
        $this->getJson(self::API.'?q=%25')->assertOk()->assertJsonPath('total',0);
        $this->getJson(self::API.'?per_page=11')->assertUnprocessable()->assertJsonValidationErrors('per_page');
    }

    public function test_all_nonpublishers_and_unsupported_mutation_paths_are_denied():void
    {
        foreach (['editor','viewer','layout-admin'] as $role) {
            $this->actingAs($this->actor($role));
            $this->getJson(self::API)->assertForbidden();$this->postJson(self::API,$this->payload())->assertForbidden();
            $this->get('/admin/users')->assertForbidden();
        }
        $this->actingAs($this->actor('publisher'));
        $before=DB::table('users')->count();
        foreach (['layout_edit'=>true,'kern_layout_edit'=>true,'kern_role'=>'publisher','id'=>1,'email_verified_at'=>'2026-01-01'] as $key=>$value) {
            $this->postJson(self::API,$this->payload()+[$key=>$value])->assertUnprocessable()->assertJsonValidationErrors('request');
        }
        $this->postJson(self::API,$this->payload('invalid@example.test','admin'))->assertUnprocessable()->assertJsonValidationErrors('role');
        $this->postJson(self::API,$this->payload('invalid@example.test','viewer',str_repeat(' ',14)))->assertUnprocessable()->assertJsonValidationErrors('password');
        $this->postJson(self::API,$this->payload('invalid@example.test','viewer',str_repeat('x',73)))->assertUnprocessable()->assertJsonValidationErrors('password');
        $this->postJson(self::API,array_replace($this->payload(),['password_confirmation'=>'not the same']))->assertUnprocessable()->assertJsonValidationErrors('password_confirmation');
        $this->assertSame($before,DB::table('users')->count());
        $this->patchJson(self::API.'/1',['role'=>'publisher'])->assertNotFound();
        $this->deleteJson(self::API.'/1')->assertNotFound();
    }

    public function test_database_backed_attempt_budget_and_no_secret_echo():void
    {
        $publisher=$this->actor('publisher');$this->actingAs($publisher);
        $repo=app(UserDirectory::class);
        for($i=0;$i<8;$i++) $this->assertSame(0,$repo->reserveAttempt($publisher->id));
        $secret='Synthetic invalid secret 58';
        $response=$this->postJson(self::API,array_replace($this->payload(),['password'=>$secret,'password_confirmation'=>'different']));
        $response->assertUnprocessable()->assertJsonValidationErrors('password_confirmation');
        $this->assertStringNotContainsString($secret,$response->getContent());
        $this->assertSame(0,$repo->reserveAttempt($publisher->id));
        $response=$this->postJson(self::API,$this->payload());$response->assertStatus(429);$this->assertGreaterThan(0,(int)$response->headers->get('Retry-After'));
        $this->assertFalse(DB::table('users')->where('email','new.user@example.test')->exists());
    }
}
