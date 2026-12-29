<?php

namespace App\Providers;

use App\Domain\Content\DocumentValidator;
use App\Domain\Content\Fixture;
use App\Domain\Content\PressDocumentValidator;
use App\Models\User;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\ServiceProvider;
use stdClass;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        require_once base_path('third_party/gutenberg-v24.7.0/parser.php');
        $this->app->bind(DocumentValidator::class, PressDocumentValidator::class);
    }

    public function boot(): void
    {
        // Deliberately fixed page scope for the Phase 1 disposable site.
        // A production multi-page authorization model is a later phase.
        Gate::define('kern.view-page', fn (User $user, stdClass $page): bool => $page->id === Fixture::PAGE_ID && in_array($user->kern_role, ['editor', 'publisher'], true));
        Gate::define('kern.edit-page', fn (User $user, stdClass $page): bool => $page->id === Fixture::PAGE_ID && in_array($user->kern_role, ['editor', 'publisher'], true));
        Gate::define('kern.publish-page', fn (User $user, stdClass $page): bool => $page->id === Fixture::PAGE_ID && $user->kern_role === 'publisher');
    }
}
