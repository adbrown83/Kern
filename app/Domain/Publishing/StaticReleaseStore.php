<?php
declare(strict_types=1);

namespace App\Domain\Publishing;

/**
 * Local POSIX full-site origin publication. Phase 1 single-page API retained.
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
        $this->assertId($revisionId);
        [$approvedMediaMap, $mediaBytesByPath, $assetHashes] = $this->normalizedAssets($approvedMediaMap, $mediaBytesByPath);
        $fingerprint = hash('sha256', $this->json([
            'title' => $title,
            'canonical_sha256' => hash('sha256', $canonicalBody),
            'theme_sha256' => hash('sha256', $trustedThemeCss),
            'media' => $approvedMediaMap,
            'asset_sha256' => $assetHashes,
            'contract_version' => 1,
        ]));
        return $this->prepareBuild($requestId, ['revision_id' => $revisionId], $fingerprint,
            function (string $stage) use ($title, $canonicalBody, $approvedMediaMap, $mediaBytesByPath, $trustedThemeCss, $assetHashes): array {
                $document = $this->renderer->renderDocument($title, $canonicalBody, $approvedMediaMap, $trustedThemeCss);
                $this->validateAssets($approvedMediaMap, $mediaBytesByPath);
                $cssPath = $document['stylesheet_path'];
                $assetHashes[$cssPath] = hash('sha256', $trustedThemeCss);
                $this->writeArtifact($stage, ltrim($cssPath, '/'), $trustedThemeCss);
                foreach ($mediaBytesByPath as $path => $bytes) {
                    $this->writeArtifact($stage, ltrim($path, '/'), $bytes);
                }
                $this->writeArtifact($stage, 'index.html', $document['html']);
                ksort($assetHashes, SORT_STRING);
                return [
                    'contract_version' => 1, 'routes' => ['/' => 'index.html'],
                    'html_sha256' => hash('sha256', $document['html']),
                    'fragment_sha256' => hash('sha256', $document['fragment']),
                    'asset_sha256' => $assetHashes,
                ];
            });
    }

    /**
     * Full site publication: caller freezes exact approved revisions, navigation,
     * redirects, origin, SEO metadata and theme/asset bytes before this call.
     * No database reads here. The same lock/activation path serves Phase 1.
     */
    public function publishSite(
        string $requestId, string $snapshotId, array $snapshot,
        array $approvedMediaMap, array $mediaBytesByPath, string $trustedThemeCss,
    ): array {
        $state = $this->prepareSite($requestId, $snapshotId, $snapshot, $approvedMediaMap, $mediaBytesByPath, $trustedThemeCss);
        return $state['status'] === 'prepared' ? $this->activate($requestId, $state['release_id']) : $state;
    }

    public function prepareSite(
        string $requestId, string $snapshotId, array $snapshot,
        array $approvedMediaMap, array $mediaBytesByPath, string $trustedThemeCss,
    ): array {
        $this->assertId($snapshotId);
        [$approvedMediaMap, $mediaBytesByPath, $assetHashes] = $this->normalizedAssets($approvedMediaMap, $mediaBytesByPath);
        $snapshotHash = hash('sha256', $this->json($snapshot));
        $fingerprint = hash('sha256', $this->json([
            'snapshot_sha256' => $snapshotHash, 'theme_sha256' => hash('sha256', $trustedThemeCss),
            'media' => $approvedMediaMap, 'asset_sha256' => $assetHashes,
        ]));
        return $this->prepareBuild($requestId, ['snapshot_id' => $snapshotId], $fingerprint,
            function (string $stage) use ($snapshot, $snapshotHash, $approvedMediaMap, $mediaBytesByPath, $trustedThemeCss, $assetHashes): array {
                if (($snapshot['schema_version']??null)===3) {
                    MediaAssetPolicy::validateBytes($approvedMediaMap,$mediaBytesByPath);
                } else {
                    $this->validateAssets($approvedMediaMap, $mediaBytesByPath, false);
                }
                $plan = (new SiteReleasePlanner($this->renderer))->build($snapshot, $approvedMediaMap, $trustedThemeCss);
                $artifacts = $plan['artifacts'];
                unset($plan['artifacts']);
                $cssPath = BlockRenderer::stylesheetPath($trustedThemeCss);
                $assetHashes[$cssPath] = hash('sha256', $trustedThemeCss);
                $artifacts[ltrim($cssPath, '/')] = $trustedThemeCss;
                foreach ($plan['block_styles']??[] as $record) {
                    $path=$record['path'];
                    if (!isset($artifacts[ltrim($path,'/')])||hash('sha256',$artifacts[ltrim($path,'/')])!==$record['sha256']) throw new RenderValidationException('invalid_block_styles','Frozen core stylesheet bytes mismatch.');
                    $assetHashes[$path]=$record['sha256'];
                }
                foreach ($mediaBytesByPath as $path => $bytes) {
                    $relative = ltrim($path, '/');
                    if (array_key_exists($relative, $artifacts)) {
                        throw new RenderValidationException('artifact_collision', 'Asset conflicts with a generated route artifact.');
                    }
                    $artifacts[$relative] = $bytes;
                }
                ksort($artifacts, SORT_STRING);
                ksort($assetHashes, SORT_STRING);
                $artifactHashes = [];
                foreach ($artifacts as $path => $bytes) {
                    $this->writeArtifact($stage, $path, $bytes);
                    $artifactHashes[$path] = hash('sha256', $bytes);
                }
                return $plan + [
                    'schema_version' => 1, 'snapshot_sha256' => $snapshotHash,
                    'asset_sha256' => $assetHashes, 'artifact_sha256' => $artifactHashes,
                ];
            });
    }

    /**
     * Roll back the complete artifacts and revision map from a formerly active
     * verified release, as a NEW authorized request. Never touch drafts or DB
     * live/submission data. The caller reconciles its projection afterward.
     */
    public function rollbackSite(string $requestId, string $sourceReleaseId): array
    {
        $state = $this->prepareRollbackSite($requestId, $sourceReleaseId);
        return $state['status'] === 'prepared' ? $this->activate($requestId, $state['release_id']) : $state;
    }

    public function prepareRollbackSite(string $requestId, string $sourceReleaseId): array
    {
        $source = $this->releasePath($sourceReleaseId);
        $manifest = $this->releaseManifest($sourceReleaseId);
        $fingerprint = hash('sha256', $this->json([
            'rollback_source_release_id' => $sourceReleaseId,
            'source_fingerprint' => $manifest['fingerprint'],
        ]));
        return $this->prepareBuild($requestId, ['snapshot_id' => $manifest['snapshot_id']], $fingerprint,
            function (string $stage) use ($source, $manifest, $sourceReleaseId): array {
                $this->verifyArtifacts($source, $manifest);
                foreach ($manifest['artifact_sha256'] as $path => $digest) {
                    $bytes = file_get_contents($source.'/public/'.$path);
                    if (!is_string($bytes) || hash('sha256', $bytes) !== $digest) {
                        throw new \RuntimeException('Rollback source artifact changed.');
                    }
                    $this->writeArtifact($stage, $path, $bytes);
                }
                unset($manifest['release_id'], $manifest['request_id'], $manifest['snapshot_id'], $manifest['fingerprint']);
                $manifest['rollback_source_release_id'] = $sourceReleaseId;
                return $manifest;
            });
    }

    /** A retained, checksum-verified full-site release with prior activation evidence. */
    public function releaseManifest(string $releaseId): array
    {
        $source = $this->releasePath($releaseId);
        $manifest = $this->locked(function () use ($source, $releaseId): array {
            if (!is_file($source.'/manifest.json')) {
                throw new \InvalidArgumentException('Unknown retained release.');
            }
            if (is_link($source.'/manifest.json')) {
                throw new \RuntimeException('Retained release manifest is not a regular artifact.');
            }
            $manifest = $this->readJson($source.'/manifest.json');
            if (($manifest['release_id'] ?? null) !== $releaseId || !is_string($manifest['snapshot_id'] ?? null)) {
                throw new \InvalidArgumentException('Rollback target is not a full-site release.');
            }
            $state = $this->resolvedStatus($this->requireRequest($manifest['request_id']));
            if ($state['release_id'] !== $releaseId || !$this->sameIdentity($manifest, $state)
                || ($manifest['fingerprint'] ?? null) !== $state['fingerprint']
                || !in_array($state['status'], ['active', 'superseded'], true)) {
                throw new \InvalidArgumentException('Rollback target has no evidence of successful prior activation.');
            }
            return $manifest;
        });
        $this->verifyArtifacts($source, $manifest);
        return $manifest;
    }

    /** Shared request identity, staged artifact verification and lock/CAS. */
    private function prepareBuild(string $requestId, array $identity, string $fingerprint, callable $builder): array
    {
        $this->assertId($requestId);
        $releaseId = hash('sha256', $this->json(['request_id' => $requestId] + $identity + ['fingerprint' => $fingerprint]));
        $registration = $this->locked(function () use ($requestId, $identity, $fingerprint, $releaseId): array {
            $existing = $this->readRequest($requestId);
            if ($existing !== null) {
                if (!$this->sameIdentity($existing, $identity) || $existing['fingerprint'] !== $fingerprint) {
                    throw new \InvalidArgumentException('Request ID already belongs to another immutable snapshot.');
                }
                return ['new' => false, 'state' => $this->resolvedStatus($existing)];
            }
            $state = ['request_id' => $requestId] + $identity + [
                'fingerprint' => $fingerprint, 'release_id' => $releaseId, 'status' => 'building',
            ];
            $this->writeRequest($state);
            $this->atomicJson($this->root.'/latest.json', ['request_id' => $requestId]);
            return ['new' => true, 'state' => $state];
        });
        if (!$registration['new']) {
            return $registration['state'];
        }
        $stage = $this->root.'/staging/'.bin2hex(random_bytes(16));
        try {
            $this->directory($stage);
            $this->directory($stage.'/public');
            $manifest = ['release_id' => $releaseId, 'request_id' => $requestId] + $identity
                + ['fingerprint' => $fingerprint] + $builder($stage);
            $this->writeBytes($stage.'/manifest.json', $this->json($manifest));
            $this->verifyArtifacts($stage, $manifest);
            return $this->locked(function () use ($requestId, $releaseId, $stage): array {
                $state = $this->requireRequest($requestId);
                if ($this->latestRequestId() !== $requestId) {
                    $state['status'] = 'stale';
                    $this->writeRequest($state);
                    $this->removeStage($stage);
                    return $state;
                }
                if ($state['status'] !== 'building') {
                    // An explicitly abandoned builder cannot promote later,
                    // even if its request remains the latest authorized ID.
                    $this->removeStage($stage);
                    return $this->resolvedStatus($state);
                }
                if (is_dir($this->releasePath($releaseId)) || !rename($stage, $this->releasePath($releaseId))) {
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

    private function sameIdentity(array $a, array $b): bool
    {
        return isset($a['snapshot_id'], $b['snapshot_id'])
            ? $a['snapshot_id'] === $b['snapshot_id'] && !isset($a['revision_id']) && !isset($b['revision_id'])
            : !isset($a['snapshot_id']) && !isset($b['snapshot_id'])
              && isset($a['revision_id'], $b['revision_id']) && $a['revision_id'] === $b['revision_id'];
    }

    private function normalizedAssets(array $media, array $bytesByPath): array
    {
        ksort($media, SORT_STRING);
        foreach ($media as &$record) {
            if (is_array($record)) {
                ksort($record, SORT_STRING);
            }
        }
        unset($record);
        ksort($bytesByPath, SORT_STRING);
        $hashes = [];
        foreach ($bytesByPath as $path => $bytes) {
            if (!is_string($bytes)) {
                throw new \InvalidArgumentException('Asset source must contain immutable bytes.');
            }
            $hashes[$path] = hash('sha256', $bytes);
        }
        return [$media, $bytesByPath, $hashes];
    }

    private function writeArtifact(string $stage, string $path, string $bytes): void
    {
        $this->assertArtifactPath($path);
        $file = $stage.'/public/'.$path;
        $this->directory(dirname($file));
        $this->writeBytes($file, $bytes);
    }

    private function assertArtifactPath(string $path): void
    {
        if (!preg_match('~\A(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.(?:html|png|css|xml|txt)\z~D', $path)
            && !(str_starts_with($path,'media/')&&MediaAssetPolicy::isRegistered('/'.$path))) {
            throw new \RuntimeException('Unsafe release artifact path.');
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
                    || !$this->sameIdentity($manifest, $state)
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

    /**
     * Explicit crash recovery. The caller must hold exclusive publication
     * authority and KNOW no live builder owns this interrupted request.
     * Never rerun it automatically with different snapshot/theme/asset bytes.
     */
    public function abandonInterruptedBuilding(string $requestId): array
    {
        $this->assertId($requestId);
        return $this->locked(function () use ($requestId): array {
            $state = $this->resolvedStatus($this->requireRequest($requestId));
            if ($state['status'] === 'building') {
                $state['status'] = 'failed';
                $state['error_reason'] = 'interrupted_build';
                $this->writeRequest($state);
            }
            return $state;
        });
    }

    private function resolvedStatus(array $state): array
    {
        $active = $this->active();
        if ($active !== null && $active['request_id'] === $state['request_id'] && $active['release_id'] === $state['release_id']) {
            if (!$this->sameIdentity($active, $state) || ($active['fingerprint'] ?? null) !== $state['fingerprint']) {
                throw new \RuntimeException('Active publication identity is inconsistent.');
            }
            $repair = $state['status'] !== 'active' || isset($state['error_reason']);
            $state['status'] = 'active';
            unset($state['error_reason']);
            // All callers of resolvedStatus hold the site lock. The active
            // manifest proves a successful rename even if process interruption
            // prevented the request-state write. Repair that historical receipt
            // so a later rollback can identify this as a previously active release.
            if ($repair) {
                try {
                    $this->writeRequest($state);
                } catch (\Throwable) {
                    // Origin remains authoritative even if metadata storage is
                    // temporarily unavailable. A later status call can retry.
                }
            }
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
            if ($resolved['status'] === 'active' || $resolved['status'] === 'superseded'
                || ($resolved['status'] === 'failed' && ($resolved['error_reason'] ?? null) === 'interrupted_build')) {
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

    private function validateAssets(array $media, array $bytesByPath, bool $requireOne = true): void
    {
        if (count($media) > 1 || ($requireOne && count($media) !== 1) || array_keys($media) !== array_keys($bytesByPath)) {
            throw new RenderValidationException('invalid_assets', 'Spike requires one approved immutable PNG.');
        }
        foreach ($media as $path => $record) {
            if (!is_string($path) || !is_array($record) || (!$requireOne && $path !== '/fixtures/kern-sample.png')
                || !preg_match('~\A/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.png\z~D', $path)) {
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
        if (isset($manifest['snapshot_id'])) {
            $this->verifySiteArtifacts($release, $manifest);
            return;
        }
        $index = $release.'/public/index.html';
        if (!is_file($index) || is_link($index) || hash_file('sha256', $index) !== $manifest['html_sha256']) {
            throw new \RuntimeException('Static index checksum mismatch.');
        }
        foreach ($manifest['asset_sha256'] as $path => $hash) {
            if (!is_string($path) || !preg_match('~\A/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.(?:png|css)\z~D', $path)) {
                throw new \RuntimeException('Invalid asset manifest path.');
            }
            $file = $release.'/public'.$path;
            if (!is_file($file) || is_link($file) || hash_file('sha256', $file) !== $hash) {
                throw new \RuntimeException('Static asset checksum mismatch.');
            }
        }
    }

    private function verifySiteArtifacts(string $release, array $manifest): void
    {
        if (($manifest['schema_version'] ?? null) !== 1
            || !isset($manifest['routes']['/'], $manifest['routes']['/404'])
            || ($manifest['fallback'] ?? null) !== ['path'=>'/404', 'status'=>404, 'artifact'=>'404.html']
            || !is_array($manifest['artifact_sha256'] ?? null) || !is_array($manifest['asset_sha256'] ?? null)
            || !is_array($manifest['items'] ?? null) || !is_array($manifest['redirects'] ?? null)
            || array_keys($manifest['items']) !== array_keys($manifest['routes'])) {
            throw new \RuntimeException('Invalid full-site release manifest.');
        }
        SiteRoutePolicy::origin($manifest['origin']);
        $expected = ['sitemap.xml', 'robots.txt'];
        foreach ($manifest['routes'] as $path => $route) {
            SiteRoutePolicy::path($path, true);
            $artifact = SiteRoutePolicy::artifact($path);
            $status = $path === '/404' ? 404 : 200;
            if (($route['status'] ?? null) !== $status || ($route['artifact'] ?? null) !== $artifact) {
                throw new \RuntimeException('Invalid route artifact mapping.');
            }
            $item = $manifest['items'][$path];
            SiteRoutePolicy::identifier($item['id']);
            SiteRoutePolicy::identifier($item['revision_id']);
            $expected[] = $artifact;
        }
        foreach ($manifest['redirects'] as $source => $redirect) {
            SiteRoutePolicy::path($source);
            $destination = $redirect['location'] ?? '';
            SiteRoutePolicy::path($destination);
            if ($source === '/' || ($redirect['status'] ?? null) !== 301 || isset($manifest['routes'][$source])
                || ($manifest['routes'][$destination]['status'] ?? null) !== 200) {
                throw new \RuntimeException('Invalid retained redirect mapping.');
            }
        }
        foreach ($manifest['asset_sha256'] as $path => $digest) {
            if (!is_string($path) || (!preg_match('~\A/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.(?:png|css)\z~D', $path)
                && !(str_starts_with($path,'/media/')&&MediaAssetPolicy::isRegistered($path)))
                || ($manifest['artifact_sha256'][ltrim($path, '/')] ?? null) !== $digest) {
                throw new \RuntimeException('Asset and artifact manifest disagree.');
            }
            $expected[] = ltrim($path, '/');
        }
        if (($manifest['snapshot_schema_version']??null)===3) {
            if (!is_array($manifest['media']??null)) throw new \RuntimeException('Missing exact selected media metadata.');
            $map=MediaAssetPolicy::normalize($manifest['media']);
            $mediaBytes=[];$total=0;
            foreach ($map as $path=>$record) {
                $file=$release.'/public'.$path;
                if (is_link($file)||!is_file($file)||!isset($manifest['asset_sha256'][$path])||filesize($file)>8*1024*1024) throw new \RuntimeException('Missing selected media artifact.');
                $total+=filesize($file);
                if ($total>64*1024*1024) throw new \RuntimeException('Selected media exceeds retained release limit.');
                $bytes=file_get_contents($file);
                if (!is_string($bytes)||hash('sha256',$bytes)!==$manifest['asset_sha256'][$path]) throw new \RuntimeException('Selected media checksum mismatch.');
                $mediaBytes[$path]=$bytes;
            }
            MediaAssetPolicy::validateBytes($map,$mediaBytes);
            foreach ($manifest['asset_sha256'] as $path=>$hash) {
                if (str_starts_with($path,'/media/')&&!isset($map[$path])) throw new \RuntimeException('Unexpected registered media artifact.');
            }
        } else {
            foreach ($manifest['asset_sha256'] as $path=>$hash) if (str_starts_with($path,'/media/')) throw new \RuntimeException('Registered media requires v3 metadata.');
        }
        $blockStyles=$manifest['block_styles']??[];
        if (!is_array($blockStyles)||!in_array(array_keys($blockStyles),[[],['gallery'],['heading-design'],['paragraph-design'],['gallery','heading-design'],['gallery','paragraph-design'],['heading-design','paragraph-design'],['gallery','heading-design','paragraph-design']],true)) throw new \RuntimeException('Invalid core stylesheet manifest.');
        foreach ($blockStyles as $styleKey=>$record) {
            if (!is_array($record)||count($record)!==3||($record['version']??null)!==1||!is_string($record['sha256']??null)
                ||!preg_match('/\A[a-f0-9]{64}\z/D',$record['sha256'])||($record['path']??null)!=='/assets/kern-'.$styleKey.'-'.$record['sha256'].'.css'
                ||($manifest['snapshot_schema_version']??null)!==3||($manifest['asset_sha256'][$record['path']]??null)!==$record['sha256']) throw new \RuntimeException('Core stylesheet asset and manifest disagree.');
        }
        foreach ($manifest['asset_sha256'] as $path=>$digest) foreach (['gallery','heading-design','paragraph-design'] as $styleKey) if (str_starts_with($path,'/assets/kern-'.$styleKey.'-')&&($blockStyles[$styleKey]['path']??null)!==$path) throw new \RuntimeException('Unexpected core stylesheet asset.');
        sort($expected, SORT_STRING);
        $declared = array_keys($manifest['artifact_sha256']);
        sort($declared, SORT_STRING);
        if ($declared !== $expected) {
            throw new \RuntimeException('Artifact manifest does not match declared public routes/assets.');
        }
        // Reject unexpected files/symlinks as well as missing or changed bytes.
        $public = $release.'/public';
        if (is_link($public) || !is_dir($public)) {
            throw new \RuntimeException('Invalid release public directory.');
        }
        $actual = [];
        $tree = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($public, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::SELF_FIRST,
        );
        foreach ($tree as $entry) {
            if ($entry->isLink()) {
                throw new \RuntimeException('Symlink inside public release.');
            }
            if ($entry->isDir()) {
                continue;
            }
            if (!$entry->isFile()) {
                throw new \RuntimeException('Unexpected public artifact type.');
            }
            $path = substr($entry->getPathname(), strlen($public) + 1);
            $this->assertArtifactPath($path);
            if (!isset($manifest['artifact_sha256'][$path])
                || hash_file('sha256', $entry->getPathname()) !== $manifest['artifact_sha256'][$path]) {
                throw new \RuntimeException('Unexpected or modified public artifact.');
            }
            $actual[] = $path;
        }
        sort($actual, SORT_STRING);
        if ($actual !== $declared) {
            throw new \RuntimeException('A declared public artifact is missing.');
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
