<?php

namespace App\Domain\Theme;

use App\Domain\Content\RouteRegistry;
use App\Domain\Publishing\ThemePackage;
use App\Domain\Publishing\ThemeRenderer;
use App\Domain\Publishing\BlockRenderer;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use RuntimeException;

/** Trusted developer source import and immutable, verified storage. */
final class ThemeRepository
{
    public const ID='kern-starter';
    public const BASE_VERSION='0.1.0';

    public function importConfigured(string $source): array
    {
        $root=config('kern.theme_sources.'.$source);
        if (!preg_match('/^[a-z][a-z0-9-]{0,63}$/D',$source)||!is_string($root)||!is_dir($root)) throw new InvalidArgumentException('Unknown approved developer theme source.');
        if (($source==='demo'||$source==='upgrade')&&!config('kern.demo_fixtures')) throw new InvalidArgumentException('Synthetic demo source requires explicit local/testing demo configuration.');
        if (str_starts_with($source,'generic-')&&!app()->environment(['local','testing'])) throw new InvalidArgumentException('Synthetic generic source is local/testing only.');
        return $this->import(ThemePackage::load($root));
    }

    public function import(array $package): array
    {
        $package=(new ThemeRenderer(app(BlockRenderer::class)))->validateTheme($package,config('kern.fixture_media'));
        $manifest=$package['manifest'];
        $id=$manifest['id']; $version=$manifest['version']; $digest=$package['digest'];
        if (!isset($manifest['content_types'])) throw new InvalidArgumentException('New developer source requires an explicit content type registry.');
        if ($id!==self::ID || $package['overrides']!==[]) throw new InvalidArgumentException('Only vetted starter source packages are accepted in this prototype; no runtime overrides in source.');
        return DB::transaction(function () use($package,$manifest,$id,$version,$digest): array {
            RouteRegistry::lock();
            $existing=DB::table('theme_versions')->where('theme_id',$id)->where('version',$version)->first();
            $encoded=$this->encode($package);
            if ($existing) {
                if (!hash_equals($existing->digest,$digest)||$existing->package!==$encoded) throw new InvalidArgumentException('Theme version is immutable and already has different bytes.');
                return ['id'=>$id,'version'=>$version,'digest'=>$digest,'installed'=>false];
            }
            $registry=array_column(ThemePackage::contentTypes($package),null,'type');
            $this->assertCompatibleReferences($package,$registry);
            foreach ($registry as $type=>$descriptor) {
                // Type field schemas cannot silently change even if temporarily
                // absent from the approved package; retained history still uses them.
                $old=DB::table('content_type_registry')->where('type',$type)->first();
                $schema=$this->encode($descriptor['fields']);
                if ($old) {
                    if (json_decode($old->fields,true,512,JSON_THROW_ON_ERROR)!=$descriptor['fields']) throw new InvalidArgumentException('Registered type field schema is immutable: '.$type);
                } else DB::table('content_type_registry')->insert(['type'=>$type,'fields'=>$schema,'descriptor'=>$this->encode($descriptor)]);
            }
            DB::table('theme_versions')->insert(['theme_id'=>$id,'version'=>$version,'digest'=>$digest,'package'=>$encoded]);
            foreach (['template'=>'templates','part'=>'parts'] as $kind=>$key) {
                foreach ($manifest[$key] as $entry) {
                    DB::table('layout_entries')->insertOrIgnore([
                        'theme_id'=>$id,'kind'=>$kind,'entry_id'=>$entry['id'],'created_at'=>now(),'updated_at'=>now(),
                    ]);
                }
            }
            return ['id'=>$id,'version'=>$version,'digest'=>$digest,'installed'=>true];
        });
    }

    /** A candidate can only remove a registration nobody owns or currently uses.
     * Historical releases retain their already-frozen definitions and bytes.
     */
    public function assertCompatibleReferences(array $package,?array $registry=null): void
    {
        $registry??=array_column(ThemePackage::contentTypes($package),null,'type');
        $templates=array_column($package['manifest']['templates'],null,'id');
        $parts=array_column($package['manifest']['parts'],null,'id');
        $previous=null;
        if ($this->installed()) {
            $state=app(\App\Domain\Publishing\SitePublicationService::class)->liveState();
            $previous=$this->package($state['theme_version']??self::BASE_VERSION);
        }
        $renderer=new ThemeRenderer(app(BlockRenderer::class));
        foreach (DB::table('content_items')->get(['type','draft_revision_id','published_revision_id']) as $item) {
            if (!isset($registry[$item->type])) throw new InvalidArgumentException('Content type still has retained items: '.$item->type);
            foreach (array_unique(array_filter([$item->draft_revision_id,$item->published_revision_id])) as $revision) {
                $row=DB::table('content_revisions')->where('id',$revision)->first();
                if (!$row) continue;
                if ($row->template_id!==null && (!isset($templates[$row->template_id])||!in_array($item->type,$templates[$row->template_id]['compatible_types'],true))) throw new InvalidArgumentException('A current draft or live revision still selects template: '.$row->template_id);
                // A version may deliberately change the default to an entry
                // while retaining the earlier one. Removing an effective
                // current default silently rebinds live/draft content: deny.
                if ($previous!==null) {
                    $oldEntry=null;
                    try {$oldEntry=$renderer->select($previous,['type'=>$item->type,'path'=>$row->path,'template_id'=>$row->template_id]);}
                    catch (\App\Domain\Publishing\RenderValidationException) {} // inactive after rollback
                    if ($oldEntry!==null&&!isset($templates[$oldEntry['id']])) throw new InvalidArgumentException('An effective current layout still references template: '.$oldEntry['id']);
                }
            }
        }
        foreach (DB::table('layout_entries')->where('theme_id',$package['manifest']['id'])->get() as $entry) {
            if (($entry->draft_revision_id||$entry->published_revision_id) && !isset(($entry->kind==='template'?$templates:$parts)[$entry->entry_id])) throw new InvalidArgumentException('A saved layout override references an entry being removed: '.$entry->entry_id);
        }
    }

    public function package(string $version): array
    {
        $row=DB::table('theme_versions')->where('theme_id',self::ID)->where('version',$version)->first();
        if (!$row) throw ValidationException::withMessages(['theme_version'=>'Theme source version is not installed and approved.']);
        $package=json_decode($row->package,true,512,JSON_THROW_ON_ERROR);
        $validated=ThemePackage::validate($package);
        if ($validated['manifest']['id']!==$row->theme_id||$validated['manifest']['version']!==$row->version||!hash_equals($row->digest,$validated['digest'])) {
            throw new RuntimeException('Stored immutable theme version identity/digest mismatch.');
        }
        return $validated;
    }

    public function installed(): bool { return DB::table('theme_versions')->where('theme_id',self::ID)->exists(); }

    public function versions(): array
    {
        return DB::table('theme_versions')->where('theme_id',self::ID)->orderBy('installed_at')->orderBy('version')->get(['theme_id','version','digest'])
            ->map(fn($row)=>['id'=>$row->theme_id,'version'=>$row->version,'digest'=>$row->digest])->all();
    }

    public function newestVersion(): string
    {
        $version=DB::table('theme_versions')->where('theme_id',self::ID)->orderByDesc('installed_at')->orderByDesc('version')->value('version');
        if (!is_string($version)) throw ValidationException::withMessages(['theme_version'=>'No approved theme package is installed.']);
        return $version;
    }

    public function entry(array $package,string $kind,string $id): ?array
    {
        if (!in_array($kind,['template','part'],true)) return null;
        foreach ($package['manifest'][$kind==='template'?'templates':'parts'] as $entry) if ($entry['id']===$id) return $entry;
        return null;
    }

    public function source(array $package,string $kind,string $id): array
    {
        $entry=$this->entry($package,$kind,$id);
        if (!$entry) throw ValidationException::withMessages(['entry'=>'Entry is not available in the selected approved theme version.']);
        $body=$package['files'][$entry['file']];
        return ['theme_version'=>$package['manifest']['version'],'sha256'=>hash('sha256',$body),'body'=>$body];
    }

    public function encode(array $value): string { return json_encode($value,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE); }
}
