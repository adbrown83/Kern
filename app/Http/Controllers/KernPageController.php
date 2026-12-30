<?php

namespace App\Http\Controllers;

use App\Domain\Content\DocumentValidator;
use App\Domain\Content\Fixture;
use App\Domain\Content\RouteRegistry;
use App\Domain\Publishing\PublicationService;
use App\Domain\Publishing\BlockStyles;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use stdClass;

final class KernPageController extends Controller
{
    public function show(string $page): JsonResponse
    {
        $item = $this->item($page);
        Gate::authorize('kern.view-page', $item);

        return response()->json($this->resource($item));
    }

    public function save(Request $request, string $page, DocumentValidator $validator): JsonResponse
    {
        $item = $this->item($page);
        Gate::authorize('kern.edit-page', $item);

        $data = $request->validate([
            'title' => ['required', 'string', 'max:250'],
            'body' => ['required', 'string', 'max:131072'],
            'contract_version' => ['required', 'integer', 'in:1'],
            'base_revision_id' => ['required', 'uuid'],
        ]);
        if (strlen($data['body']) > 131072 || ! mb_check_encoding($data['body'], 'UTF-8')) {
            throw ValidationException::withMessages(['body' => 'The canonical body must be valid UTF-8 and at most 128 KiB.']);
        }
        if (strlen($data['title']) > 250 || preg_match('/[\x00-\x1F\x7F]/', $data['title'])) {
            throw ValidationException::withMessages(['title' => 'Title must be at most 250 UTF-8 bytes and contain no control characters.']);
        }
        if (BlockStyles::containsHeadingDesign($data['body'])) throw ValidationException::withMessages(['body'=>'Heading presentation is supported only in the themed content editor.']);
        if (BlockStyles::containsParagraphDesign($data['body'])) throw ValidationException::withMessages(['body'=>'Paragraph presentation is supported only in the themed content editor.']);
        $validator->validate($data['body']);

        return DB::transaction(function () use ($page, $request, $data): JsonResponse {
            RouteRegistry::lock();
            $item = DB::table('content_items')->where('id', $page)->lockForUpdate()->first();
            abort_if($item === null, 404);
            Gate::authorize('kern.edit-page', $item);

            if ($item->draft_revision_id !== strtolower($data['base_revision_id'])) {
                return response()->json([
                    'message' => 'A newer draft has been saved. Reopen it before saving again.',
                    'latest_revision_id' => $item->draft_revision_id,
                ], 409);
            }

            $revisionId = (string) Str::uuid();
            DB::table('content_revisions')->insert([
                'id' => $revisionId,
                'item_id' => $page,
                'author_id' => $request->user()->id,
                'title' => $data['title'],
                'body' => $data['body'],
                'contract_version' => (int) $data['contract_version'],
                'path'=>'/'.Fixture::SLUG,
            ]);
            DB::table('content_items')->where('id', $page)->update([
                'draft_revision_id' => $revisionId,
                'updated_at' => now(),
            ]);
            $item->draft_revision_id = $revisionId;

            return response()->json($this->resource($item), 201);
        });
    }

    public function item(string $page): stdClass
    {
        $item = DB::table('content_items')->where('id', $page)->first();
        abort_if($item === null, 404);

        return $item;
    }

    private function resource(stdClass $item): array
    {
        $draft = DB::table('content_revisions')
            ->where('item_id', $item->id)
            ->where('id', $item->draft_revision_id)
            ->first();
        abort_if($draft === null, 500, 'Draft revision unavailable.');

        $publication = app(PublicationService::class)->snapshot($item->id);

        return [
            'id' => $item->id,
            'title' => $draft->title,
            'slug' => $item->slug,
            'draft' => [
                'id' => $draft->id,
                'body' => $draft->body,
                'contract_version' => (int) $draft->contract_version,
            ],
            'published_revision_id' => $publication['published_revision_id'],
            'capabilities' => [
                'can_edit' => Gate::allows('kern.edit-page', $item),
                'can_publish' => Gate::allows('kern.publish-page', $item),
            ],
            'latest_publication' => $publication['latest_publication'],
        ];
    }
}
