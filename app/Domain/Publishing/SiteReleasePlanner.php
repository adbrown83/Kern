<?php

declare(strict_types=1);

namespace App\Domain\Publishing;

/**
 * Pure Phase 2A site planner. Retains only authorized snapshot items and
 * generates one route/SEO/navigation map and static artifacts. No DB access,
 * dynamic content listings, URL fetching or editor-provided executable HTML.
 */
final class SiteReleasePlanner
{
    public function __construct(private readonly BlockRenderer $renderer) {}

    /**
     * @return array{items: array, redirects: array, navigation: array, origin:string, site_title:string}
     */
    public function validate(array $snapshot): array
    {
        return $this->validateSnapshot($snapshot,true);
    }

    /** Private preview/context uses the same strict grammar without requiring
     * a not-yet-authored homepage or fallback. Static build never calls this. */
    public function validatePreview(array $snapshot): array
    {
        return $this->validateSnapshot($snapshot,false);
    }

    private function validateSnapshot(array $snapshot,bool $completeSite): array
    {
        $this->onlyKeys($snapshot, ['schema_version', 'origin', 'site_title', 'items', 'navigation', 'redirects','theme','media','block_styles'], 'invalid_snapshot');
        if (!in_array($snapshot['schema_version'] ?? null,[1,2,3],true)
            || (($snapshot['schema_version']>=2)!==isset($snapshot['theme']))
            || (($snapshot['schema_version']===3)!==isset($snapshot['media']))
            || (isset($snapshot['media'])&&!is_array($snapshot['media']))
            || (array_key_exists('block_styles',$snapshot)&&($snapshot['schema_version']!==3||!is_array($snapshot['block_styles'])))
            || (isset($snapshot['theme'])&&!is_array($snapshot['theme'])) || !is_string($snapshot['origin'] ?? null)
            || !is_string($snapshot['site_title'] ?? null)
            || !is_array($snapshot['items'] ?? null) || !array_is_list($snapshot['items'])
            || !is_array($snapshot['navigation'] ?? null) || !array_is_list($snapshot['navigation'])
            || !is_array($snapshot['redirects'] ?? null) || !array_is_list($snapshot['redirects'])
            || count($snapshot['items']) < ($completeSite?2:1) || count($snapshot['items']) > 100
            || count($snapshot['navigation']) > 30 || count($snapshot['redirects']) > 200) {
            $this->invalid('invalid_snapshot', 'Invalid Phase 2 site snapshot or snapshot limit.');
        }
        $origin = SiteRoutePolicy::origin($snapshot['origin']);
        $siteTitle = SiteRoutePolicy::text($snapshot['site_title'], 250);
        $theme=$snapshot['theme']??null;
        $types=$theme!==null?array_column(ThemePackage::contentTypes(ThemePackage::validate($theme)),'type'):['page','service','staff','article'];
        $items = [];
        $seenIds = [];
        $seenRevisions = [];
        $references=[];$bodies=[];$hasCoreStyles=false;
        $totalBytes = 0;
        foreach ($snapshot['items'] as $item) {
            if (!is_array($item)) {
                $this->invalid('invalid_snapshot', 'Invalid snapshot item.');
            }
            $this->onlyKeys($item, ['id', 'type', 'revision_id', 'title', 'path', 'body', 'contract_version', 'fields', 'locale', 'seo','template_id'], 'invalid_snapshot');
            foreach (['id', 'type', 'revision_id', 'title', 'path', 'body', 'locale'] as $key) {
                if (!is_string($item[$key] ?? null)) {
                    $this->invalid('invalid_snapshot', 'Missing or invalid item property.');
                }
            }
            if (($item['contract_version'] ?? null) !== 1 || !is_array($item['fields'] ?? null)
                || !in_array($item['type'], $types, true)
                || !preg_match('/\A[a-z]{2,3}(?:-[A-Z]{2})?\z/D', $item['locale'])) {
                $this->invalid('invalid_snapshot', 'Unsupported item type, contract or locale.');
            }
            if ($theme!==null) $item['fields']=ThemePackage::validateFields($theme,$item['type'],$item['fields']);
            if (isset($item['template_id'])) {
                if ($snapshot['schema_version']<2) $this->invalid('invalid_snapshot','Template binding requires an approved theme.');
                ThemePackage::id($item['template_id']);
            }
            $id = SiteRoutePolicy::identifier($item['id']);
            $revision = SiteRoutePolicy::identifier($item['revision_id']);
            $path = SiteRoutePolicy::path($item['path'], true);
            SiteRoutePolicy::text($item['title'], 250);
            if (isset($items[$path]) || isset($seenIds[$id]) || isset($seenRevisions[$revision])) {
                $this->invalid('route_collision', 'Duplicate route, content item or revision in a single snapshot.');
            }
            if ($path === '/404' && $item['type'] !== 'page') {
                $this->invalid('invalid_fallback', 'The reserved fallback must be a page.');
            }
            $seenIds[$id] = true;
            $seenRevisions[$revision] = true;
            $totalBytes += strlen($item['body']);
            if ($totalBytes > 4 * 1024 * 1024) {
                $this->invalid('snapshot_size', 'Aggregate snapshot content exceeds the Phase 2A limit.');
            }
            $seo = $item['seo'] ?? [];
            if (!is_array($seo)) {
                $this->invalid('invalid_metadata', 'Invalid SEO metadata.');
            }
            $this->onlyKeys($seo, ['title', 'description', 'canonical_path', 'noindex'], 'invalid_metadata');
            foreach (['title', 'description', 'canonical_path'] as $key) {
                if (array_key_exists($key, $seo) && !is_string($seo[$key])) {
                    $this->invalid('invalid_metadata', 'SEO text must be a string.');
                }
            }
            if (array_key_exists('noindex', $seo) && !is_bool($seo['noindex'])) {
                $this->invalid('invalid_metadata', 'SEO noindex must be boolean.');
            }
            if (isset($seo['title'])) {
                SiteRoutePolicy::text($seo['title'], 250);
            }
            if (isset($seo['description'])) {
                SiteRoutePolicy::text($seo['description'], 500, true);
            }
            if (isset($seo['canonical_path'])) {
                SiteRoutePolicy::path($seo['canonical_path']);
            }
            if ($path === '/404' && (isset($seo['canonical_path']) || ($seo['noindex'] ?? true) === false)) {
                $this->invalid('invalid_fallback', 'The reserved fallback cannot specify a canonical or be indexed.');
            }
            if ($snapshot['schema_version']===3) $references=array_merge($references,$this->renderer->mediaReferences($item['body']));
            $bodies[]=$item['body'];
            if (BlockRenderer::hasGalleryMarker($item['body'])||BlockRenderer::hasHeadingDesignMarker($item['body'])||BlockRenderer::hasParagraphDesignMarker($item['body'])) $hasCoreStyles=true;
            $item['seo'] = [
                'title' => $seo['title'] ?? $item['title'],
                'description' => $seo['description'] ?? null,
                'canonical_path' => $path === '/404' ? null : ($seo['canonical_path'] ?? $path),
                'noindex' => $path === '/404' || ($seo['noindex'] ?? false),
            ];
            $items[$path] = $item;
        }
        if (($completeSite&&!isset($items['/'], $items['/404'])) || (isset($items['/'])&&$items['/']['type'] !== 'page')) {
            $this->invalid('missing_required_route', 'Snapshot must include homepage and reserved fallback page.');
        }
        ksort($items, SORT_STRING);

        // Canonical overrides point only to a real indexable terminal page:
        // no chains, cycles, redirects, off-site URLs or fallback targets.
        foreach ($items as $path => $item) {
            $target = $item['seo']['canonical_path'];
            if ($target === null || $target === $path) {
                continue;
            }
            if (!isset($items[$target]) || $items[$target]['seo']['noindex']
                || $items[$target]['seo']['canonical_path'] !== $target) {
                $this->invalid('invalid_canonical', 'Canonical override must point directly to an indexable canonical route.');
            }
        }

        $navigation = [];
        $navSeen = [];
        foreach ($snapshot['navigation'] as $entry) {
            if (!is_array($entry) || !is_string($entry['label'] ?? null) || !is_string($entry['path'] ?? null)) {
                $this->invalid('invalid_navigation', 'Invalid navigation entry.');
            }
            $this->onlyKeys($entry, ['label', 'path'], 'invalid_navigation');
            $path = SiteRoutePolicy::path($entry['path']);
            if (!isset($items[$path]) || isset($navSeen[$path])) {
                $this->invalid('invalid_navigation', 'Navigation must point to unique published routes in this snapshot.');
            }
            $navigation[] = ['label' => SiteRoutePolicy::text($entry['label'], 200), 'path' => $path];
            $navSeen[$path] = true;
        }

        $redirects = [];
        foreach ($snapshot['redirects'] as $entry) {
            if (!is_array($entry) || !is_string($entry['source'] ?? null) || !is_string($entry['destination'] ?? null)
                || ($entry['status'] ?? null) !== 301) {
                $this->invalid('invalid_redirect', 'Only explicit internal permanent redirects are supported.');
            }
            $this->onlyKeys($entry, ['source', 'destination', 'status'], 'invalid_redirect');
            $source = SiteRoutePolicy::path($entry['source']);
            $destination = SiteRoutePolicy::path($entry['destination']);
            if ($source === '/' || $source === $destination || isset($items[$source]) || isset($redirects[$source])
                || !isset($items[$destination])) {
                $this->invalid('redirect_collision', 'Redirect source must be unused and target an active route directly.');
            }
            $redirects[$source] = ['status' => 301, 'location' => $destination];
        }
        ksort($redirects, SORT_STRING);
        if ($hasCoreStyles&&$snapshot['schema_version']!==3) $this->invalid('invalid_block_styles','Core block styles require a frozen v3 snapshot.');
        if (!$hasCoreStyles&&array_key_exists('block_styles',$snapshot)) $this->invalid('invalid_block_styles','A snapshot without selected core styles must omit block styles.');
        $styles=$hasCoreStyles?BlockStyles::validate($snapshot['block_styles']??[],$bodies):[];
        return ['items' => $items, 'redirects' => $redirects, 'navigation' => $navigation, 'origin' => $origin, 'site_title' => $siteTitle, 'theme' => $snapshot['theme']??null,'media'=>$snapshot['schema_version']===3?MediaAssetPolicy::assertSelected($snapshot['media'],$references):null,'block_styles'=>$styles];
    }

    /**
     * The authorized preview service can pass its exact intended snapshot.
     * Use the same validated shell, renderer and theme bytes for publication.
     */
    public function preview(array $snapshot, string $path, array $media, string $trustedThemeCss): string
    {
        $plan = $this->validatePreview($snapshot);
        $media=$this->resolveMedia($plan,$media);
        SiteRoutePolicy::path($path, true);
        if (!isset($plan['items'][$path])) {
            $this->invalid('unknown_route', 'Preview route is not in the approved snapshot.');
        }
        return $this->render($plan, $path, $media, $trustedThemeCss);
    }

    /**
     * @return array{origin:string,site_title:string,items:array,routes:array,redirects:array,fallback:array,artifacts:array}
     */
    public function build(array $snapshot, array $media, string $trustedThemeCss): array
    {
        $plan = $this->validate($snapshot);
        $media=$this->resolveMedia($plan,$media);
        $themeMeta = [];
        if ($plan['theme'] !== null) {
            $layout = new ThemeRenderer($this->renderer);
            $plan['theme'] = $layout->validateTheme($plan['theme'],$media);
            if ($trustedThemeCss !== ThemePackage::stylesheet($plan['theme'])) $this->invalid('invalid_theme','Stylesheet differs from frozen theme bytes.');
            $themeMeta = ['theme'=>$layout->metadata($plan['theme'],$plan['items'])];
        }
        $artifacts = [];
        foreach ($plan['block_styles'] as $record) $artifacts[ltrim($record['path'],'/')]=$record['bytes'];
        $routes = [];
        $itemMap = [];
        $sitemap = [];
        foreach ($plan['items'] as $path => $item) {
            $artifact = SiteRoutePolicy::artifact($path);
            $seo = $item['seo'];
            $status = $path === '/404' ? 404 : 200;
            $canonical = $seo['canonical_path'] === null ? null : $plan['origin'].$seo['canonical_path'];
            $indexable = !$seo['noindex'] && $status === 200;
            $artifacts[$artifact] = $this->render($plan, $path, $media, $trustedThemeCss);
            // Buttons are the only content-level links in the curated subset.
            // Renderer emits this exact escaped shape from a validated local
            // path. Reject broken public targets before release activation.
            preg_match_all('~<a class="wp-block-button__link wp-element-button" href="([^"]+)">~', $artifacts[$artifact], $links);
            foreach ($links[1] as $target) {
                if (!isset($plan['items'][$target]) && !isset($plan['redirects'][$target])) {
                    $this->invalid('unresolved_link', 'Button target is not in the published route or redirect snapshot.');
                }
            }
            $routes[$path] = [
                'status' => $status, 'artifact' => $artifact,
                'canonical_url' => $canonical, 'indexable' => $indexable,
            ];
            $itemMap[$path] = [
                'id' => $item['id'], 'revision_id' => $item['revision_id'],
                'type' => $item['type'], 'locale' => $item['locale'],
                'contract_version' => $item['contract_version'],
            ];
            if ($indexable && $seo['canonical_path'] === $path) {
                $sitemap[] = $canonical;
            }
        }
        $xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
        foreach ($sitemap as $url) {
            $xml .= '  <url><loc>'.htmlspecialchars($url, ENT_XML1 | ENT_QUOTES, 'UTF-8')."</loc></url>\n";
        }
        $artifacts['sitemap.xml'] = $xml."</urlset>\n";
        $artifacts['robots.txt'] = "User-agent: *\nAllow: /\nSitemap: ".$plan['origin']."/sitemap.xml\n";
        ksort($artifacts, SORT_STRING);
        return [
            'origin' => $plan['origin'], 'site_title' => $plan['site_title'],
            'items' => $itemMap, 'routes' => $routes, 'redirects' => $plan['redirects'],
            'fallback' => ['path' => '/404', 'status' => 404, 'artifact' => '404.html'],
            'artifacts' => $artifacts,
        ] + $themeMeta + ($plan['media']===null?[]:['media'=>$plan['media'],'snapshot_schema_version'=>3])
            + ($plan['block_styles']===[]?[]:['block_styles'=>BlockStyles::metadata($plan['block_styles'])]);
    }

    private function resolveMedia(array $plan,array $supplied): array
    {
        if ($plan['media']!==null) {
            $supplied=MediaAssetPolicy::normalize($supplied);
            if ($supplied!==$plan['media']) $this->invalid('invalid_assets','Supplied media records differ from frozen selected snapshot.');
            return $plan['media'];
        }
        foreach ($supplied as $path=>$record) {
            if (is_string($path)&&str_starts_with($path,'/media/')) $this->invalid('invalid_assets','Registered media requires a v3 frozen snapshot.');
        }
        return $supplied;
    }

    private function render(array $plan, string $path, array $media, string $trustedThemeCss): string
    {
        $item = $plan['items'][$path];
        $seo = $item['seo'];
        $context = new SitePageContext(
            $plan['origin'], $plan['site_title'], $path, $item['locale'],
            $seo['canonical_path'], $seo['description'], $seo['noindex'], $plan['navigation'],
        );
        if ($plan['theme'] !== null) {
            if ($trustedThemeCss !== ThemePackage::stylesheet($plan['theme'])) $this->invalid('invalid_theme','Stylesheet differs from frozen theme bytes.');
            return (new ThemeRenderer($this->renderer))->renderPage($plan['theme'],$item,$media,$context,$plan['block_styles']);
        }
        return $this->renderer->renderPage($seo['title'], $item['body'], $media, $trustedThemeCss, $context);
    }

    private function onlyKeys(array $data, array $allowed, string $reason): void
    {
        foreach (array_keys($data) as $key) {
            if (!in_array($key, $allowed, true)) {
                $this->invalid($reason, 'Snapshot contains unsupported data.');
            }
        }
    }

    private function invalid(string $reason, string $message): never
    {
        throw new RenderValidationException($reason, $message);
    }
}
