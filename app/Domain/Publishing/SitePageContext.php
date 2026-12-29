<?php

declare(strict_types=1);

namespace App\Domain\Publishing;

/**
 * Trusted server-derived shell values. Validate paths independently so even
 * an accidental direct call to the document renderer cannot emit unsafe URLs.
 */
final readonly class SitePageContext
{
    public function __construct(
        public string $origin,
        public string $siteTitle,
        public string $path,
        public string $locale,
        public ?string $canonicalPath,
        public ?string $description,
        public bool $noindex,
        public array $navigation,
    ) {
        SiteRoutePolicy::origin($origin);
        SiteRoutePolicy::path($path, true);
        SiteRoutePolicy::text($siteTitle, 250);
        if (!preg_match('/\A[a-z]{2,3}(?:-[A-Z]{2})?\z/D', $locale)) {
            throw new RenderValidationException('invalid_locale', 'Unsupported locale.');
        }
        if ($canonicalPath !== null) {
            SiteRoutePolicy::path($canonicalPath);
        }
        if ($path === '/404' && ($canonicalPath !== null || !$noindex)) {
            throw new RenderValidationException('invalid_fallback', 'The fallback page must not be indexed.');
        }
        if ($description !== null) {
            SiteRoutePolicy::text($description, 500, true);
        }
        foreach ($navigation as $entry) {
            if (!is_array($entry) || !is_string($entry['label'] ?? null) || !is_string($entry['path'] ?? null)) {
                throw new RenderValidationException('invalid_navigation', 'Malformed navigation entry.');
            }
            SiteRoutePolicy::text($entry['label'], 200);
            SiteRoutePolicy::path($entry['path']);
        }
    }
}
