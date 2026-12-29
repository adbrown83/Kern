<?php
declare(strict_types=1);

use App\Domain\Publishing\{BlockRenderer,SiteReleasePlanner,StaticReleaseStore,RenderValidationException,ThemePackage,ThemeRenderer,SitePageContext};
$repo=dirname(__DIR__,2);
require $repo.'/third_party/gutenberg-v24.7.0/parser.php';
foreach (['RenderValidationException','SiteRoutePolicy','SitePageContext','BlockRenderer','ThemePackage','ThemeRenderer','SiteReleasePlanner','StaticReleaseStore'] as $name) require $repo.'/app/Domain/Publishing/'.$name.'.php';
$ok=0; $fail=0;
function check(bool $condition,string $label): void {global $ok,$fail; echo ($condition?'PASS ':'FAIL ').$label."\n"; if ($condition) ++$ok;else ++$fail;}
function reject(callable $f,string $label): void {try {$f();check(false,$label);}catch(RenderValidationException $e){check(true,$label.' ['.$e->reason.']');}}
function stock(string $text): string {return '<!-- wp:paragraph -->'."\n".'<p>'.htmlspecialchars($text,ENT_QUOTES|ENT_HTML5,'UTF-8').'</p>'."\n".'<!-- /wp:paragraph -->';}
function layout(string $center): string {return '<!-- wp:kern/part {"id":"header"} /-->'."\n\n".$center."\n\n".'<!-- wp:kern/part {"id":"footer"} /-->'."\n";}
function repack(array $t): array {
    $t['manifest']['sha256']=array_map(fn($x)=>hash('sha256',$x),$t['files']);
    $t['digest']=ThemePackage::digest($t['manifest'],$t['files']);
    $t['theme_json']=$t['files']['theme.json'];
    return $t;
}
function override(array $t,string $key,string $body,string $id='layout-r1',string $mode='override'): array {
    $e=ThemePackage::entries($t)[$key];$t['overrides'][$key]=['revision_id'=>$id,'mode'=>$mode,'base_theme_version'=>$t['manifest']['version'],'base_source_sha256'=>$e['source_sha256'],'body'=>$body,'contract_version'=>1];
    return $t;
}
function item(string $id,string $type,string $path,array $fields=[],?string $template=null): array {
    return ['id'=>$id,'type'=>$type,'revision_id'=>$id.'-r1','title'=>ucfirst($id),'path'=>$path,'body'=>stock('Synthetic '.$id.' body'),
        'contract_version'=>1,'fields'=>$fields,'locale'=>'en','seo'=>[],'template_id'=>$template];
}
$blocks=new BlockRenderer; $renderer=new ThemeRenderer($blocks);$planner=new SiteReleasePlanner($blocks);
$starter=ThemePackage::load($repo.'/themes/starter');
check(array_column(ThemePackage::contentTypes($starter),'type')===['page','article'],'starter only registers generic core page and article');
check($starter['manifest']['templates'][1]['compatible_types']===['page']&&!str_contains($starter['files']['parts/footer.html'],'Kern Demo Company'),'starter has no fixture-specific type or footer');
$legacy=$starter; unset($legacy['manifest']['content_types']);
$legacy['manifest']['templates'][1]['compatible_types']=['page','service','staff'];
$legacy['manifest']['content_type_defaults']=['page'=>'page','service'=>'page','staff'=>'page','article'=>'article'];
$legacy=repack($legacy);
check(array_column(ThemePackage::contentTypes($renderer->validateTheme($legacy,[])),'type')===['page','service','staff','article'],'retained pre-registry theme remains readable without source import');
$t=$starter; // Explicit synthetic extension; not starter runtime types.
$t['manifest']['content_types']=ThemePackage::legacyContentTypes();
$t['manifest']['templates'][1]['compatible_types']=['page','service','staff'];
$t['manifest']['content_type_defaults']=['page'=>'page','service'=>'page','staff'=>'page','article'=>'article'];
$t=repack($t);$css=ThemePackage::stylesheet($t);
check(count($t['manifest']['templates'])===5&&count($t['manifest']['parts'])===2,'five starter default templates, two reusable parts');
check($renderer->validateTheme($t,[])===$t,'validated exact frozen starter source');
check(str_contains($css,'--kern-color-text:#1b2520;')&&str_contains($css,'--kern-content-max:44rem;'),'compiled curated CSS tokens');
$snapshot=['schema_version'=>2,'origin'=>'https://kern.example.test','site_title'=>'Synthetic Kern Co','items'=>[
    item('home','page','/'),item('about','page','/about'),item('service','service','/services/test',['summary'=>'Testing & safety <script>']),
    item('staff','staff','/staff/example',['role'=>'Coordinator']),item('news','article','/news/test',['summary'=>'News','published_on'=>'2026-12-29']),
    item('archive','page','/news',[],'archive'),item('fallback','page','/404')],
    'navigation'=>[['label'=>'Home','path'=>'/'],['label'=>'About','path'=>'/about']],'redirects'=>[['source'=>'/old','destination'=>'/about','status'=>301]],'theme'=>$t];
$plan=$planner->build($snapshot,[],$css);
check(count($plan['items'])===7&&count($plan['theme']['item_templates'])===7,'all immutable content and layout bindings recorded');
check($plan['theme']['item_templates']['/']['id']==='home'&&$plan['theme']['item_templates']['/news']['id']==='archive'&&$plan['theme']['item_templates']['/news/test']['id']==='article'&&$plan['theme']['item_templates']['/404']['id']==='not-found','deterministic four role bindings');
check($plan['theme']['item_templates']['/services/test']['id']==='page'&&$plan['theme']['item_templates']['/staff/example']['id']==='page','shared layout for different types');
check(str_contains($plan['artifacts']['news/test/index.html'],'<time datetime="2026-12-29">2026-12-29</time>'),'typed article date slot');
check(str_contains($plan['artifacts']['about/index.html'],'<header class="kern-site-header kern-content">')&&str_contains($plan['artifacts']['about/index.html'],'<footer class="kern-site-footer kern-content">')&&str_contains($plan['artifacts']['about/index.html'],'aria-current="page"'),'header, main, footer landmarks and selected primary nav');
check($planner->preview($snapshot,'/about',[],$css)===$plan['artifacts']['about/index.html'],'byte-identical preview and public');
$context=$renderer->editorContext($t,$snapshot['items'][1],[],new SitePageContext($snapshot['origin'],$snapshot['site_title'],'/about','en','/about',null,false,$snapshot['navigation']));
check($context['stylesheet']['bytes']===$css&&$context['stylesheet']['sha256']===hash('sha256',$css)&&str_contains($context['header_html'],'aria-current="page"'),'read-only editor context exact shared CSS/semantic header');

$extra=$t;
$extra['manifest']['templates'][]=['id'=>'special','file'=>'templates/special.html','roles'=>['detail'],'compatible_types'=>['page','service'],'admin_editable'=>true];
$extra['files']['templates/special.html']=layout(stock('Special layout')."\n\n".'<!-- wp:kern/content /-->');
$extra=repack($extra);
$custom=$snapshot;$custom['theme']=$extra;
$custom['items'][1]['template_id']='special';$custom['items'][2]['template_id']='special';
$customPlan=$planner->build($custom,[],ThemePackage::stylesheet($extra));
check($customPlan['theme']['item_templates']['/about']['id']==='special'&&$customPlan['theme']['item_templates']['/services/test']['id']==='special'&&str_contains($customPlan['artifacts']['about/index.html'],'Special layout'),'developer adds compatible reusable custom layout');

$fields=$t;$fields['manifest']['templates'][]=['id'=>'service','file'=>'templates/service.html','roles'=>['detail'],'compatible_types'=>['service'],'admin_editable'=>true];
$fields['files']['templates/service.html']=layout('<!-- wp:kern/title /-->'."\n\n".'<!-- wp:kern/field {"key":"summary"} /-->'."\n\n".'<!-- wp:kern/content /-->');
$fields=repack($fields);$fieldSnapshot=$snapshot;$fieldSnapshot['theme']=$fields;$fieldSnapshot['items'][2]['template_id']='service';
$fieldPlan=$planner->build($fieldSnapshot,[],ThemePackage::stylesheet($fields));
check(str_contains($fieldPlan['artifacts']['services/test/index.html'],'<h1 class="wp-block-heading">Service</h1>')&&str_contains($fieldPlan['artifacts']['services/test/index.html'],'Testing &amp; safety &lt;script&gt;')&&!str_contains($fieldPlan['artifacts']['services/test/index.html'],'<script>'),'typed text slot escapes markup and title renders safely');

$changedHeader=stock('Header override')."\n\n".'<!-- wp:kern/navigation /-->';
$o=override($t,'part:header',$changedHeader);
$renderer->validateLayout($t,'part','header',$changedHeader,[]);
$overrideSnapshot=$snapshot;$overrideSnapshot['theme']=$o;
$overridePlan=$planner->build($overrideSnapshot,[],$css);
check(count(array_filter($overridePlan['routes'],fn($r)=>str_contains($overridePlan['artifacts'][$r['artifact']],'Header override')))===7,'one selected immutable shared header override updates every route');
check($overridePlan['theme']['overrides']['part:header']['revision_id']==='layout-r1','manifest exact selected override revision');
check(!str_contains($plan['artifacts']['index.html'],'Header override'),'unselected draft absent from prior plan');

$upgrade=$o;$upgrade['manifest']['version']='0.2.0';$upgrade['files']['parts/header.html']=stock('New default header')."\n\n".'<!-- wp:kern/navigation /-->';
$upgrade['files']['theme.json']=str_replace('#1b2520','#24394a',$upgrade['files']['theme.json']);$upgrade=repack($upgrade);
$upgradeSnapshot=$snapshot;$upgradeSnapshot['theme']=$upgrade;$newCss=ThemePackage::stylesheet($upgrade);
$upgradePlan=$planner->build($upgradeSnapshot,[],$newCss);
check($newCss!==$css&&str_contains($newCss,'--kern-color-text:#24394a;'),'updated theme token yields new exact CSS hash');
check(str_contains($upgradePlan['artifacts']['index.html'],'Header override')&&!str_contains($upgradePlan['artifacts']['index.html'],'New default header'),'compatible theme upgrade preserves older base override');
$reset=override($upgrade,'part:header',$upgrade['files']['parts/header.html'],'layout-r2','default');
$resetSnapshot=$snapshot;$resetSnapshot['theme']=$reset;$resetPlan=$planner->build($resetSnapshot,[],$newCss);
check(str_contains($resetPlan['artifacts']['index.html'],'New default header')&&!str_contains($resetPlan['artifacts']['index.html'],'Header override'),'explicit reset selects current approved default');
check($resetPlan['theme']['overrides']['part:header']['mode']==='default'&&$resetPlan['theme']['overrides']['part:header']['revision_id']==='layout-r2','reset state and exact revision recorded');
$neg=[
'modified source digest'=>fn($x)=>array_replace($x,['files'=>array_replace($x['files'],['parts/header.html'=>stock('Changed bytes')])]),
'invalid package digest'=>fn($x)=>array_replace($x,['digest'=>str_repeat('0',64)]),
'path traversal'=>function($x){$x['files']['../secret.html']='not allowed';return repack($x);},
'unsupported source asset'=>function($x){$x['files']['assets/custom.js']='alert(1)';return repack($x);},
'malicious token'=>function($x){$x['files']['theme.json']=str_replace('#1b2520','red;position:fixed',$x['theme_json']);return repack($x);},
'unsupported token property'=>function($x){$x['files']['theme.json']=str_replace('"version": 3','"version": 3, "custom": "value"',$x['theme_json']);return repack($x);},
'duplicate JSON keys'=>function($x){$x['files']['theme.json']=str_replace('"version": 3','"version": 3, "version": 3',$x['theme_json']);return repack($x);},
'bad role default'=>function($x){$x['manifest']['role_defaults']['home']='page';return repack($x);},
'unknown override'=>function($x){$x['overrides']['part:missing']=['revision_id'=>'x'];return $x;},
'non-editable override'=>function($x)use($o){$x=$o;$x['manifest']['parts'][0]['admin_editable']=false;return repack($x);},
'template missing body'=>fn($x)=>override($x,'template:page',layout(stock('No slot'))),
'template duplicate body'=>fn($x)=>override($x,'template:page',layout('<!-- wp:kern/content /-->'."\n".'<!-- wp:kern/content /-->')),
'part body slot'=>fn($x)=>override($x,'part:header','<!-- wp:kern/content /-->'),
'part title slot'=>fn($x)=>override($x,'part:footer','<!-- wp:kern/title /-->'),
'part field slot'=>fn($x)=>override($x,'part:footer','<!-- wp:kern/field {"key":"summary"} /-->'),
'unknown part'=>fn($x)=>override($x,'template:page',layout('<!-- wp:kern/part {"id":"missing"} /-->'."\n".'<!-- wp:kern/content /-->')),
'duplicate header region'=>fn($x)=>override($x,'template:page',layout('<!-- wp:kern/part {"id":"header"} /-->'."\n".'<!-- wp:kern/content /-->')),
'nav outside header'=>fn($x)=>override($x,'part:footer','<!-- wp:kern/navigation /-->'),
'duplicate nav'=>fn($x)=>override($x,'part:header','<!-- wp:kern/navigation /-->'."\n".'<!-- wp:kern/navigation /-->'),
'unknown field'=>fn($x)=>override($x,'template:article',layout('<!-- wp:kern/field {"key":"private"} /-->'."\n".'<!-- wp:kern/content /-->')),
'field unavailable across types'=>fn($x)=>override($x,'template:page',layout('<!-- wp:kern/field {"key":"summary"} /-->'."\n".'<!-- wp:kern/content /-->')),
'raw script'=>fn($x)=>override($x,'part:header','<script>alert(1)</script>'),
'unsafe stock event'=>fn($x)=>override($x,'part:header','<!-- wp:paragraph --><p onclick="alert(1)">X</p><!-- /wp:paragraph -->'),
'nested dynamic slot'=>fn($x)=>override($x,'template:page',layout('<!-- wp:group {"layout":{"type":"constrained"}} --><div class="wp-block-group"><!-- wp:kern/content /--></div><!-- /wp:group -->')),
'invalid dynamic attribute'=>fn($x)=>override($x,'template:page',layout('<!-- wp:kern/content {"evil":"value"} /-->')),
'unknown block'=>fn($x)=>override($x,'part:footer','<!-- wp:kern/php /-->'),
'wrong base source hash'=>function($x)use($o){$x=$o;$x['overrides']['part:header']['base_source_sha256']=str_repeat('0',64);return $x;},
'stale reset on theme upgrade'=>function($x)use($reset){$x=$reset;$x['manifest']['version']='0.3.0';return repack($x);},
'cycle between custom parts'=>function($x){
    foreach(['a'=>'b','b'=>'a'] as $id=>$other) {
        $x['manifest']['parts'][]=['id'=>$id,'file'=>'parts/'.$id.'.html','region'=>'fragment','admin_editable'=>true];
        $x['files']['parts/'.$id.'.html']='<!-- wp:kern/part {"id":"'.$other.'"} /-->';
    }return repack($x);
},
];
foreach ($neg as $label=>$mutate) reject(fn()=>$renderer->validateTheme($mutate($t),[]),$label);
reject(fn()=>$blocks->render('<!-- wp:kern/content /-->',[]),'ordinary content cannot invoke layout slots');
reject(fn()=>$planner->build($snapshot,[],'different CSS'),'frozen CSS mismatch');
$bad=$custom;$bad['theme']=$t;
reject(fn()=>$planner->build($bad,[],$css),'removed selected stable layout blocks publication');
$bad=$snapshot;$bad['items'][2]['template_id']='article';
reject(fn()=>$planner->build($bad,[],$css),'wrong content type cannot select article layout');
$bad=$fieldSnapshot;$bad['items'][2]['body']='<!-- wp:heading {"level":1} --><h1 class="wp-block-heading">Already a title</h1><!-- /wp:heading -->';
reject(fn()=>$planner->build($bad,[],ThemePackage::stylesheet($fields)),'title slot cannot duplicate body H1');

// Generic alternate developer type and compatible template. No fixture-specific renderer code.
$generic=$starter;
$generic['manifest']['content_types'][]=['type'=>'resource','label'=>'Resource','plural_label'=>'Resources','path_prefix'=>'/resources',
    'fields'=>[['name'=>'tagline','type'=>'string','required'=>true,'max_length'=>24],['name'=>'review_date','type'=>'date','required'=>false],['name'=>'note','type'=>'string','required'=>false,'max_length'=>120]]];
$generic['manifest']['templates'][]=['id'=>'resource-layout','file'=>'templates/resource-layout.html','roles'=>['detail'],'compatible_types'=>['resource'],'admin_editable'=>true];
$generic['files']['templates/resource-layout.html']=layout('<!-- wp:kern/field {"key":"tagline"} /-->'."\n\n".'<!-- wp:kern/field {"key":"review_date"} /-->'."\n\n".'<!-- wp:kern/field {"key":"note"} /-->'."\n\n".'<!-- wp:kern/content /-->');
$generic['manifest']['content_type_defaults']['resource']='resource-layout';
$generic=repack($generic);
$gs=['schema_version'=>2,'origin'=>'https://kern.example.test','site_title'=>'Generic sample','items'=>[item('home','page','/'),item('resource','resource','/a-different-prefix',['tagline'=>'Safe <literal> & text','review_date'=>'2027-02-03']),item('fallback','page','/404')],'navigation'=>[],'redirects'=>[],'theme'=>$generic];
$gplan=$planner->build($gs,[],ThemePackage::stylesheet($generic));
$gpage=$gplan['artifacts']['a-different-prefix/index.html'];
check($gplan['theme']['item_templates']['/a-different-prefix']['id']==='resource-layout'&&str_contains($gpage,'Safe &lt;literal&gt; &amp; text')&&str_contains($gpage,'<time datetime="2027-02-03">2027-02-03</time>')&&substr_count($gpage,'class="kern-field"')===2,'new developer field names and date type render safely, absent optional omitted, prefix only suggestion');
$bad=$gs;$bad['items'][1]['fields']['unknown']='bad';
reject(fn()=>$planner->build($bad,[],ThemePackage::stylesheet($generic)),'unknown field in generic schema');
$bad=$gs;unset($bad['items'][1]['fields']['tagline']);
reject(fn()=>$planner->build($bad,[],ThemePackage::stylesheet($generic)),'required generic field missing');
$bad=$gs;$bad['items'][1]['fields']['review_date']='2027-02-30';
reject(fn()=>$planner->build($bad,[],ThemePackage::stylesheet($generic)),'invalid generic date');
$bad=$gs;$bad['items'][1]['fields']['tagline']=str_repeat('x',25);
reject(fn()=>$planner->build($bad,[],ThemePackage::stylesheet($generic)),'field exceeds descriptor length');
$bad=$gs;$bad['theme']=$starter;
reject(fn()=>$planner->build($bad,[],ThemePackage::stylesheet($starter)),'removed selected registered type is rejected');
$removed=$generic;array_pop($removed['manifest']['content_types']);
reject(fn()=>$renderer->validateTheme(repack($removed),[]),'cannot remove type while compatible template/default still references it');
$clean=$starter; // no selected item or template depends on removed type.
$unreferenced=$gs;array_splice($unreferenced['items'],1,1);$unreferenced['theme']=$clean;
check(count($planner->build($unreferenced,[],ThemePackage::stylesheet($clean))['items'])===2,'unused developer type can be removed from new approved package');
$invalid=$starter;$invalid['manifest']['content_types'][0]['fields']=[['name'=>'unexpected','type'=>'string','required'=>true,'max_length'=>20]];
reject(fn()=>$renderer->validateTheme(repack($invalid),[]),'required generic core schema cannot silently change');
$invalid=$generic;$invalid['manifest']['content_types'][2]['fields'][1]['type']='script';
reject(fn()=>$renderer->validateTheme(repack($invalid),[]),'unapproved executable field type rejected');
$invalid=$generic;$invalid['manifest']['content_types'][2]['path_prefix']='/admin';
reject(fn()=>$renderer->validateTheme(repack($invalid),[]),'reserved prefix rejected');
$invalid=$generic;$invalid['manifest']['content_types'][]=$invalid['manifest']['content_types'][2];
reject(fn()=>$renderer->validateTheme(repack($invalid),[]),'duplicate type ID rejected');

$root=sys_get_temp_dir().'/kern-theme-test-'.bin2hex(random_bytes(8));
$store=new StaticReleaseStore($root,$blocks);
$r1=$store->publishSite('theme-request-1','theme-snapshot-1',$snapshot,[],[],$css);
check($r1['status']==='active','v2 full static publication activates');
$r2=$store->publishSite('theme-request-2','theme-snapshot-2',$overrideSnapshot,[],[],$css);
check($r2['status']==='active'&&str_contains(file_get_contents($root.'/current/about/index.html'),'Header override'),'header override full release activates');
$r3=$store->publishSite('theme-request-3','theme-snapshot-3',$upgradeSnapshot,[],[],$newCss);
check($r3['status']==='active'&&$store->active()['theme']['version']==='0.2.0','upgrade exact theme and CSS metadata live');
$r4=$store->publishSite('theme-request-4','theme-snapshot-4',$resetSnapshot,[],[],$newCss);
check($r4['status']==='active'&&str_contains(file_get_contents($root.'/current/index.html'),'New default header'),'reset full release activates');
$bad=$resetSnapshot;$bad['theme']['files']['parts/footer.html']='mutated';
$broken=$store->publishSite('theme-request-5','theme-snapshot-5',$bad,[],[],$newCss);
check($broken['status']==='failed'&&$store->active()['release_id']===$r4['release_id'],'bad frozen bytes fail closed and preserve active release');
$rolled=$store->rollbackSite('theme-rollback-1',$r2['release_id']);
check($rolled['status']==='active'&&$store->active()['theme']['version']==='0.1.0'&&$store->active()['theme']['overrides']['part:header']['revision_id']==='layout-r1'&&str_contains(file_get_contents($root.'/current/index.html'),'Header override'),'rollback restores coherent prior template/part/CSS bytes');
check($store->active()['asset_sha256'][BlockRenderer::stylesheetPath($css)]===hash('sha256',$css),'prior stylesheet restored exactly');
echo "PUBLIC_ROOT=$root\nRESULT $ok passed; $fail failed\n";
exit($fail?1:0);
