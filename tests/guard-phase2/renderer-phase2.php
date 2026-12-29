<?php
declare(strict_types=1);
/** Guard independent expanded fixture corpus against real Press source. */
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
$repo = $argv[1] ?? dirname(__DIR__,2);
require $repo.'/third_party/gutenberg-v24.7.0/parser.php';
require $repo.'/app/Domain/Publishing/RenderValidationException.php';
require $repo.'/app/Domain/Publishing/SiteRoutePolicy.php';
require $repo.'/app/Domain/Publishing/SitePageContext.php';
require $repo.'/app/Domain/Publishing/BlockRenderer.php';
$r=new BlockRenderer();$media=['/fixtures/kern-sample.png'=>['width'=>64,'height'=>64]];
$pass=0;$fail=0;
function check(string $name,bool $condition):void{global $pass,$fail;if($condition){++$pass;echo "PASS $name\n";}else{++$fail;echo "FAIL $name\n";}}
function reject(string $name,string $body,BlockRenderer $renderer,array $media):void{try{$renderer->render($body,$media);check($name.' unexpectedly accepted',false);}catch(RenderValidationException $e){check($name.' ('.$e->reason.')',true);}catch(Throwable $e){check($name.' wrong exception '.$e::class,false);}}
function fixture(string $dir,array $desc):string{$body=file_get_contents($dir.'/'.$desc['path']);check('fixture SHA '.$desc['path'],hash('sha256',$body)===$desc['sha256']);return $body;}
$dir=__DIR__.'/fixtures/expanded';$manifest=json_decode(file_get_contents($dir.'/manifest.json'),true,16,JSON_THROW_ON_ERROR);
$rendered=[];
foreach($manifest['positive'] as $positive){$body=fixture($dir,$positive);$hash=hash('sha256',$body);try{$html=$r->render($body,$media);$rendered[$positive['path']]=$html;check('actual generated positive '.$positive['path'],strlen($html)>0);check('deterministic and source unchanged '.$positive['path'],$html===$r->render($body,$media)&&$hash===hash('sha256',$body));check('no raw block delimiters/script/event attrs '.$positive['path'],!str_contains($html,'<!--')&&!preg_match('/<script|\son[a-z]+\s*=/i',$html));}catch(Throwable $e){check('positive failed '.$positive['path'].' '.$e::class.' '.$e->getMessage(),false);}}
$all=$rendered['all-blocks.html']??'';
check('actual 13-type semantic public structures',str_contains($all,'<ul class="wp-block-list">')&&str_contains($all,'<ol class="wp-block-list">')&&str_contains($all,'<blockquote class="wp-block-quote">')&&str_contains($all,'<cite>Kern sample</cite>')&&str_contains($all,'class="wp-block-columns"')&&str_contains($all,'class="wp-block-buttons"')&&str_contains($all,'wp-block-separator')&&str_contains($all,'wp-block-spacer'));
check('approved local exact buttons and image dimensions',str_contains($all,'href="/services"')&&str_contains($all,'href="/contact"')&&str_contains($all,'src="/fixtures/kern-sample.png" alt="A simple yellow kernel illustration"')&&str_contains($all,'width="64" height="64"'));
check('only allowed spacer height generated',str_contains($all,'height:48px')&&substr_count($all,'style=')===1);
check('50% column styles generated from approved attributes',substr_count($rendered['columns-50.html']??'','flex-basis:50%')===2);
check('empty paragraph exact safe fragment',trim($rendered['empty-paragraph.html']??'')==='<p></p>');
check('actual edited list/button/quote contents retained',str_contains($rendered['edited-blocks.html']??'','First item Quill edit!')&&str_contains($rendered['edited-blocks.html']??'','Inserted item')&&str_contains($rendered['edited-blocks.html']??'','Explore services now')&&str_contains($rendered['edited-blocks.html']??'','A quote edit.'));
foreach($manifest['reject'] as $bad)reject($bad['id'],fixture($dir,$bad),$r,$media);
// Original Phase1 exact canonical byte fixture and all previous inert negatives.
$v1dir=dirname(__DIR__).'/guard/fixtures';$v1=json_decode(file_get_contents($v1dir.'/manifest.json'),true,16,JSON_THROW_ON_ERROR);
$legacy=fixture($v1dir,$v1['canonical']);check('Phase1 public fragment backward-compatible exact bytes',$r->render($legacy,$media)===file_get_contents($v1dir.'/expected-fragment.html'));
foreach($v1['reject'] as $bad)reject('Phase1 '.$bad['id'],fixture($v1dir,$bad),$r,$media);
$noncanonical=fixture($dir,$manifest['canonical_recovery']);try{$canon=$r->render($noncanonical,$media);check('semantic renderer safe for noncanonical whitespace (NOT editor recovery)', $canon===$all);echo "UNVERIFIED server/editor exact canonical parity until actual browser recovery test\n";}catch(RenderValidationException $e){echo "INFO noncanonical whitespace renderer rejected: {$e->reason}\n";}
$para='<!-- wp:paragraph --><p>X</p><!-- /wp:paragraph -->';$blank='<!-- wp:paragraph --><p></p><!-- /wp:paragraph -->';$at=str_replace('</p>',str_repeat('x',131072-strlen($blank)).'</p>',$blank);
check('131072 byte boundary accepted',strlen($at)===131072&&strlen($r->render($at,$media))>0);reject('131073 bytes',str_replace('</p>','x</p>',$at),$r,$media);
check('128 block boundary accepted',substr_count($r->render(str_repeat($para,128),$media),'<p>X</p>')===128);reject('129 blocks',str_repeat($para,129),$r,$media);
$start='<!-- wp:group --><div class="wp-block-group">';$end='</div><!-- /wp:group -->';check('eight levels accepted',substr_count($r->render(str_repeat($start,7).$para.str_repeat($end,7),$media),'wp-block-group')===7);reject('nine levels',str_repeat($start,8).$para.str_repeat($end,8),$r,$media);
echo "RESULT Guard Phase2 renderer corpus: $pass passed; $fail failed (actual native renderer only)\n";exit($fail?1:0);
