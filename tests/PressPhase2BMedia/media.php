<?php
declare(strict_types=1);

use App\Domain\Publishing\{BlockRenderer,MediaAssetPolicy,RenderValidationException,SitePageContext,SiteReleasePlanner,StaticReleaseStore,ThemePackage,ThemeRenderer};

$repo=dirname(__DIR__,2);
require $repo.'/third_party/gutenberg-v24.7.0/parser.php';
foreach (['RenderValidationException','SiteRoutePolicy','SitePageContext','MediaAssetPolicy','BlockRenderer','ThemePackage','ThemeRenderer','SiteReleasePlanner','StaticReleaseStore'] as $class) require $repo.'/app/Domain/Publishing/'.$class.'.php';
$dir=$argv[1]??throw new InvalidArgumentException('Provide generated synthetic fixture directory.');
$ok=0;$fail=0;
function check(bool $condition,string $name): void {global $ok,$fail;echo ($condition?'PASS ':'FAIL ').$name."\n";$condition?++$ok:++$fail;}
function reject(callable $fn,string $label): void {try{$fn();check(false,$label);}catch(RenderValidationException $e){check(true,$label.' ['.$e->reason.']');}}
function raster(string $file,?string $original,int $id): array {
    $bytes=file_get_contents($file);$sha=hash('sha256',$bytes);$original??=$sha;
    $info=getimagesizefromstring($bytes);$ext=pathinfo($file,PATHINFO_EXTENSION);
    $path='/media/'.$original.'/'.$sha.'.'.$ext;
    return [$path,['id'=>$id,'width'=>$info[0],'height'=>$info[1],'mime'=>$info['mime'],'sha256'=>$sha,'original_sha256'=>$original],$bytes];
}
function image(string $path,int $id,string $alt='Synthetic raster',bool $decorative=false): string {
    return '<!-- wp:image {"id":'.$id.',"sizeSlug":"full",'.($decorative?'"isDecorative":true':'"linkDestination":"none"').'} -->'."\n".
        '<figure class="wp-block-image size-full"><img src="'.$path.'" alt="'.htmlspecialchars($alt,ENT_QUOTES|ENT_HTML5,'UTF-8').'" class="wp-image-'.$id.'"'.($decorative?' role="none"':'').'/></figure>'."\n<!-- /wp:image -->";
}
function textBody(string $v='Synthetic content'): string {return '<!-- wp:paragraph -->'."\n".'<p>'.$v.'</p>'."\n<!-- /wp:paragraph -->";}
function item(string $id,string $path,string $body): array {return ['id'=>$id,'type'=>'page','revision_id'=>$id.'-r1','title'=>ucfirst($id),'path'=>$path,'body'=>$body,'contract_version'=>1,'fields'=>[],'locale'=>'en','seo'=>[]];}
$map=[];$bytes=[];
[$png,$pngRecord,$pngBytes]=raster($dir.'/original.png',null,1);
$rows=[];
foreach ([320,768,1280] as $w) {
    [$p,$r,$b]=raster($dir.'/rendition-'.$w.'.png',$pngRecord['sha256'],1);
    $map[$p]=$r;$bytes[$p]=$b;
    $rows[]=['path'=>$p,'width'=>$r['width'],'height'=>$r['height'],'mime'=>$r['mime'],'sha256'=>$r['sha256']];
}
$pngRecord['renditions']=$rows;$map[$png]=$pngRecord;$bytes[$png]=$pngBytes;
[$jpg,$jpgRecord,$jpgBytes]=raster($dir.'/original.jpg',null,2);$map[$jpg]=$jpgRecord;$bytes[$jpg]=$jpgBytes;
[$webp,$webpRecord,$webpBytes]=raster($dir.'/original.webp',null,3);$map[$webp]=$webpRecord;$bytes[$webp]=$webpBytes;
$map=MediaAssetPolicy::normalize($map);MediaAssetPolicy::validateBytes($map,$bytes);
check(count($map)===6,'three approved originals and exact three selected companion widths');
$blocks=new BlockRenderer();$renderer=new ThemeRenderer($blocks);$planner=new SiteReleasePlanner($blocks);$theme=ThemePackage::load($repo.'/themes/starter');$css=ThemePackage::stylesheet($theme);
$body=image($png,1,'Synthetic & safe <raster>')."\n\n".image($jpg,2)."\n\n".image($webp,3,'',true)."\n\n".image($png,1,'');
$refs=$blocks->mediaReferences($body);
check($refs===[['path'=>$png,'id'=>1],['path'=>$jpg,'id'=>2],['path'=>$webp,'id'=>3]],'strict references preserve stock IDs and selected primary path order');
$fragment=$blocks->render($body,$map);
check(str_contains($fragment,'srcset="'.$rows[0]['path'].' 320w, '.$rows[1]['path'].' 768w, '.$rows[2]['path'].' 1280w, '.$png.' 1600w"')&&str_contains($fragment,'width="1600" height="800"'),'generated deterministic responsive srcset and intrinsic dimensions');
check(str_contains($fragment,'Synthetic &amp; safe &lt;raster&gt;')&&str_contains($fragment,'src="'.$webp.'" alt="" class="wp-image-3" role="none"'),'contextual alt escaped, intentional decorative empty alt retained');
check(count($blocks->mediaReferences(image($png,1)."\n\n".image($png,1)))===1,'same asset reference deduplicated');
check(str_contains($fragment,'src="'.$png.'" alt="" class="wp-image-1" width=')&&!str_contains($fragment,'alt="" class="wp-image-1" role='),'missing contextual alt emits empty canonical alt without inferred decorative role');
$invalidBodies=[
    'unregistered source scheme'=>str_replace($png,'https://example.invalid/raster.png',image($png,1)),
    'source traversal'=>str_replace($png,'/media/../raster.png',image($png,1)),
    'namespace slash ambiguity'=>str_replace($png,'/media//'.substr($png,7),image($png,1)),
    'managed missing required alt attribute'=>str_replace(' alt=""','',image($png,1,'')),
    'managed whitespace-only alt'=>image($png,1,'   '),
    'managed control alt'=>image($png,1,"bad\nalt"),
    'managed overlong alt'=>image($png,1,str_repeat('x',501)),
    'managed invisible alt'=>image($png,1,"​"),
    'decorative nonempty alt'=>image($png,1,'not decorative',true),
    'decorative missing role'=>str_replace(' role="none"','',image($png,1,'',true)),
    'normal role none'=>str_replace(' class="wp-image-1"',' class="wp-image-1" role="none"',image($png,1)),
    'out-of-bounds focal metadata'=>str_replace('"linkDestination":"none"','"linkDestination":"none","focalPoint":{"x":1.25,"y":0.75}',image($png,1)),
    'wrong class'=>str_replace('wp-image-1','wp-image-2',image($png,1)),
    'missing ID'=>str_replace(['"id":1,',' class="wp-image-1"'],'',image($png,1)),
    'editor injected srcset'=>str_replace(' class="wp-image-1"',' srcset="/untrusted.png 320w" class="wp-image-1"',image($png,1)),
    'editor injected event'=>str_replace(' class="wp-image-1"',' onerror="alert(1)" class="wp-image-1"',image($png,1)),
    'editor injected style'=>str_replace(' class="wp-image-1"',' style="position:fixed" class="wp-image-1"',image($png,1)),
    'selected rendition instead of original'=>image($rows[0]['path'],1),
    'same path conflicting ID'=>image($png,1)."\n\n".image($png,2),
    'unsupported nested image context'=> '<!-- wp:list --><ul class="wp-block-list">'.image($png,1).'</ul><!-- /wp:list -->',
];
foreach ($invalidBodies as $label=>$invalid) reject(fn()=>$blocks->mediaReferences($invalid),$label);
reject(fn()=>$blocks->render(image($png,2),$map),'body ID does not match registry');
reject(fn()=>$blocks->render(image($png,1),[]),'unapproved registered path rejected');
$bad=$map;unset($bad[$rows[0]['path']]);reject(fn()=>MediaAssetPolicy::normalize($bad),'missing required companion record');
$bad=$map;array_shift($bad[$png]['renditions']);reject(fn()=>MediaAssetPolicy::normalize($bad),'missing required companion width');
$bad=$map;$bad[$png]['renditions'][0]['height']=999;reject(fn()=>MediaAssetPolicy::normalize($bad),'incorrect aspect ratio');
$bad=$map;$bad[$png]['original_sha256']=str_repeat('a',64);reject(fn()=>MediaAssetPolicy::normalize($bad),'wrong original SHA namespace');
$bad=$map;$bad[$jpg]['mime']='image/png';reject(fn()=>MediaAssetPolicy::normalize($bad),'MIME differs from path suffix');
$bad=$map;$bad[$webp]['width']=4097;reject(fn()=>MediaAssetPolicy::normalize($bad),'oversized approved dimension');
$bad=$map;$bad[$jpg]['sha256']=str_repeat('a',64);reject(fn()=>MediaAssetPolicy::normalize($bad),'byte SHA differs from path suffix');
$badBytes=$bytes;$badBytes[$jpg]=$pngBytes;reject(fn()=>MediaAssetPolicy::validateBytes($map,$badBytes),'mismatched source bytes fail digest');
$bad=$map;$bad[$jpg]['height']=159;reject(fn()=>MediaAssetPolicy::validateBytes($bad,$bytes),'raster dimensions do not match manifest');
$bad=$map;$bad[$webp]['id']=1;reject(fn()=>MediaAssetPolicy::assertSelected($bad,[['path'=>$png,'id'=>1],['path'=>$webp,'id'=>1],['path'=>$jpg,'id'=>2]]),'one ID cannot represent two normalized originals');
reject(fn()=>MediaAssetPolicy::assertSelected($map,[['path'=>$png,'id'=>1]]),'unselected registered originals are not exported');
$layout=$theme['files']['parts/header.html']."\n\n".image($png,1);
reject(fn()=>$renderer->validateLayout($theme,'part','header',$layout,$map),'approved body image cannot be inserted into layout/part');
$snapshot=['schema_version'=>3,'origin'=>'https://kern.example.test','site_title'=>'Synthetic media check','items'=>[item('home','/',$body),item('about','/about',textBody()),item('fallback','/404',textBody('Missing'))],'navigation'=>[['label'=>'Home','path'=>'/'],['label'=>'About','path'=>'/about']],'redirects'=>[['source'=>'/old','destination'=>'/about','status'=>301]],'theme'=>$theme,'media'=>$map];
$plan=$planner->build($snapshot,$map,$css);
check($plan['media']===$map&&$plan['snapshot_schema_version']===3,'v3 freezes exact selected map in release metadata');
check(str_contains($plan['artifacts']['index.html'],'src="'.$png.'" alt="" class="wp-image-1" width='),'selected public release permits missing contextual alt, no inferred role');
check($planner->preview($snapshot,'/',$map,$css)===$plan['artifacts']['index.html'],'preview/public HTML byte parity using frozen media and styles');
reject(fn()=>$planner->build($snapshot,[],$css),'supplied media differs from snapshot');
$bad=$snapshot;$bad['schema_version']=2;unset($bad['media']);reject(fn()=>$planner->build($bad,$map,$css),'v2 does not enable uploaded assets');
$root=sys_get_temp_dir().'/kern-media-release-'.bin2hex(random_bytes(8));
$store=new StaticReleaseStore($root,$blocks);
$r1=$store->publishSite('media-request-1','media-snapshot-1',$snapshot,$map,$bytes,$css);
check($r1['status']==='active','v3 assets activate atomically');
$active=$store->active();
check($active['media']===$map&&$active['asset_sha256'][$webp]===$webpRecord['sha256'],'active manifest contains exact selected immutable media records');
foreach ($map as $p=>$r) check(hash_file('sha256',$root.'/current'.$p)===$r['sha256'],'actual selected artifact digest '.$r['mime'].' width '.$r['width']);
$changed=$snapshot;$changed['items'][0]['body']=image($jpg,2);$changed['items'][0]['revision_id']='home-r2';
$changedMap=[$jpg=>$jpgRecord];$changedBytes=[$jpg=>$jpgBytes];$changed['media']=$changedMap;
$r2=$store->publishSite('media-request-2','media-snapshot-2',$changed,$changedMap,$changedBytes,$css);
check($r2['status']==='active'&&!is_file($root.'/current'.$png)&&!is_file($root.'/current'.$webp)&&is_file($root.'/current'.$jpg),'unselected old media not exposed in new active root');
$badBytes=$bytes;$badBytes[$png]=$jpgBytes;
$rBad=$store->publishSite('media-request-3','media-snapshot-3',$snapshot,$map,$badBytes,$css);
check($rBad['status']==='failed'&&$store->active()['release_id']===$r2['release_id'],'corrupt media build fails, preserves exact previous origin');
$rolled=$store->rollbackSite('media-rollback-1',$r1['release_id']);
check(file_get_contents($root.'/current/index.html')===$plan['artifacts']['index.html'],'rollback retains exact public HTML with missing and explicit decorative alt distinction');
check($rolled['status']==='active'&&$store->active()['media']===$map&&is_file($root.'/current'.$png)&&is_file($root.'/current'.$webp),'rollback restores exact prior media snapshot and selected raster bytes');
echo "PUBLIC_ROOT=$root\nRESULT $ok passed; $fail failed\n";exit($fail?1:0);
