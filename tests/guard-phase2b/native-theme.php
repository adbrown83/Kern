<?php
declare(strict_types=1);
/** Independent synthetic ThemePackage/ThemeRenderer probes. Native PHP only;
 * no user/session/database/publication claim. Pass reviewed source checkout. */
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
use App\Domain\Publishing\ThemePackage;
use App\Domain\Publishing\ThemeRenderer;
use App\Domain\Publishing\SitePageContext;
use App\Domain\Publishing\SiteReleasePlanner;
$repo=$argv[1]??dirname(__DIR__,2);
require $repo.'/third_party/gutenberg-v24.7.0/parser.php';
foreach(['RenderValidationException','SiteRoutePolicy','SitePageContext','BlockRenderer','ThemePackage','ThemeRenderer','SiteReleasePlanner'] as $c)require $repo.'/app/Domain/Publishing/'.$c.'.php';
$scenario=json_decode(file_get_contents(__DIR__.'/fixtures/scenario.json'),true,32,JSON_THROW_ON_ERROR);
$media=['/fixtures/kern-sample.png'=>['width'=>64,'height'=>64]];
$blocks=new BlockRenderer();$render=new ThemeRenderer($blocks);$pass=0;$fail=0;
function ck(string $label,bool $ok):void{global $pass,$fail;echo ($ok?'PASS ':'FAIL ').$label."\n";$ok?++$pass:++$fail;}
function reject(string $label,callable $fn):void{try{$fn();ck($label.' unexpectedly accepted',false);}catch(RenderValidationException $e){ck($label.' ('.$e->reason.')',true);}catch(Throwable $e){ck($label.' unexpected '.$e::class,false);}}
function p(string $text):string{return '<!-- wp:paragraph -->' . "\n<p>".htmlspecialchars($text,ENT_QUOTES|ENT_HTML5,'UTF-8')."</p>\n<!-- /wp:paragraph -->";}
function part(string $id):string{return '<!-- wp:kern/part {"id":"'.$id.'"} /-->';}
function field(string $key):string{return '<!-- wp:kern/field {"key":"'.$key.'"} /-->';}
function t(array $body):string{return implode("\n\n",$body);}
function rehash(array $theme):array{foreach($theme['files'] as $path=>$body){$theme['manifest']['sha256'][$path]=hash('sha256',$body);}$theme['theme_json']=$theme['files']['theme.json'];$theme['digest']=ThemePackage::digest($theme['manifest'],$theme['files']);return $theme;}
function change(array $theme,string $path,string $body):array{$theme['files'][$path]=$body;return rehash($theme);}
function override(array $theme,string $key,string $body,string $revision,string $mode='override'):array{
    $entry=ThemePackage::entries($theme)[$key];$theme['overrides'][$key]=['revision_id'=>$revision,'mode'=>$mode,'base_theme_version'=>$theme['manifest']['version'],'base_source_sha256'=>$entry['source_sha256'],'body'=>$body,'contract_version'=>1];return $theme;
}
$bodySlot='<!-- wp:kern/content /-->';$titleSlot='<!-- wp:kern/title /-->';$navSlot='<!-- wp:kern/navigation /-->';$header=part('header');$footer=part('footer');
// Previous B1's custom service/staff fixture is now explicitly opt-in;
// keep the same test coverage without defaulting a generic starter to demo types.
$core=$render->validateTheme(ThemePackage::load($repo.'/themes/starter'),$media);
ck('generic starter only Page and Article',array_column(ThemePackage::contentTypes($core),'type')===['page','article']);
$base=$core;
$base['manifest']['content_types']=ThemePackage::legacyContentTypes();
$base['manifest']['content_type_defaults']['service']='page';
$base['manifest']['content_type_defaults']['staff']='page';
foreach($base['manifest']['templates'] as &$entry)if($entry['id']==='page')$entry['compatible_types']=['page','service','staff'];
unset($entry);
$base=$render->validateTheme(rehash($base),$media);$baseHash=$base['digest'];$manifest=$base['manifest'];
$starterIds=array_column($manifest['templates'],'id');sort($starterIds);$expected=$scenario['starter_template_ids'];sort($expected);ck('exactly five baseline starter template IDs',$starterIds===$expected);
$parts=array_column($manifest['parts'],'id');ck('required shared header/footer',in_array('header',$parts,true)&&in_array('footer',$parts,true));
$css=ThemePackage::stylesheet($base);ck('same deterministic bounded stylesheet and tokens',strlen($css)>0&&$css===ThemePackage::stylesheet($base)&&str_contains($css,'--kern-content-max:44rem'));
$validPage=t([$header,$titleSlot,p($scenario['markers']['template_override']),$bodySlot,$footer]);
$render->validateLayout($base,'template','page',$validPage,$media);ck('valid canonical direct title/body layout probe',true);
$headerBody=t([p($scenario['markers']['header_override']),$navSlot]);$render->validateLayout($base,'part','header',$headerBody,$media);ck('valid header override with navigation probe',true);
$footerBody=p($scenario['markers']['footer_override']);$render->validateLayout($base,'part','footer',$footerBody,$media);ck('valid footer override probe',true);
foreach ([
 'no body slot'=>t([$header,p('Missing'),$footer]),
 'duplicate body'=>t([$header,$bodySlot,$bodySlot,$footer]),
 'duplicate title'=>t([$header,$titleSlot,$titleSlot,$bodySlot,$footer]),
 'missing header'=>t([$bodySlot,$footer]),
 'wrong header order'=>t([$bodySlot,$header,$footer]),
 'duplicate header'=>t([$header,$bodySlot,$header,$footer]),
 'duplicate footer'=>t([$header,$bodySlot,$footer,$footer]),
 'missing footer'=>t([$header,$bodySlot]),
 'part unknown'=>t([$header,part('no-such-part'),$bodySlot,$footer]),
 'field unknown/private'=>t([$header,field('private_field'),$bodySlot,$footer]),
 'field incompatible with page/service/staff'=>t([$header,field('summary'),$bodySlot,$footer]),
 'navigation outside header'=>t([$header,$navSlot,$bodySlot,$footer]),
 'nested slot in group'=>t([$header,'<!-- wp:group --><div class="wp-block-group">'.$bodySlot.'</div><!-- /wp:group -->',$footer]),
 'unknown dynamic slot'=>t([$header,'<!-- wp:kern/execute /-->',$bodySlot,$footer]),
 'dynamic slot attrs'=>t([$header,'<!-- wp:kern/content {"raw":true} /-->',$footer]),
 'invalid field attr shape'=>t([$header,'<!-- wp:kern/field {"key":"summary","format":"raw"} /-->',$bodySlot,$footer]),
 'invalid part traversal'=>t([$header,part('../private'),$bodySlot,$footer]),
 'paired dynamic slot'=>t([$header,'<!-- wp:kern/content --><p>Bad</p><!-- /wp:kern/content -->',$footer]),
 'raw script outside blocks'=>t([$header,'<script>void 0</script>',$bodySlot,$footer]),
 'raw PHP outside blocks'=>t([$header,'<?php /* inert rejection fixture */ ?>',$bodySlot,$footer]),
 'raw HTML event'=>t([$header,'<!-- wp:paragraph --><p onclick="void 0">Bad</p><!-- /wp:paragraph -->',$bodySlot,$footer]),
 'unapproved inline style'=>t([$header,'<!-- wp:paragraph --><p style="position:fixed">Bad</p><!-- /wp:paragraph -->',$bodySlot,$footer]),
 'duplicate navigation and body inside template'=>t([$header,$navSlot,$navSlot,$bodySlot,$footer]),
] as $label=>$source)reject('layout '.$label,fn()=>$render->validateLayout($base,'template','page',$source,$media));
foreach (['body slot'=>$bodySlot,'title slot'=>$titleSlot,'field slot'=>field('summary'),'recursive header'=>part('header'),'footer crossover'=>part('footer'),'repeated nav'=>t([$navSlot,$navSlot])] as $label=>$source)reject('header '.$label,fn()=>$render->validateLayout($base,'part','header',$source,$media));
reject('footer navigation forbidden',fn()=>$render->validateLayout($base,'part','footer',$navSlot,$media));
reject('unknown editable layout ID',fn()=>$render->validateLayout($base,'template','unknown',$validPage,$media));
reject('body cannot directly render layout slot',fn()=>$blocks->render($bodySlot,$media));
$atLimit=t([$header,str_repeat(p('A'),63),$bodySlot,str_repeat(p('B'),62),$footer]);$render->validateLayout($base,'template','page',$atLimit,$media);ck('aggregate 128 layout block limit accepted across stock runs',true);
$tooMany=t([$header,str_repeat(p('A'),63),$bodySlot,str_repeat(p('B'),63),$footer]);reject('129 aggregate layout blocks across separate valid stock runs',fn()=>$render->validateLayout($base,'template','page',$tooMany,$media));
$bad=$base;$bad['digest']=str_repeat('0',64);reject('frozen digest mismatch',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['files']['theme.css'].=' ';reject('file digest mismatch',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['manifest']['version']='../0.2.0';$bad=rehash($bad);reject('invalid version',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['manifest']['templates'][1]['id']='../page';$bad=rehash($bad);reject('unsafe stable id',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['manifest']['templates'][1]['file']='../page.html';$bad=rehash($bad);reject('template source path traversal',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['manifest']['assets']['stylesheet']='https://example.invalid/stylesheet.css';$bad=rehash($bad);reject('remote stylesheet declared',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['manifest']['role_defaults']['home']='article';$bad=rehash($bad);reject('incompatible role default',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['manifest']['content_type_defaults']['staff']='article';$bad=rehash($bad);reject('incompatible type default',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['manifest']['templates'][1]['id']=$bad['manifest']['templates'][0]['id'];$bad=rehash($bad);reject('duplicate layout ID',fn()=>ThemePackage::validate($bad));
$bad=$base;$bad['manifest']['templates'][1]['file']=$bad['manifest']['templates'][0]['file'];$bad=rehash($bad);reject('duplicate source path',fn()=>ThemePackage::validate($bad));
$bad=change($base,'templates/unreferenced.html',$validPage);reject('undeclared source entry',fn()=>ThemePackage::validate($bad));
$bad=change($base,'theme.json','{"version":3,"settings":{"bad":true}}');reject('unsupported theme.json',fn()=>ThemePackage::validate($bad));
$bad=change($base,'theme.json',str_replace('"version": 3','"version": 3, "version": 3',$base['theme_json']));reject('duplicate theme JSON key fails closed',fn()=>ThemePackage::validate($bad));
$tok=json_decode($base['theme_json'],true,32,JSON_THROW_ON_ERROR);$tok['settings']['layout']['contentSize']='url(https://example.invalid)';$bad=change($base,'theme.json',json_encode($tok,JSON_THROW_ON_ERROR));reject('unsafe layout width token',fn()=>ThemePackage::validate($bad));
$tok=json_decode($base['theme_json'],true,32,JSON_THROW_ON_ERROR);$tok['settings']['typography']['fontFamilies'][0]['fontFamily']='"bad"; background:red';$bad=change($base,'theme.json',json_encode($tok,JSON_THROW_ON_ERROR));reject('unsafe font token',fn()=>ThemePackage::validate($bad));
$cycle=$base;foreach(['guard-fragment-a'=>'guard-fragment-b','guard-fragment-b'=>'guard-fragment-a'] as $a=>$b){$path='parts/'.$a.'.html';$cycle['manifest']['parts'][]=['id'=>$a,'file'=>$path,'region'=>'fragment','admin_editable'=>true];$cycle['files'][$path]=part($b);}$cycle=rehash($cycle);reject('recursive fragment dependency',fn()=>$render->validateTheme($cycle,$media));
// Developer-added template shared by service/article, where summary exists
// for each compatible type. New choices do not alter original type defaults.
$custom=$base;$customPath='templates/guard-extra.html';$customId='guard-extra';$custom['manifest']['templates'][]=['id'=>$customId,'file'=>$customPath,'roles'=>['detail'],'compatible_types'=>['service','article'],'admin_editable'=>true];$custom['files'][$customPath]=t([$header,p($scenario['markers']['custom_template']),$titleSlot,field('summary'),$bodySlot,$footer]);$custom=rehash($custom);$render->validateTheme($custom,$media);
ck('developer custom additional template allowed without replacing five defaults',count($custom['manifest']['templates'])===6&&$custom['manifest']['content_type_defaults']===$manifest['content_type_defaults']);
$item=['id'=>'guard-theme-service','type'=>'service','revision_id'=>'guard-theme-service-r1','title'=>'Guard literal <title>','path'=>'/services/guard-theme','body'=>p($scenario['markers']['selected_content']),'contract_version'=>1,'fields'=>['summary'=>$scenario['markers']['field_text']],'locale'=>'en','seo'=>['title'=>'Guard theme fixture'],'template_id'=>$customId];
$site=new SitePageContext('https://kern.example.test','Kern synthetic theme site',$item['path'],'en',$item['path'],null,false,[['label'=>'Home','path'=>'/'],['label'=>'Services','path'=>'/services']]);
$html=$render->renderPage($custom,$item,$media,$site);$ctx=$render->editorContext($custom,$item,$media,$site);
ck('custom body, typed text and title escaped without raw field tags',str_contains($html,$scenario['markers']['selected_content'])&&str_contains($html,'Guard literal &lt;not-an-element&gt; &amp; safe text')&&str_contains($html,'Guard literal &lt;title&gt;')&&!str_contains($html,'<not-an-element>')&&!str_contains($html,'<!-- wp:'));
ck('template order, protected site regions and styles present',str_contains($html,$ctx['header_html'])&&str_contains($html,$ctx['footer_html'])&&str_contains($html,$ctx['before_html'])&&$ctx['stylesheet']['bytes']===ThemePackage::stylesheet($custom)&&$ctx['stylesheet']['sha256']===hash('sha256',$ctx['stylesheet']['bytes']));
$article=$item;$article['type']='article';$article['path']='/news/guard-theme';$article['fields']['published_on']='2026-12-01';ck('one custom layout compatible with multiple types',$render->select($custom,$article)['id']===$customId&&$render->select($custom,$item)['id']===$customId);
$default=$item;unset($default['template_id']);ck('same service type can use default alternative',$render->select($custom,$default)['id']==='page');
$invalid=$item;$invalid['template_id']='home';reject('incompatible explicit template choice',fn()=>$render->select($custom,$invalid));
$invalid=$item;$invalid['template_id']='not-declared';reject('unknown explicit template choice',fn()=>$render->select($custom,$invalid));
$invalid=$item;$invalid['body']='<!-- wp:heading {"level":1} --><h1 class="wp-block-heading">Duplicate</h1><!-- /wp:heading -->';reject('title slot prevents duplicate body h1',fn()=>$render->renderPage($custom,$invalid,$media,$site));
$over=override($custom,'part:header',$headerBody,'guard-header-r1');$over=override($over,'part:footer',$footerBody,'guard-footer-r1');$over=$render->validateTheme($over,$media);$oldHtml=$render->renderPage($over,$item,$media,$site);$metadata=$render->metadata($over,[$item['path']=>$item]);
ck('exact selected header/footer revision metadata and rendered content',str_contains($oldHtml,$scenario['markers']['header_override'])&&str_contains($oldHtml,$scenario['markers']['footer_override'])&&$metadata['entries']['part:header']['revision_id']==='guard-header-r1'&&$metadata['item_templates'][$item['path']]['id']===$customId&&$metadata['entries']['part:header']['body_sha256']===hash('sha256',$headerBody));
ck('source files unchanged by immutable override',$over['files']===$custom['files']&&$over['digest']===$custom['digest']);
$reset=override($over,'part:header',$custom['files']['parts/header.html'],'guard-header-reset-r2','default');$reset=$render->validateTheme($reset,$media);$resetHtml=$render->renderPage($reset,$item,$media,$site);ck('explicit reset restores approved default and preserves preceding object snapshot',!str_contains($resetHtml,$scenario['markers']['header_override'])&&str_contains($oldHtml,$scenario['markers']['header_override'])&&$reset['overrides']['part:header']['revision_id']==='guard-header-reset-r2'&&$reset['files']===$custom['files']);
$invalid=$reset;$invalid['overrides']['part:header']['body']=p('Not approved source');reject('reset cannot inject arbitrary different source',fn()=>ThemePackage::validate($invalid));
$invalid=$over;$invalid['overrides']['part:header']['base_source_sha256']=str_repeat('0',64);reject('same-version override wrong base digest',fn()=>ThemePackage::validate($invalid));
$upgrade=$over;$upgrade['manifest']['version']='0.2.0';$json=json_decode($upgrade['theme_json'],true,32,JSON_THROW_ON_ERROR);$json['settings']['color']['palette'][0]['color']='#29401d';$upgrade['files']['theme.json']=json_encode($json,JSON_THROW_ON_ERROR);$upgrade['files']['parts/footer.html']=p('Guard new developer footer default');$upgrade=rehash($upgrade);$upgrade=$render->validateTheme($upgrade,$media);$newHtml=$render->renderPage($upgrade,$item,$media,$site);
ck('compatible upgrade retains actual published overrides by stable IDs, new version/style digest',str_contains($newHtml,$scenario['markers']['header_override'])&&str_contains($newHtml,$scenario['markers']['footer_override'])&&$upgrade['overrides']===$over['overrides']&&$upgrade['digest']!==$over['digest']&&ThemePackage::stylesheet($upgrade)!==ThemePackage::stylesheet($over));
ck('old frozen object retained exact rendered output after upgrade',$oldHtml===$render->renderPage($over,$item,$media,$site)&&$baseHash===$base['digest']);
$staleReset=$upgrade;$staleReset['overrides']['part:header']=$reset['overrides']['part:header'];reject('old-version reset requires newly selected compatible current default',fn()=>ThemePackage::validate($staleReset));
$removed=$upgrade;unset($removed['files'][$customPath],$removed['manifest']['sha256'][$customPath]);$removed['manifest']['templates']=array_values(array_filter($removed['manifest']['templates'],fn($e)=>$e['id']!==$customId));$removed=rehash($removed);$render->validateTheme($removed,$media);reject('removed explicitly selected layout cannot silently substitute',fn()=>$render->select($removed,$item));
echo "RESULT Guard B1 native theme: $pass passed; $fail failed; native only (no actual DB/browser/site activation proof).\n";exit($fail?1:0);
