<?php

namespace App\Domain\Content;

use Illuminate\Validation\ValidationException;

final class ContentTypes
{
    private const FIELDS = [
        'page' => [],
        'service' => ['summary' => ['type'=>'string','required'=>true,'max_length'=>500]],
        'staff' => ['role' => ['type'=>'string','required'=>true,'max_length'=>160]],
        'article' => ['summary'=>['type'=>'string','required'=>true,'max_length'=>500], 'published_on'=>['type'=>'date','required'=>true]],
    ];

    public static function descriptors(): array
    {
        $result = [];
        foreach (self::FIELDS as $type=>$fields) {
            $result[] = ['type'=>$type, 'label'=>ucfirst($type), 'schema_version'=>1, 'fields'=>array_map(
                fn ($name, $definition) => ['name'=>$name]+$definition, array_keys($fields), $fields)];
        }
        return $result;
    }

    public static function types(): array { return array_keys(self::FIELDS); }

    public static function fields(string $type, array $values): array
    {
        $definitions = self::FIELDS[$type] ?? throw ValidationException::withMessages(['type'=>'Unsupported content type.']);
        foreach ($values as $name=>$value) {
            if (!isset($definitions[$name])) throw ValidationException::withMessages(['fields.'.$name=>'Unknown field.']);
        }
        foreach ($definitions as $name=>$definition) {
            $value = $values[$name] ?? null;
            if (!is_string($value) || trim($value)==='' || preg_match('/[\x00-\x1F\x7F]/', $value)) {
                throw ValidationException::withMessages(['fields.'.$name=>'Enter a valid value.']);
            }
            if ($definition['type']==='date') {
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$value) || !checkdate((int)substr($value,5,2),(int)substr($value,8,2),(int)substr($value,0,4))) {
                    throw ValidationException::withMessages(['fields.'.$name=>'Use a valid YYYY-MM-DD date.']);
                }
            } elseif (mb_strlen($value)>$definition['max_length']) {
                throw ValidationException::withMessages(['fields.'.$name=>'Value is too long.']);
            }
        }
        ksort($values);
        return $values;
    }

    public static function seo(array $values): array
    {
        $limits = ['title'=>120, 'description'=>320, 'canonical_path'=>500];
        foreach ($values as $key=>$value) {
            if ($key==='noindex') {
                if (!is_bool($value)) throw ValidationException::withMessages(['seo.noindex'=>'Use a Boolean value.']);
            } elseif (!isset($limits[$key]) || !is_string($value) || $value==='' || mb_strlen($value)>$limits[$key] || preg_match('/[\x00-\x1F\x7F]/',$value)) {
                throw ValidationException::withMessages(['seo.'.$key=>'Invalid SEO field.']);
            } elseif ($key==='canonical_path') {
                RouteRegistry::validatePath($value, 'seo.canonical_path');
            }
        }
        ksort($values);
        return $values;
    }
}
