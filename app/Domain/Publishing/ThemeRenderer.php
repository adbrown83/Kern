<?php
declare(strict_types=1);

namespace App\Domain\Publishing;

/** One layout resolver; trusted generated HTML only. Dynamic slots are root-only. */
final class ThemeRenderer
{
    private const MAX_EXPANSIONS=128;
    public function __construct(private readonly BlockRenderer $blocks) {}

    /** Save-time check; caller enforces privileged edit and exact revision policy. */
    public function validateLayout(array $theme,string $kind,string $entryId,string $body,array $media): void
    {
        $theme=ThemePackage::validate($theme);
        $entries=ThemePackage::entries($theme);
        $key=$kind.':'.$entryId;
        if (!isset($entries[$key])||!$entries[$key]['admin_editable']) $this->fail('Layout is not declared editable.');
        $entries[$key]['body']=$body;
        $this->validateEntries($entries,$media,ThemePackage::contentTypes($theme));
    }

    /** Validate even unused layouts; removed referenced IDs, cycles and incompatible field keys fail closed. */
    public function validateTheme(array $theme,array $media): array
    {
        $theme=ThemePackage::validate($theme);
        $this->validateEntries(ThemePackage::entries($theme),$media,ThemePackage::contentTypes($theme));
        return $theme;
    }

    private function validateEntries(array $entries,array $media,array $descriptors): void
    {
        $types=array_column($descriptors,null,'type');
        foreach ($entries as $key=>$entry) {
            $type=str_starts_with($key,'template:')?'template':'part';
            $tokens=$this->tokens($entry['body'],$media);
            $slots=array_column(array_filter($tokens,fn($t)=>$t['type']==='slot'),'name');
            if ($type==='template') {
                if (count(array_keys($slots,'content',true))!==1||count(array_keys($slots,'title',true))>1) $this->fail('Template must contain exactly one direct body slot and at most one title.');
                if (($tokens[0]['name']??null)!=='part'||($tokens[0]['id']??null)!=='header'
                    ||($tokens[count($tokens)-1]['name']??null)!=='part'||($tokens[count($tokens)-1]['id']??null)!=='footer') $this->fail('Template must begin with header and end with footer.');
            } elseif (array_intersect($slots,['content','title','field'])) $this->fail('Parts cannot include page-only slots.');
            if (count(array_keys($slots,'navigation',true))>1) $this->fail('Repeated navigation slot.');
            foreach ($tokens as $i=>$t) {
                if ($t['type']!=='slot') continue;
                if ($t['name']==='field') {
                    foreach ($entry['compatible_types']??[] as $contentType) {
                        if (!in_array($t['key'],array_column($types[$contentType]['fields'],'name'),true)) $this->fail('Field is not available for every compatible content type.');
                    }
                }
                if ($t['name']==='part') {
                    $target=$entries['part:'.$t['id']]??null;
                    if (!$target) $this->fail('Referenced theme part does not exist.');
                    if ($target['region']!=='fragment' && ($type!=='template'
                        ||($target['region']==='header'&&$i!==0)||($target['region']==='footer'&&$i!==count($tokens)-1))) $this->fail('Header/footer regions must appear once as template boundaries.');
                }
                if ($t['name']==='navigation'&&($type!=='part'||$entry['region']!=='header')) $this->fail('Primary navigation is restricted to the header region.');
            }
        }
        foreach ($entries as $key=>$entry) {
            $budget=0; $bytes=0; $this->walk($key,$entries,$media,[],$budget,$bytes);
        }
    }

    private function walk(string $key,array $entries,array $media,array $stack,int &$budget,int &$bytes): void
    {
        if (in_array($key,$stack,true)||count($stack)>=8||++$budget>self::MAX_EXPANSIONS) $this->fail('Part dependency cycle or expansion limit.');
        $stack[]=$key;
        $bytes+=strlen($entries[$key]['body']);
        if ($bytes>524288) $this->fail('Expanded layout exceeds size limit.');
        foreach ($this->tokens($entries[$key]['body'],$media) as $t)
            if ($t['type']==='slot'&&$t['name']==='part') $this->walk('part:'.$t['id'],$entries,$media,$stack,$budget,$bytes);
    }

    /** Each stock run passes unchanged through the existing strict renderer.
     * Splitting a nested dynamic comment breaks stock grammar, and is rejected.
     */
    private function tokens(string $body,array $media): array
    {
        // B2a uploads are authorized for ordinary bodies only, never layout/part overrides.
        $media=array_filter($media,fn($record,$path)=>!is_string($path)||!str_starts_with($path,'/media/'),ARRAY_FILTER_USE_BOTH);
        if (strlen($body)>131072||!preg_match('//u',$body)||preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/',$body)) $this->fail('Invalid layout document.');
        if (preg_match_all('~<!--[ \t\r\n]+wp:~',$body)>128) $this->fail('Aggregate layout block count exceeds limit.');
        $pieces=preg_split('~(<!--\s+wp:kern/[^>]*?-->)~s',$body,-1,PREG_SPLIT_DELIM_CAPTURE);
        $tokens=[];
        foreach ($pieces as $piece) {
            if (trim($piece)==='') continue;
            if (count($tokens)>=128) $this->fail('Layout token limit.');
            if (preg_match('~\A<!-- wp:kern/(content|title|navigation) /-->\z~D',$piece,$m)) {
                $tokens[]=['type'=>'slot','name'=>$m[1]];
            } elseif (preg_match('~\A<!-- wp:kern/part \{"id":"([a-z][a-z0-9-]{0,63})"\} /-->\z~D',$piece,$m)) {
                $tokens[]=['type'=>'slot','name'=>'part','id'=>$m[1]];
            } elseif (preg_match('~\A<!-- wp:kern/field \{"key":"([a-z][a-z0-9_]{0,63})"\} /-->\z~D',$piece,$m)) {
                $tokens[]=['type'=>'slot','name'=>'field','key'=>$m[1]];
            } else {
                if (BlockRenderer::hasHeadingDesignMarker($piece)||BlockRenderer::hasParagraphDesignMarker($piece)) $this->fail('Block design overrides are supported only in ordinary content bodies.');
                $tokens[]=['type'=>'stock','html'=>$this->blocks->render($piece,$media)];
            }
        }
        if (!$tokens) $this->fail('Empty layout.');
        return $tokens;
    }

    public function select(array $theme,array $item): array
    {
        $m=$theme['manifest']; $entries=ThemePackage::entries($theme);
        if (!in_array($item['type'],array_column(ThemePackage::contentTypes($theme),'type'),true)) $this->fail('Selected content type is no longer registered.');
        $role=match($item['path']){'/'=>'home','/404'=>'not_found',default=>'detail'};
        $id=$item['template_id']??null;
        if ($id!==null) {
            ThemePackage::id($id);
            if ($role==='detail'&&in_array('archive',$entries['template:'.$id]['roles']??[],true)&&$item['type']==='page') $role='archive';
        } else {
            $id=$role==='detail'?($m['content_type_defaults'][$item['type']]??$m['role_defaults']['detail']):$m['role_defaults'][$role];
        }
        $entry=$entries['template:'.$id]??null;
        if (!$entry||!in_array($role,$entry['roles'],true)||!in_array($item['type'],$entry['compatible_types'],true)) $this->fail('Missing or incompatible selected layout.');
        return $entry;
    }

    public function editorContext(array $theme,array $item,array $media,SitePageContext $site,array $blockStyles=[]): array
    {
        $theme=$this->validateTheme($theme,$media);
        $item['fields']=ThemePackage::validateFields($theme,$item['type'],$item['fields']??[]);
        $types=array_column(ThemePackage::contentTypes($theme),null,'type');
        $fields=array_column($types[$item['type']]['fields'],null,'name');
        $entries=ThemePackage::entries($theme); $template=$this->select($theme,$item);
        $tokens=$this->tokens($template['body'],$media);
        $header=''; $footer=''; $before=''; $after=''; $found=false; $nav=0;
        $renderPart=function(string $id) use (&$renderPart,$entries,$media,$site,&$nav): string {
            $entry=$entries['part:'.$id]; $out='';
            foreach ($this->tokens($entry['body'],$media) as $t) {
                if ($t['type']==='stock') $out.=$t['html'];
                elseif ($t['name']==='part') $out.=$renderPart($t['id']);
                elseif ($t['name']==='navigation') {
                    if (++$nav>1) $this->fail('Repeated primary navigation.');
                    $out.='<a href="/">'.$this->e($site->siteTitle).'</a>';
                    if ($site->navigation!==[]) {
                        $out.='<nav aria-label="Primary"><ul>';
                        foreach ($site->navigation as $entry) $out.='<li><a href="'.$this->e($entry['path']).'"'.($entry['path']===$site->path?' aria-current="page"':'').'>'.$this->e($entry['label']).'</a></li>';
                        $out.='</ul></nav>';
                    }
                }
            }
            return $out;
        };
        foreach ($tokens as $t) {
            if ($t['type']==='stock') $html=$t['html'];
            elseif ($t['name']==='content') {$found=true; continue;}
            elseif ($t['name']==='part') {
                $html=$renderPart($t['id']);
                if ($t['id']==='header') {$header='<header class="kern-site-header kern-content">'.$html.'</header>'; continue;}
                if ($t['id']==='footer') {$footer='<footer class="kern-site-footer kern-content">'.$html.'</footer>'; continue;}
            } elseif ($t['name']==='title') {
                if (preg_match('~<h1(?:\s|>)~i',$this->blocks->render($item['body'],$media))) $this->fail('Title slot would duplicate a body H1.');
                $html='<h1 class="wp-block-heading">'.$this->e(SiteRoutePolicy::text($item['title'],250))."</h1>\n";
            } elseif ($t['name']==='field') {
                $definition=$fields[$t['key']]??null;
                if (!$definition) $this->fail('Selected typed field is not registered.');
                if (!array_key_exists($t['key'],$item['fields'])) {
                    if ($definition['required']) $this->fail('Selected typed field value missing.');
                    continue;
                }
                $value=$item['fields'][$t['key']];
                if ($definition['type']==='date') {
                    if (!preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$value)||!checkdate((int)substr($value,5,2),(int)substr($value,8,2),(int)substr($value,0,4))) $this->fail('Invalid date field.');
                    $html='<p class="kern-field"><time datetime="'.$this->e($value).'">'.$this->e($value)."</time></p>\n";
                } else {
                    $html='<p class="kern-field">'.$this->e($value)."</p>\n";
                }
            } else {$this->fail('Unexpected template slot.');}
            if ($found) $after.=$html; else $before.=$html;
        }
        $css=ThemePackage::stylesheet($theme);
        $pageStyles=BlockRenderer::hasGalleryMarker($item['body'])||BlockRenderer::hasHeadingDesignMarker($item['body'])||BlockRenderer::hasParagraphDesignMarker($item['body'])?BlockStyles::forPage($blockStyles,$item['body']):[];
        return ['version'=>1,'theme_id'=>$theme['manifest']['id'],'theme_version'=>$theme['manifest']['version'],
            'header_html'=>$header,'before_html'=>$before,'after_html'=>$after,'footer_html'=>$footer,
            'style_tokens'=>ThemePackage::editorTokens($theme),
            'stylesheet'=>['path'=>BlockRenderer::stylesheetPath($css),'sha256'=>hash('sha256',$css),'bytes'=>$css]]+($pageStyles===[]?[]:['block_styles'=>$pageStyles]);
    }

    public function renderPage(array $theme,array $item,array $media,SitePageContext $site,array $blockStyles=[]): string
    {
        $context=$this->editorContext($theme,$item,$media,$site,$blockStyles);
        return $this->blocks->renderDocument($item['seo']['title'],$item['body'],$media,$context['stylesheet']['bytes'],$site,$context,$context['block_styles']??[])['html'];
    }

    public function metadata(array $theme,array $items): array
    {
        $entries=[]; $overrides=[]; $bindings=[];
        foreach (ThemePackage::entries($theme) as $key=>$e) {
            $entries[$key]=['source_sha256'=>$e['source_sha256'],'body_sha256'=>hash('sha256',$e['body']),'revision_id'=>$e['revision_id'],'mode'=>$e['mode']];
            if (isset($theme['overrides'][$key])) {
                $o=$theme['overrides'][$key]; unset($o['body'],$o['contract_version']);
                $overrides[$key]=$o+['body_sha256'=>$entries[$key]['body_sha256']];
            }
        }
        foreach ($items as $path=>$item) {
            $e=$this->select($theme,$item);
            $bindings[$path]=['id'=>$e['id'],'revision_id'=>$e['revision_id'],'source_sha256'=>$e['source_sha256'],'body_sha256'=>hash('sha256',$e['body'])];
        }
        $css=ThemePackage::stylesheet($theme);
        return ['id'=>$theme['manifest']['id'],'version'=>$theme['manifest']['version'],'digest'=>$theme['digest'],
            'stylesheet'=>['path'=>BlockRenderer::stylesheetPath($css),'sha256'=>hash('sha256',$css)],'overrides'=>$overrides,'entries'=>$entries,'item_templates'=>$bindings];
    }
    private function e(string $value): string {return htmlspecialchars($value,ENT_QUOTES|ENT_SUBSTITUTE|ENT_HTML5,'UTF-8');}
    private function fail(string $message): never {throw new RenderValidationException('invalid_layout',$message);}
}
