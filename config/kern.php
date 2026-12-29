<?php

$demo = (bool) env('KERN_DEMO_FIXTURES', false);
$demoAllowed = $demo && in_array(env('APP_ENV','production'), ['local','testing'], true);

return [
    'demo_fixtures' => $demoAllowed,
    'site_origin' => $demoAllowed ? \App\Domain\Content\DemoFixture::ORIGIN : env('KERN_SITE_ORIGIN','https://kern.example.test'),
    'site_title' => $demoAllowed ? \App\Domain\Content\DemoFixture::SITE_TITLE : env('KERN_SITE_TITLE','Kern'),
    // Developer-supplied route references; no automatically seeded navigation.
    'site_navigation' => $demoAllowed ? \App\Domain\Content\DemoFixture::NAVIGATION : [],
    'fixture_media' => $demoAllowed ? ['/fixtures/kern-sample.png' => ['width' => 64, 'height' => 64]] : [],
    'fixture_editor_password' => env('KERN_EDITOR_PASSWORD'),
    'fixture_publisher_password' => env('KERN_PUBLISHER_PASSWORD'),
    'fixture_viewer_password' => env('KERN_VIEWER_PASSWORD'),
    'fixture_layout_admin_password' => env('KERN_LAYOUT_ADMIN_PASSWORD'),
    'theme_sources' => [
        'starter'=>base_path('themes/starter'),
        'demo'=> $demoAllowed ? env('KERN_TEST_THEME_DEMO_ROOT') : null,
        'upgrade'=> $demoAllowed ? env('KERN_TEST_THEME_UPGRADE_ROOT') : null,
        'generic-add'=>env('KERN_TEST_THEME_GENERIC_ADD_ROOT'),
        'generic-remove-unused'=>env('KERN_TEST_THEME_GENERIC_REMOVE_UNUSED_ROOT'),
        'generic-remove-bound'=>env('KERN_TEST_THEME_GENERIC_REMOVE_BOUND_ROOT'),
        'generic-remove-override'=>env('KERN_TEST_THEME_GENERIC_REMOVE_OVERRIDE_ROOT'),
        'generic-remove-type'=>env('KERN_TEST_THEME_GENERIC_REMOVE_TYPE_ROOT'),
        'generic-remove-effective'=>env('KERN_TEST_THEME_GENERIC_REMOVE_EFFECTIVE_ROOT'),
        'generic-remove-race'=>env('KERN_TEST_THEME_GENERIC_REMOVE_RACE_ROOT'),
    ],
    // Absolute reviewed local decoder executable; never a request parameter.
    'media_magick_binary' => env('KERN_MAGICK_BINARY','/usr/bin/magick'),
    // Retain the raw configured value for strict positive integer validation.
    'media_limits' => [
        'max_upload_bytes'=>env('KERN_MEDIA_MAX_UPLOAD_BYTES',8388608),
        'max_dimension'=>env('KERN_MEDIA_MAX_DIMENSION',4096),
        'max_pixels'=>env('KERN_MEDIA_MAX_PIXELS',16777216),
    ],
    'release_root' => env('KERN_RELEASE_ROOT', storage_path('app/kern-releases')),
];
