<?php

namespace App\Http\Controllers;

use App\Domain\Theme\LayoutService;
use App\Domain\Publishing\SitePublicationService;
use App\Domain\Publishing\RenderValidationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

final class KernLayoutController extends Controller
{
    public function __construct(private readonly LayoutService $layouts) {}

    public function theme(Request $request): JsonResponse
    {
        $input=$request->validate(['theme_version'=>['sometimes','string','max:64']]);
        return response()->json($this->layouts->inspectTheme($input['theme_version']??null));
    }

    public function index(Request $request): JsonResponse
    {
        Gate::authorize('kern.view-layouts');
        $input=$request->validate(['theme_version'=>['sometimes','string','max:64']]);
        return response()->json($this->layouts->list($input['theme_version']??null));
    }

    public function show(Request $request,string $kind,string $id): JsonResponse
    {
        Gate::authorize('kern.view-layouts');
        $input=$request->validate(['theme_version'=>['sometimes','string','max:64']]);
        return response()->json($this->layouts->show($kind,$id,$input['theme_version']??null));
    }

    public function history(string $kind,string $id): JsonResponse
    {
        return response()->json($this->layouts->history($kind,$id));
    }

    public function save(Request $request,string $kind,string $id): JsonResponse
    {
        Gate::authorize('kern.edit-layouts');
        $input=$request->validate(['base_revision_id'=>['present','nullable','uuid'],'theme_version'=>['required','string','max:64'],
            'body'=>['required','string','max:131072'],'contract_version'=>['required','integer','in:1']]);
        return response()->json($this->layouts->save($kind,$id,$input['theme_version'],$input['base_revision_id']?strtolower($input['base_revision_id']):null,
            $input['body'],$request->user()->id),201);
    }

    public function reset(Request $request,string $kind,string $id): JsonResponse
    {
        Gate::authorize('kern.edit-layouts');
        $input=$request->validate(['base_revision_id'=>['present','nullable','uuid'],'theme_version'=>['required','string','max:64']]);
        return response()->json($this->layouts->save($kind,$id,$input['theme_version'],$input['base_revision_id']?strtolower($input['base_revision_id']):null,
            null,$request->user()->id,true),201);
    }

    public function preview(Request $request,string $kind,string $id,string $revision): Response
    {
        Gate::authorize('kern.view-layouts');
        $input=$request->validate(['content_id'=>['sometimes','uuid'],'theme_version'=>['sometimes','string','max:64']]);
        try { $html=app(SitePublicationService::class)->previewLayout($kind,$id,$revision,$input['content_id']??null,$input['theme_version']??null); }
        catch(RenderValidationException){abort(422,'Layout cannot be safely previewed.');}
        return response($html,200,[
            'Content-Type'=>'text/html; charset=UTF-8',
            'Content-Security-Policy'=>"default-src 'none'; img-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
            'X-Content-Type-Options'=>'nosniff',
        ]);
    }
}
