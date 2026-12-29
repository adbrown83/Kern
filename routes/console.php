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

// Explicit setup for a real, already-authorized publisher. The future install
// wizard calls this same service rather than seeding fictional accounts/data.
\Illuminate\Support\Facades\Artisan::command('kern:site:init {--admin-email= : Existing authorized publisher email}', function () {
    try {
        $result=app(\App\Domain\Content\StarterSiteInitializer::class)->initialize((string)$this->option('admin-email'));
        $this->line(json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES));
        return 0;
    } catch (\Illuminate\Validation\ValidationException $error) {
        $this->error($error->getMessage());
        return 1;
    }
})->purpose('Create missing neutral private Home and 404 drafts for an existing publisher.');
