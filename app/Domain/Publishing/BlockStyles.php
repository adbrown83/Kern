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
    /** Parse the actual recursive block tree; never scan authored HTML as style policy. */
    private static function flags(string $body): array
    {
        if (!class_exists(\WP_Block_Parser::class,false)) {
            throw new \LogicException('Pinned Gutenberg PHP parser must be loaded explicitly.');
        }
        $flags=['gallery'=>false,'heading-design'=>false,'paragraph-design'=>false];
        $walk=function(array $blocks) use (&$walk,&$flags): void {
            foreach ($blocks as $block) {
                $name=$block['blockName']??null;
                if ($name==='core/gallery') $flags['gallery']=true;
                if ($name==='core/heading'||$name==='core/paragraph') {
                    $keyName=$name==='core/heading'?'heading-design':'paragraph-design';
                    $attrs=$block['attrs']??[];
                    if (is_array($attrs)) foreach (['textColor','backgroundColor','style'] as $key) {
                        // Conservative closure even for malformed authored values;
                        // the exact renderer is the separate authoritative grammar.
                        if (array_key_exists($key,$attrs)) $flags[$keyName]=true;
                    }
                }
                $walk($block['innerBlocks']??[]);
            }
        };
        $walk((new \WP_Block_Parser())->parse($body));
        return $flags;
    }

    public static function containsGallery(string $body): bool
    {
        return self::flags($body)['gallery'];
    }

    public static function containsHeadingDesign(string $body): bool
    {
        return self::flags($body)['heading-design'];
    }

    public static function containsParagraphDesign(string $body): bool
    {
        return self::flags($body)['paragraph-design'];
    }

    /** @return array{version:int,sha256:string,path:string,bytes:string} */
    public static function gallery(): array
    {
        return self::approved('gallery','gallery-v1.css');
    }

    /** @return array{version:int,sha256:string,path:string,bytes:string} */
    public static function headingDesign(): array
    {
        return self::approved('heading-design','heading-design-v1.css');
    }

    /** @return array{version:int,sha256:string,path:string,bytes:string} */
    public static function paragraphDesign(): array
    {
        return self::approved('paragraph-design','paragraph-design-v1.css');
    }

    private static function approved(string $name,string $source): array
    {
        // Only fixed private call sites specify approved source paths.
        $bytes=@file_get_contents(dirname(__DIR__,3).'/resources/kern/'.$source);
        if (!is_string($bytes)||$bytes===''||strlen($bytes)>16384||!preg_match('//u',$bytes)) {
            throw new RenderValidationException('invalid_block_styles','An approved block stylesheet is unavailable.');
        }
        $sha=hash('sha256',$bytes);
        return ['version'=>1,'sha256'=>$sha,'path'=>'/assets/kern-'.$name.'-'.$sha.'.css','bytes'=>$bytes];
    }

    /** Exact deterministic closure of versioned core stylesheet bytes over selected bodies. */
    public static function forBodies(array $bodies): array
    {
        $flags=['gallery'=>false,'heading-design'=>false,'paragraph-design'=>false];
        foreach ($bodies as $body) {
            foreach (self::flags($body) as $key=>$present) if ($present) $flags[$key]=true;
            if ($flags['gallery']&&$flags['heading-design']&&$flags['paragraph-design']) break;
        }
        $styles=[];
        if ($flags['gallery']) $styles['gallery']=self::gallery();
        if ($flags['heading-design']) $styles['heading-design']=self::headingDesign();
        if ($flags['paragraph-design']) $styles['paragraph-design']=self::paragraphDesign();
        return $styles;
    }

    /** Validate supplied immutable bytes against the exact approved versions. */
    public static function validate(array $styles,array $bodies): array
    {
        $expected=self::forBodies($bodies);
        // JSON object order is not authority. Never coerce values or accept extras.
        $actualKeys=array_keys($styles); $expectedKeys=array_keys($expected);
        sort($actualKeys,SORT_STRING); sort($expectedKeys,SORT_STRING);
        if ($actualKeys!==$expectedKeys) throw new RenderValidationException('invalid_block_styles','Frozen block stylesheet differs from the selected approved content.');
        foreach ($expected as $key=>$record) {
            if (!is_array($styles[$key])) throw new RenderValidationException('invalid_block_styles','Invalid frozen block stylesheet.');
            $actual=$styles[$key]; ksort($actual); ksort($record);
            if ($actual!==$record) throw new RenderValidationException('invalid_block_styles','Frozen block stylesheet differs from the selected approved content.');
        }
        return $expected;
    }

    /** A page links/exposes only its required exact records from the validated site selection. */
    public static function forPage(array $selectedSiteStyles,string $body): array
    {
        $expected=self::forBodies([$body]);
        $page=[];
        foreach ($expected as $key=>$record) {
            if (!array_key_exists($key,$selectedSiteStyles)) throw new RenderValidationException('invalid_block_styles','Required page stylesheet missing from the frozen selection.');
            $page[$key]=$selectedSiteStyles[$key];
        }
        return self::validate($page,[$body]);
    }

    /** Public manifest records identity/path only; bytes live in artifacts. */
    public static function metadata(array $styles): array
    {
        foreach ($styles as &$style) unset($style['bytes']);
        unset($style);
        return $styles;
    }
}
