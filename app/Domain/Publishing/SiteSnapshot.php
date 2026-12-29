<?php

namespace App\Domain\Publishing;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/** Read immutable rows only. Call under the site advisory lock and DB transaction. */
final class SiteSnapshot
{
    public function freeze(array $selection, array $archiveIds, array $previous, ?array $theme=null): array
    {
        // Previous live IDs supplied from the verified active manifest, never from
        // draft rows or a stale derived database pointer.
        $chosen=$previous;
        $seen=[];
        foreach ($selection as $pick) {
            $id=$pick['id']; $revisionId=$pick['revision_id'];
            if (isset($seen[$id])) $this->invalid('selection','Duplicate content selection.');
            $seen[$id]=true;
            $item=DB::table('content_items')->where('id',$id)->first();
            if (!$item) $this->invalid('selection','Unknown content item.');
            Gate::authorize('kern.publish-content',$item);
            if ($item->draft_revision_id!==$revisionId) abort(409,'A selected draft changed. Reopen the list and select the current saved revision.');
            $chosen[$id]=$revisionId;
        }
        $archived=[];
        foreach ($archiveIds as $id) {
            if (isset($archived[$id]) || isset($seen[$id])) $this->invalid('archive_ids','Duplicate or contradictory archive selection.');
            $archived[$id]=true;
            $item=DB::table('content_items')->where('id',$id)->first();
            if (!$item || $item->status!=='archived' || !isset($previous[$id])) $this->invalid('archive_ids','Archive only a previously live item with an editorial archive request.');
            unset($chosen[$id]);
        }
        return $this->build($chosen,$theme);
    }

    public function build(array $chosen,?array $theme=null): array
    {
        return $this->buildSnapshot($chosen,$theme,true);
    }

    /** Authorized private preview may precede a site's first complete release. */
    public function buildPreview(array $chosen,?array $theme=null): array
    {
        return $this->buildSnapshot($chosen,$theme,false);
    }

    private function buildSnapshot(array $chosen,?array $theme,bool $completeSite): array
    {
        if (count($chosen)>100) $this->invalid('selection','Site release exceeds the prototype item limit.');
        ksort($chosen);
        $items=[]; $byPath=[]; $byId=[]; $bytes=0;
        foreach ($chosen as $id=>$revisionId) {
            $item=DB::table('content_items')->where('id',$id)->first();
            $row=DB::table('content_revisions')->where('item_id',$id)->where('id',$revisionId)->first();
            if (!$item || !$row) throw new RuntimeException('Published snapshot references missing immutable content.');
            if (isset($byPath[$row->path])) $this->invalid('selection','Selected revisions have conflicting routes.');
            $bytes+=strlen($row->body);
            if ($bytes>4*1024*1024) $this->invalid('selection','Aggregate body limit exceeded.');
            $byPath[$row->path]=$id; $byId[$id]=$row->path;
            $record=[
                'id'=>$id,'type'=>$item->type,'revision_id'=>$row->id,'title'=>$row->title,'path'=>$row->path,
                'body'=>$row->body,'contract_version'=>(int)$row->contract_version,
                'fields'=>json_decode($row->fields,true,512,JSON_THROW_ON_ERROR),'locale'=>$item->locale,
                'seo'=>json_decode($row->seo,true,512,JSON_THROW_ON_ERROR),
            ];
            if ($theme!==null) {
                if ($row->template_id!==null) $record['template_id']=$row->template_id;
                try { (new ThemeRenderer(app(BlockRenderer::class)))->select($theme,$record); }
                catch(RenderValidationException $e){$this->invalid('selection',$e->getMessage());}
            } elseif ($row->template_id!==null) {
                $this->invalid('theme_version','An explicit layout binding requires a themed site release.');
            }
            $items[]=$record;
        }
        if ($completeSite&&!isset($byPath['/'],$byPath['/404'])) $this->invalid('selection','Site publication requires an explicit homepage and 404 fallback.');
        foreach ($items as $item) {
            $canonical=$item['seo']['canonical_path']??null;
            if ($canonical!==null && (!isset($byPath[$canonical])||$canonical==='/404')) $this->invalid('selection','Canonical SEO path must refer to an included public route.');
        }
        usort($items,fn($a,$b)=>strcmp($a['path'],$b['path']));
        // Use retained historical route claims tied to stable content IDs, not
        // chains of redirect URLs. A prior live route that is now the chosen
        // canonical path is not a redirect. Archived targets are omitted.
        $redirects=[];
        foreach (DB::table('content_routes')->where('kind','retained')->orderBy('path')->get() as $route) {
            $destination=$byId[$route->item_id]??null;
            if ($destination===null || $destination===$route->path) continue;
            if (isset($byPath[$route->path])) $this->invalid('selection','A retained route conflicts with a selected canonical path.');
            $redirects[]=['source'=>$route->path,'destination'=>$destination,'status'=>301];
        }
        if (count($redirects)>200) $this->invalid('selection','Redirect limit exceeded.');
        // Developer-configured path references resolve via the retained stable
        // route owner; no invented navigation or demo site identity at runtime.
        $nav=[];
        foreach (config('kern.site_navigation',[]) as $link) {
            $id=DB::table('content_routes')->where('path',$link['path'])->value('item_id');
            if ($id!==null && isset($byId[$id])) $nav[]=['label'=>$link['label'],'path'=>$byId[$id]];
        }
        $snapshot=['schema_version'=>$theme===null?1:2,'origin'=>config('kern.site_origin'),'site_title'=>config('kern.site_title'),
            'items'=>$items,'navigation'=>$nav,'redirects'=>$redirects];
        if ($theme!==null) $snapshot['theme']=$theme;
        try {
            $media=app(\App\Domain\Media\MediaRepository::class)->mapForBodies(array_column($items,'body'));
            $registered=array_filter(array_keys($media),fn($path)=>MediaAssetPolicy::isRegistered($path));
            $styles=BlockStyles::forBodies(array_column($items,'body'));
            if ($registered!==[]&&$theme===null) $this->invalid('theme_version','Managed images require an approved themed site.');
            if ($styles!==[]&&$theme===null) $this->invalid('theme_version','Selected block presentation requires an approved themed site.');
            if ($theme!==null&&(!config('kern.demo_fixtures')||$registered!==[]||$styles!==[])) {
                $refs=[];
                foreach ($items as $item) $refs=array_merge($refs,app(BlockRenderer::class)->mediaReferences($item['body']));
                $snapshot['schema_version']=3;
                $snapshot['media']=MediaAssetPolicy::assertSelected($media,$refs);
            }
            if ($styles!==[]) {
                if ($snapshot['schema_version']!==3) $this->invalid('theme_version','Selected block presentation requires an approved themed v3 snapshot.');
                $snapshot['block_styles']=$styles;
            }
        } catch (RenderValidationException $e) { $this->invalid('selection',$e->getMessage()); }
        return $snapshot;
    }

    private function invalid(string $key,string $message): never
    {
        throw ValidationException::withMessages([$key=>$message]);
    }
}
