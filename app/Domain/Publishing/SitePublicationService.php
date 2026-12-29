<?php

namespace App\Domain\Publishing;

use App\Domain\Content\Fixture;
use App\Domain\Media\MediaRepository;
use App\Domain\Theme\ThemeRepository;
use App\Domain\Theme\LayoutService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use RuntimeException;
use stdClass;

/**
 * The durable request freezes exact revision IDs, routes, metadata, and bodies
 * before rendering. The active origin manifest is authoritative. The local
 * PostgreSQL pointer is a recoverable projection, not another commit point.
 */
final class SitePublicationService
{
    public function __construct(private readonly BlockRenderer $renderer,private readonly SiteSnapshot $snapshots) {}

    public function publish(string $requestId, array $selection,array $archives,int $author,array $layoutSelection=[],?string $themeVersion=null): array
    {
        $selection=array_map(fn($pick)=>['id'=>strtolower($pick['id']),'revision_id'=>strtolower($pick['revision_id'])],$selection);
        $archives=array_map('strtolower',$archives);
        usort($selection,fn($a,$b)=>strcmp($a['id'],$b['id']) ?: strcmp($a['revision_id'],$b['revision_id']));
        sort($archives);
        $layoutSelection=array_map(fn($pick)=>['kind'=>$pick['kind'],'id'=>$pick['id'],'revision_id'=>strtolower($pick['revision_id'])],$layoutSelection);
        usort($layoutSelection,fn($a,$b)=>strcmp($a['kind'].':'.$a['id'],$b['kind'].':'.$b['id'])?:strcmp($a['revision_id'],$b['revision_id']));
        // Preserve the historical v1 request fingerprint when no new option is
        // present; the additive v2 inputs remain part of exact idempotency.
        $fingerprint=$this->fingerprint($layoutSelection===[]&&$themeVersion===null?['publish',$selection,$archives]:['publish',$selection,$archives,$layoutSelection,$themeVersion]);
        return $this->locked(function () use($requestId,$selection,$archives,$fingerprint,$author,$layoutSelection,$themeVersion) {
            $store=$this->store();
            $active=$this->reconcile($store);
            $known=$this->request($requestId);
            if ($known!==null) {
                $this->sameRequest($known,$fingerprint);
                return $this->continueRequest($known,$store);
            }
            abort_if($this->storeStatus($store,$requestId)!==null,409,'Request ID is already used by another publication.');
            // Don't mix a legacy one-page manifest with site selection.
            $previous=$this->activeMap($active);
            $prior=$this->activePackage($active);
            if ($prior===null&&$themeVersion===null&&!config('kern.demo_fixtures')) throw ValidationException::withMessages(['theme_version'=>'The first core site release requires an explicit approved theme version.']);
            $theme=DB::transaction(fn()=>app(LayoutService::class)->freeze($themeVersion,$layoutSelection,$prior));
            if ($theme!==null && ($theme['manifest']['version']!==($prior['manifest']['version']??null))) {
                try { app(ThemeRepository::class)->assertCompatibleReferences($theme); }
                catch (InvalidArgumentException $e) { throw ValidationException::withMessages(['selection'=>$e->getMessage()]); }
            }
            $snapshot=DB::transaction(fn()=>$this->snapshots->freeze($selection,$archives,$previous,$theme));
            $snapshotId=(string)Str::uuid();
            $assets=$this->assetIdentity($theme);
            if ($snapshot['schema_version']===3) {
                try {
                    $media=$snapshot['media'];
                    MediaAssetPolicy::validateBytes($media,app(MediaRepository::class)->bytesForMap($media,$assets['image']));
                    $assets['media_metadata']=$this->encode($media);
                } catch (RuntimeException $e) {
                    throw ValidationException::withMessages(['selection'=>'Selected media cannot be verified within release bounds.']);
                }
            }
            $known=DB::transaction(function () use($requestId,$selection,$archives,$fingerprint,$author,$snapshot,$snapshotId,$assets,$theme,$layoutSelection,$themeVersion) {
                DB::table('site_publication_requests')->insert([
                    'request_id'=>$requestId,'snapshot_id'=>$snapshotId,'kind'=>'publish','fingerprint'=>$fingerprint,
                    'snapshot'=>$this->encode($snapshot),'layout_selection'=>$this->encode($layoutSelection),'requested_theme_version'=>$themeVersion,
                    'frozen_image_base64'=>$theme?base64_encode($assets['image']):null,'theme_sha256'=>$assets['theme_sha256'],'image_sha256'=>$assets['image_sha256'],'media_metadata'=>$assets['media_metadata'],'selection'=>$this->encode($selection),'archive_ids'=>$this->encode($archives),'author_id'=>$author,
                ]);
                return $this->request($requestId);
            });
            return $this->continueRequest($known,$store);
        });
    }

    public function rollback(string $requestId,string $releaseId,int $author): array
    {
        $fingerprint=$this->fingerprint(['rollback',$releaseId]);
        return $this->locked(function () use($requestId,$releaseId,$author,$fingerprint) {
            $store=$this->store(); $this->reconcile($store);
            $known=$this->request($requestId);
            if ($known!==null) { $this->sameRequest($known,$fingerprint); return $this->continueRequest($known,$store); }
            abort_if($this->storeStatus($store,$requestId)!==null,409,'Request ID is already used by another publication.');
            try { $source=$store->releaseManifest($releaseId); }
            catch (InvalidArgumentException|RenderValidationException $e) { throw ValidationException::withMessages(['release_id'=>'Unknown or unverified prior site release.']); }
            $snapshotId=$source['snapshot_id']??null;
            $previous=DB::table('site_publication_requests')->where('snapshot_id',$snapshotId)->orderBy('sequence')->first();
            if (!$previous || !is_string($snapshotId)) throw ValidationException::withMessages(['release_id'=>'Prior release has no matching frozen snapshot.']);
            DB::transaction(fn()=>DB::table('site_publication_requests')->insert([
                'request_id'=>$requestId,'snapshot_id'=>$snapshotId,'kind'=>'rollback','fingerprint'=>$fingerprint,
                'snapshot'=>$previous->snapshot,'frozen_image_base64'=>$previous->frozen_image_base64,'theme_sha256'=>$previous->theme_sha256,'image_sha256'=>$previous->image_sha256,'media_metadata'=>$previous->media_metadata,'selection'=>'[]','archive_ids'=>'[]','source_release_id'=>$releaseId,'author_id'=>$author,
            ]));
            return $this->continueRequest($this->request($requestId),$store);
        });
    }

    public function status(string $requestId): array
    {
        return $this->locked(function () use($requestId) {
            $store=$this->store(); $active=$this->reconcile($store); $request=$this->request($requestId);
            abort_if($request===null,404);
            return $this->response($request,$store,$active);
        });
    }

    public function latest(): ?array
    {
        return $this->locked(function () {
            $store=$this->store(); $active=$this->reconcile($store); $request=$this->latestRequest();
            return $request===null?null:$this->response($request,$store,$active);
        });
    }

    public function liveState(): array
    {
        return $this->locked(function () {
            $store=$this->store(); $active=$this->reconcile($store); $request=$this->latestRequest();
            return ['is_site'=>isset($active['snapshot_id']), 'published_revisions'=>$this->activeMap($active),
                'latest_publication'=>$request===null?null:$this->response($request,$store,$active),
                'theme_id'=>$active['theme']['id']??null,'theme_version'=>$active['theme']['version']??null,
                'theme_digest'=>$active['theme']['digest']??null];
        });
    }

    public function preview(string $pageId,string $revisionId,?string $themeVersion=null): string
    {
        return $this->locked(function () use($pageId,$revisionId,$themeVersion) {
            $active=$this->reconcile($this->store());
            $theme=$this->activePackage($active);
            // Old v1 releases keep their old preview path, while an initial
            // themed editor can preview approved starter defaults privately.
            if ($themeVersion!==null) {
                $approved=$theme['manifest']['version']??ThemeRepository::BASE_VERSION;
                abort_unless($themeVersion===$approved||Gate::allows('kern.view-layouts'),403);
                if ($themeVersion!==($theme['manifest']['version']??null)) {
                    $selected=app(ThemeRepository::class)->package($themeVersion);
                    $selected['overrides']=$theme['overrides']??[];
                    $theme=(new ThemeRenderer($this->renderer))->validateTheme($selected,config('kern.fixture_media'));
                }
            } elseif ($theme===null&&$active===null&&app(ThemeRepository::class)->installed()) {
                $theme=app(ThemeRepository::class)->package(ThemeRepository::BASE_VERSION);
            }
            [$snapshot,$path]=$this->previewSnapshot($active,$pageId,$revisionId,$theme);
            return (new SiteReleasePlanner($this->renderer))->preview($snapshot,$path,$snapshot['media']??config('kern.fixture_media'),$theme?ThemePackage::stylesheet($theme):$this->css());
        });
    }

    public function editorContext(string $pageId,string $revisionId): array
    {
        return $this->locked(function() use($pageId,$revisionId): array {
            $active=$this->reconcile($this->store());
            $theme=$this->activePackage($active)??app(ThemeRepository::class)->package(ThemeRepository::BASE_VERSION);
            [$snapshot,$path]=$this->previewSnapshot($active,$pageId,$revisionId,$theme);
            $plan=(new SiteReleasePlanner($this->renderer))->validatePreview($snapshot);
            $item=$plan['items'][$path]; $seo=$item['seo'];
            $context=new SitePageContext($plan['origin'],$plan['site_title'],$path,$item['locale'],$seo['canonical_path'],$seo['description'],$seo['noindex'],$plan['navigation']);
            $renderer=new ThemeRenderer($this->renderer);
            $template=$renderer->select($theme,$item);
            return ['context'=>$renderer->editorContext($theme,$item,$snapshot['media']??config('kern.fixture_media'),$context,$snapshot['block_styles']??[]),'template_id'=>$template['id'],'theme_version'=>$theme['manifest']['version']];
        });
    }

    public function previewLayout(string $kind,string $id,string $revision,?string $contentId=null,?string $themeVersion=null): string
    {
        Gate::authorize('kern.view-layouts');
        return $this->locked(function() use($kind,$id,$revision,$contentId,$themeVersion): string {
            $active=$this->reconcile($this->store());
            $row=app(LayoutService::class)->revision($kind,$id,$revision);
            $theme=app(ThemeRepository::class)->package($themeVersion??$row->base_theme_version);
            $prior=$this->activePackage($active);
            // Keep other explicitly approved live overrides for the candidate
            // version; incompatible older defaults require a deliberate reset,
            // not a deceptively clean source-only preview.
            $theme['overrides']=$prior['overrides']??[];
            $theme['overrides'][$kind.':'.$id]=app(LayoutService::class)->frozenRevision($row);
            $theme=(new ThemeRenderer($this->renderer))->validateTheme($theme,config('kern.fixture_media'));
            $decl=app(ThemeRepository::class)->entry($theme,$kind,$id);
            if (!$decl) abort(422,'Layout unavailable for selected theme version.');
            if ($contentId===null) {
                // Choose an actual saved local page, never a fabricated or
                // seed-specific item. Prefer live exemplar where available.
                $candidates=DB::table('content_items as i')->join('content_revisions as r','i.draft_revision_id','=','r.id')
                    ->where('i.status','active')->orderByRaw("CASE WHEN r.path = '/' THEN 0 WHEN r.path = '/404' THEN 2 ELSE 1 END")
                    ->orderBy('r.path')->get(['i.id','i.type','r.path']);
                foreach ($candidates as $candidate) {
                    if ($kind==='part'&&$candidate->path==='/') {$contentId=$candidate->id;break;}
                    if ($kind==='template') {
                        try {(new ThemeRenderer($this->renderer))->select($theme,['type'=>$candidate->type,'path'=>$candidate->path,'template_id'=>$id]); $contentId=$candidate->id;break;}
                        catch (RenderValidationException) {}
                    }
                }
            }
            $item=DB::table('content_items')->where('id',$contentId)->first();
            abort_if(!$item,404); Gate::authorize('kern.view-content',$item);
            // Prefer live exemplar if available; private draft only when no
            // approved content exists and the reviewer can view that item.
            $rev=$this->activeMap($active)[$contentId]??$item->draft_revision_id;
            [$snapshot,$path]=$this->previewSnapshot($active,$contentId,$rev,$theme);
            if ($kind==='template') foreach ($snapshot['items'] as &$record) if ($record['id']===$contentId) $record['template_id']=$id;
            return (new SiteReleasePlanner($this->renderer))->preview($snapshot,$path,$snapshot['media']??config('kern.fixture_media'),ThemePackage::stylesheet($theme));
        });
    }

    /** Exact same registered source CSS; no URL fetch or draft body exposure. */
    public function approvedStylesheet(string $hash): ?string
    {
        return $this->locked(function() use($hash): ?string {
            $active=$this->reconcile($this->store());
            $repo=app(ThemeRepository::class);
            if (!$repo->installed()) return null;
            $versions=Gate::allows('kern.view-layouts')?array_column($repo->versions(),'version'):[($active['theme']['version']??ThemeRepository::BASE_VERSION)];
            foreach ($versions as $version) {
                $css=ThemePackage::stylesheet($repo->package($version));
                if (hash_equals(hash('sha256',$css),$hash)) return $css;
            }
            return null;
        });
    }

    private function previewSnapshot(?array $active,string $pageId,string $revisionId,?array $theme): array
    {
        $map=$this->activeMap($active);
        $revision=DB::table('content_revisions')->where('item_id',$pageId)->where('id',$revisionId)->first();
        abort_if($revision===null,404);
        if ($map===[]) {
            $required=DB::table('content_items as i')->join('content_revisions as r','i.draft_revision_id','=','r.id')
                ->whereIn('r.path',['/','/404'])->where('i.type','page')->get(['i.id','i.draft_revision_id']);
            foreach ($required as $row) $map[$row->id]=$row->draft_revision_id;
        }
        $map[$pageId]=$revisionId;
        return [$this->snapshots->buildPreview($map,$theme),$revision->path];
    }

    private function activePackage(?array $manifest): ?array
    {
        if (!isset($manifest['theme'])) return null;
        $request=$this->request($manifest['request_id']);
        if (!$request) throw new RuntimeException('Missing approved theme snapshot.');
        return json_decode($request->snapshot,true,512,JSON_THROW_ON_ERROR)['theme']??throw new RuntimeException('Missing frozen theme.');
    }

    private function continueRequest(stdClass $request, StaticReleaseStore $store): array
    {
        $known=$this->storeStatus($store,$request->request_id);
        $latest=$this->latestRequest();
        if ($latest->request_id===$request->request_id && !$this->failure($request->request_id)) {
            if (($known['status']??null)==='building') {
                // Exclusive advisory ownership means the previous building
                // process exited. Never rebuild it using changed inputs.
                $store->abandonInterruptedBuilding($request->request_id);
            } elseif (($known['status']??null)==='prepared') {
                $store->activate($request->request_id,$known['release_id']);
            } elseif ($known===null) {
                if ($request->kind==='rollback') {
                    $store->rollbackSite($request->request_id,$request->source_release_id);
                } else {
                    $snapshot=json_decode($request->snapshot,true,512,JSON_THROW_ON_ERROR);
                    if (($snapshot['schema_version']??null)===3) {
                        try {
                            $css=ThemePackage::stylesheet($snapshot['theme']);
                            $image=base64_decode($request->frozen_image_base64??'',true);
                            $media=MediaAssetPolicy::normalize($snapshot['media']);
                            if (!is_string($image)||!hash_equals($request->image_sha256,hash('sha256',$image))||
                                !hash_equals($request->theme_sha256,hash('sha256',$css))||
                                $media!==MediaAssetPolicy::normalize(json_decode($request->media_metadata,true,512,JSON_THROW_ON_ERROR))) {
                                throw new RuntimeException('Frozen assets differ.');
                            }
                            $bytes=app(MediaRepository::class)->bytesForMap($media,$image);
                            MediaAssetPolicy::validateBytes($media,$bytes);
                            $store->publishSite($request->request_id,$request->snapshot_id,$snapshot,$media,$bytes,$css);
                        } catch (RuntimeException $e) {
                            $this->recordFailure($request->request_id,'frozen_assets_corrupt');
                        }
                    } elseif (($snapshot['schema_version']??null)===2) {
                        $css=ThemePackage::stylesheet($snapshot['theme']);
                        $image=base64_decode($request->frozen_image_base64??'',true);
                        if(!is_string($image)||!hash_equals($request->image_sha256,hash('sha256',$image))||!hash_equals($request->theme_sha256,hash('sha256',$css))) {
                            $this->recordFailure($request->request_id,'frozen_assets_corrupt');
                        } else {
                            $media=json_decode($request->media_metadata,true,512,JSON_THROW_ON_ERROR);
                            $store->publishSite($request->request_id,$request->snapshot_id,$snapshot,$media,
                                isset($media[Fixture::MEDIA_PATH])?[Fixture::MEDIA_PATH=>$image]:[],$css);
                        }
                    } else {
                    $assets=$this->assetIdentity();
                    if ($assets['theme_sha256']!==$request->theme_sha256 || $assets['image_sha256']!==$request->image_sha256 ||
                        json_decode($assets['media_metadata'],true)!==json_decode($request->media_metadata,true)) {
                        $this->recordFailure($request->request_id,'frozen_assets_changed');
                    } else {
                        $store->publishSite($request->request_id,$request->snapshot_id,json_decode($request->snapshot,true,512,JSON_THROW_ON_ERROR),
                            config('kern.fixture_media'),config('kern.fixture_media')?[Fixture::MEDIA_PATH=>$assets['image']]:[],$assets['css']);
                    }
                    }
                }
            }
        }
        return $this->response($request,$store,$this->reconcile($store));
    }

    private function response(stdClass $request,StaticReleaseStore $store,?array $active): array
    {
        $state=$this->storeStatus($store,$request->request_id);
        // A GET does not activate a release. However, while holding the same
        // advisory lock we can conclusively identify a dead, interrupted
        // builder and mark it failed so the editor can make a fresh request.
        $failure=$this->failure($request->request_id);
        if (($state['status']??null)==='building') $state=$store->abandonInterruptedBuilding($request->request_id);
        if (!$state && !$failure) {
            $this->recordFailure($request->request_id,'interrupted_before_build');
            $failure='interrupted_before_build';
        }
        $confirmed=$state && $state['status']==='active' &&
            ($active['request_id']??null)===$request->request_id && ($active['snapshot_id']??null)===$request->snapshot_id &&
            ($active['release_id']??null)===($state['release_id']??null);
        $status=$confirmed?'published':((!$state||in_array($state['status'],['building','prepared','active'],true))?'pending':'failed');
        if ($failure) $status='failed';
        if ($status==='pending' && $this->latestRequest()?->request_id!==$request->request_id) $status='failed';
        return [
            'request_id'=>$request->request_id,'snapshot_id'=>$request->snapshot_id,'status'=>$status,
            'release_id'=>$confirmed?$active['release_id']:null,'active_release_id'=>$active['release_id']??null,
            'selection'=>json_decode($request->selection,true,512,JSON_THROW_ON_ERROR),
            'archive_ids'=>json_decode($request->archive_ids,true,512,JSON_THROW_ON_ERROR),
            'layout_selection'=>Gate::allows('kern.view-layouts')?json_decode($request->layout_selection,true,512,JSON_THROW_ON_ERROR):[],
            'requested_theme_version'=>Gate::allows('kern.view-layouts')?$request->requested_theme_version:null,
            'published_layout_revisions'=>(object)array_map(fn($o)=>$o['revision_id'],$active['theme']['overrides']??[]),
            'theme_id'=>$active['theme']['id']??null,'theme_version'=>$active['theme']['version']??null,'theme_digest'=>$active['theme']['digest']??null,
            'published_revisions'=>(object)$this->activeMap($active),
            'error_reason'=>$status==='failed'?($failure??$state['error_reason']??$state['status']??'superseded'):null,
        ];
    }

    private function reconcile(StaticReleaseStore $store): ?array
    {
        $active=$store->active();
        if ($active===null) {
            if (DB::table('content_items')->whereNotNull('published_revision_id')->exists()||DB::table('layout_entries')->whereNotNull('published_revision_id')->exists())
                throw new RuntimeException('Active origin missing; explicit publication recovery is required.');
            return null;
        }
        if (!isset($active['snapshot_id'])) return null; // legacy Phase 1 fixture only
        $map=$this->activeMap($active);
        $request=$this->request($active['request_id']??'');
        if (!$request || $request->snapshot_id!==$active['snapshot_id']) throw new RuntimeException('Active site has no matching frozen request.');
        // Verify the entire active path/revision map against the durable frozen
        // snapshot, not merely the snapshot ID echoed by filesystem state.
        $snapshot=json_decode($request->snapshot,true,512,JSON_THROW_ON_ERROR);
        $snapshotHash=hash('sha256',json_encode($snapshot,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n");
        if (($active['snapshot_sha256']??null)!==$snapshotHash) throw new RuntimeException('Active manifest snapshot digest differs.');
        $expected=[];
        foreach ($snapshot['items'] as $row) $expected[$row['path']]=[$row['id'],$row['revision_id']];
        $actual=[];
        foreach ($active['items'] as $path=>$row) $actual[$path]=[$row['id'],$row['revision_id']];
        ksort($expected); ksort($actual);
        if ($expected!==$actual) throw new RuntimeException('Active manifest differs from the frozen revision selection.');
        $layoutMap=[];
        if (in_array($snapshot['schema_version']??null,[2,3],true)) {
            if ($snapshot['schema_version']===3 && (($active['snapshot_schema_version']??null)!==3 ||
                MediaAssetPolicy::normalize($active['media']??[])!==MediaAssetPolicy::normalize($snapshot['media']) ||
                MediaAssetPolicy::normalize(json_decode($request->media_metadata,true,512,JSON_THROW_ON_ERROR))!==MediaAssetPolicy::normalize($snapshot['media']))) {
                throw new RuntimeException('Active media map differs from frozen selection.');
            }
            $styles=BlockStyles::validate($snapshot['block_styles']??[],array_column($snapshot['items'],'body'));
            if (($active['block_styles']??[])!==BlockStyles::metadata($styles)) {
                throw new RuntimeException('Active block stylesheet metadata differs from frozen selection.');
            }
            $theme=$snapshot['theme']??throw new RuntimeException('Missing frozen theme.');
            $installed=app(ThemeRepository::class)->package($theme['manifest']['version']);
            if (!hash_equals($installed['digest'],$theme['digest'])) throw new RuntimeException('Frozen theme source version does not match installed immutable identity.');
            $plan=(new SiteReleasePlanner($this->renderer))->validate($snapshot);
            $expectedTheme=(new ThemeRenderer($this->renderer))->metadata($theme,$plan['items']);
            if (($active['theme']??null)!=$expectedTheme) throw new RuntimeException('Active theme metadata differs from frozen package/revision bindings.');
            foreach ($theme['overrides'] as $key=>$frozen) {
                [$kind,$id]=explode(':',$key,2);
                $actualLayout=app(LayoutService::class)->frozenRevision(app(LayoutService::class)->revision($kind,$id,$frozen['revision_id']));
                if ($actualLayout!==$frozen) throw new RuntimeException('Frozen layout revision differs from immutable database row.');
                $layoutMap[$key]=$frozen['revision_id'];
            }
        } elseif(isset($active['theme'])) throw new RuntimeException('Legacy snapshot has unexpected theme metadata.');
        DB::transaction(function () use($map,$actual,$layoutMap) {
            foreach ($map as $id=>$rev) {
                if (!DB::table('content_revisions')->where('item_id',$id)->where('id',$rev)->exists()) throw new RuntimeException('Active release has an unknown revision.');
            }
            // Preserve historical URL ownership even across rollback; a path
            // may be a live route, a future draft route, or an old alias.
            foreach ($actual as $path=>[$id,$rev]) {
                $owner=DB::table('content_routes')->where('path',$path)->first();
                if ($owner && $owner->item_id!==$id) throw new RuntimeException('Active path is reserved by another item.');
                $draftPath=DB::table('content_items as i')->join('content_revisions as r','i.draft_revision_id','=','r.id')->where('i.id',$id)->value('r.path');
                DB::table('content_routes')->upsert([['path'=>$path,'item_id'=>$id,'kind'=>$draftPath===$path?'draft':'retained','ever_published'=>true]],['path'],['kind','ever_published']);
            }
            $old=DB::table('content_items')->whereNotNull('published_revision_id')->pluck('published_revision_id','id')->all();
            foreach ($old as $id=>$rev) if (!isset($map[$id])) DB::table('content_items')->where('id',$id)->update(['published_revision_id'=>null]);
            foreach ($map as $id=>$rev) if (($old[$id]??null)!==$rev) DB::table('content_items')->where('id',$id)->update(['published_revision_id'=>$rev]);
            foreach (DB::table('layout_entries')->get() as $entry) {
                $revision=$layoutMap[$entry->kind.':'.$entry->entry_id]??null;
                if ($entry->published_revision_id!==$revision) DB::table('layout_entries')->where('theme_id',$entry->theme_id)
                    ->where('kind',$entry->kind)->where('entry_id',$entry->entry_id)->update(['published_revision_id'=>$revision]);
            }
        });
        return $active;
    }

    private function activeMap(?array $active): array
    {
        $map=[];
        foreach ($active['items']??[] as $row) $map[$row['id']]=$row['revision_id'];
        ksort($map);
        return $map;
    }

    private function locked(callable $fn): mixed
    {
        // Same ordered site-level lock as content route writers; the session
        // lock survives the commit that makes the frozen request durable.
        DB::select('SELECT pg_advisory_lock(527164,1)');
        try { return $fn(); } finally { DB::select('SELECT pg_advisory_unlock(527164,1)'); }
    }

    private function store(): StaticReleaseStore { return new StaticReleaseStore(config('kern.release_root'),$this->renderer); }
    private function css(): string { return app(PublicationService::class)->themeCss(); }
    private function request(string $id): ?stdClass { if (!Str::isUuid($id)) return null; return DB::table('site_publication_requests')->where('request_id',$id)->first(); }
    private function latestRequest(): ?stdClass { return DB::table('site_publication_requests')->orderByDesc('sequence')->first(); }
    private function encode(array $data): string { return json_encode($data,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE); }
    private function fingerprint(array $data): string { return hash('sha256',$this->encode($data)); }
    private function sameRequest(stdClass $request,string $fingerprint): void { abort_unless(hash_equals($request->fingerprint,$fingerprint),409,'Request ID already belongs to another frozen operation.'); }

    private function assetIdentity(?array $theme=null): array
    {
        $image=config('kern.fixture_media')?file_get_contents(public_path(ltrim(Fixture::MEDIA_PATH,'/'))):'';
        if (!is_string($image)) throw new RuntimeException('Approved media fixture unavailable.');
        $css=$theme?ThemePackage::stylesheet($theme):$this->css();
        return ['image'=>$image,'css'=>$css,'theme_sha256'=>hash('sha256',$css),'image_sha256'=>hash('sha256',$image),
            'media_metadata'=>$this->encode(config('kern.fixture_media'))];
    }
    private function failure(string $id): ?string { return DB::table('site_publication_failures')->where('request_id',$id)->value('reason'); }
    private function recordFailure(string $id,string $reason): void {
        DB::table('site_publication_failures')->insertOrIgnore(['request_id'=>$id,'reason'=>$reason]);
    }

    private function storeStatus(StaticReleaseStore $store,string $requestId): ?array
    {
        try { return $store->status($requestId); }
        catch (InvalidArgumentException $e) { if ($e->getMessage()==='Unknown publication request.') return null; throw $e; }
    }
}
