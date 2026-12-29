<?php

return [
    'fixture_media' => ['/fixtures/kern-sample.png' => ['width' => 64, 'height' => 64]],
    'fixture_editor_password' => env('KERN_EDITOR_PASSWORD'),
    'fixture_publisher_password' => env('KERN_PUBLISHER_PASSWORD'),
    'fixture_viewer_password' => env('KERN_VIEWER_PASSWORD'),
    'release_root' => env('KERN_RELEASE_ROOT', storage_path('app/kern-releases')),
];
