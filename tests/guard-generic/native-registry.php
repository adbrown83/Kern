<?php
declare(strict_types=1);
/** Isolated PHP source-schema validation. No DB/publish/browser claims. */
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
use App\Domain\Publishing\ThemePackage;
use App\Domain\Publishing\ThemeRenderer;
$repo=$argv[1]??dirname(__DIR__,2);
require $repo.'/third_party/gutenberg-v24.7.0/parser.php';
foreach(['RenderValidationException','SiteRoutePolicy','SitePageContext','BlockRenderer','ThemePackage','ThemeRenderer'] as $c)require $repo.'/app/Domain/Publishing/'.$c.'.php';
$pass=0;$fail=0;
function ck(string $label,bool $ok):void{global $pass,$fail;echo ($ok?'PASS ':'FAIL ').$label."\n";$ok?++$pass:++$fail;}
function reject(string $label,callable $fn):void{try{$fn();ck($label.' unexpectedly accepted',false);}catch(RenderValidationException $e){ck($label.' ('.$e->reason.')',true);}catch(Throwable $e){ck($label.' unexpected '.$e::class,false);}}
function checked(array $theme):array{$theme['digest']=ThemePackage::digest($theme['manifest'],$theme['files']);return ThemePackage::validate($theme);}
$renderer=new ThemeRenderer(new BlockRenderer());$media=[];
$core=$renderer->validateTheme(ThemePackage::load($repo.'/themes/starter'),$media);
ck('registered generic starter core only',array_column(ThemePackage::contentTypes($core),'type')===['page','article']);
ck('exact five starter templates',count($core['manifest']['templates'])===5);
$variants=$argv[2]??throw new InvalidArgumentException('Pass generated fresh synthetic source root.');
$custom=$renderer->validateTheme(ThemePackage::load($variants.'/generic-add'),$media);
$types=ThemePackage::contentTypes($custom);
ck('generic custom descriptor exact',array_column($types,'type')===['page','article','field-note']);
$valid=['observation'=>'Guard <literal> & valid','observed_on'=>'2027-01-02'];
ck('exact generic values accepted and sorted',ThemePackage::validateFields($custom,'field-note',$valid)===['observation'=>'Guard <literal> & valid','observed_on'=>'2027-01-02']);
$cases=[
 'unknown type'=>fn()=>ThemePackage::validateFields($custom,'service',[]),
 'missing required'=>fn()=>ThemePackage::validateFields($custom,'field-note',['observation'=>'x']),
 'unknown field'=>fn()=>ThemePackage::validateFields($custom,'field-note',$valid+['unknown'=>'x']),
 'wrong date'=>fn()=>ThemePackage::validateFields($custom,'field-note',['observation'=>'x','observed_on'=>'2027-02-31']),
 'wrong value type'=>fn()=>ThemePackage::validateFields($custom,'field-note',['observation'=>12,'observed_on'=>'2027-01-02']),
 'over length'=>fn()=>ThemePackage::validateFields($custom,'field-note',['observation'=>str_repeat('é',121),'observed_on'=>'2027-01-02']),
 'control value'=>fn()=>ThemePackage::validateFields($custom,'field-note',['observation'=>"bad\x01",'observed_on'=>'2027-01-02']),
];
foreach($cases as $label=>$fn)reject($label,$fn);
foreach([
 'duplicate type ID'=>fn(&$m)=>$m['content_types'][]=$m['content_types'][2],
 'invalid type ID'=>fn(&$m)=>$m['content_types'][2]['type']='../unsafe',
 'invalid control label'=>fn(&$m)=>$m['content_types'][2]['label']="Invalid\x01",
 'unsafe route prefix'=>fn(&$m)=>$m['content_types'][2]['path_prefix']='/../unsafe',
 'reserved route prefix'=>fn(&$m)=>$m['content_types'][2]['path_prefix']='/admin',
 'field duplicate'=>fn(&$m)=>$m['content_types'][2]['fields'][]=$m['content_types'][2]['fields'][0],
 'field key unsafe'=>fn(&$m)=>$m['content_types'][2]['fields'][0]['name']='observation[0]',
 'reserved constructor field'=>fn(&$m)=>$m['content_types'][2]['fields'][0]['name']='constructor',
 'reserved prototype field'=>fn(&$m)=>$m['content_types'][2]['fields'][0]['name']='prototype',
 'field unknown data type'=>fn(&$m)=>$m['content_types'][2]['fields'][0]['type']='javascript',
 'field length zero'=>fn(&$m)=>$m['content_types'][2]['fields'][0]['max_length']=0,
 'field length excessive'=>fn(&$m)=>$m['content_types'][2]['fields'][0]['max_length']=2001,
 'date length disallowed'=>fn(&$m)=>$m['content_types'][2]['fields'][1]['max_length']=32,
 'required flag wrong primitive'=>fn(&$m)=>$m['content_types'][2]['fields'][0]['required']='true',
 'unknown property'=>fn(&$m)=>$m['content_types'][2]['execute']='none',
 'missing core type'=>function(&$m){array_shift($m['content_types']);},
 'changed core field'=>fn(&$m)=>$m['content_types'][1]['fields'][0]['max_length']=1999,
 'removed custom default'=>function(&$m){unset($m['content_type_defaults']['field-note']);},
 'incompatible custom default'=>fn(&$m)=>$m['content_type_defaults']['field-note']='page',
 'unregistered compatibility'=>fn(&$m)=>$m['templates'][0]['compatible_types'][]='not-registered',
 'undeclared field count'=>function(&$m){for($i=0;$i<17;$i++)$m['content_types'][2]['fields'][]=['name'=>'x'.$i,'type'=>'string','required'=>false,'max_length'=>10];},
] as $label=>$change){
 $bad=$custom;$change($bad['manifest']);reject($label,fn()=>checked($bad));
}
$optional=$custom;$optional['manifest']['content_types'][2]['fields'][]=['name'=>'comment','type'=>'string','required'=>false,'max_length'=>30];$optional=checked($optional);
ck('optional omitted field has no implicit value',ThemePackage::validateFields($optional,'field-note',$valid)===$valid);
$r=$renderer->validateTheme(ThemePackage::load($variants.'/generic-remove-unused'),$media);
ck('optional unreferenced template removal validates',count($r['manifest']['templates'])===8&&!in_array('unused-page',array_column($r['manifest']['templates'],'id'),true));
ck('older source remains frozen and still has old template',in_array('unused-page',array_column($custom['manifest']['templates'],'id'),true));
$legacy=$core;unset($legacy['manifest']['content_types']);$legacy['manifest']['content_type_defaults']['staff']='page';$legacy['manifest']['content_type_defaults']['service']='page';
foreach($legacy['manifest']['templates'] as &$entry)if($entry['id']==='page')$entry['compatible_types']=['page','staff','service'];unset($entry);
$legacy=checked($legacy);
ck('historical frozen manifest without registry derives legacy types',count(ThemePackage::contentTypes($legacy))===4);
$effective=$renderer->validateTheme(ThemePackage::load($variants.'/generic-remove-effective'),$media);
ck('effective default removal source alone valid; ownership must deny later',isset($effective['manifest']['content_type_defaults']['field-note'])&&$effective['manifest']['content_type_defaults']['field-note']==='alternate-page'&&!in_array('note-detail',array_column($effective['manifest']['templates'],'id'),true));
$race=$renderer->validateTheme(ThemePackage::load($variants.'/generic-remove-race'),$media);
ck('pre-approved removal source alone valid; activation must recheck ownership',$race['manifest']['version']==='0.8.0'&&!in_array('alternate-page',array_column($race['manifest']['templates'],'id'),true));
echo "GUARD GENERIC NATIVE SUMMARY $pass passed; $fail failed. Native source/renderer only.\n";
exit($fail?1:0);
