<?php

use App\Domain\Content\Fixture;
use App\Http\Controllers\KernPageController;
use App\Http\Controllers\KernContentController;
use App\Http\Controllers\KernLayoutController;
use App\Http\Controllers\KernSitePublicationController;
use App\Http\Controllers\KernPublicationController;
use App\Http\Controllers\KernSessionController;
use App\Http\Controllers\KernMediaController;
use App\Http\Controllers\KernUserController;
use App\Http\Controllers\KernProfileController;
use App\Http\Middleware\NoStore;
use App\Http\Middleware\RequireCurrentCredential;
use Illuminate\Support\Facades\Route;

Route::middleware(NoStore::class)->group(function (): void {
    Route::get('/login', [KernSessionController::class, 'loginForm'])->name('login');
    Route::post('/login', [KernSessionController::class, 'login'])->middleware(['guest', 'throttle:8,1']);
    Route::middleware(['auth',RequireCurrentCredential::class])->group(function (): void {
        Route::post('/logout', [KernSessionController::class, 'logout'])->name('logout');
        Route::get('/admin', fn () => auth()->user()->kern_role==='viewer' ? redirect()->route('kern.profile') : view('kern.admin'))->name('kern.admin');
        Route::get('/admin/profile', fn () => view('kern.admin',['profileDirectory'=>true]))->name('kern.profile');
        Route::get('/api/v1/profile', [KernProfileController::class,'show']);
        Route::post('/api/v1/profile/password', [KernProfileController::class,'password']);
        Route::get('/admin/users', function () {
            \Illuminate\Support\Facades\Gate::authorize('kern.manage-users');
            return view('kern.admin',['usersDirectory'=>true]);
        });
        Route::prefix('/api/v1/users')->group(function (): void {
            Route::get('/',[KernUserController::class,'index']);
            Route::post('/',[KernUserController::class,'create']);
        });
        Route::get('/admin/media',function () {
            \Illuminate\Support\Facades\Gate::authorize('kern.view-media');
            return view('kern.admin',['mediaDirectory'=>true]);
        });
        Route::prefix('/api/v1/media')->group(function ():void {
            Route::get('/',[KernMediaController::class,'index']);
            Route::get('/limits',[KernMediaController::class,'limits']);
            Route::post('/',[KernMediaController::class,'upload'])->middleware('throttle:12,1');
            Route::get('/{id}',[KernMediaController::class,'show'])->where('id','[1-9][0-9]{0,15}');
            Route::post('/{id}/retire',[KernMediaController::class,'retire'])->where('id','[1-9][0-9]{0,15}');
        });
        Route::get('/media/{original}/{sha}.{extension}',[KernMediaController::class,'image'])
            ->where(['original'=>'[a-f0-9]{64}','sha'=>'[a-f0-9]{64}','extension'=>'png|jpg|webp']);
        Route::get('/admin/layouts', function () {
            \Illuminate\Support\Facades\Gate::authorize('kern.view-layouts');
            return view('kern.admin',['layoutDirectory'=>true]);
        });
        Route::get('/admin/layouts/{kind}/{id}', function (string $kind,string $id) {
            \Illuminate\Support\Facades\Gate::authorize('kern.view-layouts');
            return view('kern.admin',['layoutKind'=>$kind,'layoutId'=>$id]);
        })->whereIn('kind',['template','part'])->where('id','[a-z][a-z0-9-]{0,63}');
        Route::get('/admin/fixture', function () { abort_unless(config('kern.demo_fixtures'),404); return view('kern.admin',['pageId'=>Fixture::PAGE_ID]); })->name('kern.fixture');
        Route::get('/admin/content/{page}', function(string $page) {
            $item=\Illuminate\Support\Facades\DB::table('content_items')->where('id',$page)->first();
            abort_if($item===null,404);
            \Illuminate\Support\Facades\Gate::authorize('kern.view-content',$item);
            return view('kern.admin',['contentId'=>$page]);
        })->whereUuid('page');
        Route::prefix('/api/v1/site')->group(function (): void {
            Route::get('/theme', [KernLayoutController::class,'theme']);
            Route::post('/publications', [KernSitePublicationController::class,'publish']);
            Route::get('/publications/latest', [KernSitePublicationController::class,'latest']);
            Route::get('/publications/{requestId}', [KernSitePublicationController::class,'status'])->whereUuid('requestId');
            Route::post('/rollbacks', [KernSitePublicationController::class,'rollback']);
        });
        Route::prefix('/api/v1/layouts')->group(function (): void {
            Route::get('/', [KernLayoutController::class,'index']);
            Route::get('/{kind}/{id}', [KernLayoutController::class,'show'])->whereIn('kind',['template','part'])->where('id','[a-z][a-z0-9-]{0,63}');
            Route::get('/{kind}/{id}/revisions', [KernLayoutController::class,'history'])->whereIn('kind',['template','part'])->where('id','[a-z][a-z0-9-]{0,63}');
            Route::post('/{kind}/{id}/revisions', [KernLayoutController::class,'save'])->whereIn('kind',['template','part'])->where('id','[a-z][a-z0-9-]{0,63}');
            Route::post('/{kind}/{id}/reset', [KernLayoutController::class,'reset'])->whereIn('kind',['template','part'])->where('id','[a-z][a-z0-9-]{0,63}');
            Route::get('/{kind}/{id}/revisions/{revision}/preview', [KernLayoutController::class,'preview'])->whereIn('kind',['template','part'])->where('id','[a-z][a-z0-9-]{0,63}')->whereUuid('revision');
        });
        Route::get('/api/v1/content-types', [KernContentController::class, 'types']);
        Route::prefix('/api/v1/content')->group(function (): void {
            Route::get('/', [KernContentController::class, 'index']);
            Route::post('/', [KernContentController::class, 'create']);
            Route::get('/{page}', [KernContentController::class, 'show'])->whereUuid('page');
            Route::get('/{page}/context', [KernSitePublicationController::class, 'context'])->whereUuid('page');
            Route::get('/{page}/revisions', [KernContentController::class, 'history'])->whereUuid('page');
            Route::post('/{page}/revisions', [KernContentController::class, 'save'])->whereUuid('page');
            Route::get('/{page}/revisions/{revision}/preview', [KernSitePublicationController::class, 'preview'])->whereUuid(['page','revision']);
            Route::get('/{page}/revisions/{revision}', [KernContentController::class, 'readRevision'])->whereUuid(['page','revision']);
            Route::post('/{page}/archive', [KernContentController::class, 'archive'])->whereUuid('page');
        });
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

Route::get('/assets/theme-{hash}.css', [KernPublicationController::class, 'theme'])->middleware(['auth',RequireCurrentCredential::class])->where('hash', '[a-f0-9]{64}');

Route::get('/assets/kern-gallery-{hash}.css', [KernPublicationController::class, 'galleryStylesheet'])->middleware(['auth',RequireCurrentCredential::class])->where('hash', '[a-f0-9]{64}');
Route::get('/assets/kern-heading-design-{hash}.css', [KernPublicationController::class, 'headingDesignStylesheet'])->middleware(['auth',RequireCurrentCredential::class])->where('hash', '[a-f0-9]{64}');
Route::get('/assets/kern-paragraph-design-{hash}.css', [KernPublicationController::class, 'paragraphDesignStylesheet'])->middleware(['auth',RequireCurrentCredential::class])->where('hash', '[a-f0-9]{64}');
