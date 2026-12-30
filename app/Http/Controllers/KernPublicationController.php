<?php

namespace App\Http\Controllers;

use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\BlockStyles;
use App\Domain\Publishing\PublicationService;
use App\Domain\Publishing\RenderValidationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

final class KernPublicationController extends Controller
{
    public function __construct(private readonly PublicationService $publication, private readonly KernPageController $pages) {}

    public function preview(string $page, string $revision): Response
    {
        $item = $this->pages->item($page);
        Gate::authorize('kern.view-page', $item);
        try {
            $html = $this->publication->preview($page, $revision);
        } catch (RenderValidationException $e) {
            abort(422, 'This revision cannot be rendered safely.');
        }
        return response($html, 200, [
            'Content-Type' => 'text/html; charset=UTF-8',
            'Content-Security-Policy' => "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function publish(Request $request, string $page): JsonResponse
    {
        $item = $this->pages->item($page);
        Gate::authorize('kern.publish-page', $item);
        $input = $request->validate(['revision_id' => ['required', 'uuid'], 'request_id' => ['required', 'uuid']]);
        $state = $this->publication->publish($page, strtolower($input['revision_id']), strtolower($input['request_id']));
        return response()->json($state, match ($state['status']) {
            'published' => 200,
            'pending' => 202,
            default => 422,
        });
    }

    public function status(string $page, string $requestId): JsonResponse
    {
        $item = $this->pages->item($page);
        Gate::authorize('kern.view-page', $item);
        return response()->json($this->publication->status($page, strtolower($requestId)));
    }

    /** Content-addressed, approved core CSS only; never a raw file path. */
    public function galleryStylesheet(string $hash): Response
    {
        $style=BlockStyles::gallery();
        abort_unless(hash_equals($style['sha256'],$hash),404);
        return response($style['bytes'],200,[
            'Content-Type'=>'text/css; charset=UTF-8',
            'Cache-Control'=>'public, max-age=31536000, immutable',
            'X-Content-Type-Options'=>'nosniff',
        ]);
    }

    /** Same authenticated, content-addressed approved version as public artifacts. */
    public function headingDesignStylesheet(string $hash): Response
    {
        $style=BlockStyles::headingDesign();
        abort_unless(hash_equals($style['sha256'],$hash),404);
        return response($style['bytes'],200,[
            'Content-Type'=>'text/css; charset=UTF-8',
            'Cache-Control'=>'public, max-age=31536000, immutable',
            'X-Content-Type-Options'=>'nosniff',
        ]);
    }

    /** Same authenticated, content-addressed approved version as public artifacts. */
    public function paragraphDesignStylesheet(string $hash): Response
    {
        $style=BlockStyles::paragraphDesign();
        abort_unless(hash_equals($style['sha256'],$hash),404);
        return response($style['bytes'],200,[
            'Content-Type'=>'text/css; charset=UTF-8',
            'Cache-Control'=>'public, max-age=31536000, immutable',
            'X-Content-Type-Options'=>'nosniff',
        ]);
    }

    public function theme(string $hash): Response
    {
        $css = $this->publication->themeCss();
        if (BlockRenderer::stylesheetPath($css)!=='/assets/theme-'.$hash.'.css') {
            $css=app(\App\Domain\Publishing\SitePublicationService::class)->approvedStylesheet($hash);
            abort_if($css===null,404);
        }
        return response($css, 200, [
            'Content-Type' => 'text/css; charset=UTF-8',
            'Cache-Control' => 'public, max-age=31536000, immutable',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
