<?php
declare(strict_types=1);

use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
use App\Domain\Publishing\StaticReleaseStore;

$repository = dirname(__DIR__, 2);
$parser = getenv('KERN_PARSER_DIR') ?: $repository.'/third_party/gutenberg-v24.7.0';
require $parser.'/parser.php';
require $repository.'/app/Domain/Publishing/RenderValidationException.php';
require $repository.'/app/Domain/Publishing/BlockRenderer.php';
require $repository.'/app/Domain/Publishing/StaticReleaseStore.php';

$pass = $fail = 0;
function check(bool $condition, string $name): void {
    global $pass, $fail;
    if ($condition) {
        ++$pass;
        echo "PASS $name\n";
    } else {
        ++$fail;
        echo "FAIL $name\n";
    }
}
function rejected(BlockRenderer $renderer, string $body, array $media, string $name): void {
    try {
        $renderer->render($body, $media);
        check(false, $name.' accepted unexpectedly');
    } catch (RenderValidationException $e) {
        check(true, $name.' ('.$e->reason.')');
    }
}

$base = file_get_contents($argv[1] ?? __DIR__.'/fixtures/canonical-fixture.html');
$png = file_get_contents(__DIR__.'/fixtures/kern-sample.png');
$theme = file_get_contents((getenv('KERN_THEME_CSS') ?: __DIR__.'/fixtures/proposed-theme.css'));
$media = ['/fixtures/kern-sample.png' => ['width'=>64, 'height'=>64]];
$bytes = ['/fixtures/kern-sample.png' => $png];
$renderer = new BlockRenderer();
echo "Fixture: ".($argv[1] ?? 'Quill-generated canonical fixture')."\n";
echo "PHP: ".PHP_VERSION."\n";
echo "PNG SHA256: ".hash('sha256', $png)."\n";

try {
    $fragment = $renderer->render($base, $media);
} catch (\Throwable $e) {
    echo "BASE FAILED ".$e::class.": ".$e->getMessage()."\n";
    exit(1);
}
check($fragment === $renderer->render($base, $media), 'deterministic rendering');
$editedBody = file_get_contents(__DIR__.'/fixtures/edited-fixture.html');
$editedFragment = $renderer->render($editedBody, $media);
check(str_contains($editedFragment, 'Edited!') && str_contains($editedFragment, '<p>A newly inserted nested paragraph.</p>'), 'Quill live edit/save fixture rendered');
check($editedFragment === $renderer->render($editedBody, $media), 'edited fixture deterministic');
$preview = $renderer->renderPage('Kern fixture', $base, $media, $theme);
check(str_contains($preview, '<main class="kern-content">') && str_contains($preview, $fragment), 'trusted preview shell/fragment');
$escapedTitlePreview = $renderer->renderPage('<script>alert(1)</script>', $base, $media, $theme);
check(str_contains($escapedTitlePreview, '<title>&lt;script&gt;alert(1)&lt;/script&gt;</title>') && !str_contains($escapedTitlePreview, '<script>'), 'page title safely escaped');
check(str_contains($preview, 'href="'.BlockRenderer::stylesheetPath($theme).'"'), 'preview href derived from trusted theme content hash');
check(str_contains($fragment, '<h2 class="wp-block-heading">Kern fixture</h2>'), 'semantic heading');
check(str_contains($fragment, '<p>A standalone Gutenberg editor can save and reopen nested content.</p>'), 'semantic paragraph');
check(str_contains($fragment, 'src="/fixtures/kern-sample.png" alt="A simple yellow kernel illustration"'), 'approved image src and contextual alt');
check(str_contains($fragment, 'width="64" height="64"'), 'trusted media dimensions');
check(!str_contains($fragment, '<!--') && !str_contains($fragment, 'script'), 'no comment delimiters or script');
$nested = "<!-- wp:group {\"layout\":{\"type\":\"constrained\"}} -->\n<div class=\"wp-block-group\">".$base."</div>\n<!-- /wp:group -->";
check(substr_count($renderer->render($nested, $media), '<div class="wp-block-group">') >= 2, 'nested group recursion');
$escaped = str_replace('A standalone Gutenberg editor can save and reopen nested content.', '&lt;script&gt;<strong>Safe &amp; sound</strong>&lt;/script&gt;', $base);
$escapedOutput = $renderer->render($escaped, $media);
check(str_contains($escapedOutput, '&lt;script&gt;<strong>Safe &amp; sound</strong>&lt;/script&gt;') && !str_contains($escapedOutput, '<script>'), 'entity text safely escaped and exact inline formatting');
$singleHeading = '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">Third level</h3><!-- /wp:heading -->';
check($renderer->render($singleHeading, $media) === "<h3 class=\"wp-block-heading\">Third level</h3>\n", 'approved heading level');

$negative = [
    'unknown block' => str_replace(['wp:paragraph', '/wp:paragraph'], ['wp:html', '/wp:html'], $base),
    'mismatch ending' => str_replace('<!-- /wp:heading -->', '<!-- /wp:paragraph -->', $base),
    'unclosed group' => str_replace('<!-- /wp:group -->', '', $base),
    'unknown comment' => '<!-- hidden comment -->'.$base,
    'freeform HTML' => '<svg><script>bad()</script></svg>'.$base,
    'unknown paragraph block attribute' => str_replace('<!-- wp:paragraph -->', '<!-- wp:paragraph {"style":{"color":{"text":"red"}}} -->', $base),
    'duplicate block attribute' => str_replace('<!-- wp:heading -->', '<!-- wp:heading {"level":2,"level":2} -->', $base),
    'invalid block attributes JSON' => str_replace('<!-- wp:paragraph -->', '<!-- wp:paragraph {not-json} -->', $base),
    'incorrect heading level' => str_replace('<!-- wp:heading -->', '<!-- wp:heading {"level":3} -->', $base),
    'inline script' => str_replace('A standalone Gutenberg editor can save and reopen nested content.', '<script>bad()</script>', $base),
    'inline event attribute' => str_replace('A standalone Gutenberg editor can save and reopen nested content.', '<strong onclick="bad()">Hello</strong>', $base),
    'paragraph event' => str_replace('<p>', '<p onclick="bad()">', $base),
    'inline anchor not in this phase' => str_replace('A standalone Gutenberg editor can save and reopen nested content.', '<a href="javascript:bad()">link</a>', $base),
    'image event' => str_replace('<img ', '<img onerror="bad()" ', $base),
    'image duplicate src' => str_replace('<img ', '<img src="/fixtures/kern-sample.png" ', $base),
    'remote URL' => str_replace('/fixtures/kern-sample.png', 'https://example.org/evil.png', $base),
    'javascript URL' => str_replace('/fixtures/kern-sample.png', 'javascript:bad()', $base),
    'scheme-relative URL' => str_replace('/fixtures/kern-sample.png', '//example.org/evil.png', $base),
    'traversal URL' => str_replace('/fixtures/kern-sample.png', '/fixtures/../evil.png', $base),
    'unknown local path' => str_replace('/fixtures/kern-sample.png', '/fixtures/other.png', $base),
    'image missing alt' => str_replace(' alt="A simple yellow kernel illustration"', '', $base),
    'unknown group markup' => str_replace('<div class="wp-block-group">', '<div class="wp-block-group"><span>raw</span>', $base),
    'unsupported group layout' => str_replace('"constrained"', '"flex"', $base),
    'excess block count' => str_repeat('<!-- wp:paragraph --><p>test</p><!-- /wp:paragraph -->', 129),
    'excess nesting' => str_repeat('<!-- wp:group --><div class="wp-block-group">', 9).$base.str_repeat('</div><!-- /wp:group -->', 9),
    'oversized body' => '<!-- wp:paragraph --><p>'.str_repeat('x', 131073).'</p><!-- /wp:paragraph -->',
    'malformed delimiter attrs' => str_replace('<!-- /wp:heading -->', '<!-- /wp:heading {"level":2} -->', $base),
    'invalid UTF-8' => $base."\xFF",
    'unsupported self-closing' => '<!-- wp:paragraph /-->',
];
foreach ($negative as $name => $body) {
    if ($body === $base) {
        echo "SKIP $name (mutation not applicable to this exact fixture)\n";
        continue;
    }
    rejected($renderer, $body, $media, $name);
}

// This directory is fresh and local. Only the public/ subdirectory selected by
// the current symlink should be served through a static origin.
$root = rtrim(getenv('KERN_PRESS_RUNTIME_ROOT') ?: sys_get_temp_dir(), '/').'/kern-press-runtime-'.bin2hex(random_bytes(8));
$store = new StaticReleaseStore($root, $renderer);
check($store->active() === null, 'no release initially active');
$first = $store->publish('request-one', 'revision-one', 'Kern fixture', $base, $media, $bytes, $theme);
check($first['status'] === 'active', 'first publication activated');
$firstActive = $store->active();
check($firstActive !== null && $firstActive['revision_id'] === 'revision-one', 'active manifest authoritative');
$firstHash = hash_file('sha256', $root.'/current/index.html');
check($firstHash === $firstActive['html_sha256'], 'active static index checksum');
check(str_contains(file_get_contents($root.'/current/index.html'), $fragment), 'authorized preview/public use identical fragment');
check(file_get_contents($root.'/current/index.html') === $preview, 'preview and public HTML byte-identical for same snapshot/theme');
check(hash_file('sha256', $root.'/current/fixtures/kern-sample.png') === hash('sha256', $png), 'static local image artifact');
check(!file_exists($root.'/current/manifest.json'), 'manifest outside public docroot');

$bad = $store->publish('request-two', 'revision-two', 'Unsafe page', $negative['inline script'], $media, $bytes, $theme);
check($bad['status'] === 'failed', 'unsafe build failed');
check(hash_file('sha256', $root.'/current/index.html') === $firstHash && $store->active()['release_id'] === $firstActive['release_id'], 'unsafe publish preserves prior active bytes');
check($store->latest()['request_id'] === 'request-two' && $store->latest()['status'] === 'failed', 'latest failed request distinct from active release');

$badAsset = $store->publish('request-three', 'revision-three', 'Bad image', $base, $media, ['/fixtures/kern-sample.png'=>'not an image'], $theme);
check($badAsset['status'] === 'failed' && hash_file('sha256', $root.'/current/index.html') === $firstHash, 'invalid asset failure preserves prior release');

$olderBody = str_replace('Kern fixture', 'Older prepared title', $base);
$older = $store->prepare('request-four', 'revision-four', 'Older prepared', $olderBody, $media, $bytes, $theme);
check($older['status'] === 'prepared' && hash_file('sha256', $root.'/current/index.html') === $firstHash, 'prepared release not public');
$newerBody = str_replace('Kern fixture', 'Newer active title', $base);
$newer = $store->publish('request-five', 'revision-five', 'Newer active', $newerBody, $media, $bytes, $theme);
check($newer['status'] === 'active', 'newer request activated');
$newHash = hash_file('sha256', $root.'/current/index.html');
$stale = $store->activate('request-four', $older['release_id']);
check($stale['status'] === 'stale' && $store->active()['revision_id'] === 'revision-five' && $newHash === hash_file('sha256', $root.'/current/index.html'), 'stale prepared release cannot displace newer active release');
check($store->status('request-one')['status'] === 'superseded', 'old formerly active request not reported current');
$repeat = $store->publish('request-five', 'revision-five', 'Newer active', $newerBody, $media, $bytes, $theme);
check($repeat['release_id'] === $newer['release_id'] && $repeat['status'] === 'active', 'same request replay idempotent');
try {
    $store->publish('request-five', 'revision-five', 'Different title', $base, $media, $bytes, $theme);
    check(false, 'same request ID conflicting payload rejected');
} catch (InvalidArgumentException) {
    check(true, 'same request ID conflicting payload rejected');
}

$tampered = $store->prepare('request-six', 'revision-six', 'Tampered artifact', $base, $media, $bytes, $theme);
check($tampered['status'] === 'prepared', 'test prepares later immutable release');
file_put_contents($root.'/releases/'.$tampered['release_id'].'/public/index.html', '<script>tamper()</script>');
$tamperResult = $store->activate('request-six', $tampered['release_id']);
check($tamperResult['status'] === 'failed', 'mismatched release checksum fails activation');
check($store->active()['revision_id'] === 'revision-five' && hash_file('sha256', $root.'/current/index.html') === $newHash, 'activation failure preserves last successful output');

echo "PUBLIC_DOCROOT=$root/current\n";
echo "RESULT $pass passed; $fail failed\n";
exit($fail > 0 ? 1 : 0);
