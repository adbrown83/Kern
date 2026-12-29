<?php

namespace App\Http\Controllers;

use App\Domain\Publishing\RenderValidationException;
use App\Domain\Publishing\SitePublicationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

final class KernSitePublicationController extends Controller
{
    public function __construct(private readonly SitePublicationService $site) {}

    public function publish(Request $request): JsonResponse
    {
        Gate::authorize('kern.publish-site');
        $data=$request->validate([
            'request_id'=>['required','uuid'],
            'selection'=>['present','array','list','max:100'],
            'selection.*'=>['array:id,revision_id'],
            'selection.*.id'=>['required','uuid'],
            'selection.*.revision_id'=>['required','uuid'],
            'archive_ids'=>['sometimes','array','list','max:100'],
            'archive_ids.*'=>['required','uuid'],
            'theme_version'=>['sometimes','nullable','string','max:64'],
            'layout_selection'=>['sometimes','array','list','max:60'],
            'layout_selection.*'=>['array:kind,id,revision_id'],
            'layout_selection.*.kind'=>['required','in:template,part'],
            'layout_selection.*.id'=>['required','string','regex:/^[a-z][a-z0-9-]{0,63}$/D'],
            'layout_selection.*.revision_id'=>['required','uuid'],
        ]);
        return $this->result($this->site->publish(strtolower($data['request_id']),$data['selection'],$data['archive_ids']??[],$request->user()->id,$data['layout_selection']??[],$data['theme_version']??null));
    }

    public function rollback(Request $request): JsonResponse
    {
        Gate::authorize('kern.publish-site');
        $data=$request->validate(['request_id'=>['required','uuid'],'release_id'=>['required','string','regex:/^[a-f0-9]{64}$/D']]);
        return $this->result($this->site->rollback(strtolower($data['request_id']),$data['release_id'],$request->user()->id));
    }

    public function latest(): JsonResponse
    {
        Gate::authorize('kern.list-content');
        $latest=$this->site->latest();
        // Symfony JsonResponse turns top-level null into {} by default.
        // Absence of a release is a known null, not an unknown/error state.
        return $latest===null?JsonResponse::fromJsonString('null'):response()->json($latest);
    }

    public function status(string $requestId): JsonResponse
    {
        Gate::authorize('kern.list-content');
        return response()->json($this->site->status(strtolower($requestId)));
    }

    public function preview(Request $request,string $page,string $revision): Response
    {
        $item=DB::table('content_items')->where('id',$page)->first();
        abort_if($item===null,404); Gate::authorize('kern.view-content',$item);
        $input=$request->validate(['theme_version'=>['sometimes','string','max:64']]);
        try { $html=$this->site->preview($page,$revision,$input['theme_version']??null); }
        catch (RenderValidationException) { abort(422,'This revision cannot be rendered safely.'); }
        return response($html,200,[
            'Content-Type'=>'text/html; charset=UTF-8',
            'Content-Security-Policy'=>"default-src 'none'; img-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
            'X-Content-Type-Options'=>'nosniff',
        ]);
    }

    public function context(Request $request,string $page): JsonResponse
    {
        $item=DB::table('content_items')->where('id',$page)->first();
        abort_if(!$item,404); Gate::authorize('kern.view-content',$item);
        $data=$request->validate(['revision_id'=>['required','uuid']]);
        try { return response()->json($this->site->editorContext($page,strtolower($data['revision_id']))); }
        catch(RenderValidationException $e){throw \Illuminate\Validation\ValidationException::withMessages(['context'=>$e->getMessage()]);}
    }

    private function result(array $state): JsonResponse
    {
        return response()->json($state,match($state['status']) {'published'=>200,'pending'=>202,default=>422});
    }
}
