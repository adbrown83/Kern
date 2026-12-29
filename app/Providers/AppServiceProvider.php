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
        Gate::define('kern.list-content', fn (User $user): bool => in_array($user->kern_role, ['editor','publisher'], true));
        Gate::define('kern.create-content', fn (User $user): bool => in_array($user->kern_role, ['editor','publisher'], true));
        Gate::define('kern.view-content', fn (User $user, stdClass $item): bool => in_array($user->kern_role, ['editor','publisher'], true));
        Gate::define('kern.edit-content', fn (User $user, stdClass $item): bool => $item->status==='active' && in_array($user->kern_role, ['editor','publisher'], true));
        Gate::define('kern.publish-content', fn (User $user, stdClass $item): bool => $item->status==='active' && $user->kern_role==='publisher');
        Gate::define('kern.archive-content', fn (User $user, stdClass $item): bool => $item->status==='active' && $user->kern_role==='publisher');
        Gate::define('kern.manage-users', fn (User $user): bool => $user->kern_role==='publisher');
        Gate::define('kern.publish-site', fn (User $user): bool => $user->kern_role==='publisher');
        Gate::define('kern.view-media',fn(User $user):bool=>in_array($user->kern_role,['editor','publisher'],true));
        Gate::define('kern.upload-media',fn(User $user):bool=>in_array($user->kern_role,['editor','publisher'],true));
        Gate::define('kern.retire-media',fn(User $user):bool=>$user->kern_role==='publisher');
        Gate::define('kern.view-theme',fn(User $user): bool => in_array($user->kern_role,['editor','publisher'],true)||(bool)$user->kern_layout_edit);
        Gate::define('kern.view-layouts',fn(User $user): bool => $user->kern_role==='publisher'||(bool)$user->kern_layout_edit);
        Gate::define('kern.edit-layouts',fn(User $user): bool => (bool)$user->kern_layout_edit);
        Gate::define('kern.publish-layouts',fn(User $user): bool => $user->kern_role==='publisher');
        // Deliberately fixed page scope for the Phase 1 disposable site.
        // A production multi-page authorization model is a later phase.
        Gate::define('kern.view-page', fn (User $user, stdClass $page): bool => $page->id === Fixture::PAGE_ID && in_array($user->kern_role, ['editor', 'publisher'], true));
        Gate::define('kern.edit-page', fn (User $user, stdClass $page): bool => $page->id === Fixture::PAGE_ID && in_array($user->kern_role, ['editor', 'publisher'], true));
        Gate::define('kern.publish-page', fn (User $user, stdClass $page): bool => $page->id === Fixture::PAGE_ID && $user->kern_role === 'publisher');
    }
}
