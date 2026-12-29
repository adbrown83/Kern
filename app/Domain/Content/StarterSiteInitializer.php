<?php

declare(strict_types=1);

namespace App\Domain\Content;

use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\ThemeRenderer;
use App\Domain\Publishing\ThemePackage;
use App\Domain\Theme\ThemeRepository;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Explicit first-run setup shared with the future installer. Never publishes. */
final class StarterSiteInitializer
{
    private const PAGES=[
        '/'=>[
            'title'=>'Home','slug'=>'home','seo'=>[],
            'body'=>"<!-- wp:heading {\"level\":1} -->\n<h1 class=\"wp-block-heading\">Home</h1>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->",
        ],
        '/404'=>[
            'title'=>'Page not found','slug'=>'404','seo'=>['noindex'=>true],
            'body'=>"<!-- wp:heading {\"level\":1} -->\n<h1 class=\"wp-block-heading\">Page not found</h1>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p>The requested page could not be found.</p>\n<!-- /wp:paragraph -->",
        ],
    ];

    public function __construct(
        private readonly ThemeRepository $themes,
        private readonly DocumentValidator $documents,
        private readonly BlockRenderer $renderer,
    ) {}

    /**
     * Atomically create absent neutral drafts, or preserve exact existing
     * active page identities. No account creation, revision rewriting, archive
     * restoration, route takeover, implicit theme import, or release writes.
     */
    public function initialize(string $adminEmail): array
    {
        if (config('kern.demo_fixtures')) $this->invalid('Starter initialization is for a normal installation, not the explicit demo fixture.');
        if (strlen($adminEmail)>254||filter_var($adminEmail,FILTER_VALIDATE_EMAIL)===false) $this->invalid('Specify the email of an existing authorized publisher.');
        return DB::transaction(function() use($adminEmail):array {
            RouteRegistry::lock();
            $author=User::query()->where('email',$adminEmail)->lockForUpdate()->first();
            if (!$author||!Gate::forUser($author)->allows('kern.publish-site')||!Gate::forUser($author)->allows('kern.create-content')) {
                $this->invalid('An existing authorized publisher is required; no account or role will be created.');
            }
            if (!$this->themes->installed()) $this->invalid('Import the approved starter theme before initializing pages.');
            $theme=$this->themes->package(ThemeRepository::BASE_VERSION);
            $missing=[];$result=[];
            // Preflight BOTH protected paths before writing either one.
            foreach (self::PAGES as $path=>$definition) {
                $claim=DB::table('content_routes')->where('path',$path)->first();
                $rows=DB::table('content_items as i')->join('content_revisions as r','r.id','=','i.draft_revision_id')
                    ->where('r.path',$path)->get(['i.id','i.type','i.status','i.draft_revision_id']);
                if ($claim===null&&$rows->isEmpty()) {
                    $missing[$path]=$definition;
                    continue;
                }
                $existing=$rows->count()===1?$rows->first():null;
                if (!$claim||$claim->kind!=='draft'||!$existing||$existing->id!==$claim->item_id||$existing->type!=='page'||$existing->status!=='active') {
                    $this->invalid('Protected route '.$path.' is archived, retained, inconsistent, or claimed by another content item. Resolve it explicitly; no pages were created.');
                }
                $result[$path]=['status'=>'preserved','item_id'=>$existing->id,'revision_id'=>$existing->draft_revision_id];
            }
            if ($missing!==[]&&(DB::table('site_publication_requests')->exists()||DB::table('content_items')->whereNotNull('published_revision_id')->exists())) {
                $this->invalid('A protected route is missing from an installation with publication history. Resolve the existing site explicitly; no pages were created.');
            }
            foreach ($missing as $path=>$definition) {
                RouteRegistry::validatePath($path,'path',$path==='/404');
                $this->documents->validate($definition['body']);
                $fields=ThemePackage::validateFields($theme,'page',[]);
                $binding=(new ThemeRenderer($this->renderer))->select($theme,['path'=>$path,'type'=>'page'])['id'];
                $id=(string)Str::uuid();$revision=(string)Str::uuid();
                DB::table('content_items')->insert([
                    'id'=>$id,'slug'=>$definition['slug'],'type'=>'page','locale'=>'en','translation_group_id'=>$id,
                    'status'=>'active','created_at'=>now(),'updated_at'=>now(),
                ]);
                RouteRegistry::reserve($id,$path,null,null);
                DB::table('content_revisions')->insert([
                    'id'=>$revision,'item_id'=>$id,'author_id'=>$author->id,'title'=>$definition['title'],
                    'body'=>$definition['body'],'contract_version'=>1,'path'=>$path,
                    'fields'=>json_encode((object)$fields,JSON_THROW_ON_ERROR),'seo'=>json_encode((object)$definition['seo'],JSON_THROW_ON_ERROR),
                    'schema_version'=>1,'template_id'=>$binding,
                ]);
                DB::table('content_items')->where('id',$id)->update(['draft_revision_id'=>$revision]);
                $result[$path]=['status'=>'created','item_id'=>$id,'revision_id'=>$revision];
            }
            return ['pages'=>array_replace(array_fill_keys(array_keys(self::PAGES),null),$result),'publication_changed'=>false];
        });
    }

    private function invalid(string $message): never
    {
        throw ValidationException::withMessages(['site_init'=>$message]);
    }
}
