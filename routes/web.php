<?php

use App\Domain\Content\Fixture;
use App\Http\Controllers\KernPageController;
use App\Http\Controllers\KernPublicationController;
use App\Http\Controllers\KernSessionController;
use App\Http\Middleware\NoStore;
use Illuminate\Support\Facades\Route;

Route::middleware(NoStore::class)->group(function (): void {
    Route::get('/login', [KernSessionController::class, 'loginForm'])->name('login');
    Route::post('/login', [KernSessionController::class, 'login'])->middleware(['guest', 'throttle:8,1']);
    Route::middleware('auth')->group(function (): void {
        Route::post('/logout', [KernSessionController::class, 'logout'])->name('logout');
        Route::get('/admin', fn () => view('kern.admin', ['pageId' => Fixture::PAGE_ID]))->name('kern.admin');
        Route::prefix('/api/v1/pages')->group(function (): void {
            Route::get('/{page}', [KernPageController::class, 'show'])->whereUuid('page');
            Route::post('/{page}/revisions', [KernPageController::class, 'save'])->whereUuid('page');
            Route::get('/{page}/revisions/{revision}/preview', [KernPublicationController::class, 'preview'])->whereUuid(['page', 'revision']);
            Route::post('/{page}/publish', [KernPublicationController::class, 'publish'])->whereUuid('page');
            Route::get('/{page}/publications/{requestId}', [KernPublicationController::class, 'status'])->whereUuid(['page', 'requestId']);
        });
    });
});

Route::get('/', fn () => redirect()->route('login'));

Route::get('/assets/theme-{hash}.css', [KernPublicationController::class, 'theme'])->middleware('auth')->where('hash', '[a-f0-9]{64}');
