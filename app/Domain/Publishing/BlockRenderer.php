<?php
declare(strict_types=1);

namespace App\Domain\Publishing;

/**
 * Phase 1 only: deliberately restricted grammar for the known stock save() output.
 *
 * WP_Block_Parser is a pinned dependency, loaded by the caller. It separates
 * the block tree; it is NOT the validator or the renderer. All emitted tags
 * and attributes are generated here. Canonical editor input is never altered.
 * No WordPress runtime, PHP templates from input, raw HTML, arbitrary URLs,
 * inline CSS, network fetching, custom blocks, or plugin callbacks.
 */
final class BlockRenderer
{
    private const BLOCK_NAMES = ['paragraph', 'heading', 'image', 'group'];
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
     * Trusted document shell for authorized preview and static publication.
     * CSS href is derived from server-controlled stylesheet bytes, never a URL
     * or CSS provided by an editor. Same inputs produce byte-identical HTML.
     *
     * @return array{fragment:string,html:string,stylesheet_path:string}
     */
    public function renderDocument(string $title, string $canonicalBody, array $approvedMediaMap, string $trustedThemeCss, ?SitePageContext $site = null): array
    {
        $fragment = $this->render($canonicalBody, $approvedMediaMap);
        if (!preg_match('//u', $title) || strlen($title) > 250 || preg_match('/[\x00-\x1F\x7F]/', $title)) {
            $this->invalid('invalid_title', 'Invalid page title.');
        }
        $stylesheet = self::stylesheetPath($trustedThemeCss);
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
            $mainAttributes = 'id="kern-content" class="kern-content"';
        }
        $html = "<!doctype html>\n<html lang=\"".$lang."\">\n<head>\n<meta charset=\"utf-8\">\n"
            ."<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>".$safeTitle."</title>\n"
            .$metadata."<link rel=\"stylesheet\" href=\"".$stylesheet."\">\n</head>\n"
            ."<body>".$header."<main ".$mainAttributes.">\n".$fragment."</main></body>\n</html>\n";
        return ['fragment' => $fragment, 'html' => $html, 'stylesheet_path' => $stylesheet];
    }

    public function renderPage(string $title, string $canonicalBody, array $approvedMediaMap, string $trustedThemeCss, ?SitePageContext $site = null): string
    {
        return $this->renderDocument($title, $canonicalBody, $approvedMediaMap, $trustedThemeCss, $site)['html'];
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
    private function renderBlock(array $block, array $media, int $depth, int &$count): string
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
        if ($name !== 'core/group' && ($children !== [] || in_array(null, $parts, true))) {
            $this->invalid('invalid_nesting', 'Only a group may contain child blocks.');
        }

        switch ($name) {
            case 'core/paragraph':
                $this->onlyKeys($attrs, []);
                if (!preg_match('/\A\s*<p>(.*)<\/p>\s*\z/sD', $html, $m)) {
                    $this->invalid('invalid_markup', 'Unexpected paragraph markup.');
                }
                return '<p>'.$this->renderRichText($m[1])."</p>\n";

            case 'core/heading':
                $this->onlyKeys($attrs, ['level']);
                $level = $attrs['level'] ?? 2;
                if (!is_int($level) || $level < 1 || $level > 6) {
                    $this->invalid('invalid_attributes', 'Heading level must be an integer from 1 to 6.');
                }
                if (!preg_match('/\A\s*<h'.$level.' class="wp-block-heading">(.*)<\/h'.$level.'>\s*\z/sD', $html, $m)) {
                    $this->invalid('invalid_markup', 'Heading markup must match its level.');
                }
                return '<h'.$level.' class="wp-block-heading">'.$this->renderRichText($m[1]).'</h'.$level.">\n";

            case 'core/image':
                return $this->renderImage($attrs, $html, $media);

            case 'core/group':
                $this->onlyKeys($attrs, ['layout']);
                if (array_key_exists('layout', $attrs) && $attrs['layout'] !== ['type' => 'constrained']) {
                    $this->invalid('invalid_attributes', 'Only the default constrained group layout is supported.');
                }
                // Literal shape check, not a general HTML parser. Interstitial
                // bytes must be whitespace, and each parser null corresponds
                // to exactly one recursively validated child.
                $shape = '';
                $placeholderCount = 0;
                foreach ($parts as $part) {
                    if ($part === null) {
                        $shape .= "\x01";
                        $placeholderCount++;
                    } elseif (is_string($part)) {
                        $shape .= $part;
                    } else {
                        $this->invalid('invalid_block_tree', 'Invalid group content fragment.');
                    }
                }
                if ($placeholderCount !== count($children) || $placeholderCount === 0
                    || !preg_match('/\A\s*<div class="wp-block-group">\s*(?:\x01\s*)+<\/div>\s*\z/sD', $shape)) {
                    $this->invalid('invalid_markup', 'Group contains unsupported markup or no child blocks.');
                }
                $rendered = "<div class=\"wp-block-group\">\n";
                foreach ($children as $child) {
                    $rendered .= $this->renderBlock($child, $media, $depth + 1, $count);
                }
                return $rendered."</div>\n";

            default:
                $this->invalid('unsupported_block', 'Unsupported block in parsed document.');
        }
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

    private function renderImage(array $attrs, string $html, array $media): string
    {
        $this->onlyKeys($attrs, ['sizeSlug', 'linkDestination', 'id']);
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
        if (!preg_match('/\A\s*<figure('.$attributeGrammar.')>\s*<img('.$attributeGrammar.')[ \t\r\n]*\/?>\s*<\/figure>\s*\z/sD', $html, $m)) {
            $this->invalid('invalid_markup', 'Unexpected image or figure markup.');
        }
        $figure = $this->readAttributes($m[1]);
        $img = $this->readAttributes($m[2]);
        $this->onlyKeys($figure, ['class']);
        $this->onlyKeys($img, ['src', 'alt', 'class']);
        $expectedClass = isset($attrs['sizeSlug']) ? 'wp-block-image size-full' : 'wp-block-image';
        if (($figure['class'] ?? null) !== $expectedClass) {
            $this->invalid('invalid_markup', 'Unexpected image class.');
        }
        if (!isset($img['src']) || !array_key_exists('alt', $img)) {
            $this->invalid('invalid_markup', 'Image requires src and contextual alt text.');
        }
        $src = $img['src'];
        // Deny even unapproved same-origin paths. For this PoC, map contains
        // only an immutable synthetic file. No query, fragment, encoded path,
        // network URL, data URI, traversal, slash ambiguity or credentials.
        if (!preg_match('~\A/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.png\z~D', $src)
            || !isset($media[$src]) || !is_array($media[$src])) {
            $this->invalid('unsafe_media_url', 'Image source is not an approved local media asset.');
        }
        if (preg_match('/[\x00-\x1F\x7F]/', $img['alt']) || strlen($img['alt']) > 500) {
            $this->invalid('invalid_alt_text', 'Invalid contextual alt text.');
        }
        $id = $attrs['id'] ?? null;
        if ($id !== null && ($media[$src]['id'] ?? null) !== $id) {
            $this->invalid('invalid_media_id', 'Image ID does not match the approved media asset.');
        }
        if (array_key_exists('class', $img) && ($id === null || $img['class'] !== 'wp-image-'.$id)) {
            $this->invalid('invalid_markup', 'Unexpected image-specific class.');
        }
        if ($id !== null && ($img['class'] ?? null) !== 'wp-image-'.$id) {
            $this->invalid('invalid_markup', 'Image-specific class must match the ID.');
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
        return '<figure class="'.$expectedClass.'"><img src="'.$this->escape($src).'" alt="'.$this->escape($img['alt']).'"'
            .($id === null ? '' : ' class="wp-image-'.$id.'"').$dimensions."></figure>\n";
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
