<?php

namespace App\Http\Controllers;

use App\Domain\Content\ContentTypes;
use App\Domain\Content\DocumentValidator;
use App\Domain\Content\Fixture;
use App\Domain\Content\RouteRegistry;
use App\Domain\Publishing\SitePublicationService;
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\BlockStyles;
use App\Domain\Publishing\ThemeRenderer;
use App\Domain\Publishing\RenderValidationException;
use App\Domain\Theme\ThemeRepository;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use stdClass;

final class KernContentController extends Controller
{
    public const EMPTY_BODY = "<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->";

    public function types(): JsonResponse
    {
        Gate::authorize('kern.list-content');
        return response()->json(['types'=>ContentTypes::descriptors()]);
    }

    public function index(Request $request): JsonResponse
    {
        Gate::authorize('kern.list-content');
        $state=app(SitePublicationService::class)->liveState();
        $descriptors=ContentTypes::descriptors($state);
        $activeTypes=array_column(array_filter($descriptors,fn($d)=>$d['active']),'type');
        $input = $request->validate([
            'type'=>['sometimes','string','in:'.implode(',',array_column($descriptors,'type'))],
            'status'=>['sometimes','in:active,archived'],
            'publication'=>['sometimes','in:draft,live,changed'],
            'q'=>['sometimes','nullable','string','max:120'],
            'sort'=>['sometimes','in:updated_at,title,path'],
            'direction'=>['sometimes','in:asc,desc'],
            'page'=>['sometimes','integer','min:1','max:10000'],
            'per_page'=>['sometimes','integer','min:10','max:100'],
        ]);
        $query=DB::table('content_items as i')->join('content_revisions as r','i.draft_revision_id','=','r.id')
            ->select('i.*','r.title','r.path','r.fields','r.template_id');
        if (isset($input['type'])) $query->where('i.type',$input['type']);
        if (isset($input['status'])) $query->where('i.status',$input['status']);
        if (($input['publication']??null)==='draft') $query->whereNull('i.published_revision_id');
        if (($input['publication']??null)==='live') $query->whereColumn('i.draft_revision_id','i.published_revision_id');
        if (($input['publication']??null)==='changed') $query->whereNotNull('i.published_revision_id')->whereColumn('i.draft_revision_id','<>','i.published_revision_id');
        if (isset($input['q']) && trim($input['q'])!=='') {
            if (preg_match('/[\x00-\x1F\x7F]/',$input['q'])) throw ValidationException::withMessages(['q'=>'Invalid search text.']);
            // Treat LIKE wildcard characters literally; query values remain bound.
            $term='%'.strtr(trim($input['q']),['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
            $query->where(function ($where) use($term) {
                $where->whereRaw("r.title ILIKE ? ESCAPE '!'",[$term])
                    ->orWhereRaw("r.path ILIKE ? ESCAPE '!'",[$term])
                    ->orWhereRaw("EXISTS (SELECT 1 FROM jsonb_each_text(r.fields) AS field(key,value) WHERE field.value ILIKE ? ESCAPE '!')",[$term]);
            });
        }
        $sort=['updated_at'=>'i.updated_at','title'=>'r.title','path'=>'r.path'][$input['sort']??'path'];
        $direction=$input['direction']??'asc';
        $query->orderBy($sort,$direction)->orderBy('i.id',$direction);
        $total=(clone $query)->count();
        // Preserve Phase 2A unpaged entry point for its regression harness.
        // Studio must always request explicit page/per_page.
        $paged=isset($input['page'])||isset($input['per_page']);
        $page=(int)($input['page']??1); $perPage=$paged?(int)($input['per_page']??25):1000;
        $items=$query->offset(($page-1)*$perPage)->limit($perPage)->get()->map(fn ($row)=>[
            'id'=>$row->id,'type'=>$row->type,'title'=>$row->title,'path'=>$row->path,'locale'=>$row->locale,'status'=>$row->status,
            'draft_revision_id'=>$row->draft_revision_id,'published_revision_id'=>$row->published_revision_id,
            'updated_at'=>$row->updated_at,'fields'=>json_decode($row->fields),'template_id'=>$row->template_id,'capabilities'=>$this->capabilities($row,$row->path,$state,in_array($row->type,$activeTypes,true)),
        ])->all();
        return response()->json(['items'=>$items,'types'=>$descriptors,
            'pagination'=>['page'=>$page,'per_page'=>$perPage,'total'=>$total,'last_page'=>max(1,(int)ceil($total/$perPage))],
            'capabilities'=>['can_create'=>Gate::allows('kern.create-content'),'can_publish'=>Gate::allows('kern.publish-site'),'can_view_layouts'=>Gate::allows('kern.view-layouts'),'can_edit_layouts'=>Gate::allows('kern.edit-layouts'),'can_publish_layouts'=>Gate::allows('kern.publish-layouts')],'latest_publication'=>$state['latest_publication']]);
    }

    public function show(string $page): JsonResponse
    {
        $item=$this->item($page);
        Gate::authorize('kern.view-content',$item);
        return response()->json($this->resource($item));
    }

    public function create(Request $request, DocumentValidator $validator): JsonResponse
    {
        Gate::authorize('kern.create-content');
        $data=$this->validateDocument($request, $validator, true);
        return DB::transaction(function () use($data,$request): JsonResponse {
            RouteRegistry::lock();
            $state=app(SitePublicationService::class)->liveState();
            $data['fields']=ContentTypes::fields($data['type'],$data['fields'],$state);
            $data['template_id']=$data['template_id']??null;
            $this->validateBinding($data,$state);
            $id=(string)Str::uuid();
            DB::table('content_items')->insert([
                'id'=>$id,'slug'=>$this->slug($data['path']),'type'=>$data['type'],'locale'=>'en',
                'translation_group_id'=>$id,'status'=>'active','created_at'=>now(),'updated_at'=>now(),
            ]);
            RouteRegistry::reserve($id,$data['path'],null,null);
            $revision=$this->insertRevision($id,$request->user()->id,$data);
            DB::table('content_items')->where('id',$id)->update(['draft_revision_id'=>$revision]);
            return response()->json($this->resource($this->item($id)),201);
        });
    }

    public function save(Request $request, string $page, DocumentValidator $validator): JsonResponse
    {
        $item=$this->item($page);
        Gate::authorize('kern.edit-content',$item);
        abort_unless(in_array($item->type,ContentTypes::types(),true),403,'Inactive content type is read-only.');
        $data=$this->validateDocument($request,$validator,false,$item);
        return DB::transaction(function () use($page,$request,$data): JsonResponse {
            RouteRegistry::lock();
            $state=app(SitePublicationService::class)->liveState();
            $item=$this->item($page,true);
            Gate::authorize('kern.edit-content',$item);
            if ($item->draft_revision_id!==strtolower($data['base_revision_id'])) return $this->conflict($item);
            $previous=$this->revision($item,$item->draft_revision_id);
            if(!array_key_exists('template_id',$data)) $data['template_id']=$previous->template_id;
            $data['fields']=ContentTypes::fields($item->type,$data['fields'],$state);
            $this->validateBinding($data,$state);
            $published=$item->published_revision_id ? $this->revision($item,$item->published_revision_id)->path : null;
            // A system fallback is an ordinary editable page, not a mutable route.
            if (in_array($previous->path,['/','/404','/'.Fixture::SLUG],true) && $data['path']!==$previous->path) {
                throw ValidationException::withMessages(['path'=>'This fixture/system route is fixed.']);
            }
            RouteRegistry::reserve($page,$data['path'],$previous->path,$published);
            $revision=$this->insertRevision($page,$request->user()->id,$data);
            DB::table('content_items')->where('id',$page)->update([
                'draft_revision_id'=>$revision,'slug'=>$this->slug($data['path']),'updated_at'=>now(),
            ]);
            return response()->json($this->resource($this->item($page)),201);
        });
    }

    public function history(string $page): JsonResponse
    {
        $item=$this->item($page);
        Gate::authorize('kern.view-content',$item);
        $rows=DB::table('content_revisions')->where('item_id',$page)->orderByDesc('created_at')->orderByDesc('id')->limit(100)
            ->get(['id','title','path','contract_version','schema_version','created_at'])
            ->map(fn ($row)=>(array)$row)->all();
        return response()->json(['revisions'=>$rows]);
    }

    public function readRevision(string $page, string $revision): JsonResponse
    {
        $item=$this->item($page); Gate::authorize('kern.view-content',$item);
        $row=$this->revision($item,$revision);
        return response()->json($this->revisionResource($row));
    }

    public function archive(Request $request,string $page): JsonResponse
    {
        $item=$this->item($page); Gate::authorize('kern.archive-content',$item);
        $data=$request->validate(['base_revision_id'=>['required','uuid']]);
        return DB::transaction(function () use($page,$data): JsonResponse {
            RouteRegistry::lock(); $state=app(SitePublicationService::class)->liveState(); $item=$this->item($page,true);
            abort_unless(in_array($item->type,ContentTypes::types($state),true),403,'Inactive content type is read-only.');
            Gate::authorize('kern.archive-content',$item);
            if ($item->draft_revision_id!==strtolower($data['base_revision_id'])) return $this->conflict($item);
            $revision=$this->revision($item,$item->draft_revision_id);
            if (in_array($revision->path,['/','/404','/'.Fixture::SLUG],true)) throw ValidationException::withMessages(['status'=>'The homepage and 404 fallback cannot be archived.']);
            DB::table('content_items')->where('id',$page)->update(['status'=>'archived','updated_at'=>now()]);
            // Request editorial archive only. Publication explicitly removes it
            // from the new frozen snapshot, never silently changes live bytes.
            return response()->json($this->resource($this->item($page)));
        });
    }

    private function validateDocument(Request $request, DocumentValidator $validator, bool $create, ?stdClass $item=null): array
    {
        if ($create && ($request->input('body')===null || $request->input('body')==='')) $request->merge(['body'=>self::EMPTY_BODY]);
        $data=$request->validate([
            'type'=>$create?['required','string','in:'.implode(',',ContentTypes::types())]:['prohibited'],
            'title'=>['required','string','max:250'],'body'=>['required','string','max:131072'],
            'contract_version'=>['required','integer','in:1'],'path'=>['required','string','max:200'],
            'fields'=>['present','array'],'seo'=>['sometimes','array'],'template_id'=>['sometimes','nullable','string','regex:/^[a-z][a-z0-9-]{0,63}$/D'],
            'base_revision_id'=>$create?['prohibited']:['required','uuid'],
        ]);
        if (strlen($data['body'])>131072 || !mb_check_encoding($data['body'],'UTF-8')) throw ValidationException::withMessages(['body'=>'Body must be valid UTF-8 and at most 128 KiB.']);
        if (strlen($data['title'])>250 || preg_match('/[\x00-\x1F\x7F]/',$data['title'])) throw ValidationException::withMessages(['title'=>'Invalid title.']);
        $isFallback=($create && $data['path']==='/404') || ($item && $this->revision($item,$item->draft_revision_id)->path==='/404');
        $data['path']=RouteRegistry::validatePath($data['path'],'path',(bool)$isFallback);
        $data['type']=$data['type']??$item->type;
        if (in_array($data['path'],['/','/404'],true) && $data['type']!=='page') throw ValidationException::withMessages(['path'=>'The homepage and fallback must be pages.']);
        $data['fields']=ContentTypes::fields($data['type'],$data['fields']);
        $data['seo']=ContentTypes::seo(array_filter($data['seo']??[],fn ($v)=>$v!==null && $v!==''));
        if ($data['path']==='/404' && (isset($data['seo']['canonical_path']) || ($data['seo']['noindex']??true)===false)) {
            throw ValidationException::withMessages(['seo'=>'The fallback must be noindex and cannot specify a canonical.']);
        }
        if ($data['path']==='/404') $data['seo']['noindex']=true;
        if (BlockStyles::containsHeadingDesign($data['body'])&&!app(ThemeRepository::class)->installed()) throw ValidationException::withMessages(['body'=>'Heading presentation requires an approved installed theme.']);
        if (BlockStyles::containsParagraphDesign($data['body'])&&!app(ThemeRepository::class)->installed()) throw ValidationException::withMessages(['body'=>'Paragraph presentation requires an approved installed theme.']);
        $validator->validate($data['body']);
        return $data;
    }

    private function allowedTemplates(string $type,string $path,array $state): array
    {
        $repo=app(ThemeRepository::class);
        if(!$repo->installed()) return [];
        $package=$repo->package($state['theme_version']??ThemeRepository::BASE_VERSION);
        $renderer=new ThemeRenderer(app(BlockRenderer::class)); $ids=[];
        foreach($package['manifest']['templates'] as $entry) {
            try {$renderer->select($package,['path'=>$path,'type'=>$type,'template_id'=>$entry['id']]); $ids[]=$entry['id'];}
            catch(RenderValidationException) {}
        }
        return $ids;
    }

    private function validateBinding(array $data,array $state): void
    {
        if ($data['template_id']===null) return;
        $themes=app(ThemeRepository::class);
        if (!$themes->installed()) throw ValidationException::withMessages(['template_id'=>'No approved theme is installed.']);
        $package=$themes->package($state['theme_version']??ThemeRepository::BASE_VERSION);
        try { (new ThemeRenderer(app(BlockRenderer::class)))->select($package,['path'=>$data['path'],'type'=>$data['type'],'template_id'=>$data['template_id']]); }
        catch(RenderValidationException $e){throw ValidationException::withMessages(['template_id'=>$e->getMessage()]);}
    }

    private function insertRevision(string $id,int $author,array $data): string
    {
        $revision=(string)Str::uuid();
        DB::table('content_revisions')->insert([
            'id'=>$revision,'item_id'=>$id,'author_id'=>$author,'title'=>$data['title'],'body'=>$data['body'],
            'contract_version'=>1,'path'=>$data['path'],'fields'=>json_encode((object)$data['fields'],JSON_THROW_ON_ERROR),
            'seo'=>json_encode((object)$data['seo'],JSON_THROW_ON_ERROR),'schema_version'=>1,'template_id'=>$data['template_id']??null,
        ]);
        return $revision;
    }

    private function resource(stdClass $item): array
    {
        $state=app(SitePublicationService::class)->liveState();
        $draft=$this->revision($item,$item->draft_revision_id);
        return [
            'id'=>$item->id,'title'=>$draft->title,'slug'=>$item->slug,'path'=>$draft->path,'type'=>$item->type,
            'locale'=>$item->locale,'status'=>$item->status,'schema_version'=>(int)$draft->schema_version,
            'fields'=>json_decode($draft->fields),'seo'=>json_decode($draft->seo),'template_id'=>$draft->template_id,
            'allowed_template_ids'=>$this->allowedTemplates($item->type,$draft->path,$state),
            'draft'=>$this->revisionResource($draft),
            'published_revision_id'=>$state['is_site']?($state['published_revisions'][$item->id]??null):$item->published_revision_id,'capabilities'=>$this->capabilities($item,$draft->path,$state),
            'latest_publication'=>$state['latest_publication'],
        ];
    }

    private function revisionResource(stdClass $revision): array
    {
        return ['id'=>$revision->id,'title'=>$revision->title,'path'=>$revision->path,'body'=>$revision->body,
            'fields'=>json_decode($revision->fields),'seo'=>json_decode($revision->seo),'template_id'=>$revision->template_id,
            'contract_version'=>(int)$revision->contract_version,'schema_version'=>(int)$revision->schema_version];
    }

    private function item(string $id,bool $lock=false): stdClass
    {
        $query=DB::table('content_items')->where('id',strtolower($id));
        $item=($lock?$query->lockForUpdate():$query)->first();
        abort_if($item===null,404);
        return $item;
    }

    private function revision(stdClass $item,string $revision): stdClass
    {
        $record=DB::table('content_revisions')->where('id',$revision)->where('item_id',$item->id)->first();
        abort_if($record===null,404);
        return $record;
    }

    private function conflict(stdClass $item): JsonResponse
    {
        return response()->json(['message'=>'A newer draft has been saved. Reopen it before saving again.','latest_revision_id'=>$item->draft_revision_id],409);
    }

    private function slug(string $path): string { return $path==='/'?'home':basename($path); }

    private function capabilities(stdClass $item, ?string $path=null,?array $state=null,?bool $active=null): array
    {
        $active??=in_array($item->type,ContentTypes::types($state),true);
        return ['can_edit'=>$active&&Gate::allows('kern.edit-content',$item),'can_publish'=>$active&&Gate::allows('kern.publish-content',$item),
            'can_publish_archive'=>$active&&$item->status==='archived'&&$item->published_revision_id!==null&&Gate::allows('kern.publish-site'),
            'can_archive'=>$active&&!in_array($path,['/','/404','/'.Fixture::SLUG],true) && Gate::allows('kern.archive-content',$item)];
    }
}
