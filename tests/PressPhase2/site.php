<?php

declare(strict_types=1);

use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\SiteReleasePlanner;
use App\Domain\Publishing\StaticReleaseStore;
use App\Domain\Publishing\RenderValidationException;

$repository = dirname(__DIR__, 2);
require $repository.'/third_party/gutenberg-v24.7.0/parser.php';
foreach (['RenderValidationException', 'SiteRoutePolicy', 'SitePageContext', 'BlockRenderer', 'SiteReleasePlanner', 'StaticReleaseStore'] as $class) {
    require $repository.'/app/Domain/Publishing/'.$class.'.php';
}

$passed = $failed = 0;
function assertTest(bool $condition, string $name): void {
    global $passed, $failed;
    if ($condition) {
        echo "PASS $name\n";
        ++$passed;
    } else {
        echo "FAIL $name\n";
        ++$failed;
    }
}
function body(string $title, string $message): string {
    return '<!-- wp:heading --><h2 class="wp-block-heading">'.htmlspecialchars($title, ENT_QUOTES | ENT_HTML5, 'UTF-8').'</h2><!-- /wp:heading -->'
        .'<!-- wp:paragraph --><p>'.htmlspecialchars($message, ENT_QUOTES | ENT_HTML5, 'UTF-8').'</p><!-- /wp:paragraph -->';
}
function item(string $id,string $type,string $path,string $title,array $seo=[]): array {
    return ['id'=>$id,'type'=>$type,'revision_id'=>$id.'-r1','title'=>$title,'path'=>$path,
        'body'=>body($title, 'Synthetic Kern Demo Company content for '.$title.'.'),
        'contract_version'=>1,'fields'=>[],'locale'=>'en','seo'=>$seo];
}

$renderer = new BlockRenderer();
$planner = new SiteReleasePlanner($renderer);
$theme = file_get_contents($repository.'/themes/starter/theme.css');
$png = file_get_contents($repository.'/public/fixtures/kern-sample.png');
$media = ['/fixtures/kern-sample.png'=>['width'=>64,'height'=>64]];
$bytes = ['/fixtures/kern-sample.png'=>$png];
$snapshot = [
    'schema_version'=>1,
    'origin'=>'https://kern.example.test',
    'site_title'=>'Kern Demo Company',
    'items'=>[
        item('home','page','/','Kern Demo Company',['description'=>'A fictional <demo> & safe test.']),
        item('about','page','/about','About Kern Demo Company'),
        item('services','page','/services','Services'),
        item('web','service','/services/web-design','Web Design',['title'=>'Website Design | Kern Demo Company']),
        item('clone','service','/services/web-alias','Alias',['canonical_path'=>'/services/web-design']),
        item('staff','page','/staff','Staff'),
        item('staff-a','staff','/staff/ada-example','Ada Example'),
        item('staff-noindex','staff','/staff/noindex-sample','Noindex sample',['noindex'=>true]),
        item('news','page','/news','News'),
        item('article','article','/news/launch','Launch news'),
        item('contact','page','/contact','Contact'),
        item('notfound','page','/404','Page not found'),
    ],
    'navigation'=>[
        ['label'=>'Home','path'=>'/'],['label'=>'About & Company','path'=>'/about'],
        ['label'=>'Services','path'=>'/services'],['label'=>'Staff','path'=>'/staff'],
        ['label'=>'News','path'=>'/news'],['label'=>'Contact','path'=>'/contact'],
    ],
    'redirects'=>[
        ['source'=>'/old-services','destination'=>'/services','status'=>301],
    ],
];
// Use actual pinned Phase 1 fixture on one detail page to exercise approved media.
$snapshot['items'][3]['body'] = file_get_contents($repository.'/tests/PressSpike/fixtures/canonical-fixture.html');

$plan = $planner->build($snapshot,$media,$theme);
assertTest($plan === $planner->build($snapshot,$media,$theme), 'deterministic full-site plan');
assertTest(count($plan['routes']) === 12 && count($plan['items']) === 12, 'all synthetic routes and fallback captured');
assertTest($plan['routes']['/services/web-design']['artifact'] === 'services/web-design/index.html', 'nested service route maps to safe artifact');
assertTest($plan['routes']['/404']['status'] === 404 && $plan['fallback']['artifact'] === '404.html', 'reserved 404 status/fallback mapping');
assertTest($plan['redirects']['/old-services'] === ['status'=>301,'location'=>'/services'], 'single-hop redirect map');
assertTest(str_contains($plan['artifacts']['index.html'],'rel="canonical" href="https://kern.example.test/"'), 'configured canonical origin and root path');
assertTest(str_contains($plan['artifacts']['index.html'],'A fictional &lt;demo&gt; &amp; safe test.'), 'SEO description escaped');
assertTest(str_contains($plan['artifacts']['about/index.html'],'About &amp; Company') && str_contains($plan['artifacts']['about/index.html'],'href="/about" aria-current="page"'), 'published nav with escaped label and active route');
assertTest(str_contains($plan['artifacts']['about/index.html'],'href="#kern-content"') && str_contains($plan['artifacts']['about/index.html'],'id="kern-content" class="kern-content" tabindex="-1"'), 'skip link has explicit keyboard-focusable main target');
assertTest(str_contains($plan['artifacts']['services/web-design/index.html'],'<title>Website Design | Kern Demo Company</title>'), 'SEO title override');
assertTest(str_contains($plan['artifacts']['services/web-alias/index.html'],'rel="canonical" href="https://kern.example.test/services/web-design"'), 'terminal local canonical override');
assertTest(str_contains($plan['artifacts']['staff/noindex-sample/index.html'],'name="robots" content="noindex,follow"'), 'explicit noindex metadata');
assertTest(!str_contains($plan['artifacts']['404.html'],'rel="canonical"') && str_contains($plan['artifacts']['404.html'],'name="robots" content="noindex,follow"'), 'fallback noindex and no canonical');
$sitemap = $plan['artifacts']['sitemap.xml'];
assertTest(substr_count($sitemap,'<url>') === 9 && str_contains($sitemap,'https://kern.example.test/services/web-design') && !str_contains($sitemap,'/404')
    && !str_contains($sitemap,'/staff/noindex-sample') && !str_contains($sitemap,'/services/web-alias') && !str_contains($sitemap,'/old-services'), 'sitemap canonical indexable routes only');
assertTest(str_contains($plan['artifacts']['robots.txt'],"Sitemap: https://kern.example.test/sitemap.xml\n"), 'robots sitemap pointer');
assertTest($planner->preview($snapshot,'/services/web-design',$media,$theme) === $plan['artifacts']['services/web-design/index.html'], 'same full preview/public HTML for identical snapshot');

$negatives = [
    'duplicate route'=>function($s){$s['items'][1]['path']='/';return $s;},
    'duplicate item'=>function($s){$s['items'][1]['id']=$s['items'][0]['id'];return $s;},
    'duplicate revision'=>function($s){$s['items'][1]['revision_id']=$s['items'][0]['revision_id'];return $s;},
    'traversal'=>function($s){$s['items'][1]['path']='/about/../secret';return $s;},
    'percent encoding'=>function($s){$s['items'][1]['path']='/%2e%2e/secret';return $s;},
    'slash ambiguity'=>function($s){$s['items'][1]['path']='//about';return $s;},
    'trailing slash'=>function($s){$s['items'][1]['path']='/about/';return $s;},
    'upper case'=>function($s){$s['items'][1]['path']='/About';return $s;},
    'index artifact collision'=>function($s){$s['items'][1]['path']='/index.html';return $s;},
    'stylesheet namespace collision'=>function($s){$s['items'][1]['path']='/assets/theme';return $s;},
    'fixture namespace collision'=>function($s){$s['items'][1]['path']='/fixtures/something';return $s;},
    'API route collision'=>function($s){$s['items'][1]['path']='/api/data';return $s;},
    'reserved fallback subtree'=>function($s){$s['items'][1]['path']='/404/other';return $s;},
    'missing fallback'=>function($s){array_pop($s['items']);return $s;},
    'indexed fallback'=>function($s){$s['items'][11]['seo']['noindex']=false;return $s;},
    'redirect collision'=>function($s){$s['redirects'][0]['source']='/about';return $s;},
    'redirect loop'=>function($s){$s['redirects'][0]['destination']='/old-services';return $s;},
    'redirect chain'=>function($s){$s['redirects'][]=['source'=>'/old-old','destination'=>'/old-services','status'=>301];return $s;},
    'redirect external'=>function($s){$s['redirects'][0]['destination']='https://example.org';return $s;},
    'redirect missing target'=>function($s){$s['redirects'][0]['destination']='/draft-only';return $s;},
    'redirect 302'=>function($s){$s['redirects'][0]['status']=302;return $s;},
    'canonical external'=>function($s){$s['items'][1]['seo']['canonical_path']='https://example.org';return $s;},
    'canonical missing route'=>function($s){$s['items'][1]['seo']['canonical_path']='/draft-only';return $s;},
    'canonical noindex target'=>function($s){$s['items'][1]['seo']['canonical_path']='/staff/noindex-sample';return $s;},
    'canonical cycle'=>function($s){$s['items'][3]['seo']['canonical_path']='/services/web-alias';return $s;},
    'unsafe origin'=>function($s){$s['origin']='https://attacker.example@kern.example.test';return $s;},
    'origin path'=>function($s){$s['origin']='https://kern.example.test/path';return $s;},
    'missing navigation target'=>function($s){$s['navigation'][]=['label'=>'Draft','path'=>'/draft-only'];return $s;},
    'navigation fallback'=>function($s){$s['navigation'][]=['label'=>'Fallback','path'=>'/404'];return $s;},
    'unsafe page contents'=>function($s){$s['items'][1]['body']='<!-- wp:paragraph --><p><script>bad()</script></p><!-- /wp:paragraph -->';return $s;},
];
foreach ($negatives as $name=>$change) {
    try {
        $planner->build($change($snapshot),$media,$theme);
        assertTest(false,'reject '.$name);
    } catch (RenderValidationException $e) {
        assertTest(true,'reject '.$name.' ('.$e->reason.')');
    }
}

$root = rtrim(getenv('KERN_PRESS_RUNTIME_ROOT') ?: sys_get_temp_dir(),'/').'/kern-press-phase2-'.bin2hex(random_bytes(8));
$store = new StaticReleaseStore($root,$renderer);
$first = $store->publishSite('site-req-1','site-snapshot-1',$snapshot,$media,$bytes,$theme);
assertTest($first['status'] === 'active','first complete site release activated');
$firstManifest = $store->active();
assertTest($firstManifest['snapshot_id'] === 'site-snapshot-1' && count($firstManifest['items'])===12,'active manifest exact snapshot/revision map');
assertTest(file_get_contents($root.'/current/services/web-design/index.html') === $planner->preview($snapshot,'/services/web-design',$media,$theme),'actual published artifact byte-identical to preview');
assertTest(!file_exists($root.'/current/manifest.json') && !file_exists($root.'/current/draft-only/index.html'),'manifest and omitted draft not public');
$firstIndexHash = hash_file('sha256',$root.'/current/index.html');

// Simulate process interruption after origin rename but before request-state write.
$requestPath = $root.'/requests/'.hash('sha256','site-req-1').'.json';
$interrupted = json_decode(file_get_contents($requestPath),true);
$interrupted['status'] = 'prepared';
file_put_contents($requestPath,json_encode($interrupted,JSON_THROW_ON_ERROR));
assertTest($store->status('site-req-1')['status'] === 'active'
    && json_decode(file_get_contents($requestPath),true)['status'] === 'active','active manifest reconciles interrupted request-state write durably');

$failedPublication = $store->publishSite('site-req-2','site-snapshot-2',$negatives['unsafe page contents']($snapshot),$media,$bytes,$theme);
assertTest($failedPublication['status'] === 'failed' && $store->active()['release_id'] === $firstManifest['release_id']
    && hash_file('sha256',$root.'/current/index.html') === $firstIndexHash,'unsafe full-site build leaves previous active bytes');
$invalidAsset = $store->publishSite('site-req-assets','bad-assets',$snapshot,$media,['/fixtures/kern-sample.png'=>'not png'],$theme);
assertTest($invalidAsset['status'] === 'failed' && $store->active()['release_id'] === $firstManifest['release_id'],'bad asset preserves active full site');

$older = $store->prepareSite('site-req-old','site-snapshot-old',$snapshot,$media,$bytes,$theme);
assertTest($older['status'] === 'prepared' && $store->active()['release_id'] === $firstManifest['release_id'],'prepared full site not active');
try {
    $store->releaseManifest($older['release_id']);
    assertTest(false,'prepared never-active source cannot be rolled back');
} catch (InvalidArgumentException) {
    assertTest(true,'prepared never-active source cannot be rolled back');
}
$newer = $snapshot;
$newer['items'][3]['title'] = 'Website Redesign';
$newer['items'][3]['revision_id'] = 'web-r2';
$newer['items'][3]['path'] = '/services/website-redesign';
$newer['items'][3]['seo']['title'] = 'Website Redesign | Kern Demo Company';
$newer['items'][4]['seo']['canonical_path'] = '/services/website-redesign';
$newer['redirects'][] = ['source'=>'/services/web-design','destination'=>'/services/website-redesign','status'=>301];
$second = $store->publishSite('site-req-new','site-snapshot-new',$newer,$media,$bytes,$theme);
assertTest($second['status'] === 'active' && $store->active()['items']['/services/website-redesign']['revision_id'] === 'web-r2','new snapshot changes only selected route/revision');
assertTest($store->active()['items']['/about']['revision_id'] === 'about-r1','unrelated published revision remains fixed');
assertTest(!isset($store->active()['items']['/services/web-design']) && $store->active()['redirects']['/services/web-design']['location']==='/services/website-redesign','old path replaced by single-hop redirect');
assertTest($store->activate('site-req-old',$older['release_id'])['status']==='stale' && $store->active()['release_id']===$second['release_id'],'older prepared release cannot replace newer active');
$repeat=$store->publishSite('site-req-new','site-snapshot-new',$newer,$media,$bytes,$theme);
assertTest($repeat['release_id']===$second['release_id'] && $repeat['status']==='active','same site request replay reconciles exact release');
try {
    $store->publishSite('site-req-new','different-snapshot',$snapshot,$media,$bytes,$theme);
    assertTest(false,'conflicting immutable request rejected');
} catch (InvalidArgumentException) {
    assertTest(true,'conflicting immutable request rejected');
}

$corrupt=$store->prepareSite('site-corrupt','site-snapshot-corrupt',$snapshot,$media,$bytes,$theme);
file_put_contents($root.'/releases/'.$corrupt['release_id'].'/public/extra.html','unapproved file');
assertTest($store->activate('site-corrupt',$corrupt['release_id'])['status']==='failed' && $store->active()['release_id']===$second['release_id'],'extra artifact fails activation without changing origin');

$interruptedBuild=$store->prepareSite('site-interrupted','site-snapshot-interrupted',$snapshot,$media,$bytes,$theme);
$interruptedPath=$root.'/requests/'.hash('sha256','site-interrupted').'.json';
$interruptedState=json_decode(file_get_contents($interruptedPath),true);
$interruptedState['status']='building';
file_put_contents($interruptedPath,json_encode($interruptedState,JSON_THROW_ON_ERROR));
$abandoned=$store->abandonInterruptedBuilding('site-interrupted');
assertTest($abandoned['status']==='failed' && $abandoned['error_reason']==='interrupted_build'
    && $store->active()['release_id']===$second['release_id'],'explicit interrupted-build abandonment preserves current release');
assertTest($store->activate('site-interrupted',$interruptedBuild['release_id'])['status']==='failed'
    && $store->publishSite('site-interrupted','site-snapshot-interrupted',$snapshot,$media,$bytes,$theme)['status']==='failed',
    'abandoned request cannot activate or silently replay');
try {
    $store->releaseManifest(str_repeat('d',64));
    assertTest(false,'unknown retained release rejected');
} catch (InvalidArgumentException) {
    assertTest(true,'unknown retained release rejected');
}

$prior=$store->releaseManifest($first['release_id']);
assertTest($prior['snapshot_id']==='site-snapshot-1' && $prior['items']['/services/web-design']['revision_id']==='web-r1','verified prior successful manifest lookup');
$rolled=$store->rollbackSite('rollback-1',$first['release_id']);
$active=$store->active();
assertTest($rolled['status']==='active' && $active['release_id']!==$first['release_id'] && $active['release_id']!==$second['release_id'],'rollback is a new immutable active release');
assertTest($active['snapshot_id']==='site-snapshot-1' && $active['rollback_source_release_id']===$first['release_id']
    && $active['items']===$prior['items'] && $active['routes']===$prior['routes'] && $active['redirects']===$prior['redirects']
    && $active['artifact_sha256']===$prior['artifact_sha256'],'rollback restores entire coherent revision/route/asset snapshot');
assertTest(hash_file('sha256',$root.'/current/index.html')===$firstIndexHash
    && file_exists($root.'/current/services/web-design/index.html')
    && !file_exists($root.'/current/services/website-redesign/index.html'),'rollback restores prior public bytes and paths');
assertTest($store->rollbackSite('rollback-1',$first['release_id'])['release_id']===$rolled['release_id'],'rollback replay idempotent');

echo "PUBLIC_ROOT=$root\n";
echo "RESULT $passed passed; $failed failed\n";
exit($failed>0 ? 1 : 0);
