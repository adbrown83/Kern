<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domain\Users\OwnAccount;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

final class KernProfileTest extends TestCase
{
    private const API='/api/v1/profile';
    protected function setUp():void
    {
        parent::setUp();
        if(DB::getDriverName()!=='pgsql'||DB::connection()->getDatabaseName()!=='kern_test') $this->fail('Disposable PostgreSQL kern_test required.');
        DB::beginTransaction();
    }
    protected function tearDown():void
    {
        if(DB::transactionLevel()>0) DB::rollBack();
        parent::tearDown();
    }
    private function actor(string $role):User {return User::query()->where('email',$role.'@kern.test')->firstOrFail();}
    private function payload(string $current='synthetic-short',string $next=' Synthetic new passphrase 42 '):array
    {return ['current_password'=>$current,'password'=>$next,'password_confirmation'=>$next];}
    private function setPassword(User $actor):void
    {DB::table('users')->where('id',$actor->id)->update(['password'=>Hash::make('synthetic-short'),'remember_token'=>'Synthetic-remember-token']);}

    public function test_every_authenticated_role_can_read_only_its_own_exact_identity():void
    {
        $this->getJson(self::API)->assertUnauthorized();
        $this->postJson(self::API.'/password',$this->payload())->assertUnauthorized();
        foreach(['publisher','editor','viewer','layout-admin'] as $role){
            $actor=$this->actor($role);$this->actingAs($actor->fresh());
            $this->getJson(self::API)->assertOk()->assertExactJson(['id'=>$actor->id,'name'=>$actor->name,'email'=>$actor->email,
                'role'=>$actor->kern_role,'layout_edit'=>(bool)$actor->kern_layout_edit]);
            $this->getJson(self::API.'?id=1')->assertUnprocessable()->assertJsonValidationErrors('request');
            if($role==='viewer') {
                $this->get('/admin')->assertRedirect('/admin/profile');
                $this->get('/admin/profile')->assertOk();
                $this->getJson('/api/v1/content')->assertForbidden();
                $this->getJson('/api/v1/users')->assertForbidden();
                $this->getJson('/api/v1/layouts')->assertForbidden();
            }
            $this->patchJson(self::API,['role'=>'publisher'])->assertMethodNotAllowed();
        }
    }

    public function test_exact_current_and_new_password_change_only_actor_and_revoke_persisted_sessions():void
    {
        $actor=$this->actor('viewer');$other=$this->actor('publisher');$this->setPassword($actor);
        $before=DB::table('users')->where('id',$actor->id)->first();$otherBefore=DB::table('users')->where('id',$other->id)->first();
        foreach([['profile-test-one',$actor->id],['profile-test-two',$actor->id],['profile-test-other',$other->id]] as [$id,$uid])
            DB::table('sessions')->insert(['id'=>$id,'user_id'=>$uid,'payload'=>base64_encode('synthetic'),'last_activity'=>time()]);
        $this->actingAs($actor->fresh());
        $this->postJson(self::API.'/password',$this->payload('incorrect'))->assertUnprocessable()->assertJsonValidationErrors('current_password');
        $this->assertSame($before->password,DB::table('users')->where('id',$actor->id)->value('password'));
        $this->assertSame(2,DB::table('sessions')->where('user_id',$actor->id)->whereIn('id',['profile-test-one','profile-test-two'])->count());
        $response=$this->postJson(self::API.'/password',$this->payload())->assertOk()->assertExactJson(['message'=>'Password changed. Sign in again.','redirect'=>'/login']);
        $this->assertStringNotContainsString($this->payload()['password'],$response->getContent());
        $after=DB::table('users')->where('id',$actor->id)->first();
        $this->assertTrue(Hash::check($this->payload()['password'],$after->password));
        $this->assertFalse(Hash::check('synthetic-short',$after->password));
        $this->assertNull($after->remember_token);
        foreach(['name','email','kern_role','kern_layout_edit','email_verified_at'] as $field) $this->assertSame($before->$field,$after->$field);
        $this->assertEquals($otherBefore,DB::table('users')->where('id',$other->id)->first());
        $this->assertSame(0,DB::table('sessions')->where('user_id',$actor->id)->count());
        $this->assertTrue(DB::table('sessions')->where('id','profile-test-other')->exists());
        $this->assertGuest();
    }

    public function test_password_policy_exact_same_rejected_and_database_rate_limit():void
    {
        $actor=$this->actor('editor');$next='Synthetic valid previous password';
        DB::table('users')->where('id',$actor->id)->update(['password'=>Hash::make($next)]);
        $this->actingAs($actor->fresh());
        $this->postJson(self::API.'/password',$this->payload($next,$next))->assertUnprocessable()->assertJsonValidationErrors('password');
        $this->postJson(self::API.'/password',$this->payload($next,str_repeat(' ',14)))->assertUnprocessable()->assertJsonValidationErrors('password');
        $this->postJson(self::API.'/password',$this->payload($next,str_repeat('é',37)))->assertUnprocessable()->assertJsonValidationErrors('password');
        $this->postJson(self::API.'/password',$this->payload($next)+['id'=>1])->assertUnprocessable()->assertJsonValidationErrors('request');
        $response=$this->postJson(self::API.'/password',array_replace($this->payload($next),['password_confirmation'=>'mismatch']))->assertUnprocessable()->assertJsonValidationErrors('password_confirmation');
        $this->assertStringNotContainsString($this->payload()['password'],$response->getContent());
        $r=$this->postJson(self::API.'/password',$this->payload($next))->assertStatus(429);
        $this->assertGreaterThan(0,(int)$r->headers->get('Retry-After'));
        $this->assertTrue(Hash::check($next,DB::table('users')->where('id',$actor->id)->value('password')));
    }

    public function test_unsupported_session_store_and_connection_fail_closed_before_password_mutation():void
    {
        $actor=$this->actor('publisher');$this->setPassword($actor);$this->actingAs($actor->fresh());
        $before=DB::table('users')->where('id',$actor->id)->first();
        // A live driver switch in one test process invalidates the emulated session itself.
        // Test the atomic service refusal; the separate actual nonDB runner signs in under
        // that configuration and independently exercises the HTTP 503 response.
        foreach ([['session.driver'=>'file'],['session.driver'=>'database','session.connection'=>'unrelated']] as $configuration) {
            config($configuration);
            try {
                app(OwnAccount::class)->changePassword($actor->id,'synthetic-short','Synthetic valid new password');
                $this->fail('Unsupported session configuration accepted.');
            } catch (\RuntimeException $e) {
                $this->assertSame('Password change unavailable.',$e->getMessage());
            }
            $this->assertEquals($before,DB::table('users')->where('id',$actor->id)->first());
        }
    }

    public function test_invalid_session_table_rolls_back_atomic_password_update():void
    {
        $actor=$this->actor('layout-admin');$this->setPassword($actor);
        $before=DB::table('users')->where('id',$actor->id)->first();
        config(['session.driver'=>'database','session.connection'=>null,'session.table'=>'kern_test_missing_session_table']);
        try {app(OwnAccount::class)->changePassword($actor->id,'synthetic-short','Synthetic valid new password');$this->fail('Missing session table accepted.');}
        catch(\Illuminate\Database\QueryException) {}
        $this->assertEquals($before,DB::table('users')->where('id',$actor->id)->first());
    }

    public function test_missing_or_stale_session_credentials_require_real_reauthentication():void
    {
        $actor=$this->actor('viewer');$this->actingAs($actor);
        $marker=\App\Http\Middleware\RequireCurrentCredential::fingerprint($actor);
        $this->assertNotSame($actor->getAuthPassword(),$marker);
        $this->withSession([\App\Http\Middleware\RequireCurrentCredential::KEY=>'']);
        $this->getJson(self::API)->assertUnauthorized();
        $this->assertGuest();
        DB::table('users')->where('id',$actor->id)->update(['password'=>Hash::make('Synthetic replacement passphrase')]);
        $this->actingAs($actor->fresh())->withSession([\App\Http\Middleware\RequireCurrentCredential::KEY=>$marker]);
        $this->getJson(self::API)->assertUnauthorized();
        $this->assertGuest();
        $this->actingAs($this->actor('editor'))->getJson(self::API)->assertOk();
    }
}
