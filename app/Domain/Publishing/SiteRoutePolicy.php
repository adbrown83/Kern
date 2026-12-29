<?php

declare(strict_types=1);

namespace App\Domain\Publishing;

/**
 * Phase 2A route contract. Reject ambiguous input; do not silently normalize.
 * The publisher sees an authorized frozen snapshot, not Host or a request URL.
 */
final class SiteRoutePolicy
{
    private const RESERVED_PREFIXES = [
        'admin', 'api', 'login', 'logout', 'assets', 'fixtures', 'media',
        'forms', 'search', 'health', 'storage', 'vendor', 'releases', 'build', 'up', '404',
    ];

    public static function path(string $path, bool $fallback = false): string
    {
        if ($path === '/') {
            return $path;
        }
        if ($fallback && $path === '/404') {
            return $path;
        }
        if (strlen($path) > 200
            || !preg_match('~\A/(?:[a-z0-9]+(?:-[a-z0-9]+)*)(?:/[a-z0-9]+(?:-[a-z0-9]+)*){0,7}\z~D', $path)) {
            throw new RenderValidationException('invalid_route', 'Route must be a normalized lower-case site path.');
        }
        if (in_array(explode('/', $path)[1], self::RESERVED_PREFIXES, true)) {
            throw new RenderValidationException('reserved_route', 'Route uses a reserved system or asset path.');
        }
        return $path;
    }

    public static function origin(string $origin): string
    {
        // Administrator/deployment configuration only. Never infer from Host.
        // Phase 2A accepts HTTPS DNS names and an optional explicit port.
        if (strlen($origin) > 260
            || !preg_match('~\Ahttps://([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)(?::([0-9]{1,5}))?\z~D', $origin, $parts)
            || (isset($parts[2]) && ((int) $parts[2] < 1 || (int) $parts[2] > 65535))) {
            throw new RenderValidationException('invalid_origin', 'Site origin must be the configured HTTPS origin without a path, query, fragment or credentials.');
        }
        return $origin;
    }

    public static function identifier(string $identifier): string
    {
        if (!preg_match('/\A[a-zA-Z0-9_-]{1,80}\z/D', $identifier)) {
            throw new RenderValidationException('invalid_snapshot', 'Invalid content or revision identifier.');
        }
        return $identifier;
    }

    public static function text(string $text, int $max, bool $allowEmpty = false): string
    {
        if ((!$allowEmpty && trim($text) === '') || strlen($text) > $max
            || !preg_match('//u', $text) || preg_match('/[\x00-\x1F\x7F]/', $text)) {
            throw new RenderValidationException('invalid_metadata', 'Invalid site, navigation or SEO text.');
        }
        return $text;
    }

    public static function artifact(string $path): string
    {
        self::path($path, true);
        return match ($path) {
            '/' => 'index.html',
            '/404' => '404.html',
            default => ltrim($path, '/').'/index.html',
        };
    }
}
