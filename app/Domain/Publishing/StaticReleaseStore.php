<?php
declare(strict_types=1);

namespace App\Domain\Publishing;

/**
 * Local POSIX origin publication spike, one site, one page, one approved PNG.
 *
 * Only the app may write the configured site release root. Public document
 * root must be <siteReleaseRoot>/current, never its parent or releases tree.
 * This filesystem-only model intentionally has no DB, queue, CDN, or network
 * access. Authorized caller supplies immutable revision/asset/theme snapshot.
 * The current symlink/manifest, not request status or a DB guess, is authoritative.
 */
final class StaticReleaseStore
{
    private string $root;

    public function __construct(string $siteReleaseRoot, private readonly BlockRenderer $renderer)
    {
        $this->root = rtrim($siteReleaseRoot, '/');
        if ($this->root === '' || $this->root[0] !== '/') {
            throw new \InvalidArgumentException('Site release root must be a dedicated absolute directory.');
        }
        $this->directory($this->root);
        foreach (['requests', 'releases', 'staging'] as $name) {
            $this->directory($this->root.'/'.$name);
        }
    }

    /**
     * @param array<string,array{id?: int|null,width?: int,height?: int}> $approvedMediaMap
     * @param array<string,string> $mediaBytesByPath immutable bytes; caller owns asset read/authorization
     */
    public function publish(
        string $requestId,
        string $revisionId,
        string $title,
        string $canonicalBody,
        array $approvedMediaMap,
        array $mediaBytesByPath,
        string $trustedThemeCss,
    ): array {
        $prepared = $this->prepare($requestId, $revisionId, $title, $canonicalBody, $approvedMediaMap, $mediaBytesByPath, $trustedThemeCss);
        return $prepared['status'] === 'prepared'
            ? $this->activate($requestId, $prepared['release_id'])
            : $prepared;
    }

    /**
     * Register immutable request under a site lock, build outside the lock.
     * Returns existing state for repeated request IDs. Split for deterministic
     * stale-job tests, but production Phase 1 calls publish() synchronously.
     */
    public function prepare(
        string $requestId,
        string $revisionId,
        string $title,
        string $canonicalBody,
        array $approvedMediaMap,
        array $mediaBytesByPath,
        string $trustedThemeCss,
    ): array {
        $this->assertId($requestId);
        $this->assertId($revisionId);
        ksort($approvedMediaMap, SORT_STRING);
        foreach ($approvedMediaMap as &$record) {
            if (is_array($record)) {
                ksort($record, SORT_STRING);
            }
        }
        unset($record);
        ksort($mediaBytesByPath, SORT_STRING);
        $assetHashes = [];
        foreach ($mediaBytesByPath as $path => $bytes) {
            if (!is_string($bytes)) {
                throw new \InvalidArgumentException('Asset source must contain immutable bytes.');
            }
            $assetHashes[$path] = hash('sha256', $bytes);
        }
        $fingerprint = hash('sha256', $this->json([
            'title' => $title,
            'canonical_sha256' => hash('sha256', $canonicalBody),
            'theme_sha256' => hash('sha256', $trustedThemeCss),
            'media' => $approvedMediaMap,
            'asset_sha256' => $assetHashes,
            'contract_version' => 1,
        ]));
        $releaseId = hash('sha256', $this->json([
            'request_id' => $requestId,
            'revision_id' => $revisionId,
            'fingerprint' => $fingerprint,
        ]));

        $registration = $this->locked(function () use ($requestId, $revisionId, $fingerprint, $releaseId): array {
            $existing = $this->readRequest($requestId);
            if ($existing !== null) {
                if ($existing['revision_id'] !== $revisionId || $existing['fingerprint'] !== $fingerprint) {
                    throw new \InvalidArgumentException('Request ID already belongs to another immutable snapshot.');
                }
                return ['new' => false, 'state' => $this->resolvedStatus($existing)];
            }
            $state = [
                'request_id' => $requestId,
                'revision_id' => $revisionId,
                'fingerprint' => $fingerprint,
                'release_id' => $releaseId,
                'status' => 'building',
            ];
            // Write request metadata first, then latest pointer. On an I/O
            // error before latest is durable, no build can activate. An
            // operator can submit a new request; don't guess success.
            $this->writeRequest($state);
            $this->atomicJson($this->root.'/latest.json', ['request_id' => $requestId]);
            return ['new' => true, 'state' => $state];
        });
        if (!$registration['new']) {
            return $registration['state'];
        }

        $stage = $this->root.'/staging/'.bin2hex(random_bytes(16));
        try {
            // Validate before writing public bytes. This is the identical
            // render() called on edit validation and authorized preview.
            $document = $this->renderer->renderDocument($title, $canonicalBody, $approvedMediaMap, $trustedThemeCss);
            $fragment = $document['fragment'];
            $this->validateAssets($approvedMediaMap, $mediaBytesByPath);
            $this->directory($stage);
            $this->directory($stage.'/public');
            $this->directory($stage.'/public/assets');

            $cssPath = $document['stylesheet_path'];
            $assetHashes[$cssPath] = hash('sha256', $trustedThemeCss);
            $this->writeBytes($stage.'/public'.$cssPath, $trustedThemeCss);
            foreach ($mediaBytesByPath as $path => $bytes) {
                $this->directory(dirname($stage.'/public'.$path));
                $this->writeBytes($stage.'/public'.$path, $bytes);
            }
            $page = $document['html'];
            $this->writeBytes($stage.'/public/index.html', $page);
            ksort($assetHashes, SORT_STRING);
            $manifest = [
                'release_id' => $releaseId,
                'request_id' => $requestId,
                'revision_id' => $revisionId,
                'fingerprint' => $fingerprint,
                'contract_version' => 1,
                'routes' => ['/' => 'index.html'],
                'html_sha256' => hash('sha256', $page),
                'fragment_sha256' => hash('sha256', $fragment),
                'asset_sha256' => $assetHashes,
            ];
            $this->writeBytes($stage.'/manifest.json', $this->json($manifest));
            $this->verifyArtifacts($stage, $manifest);

            // Promotion to an immutable completed release is serialized with
            // request preparation; only activation selects it for visibility.
            return $this->locked(function () use ($requestId, $releaseId, $stage): array {
                $state = $this->requireRequest($requestId);
                if ($this->latestRequestId() !== $requestId) {
                    $state['status'] = 'stale';
                    $this->writeRequest($state);
                    $this->removeStage($stage);
                    return $state;
                }
                if (is_dir($this->releasePath($releaseId))) {
                    throw new \RuntimeException('Unexpected release collision.');
                }
                if (!rename($stage, $this->releasePath($releaseId))) {
                    throw new \RuntimeException('Could not finalize staged release.');
                }
                $state['status'] = 'prepared';
                $this->writeRequest($state);
                return $state;
            });
        } catch (\Throwable $failure) {
            $this->removeStage($stage);
            return $this->recordFailure($requestId, $failure);
        }
    }

    /**
     * Compare latest ID and artifacts under the same site lock, then atomically
     * rename a symlink on the local filesystem. No request may force activation
     * of an unrelated release, or revert a later request.
     */
    public function activate(string $requestId, string $releaseId): array
    {
        $this->assertId($requestId);
        $this->assertReleaseId($releaseId);
        try {
            return $this->locked(function () use ($requestId, $releaseId): array {
                $state = $this->requireRequest($requestId);
                if ($state['release_id'] !== $releaseId) {
                    throw new \InvalidArgumentException('Release does not belong to requested publication.');
                }
                $resolved = $this->resolvedStatus($state);
                if ($resolved['status'] !== 'prepared') {
                    return $resolved;
                }
                if ($this->latestRequestId() !== $requestId) {
                    $state['status'] = 'stale';
                    $this->writeRequest($state);
                    return $state;
                }
                $release = $this->releasePath($releaseId);
                $manifest = $this->readJson($release.'/manifest.json');
                if (($manifest['release_id'] ?? null) !== $releaseId
                    || ($manifest['request_id'] ?? null) !== $requestId
                    || ($manifest['revision_id'] ?? null) !== $state['revision_id']
                    || ($manifest['fingerprint'] ?? null) !== $state['fingerprint']) {
                    throw new \RuntimeException('Release manifest does not match requested publication.');
                }
                $this->verifyArtifacts($release, $manifest);

                $pending = $this->root.'/.next-'.bin2hex(random_bytes(16));
                if (!symlink('releases/'.$releaseId.'/public', $pending)) {
                    throw new \RuntimeException('Could not prepare release symlink.');
                }
                if (!rename($pending, $this->root.'/current')) {
                    if (is_link($pending)) {
                        unlink($pending);
                    }
                    throw new \RuntimeException('Could not activate release atomically.');
                }
                clearstatcache(true, $this->root.'/current');
                // The symlink is authoritative. If this metadata write fails
                // after rename, a subsequent status() reconciles actual origin.
                $state['status'] = 'active';
                $this->writeRequest($state);
                return $state;
            });
        } catch (\InvalidArgumentException $badRequest) {
            throw $badRequest;
        } catch (\Throwable $failure) {
            return $this->recordFailure($requestId, $failure);
        }
    }

    /** Authoritative active origin manifest, independent of a database. */
    public function active(): ?array
    {
        clearstatcache(true, $this->root.'/current');
        if (!is_link($this->root.'/current')) {
            if (file_exists($this->root.'/current')) {
                throw new \RuntimeException('Unexpected current document root.');
            }
            return null;
        }
        $target = readlink($this->root.'/current');
        if (!is_string($target) || !preg_match('~\Areleases/([a-f0-9]{64})/public\z~D', $target, $pieces)) {
            throw new \RuntimeException('Unexpected active release pointer.');
        }
        $manifest = $this->readJson($this->releasePath($pieces[1]).'/manifest.json');
        if (($manifest['release_id'] ?? null) !== $pieces[1]) {
            throw new \RuntimeException('Active manifest mismatch.');
        }
        return $manifest;
    }

    public function status(string $requestId): array
    {
        $this->assertId($requestId);
        return $this->locked(fn () => $this->resolvedStatus($this->requireRequest($requestId)));
    }

    public function latest(): ?array
    {
        return $this->locked(function (): ?array {
            $requestId = $this->latestRequestId();
            return $requestId === null ? null : $this->resolvedStatus($this->requireRequest($requestId));
        });
    }

    private function resolvedStatus(array $state): array
    {
        $active = $this->active();
        if ($active !== null && $active['request_id'] === $state['request_id'] && $active['release_id'] === $state['release_id']) {
            $state['status'] = 'active';
            unset($state['error_reason']);
        } elseif ($state['status'] === 'active') {
            // A later successfully activated release replaced this one.
            $state['status'] = 'superseded';
        } elseif (in_array($state['status'], ['prepared', 'building'], true)
            && $this->latestRequestId() !== $state['request_id']) {
            $state['status'] = 'stale';
        }
        return $state;
    }

    private function recordFailure(string $requestId, \Throwable $failure): array
    {
        return $this->locked(function () use ($requestId, $failure): array {
            $state = $this->requireRequest($requestId);
            $resolved = $this->resolvedStatus($state);
            if ($resolved['status'] === 'active' || $resolved['status'] === 'superseded') {
                // Do not claim failure if origin activation already succeeded.
                return $resolved;
            }
            $state['status'] = $this->latestRequestId() === $requestId ? 'failed' : 'stale';
            // No request content, filesystem paths, or raw exception detail
            // are exposed through a publication status response.
            $state['error_reason'] = $failure instanceof RenderValidationException
                ? $failure->reason : 'build_or_activation_failure';
            $this->writeRequest($state);
            return $state;
        });
    }

    private function validateAssets(array $media, array $bytesByPath): void
    {
        if (count($media) !== 1 || array_keys($media) !== array_keys($bytesByPath)) {
            throw new RenderValidationException('invalid_assets', 'Spike requires one approved immutable PNG.');
        }
        foreach ($media as $path => $record) {
            if (!is_string($path) || !preg_match('~\A/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.png\z~D', $path)) {
                throw new RenderValidationException('unsafe_media_url', 'Invalid asset path.');
            }
            $bytes = $bytesByPath[$path];
            if (strlen($bytes) > 2097152 || !str_starts_with($bytes, "\x89PNG\r\n\x1a\n")) {
                throw new RenderValidationException('invalid_asset_bytes', 'Asset is not an approved PNG.');
            }
            $info = @getimagesizefromstring($bytes);
            if ($info === false || $info[2] !== IMAGETYPE_PNG || $info[0] > 4096 || $info[1] > 4096
                || ($record['width'] ?? null) !== $info[0] || ($record['height'] ?? null) !== $info[1]) {
                throw new RenderValidationException('invalid_asset_bytes', 'Asset dimensions/type do not match manifest.');
            }
        }
    }

    private function verifyArtifacts(string $release, array $manifest): void
    {
        $index = $release.'/public/index.html';
        if (!is_file($index) || is_link($index) || hash_file('sha256', $index) !== $manifest['html_sha256']) {
            throw new \RuntimeException('Static index checksum mismatch.');
        }
        foreach ($manifest['asset_sha256'] as $path => $hash) {
            if (!is_string($path)
                || !preg_match('~\A/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.(?:png|css)\z~D', $path)) {
                throw new \RuntimeException('Invalid asset manifest path.');
            }
            $file = $release.'/public'.$path;
            if (!is_file($file) || is_link($file) || hash_file('sha256', $file) !== $hash) {
                throw new \RuntimeException('Static asset checksum mismatch.');
            }
        }
    }

    private function locked(callable $callback): mixed
    {
        $handle = fopen($this->root.'/site.lock', 'c');
        if ($handle === false) {
            throw new \RuntimeException('Could not open site lock.');
        }
        try {
            if (!flock($handle, LOCK_EX)) {
                throw new \RuntimeException('Could not acquire site lock.');
            }
            return $callback();
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    private function assertId(string $id): void
    {
        if (!preg_match('/\A[a-zA-Z0-9_-]{1,80}\z/D', $id)) {
            throw new \InvalidArgumentException('Invalid opaque publication or revision identifier.');
        }
    }

    private function assertReleaseId(string $id): void
    {
        if (!preg_match('/\A[a-f0-9]{64}\z/D', $id)) {
            throw new \InvalidArgumentException('Invalid release identifier.');
        }
    }

    private function releasePath(string $id): string
    {
        $this->assertReleaseId($id);
        return $this->root.'/releases/'.$id;
    }

    private function requestPath(string $id): string
    {
        $this->assertId($id);
        return $this->root.'/requests/'.hash('sha256', $id).'.json';
    }

    private function readRequest(string $id): ?array
    {
        $path = $this->requestPath($id);
        return is_file($path) ? $this->readJson($path) : null;
    }

    private function requireRequest(string $id): array
    {
        return $this->readRequest($id) ?? throw new \InvalidArgumentException('Unknown publication request.');
    }

    private function writeRequest(array $state): void
    {
        $this->atomicJson($this->requestPath($state['request_id']), $state);
    }

    private function latestRequestId(): ?string
    {
        $path = $this->root.'/latest.json';
        if (!is_file($path)) {
            return null;
        }
        $id = $this->readJson($path)['request_id'] ?? null;
        if (!is_string($id)) {
            throw new \RuntimeException('Invalid latest publication pointer.');
        }
        $this->assertId($id);
        return $id;
    }

    private function json(array $value): string
    {
        return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)."\n";
    }

    private function readJson(string $path): array
    {
        $bytes = file_get_contents($path);
        if ($bytes === false) {
            throw new \RuntimeException('Could not read release metadata.');
        }
        $value = json_decode($bytes, true, 32, JSON_THROW_ON_ERROR);
        if (!is_array($value)) {
            throw new \RuntimeException('Invalid release metadata.');
        }
        return $value;
    }

    private function atomicJson(string $path, array $value): void
    {
        $temporary = dirname($path).'/.metadata-'.bin2hex(random_bytes(16));
        try {
            $this->writeBytes($temporary, $this->json($value));
            if (!rename($temporary, $path)) {
                throw new \RuntimeException('Could not update release metadata.');
            }
        } finally {
            if (is_file($temporary)) {
                unlink($temporary);
            }
        }
    }

    private function directory(string $path): void
    {
        if (is_link($path) || (!is_dir($path) && !mkdir($path, 0750, true))) {
            throw new \RuntimeException('Could not create safe release directory.');
        }
    }

    private function writeBytes(string $path, string $bytes): void
    {
        if (file_put_contents($path, $bytes, LOCK_EX) !== strlen($bytes)) {
            throw new \RuntimeException('Could not write complete release artifact.');
        }
    }

    /** Only removes a generated, private staging directory, never live output. */
    private function removeStage(string $stage): void
    {
        if (!is_dir($stage) || is_link($stage)) {
            return;
        }
        foreach (new \FilesystemIterator($stage, \FilesystemIterator::SKIP_DOTS) as $entry) {
            if ($entry->isDir() && !$entry->isLink()) {
                $this->removeStage($entry->getPathname());
            } else {
                unlink($entry->getPathname());
            }
        }
        rmdir($stage);
    }
}
