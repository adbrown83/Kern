<?php

namespace App\Domain\Content;

use Illuminate\Validation\ValidationException;

final class ContentTypes
{
    /** Core defaults are available before a developer package is installed.
     * The manifest owns the configured type registry after source import.
     */
    public static function core(): array
    {
        return [
            ['type'=>'page','label'=>'Page','plural_label'=>'Pages','path_prefix'=>'/','fields'=>[]],
            ['type'=>'article','label'=>'Article','plural_label'=>'Articles','path_prefix'=>'/news','fields'=>[
                ['name'=>'summary','type'=>'string','required'=>true,'max_length'=>500],
                ['name'=>'published_on','type'=>'date','required'=>true],
            ]],
        ];
    }

    public static function configured(?array $state=null): array
    {
        $repo=app(\App\Domain\Theme\ThemeRepository::class);
        if (!$repo->installed()) return self::core();
        $state??=app(\App\Domain\Publishing\SitePublicationService::class)->liveState();
        return \App\Domain\Publishing\ThemePackage::contentTypes($repo->package($state['theme_version']??$repo::BASE_VERSION));
    }

    public static function descriptors(?array $state=null): array
    {
        $result=[];
        $records=self::configured($state);
        $active=array_column($records,'type');
        $inactive=\Illuminate\Support\Facades\DB::table('content_type_registry')->whereNotIn('type',$active)
            ->whereIn('type',\Illuminate\Support\Facades\DB::table('content_items')->select('type'))->orderBy('type')->pluck('descriptor');
        foreach ($inactive as $stored) $records[]=json_decode($stored,true,512,JSON_THROW_ON_ERROR);
        foreach ($records as $descriptor) {
            $columns=[
                ['key'=>'title','label'=>'Title','sortable'=>true],
                ['key'=>'path','label'=>'Path','sortable'=>true],
                ['key'=>'status','label'=>'Status','sortable'=>false],
            ];
            foreach ($descriptor['fields'] as $field)
                $columns[]=['key'=>'fields.'.$field['name'],'label'=>ucfirst(str_replace('_',' ',$field['name'])),'sortable'=>false];
            $columns[]=['key'=>'updated_at','label'=>'Updated','sortable'=>true];
            $result[]=$descriptor+['schema_version'=>1,'columns'=>$columns,'active'=>in_array($descriptor['type'],$active,true)];
        }
        return $result;
    }

    public static function types(?array $state=null): array { return array_column(self::configured($state),'type'); }
    public static function readableTypes(?array $state=null): array { return array_column(self::descriptors($state),'type'); }

    public static function fields(string $type,array $values,?array $state=null): array
    {
        $registry=array_column(self::configured($state),null,'type');
        $descriptor=$registry[$type]??throw ValidationException::withMessages(['type'=>'Unsupported or not currently approved content type.']);
        $definitions=array_column($descriptor['fields'],null,'name');
        foreach ($values as $name=>$value)
            if (!isset($definitions[$name])) throw ValidationException::withMessages(['fields.'.$name=>'Unknown field.']);
        foreach ($definitions as $name=>$definition) {
            if (!array_key_exists($name,$values) && !$definition['required']) continue;
            $value=$values[$name]??null;
            if (!is_string($value)||trim($value)===''||preg_match('/[\x00-\x1F\x7F]/',$value)) throw ValidationException::withMessages(['fields.'.$name=>'Enter a valid value.']);
            if ($definition['type']==='date') {
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$value)||!checkdate((int)substr($value,5,2),(int)substr($value,8,2),(int)substr($value,0,4))) throw ValidationException::withMessages(['fields.'.$name=>'Use a valid YYYY-MM-DD date.']);
            } elseif (mb_strlen($value)>$definition['max_length']) throw ValidationException::withMessages(['fields.'.$name=>'Value is too long.']);
        }
        ksort($values); return $values;
    }

    public static function seo(array $values): array
    {
        $limits = ['title'=>120, 'description'=>320, 'canonical_path'=>200];
        foreach ($values as $key=>$value) {
            if ($key==='noindex') {
                if (!is_bool($value)) throw ValidationException::withMessages(['seo.noindex'=>'Use a Boolean value.']);
            } elseif (!isset($limits[$key]) || !is_string($value) || $value==='' || strlen($value)>$limits[$key] || preg_match('/[\x00-\x1F\x7F]/',$value)) {
                throw ValidationException::withMessages(['seo.'.$key=>'Invalid SEO field.']);
            } elseif ($key==='canonical_path') {
                RouteRegistry::validatePath($value, 'seo.canonical_path');
            }
        }
        ksort($values);
        return $values;
    }
}
