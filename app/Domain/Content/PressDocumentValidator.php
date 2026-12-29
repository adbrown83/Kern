<?php

namespace App\Domain\Content;

use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
use Illuminate\Validation\ValidationException;

final class PressDocumentValidator implements DocumentValidator
{
    public function validate(string $body): void
    {
        // The same renderer validates saved markup and renders preview/publication.
        // Missing configuration or runtime is a failing dependency, never acceptance.
        try {
            app(BlockRenderer::class)->render($body, app(\App\Domain\Media\MediaRepository::class)->mapForBodies([$body]));
        } catch (RenderValidationException $e) {
            throw ValidationException::withMessages(['body' => $e->getMessage()]);
        }
    }
}
