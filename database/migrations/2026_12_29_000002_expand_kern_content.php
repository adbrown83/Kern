<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('content_items', function (Blueprint $table): void {
            $table->dropUnique(['slug']);
            $table->string('type', 16)->default('page');
            $table->string('locale', 12)->default('en');
            $table->uuid('translation_group_id')->nullable();
            $table->string('status', 16)->default('active');
            $table->index(['type', 'status']);
        });
        DB::statement("ALTER TABLE content_items ADD CONSTRAINT content_items_type_check CHECK(type IN ('page','service','staff','article')), ADD CONSTRAINT content_items_status_check CHECK(status IN ('active','archived')), ADD CONSTRAINT content_items_locale_check CHECK(locale = 'en')");
        DB::statement('UPDATE content_items SET translation_group_id=id WHERE translation_group_id IS NULL');
        DB::statement('ALTER TABLE content_items ALTER COLUMN translation_group_id SET DEFAULT gen_random_uuid(), ALTER COLUMN translation_group_id SET NOT NULL');
        Schema::table('content_revisions', function (Blueprint $table): void {
            $table->string('path', 500)->default('/kern-fixture');
            $table->jsonb('fields')->default('{}');
            $table->jsonb('seo')->default('{}');
            $table->unsignedSmallInteger('schema_version')->default(1);
        });
        DB::statement("ALTER TABLE content_revisions ADD CONSTRAINT content_revision_schema_check CHECK(schema_version = 1), ADD CONSTRAINT content_revision_fields_object CHECK(jsonb_typeof(fields)='object'), ADD CONSTRAINT content_revision_seo_object CHECK(jsonb_typeof(seo)='object')");
        // Backfill original Phase 1 immutable rows in migration only; trigger stays
        // enabled for ordinary app/HTTP writes, including metadata updates.
        DB::statement('ALTER TABLE content_revisions DISABLE TRIGGER kern_content_revisions_immutable');
        DB::statement("UPDATE content_revisions r SET path='/' || i.slug FROM content_items i WHERE i.id=r.item_id");
        DB::statement('ALTER TABLE content_revisions ENABLE TRIGGER kern_content_revisions_immutable');
        Schema::create('content_routes', function (Blueprint $table): void {
            $table->string('path', 500)->primary();
            $table->foreignUuid('item_id')->constrained('content_items')->restrictOnDelete();
            $table->string('kind', 16);
            $table->boolean('ever_published')->default(false);
            $table->index('item_id');
        });
        DB::statement("ALTER TABLE content_routes ADD CONSTRAINT content_routes_kind_check CHECK(kind IN ('draft','retained'))");
        DB::statement("INSERT INTO content_routes(path,item_id,kind) SELECT r.path,i.id,'draft' FROM content_items i JOIN content_revisions r ON r.id=i.draft_revision_id");
        DB::statement("INSERT INTO content_routes(path,item_id,kind,ever_published) SELECT r.path,i.id,'retained',true FROM content_items i JOIN content_revisions r ON r.id=i.published_revision_id ON CONFLICT (path) DO UPDATE SET ever_published=true");
    }

    public function down(): void
    {
        throw new RuntimeException('Phase 2 content changes are not reversible without restoring a pre-upgrade backup.');
    }
};
