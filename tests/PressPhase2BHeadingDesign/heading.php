<?php
declare(strict_types=1);

use App\Domain\Publishing\{BlockRenderer,BlockStyles,MediaAssetPolicy,RenderValidationException,SiteReleasePlanner,StaticReleaseStore,ThemePackage,ThemeRenderer,SitePageContext};

$repo=dirname(__DIR__,2);
require $repo.'/third_party/gutenberg-v24.7.0/parser.php';
foreach(['RenderValidationException','SiteRoutePolicy','SitePageContext','MediaAssetPolicy','BlockStyles','BlockRenderer','ThemePackage','ThemeRenderer','SiteReleasePlanner','StaticReleaseStore'] as $class) require $repo.'/app/Domain/Publishing/'.$class.'.php';
$fixtures=$argv[1]??$repo.'/contracts/fixtures/heading-style-exploration';
$ok=0;$fail=0;
function check(bool $yes,string $label):void {global $ok,$fail;echo ($yes?'PASS ':'FAIL ').$label."\n";$yes?++$ok:++$fail;}
function reject(callable $fn,string $label):void {try{$fn();check(false,$label);}catch(RenderValidationException $e){check(true,$label.' ['.$e->reason.']');}}
function fixture(string $dir,string $name): string {$b=file_get_contents($dir.'/'.$name.'.html');if (!is_string($b)) throw new RuntimeException('Missing actual native Heading design fixture.');return $b;}
function item(string $id,string $path,string $body):array{return ['id'=>$id,'type'=>'page','revision_id'=>$id.'-r1','title'=>$id,'path'=>$path,'body'=>$body,'contract_version'=>1,'fields'=>[],'locale'=>'en','seo'=>[]];}
$blocks=new BlockRenderer;$renderer=new ThemeRenderer($blocks);$planner=new SiteReleasePlanner($blocks);
$base=fixture($fixtures,'base');$styled=fixture($fixtures,'styleBoth');$siblings=fixture($fixtures,'siblings');
foreach(['base','reset','textDefault','textBackground','backgroundBackground','backgroundText','bothColors','originalColors','partialMargin','partialPadding','linkedMargin','linkedPadding','styleBoth','allStyles','siblings','zeroString'] as $name){
    $body=fixture($fixtures,$name);
    $html=$blocks->render($body,[]);
    $expected=preg_replace('~<!-- /?wp:heading[^>]*-->\s*~','',$body);
    check(trim($html)===trim($expected),'exact canonical native markup '.$name);
    check(BlockRenderer::hasHeadingDesignMarker($body)===!in_array($name,['base','reset'],true),'finite parsed style marker '.$name);
}
foreach(['arbitraryGradient','arbitrarySpacing','arbitraryTypography','emptySpacing','emptyStyle','group','paragraph','rgbaUnsupported','unknownToken','zeroPreset','zeroPx'] as $name) reject(fn()=>$blocks->render(fixture($fixtures,$name),[]),'actual unsupported native serializer '.$name);
check($base===fixture($fixtures,'reset')&&$blocks->render($base,[])==="<h2 class=\"wp-block-heading\">Independent heading</h2>\n",'Reset emits exact old unstyled Heading bytes');
$edited=fixture($fixtures,'native-controls-edited');$reset=fixture($fixtures,'native-controls-reset');
check(str_contains($blocks->render($edited,[]),'margin-bottom:0;padding-top:var(--wp--preset--spacing--2)')&&str_ends_with($blocks->render($edited,[]),"<h2 class=\"wp-block-heading\">Second heading</h2>\n"),'actual native user control edited fixture preserves explicit None and independent sibling');
check(!BlockRenderer::hasHeadingDesignMarker($reset)&&$blocks->render($reset,[])==="<h2 class=\"wp-block-heading\">First heading</h2>\n<h2 class=\"wp-block-heading\">Second heading</h2>\n",'actual native user Reset fixture restores both inherited headings');
$marker='margin-top:var(--wp--preset--spacing--1)';
$bad=[
    'unknown color'=>str_replace('"textColor":"background"','"textColor":"external"',$styled),
    'malformed null color'=>str_replace('"textColor":"background"','"textColor":null',$styled),
    'spacing outside sides'=>str_replace('"top":"var:preset|spacing|1"','"inline":"var:preset|spacing|1"',$styled),
    'negative spacing'=>str_replace('var:preset|spacing|1','-1rem',$styled),
    'false spacing'=>str_replace('"var:preset|spacing|1"','false',$styled),
    'duplicate nested key'=>str_replace('"top":"var:preset|spacing|1"','"top":"var:preset|spacing|1","top":"var:preset|spacing|1"',$styled),
    'computed CSS differs'=>str_replace($marker,'margin-top:var(--wp--preset--spacing--2)',$styled),
    'injected CSS declaration'=>str_replace($marker,$marker.';position:fixed',$styled),
    'injected event'=>str_replace(' class="wp-block-heading',' onclick="alert(1)" class="wp-block-heading',$styled),
    'injected author class'=>str_replace('wp-block-heading ','wp-block-heading evil ',$styled),
    'unstyled rogue style'=>str_replace('class="wp-block-heading"','class="wp-block-heading" style="padding:1rem"',$base),
    'raw script'=>str_replace('Independent heading','<script>alert(1)</script>',$styled),
];
foreach($bad as $label=>$body) reject(fn()=>$blocks->render($body,[]),$label);
$nested='<!-- wp:group {"layout":{"type":"constrained"}} -->'."\n".'<div class="wp-block-group">'.$styled.'</div>'."\n<!-- /wp:group -->";
check(BlockRenderer::hasHeadingDesignMarker($nested)&&str_contains($blocks->render($nested,[]),$marker),'styled Heading allowed in ordinary nested Group');
$theme=ThemePackage::load($repo.'/themes/starter');$css=ThemePackage::stylesheet($theme);
$header=$theme['files']['parts/header.html']."\n\n".$styled;
reject(fn()=>$renderer->validateLayout($theme,'part','header',$header,[]),'ordinary Heading design override is not accepted in layout part');
$tokens=ThemePackage::editorTokens($theme);
check($tokens===['version'=>1,'palette'=>json_decode($theme['theme_json'],true)['settings']['color']['palette'],'spacing'=>json_decode($theme['theme_json'],true)['settings']['spacing']['spacingSizes']],'editor tokens exact immutable palette and spacing DTO');
$gallery=file_get_contents($repo.'/contracts/fixtures/kern-gallery-explicitFlex.html');
$small=file_get_contents($repo.'/public/fixtures/kern-sample.png');$sha=hash('sha256',$small);$path='/media/'.$sha.'/'.$sha.'.png';
$map=[$path=>['id'=>42,'width'=>64,'height'=>64,'mime'=>'image/png','sha256'=>$sha,'original_sha256'=>$sha,'renditions'=>[]]];
$plain=['schema_version'=>3,'origin'=>'https://kern.example.test','site_title'=>'Heading style sample','items'=>[item('home','/',$base),item('fallback','/404',$base),item('about','/about',$base)],'navigation'=>[],'redirects'=>[],'theme'=>$theme,'media'=>[]];
$plainPlan=$planner->build($plain,[],$css);
check(!isset($plainPlan['block_styles'])&&!str_contains($plainPlan['artifacts']['index.html'],'kern-heading-design-'),'unstyled historical site emits no new CSS');
$site=$plain;$site['items'][0]['body']=$siblings;$site['items'][0]['revision_id']='home-r2';$site['items'][2]['body']=$gallery;$site['items'][2]['revision_id']='about-r2';$site['media']=$map;
$site['items'][]=item('both','/both',$styled."\n\n".$gallery);
$styles=BlockStyles::forBodies(array_column($site['items'],'body'));$site['block_styles']=$styles;
check(array_keys($styles)===['gallery','heading-design'],'mixed site exact deterministic style closure');
$headingCss=$styles['heading-design'];$galleryCss=$styles['gallery'];
check($headingCss['sha256']===hash('sha256',$headingCss['bytes'])&&$headingCss['path']==='/assets/kern-heading-design-'.$headingCss['sha256'].'.css','versioned Heading core CSS digest and path exact');
$plan=$planner->build($site,$map,$css);
foreach(['index.html'=>['heading-design'],'about/index.html'=>['gallery'],'both/index.html'=>['heading-design','gallery'],'404.html'=>[]] as $artifact=>$required){
    $html=$plan['artifacts'][$artifact];
    foreach($styles as $key=>$record) check(str_contains($html,$record['path'])===in_array($key,$required,true),'only required '.$key.' style on '.$artifact);
    foreach($required as $key) check(strpos($html,$styles[$key]['path'])<strpos($html,BlockRenderer::stylesheetPath($css)),'core styles before frozen theme on '.$artifact);
}
check($plan['theme']['stylesheet']['sha256']===$plainPlan['theme']['stylesheet']['sha256'],'old theme stylesheet digest remains unchanged');
check($plan['artifacts']['404.html']===$plainPlan['artifacts']['404.html'],'unstyled sibling route bytes unchanged when other selected routes gain styles');
check($plan['artifacts'][ltrim($headingCss['path'],'/')]===$headingCss['bytes']&&$plan['block_styles']===BlockStyles::metadata($styles),'exact core CSS bytes/manifest metadata');
foreach(['/','/about','/both'] as $route) check($planner->preview($site,$route,$map,$css)===$plan['artifacts'][$plan['routes'][$route]['artifact']],'exact selected preview/public byte parity '.$route);
$ctx=$renderer->editorContext($theme,$site['items'][0],$map,new SitePageContext('https://kern.example.test','Heading style sample','/','en','/',null,false,[]),$styles);
check($ctx['block_styles']===['heading-design'=>$headingCss]&&$ctx['style_tokens']===$tokens&&$ctx['stylesheet']['bytes']===$css,'editor receives only required style plus exact validated theme token and CSS bytes');
$noTheme=$site;unset($noTheme['theme'],$noTheme['media'],$noTheme['block_styles']);$noTheme['schema_version']=1;
reject(fn()=>$planner->validate($noTheme),'legacy unthemed snapshot cannot publish new styled Heading');
$missing=$site;unset($missing['block_styles']['heading-design']);reject(fn()=>$planner->build($missing,$map,$css),'selected Heading style missing');
$mutated=$site;$mutated['block_styles']['heading-design']['bytes'].='body{display:none}';reject(fn()=>$planner->build($mutated,$map,$css),'mutated frozen Heading stylesheet denied');
$unused=$plain;$unused['block_styles']=[];reject(fn()=>$planner->build($unused,[],$css),'empty explicit stylesheet map denied without styles');
$unused['block_styles']=['heading-design'=>$headingCss];reject(fn()=>$planner->build($unused,[],$css),'unused Heading stylesheet denied');
$root=sys_get_temp_dir().'/kern-heading-design-release-'.bin2hex(random_bytes(8));$store=new StaticReleaseStore($root,$blocks);
$a=$store->publishSite('heading-req-1','heading-snapshot-1',$plain,[],[],$css);
check($a['status']==='active','baseline unstyled release active');$old=file_get_contents($root.'/current/index.html');
$b=$store->publishSite('heading-req-2','heading-snapshot-2',$site,$map,[$path=>$small],$css);
check($b['status']==='active'&&hash_file('sha256',$root.'/current'.$headingCss['path'])===$headingCss['sha256']&&hash_file('sha256',$root.'/current'.$galleryCss['path'])===$galleryCss['sha256'],'mixed release activates exact two frozen style assets');
$c=$store->publishSite('heading-req-3','heading-snapshot-3',$mutated,$map,[$path=>$small],$css);
check($c['status']==='failed'&&$store->active()['release_id']===$b['release_id'],'mutation failure preserves coherent active release');
$rolled=$store->rollbackSite('heading-rollback-1',$a['release_id']);
check($rolled['status']==='active'&&file_get_contents($root.'/current/index.html')===$old&&!is_file($root.'/current'.$headingCss['path'])&&!is_file($root.'/current'.$galleryCss['path']),'rollback restores exact unchanged unstyled release bytes and omits style assets');
$forward=$store->rollbackSite('heading-rollback-2',$b['release_id']);
check($forward['status']==='active'&&file_get_contents($root.'/current/index.html')===$plan['artifacts']['index.html']&&hash_file('sha256',$root.'/current'.$headingCss['path'])===$headingCss['sha256'],'retained styled release restores exact markup and frozen stylesheet bytes');
echo "PUBLIC_ROOT=$root\nRESULT $ok passed; $fail failed\n";exit($fail?1:0);
