<?php
/** Test runner only: explicit synthetic users, never normal install data. */
if (getenv('GUARD_DISPOSABLE')!=='1'||getenv('DB_DATABASE')!=='kern_test'||getenv('DB_HOST')!=='127.0.0.1'||getenv('APP_ENV')!=='local') throw new RuntimeException('Disposable loopback test only.');
require __DIR__.'/../../vendor/autoload.php';
$app=require __DIR__.'/../../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
if (config('kern.demo_fixtures')||DB::table('users')->count()||DB::table('content_items')->count()||DB::table('content_revisions')->count()||DB::table('content_routes')->count()||DB::table('site_publication_requests')->count()) throw new RuntimeException('Core-only initialization must remain empty before explicit test actors.');
foreach (['editor'=>'KERN_EDITOR_PASSWORD','publisher'=>'KERN_PUBLISHER_PASSWORD','viewer'=>'KERN_VIEWER_PASSWORD','layout-admin'=>'KERN_LAYOUT_ADMIN_PASSWORD'] as $role=>$key) {
    $password=getenv($key);
    if (!is_string($password)||strlen($password)<12) throw new RuntimeException('Missing disposable actor password.');
    DB::table('users')->insert(['name'=>ucfirst($role).' test actor','email'=>$role.'@kern.test','password'=>Hash::make($password),'kern_role'=>$role==='layout-admin'?'editor':$role,'kern_layout_edit'=>$role==='layout-admin','created_at'=>now(),'updated_at'=>now()]);
}
echo "PASS default core initialization contains no demo content/accounts; deliberately added synthetic test actors.\n";
