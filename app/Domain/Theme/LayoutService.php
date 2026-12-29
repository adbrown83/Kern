<?php

namespace App\Domain\Theme;

use App\Domain\Content\RouteRegistry;
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
use App\Domain\Publishing\SitePublicationService;
use App\Domain\Publishing\ThemePackage;
use App\Domain\Publishing\ThemeRenderer;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use stdClass;

final class LayoutService
{
    public function __construct(private readonly ThemeRepository $themes) {}

    public function inspectTheme(?string $requested=null): array
    {
        Gate::authorize('kern.view-theme');
        $state=app(SitePublicationService::class)->liveState();
        $canReview=Gate::allows('kern.view-layouts');
        if ($requested!==null && !$canReview && $requested!==($state['theme_version']??ThemeRepository::BASE_VERSION)) abort(403);
        $version=$requested??($state['theme_version']??ThemeRepository::BASE_VERSION);
        $package=$this->themes->package($version);
        return $this->themeResource($package,$state,$canReview);
    }

    public function list(?string $version=null): array
    {
        Gate::authorize('kern.view-layouts');
        $state=app(SitePublicationService::class)->liveState();
        $package=$this->themes->package($version??($state['theme_version']??ThemeRepository::BASE_VERSION));
        $entries=[];
        foreach (['template'=>'templates','part'=>'parts'] as $kind=>$key) {
            foreach ($package['manifest'][$key] as $record) {
                $entries[]=$this->resource($package,$kind,$record['id'],false);
            }
        }
        // Retain orphan entries for review, even though a removed ID cannot be
        // chosen in this version or silently remapped at publication.
        $present=array_map(fn($row)=>$row['kind'].':'.$row['id'],$entries);
        $orphaned=DB::table('layout_entries')->where('theme_id',ThemeRepository::ID)->get()->filter(
            fn($row)=>!in_array($row->kind.':'.$row->entry_id,$present,true)
        )->map(fn($row)=>['theme_id'=>$row->theme_id,'kind'=>$row->kind,'id'=>$row->entry_id,
            'draft_revision_id'=>$row->draft_revision_id,'published_revision_id'=>$row->published_revision_id])->values()->all();
        return ['entries'=>$entries,'orphaned_entries'=>$orphaned,'theme'=>$this->themeResource($package,$state,true),
            'capabilities'=>$this->siteCapabilities()];
    }

    public function show(string $kind,string $id,?string $version=null): array
    {
        Gate::authorize('kern.view-layouts');
        $state=app(SitePublicationService::class)->liveState();
        return $this->resource($this->themes->package($version??($state['theme_version']??ThemeRepository::BASE_VERSION)),$kind,$id,true);
    }

    public function history(string $kind,string $id): array
    {
        Gate::authorize('kern.view-layouts'); $this->entryRow($kind,$id);
        return ['revisions'=>DB::table('layout_revisions')->where('theme_id',ThemeRepository::ID)
            ->where('kind',$kind)->where('entry_id',$id)->orderByDesc('created_at')->orderByDesc('id')->limit(100)->get()
            ->map(fn($row)=>$this->revisionResource($row))->all()];
    }

    public function save(string $kind,string $id,string $version,?string $base,?string $body,int $author,bool $reset=false): array
    {
        Gate::authorize('kern.edit-layouts');
        return DB::transaction(function() use($kind,$id,$version,$base,$body,$author,$reset): array {
            RouteRegistry::lock();
            app(SitePublicationService::class)->liveState();
            $package=$this->themes->package($version);
            $decl=$this->themes->entry($package,$kind,$id);
            abort_if(!$decl,404); abort_unless($decl['admin_editable'],403);
            $entry=$this->entryRow($kind,$id,true);
            if ($entry->draft_revision_id!==$base) throw new \Illuminate\Http\Exceptions\HttpResponseException(response()->json([
                'message'=>'A newer layout draft exists. Reopen it before saving.','latest_revision_id'=>$entry->draft_revision_id,
            ],409));
            $source=$this->themes->source($package,$kind,$id);
            $body=$reset?$source['body']:$body;
            if (!is_string($body)||$body===''||strlen($body)>131072||!mb_check_encoding($body,'UTF-8')) throw ValidationException::withMessages(['body'=>'Invalid layout body.']);
            try { (new ThemeRenderer(app(BlockRenderer::class)))->validateLayout($package,$kind,$id,$body,config('kern.fixture_media')); }
            catch(RenderValidationException $e){throw ValidationException::withMessages(['body'=>$e->getMessage()]);}
            $rev=(string)Str::uuid();
            DB::table('layout_revisions')->insert([
                'id'=>$rev,'theme_id'=>ThemeRepository::ID,'kind'=>$kind,'entry_id'=>$id,'mode'=>$reset?'default':'override',
                'base_theme_version'=>$version,'base_source_sha256'=>$source['sha256'],'body'=>$body,
                'contract_version'=>1,'author_id'=>$author,
            ]);
            DB::table('layout_entries')->where('theme_id',ThemeRepository::ID)->where('kind',$kind)->where('entry_id',$id)
                ->update(['draft_revision_id'=>$rev,'updated_at'=>now()]);
            return $this->resource($package,$kind,$id,true);
        });
    }

    public function revision(string $kind,string $id,string $uuid): stdClass
    {
        $row=DB::table('layout_revisions')->where('theme_id',ThemeRepository::ID)->where('kind',$kind)->where('entry_id',$id)->where('id',$uuid)->first();
        abort_if(!$row,404);
        return $row;
    }

    public function frozenRevision(stdClass $row): array
    {
        // Independently verify base source digest against immutable original,
        // including older approved versions retained during an upgrade.
        $base=$this->themes->package($row->base_theme_version);
        $source=$this->themes->source($base,$row->kind,$row->entry_id);
        if (!hash_equals($source['sha256'],$row->base_source_sha256)||($row->mode==='default'&&$row->body!==$source['body'])) {
            throw new RuntimeException('Immutable layout base source does not match the approved version.');
        }
        return ['revision_id'=>$row->id,'mode'=>$row->mode,'base_theme_version'=>$row->base_theme_version,
            'base_source_sha256'=>$row->base_source_sha256,'body'=>$row->body,'contract_version'=>(int)$row->contract_version];
    }

    /** Caller holds same advisory lock as content/layout writers. */
    public function freeze(?string $version,array $selection,?array $prior): ?array
    {
        if ($version===null&&!$selection&&$prior===null) return null; // v1 compatibility
        if ($version===null&&$prior===null) throw ValidationException::withMessages(['theme_version'=>'Select an approved theme version for the first themed release.']);
        $chosen=$this->themes->package($version??$prior['manifest']['version']);
        if ($prior!==null && $chosen['manifest']['id']!==$prior['manifest']['id']) throw ValidationException::withMessages(['theme_version'=>'Switching theme identity is deferred.']);
        $map=$prior['overrides']??[];
        $seen=[];
        foreach ($selection as $pick) {
            $kind=$pick['kind']; $id=$pick['id']; $key=$kind.':'.$id;
            if(isset($seen[$key]))throw ValidationException::withMessages(['layout_selection'=>'Duplicate layout selection.']);
            $seen[$key]=true;
            Gate::authorize('kern.publish-layouts');
            $entry=$this->entryRow($kind,$id);
            if ($entry->draft_revision_id!==$pick['revision_id']) abort(409,'A selected layout draft changed. Reopen it before publishing.');
            $map[$key]=$this->frozenRevision($this->revision($kind,$id,$pick['revision_id']));
        }
        ksort($map);
        $chosen['overrides']=$map;
        try { (new ThemeRenderer(app(BlockRenderer::class)))->validateTheme($chosen,config('kern.fixture_media')); }
        catch(RenderValidationException $e){throw ValidationException::withMessages(['layout_selection'=>$e->getMessage()]);}
        return $chosen;
    }

    private function resource(array $package,string $kind,string $id,bool $detail): array
    {
        $decl=$this->themes->entry($package,$kind,$id);
        abort_if(!$decl,404);
        $entry=$this->entryRow($kind,$id);
        $source=$this->themes->source($package,$kind,$id);
        $draft=$entry->draft_revision_id?$this->revision($kind,$id,$entry->draft_revision_id):null;
        $published=$entry->published_revision_id?$this->revision($kind,$id,$entry->published_revision_id):null;
        $compatible=$decl['compatible_types']??[];
        $fields=[];
        foreach (ThemePackage::contentTypes($package) as $descriptor) $fields[$descriptor['type']]=array_column($descriptor['fields'],'name');
        $keys=$compatible?$fields[$compatible[0]]:[];
        foreach ($compatible as $type) $keys=array_values(array_intersect($keys,$fields[$type]));
        return [
            'theme_id'=>ThemeRepository::ID,'kind'=>$kind,'id'=>$id,'label'=>ucfirst(str_replace('-',' ',$id)),
            'theme_version'=>$package['manifest']['version'],'roles'=>$decl['roles']??[],'compatible_types'=>$compatible,
            'layout_fields'=>$keys,'layout_parts'=>array_column($package['manifest']['parts'],'id'),
            'region'=>$decl['region']??null,'admin_editable'=>$decl['admin_editable'],
            'source'=>$detail?$source:array_diff_key($source,['body'=>true]),
            'source_changed'=>$draft!==null&&($draft->base_theme_version!==$source['theme_version']||$draft->base_source_sha256!==$source['sha256']),
            'draft_revision_id'=>$entry->draft_revision_id,'published_revision_id'=>$entry->published_revision_id,
            'draft'=>$detail&&$draft?$this->revisionResource($draft):null,'published'=>$detail&&$published?$this->revisionResource($published):null,
            'capabilities'=>['can_edit'=>$decl['admin_editable']&&Gate::allows('kern.edit-layouts'),
                'can_reset'=>$decl['admin_editable']&&Gate::allows('kern.edit-layouts'),
                'can_publish'=>$decl['admin_editable']&&Gate::allows('kern.publish-layouts')],
        ];
    }

    private function revisionResource(stdClass $row): array
    {
        return ['id'=>$row->id,'body'=>$row->body,'mode'=>$row->mode,'base_theme_version'=>$row->base_theme_version,
            'base_source_sha256'=>$row->base_source_sha256,'contract_version'=>(int)$row->contract_version,'created_at'=>$row->created_at];
    }

    private function entryRow(string $kind,string $id,bool $lock=false): stdClass
    {
        $q=DB::table('layout_entries')->where('theme_id',ThemeRepository::ID)->where('kind',$kind)->where('entry_id',$id);
        $row=($lock?$q->lockForUpdate():$q)->first(); abort_if(!$row,404); return $row;
    }

    private function themeResource(array $package,array $state,bool $canReview): array
    {
        $version=$package['manifest']['version']; $digest=$package['digest'];
        $css=ThemePackage::stylesheet($package);
        return ['theme_id'=>ThemeRepository::ID,'theme_version'=>$version,'digest'=>$digest,
            'active_theme_version'=>$state['theme_version']??null,'active_theme_digest'=>$state['theme_digest']??null,
            'stylesheet'=>['path'=>BlockRenderer::stylesheetPath($css),'sha256'=>hash('sha256',$css),'bytes'=>$css],
            'manifest'=>$package['manifest'],'theme_json'=>json_decode($package['theme_json'],true,512,JSON_THROW_ON_ERROR),
            'available_versions'=>$canReview?$this->themes->versions():[['id'=>ThemeRepository::ID,'version'=>$version,'digest'=>$digest]],
            'capabilities'=>$this->siteCapabilities()];
    }

    private function siteCapabilities(): array
    {
        return ['can_view_layouts'=>Gate::allows('kern.view-layouts'),'can_edit_layouts'=>Gate::allows('kern.edit-layouts'),
            'can_publish_layouts'=>Gate::allows('kern.publish-layouts')];
    }
}
