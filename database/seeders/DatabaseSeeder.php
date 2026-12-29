<?php

namespace Database\Seeders;

use App\Domain\Content\Fixture;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use RuntimeException;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        if (! app()->environment(['local', 'testing'])) {
            throw new RuntimeException('Only a disposable local/testing environment may be seeded.');
        }

        $passwords = [
            'editor' => config('kern.fixture_editor_password'),
            'publisher' => config('kern.fixture_publisher_password'),
        ];
        if (is_string(config('kern.fixture_viewer_password')) && config('kern.fixture_viewer_password') !== '') {
            $passwords['viewer'] = config('kern.fixture_viewer_password');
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
                        'password' => Hash::make($password), 'kern_role' => $role,
                        'created_at' => now(), 'updated_at' => now(),
                    ]);
                }
            }
            if (DB::table('content_items')->where('id', Fixture::PAGE_ID)->exists()) {
                return; // Do not reset an editor's saved drafts on a repeated seed.
            }
            DB::table('content_items')->insert([
                'id' => Fixture::PAGE_ID, 'slug' => Fixture::SLUG,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('content_revisions')->insert([
                'id' => Fixture::REVISION_ID, 'item_id' => Fixture::PAGE_ID,
                'author_id' => DB::table('users')->where('email', 'publisher@kern.test')->value('id'),
                'title' => Fixture::TITLE, 'body' => $body, 'contract_version' => Fixture::VERSION,
            ]);
            DB::table('content_items')->where('id', Fixture::PAGE_ID)->update(['draft_revision_id' => Fixture::REVISION_ID]);
        });
    }
}
