<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            throw new RuntimeException('Kern Phase 1 requires PostgreSQL.');
        }

        Schema::table('users', function (Blueprint $table): void {
            $table->string('kern_role', 16)->default('viewer');
        });
        DB::statement("ALTER TABLE users ADD CONSTRAINT users_kern_role_check CHECK (kern_role IN ('viewer', 'editor', 'publisher'))");

        Schema::create('content_items', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('slug', 100)->unique();
            $table->uuid('draft_revision_id')->nullable();
            $table->uuid('published_revision_id')->nullable();
            $table->timestampsTz();
        });

        Schema::create('content_revisions', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('item_id')->constrained('content_items')->restrictOnDelete();
            $table->foreignId('author_id')->constrained('users')->restrictOnDelete();
            $table->string('title');
            $table->text('body');
            $table->unsignedSmallInteger('contract_version');
            $table->timestampTz('created_at')->useCurrent();
            $table->unique(['item_id', 'id']);
            $table->index(['item_id', 'created_at']);
        });
        DB::statement('ALTER TABLE content_revisions ADD CONSTRAINT content_revision_contract_check CHECK (contract_version = 1)');
        DB::statement('ALTER TABLE content_revisions ADD CONSTRAINT content_revision_body_size_check CHECK (octet_length(body) BETWEEN 1 AND 131072)');

        // A page can point only at one of its own immutable revisions.
        Schema::table('content_items', function (Blueprint $table): void {
            $table->foreign(['id', 'draft_revision_id'], 'content_item_draft_own_revision_fk')
                ->references(['item_id', 'id'])->on('content_revisions')->restrictOnDelete();
            $table->foreign(['id', 'published_revision_id'], 'content_item_published_own_revision_fk')
                ->references(['item_id', 'id'])->on('content_revisions')->restrictOnDelete();
        });

        // Phase 1 has no destructive content-retention operation. Immutable means
        // UPDATE and DELETE are rejected by the database, not just the UI.
        DB::unprepared(<<<'SQL'
CREATE FUNCTION kern_reject_revision_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Kern content revisions are immutable' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER kern_content_revisions_immutable BEFORE UPDATE OR DELETE ON content_revisions
FOR EACH ROW EXECUTE FUNCTION kern_reject_revision_mutation();
SQL);
    }

    public function down(): void
    {
        DB::statement('DROP TRIGGER IF EXISTS kern_content_revisions_immutable ON content_revisions');
        DB::statement('DROP FUNCTION IF EXISTS kern_reject_revision_mutation()');
        Schema::table('content_items', function (Blueprint $table): void {
            $table->dropForeign('content_item_draft_own_revision_fk');
            $table->dropForeign('content_item_published_own_revision_fk');
        });
        Schema::dropIfExists('content_revisions');
        Schema::dropIfExists('content_items');
        DB::statement('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_kern_role_check');
        Schema::table('users', function (Blueprint $table): void {
            $table->dropColumn('kern_role');
        });
    }
};
