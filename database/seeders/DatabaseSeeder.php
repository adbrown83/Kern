<?php

namespace Database\Seeders;

use App\Domain\Content\Fixture;
use App\Domain\Content\DemoFixture;
use App\Domain\Content\RouteRegistry;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use RuntimeException;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        // Normal initialization installs only vetted core source. Fictional
        // users/content are never created unless explicitly opted into locally.
        if (!config('kern.demo_fixtures')) {
            app(\App\Domain\Theme\ThemeRepository::class)->importConfigured('starter');
            return;
        }
        if (!app()->environment(['local','testing'])) throw new RuntimeException('Only a disposable local/testing environment may be demo seeded.');
        app(\App\Domain\Theme\ThemeRepository::class)->importConfigured('demo');

        $passwords = [
            'editor' => config('kern.fixture_editor_password'),
            'publisher' => config('kern.fixture_publisher_password'),
        ];
        if (is_string(config('kern.fixture_viewer_password')) && config('kern.fixture_viewer_password') !== '') {
            $passwords['viewer'] = config('kern.fixture_viewer_password');
        }
        if (is_string(config('kern.fixture_layout_admin_password')) && config('kern.fixture_layout_admin_password')!=='') {
            $passwords['layout-admin']=config('kern.fixture_layout_admin_password');
        }
        foreach ($passwords as $role => $password) {
            if (! is_string($password) || strlen($password) < 12) {
                throw new RuntimeException('Set unique local fixture passwords (12+ characters) before seeding.');
            }
        }
        if (count(array_unique($passwords)) !== count($passwords)) {
            throw new RuntimeException('Use different local fixture passwords.');
        }
        $body = Fixture::body();

        DB::transaction(function () use ($body, $passwords): void {
            foreach ($passwords as $role => $password) {
                $email = $role.'@kern.test';
                if (! DB::table('users')->where('email', $email)->exists()) {
                    DB::table('users')->insert([
                        'name' => ucfirst($role).' fixture', 'email' => $email,
                        'password' => Hash::make($password), 'kern_role' => $role==='layout-admin'?'editor':$role, 'kern_layout_edit'=>$role==='layout-admin',
                        'created_at' => now(), 'updated_at' => now(),
                    ]);
                }
            }
            RouteRegistry::lock();
            if (!DB::table('content_items')->where('id', Fixture::PAGE_ID)->exists()) {
            DB::table('content_items')->insert([
                'id' => Fixture::PAGE_ID, 'slug' => Fixture::SLUG, 'translation_group_id'=>Fixture::PAGE_ID,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('content_revisions')->insert([
                'id' => Fixture::REVISION_ID, 'item_id' => Fixture::PAGE_ID,
                'author_id' => DB::table('users')->where('email', 'publisher@kern.test')->value('id'),
                'title' => Fixture::TITLE, 'body' => $body, 'contract_version' => Fixture::VERSION,
            ]);
            DB::table('content_items')->where('id', Fixture::PAGE_ID)->update(['draft_revision_id' => Fixture::REVISION_ID]);
            RouteRegistry::reserve(Fixture::PAGE_ID, '/'.Fixture::SLUG, null, null);
            }
            $author=DB::table('users')->where('email','publisher@kern.test')->value('id');
            foreach (DemoFixture::items() as $demo) {
                if (DB::table('content_items')->where('id',$demo['id'])->exists()) continue;
                app(\App\Domain\Content\DocumentValidator::class)->validate($demo['body']);
                DB::table('content_items')->insert([
                    'id'=>$demo['id'],'slug'=>$demo['path']==='/'?'home':basename($demo['path']),
                    'type'=>$demo['type'],'translation_group_id'=>$demo['id'],'created_at'=>now(),'updated_at'=>now(),
                ]);
                DB::table('content_revisions')->insert([
                    'id'=>$demo['revision_id'],'author_id'=>$author,'item_id'=>$demo['id'],
                    'title'=>$demo['title'],'body'=>$demo['body'],'contract_version'=>1,
                    'path'=>$demo['path'],'fields'=>json_encode((object)$demo['fields'],JSON_THROW_ON_ERROR),
                    'seo'=>json_encode((object)$demo['seo'],JSON_THROW_ON_ERROR),
                ]);
                RouteRegistry::reserve($demo['id'],$demo['path'],null,null);
                DB::table('content_items')->where('id',$demo['id'])->update(['draft_revision_id'=>$demo['revision_id']]);
            }
        });
    }
}
