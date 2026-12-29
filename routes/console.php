<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Developer/CLI only; no browser or untrusted directory parameter.
\Illuminate\Support\Facades\Artisan::command('kern:theme:import {source=starter}', function () {
    $result=app(\App\Domain\Theme\ThemeRepository::class)->importConfigured($this->argument('source'));
    $this->line(json_encode($result,JSON_THROW_ON_ERROR));
})->purpose('Import an immutable vetted local theme source package.');
