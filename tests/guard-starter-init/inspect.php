<?php
declare(strict_types=1);
// Disposable independent acceptance-only DB receipt. Never point at a site.
if (getenv('GUARD_DISPOSABLE')!=='1'||getenv('DB_DATABASE')!=='kern_test'||getenv('DB_HOST')!=='127.0.0.1'||getenv('APP_ENV')!=='local') throw new RuntimeException('Disposable loopback test required.');
require __DIR__.'/../../vendor/autoload.php';
$app=require __DIR__.'/../../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use Illuminate\Support\Facades\DB;
$mode=$argv[1]??'inspect';
if ($mode!=='inspect') {
    if (!in_array($mode,['archive-home','restore-home-test'],true)) throw new RuntimeException('Unknown test-only operation.');
    DB::transaction(function() use($mode):void {
        \App\Domain\Content\RouteRegistry::lock();
        $id=DB::table('content_routes')->where('path','/')->value('item_id');
        if (!$id||DB::table('site_publication_requests')->exists()||DB::table('content_items')->where('id',$id)->whereNotNull('published_revision_id')->exists()) throw new RuntimeException('Synthetic unpublished test fixture only.');
        DB::table('content_items')->where('id',$id)->update(['status'=>$mode==='archive-home'?'archived':'active']);
    });
}
$items=DB::table('content_items as i')->join('content_revisions as r','r.id','=','i.draft_revision_id')->join('users as u','u.id','=','r.author_id')
    ->orderBy('r.path')->get(['r.path','i.id','i.status','i.draft_revision_id','i.published_revision_id','u.email as author']);
$routes=DB::table('content_routes')->orderBy('path')->get();
echo json_encode(['users'=>DB::table('users')->count(),'items'=>$items,'routes'=>$routes,'revisions'=>DB::table('content_revisions')->count(),'requests'=>DB::table('site_publication_requests')->count()],JSON_THROW_ON_ERROR);
