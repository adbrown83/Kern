<?php
/** Explicit disposable test-only account/session proof; no secret output. */
if (getenv('GUARD_DISPOSABLE')!=='1'||getenv('DB_DATABASE')!=='kern_test'||getenv('DB_HOST')!=='127.0.0.1'||getenv('APP_ENV')!=='local') throw new RuntimeException('Disposable loopback test only.');
require __DIR__.'/../../vendor/autoload.php';
$app=require __DIR__.'/../../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
$input=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
$mode=$input['mode']??'read';
$email=$input['email']??'';
if (!in_array($email,['publisher@kern.test','editor@kern.test','viewer@kern.test','layout-admin@kern.test'],true)) throw new RuntimeException('Only explicit synthetic actor permitted.');
$row=DB::table('users')->where('email',$email)->first();
if (!$row) throw new RuntimeException('Disposable actor missing.');
if ($mode==='remember') { DB::table('users')->where('id',$row->id)->update(['remember_token'=>bin2hex(random_bytes(24))]); }
elseif ($mode==='legacy-password') {
    if ($email!=='layout-admin@kern.test'||!is_string($input['old']??null)) throw new RuntimeException('Explicit synthetic legacy password fixture required.');
    DB::table('users')->where('id',$row->id)->update(['password'=>Hash::make($input['old'])]);
}
elseif ($mode==='capture-sessions') {
    // Emulate only the persistence race in this disposable database; retain
    // exact old authenticated session bytes, never export payloads.
    DB::statement('CREATE TABLE guard_stale_profile_sessions AS SELECT * FROM sessions WHERE user_id = ?',[$row->id]);
}
elseif ($mode==='replay-sessions') {
    // A denied old cookie can have recreated an anonymous session under
    // its former identifier. Replace only captured synthetic IDs.
    DB::statement('DELETE FROM sessions WHERE id IN (SELECT id FROM guard_stale_profile_sessions WHERE user_id = ?)',[$row->id]);
    DB::statement('INSERT INTO sessions (id,user_id,ip_address,user_agent,payload,last_activity) SELECT id,user_id,ip_address,user_agent,payload,last_activity FROM guard_stale_profile_sessions WHERE user_id = ?',[$row->id]);
}
elseif ($mode==='drop-captured-sessions') { DB::statement('DROP TABLE guard_stale_profile_sessions'); }
elseif ($mode==='strip-marker') {
    // Remove only the credential marker from an actual synthetic login.
    // Preserve all other session data, including the authenticated identity.
    if (config('session.serialization')!=='json'||config('session.encrypt')) throw new RuntimeException('Expected disposable JSON session configuration.');
    foreach (DB::table('sessions')->where('user_id',$row->id)->get() as $session) {
        $payload=json_decode(base64_decode($session->payload,true),true,512,JSON_THROW_ON_ERROR);
        if (!is_array($payload)||!is_string($payload['kern_auth_credential']??null)) throw new RuntimeException('Actual credential marker missing.');
        unset($payload['kern_auth_credential']);
        DB::table('sessions')->where('id',$session->id)->update(['payload'=>base64_encode(json_encode($payload,JSON_THROW_ON_ERROR))]);
    }
}
elseif ($mode!=='read') throw new RuntimeException('Unsupported test mode.');
$row=DB::table('users')->where('id',$row->id)->first();
$result=['id'=>$row->id,'role'=>$row->kern_role,'layout_edit'=>(bool)$row->kern_layout_edit,'email'=>$row->email,'name'=>$row->name,'remember_present'=>$row->remember_token!==null,'sessions'=>DB::table('sessions')->where('user_id',$row->id)->count()];
foreach (['old','new'] as $k) if (is_string($input[$k]??null)) {$result[$k.'_hash_matches']=Hash::check($input[$k],$row->password);$result[$k.'_not_plaintext']=$input[$k]!==$row->password;}
echo json_encode($result,JSON_THROW_ON_ERROR);
