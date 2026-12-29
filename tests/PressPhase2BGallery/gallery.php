<?php
declare(strict_types=1);

use App\Domain\Publishing\{BlockRenderer,BlockStyles,MediaAssetPolicy,RenderValidationException,SiteReleasePlanner,StaticReleaseStore,ThemePackage,ThemeRenderer,SitePageContext};

$repo=dirname(__DIR__,2);
require $repo.'/third_party/gutenberg-v24.7.0/parser.php';
foreach(['RenderValidationException','SiteRoutePolicy','SitePageContext','MediaAssetPolicy','BlockStyles','BlockRenderer','ThemePackage','ThemeRenderer','SiteReleasePlanner','StaticReleaseStore'] as $class) require $repo.'/app/Domain/Publishing/'.$class.'.php';
$fixtures=$argv[1]??$repo.'/contracts/fixtures';
$rasters=$argv[2]??throw new InvalidArgumentException('Provide synthetic raster generator directory.');
$ok=0;$fail=0;
function check(bool $yes,string $label):void {global $ok,$fail;echo ($yes?'PASS ':'FAIL ').$label."\n";$yes?++$ok:++$fail;}
function reject(callable $fn,string $label):void {try{$fn();check(false,$label);}catch(RenderValidationException $e){check(true,$label.' ['.$e->reason.']');}}
function fixture(string $dir,string $name): string {$b=file_get_contents($dir.'/kern-gallery-'.$name.'.html');if (!is_string($b)) throw new RuntimeException('Missing actual native Gallery fixture.');return $b;}
function item(string $id,string $path,string $body):array{return ['id'=>$id,'type'=>'page','revision_id'=>$id.'-r1','title'=>$id,'path'=>$path,'body'=>$body,'contract_version'=>1,'fields'=>[],'locale'=>'en','seo'=>[]];}
function textBody(string $v):string{return '<!-- wp:paragraph -->'."\n".'<p>'.$v.'</p>'."\n<!-- /wp:paragraph -->";}
$small=file_get_contents($repo.'/public/fixtures/kern-sample.png');
$smallSha=hash('sha256',$small);$smallPath='/media/'.$smallSha.'/'.$smallSha.'.png';
$wide=file_get_contents($rasters.'/original.png');$wideSha=hash('sha256',$wide);$widePath='/media/'.$wideSha.'/'.$wideSha.'.png';
$map=[$smallPath=>['id'=>42,'width'=>64,'height'=>64,'mime'=>'image/png','sha256'=>$smallSha,'original_sha256'=>$smallSha,'renditions'=>[]]];
$bytes=[$smallPath=>$small];$rows=[];
foreach([320,768,1280] as $w){
    $b=file_get_contents($rasters.'/rendition-'.$w.'.png');$s=hash('sha256',$b);$p='/media/'.$wideSha.'/'.$s.'.png';
    $map[$p]=['id'=>77,'width'=>$w,'height'=>(int)($w/2),'mime'=>'image/png','sha256'=>$s,'original_sha256'=>$wideSha];
    $bytes[$p]=$b;$rows[]=['path'=>$p,'width'=>$w,'height'=>(int)($w/2),'mime'=>'image/png','sha256'=>$s];
}
$map[$widePath]=['id'=>77,'width'=>1600,'height'=>800,'mime'=>'image/png','sha256'=>$wideSha,'original_sha256'=>$wideSha,'renditions'=>$rows];
$bytes[$widePath]=$wide;$map=MediaAssetPolicy::normalize($map);MediaAssetPolicy::validateBytes($map,$bytes);
$blocks=new BlockRenderer;$themeRenderer=new ThemeRenderer($blocks);
$expected=['defaultTwo'=>['columns-default is-cropped',2],'columnsTwo'=>['columns-2',2],'threeRepeat'=>['columns-2',3],'cropPosition'=>['columns-3 is-cropped',3],'explicitFlex'=>['columns-1',1],'outsideCaption'=>['columns-default is-cropped',2]];
foreach($expected as $name=>[$classes,$count]){
    $body=fixture($fixtures,$name);$refs=$blocks->mediaReferences($body);
    $want=[['path'=>$smallPath,'id'=>42]];if ($count>1) $want[]=['path'=>$widePath,'id'=>77];
    check($refs===$want,'actual native Gallery '.$name.' ordered deduplicated registered references');
    $h=$blocks->render($body,$map);
    check(str_contains($h,'<figure class="wp-block-gallery has-nested-images '.$classes.'">')&&substr_count($h,'<img ')=== $count,'actual native Gallery '.$name.' exact wrapper and child cardinality');
}
$repeat=fixture($fixtures,'threeRepeat');$h=$blocks->render($repeat,$map);
preg_match_all('~<img src="([^"]+)"~',$h,$srcs);
check($srcs[1]===[$smallPath,$widePath,$smallPath]&&substr_count($h,'srcset=')===1,'duplicate asset retains exact image order, one wide responsive srcset and deduplicated bytes');
check(str_contains($h,'alt="" class="wp-image-42" role="none" style="aspect-ratio:1;object-fit:cover;object-position:0% 100%"')&&str_contains($h,'<figcaption class="blocks-gallery-caption wp-element-caption">Gallery <strong>caption</strong>.</figcaption>'),'independent decorative crop, per-child and gallery caption semantics');
$crop=fixture($fixtures,'cropPosition');$h=$blocks->render($crop,$map);
check(str_contains($h,'object-fit:contain;object-position:75% 25%;width:320px;height:auto')&&str_contains($h,'Different <em>context</em>.'),'existing safe child explicit Image geometry/caption preserved');
foreach(['defaultStock','grid','random','dynamic'] as $name) reject(fn()=>$blocks->mediaReferences(fixture($fixtures,$name)),'actual unsupported native Gallery '.$name);
$base=fixture($fixtures,'defaultTwo');$one=fixture($fixtures,'explicitFlex');
$missingAlt=str_replace('alt="A simple yellow kernel illustration"','alt=""',$base);
$missingHtml=$blocks->render($missingAlt,$map);
check($blocks->mediaReferences($missingAlt)===$blocks->mediaReferences($base)&&str_contains($missingHtml,'alt="" class="wp-image-42" width=')&&!str_contains($missingHtml,'alt="" class="wp-image-42" role='),'Gallery preserves a missing contextual alt occurrence without inferred decoration');
$extractChild=function(string $doc):string {preg_match('~<!-- wp:image .*?<!-- /wp:image -->~s',$doc,$m);return $m[0];};
$child=$extractChild($one);
$oversized='<!-- wp:gallery {"columns":2,"linkTo":"none","sizeSlug":"full"} -->'."\n".'<figure class="wp-block-gallery has-nested-images columns-2 is-cropped">'.implode("\n\n",array_fill(0,13,$child)).'</figure>'."\n<!-- /wp:gallery -->";
$nested='<!-- wp:group {"layout":{"type":"constrained"}} -->'."\n".'<div class="wp-block-group">'.$base.'</div>'."\n<!-- /wp:group -->";
check(count($blocks->mediaReferences($nested))===2&&str_contains($blocks->render($nested,$map),'wp-block-gallery'),'recursive body Gallery inside managed group extracts approved assets');
$negative=[
 'columns above eight'=>str_replace(['"columns":1','columns-1'],['"columns":9','columns-9'],$one),
 'columns zero'=>str_replace(['"columns":1','columns-1'],['"columns":0','columns-0'],$one),
 'columns noninteger'=>str_replace('"columns":1','"columns":1.5',$one),
 'crop nonbool'=>str_replace('"imageCrop":false','"imageCrop":"false"',$one),
 'wrapper crop mismatch'=>str_replace('columns-default is-cropped','columns-default',$base),
 'wrapper columns mismatch'=>str_replace('columns-1','columns-2',$one),
 'raw wrapper style'=>str_replace('class="wp-block-gallery','style="display:none" class="wp-block-gallery',$base),
 'raw wrapper event'=>str_replace('class="wp-block-gallery','onclick="alert(1)" class="wp-block-gallery',$base),
 'unsafe parent linkTo'=>str_replace('"linkTo":"none"','"linkTo":"media"',$base),
 'unsupported size'=>str_replace('"sizeSlug":"full"','"sizeSlug":"large"',$base),
 'overlay caption preference'=>str_replace('"captionPosition":"outside"','"captionPosition":"overlay"',$repeat),
 'unexpected layout property'=>str_replace('"type":"flex"','"type":"flex","orientation":"vertical"',$one),
 'legacy fixture image'=>str_replace($smallPath,MediaAssetPolicy::LEGACY,$one),
 'Gallery child whitespace-only alt'=>str_replace('alt=""','alt="   "',$missingAlt),
 'Gallery child missing canonical alt attribute'=>str_replace(' alt=""','',$missingAlt),
 'companion primary'=>str_replace($widePath,$rows[0]['path'],$base),
 'wrong child image ID class'=>str_replace('wp-image-42','wp-image-43',$one),
 'duplicate same asset conflicting ID'=>str_replace('"id":42,"aspectRatio"','"id":43,"aspectRatio"',str_replace('class="wp-image-42" style="aspect-ratio:1','class="wp-image-43" style="aspect-ratio:1',$repeat)),
 'child not direct image'=>str_replace($child,textBody('Invalid child'),$one),
 'nested Gallery child'=>str_replace($child,$base,$one),
 'empty Gallery'=>str_replace($child,'',$one),
 'thirteen children'=>$oversized,
 'gallery caption raw script'=>str_replace('Gallery <strong>caption</strong>.','<script>alert(1)</script>',$repeat),
 'gallery caption unsupported link'=>str_replace('Gallery <strong>caption</strong>.','<a href="/about">Caption</a>',$repeat),
 'gallery caption wrong class'=>str_replace('blocks-gallery-caption wp-element-caption','other-caption wp-element-caption',$repeat),
 'gallery caption meaningless'=>str_replace('Gallery <strong>caption</strong>.','<strong> </strong>',$repeat),
 'gallery caption too long'=>str_replace('Gallery <strong>caption</strong>.',str_repeat('x',2001),$repeat),
 'raw HTML between children'=>str_replace('<!-- /wp:image -->'."\n\n",'<!-- /wp:image -->'."\n<div>Injected</div>\n",$base),
];
foreach($negative as $label=>$bad) reject(fn()=>$blocks->mediaReferences($bad),$label);
$th=ThemePackage::load($repo.'/themes/starter');$css=ThemePackage::stylesheet($th);
$layout=$th['files']['parts/header.html']."\n\n".$base;
reject(fn()=>$themeRenderer->validateLayout($th,'part','header',$layout,$map),'body-only registered Gallery cannot be used in layout part');
$styles=BlockStyles::forBodies([$repeat]);$cssRecord=$styles['gallery'];
check($cssRecord['sha256']===hash('sha256',$cssRecord['bytes'])&&$cssRecord['path']==='/assets/kern-gallery-'.$cssRecord['sha256'].'.css','exact versioned separate developer core stylesheet');
$snapshot=['schema_version'=>3,'origin'=>'https://kern.example.test','site_title'=>'Gallery sample','items'=>[item('Home','/',$repeat),item('Fallback','/404',textBody('Not found'))],'navigation'=>[],'redirects'=>[],'theme'=>$th,'media'=>$map,'block_styles'=>$styles];
$planner=new SiteReleasePlanner($blocks);$plan=$planner->build($snapshot,$map,$css);
$missingSnapshot=$snapshot;$missingSnapshot['items'][0]['body']=$missingAlt;
$missingPlan=$planner->build($missingSnapshot,$map,$css);
check($planner->preview($missingSnapshot,'/',$map,$css)===$missingPlan['artifacts']['index.html']&&str_contains($missingPlan['artifacts']['index.html'],'alt="" class="wp-image-42" width='),'missing Gallery child alt allowed in exact preview and public output');
$cssPath=BlockRenderer::stylesheetPath($css);
check(strpos($plan['artifacts']['index.html'],$cssRecord['path'])<strpos($plan['artifacts']['index.html'],$cssPath)&&!str_contains($plan['artifacts']['404.html'],$cssRecord['path']),'separate Gallery stylesheet link before theme only on selected Gallery page');
check($plan['artifacts'][ltrim($cssRecord['path'],'/')] === $cssRecord['bytes']&&$plan['block_styles']===BlockStyles::metadata($styles),'frozen stylesheet byte artifact and metadata exact');
check($plan['theme']['stylesheet']['sha256']===hash('sha256',$css),'prior approved theme CSS digest unchanged');
check($planner->preview($snapshot,'/',$map,$css)===$plan['artifacts']['index.html'],'preview public Gallery output byte parity');
$site=new SitePageContext('https://kern.example.test','Gallery sample','/','en','/',null,false,[]);
$ctx=$themeRenderer->editorContext($th,$snapshot['items'][0],$map,$site,$styles);
check($ctx['block_styles']===$styles&&$ctx['stylesheet']['bytes']===$css,'exact protected editor context core+theme stylesheet bytes');
$bad=$snapshot;unset($bad['block_styles']);reject(fn()=>$planner->build($bad,$map,$css),'Gallery without frozen style denied');
$bad=$snapshot;$bad['block_styles']['gallery']['bytes'].='body{display:none}';reject(fn()=>$planner->build($bad,$map,$css),'mutated frozen stylesheet denied');
$bad=$snapshot;$bad['block_styles']['gallery']['sha256']=str_repeat('a',64);reject(fn()=>$planner->build($bad,$map,$css),'wrong frozen stylesheet digest denied');
$bad=$snapshot;$bad['block_styles']['gallery']['path']='/assets/style.css';reject(fn()=>$planner->build($bad,$map,$css),'wrong frozen stylesheet path denied');
$bad=$snapshot;$bad['block_styles']['gallery']['version']=2;reject(fn()=>$planner->build($bad,$map,$css),'unknown block stylesheet version denied');
$bad=$snapshot;$bad['items'][0]['body']=textBody('No Gallery');$bad['media']=[];
reject(fn()=>$planner->build($bad,[],$css),'unreferenced block stylesheet denied');
$bad['block_styles']=[];
reject(fn()=>$planner->build($bad,[],$css),'explicit empty block styles denied without Gallery');
$root=sys_get_temp_dir().'/kern-gallery-release-'.bin2hex(random_bytes(8));$store=new StaticReleaseStore($root,$blocks);
$a=$store->publishSite('gallery-request-1','gallery-snapshot-1',$snapshot,$map,$bytes,$css);
check($a['status']==='active'&&hash_file('sha256',$root.'/current'.$cssRecord['path'])===$cssRecord['sha256']&&$store->active()['block_styles']===BlockStyles::metadata($styles),'actual Gallery release activates with exact one selected core stylesheet');
$old=file_get_contents($root.'/current/index.html');
$next=$snapshot;$next['items'][0]['body']=textBody('No Gallery selected');$next['items'][0]['revision_id']='home-r2';$next['media']=[];unset($next['block_styles']);
$b=$store->publishSite('gallery-request-2','gallery-snapshot-2',$next,[],[],$css);
check($b['status']==='active'&&!is_file($root.'/current'.$cssRecord['path'])&&!is_file($root.'/current'.$smallPath)&&!str_contains(file_get_contents($root.'/current/index.html'),$cssRecord['path']),'later selected release excludes unreferenced Gallery stylesheet and raster bytes');
$bad=$snapshot;$bad['block_styles']['gallery']['bytes'].='invalid';
$f=$store->publishSite('gallery-request-3','gallery-snapshot-3',$bad,$map,$bytes,$css);
check($f['status']==='failed'&&$store->active()['release_id']===$b['release_id'],'invalid frozen Gallery asset build preserves prior coherent release');
$rollback=$store->rollbackSite('gallery-rollback-1',$a['release_id']);
check($rollback['status']==='active'&&file_get_contents($root.'/current/index.html')===$old&&hash_file('sha256',$root.'/current'.$cssRecord['path'])===$cssRecord['sha256'],'retained rollback restores exact Gallery markup/core stylesheet/media snapshot');
echo "PUBLIC_ROOT=$root\nRESULT $ok passed; $fail failed\n";exit($fail?1:0);
