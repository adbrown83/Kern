<?php
declare(strict_types=1);

namespace App\Domain\Publishing;

/**
 * Phase 2A: deliberately restricted grammar for known pinned stock save() output.
 *
 * WP_Block_Parser is a pinned dependency, loaded by the caller. It separates
 * the block tree; it is NOT the validator or the renderer. All emitted tags
 * and attributes are generated here. Canonical editor input is never altered.
 * No WordPress runtime, PHP templates from input, raw HTML, arbitrary URLs,
 * arbitrary CSS, network fetching, custom blocks, or plugin callbacks. Only two\n * bounded numeric style properties (column flex-basis and spacer height) are\n * reconstructed from validated block attributes, never copied from editor CSS.
 */
final class BlockRenderer
{
    private const BLOCK_NAMES = ['paragraph', 'heading', 'image', 'group', 'list', 'list-item', 'buttons', 'button', 'columns', 'column', 'quote', 'separator', 'spacer','gallery'];
    private const CONTAINERS = ['core/group','core/list','core/list-item','core/buttons','core/columns','core/column','core/quote','core/gallery'];
    private const REQUIRED_PARENTS = ['core/list-item'=>'core/list','core/button'=>'core/buttons','core/column'=>'core/columns'];
    private const CHILD_TYPES = ['core/list'=>['core/list-item'],'core/list-item'=>['core/list'],'core/buttons'=>['core/button'],'core/columns'=>['core/column'],'core/quote'=>['core/paragraph'],'core/gallery'=>['core/image']];
    private const MAX_BYTES = 131072;
    private const MAX_BLOCKS = 128;
    private const MAX_DEPTH = 8;
    private const INLINE_TAGS = ['strong', 'em', 's', 'code', 'sub', 'sup'];

    /**
     * @param array<string, array{id?: int|null, width?: int, height?: int}> $approvedMediaMap
     */
    public function render(string $canonicalBody, array $approvedMediaMap): string
    {
        if (!class_exists(\WP_Block_Parser::class, false)) {
            throw new \LogicException('Pinned Gutenberg PHP parser must be loaded explicitly.');
        }
        $this->assertDocument($canonicalBody);
        $blocks = (new \WP_Block_Parser())->parse($canonicalBody);
        if (!is_array($blocks)) {
            $this->invalid('parse_failure', 'Block parsing failed.');
        }

        $result = '';
        $count = 0;
        foreach ($blocks as $block) {
            if (($block['blockName'] ?? null) === null) {
                if (trim($block['innerHTML'] ?? '') !== '') {
                    $this->invalid('raw_html', 'Content outside supported blocks is not allowed.');
                }
                continue;
            }
            $result .= $this->renderBlock($block, $approvedMediaMap, 1, $count);
        }
        if ($count === 0) {
            $this->invalid('empty_page', 'Add at least one supported block.');
        }
        return $result;
    }

    /**
     * Resolve syntactic references from the same strict parser/markup grammar.
     * Probe records permit structural validation only; never imply registry
     * approval or byte authorization. The final render uses real selected records.
     * @return list<array{path:string,id:int|null}>
     */
    public function mediaReferences(string $canonicalBody): array
    {
        if (!class_exists(\WP_Block_Parser::class,false)) throw new \LogicException('Pinned Gutenberg PHP parser must be loaded explicitly.');
        $this->assertDocument($canonicalBody);
        $blocks=(new \WP_Block_Parser())->parse($canonicalBody);
        $refs=[];$probe=[];
        $walk=function(array $documents) use (&$walk,&$refs,&$probe): void {
            foreach ($documents as $block) {
                if (($block['blockName']??null)==='core/image') {
                    $r=$this->imageMarkup($block['attrs'],$block['innerHTML']);
                    $path=$r['path'];$id=$r['id'];
                    if (isset($refs[$path])&&$refs[$path]['id']!==$id) $this->invalid('invalid_media_id','Conflicting image IDs in document.');
                    $refs[$path]=['path'=>$path,'id'=>$id];
                    $record=['width'=>1,'height'=>1,'id'=>$id];
                    if (str_starts_with($path,'/media/')) $record+=MediaAssetPolicy::pathInfo($path);
                    $probe[$path]=$record;
                }
                $walk($block['innerBlocks']??[]);
            }
        };
        $walk($blocks);
        $this->render($canonicalBody,$probe); // same stock/nesting/rich-text validator
        return array_values($refs);
    }

    /**
     * Trusted document shell for authorized preview and static publication.
     * CSS href is derived from server-controlled stylesheet bytes, never a URL
     * or CSS provided by an editor. Same inputs produce byte-identical HTML.
     *
     * @return array{fragment:string,html:string,stylesheet_path:string}
     */
    public function renderDocument(string $title, string $canonicalBody, array $approvedMediaMap, string $trustedThemeCss, ?SitePageContext $site = null, ?array $layout = null,array $blockStyles=[]): array
    {
        $fragment = $this->render($canonicalBody, $approvedMediaMap);
        if (!preg_match('//u', $title) || strlen($title) > 250 || preg_match('/[\x00-\x1F\x7F]/', $title)) {
            $this->invalid('invalid_title', 'Invalid page title.');
        }
        $stylesheet = self::stylesheetPath($trustedThemeCss);
        $blockLinks='';
        if ($blockStyles!==[]||self::hasGalleryMarker($canonicalBody)||self::hasHeadingDesignMarker($canonicalBody)||self::hasParagraphDesignMarker($canonicalBody)) {
            foreach (BlockStyles::validate($blockStyles,[$canonicalBody]) as $record) {
                $blockLinks.='<link rel="stylesheet" href="'.$this->escape($record['path'])."\">\n";
            }
        }
        $safeTitle = $this->escape($title);
        $lang = $site === null ? 'en' : $this->escape($site->locale);
        $metadata = '';
        $header = '';
        $mainAttributes = 'class="kern-content"';
        if ($site !== null) {
            if ($site->description !== null) {
                $metadata .= '<meta name="description" content="'.$this->escape($site->description)."\">\n";
            }
            if ($site->noindex) {
                $metadata .= "<meta name=\"robots\" content=\"noindex,follow\">\n";
            }
            if ($site->canonicalPath !== null) {
                $metadata .= '<link rel="canonical" href="'.$this->escape($site->origin.$site->canonicalPath)."\">\n";
            }
            $header = '<a href="#kern-content">Skip to content</a><header class="kern-site-header"><a href="/">'.$this->escape($site->siteTitle).'</a>';
            if ($site->navigation !== []) {
                $header .= '<nav aria-label="Primary"><ul>';
                foreach ($site->navigation as $entry) {
                    $header .= '<li><a href="'.$this->escape($entry['path']).'"'
                        .($entry['path'] === $site->path ? ' aria-current="page"' : '')
                        .'>'.$this->escape($entry['label']).'</a></li>';
                }
                $header .= '</ul></nav>';
            }
            $header .= "</header>\n";
            $mainAttributes = 'id="kern-content" class="kern-content" tabindex="-1"';
        }
        $footer = '';
        if ($layout !== null && $site !== null) {
            // Only ThemeRenderer's validated, server-generated fragments may reach this internal boundary.
            $header = '<a href="#kern-content">Skip to content</a>'.$layout['header_html'];
            $fragment = $layout['before_html'].$fragment.$layout['after_html'];
            $footer = $layout['footer_html'];
        }
        $html = "<!doctype html>\n<html lang=\"".$lang."\">\n<head>\n<meta charset=\"utf-8\">\n"
            ."<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>".$safeTitle."</title>\n"
            .$metadata.$blockLinks."<link rel=\"stylesheet\" href=\"".$stylesheet."\">\n</head>\n"
            ."<body>".$header."<main ".$mainAttributes.">\n".$fragment."</main>".$footer."</body>\n</html>\n";
        return ['fragment' => $fragment, 'html' => $html, 'stylesheet_path' => $stylesheet];
    }

    public function renderPage(string $title, string $canonicalBody, array $approvedMediaMap, string $trustedThemeCss, ?SitePageContext $site = null,array $blockStyles=[]): string
    {
        return $this->renderDocument($title, $canonicalBody, $approvedMediaMap, $trustedThemeCss, $site,null,$blockStyles)['html'];
    }

    /** Cheap canonical marker avoids parsing old non-Gallery documents solely
     * for supplemental style detection; actual resolver uses pinned tree. */
    public static function hasGalleryMarker(string $body): bool
    {
        return preg_match('~<!--[ \t\r\n]+wp:gallery[ \t\r\n]~',$body)===1;
    }

    /** Inspect the actual pinned tree for a Heading design override.
     * Plain historical heading markup avoids extra parsing and class dependencies.
     */
    public static function hasHeadingDesignMarker(string $body): bool
    {
        return self::hasDesignMarker($body,'heading');
    }

    public static function hasParagraphDesignMarker(string $body): bool
    {
        return self::hasDesignMarker($body,'paragraph');
    }

    private static function hasDesignMarker(string $body,string $name): bool
    {
        if (preg_match('~<!--[ \t\r\n]+wp:'.$name.'[ \t\r\n]+\{~',$body)!==1) return false;
        if (!class_exists(\WP_Block_Parser::class,false)) throw new \LogicException('Pinned Gutenberg PHP parser must be loaded explicitly.');
        $walk=function(array $blocks) use (&$walk,$name):bool {
            foreach ($blocks as $block) {
                if (($block['blockName']??null)==='core/'.$name&&array_intersect(['textColor','backgroundColor','style'],array_keys($block['attrs']??[]))) return true;
                if ($walk($block['innerBlocks']??[])) return true;
            }
            return false;
        };
        return $walk((new \WP_Block_Parser())->parse($body));
    }

    public static function stylesheetPath(string $trustedThemeCss): string
    {
        if ($trustedThemeCss === '' || strlen($trustedThemeCss) > 131072) {
            throw new RenderValidationException('invalid_theme', 'Missing or oversized trusted theme stylesheet.');
        }
        return '/assets/theme-'.hash('sha256', $trustedThemeCss).'.css';
    }

    /**
     * The upstream parser recovers implicitly closed and mismatched blocks.
     * Validate the comment grammar, depth, count, and balanced names first.
     */
    private function assertDocument(string $body): void
    {
        if (strlen($body) > self::MAX_BYTES) {
            $this->invalid('document_size', 'Block document is too large for the spike.');
        }
        if (!preg_match('//u', $body) || preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', $body)) {
            $this->invalid('invalid_encoding', 'Block document must use valid UTF-8 text.');
        }
        $position = 0;
        $stack = [];
        $count = 0;
        while (($start = strpos($body, '<!--', $position)) !== false) {
            $end = strpos($body, '-->', $start + 4);
            if ($end === false) {
                $this->invalid('malformed_delimiter', 'Unclosed block comment.');
            }
            $token = substr($body, $start, $end + 3 - $start);
            if (!preg_match('/\A<!--[ \t\r\n]+(\/?)wp:([a-z][a-z0-9_\/-]*)(?:[ \t\r\n]+(\{.*\}))?[ \t\r\n]+-->\z/sD', $token, $matches)) {
                $this->invalid('malformed_delimiter', 'Only supported non-self-closing block comments are allowed.');
            }
            $name = $matches[2];
            if (!in_array($name, self::BLOCK_NAMES, true)) {
                $this->invalid('unsupported_block', 'Unsupported block name.');
            }
            if ($matches[1] === '/') {
                if (isset($matches[3]) && $matches[3] !== '') {
                    $this->invalid('malformed_delimiter', 'Closing block may not have attributes.');
                }
                if (array_pop($stack) !== $name) {
                    $this->invalid('malformed_delimiter', 'Mismatched closing block.');
                }
            } else {
                if (isset($matches[3]) && $matches[3] !== '') {
                    try {
                        $attributes = json_decode($matches[3], false, 16, JSON_THROW_ON_ERROR);
                    } catch (\JsonException) {
                        $this->invalid('invalid_attributes', 'Invalid block attributes JSON.');
                    }
                    if (!$attributes instanceof \stdClass) {
                        $this->invalid('invalid_attributes', 'Block attributes must be a JSON object.');
                    }
                    // Allowed schemas only contain fixed or scalar values. Reject
                    // duplicate object members before the permissive parser decodes them.
                    preg_match_all('/"(?:[^"\\\\]|\\\\.)*"[ \t\r\n]*:/s', $matches[3], $keys);
                    if (count($keys[0]) !== $this->countObjectKeys($attributes)) {
                        $this->invalid('invalid_attributes', 'Ambiguous or duplicate attribute keys.');
                    }
                }
                $stack[] = $name;
                if (count($stack) > self::MAX_DEPTH) {
                    $this->invalid('block_depth', 'Block nesting exceeds the spike limit.');
                }
                if (++$count > self::MAX_BLOCKS) {
                    $this->invalid('block_count', 'Too many blocks for the spike.');
                }
            }
            $position = $end + 3;
        }
        if ($stack !== [] || $count === 0) {
            $this->invalid('malformed_delimiter', 'No complete balanced supported document.');
        }
    }

    private function countObjectKeys(mixed $value): int
    {
        if ($value instanceof \stdClass) {
            $count = count(get_object_vars($value));
            foreach ($value as $v) {
                $count += $this->countObjectKeys($v);
            }
            return $count;
        }
        if (is_array($value)) {
            return array_sum(array_map(fn ($v) => $this->countObjectKeys($v), $value));
        }
        return 0;
    }

    /**
     * @param array<string,mixed> $block
     */
    private function renderBlock(array $block, array $media, int $depth, int &$count, ?string $parent = null): string
    {
        if (++$count > self::MAX_BLOCKS || $depth > self::MAX_DEPTH) {
            $this->invalid('block_limit', 'Block document exceeds the spike limit.');
        }
        $name = $block['blockName'] ?? null;
        $attrs = $block['attrs'] ?? null;
        $children = $block['innerBlocks'] ?? null;
        $parts = $block['innerContent'] ?? null;
        $html = $block['innerHTML'] ?? null;
        if (!is_array($attrs) || !is_array($children) || !is_array($parts) || !is_string($html)) {
            $this->invalid('invalid_block_tree', 'Invalid parser output.');
        }
        if (!in_array($name, self::CONTAINERS, true) && ($children !== [] || in_array(null, $parts, true))) {
            $this->invalid('invalid_nesting', 'This block cannot contain child blocks.');
        }
        if (isset(self::REQUIRED_PARENTS[$name]) && self::REQUIRED_PARENTS[$name] !== $parent) {
            $this->invalid('invalid_nesting', 'Block requires its supported parent context.');
        }
        if ($parent !== null && isset(self::CHILD_TYPES[$parent])
            && !in_array($name, self::CHILD_TYPES[$parent], true)) {
            $this->invalid('invalid_nesting', 'Unsupported child block for this parent.');
        }

        switch ($name) {
            case 'core/paragraph':
                $this->onlyKeys($attrs, ['textColor','backgroundColor','style']);
                $opening=$this->designOpening('p',[],$attrs);
                if (!preg_match('~\A\s*'.preg_quote($opening,'~').'(.*)</p>\s*\z~sD', $html, $m)) {
                    $this->invalid('invalid_markup', 'Paragraph markup must match approved design tokens.');
                }
                return $opening.$this->renderRichText($m[1])."</p>\n";

            case 'core/heading':
                $this->onlyKeys($attrs, ['level','textColor','backgroundColor','style']);
                $level = array_key_exists('level', $attrs) ? $attrs['level'] : 2;
                if (!is_int($level) || $level < 1 || $level > 6) {
                    $this->invalid('invalid_attributes', 'Heading level must be an integer from 1 to 6.');
                }
                $opening=$this->designOpening('h'.$level,['wp-block-heading'],$attrs);
                if (!preg_match('~\A\s*'.preg_quote($opening,'~').'(.*)</h'.$level.'>\s*\z~sD', $html, $m)) {
                    $this->invalid('invalid_markup', 'Heading markup must match its level and approved design tokens.');
                }
                return $opening.$this->renderRichText($m[1]).'</h'.$level.">\n";

            case 'core/image':
                return $this->renderImage($attrs, $html, $media);

            case 'core/gallery':
                return $this->renderGallery($attrs,$children,$parts,$media,$depth,$count);

            case 'core/group':
                $this->onlyKeys($attrs, ['layout']);
                if (array_key_exists('layout', $attrs) && $attrs['layout'] !== ['type' => 'constrained']) {
                    $this->invalid('invalid_attributes', 'Only the default constrained group layout is supported.');
                }
                return $this->renderContainer('<div class="wp-block-group">', '</div>', $parts, $children, $media, $depth, $count, $name);

            case 'core/list':
                $this->onlyKeys($attrs, ['ordered']);
                if (array_key_exists('ordered', $attrs) && !is_bool($attrs['ordered'])) {
                    $this->invalid('invalid_attributes', 'List ordering must be boolean.');
                }
                $tag = ($attrs['ordered'] ?? false) ? 'ol' : 'ul';
                return $this->renderContainer('<'.$tag.' class="wp-block-list">', '</'.$tag.'>', $parts, $children, $media, $depth, $count, $name);

            case 'core/list-item':
                $this->onlyKeys($attrs, []);
                $shape = $this->blockShape($parts, $children);
                if (count($children) > 1
                    || !preg_match('/\A\s*<li>([^\x01]*)(?:\x01\s*)?<\/li>\s*\z/sD', $shape, $m)) {
                    $this->invalid('invalid_markup', 'List item must contain inline text and at most one nested list.');
                }
                $text = $this->renderRichText($m[1]);
                if (!$this->hasText($text)) {
                    $this->invalid('invalid_markup', 'List item requires meaningful text.');
                }
                $nested = $this->renderChildren($children, $media, $depth, $count, $name);
                return '<li>'.$text.($nested === '' ? '' : "\n".$nested)."</li>\n";

            case 'core/buttons':
                $this->onlyKeys($attrs, []);
                return $this->renderContainer('<div class="wp-block-buttons">', '</div>', $parts, $children, $media, $depth, $count, $name);

            case 'core/button':
                return $this->renderButton($attrs, $html);

            case 'core/columns':
                $this->onlyKeys($attrs, []);
                if (count($children) < 1 || count($children) > 6) {
                    $this->invalid('invalid_nesting', 'Columns must contain one to six supported columns.');
                }
                $widthCount = 0;
                $widthTotal = 0;
                foreach ($children as $child) {
                    if (($child['blockName'] ?? null) !== 'core/column' || !is_array($child['attrs'] ?? null)) {
                        $this->invalid('invalid_nesting', 'Columns accept only column children.');
                    }
                    if (array_key_exists('width', $child['attrs'])) {
                        $widthCount++;
                        $widthTotal += $this->columnWidth($child['attrs']['width']);
                    }
                }
                if ($widthCount !== 0 && ($widthCount !== count($children) || $widthTotal !== 100)) {
                    $this->invalid('invalid_attributes', 'Use default equal columns or explicit integer percentages totaling 100.');
                }
                return $this->renderContainer('<div class="wp-block-columns">', '</div>', $parts, $children, $media, $depth, $count, $name);

            case 'core/column':
                $this->onlyKeys($attrs, ['width']);
                $width = array_key_exists('width', $attrs) ? $this->columnWidth($attrs['width']) : null;
                // Both the wrapper and CSS value are rebuilt from the small,
                // validated numeric attribute domain; arbitrary style is denied.
                $opening = '<div class="wp-block-column"'.($width === null ? '' : ' style="flex-basis:'.$width.'%"').'>';
                return $this->renderContainer($opening, '</div>', $parts, $children, $media, $depth, $count, $name);

            case 'core/quote':
                $this->onlyKeys($attrs, []);
                $shape = $this->blockShape($parts, $children);
                if ($children === []
                    || !preg_match('/\A\s*<blockquote class="wp-block-quote">\s*(?:\x01\s*)+(?:<cite>([^\x01]*)<\/cite>)?\s*<\/blockquote>\s*\z/sD', $shape, $m)) {
                    $this->invalid('invalid_markup', 'Quote must contain paragraphs and an optional citation.');
                }
                $citation = isset($m[1]) ? '<cite>'.$this->renderRichText($m[1])."</cite>\n" : '';
                return "<blockquote class=\"wp-block-quote\">\n".$this->renderChildren($children, $media, $depth, $count, $name).$citation."</blockquote>\n";

            case 'core/separator':
                $this->onlyKeys($attrs, []);
                if (!preg_match('/\A\s*<hr class="wp-block-separator has-alpha-channel-opacity"\s*\/?>\s*\z/D', $html)) {
                    $this->invalid('invalid_markup', 'Only default separator markup is supported.');
                }
                return "<hr class=\"wp-block-separator has-alpha-channel-opacity\">\n";

            case 'core/spacer':
                $this->onlyKeys($attrs, ['height']);
                $height = array_key_exists('height', $attrs) ? $attrs['height'] : '100px';
                if (!is_string($height) || !preg_match('/\A(0|[1-9][0-9]{0,2})px\z/D', $height, $size)
                    || (int) $size[1] > 256) {
                    $this->invalid('invalid_attributes', 'Spacer height must be a whole pixel value between 0 and 256.');
                }
                $expected = '<div style="height:'.(int) $size[1].'px" aria-hidden="true" class="wp-block-spacer"></div>';
                if (trim($html) !== $expected) {
                    $this->invalid('invalid_markup', 'Spacer markup must match its approved height and attributes.');
                }
                return $expected."\n";

            default:
                $this->invalid('unsupported_block', 'Unsupported block in parsed document.');
        }
    }

    /** Recompose pinned stock Heading/Paragraph save() shapes from finite presets.
     * Native class order and style order come from the actual serializer; raw CSS is never emitted.
     */
    private function designOpening(string $tag,array $classes,array $attrs): string
    {
        foreach (['textColor','backgroundColor'] as $key) {
            if (array_key_exists($key,$attrs)&&!in_array($attrs[$key],['text','background'],true)) $this->invalid('invalid_attributes','Block color must use an approved theme palette token.');
        }
        if (isset($attrs['textColor'])) $classes[]='has-'.$attrs['textColor'].'-color';
        if (isset($attrs['backgroundColor'])) $classes[]='has-'.$attrs['backgroundColor'].'-background-color';
        if (isset($attrs['textColor'])) $classes[]='has-text-color';
        if (isset($attrs['backgroundColor'])) $classes[]='has-background';
        // Pinned stock Paragraph retains the duplicate text token for color-only
        // attributes; a nonempty validated spacing style deduplicates it.
        // Heading has always deduplicated. The style grammar below is authoritative.
        if ($tag!=='p'||array_key_exists('style',$attrs)) $classes=array_values(array_unique($classes));
        $css=[];
        if (array_key_exists('style',$attrs)) {
            $style=$attrs['style'];
            if (!is_array($style)||array_keys($style)!==['spacing']||!is_array($style['spacing'])||$style['spacing']===[]) $this->invalid('invalid_attributes','Block design style requires nonempty approved spacing.');
            $spacing=$style['spacing'];
            $this->onlyKeys($spacing,['margin','padding']);
            foreach (['margin','padding'] as $property) {
                if (!array_key_exists($property,$spacing)) continue;
                $sides=$spacing[$property];
                if (!is_array($sides)||$sides===[]) $this->invalid('invalid_attributes','Block spacing requires at least one approved side.');
                $this->onlyKeys($sides,['top','right','bottom','left']);
                foreach (['top','right','bottom','left'] as $side) {
                    if (!array_key_exists($side,$sides)) continue;
                    $value=$sides[$side];
                    if ($value==='0') {$css[]=$property.'-'.$side.':0'; continue;}
                    if (!is_string($value)||!preg_match('/\Avar:preset\|spacing\|([1-4])\z/D',$value,$m)) $this->invalid('invalid_attributes','Block spacing must use a theme preset or explicit None.');
                    $css[]=$property.'-'.$side.':var(--wp--preset--spacing--'.$m[1].')';
                }
            }
        }
        return '<'.$tag.($classes===[]?'':' class="'.implode(' ',$classes).'"').($css===[]?'':' style="'.implode(';',$css).'"').'>';
    }

    /** Native static Gallery: direct ordered registered Image children only. */
    private function renderGallery(array $attrs,array $children,array $parts,array $media,int $depth,int &$count): string
    {
        $this->onlyKeys($attrs,['columns','imageCrop','linkTo','sizeSlug','layout','captionPosition']);
        if (($attrs['linkTo']??null)!=='none'||($attrs['sizeSlug']??null)!=='full') $this->invalid('invalid_attributes','Gallery requires explicit full registered images without links.');
        if (isset($attrs['layout'])&&$attrs['layout']!==['type'=>'flex']) $this->invalid('invalid_attributes','Only the native default flex Gallery layout is supported.');
        if (array_key_exists('layout',$attrs)&&$attrs['layout']===null) $this->invalid('invalid_attributes','Invalid Gallery layout.');
        if (array_key_exists('captionPosition',$attrs)&&$attrs['captionPosition']!=='outside') $this->invalid('invalid_attributes','Gallery captions must remain outside images.');
        if (array_key_exists('imageCrop',$attrs)&&!is_bool($attrs['imageCrop'])) $this->invalid('invalid_attributes','Gallery crop preference must be boolean.');
        $columns=$attrs['columns']??null;
        if (array_key_exists('columns',$attrs)&&(!is_int($columns)||$columns<1||$columns>8)) $this->invalid('invalid_attributes','Gallery columns must be an integer between one and eight.');
        if (count($children)<1||count($children)>12) $this->invalid('invalid_nesting','Gallery requires one to twelve direct managed Image children.');
        foreach ($children as $child) {
            if (($child['blockName']??null)!=='core/image'||!is_array($child['attrs']??null)||!is_string($child['innerHTML']??null)) $this->invalid('invalid_nesting','Only direct Image blocks are supported in Gallery.');
            $image=$this->imageMarkup($child['attrs'],$child['innerHTML']);
            if (!str_starts_with($image['path'],'/media/')||!MediaAssetPolicy::isRegistered($image['path'])||$image['id']===null
                ||($child['attrs']['sizeSlug']??null)!=='full') $this->invalid('invalid_media_id','Gallery children must be registered full originals.');
        }
        $classes='wp-block-gallery has-nested-images columns-'.($columns===null?'default':$columns).(($attrs['imageCrop']??true)?' is-cropped':'');
        $opening='<figure class="'.$classes.'">';
        $shape=$this->blockShape($parts,$children);
        if (!preg_match('~\A\s*'.preg_quote($opening,'~').'\s*(?:\x01\s*)+(?:<figcaption class="blocks-gallery-caption wp-element-caption">([^\x01]*?)</figcaption>\s*)?</figure>\s*\z~sD',$shape,$m)) $this->invalid('invalid_markup','Unexpected Gallery wrapper, children or caption.');
        $caption='';
        if (array_key_exists(1,$m)) {
            if (strlen($m[1])>2000) $this->invalid('invalid_markup','Gallery caption exceeds the supported limit.');
            $safe=$this->renderRichText($m[1]);
            if (!$this->hasText($safe)) $this->invalid('invalid_markup','Gallery caption must contain meaningful text or be omitted.');
            $caption='<figcaption class="blocks-gallery-caption wp-element-caption">'.$safe."</figcaption>\n";
        }
        return $opening."\n".$this->renderChildren($children,$media,$depth,$count,'core/gallery').$caption."</figure>\n";
    }

    private function blockShape(array $parts, array $children): string
    {
        // Input encoding rule rejects the sentinel byte in canonical markup.
        $shape = '';
        $placeholderCount = 0;
        foreach ($parts as $part) {
            if ($part === null) {
                $shape .= "\x01";
                $placeholderCount++;
            } elseif (is_string($part)) {
                $shape .= $part;
            } else {
                $this->invalid('invalid_block_tree', 'Invalid container content fragment.');
            }
        }
        if ($placeholderCount !== count($children)) {
            $this->invalid('invalid_nesting', 'Container child count does not match parsed inner content.');
        }
        return $shape;
    }

    private function renderChildren(array $children, array $media, int $depth, int &$count, string $parent): string
    {
        $rendered = '';
        foreach ($children as $child) {
            $rendered .= $this->renderBlock($child, $media, $depth + 1, $count, $parent);
        }
        return $rendered;
    }

    private function renderContainer(string $opening, string $closing, array $parts, array $children, array $media, int $depth, int &$count, string $parent): string
    {
        $shape = $this->blockShape($parts, $children);
        $pattern = '~\A\s*'.preg_quote($opening, '~').'\s*(?:\x01\s*)+'.preg_quote($closing, '~').'\s*\z~sD';
        if ($children === [] || !preg_match($pattern, $shape)) {
            $this->invalid('invalid_markup', 'Container contains unsupported markup or no child blocks.');
        }
        return $opening."\n".$this->renderChildren($children, $media, $depth, $count, $parent).$closing."\n";
    }

    private function columnWidth(mixed $value): int
    {
        if (!is_string($value) || !preg_match('/\A(?:[1-9][0-9]?|100)%\z/D', $value)) {
            $this->invalid('invalid_attributes', 'Column width must be an integer percentage 1–100.');
        }
        return (int) $value;
    }

    private function renderButton(array $attrs, string $html): string
    {
        $this->onlyKeys($attrs, []);
        $grammar = '(?:[ \t\r\n]+[a-zA-Z][a-zA-Z0-9_-]*="[^"]*")*';
        if (!preg_match('/\A\s*<div class="wp-block-button"><a('.$grammar.')>(.*)<\/a><\/div>\s*\z/sD', $html, $m)) {
            $this->invalid('invalid_markup', 'Unexpected button markup.');
        }
        $anchor = $this->readAttributes($m[1]);
        $this->onlyKeys($anchor, ['class','href']);
        if (($anchor['class'] ?? null) !== 'wp-block-button__link wp-element-button' || !is_string($anchor['href'] ?? null)) {
            $this->invalid('invalid_markup', 'Button requires an approved class and local route.');
        }
        $path = SiteRoutePolicy::path($anchor['href']);
        $label = $this->renderRichText($m[2]);
        if (!$this->hasText($label)) {
            $this->invalid('invalid_markup', 'Button requires meaningful link text.');
        }
        return '<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="'
            .$this->escape($path).'">'.$label."</a></div>\n";
    }

    /** Check visible text only after the exact allowlisted rich-text render. */
    private function hasText(string $safeMarkup): bool
    {
        return preg_match('/[^\s\p{Z}\p{Cf}]/u', $this->decode(strip_tags($safeMarkup))) === 1;
    }

    /**
     * Only exact stock rich-text inline tags are accepted. No arbitrary HTML,
     * attributes, links, custom styles or nested block wrappers in text.
     * Everything else is escaped decoded text, never emitted as input markup.
     */
    private function renderRichText(string $html): string
    {
        $out = '';
        $position = 0;
        $stack = [];
        while (($start = strpos($html, '<', $position)) !== false) {
            $out .= $this->escape($this->decode(substr($html, $position, $start - $position)));
            $end = strpos($html, '>', $start + 1);
            if ($end === false) {
                $this->invalid('invalid_inline_markup', 'Unclosed rich-text tag.');
            }
            $tag = substr($html, $start, $end + 1 - $start);
            if (in_array($tag, ['<br>', '<br/>', '<br />'], true)) {
                $out .= '<br>';
            } elseif (preg_match('/\A<(\/?)([a-z]+)>\z/D', $tag, $m) && in_array($m[2], self::INLINE_TAGS, true)) {
                if ($m[1] === '/') {
                    if (array_pop($stack) !== $m[2]) {
                        $this->invalid('invalid_inline_markup', 'Mismatched rich-text tag.');
                    }
                } else {
                    $stack[] = $m[2];
                    if (count($stack) > 8) {
                        $this->invalid('invalid_inline_markup', 'Rich-text nesting exceeds the spike limit.');
                    }
                }
                $out .= '<'.$m[1].$m[2].'>';
            } else {
                $this->invalid('invalid_inline_markup', 'Unsupported inline markup.');
            }
            $position = $end + 1;
        }
        if ($stack !== []) {
            $this->invalid('invalid_inline_markup', 'Unclosed rich-text formatting.');
        }
        return $out.$this->escape($this->decode(substr($html, $position)));
    }

    private function imageMarkup(array $attrs, string $html): array
    {
        $this->onlyKeys($attrs, ['sizeSlug', 'linkDestination', 'id','isDecorative','width','height','aspectRatio','scale','focalPoint']);
        if (array_key_exists('isDecorative',$attrs)&&$attrs['isDecorative']!==true) $this->invalid('invalid_attributes','Decorative marker must be explicitly true when present.');
        $decorative=($attrs['isDecorative']??false)===true;
        if (array_key_exists('sizeSlug', $attrs) && $attrs['sizeSlug'] !== 'full') {
            $this->invalid('invalid_attributes', 'Only the approved full image variant is supported.');
        }
        if (array_key_exists('linkDestination', $attrs) && $attrs['linkDestination'] !== 'none') {
            $this->invalid('invalid_attributes', 'Linked images are not supported in the spike.');
        }
        if (array_key_exists('id', $attrs) && (!is_int($attrs['id']) || $attrs['id'] <= 0)) {
            $this->invalid('invalid_attributes', 'Invalid media identifier.');
        }
        $attributeGrammar = '(?:[ \t\r\n]+[a-zA-Z][a-zA-Z0-9_-]*="[^"]*")*';
        if (!preg_match('/\A\s*<figure('.$attributeGrammar.')>\s*<img('.$attributeGrammar.')[ \t\r\n]*\/?>\s*(?:<figcaption class="wp-element-caption">(.*?)<\/figcaption>\s*)?<\/figure>\s*\z/sD', $html, $m)) {
            $this->invalid('invalid_markup', 'Unexpected image or figure markup.');
        }
        $figure = $this->readAttributes($m[1]);
        $img = $this->readAttributes($m[2]);
        $this->onlyKeys($figure, ['class']);
        $this->onlyKeys($img, ['src', 'alt', 'class','role','style']);
        $controls=$this->imageControls($attrs);
        $expectedClass = (isset($attrs['sizeSlug']) ? 'wp-block-image size-full' : 'wp-block-image').($controls['resized']?' is-resized':'');
        if (($figure['class'] ?? null) !== $expectedClass) {
            $this->invalid('invalid_markup', 'Unexpected image class.');
        }
        if (!isset($img['src']) || !array_key_exists('alt', $img)) {
            $this->invalid('invalid_markup', 'Image requires src and a canonical alt attribute.');
        }
        $src = $img['src'];
        $caption=null;
        if (array_key_exists(3,$m)) {
            if ($decorative||strlen($m[3])>2000) $this->invalid('invalid_markup','Decorative images cannot include a caption, and captions are bounded.');
            $caption=$this->renderRichText($m[3]);
            if (!$this->hasText($caption)) $this->invalid('invalid_markup','Caption must contain meaningful text or be omitted.');
        }
        if (($controls['style']!==''&&($img['style']??null)!==$controls['style'])
            ||($controls['style']===''&&array_key_exists('style',$img))) $this->invalid('invalid_markup','Image styles must exactly match approved native dimensions and crop attributes.');
        if (($controls['style']!==''||$controls['focal']||$caption!==null)&&!str_starts_with($src,'/media/')) $this->invalid('invalid_attributes','Per-use image controls require a registered media asset.');
        // Deny even unapproved same-origin paths. For this PoC, map contains
        // only an immutable synthetic file. No query, fragment, encoded path,
        // network URL, data URI, traversal, slash ambiguity or credentials.
        if (!preg_match('~\A/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.png\z~D', $src)
            && !(str_starts_with($src,'/media/')&&MediaAssetPolicy::isRegistered($src))) {
            $this->invalid('unsafe_media_url', 'Image source is not an approved local media asset.');
        }
        if (preg_match('/[\x00-\x1F\x7F]/', $img['alt']) || strlen($img['alt']) > 500) {
            $this->invalid('invalid_alt_text', 'Invalid contextual alt text.');
        }
        if ($decorative) {
            if ($img['alt']!==''||($img['role']??null)!=='none') $this->invalid('invalid_alt_text','Decorative images require empty alt and role none.');
        } else {
            if (array_key_exists('role',$img)) $this->invalid('invalid_markup','Unexpected image role.');
            // Empty contextual alt remains a nonblocking authoring warning, not inferred decoration.
            if (str_starts_with($src,'/media/')&&$img['alt']!==''&&preg_match('/[^\s\p{Z}\p{Cf}]/u',$img['alt'])!==1) $this->invalid('invalid_alt_text','Contextual alt must be empty or contain meaningful text.');
        }
        $id = $attrs['id'] ?? null;
        if (str_starts_with($src,'/media/') && (!MediaAssetPolicy::isRegistered($src)||$id===null)) {
            $this->invalid('invalid_media_id','Registered media requires its content-hashed path and numeric ID.');
        }
        if (array_key_exists('class', $img) && ($id === null || $img['class'] !== 'wp-image-'.$id)) {
            $this->invalid('invalid_markup', 'Unexpected image-specific class.');
        }
        if ($id !== null && ($img['class'] ?? null) !== 'wp-image-'.$id) {
            $this->invalid('invalid_markup', 'Image-specific class must match the ID.');
        }
        return ['path'=>$src,'id'=>$id,'alt'=>$img['alt'],'class'=>$expectedClass,'decorative'=>$decorative,'style'=>$controls['style'],'width_px'=>$controls['width_px'],'caption'=>$caption];
    }

    /** Reconstruct the exact pinned stock style serialization from finite structured values.
     * This is not a general CSS parser, and never emits an editor-provided CSS string.
     */
    private function imageControls(array $attrs): array
    {
        $style=[];$widthPx=null;
        if (array_key_exists('aspectRatio',$attrs)) {
            if (!in_array($attrs['aspectRatio'],['auto','1','4/3','3/2','16/9','2/3','3/4','9/16'],true)) $this->invalid('invalid_attributes','Only approved native aspect presets are supported.');
            $style[]='aspect-ratio:'.$attrs['aspectRatio'];
        }
        if (array_key_exists('scale',$attrs)) {
            if (!in_array($attrs['scale'],['cover','contain'],true)) $this->invalid('invalid_attributes','Image fit must be cover or contain.');
            $style[]='object-fit:'.$attrs['scale'];
        }
        $focal=array_key_exists('focalPoint',$attrs);
        if ($focal) {
            $point=$attrs['focalPoint'];
            if (!is_array($point)||count($point)!==2||!array_key_exists('x',$point)||!array_key_exists('y',$point)) $this->invalid('invalid_attributes','Focal point requires exactly two normalized coordinates.');
            foreach (['x','y'] as $axis) if ((!is_int($point[$axis])&&!is_float($point[$axis]))||!is_finite((float)$point[$axis])||$point[$axis]<0||$point[$axis]>1) $this->invalid('invalid_attributes','Focal coordinates must be finite numbers between zero and one.');
            // Native stores the focal point even when fit is reset; its style is
            // dormant until the explicit cover/contain scale is selected again.
            if (isset($attrs['scale'])) $style[]='object-position:'.(int)floor($point['x']*100+0.5).'% '.(int)floor($point['y']*100+0.5).'%';
        }
        $resized=array_key_exists('width',$attrs)||array_key_exists('height',$attrs);
        foreach (['width','height'] as $dimension) {
            if (!array_key_exists($dimension,$attrs)) continue;
            $value=$attrs[$dimension];
            if (!is_string($value)||($value!=='auto'&&(!preg_match('/\A[1-9][0-9]{0,3}px\z/D',$value)||(int)$value>4096))) $this->invalid('invalid_attributes','Image dimensions must be auto or an integer pixel value between 1 and 4096.');
            if ($dimension==='width'&&$value!=='auto') $widthPx=(int)$value;
            $style[]=$dimension.':'.$value;
        }
        if ($resized&&!array_key_exists('height',$attrs)) $style[]='height:auto';
        return ['style'=>implode(';',$style),'resized'=>$resized,'focal'=>$focal,'width_px'=>$widthPx];
    }

    private function renderImage(array $attrs,string $html,array $media): string
    {
        $parsed=$this->imageMarkup($attrs,$html);
        $src=$parsed['path'];$id=$parsed['id'];
        if (!isset($media[$src])||!is_array($media[$src])) $this->invalid('unsafe_media_url','Image source is not an approved local media asset.');
        if ($id!==null&&($media[$src]['id']??null)!==$id) $this->invalid('invalid_media_id','Image ID does not match approved asset.');
        $srcset='';
        if (str_starts_with($src,'/media/') && MediaAssetPolicy::isRegistered($src)) {
            $record=MediaAssetPolicy::registeredRecord($src,$media[$src]);
            if ($record['sha256']!==$record['original_sha256']) $this->invalid('invalid_assets','Image body must reference its normalized original.');
            $sources=[];
            foreach ($record['renditions']??[] as $row) {
                $companion=$media[$row['path']]??null;
                if (!is_array($companion)) $this->invalid('invalid_assets','Approved rendition missing.');
                $expected=$row;unset($expected['path']);$expected['id']=$id;$expected['original_sha256']=$record['original_sha256'];
                ksort($companion);ksort($expected);
                if ($companion!==$expected) $this->invalid('invalid_assets','Approved rendition does not match frozen descriptor.');
                $sources[]=$row['path'].' '.$row['width'].'w';
            }
            if ($sources!==[]) {
                $sources[]=$src.' '.$record['width'].'w';
                // A conservative viewport hint; per-layout slot tuning is future work.
                $hint=min(1280,$parsed['width_px']??1280);
                $srcset=' srcset="'.$this->escape(implode(', ',$sources)).'" sizes="(max-width: '.$hint.'px) 100vw, '.$hint.'px"';
            }
        }
        $dimensions = '';
        foreach (['width', 'height'] as $dimension) {
            if (isset($media[$src][$dimension])) {
                $value = $media[$src][$dimension];
                if (!is_int($value) || $value < 1 || $value > 4096) {
                    $this->invalid('invalid_media_dimensions', 'Approved media dimensions invalid.');
                }
                $dimensions .= ' '.$dimension.'="'.$value.'"';
            }
        }
        return '<figure class="'.$parsed['class'].'"><img src="'.$this->escape($src).'" alt="'.$this->escape($parsed['alt']).'"'
            .($id === null ? '' : ' class="wp-image-'.$id.'"').($parsed['decorative']?' role="none"':'')
            .($parsed['style']!==''?' style="'.$this->escape($parsed['style']).'"':'').$dimensions.$srcset.'>'
            .($parsed['caption']===null?'':'<figcaption class="wp-element-caption">'.$parsed['caption'].'</figcaption>')."</figure>\n";
    }

    /** Parse only the already strictly matched stock double-quoted attributes. */
    private function readAttributes(string $raw): array
    {
        preg_match_all('/[ \t\r\n]+([a-zA-Z][a-zA-Z0-9_-]*)="([^"]*)"/s', $raw, $pairs, PREG_SET_ORDER);
        $parsed = [];
        foreach ($pairs as $pair) {
            if (isset($parsed[$pair[1]])) {
                $this->invalid('invalid_markup', 'Duplicate markup attribute.');
            }
            $parsed[$pair[1]] = $this->decode($pair[2]);
        }
        return $parsed;
    }

    private function onlyKeys(array $attrs, array $allowed): void
    {
        foreach (array_keys($attrs) as $key) {
            if (!in_array($key, $allowed, true)) {
                $this->invalid('unsupported_attribute', 'Unsupported attribute in this block.');
            }
        }
    }

    private function decode(string $text): string
    {
        return html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }

    private function escape(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
    }

    private function invalid(string $reason, string $message): never
    {
        throw new RenderValidationException($reason, $message);
    }
}
