<?php
declare(strict_types=1);

namespace App\Domain\Publishing;

/**
 * Version-pinned core block presentation assets. Keep each approved source file
 * immutable; a changed design requires a new version rather than retagging
 * an earlier frozen release. No author-supplied CSS or path is executable.
 */
final class BlockStyles
{
    public static function containsGallery(string $body): bool
    {
        if (!class_exists(\WP_Block_Parser::class,false)) {
            throw new \LogicException('Pinned Gutenberg PHP parser must be loaded explicitly.');
        }
        $walk=function(array $blocks) use (&$walk): bool {
            foreach ($blocks as $block) {
                if (($block['blockName']??null)==='core/gallery' || $walk($block['innerBlocks']??[])) return true;
            }
            return false;
        };
        return $walk((new \WP_Block_Parser())->parse($body));
    }

    /** @return array{version:int,sha256:string,path:string,bytes:string} */
    public static function gallery(): array
    {
        $bytes=file_get_contents(dirname(__DIR__,3).'/resources/kern/gallery-v1.css');
        if (!is_string($bytes)||$bytes===''||strlen($bytes)>16384||!preg_match('//u',$bytes)) {
            throw new RenderValidationException('invalid_block_styles','Approved Gallery stylesheet is unavailable.');
        }
        $sha=hash('sha256',$bytes);
        return ['version'=>1,'sha256'=>$sha,'path'=>'/assets/kern-gallery-'.$sha.'.css','bytes'=>$bytes];
    }

    /** Exact closure of versioned core stylesheet bytes over selected bodies. */
    public static function forBodies(array $bodies): array
    {
        foreach ($bodies as $body) if (self::containsGallery($body)) return ['gallery'=>self::gallery()];
        return [];
    }

    /** Validate supplied immutable bytes against the exact approved version. */
    public static function validate(array $styles,array $bodies): array
    {
        $expected=self::forBodies($bodies);
        // Ignore object key order, never coerce values or accept extras.
        if (array_keys($styles)!==array_keys($expected)) throw new RenderValidationException('invalid_block_styles','Frozen block stylesheet differs from the selected approved content.');
        foreach ($expected as $key=>$record) {
            if (!is_array($styles[$key])) throw new RenderValidationException('invalid_block_styles','Invalid frozen block stylesheet.');
            $actual=$styles[$key]; ksort($actual); ksort($record);
            if ($actual!==$record) throw new RenderValidationException('invalid_block_styles','Frozen block stylesheet differs from the selected approved content.');
        }
        return $expected;
    }

    /** Public manifest records identity/path only; bytes live in artifacts. */
    public static function metadata(array $styles): array
    {
        foreach ($styles as &$style) unset($style['bytes']);
        unset($style);
        return $styles;
    }
}
