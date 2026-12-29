<?php

namespace App\Domain\Content;

final class Fixture
{
    public const PAGE_ID = '11111111-1111-4111-8111-111111111111';
    public const REVISION_ID = '22222222-2222-4222-8222-222222222222';
    public const SLUG = 'kern-fixture';
    public const TITLE = 'Kern fixture';
    public const VERSION = 1;
    public const MEDIA_PATH = '/fixtures/kern-sample.png';

    public static function body(): string
    {
        $body = file_get_contents(base_path('contracts/fixtures/kern-fixture.html'));
        if (! is_string($body) || $body === '') {
            throw new \RuntimeException('The shared four-block fixture has not been installed.');
        }

        return $body;
    }
}
