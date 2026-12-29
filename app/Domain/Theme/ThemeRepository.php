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
        if (!is_string($root)||!in_array($source,['starter','upgrade'],true)) throw new InvalidArgumentException('Unknown approved developer theme source.');
        if ($source==='upgrade' && !app()->environment(['local','testing'])) throw new InvalidArgumentException('Synthetic upgrade fixture is local/testing only.');
        return $this->import(ThemePackage::load($root));
    }

    public function import(array $package): array
    {
        $package=(new ThemeRenderer(app(BlockRenderer::class)))->validateTheme($package,config('kern.fixture_media'));
        $manifest=$package['manifest'];
        $id=$manifest['id']; $version=$manifest['version']; $digest=$package['digest'];
        if ($id!==self::ID || $package['overrides']!==[]) throw new InvalidArgumentException('Only vetted starter source packages are accepted in this prototype; no runtime overrides in source.');
        return DB::transaction(function () use($package,$manifest,$id,$version,$digest): array {
            RouteRegistry::lock();
            $existing=DB::table('theme_versions')->where('theme_id',$id)->where('version',$version)->first();
            $encoded=$this->encode($package);
            if ($existing) {
                if (!hash_equals($existing->digest,$digest)||$existing->package!==$encoded) throw new InvalidArgumentException('Theme version is immutable and already has different bytes.');
                return ['id'=>$id,'version'=>$version,'digest'=>$digest,'installed'=>false];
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
