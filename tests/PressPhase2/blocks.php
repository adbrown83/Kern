<?php

declare(strict_types=1);

use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
use App\Domain\Publishing\SiteReleasePlanner;
use App\Domain\Publishing\StaticReleaseStore;

$repository = dirname(__DIR__, 2);
require $repository.'/third_party/gutenberg-v24.7.0/parser.php';
foreach (['RenderValidationException','SiteRoutePolicy','SitePageContext','BlockRenderer','SiteReleasePlanner','StaticReleaseStore'] as $name) {
    require $repository.'/app/Domain/Publishing/'.$name.'.php';
}
$passed = $failed = 0;
function check(bool $condition,string $name): void {
    global $passed,$failed;
    echo ($condition?'PASS ':'FAIL ').$name."\n";
    if ($condition) ++$passed; else ++$failed;
}
function rejected(BlockRenderer $renderer,string $body,array $media,string $name): void {
    try {
        $renderer->render($body,$media);
        check(false,'reject '.$name.' (unexpectedly accepted)');
    } catch (RenderValidationException $e) {
        check(true,'reject '.$name.' ('.$e->reason.')');
    }
}
$fixtureRoot = getenv('KERN_PHASE2_FIXTURE_ROOT') ?: $repository.'/contracts/fixtures';
$base = file_get_contents($fixtureRoot.'/kern-phase2a.html');
$columns = file_get_contents($fixtureRoot.'/kern-phase2a-columns.html');
$emptyParagraph = file_get_contents($fixtureRoot.'/kern-empty-paragraph.html');
$edited = file_get_contents(getenv('KERN_PHASE2_EDITED_FIXTURE') ?: $fixtureRoot.'/kern-phase2a-edited.html');
check(is_string($base) && hash('sha256',$base)==='559ee7aef8efc282a2260359ecfd8a1527d99e4c8d98efefa647319675a94ac1','exact Quill 13-type Chromium fixture bytes');
check(is_string($columns) && hash('sha256',$columns)==='a2e7d6a4f48451432e89e81e5883af931aa0a5831af5a3e5b76a3790538a4a1e','exact Quill explicit 50% columns fixture');
check(is_string($emptyParagraph) && hash('sha256',$emptyParagraph)==='2f59bce9d7bb9687def305689da57e9d2f65a70e06657df5b60b37075342482c','exact Quill empty paragraph fixture');
check(is_string($edited) && hash('sha256',$edited)==='528ca3e0b28e4f9a0530849f4fc4006e19509dd7df162d932518d8f15ecbe95c','exact Quill edited/reopened Chromium fixture');
$media = ['/fixtures/kern-sample.png'=>['width'=>64,'height'=>64]];
$renderer = new BlockRenderer();
$fragment = $renderer->render($base,$media);
check($fragment === $renderer->render($base,$media),'expanded render deterministic');
check(!str_contains($fragment,'<!--') && !str_contains($fragment,'script'),'expanded output no delimiters or executable script');
check(str_contains($fragment,'<ul class="wp-block-list">') && str_contains($fragment,"<li>Nested item\n<ol class=\"wp-block-list\">") && str_contains($fragment,'<li>Nested ordered entry</li>'),'nested semantic list/ordered list');
check(str_contains($fragment,'<a class="wp-block-button__link wp-element-button" href="/services">Explore services</a>'),'semantic local button link');
check(substr_count($fragment,'<div class="wp-block-column">')===2,'default equal columns shape');
check(str_contains($fragment,'<blockquote class="wp-block-quote">') && str_contains($fragment,'<cite>Kern sample</cite>'),'quote and citation');
check(str_contains($fragment,'<hr class="wp-block-separator has-alpha-channel-opacity">'),'default separator');
check(str_contains($fragment,'<div style="height:48px" aria-hidden="true" class="wp-block-spacer"></div>'),'bounded generated spacer height');
check(str_contains($fragment,'<strong>native blocks</strong>') && str_contains($fragment,'<em>keep it simple</em>'),'approved inline formatting');
check(substr_count($renderer->render($columns,$media),'style="flex-basis:50%"')===2,'bounded generated column percentages');
check($renderer->render($emptyParagraph,$media)==="<p></p>\n",'empty paragraph allowed');
$editedFragment = $renderer->render($edited,$media);
check(str_contains($editedFragment,'First item Quill edit!') && str_contains($editedFragment,'<li>Inserted item</li>'),'actual edited list and inserted nested item');
check(str_contains($editedFragment,'Explore services now') && str_contains($editedFragment,'A quote edit.'),'actual edited button and quote');
check($editedFragment === $renderer->render($edited,$media),'edited expanded fixture deterministic');
$defaultSpacer='<!-- wp:spacer --><div style="height:100px" aria-hidden="true" class="wp-block-spacer"></div><!-- /wp:spacer -->';
check(str_contains($renderer->render($defaultSpacer,$media),'height:100px'),'default spacer accepted');
$maxSpacer='<!-- wp:spacer {"height":"256px"} --><div style="height:256px" aria-hidden="true" class="wp-block-spacer"></div><!-- /wp:spacer -->';
check(str_contains($renderer->render($maxSpacer,$media),'height:256px'),'max bounded spacer accepted');

$negative = [];
foreach ([
    'javascript URL'=>'javascript:alert(1)',
    'entity encoded dangerous scheme'=>'jav&#x61;script:alert(1)',
    'control entity scheme'=>'java&#x09;script:alert(1)',
    'data scheme'=>'data:text/html,unsafe',
    'protocol-relative'=>'//external.example/path',
    'external HTTPS'=>'https://external.example/path',
    'path traversal'=>'/services/../contact',
    'encoded traversal'=>'/services/%2e%2e/contact',
    'query'=>'/services?x=1',
    'fragment'=>'/services#section',
    'trailing slash'=>'/services/',
    'system API path'=>'/api/private',
    'system build path'=>'/build/foo',
    'system fallback path'=>'/404',
    'backslash path'=>'/services\\contact',
    'empty href'=>'',
] as $name=>$url) {
    $negative['button '.$name] = str_replace('href="/services"','href="'.$url.'"',$base);
}
$negative += [
    'button event attr'=>str_replace('href="/services"','href="/services" onclick="bad()"',$base),
    'button target variation'=>str_replace('href="/services"','href="/services" target="_blank"',$base),
    'button missing href'=>str_replace(' href="/services"','',$base),
    'blank button text'=>str_replace('Explore services','&nbsp;',$base),
    'button duplicate href'=>str_replace('href="/services"','href="/services" href="/contact"',$base),
    'button style attr'=>str_replace('<div class="wp-block-button">','<div class="wp-block-button" style="color:red">',$base),
    'button unsupported attribute'=>str_replace('<!-- wp:button -->','<!-- wp:button {"tagName":"button"} -->',$base),
    'button as top-level block'=>'<!-- wp:button --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="/">Home</a></div><!-- /wp:button -->',
    'buttons containing paragraph'=>'<!-- wp:buttons --><div class="wp-block-buttons"><!-- wp:paragraph --><p>not a button</p><!-- /wp:paragraph --></div><!-- /wp:buttons -->',
    'empty buttons'=>'<!-- wp:buttons --><div class="wp-block-buttons"></div><!-- /wp:buttons -->',
    'list item event'=>str_replace('<li>First item','<li onclick="bad()">First item',$base),
    'blank list text'=>str_replace('First item','&nbsp;',$base),
    'list ordered attr mismatch'=>str_replace('<!-- wp:list -->','<!-- wp:list {"ordered":true} -->',$base),
    'list custom start'=>str_replace('<!-- wp:list {"ordered":true} -->','<!-- wp:list {"ordered":true,"start":3} -->',$base),
    'list item top-level'=>'<!-- wp:list-item --><li>Standalone item</li><!-- /wp:list-item -->',
    'list contains paragraph'=>'<!-- wp:list --><ul class="wp-block-list"><!-- wp:paragraph --><p>wrong</p><!-- /wp:paragraph --></ul><!-- /wp:list -->',
    'empty list'=>'<!-- wp:list --><ul class="wp-block-list"></ul><!-- /wp:list -->',
    'column top-level'=>'<!-- wp:column --><div class="wp-block-column"><!-- wp:paragraph --><p>wrong</p><!-- /wp:paragraph --></div><!-- /wp:column -->',
    'columns contain paragraph'=>'<!-- wp:columns --><div class="wp-block-columns"><!-- wp:paragraph --><p>wrong</p><!-- /wp:paragraph --></div><!-- /wp:columns -->',
    'column attr style mismatch'=>str_replace('style="flex-basis:50%"','style="flex-basis:49%"',$columns),
    'column style injection'=>str_replace('style="flex-basis:50%"','style="flex-basis:50%;background:url(https://example.org)"',$columns),
    'column width fractional'=>str_replace('50%','50.5%',$columns),
    'column width out of bounds'=>str_replace('50%','101%',$columns),
    'column width sum'=>str_replace('50%','40%',$columns),
    'column unexpected style'=>str_replace('<div class="wp-block-column">','<div class="wp-block-column" style="color:red">',$base),
    'quote event'=>str_replace('<cite>','<cite onclick="bad()">',$base),
    'quote unexpected class'=>str_replace('class="wp-block-quote"','class="wp-block-quote custom"',$base),
    'quote contains heading'=>'<!-- wp:quote --><blockquote class="wp-block-quote"><!-- wp:heading --><h2 class="wp-block-heading">wrong</h2><!-- /wp:heading --></blockquote><!-- /wp:quote -->',
    'quote empty'=>'<!-- wp:quote --><blockquote class="wp-block-quote"></blockquote><!-- /wp:quote -->',
    'separator style variation'=>str_replace('wp-block-separator has-alpha-channel-opacity','wp-block-separator is-style-wide',$base),
    'separator event'=>str_replace('<hr class=','<hr onclick="bad()" class=',$base),
    'spacer mismatch'=>str_replace('style="height:48px"','style="height:49px"',$base),
    'spacer arbitrary CSS'=>str_replace('style="height:48px"','style="height:48px;color:red"',$base),
    'spacer hidden flag'=>str_replace('aria-hidden="true"','aria-hidden="false"',$base),
    'spacer range high'=>str_replace('48px','257px',$base),
    'spacer negative'=>str_replace('48px','-1px',$base),
    'spacer fractional'=>str_replace('48px','48.5px',$base),
    'spacer CSS calculation'=>str_replace('48px','calc(10px + 38px)',$base),
    'spacer null attr'=>str_replace('{"height":"48px"}','{"height":null}',$base),
    'paragraph link still unsupported'=>str_replace('A curated collection of','<a href="/services">A curated collection of</a>',$base),
    'unsafe unknown raw block'=>'<!-- wp:html --><script>bad()</script><!-- /wp:html -->',
];
foreach ($negative as $name=>$body) {
    if ($body===$base || $body===$columns) {
        check(false,'negative mutation absent: '.$name);
        continue;
    }
    rejected($renderer,$body,$media,$name);
}

function demoItem(string $id,string $path,string $title,string $canonical): array {
    return ['id'=>$id,'type'=>'page','revision_id'=>$id.'-r1','title'=>$title,'path'=>$path,'body'=>$canonical,
        'contract_version'=>1,'fields'=>[],'locale'=>'en','seo'=>[]];
}
$paragraph='<!-- wp:paragraph --><p>Approved synthetic destination</p><!-- /wp:paragraph -->';
$snapshot=['schema_version'=>1,'origin'=>'https://kern.example.test','site_title'=>'Kern Demo Company',
    'items'=>[demoItem('home','/','Kern studio',$edited),demoItem('services','/services','Services',$paragraph),
        demoItem('contact','/contact','Contact',$paragraph),demoItem('fallback','/404','Page not found',$paragraph)],
    'navigation'=>[['label'=>'Home','path'=>'/'],['label'=>'Services','path'=>'/services'],['label'=>'Contact','path'=>'/contact']],
    'redirects'=>[['source'=>'/old-services','destination'=>'/services','status'=>301]],
];
$theme=file_get_contents($repository.'/themes/starter/theme.css');
$png=file_get_contents($repository.'/public/fixtures/kern-sample.png');
$planner=new SiteReleasePlanner($renderer);
$expandedPlan=$planner->build($snapshot,$media,$theme);
check(str_contains($expandedPlan['artifacts']['index.html'],$editedFragment),'expanded edited content in actual static artifact');
check($planner->preview($snapshot,'/',$media,$theme)===$expandedPlan['artifacts']['index.html'],'expanded preview byte-identical to publication');
$broken=$snapshot;
$broken['items'][0]['body']=str_replace('href="/services"','href="/draft-only"',$edited);
check(str_contains($renderer->render($broken['items'][0]['body'],$media),'href="/draft-only"'),'safe local future route can validate as draft');
try {
    $planner->build($broken,$media,$theme);
    check(false,'unresolved button target rejected at publication');
} catch (RenderValidationException $e) {
    check($e->reason==='unresolved_link','unresolved button target rejected at publication');
}
$redirected=$snapshot;
$redirected['items'][0]['body']=str_replace('href="/services"','href="/old-services"',$edited);
check(str_contains($planner->build($redirected,$media,$theme)['artifacts']['index.html'],'href="/old-services"'),'declared single-hop redirect button target permitted');

$root=rtrim(getenv('KERN_PRESS_RUNTIME_ROOT') ?: sys_get_temp_dir(),'/').'/kern-press-blocks-'.bin2hex(random_bytes(8));
$store=new StaticReleaseStore($root,$renderer);
$state=$store->publishSite('expanded-req','expanded-snapshot',$snapshot,$media,['/fixtures/kern-sample.png'=>$png],$theme);
check($state['status']==='active' && file_get_contents($root.'/current/index.html')===$expandedPlan['artifacts']['index.html'],'expanded edited snapshot actually activates');
$bad=$store->publishSite('expanded-bad','expanded-bad-snapshot',$broken,$media,['/fixtures/kern-sample.png'=>$png],$theme);
check($bad['status']==='failed' && $bad['error_reason']==='unresolved_link' && $store->active()['release_id']===$state['release_id'],'broken expanded link fails whole release, preserves previous bytes');
echo "RESULT $passed passed; $failed failed\n";
exit($failed>0?1:0);
