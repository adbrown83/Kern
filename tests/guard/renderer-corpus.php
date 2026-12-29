<?php
declare(strict_types=1);
// Independent QA corpus against an actual local Press implementation, not WP runtime.
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
$root = $argv[1] ?? dirname(__DIR__, 2);
$integrated = is_file($root.'/third_party/gutenberg-v24.7.0/parser.php');
require $root.($integrated ? '/third_party/gutenberg-v24.7.0/parser.php' : '/vendor/gutenberg-v24.7.0/parser.php');
require $root.($integrated ? '/app/Domain/Publishing/RenderValidationException.php' : '/src/RenderValidationException.php');
require $root.($integrated ? '/app/Domain/Publishing/BlockRenderer.php' : '/src/BlockRenderer.php');
$fixtureRoot=__DIR__.'/fixtures';
$manifest=json_decode(file_get_contents($fixtureRoot.'/manifest.json'),true,16,JSON_THROW_ON_ERROR);
$body=file_get_contents($fixtureRoot.'/'.$manifest['canonical']['path']);
$media=['/fixtures/kern-sample.png'=>['width'=>64,'height'=>64]];
$r=new BlockRenderer();
$pass=0;$fail=0;
function guardCheck(string $label,bool $good):void{global $pass,$fail;if($good){++$pass;echo "PASS $label\n";}else{++$fail;echo "FAIL $label\n";}}
function guardReject(string $label,string $body,BlockRenderer $r,array $media):void{
    try{$r->render($body,$media);guardCheck($label.' unexpectedly accepted',false);}
    catch(RenderValidationException $e){guardCheck($label.' ('.$e->reason.')',true);}
    catch(Throwable $e){guardCheck($label.' wrong error type '.$e::class,false);}
}
guardCheck('exact serialized fixture digest',hash('sha256',$body)===$manifest['canonical']['sha256']);
guardCheck('expected public HTML fragment byte equality',$r->render($body,$media)===file_get_contents($fixtureRoot.'/expected-fragment.html'));
guardCheck('same canonical fixture deterministic',$r->render($body,$media)===$r->render($body,$media));
foreach($manifest['reject'] as $item){
    $bad=file_get_contents($fixtureRoot.'/'.$item['path']);
    guardCheck($item['id'].' corpus hash',hash('sha256',$bad)===$item['sha256']);
    guardReject($item['id'],$bad,$r,$media);
}
// Independently exercise exact resource-boundary acceptance and rejection.
$sample='<!-- wp:paragraph --><p>X</p><!-- /wp:paragraph -->';
$empty='<!-- wp:paragraph --><p></p><!-- /wp:paragraph -->';
$sizeBoundary=str_replace('</p>',str_repeat('x',131072-strlen($empty)).'</p>',$empty);
guardCheck('131072 byte body accepted',strlen($sizeBoundary)===131072 && strlen($r->render($sizeBoundary,$media))>0);
guardReject('131073 byte body rejected',str_replace('</p>','x</p>',$sizeBoundary),$r,$media);
guardCheck('128 blocks accepted',substr_count($r->render(str_repeat($sample,128),$media),'<p>X</p>')===128);
guardReject('129 blocks rejected',str_repeat($sample,129),$r,$media);
$nestStart='<!-- wp:group --><div class="wp-block-group">';$nestEnd='</div><!-- /wp:group -->';
guardCheck('eight levels accepted',substr_count($r->render(str_repeat($nestStart,7).$sample.str_repeat($nestEnd,7),$media),'wp-block-group')===7);
guardReject('nine levels rejected',str_repeat($nestStart,8).$sample.str_repeat($nestEnd,8),$r,$media);
guardCheck('exact synthetic image copied to Press',hash_file('sha256',$root.($integrated ? '/public/fixtures/kern-sample.png' : '/fixtures/kern-sample.png'))===$manifest['asset']['sha256']);
echo "RESULT Guard renderer corpus: $pass passed; $fail failed (isolated renderer only)\n";exit($fail!==0?1:0);
