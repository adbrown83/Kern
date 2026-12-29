<?php
/** Disposable read-only DB proof: never emits passwords or hashes. */
if (getenv('GUARD_DISPOSABLE')!=='1'||getenv('DB_DATABASE')!=='kern_test'||getenv('DB_HOST')!=='127.0.0.1'||getenv('APP_ENV')!=='local') throw new RuntimeException('Disposable loopback test only.');
require __DIR__.'/../../vendor/autoload.php';
$app=require __DIR__.'/../../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
// Explicit legacy case fixture only in the isolated validation run. The
// production user controller must never rewrite an existing account.
if (($argv[1]??null)==='legacy-case') {
    if (DB::table('users')->where('email','viewer@kern.test')->where('kern_role','viewer')->update(['email'=>'Viewer@kern.test'])!==1) throw new RuntimeException('Expected disposable viewer fixture.');
    echo '{}';exit;
}
$checks=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
$result=[];
foreach ($checks as $email=>$password) {
    $row=DB::table('users')->whereRaw('lower(email) = ?',[$email])->first();
    $result[$email]=$row ? ['id'=>$row->id,'role'=>$row->kern_role,'layout_edit'=>(bool)$row->kern_layout_edit,'email'=>$row->email,'hash_verified'=>Hash::check($password,$row->password),'not_plaintext'=>$row->password!==$password] : null;
}
echo json_encode(['count'=>DB::table('users')->count(),'accounts'=>$result],JSON_THROW_ON_ERROR);
