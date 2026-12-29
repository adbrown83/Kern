<?php
declare(strict_types=1);

use App\Domain\Publishing\{BlockRenderer,ThemePackage,ThemeRenderer,SitePageContext};

// Synthetic fixture generator. No DB, server, deployment or real site input.
// After merge run directly; during workstream review optionally supply the
// other reviewed Press checkout as an explicit read-only first argument.
$root=dirname(__DIR__,2);
$repo=$argv[1]??$root;
$out=__DIR__.'/dist';
if (!is_dir($out)) throw new RuntimeException('Build disposable Quill harness first.');
require $repo.'/third_party/gutenberg-v24.7.0/parser.php';
foreach (['RenderValidationException','SiteRoutePolicy','SitePageContext','BlockRenderer','ThemePackage','ThemeRenderer'] as $name) require $repo.'/app/Domain/Publishing/'.$name.'.php';
$base=ThemePackage::load($repo.'/themes/starter');
$entry=ThemePackage::entries($base)['template:article'];
$base['overrides']['template:article']=['revision_id'=>'layout-r1','mode'=>'override','base_theme_version'=>$base['manifest']['version'],'base_source_sha256'=>$entry['source_sha256'],'body'=>file_get_contents($root.'/contracts/fixtures/kern-layout-template.html'),'contract_version'=>1];
$entry=ThemePackage::entries($base)['part:header'];
$base['overrides']['part:header']=['revision_id'=>'layout-r2','mode'=>'override','base_theme_version'=>$base['manifest']['version'],'base_source_sha256'=>$entry['source_sha256'],'body'=>file_get_contents($root.'/contracts/fixtures/kern-layout-header.html'),'contract_version'=>1];
$variant=$base;
$variant['manifest']['version']='0.1.1';
$variant['files']['theme.json']=str_replace(
    ['#1b2520','#ffffff','44rem','system-ui, sans-serif','1rem','1.5rem'],
    ['#24394a','#f8f7f0','48rem','Georgia, serif','1.25rem','1.75rem'],
    $variant['files']['theme.json']
);
$variant['theme_json']=$variant['files']['theme.json'];
$variant['manifest']['sha256']=array_map(fn($x)=>hash('sha256',$x),$variant['files']);
$variant['digest']=ThemePackage::digest($variant['manifest'],$variant['files']);

$item=['id'=>'synthetic','type'=>'article','revision_id'=>'r1','title'=>'Synthetic Press page','path'=>'/news/synthetic',
    'body'=>file_get_contents($root.'/contracts/fixtures/kern-phase2a.html'),'contract_version'=>1,
    'fields'=>['summary'=>'Synthetic summary','published_on'=>'2026-12-29'],'locale'=>'en',
    'seo'=>['title'=>'Synthetic Press page'],'template_id'=>'article'];
$media=['/fixtures/kern-sample.png'=>['width'=>64,'height'=>64]];
$renderer=new ThemeRenderer(new BlockRenderer());
$site=new SitePageContext('https://kern.example.test','Synthetic Press Company','/news/synthetic','en','/news/synthetic',null,false,[['label'=>'Home','path'=>'/'],['label'=>'About','path'=>'/about']]);

foreach (['current'=>$base,'variant'=>$variant] as $name=>$theme) {
    $context=$renderer->editorContext($theme,$item,$media,$site);
    $html=$renderer->renderPage($theme,$item,$media,$site);
    $dir=$out.'/press-theme/'.$name;
    if (!is_dir($dir)) mkdir($dir,0777,true);
    if (!is_dir($out.'/assets')) mkdir($out.'/assets',0777,true);
    if (!is_dir($out.'/fixtures')) mkdir($out.'/fixtures',0777,true);
    file_put_contents($dir.'/context.json',json_encode($context,JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
    file_put_contents($dir.'/public.html',$html);
    file_put_contents($out.$context['stylesheet']['path'],$context['stylesheet']['bytes']);
    copy($root.'/public/fixtures/kern-sample.png',$out.'/fixtures/kern-sample.png');
    echo $name.' CSS '.$context['stylesheet']['sha256'].PHP_EOL;
}
