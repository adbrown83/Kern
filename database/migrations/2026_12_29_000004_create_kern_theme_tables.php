<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('users',fn(Blueprint $table)=>$table->boolean('kern_layout_edit')->default(false));
        Schema::table('content_revisions',fn(Blueprint $table)=>$table->string('template_id',64)->nullable());

        Schema::create('theme_versions',function(Blueprint $table): void {
            $table->string('theme_id',64); $table->string('version',64);
            $table->char('digest',64);
            // Exact validated package JSON retains manifest and all raw UTF-8
            // source bytes; do not use a mutable filesystem lookup at publish.
            $table->text('package');
            $table->timestampTz('installed_at')->useCurrent();
            $table->primary(['theme_id','version']);
        });
        Schema::create('layout_entries',function(Blueprint $table): void {
            $table->string('theme_id',64); $table->string('kind',12); $table->string('entry_id',64);
            $table->uuid('draft_revision_id')->nullable(); $table->uuid('published_revision_id')->nullable();
            $table->timestampsTz();
            $table->primary(['theme_id','kind','entry_id']);
        });
        Schema::create('layout_revisions',function(Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('theme_id',64); $table->string('kind',12); $table->string('entry_id',64);
            $table->string('mode',12);
            $table->string('base_theme_version',64); $table->char('base_source_sha256',64);
            $table->text('body'); $table->unsignedSmallInteger('contract_version');
            $table->foreignId('author_id')->constrained('users')->restrictOnDelete();
            $table->timestampTz('created_at')->useCurrent();
            $table->unique(['theme_id','kind','entry_id','id'],'layout_revision_identity');
            $table->foreign(['theme_id','kind','entry_id'],'layout_revision_entry_fk')->references(['theme_id','kind','entry_id'])->on('layout_entries')->restrictOnDelete();
            $table->foreign(['theme_id','base_theme_version'],'layout_revision_theme_fk')->references(['theme_id','version'])->on('theme_versions')->restrictOnDelete();
            $table->index(['theme_id','kind','entry_id','created_at'],'layout_revision_history_index');
        });
        DB::statement("ALTER TABLE layout_entries ADD CONSTRAINT layout_entry_kind_check CHECK(kind IN ('template','part'))");
        DB::statement("ALTER TABLE layout_revisions ADD CONSTRAINT layout_revision_mode_check CHECK(mode IN ('override','default')), ADD CONSTRAINT layout_revision_contract_check CHECK(contract_version=1), ADD CONSTRAINT layout_revision_body_size CHECK(octet_length(body) BETWEEN 1 AND 131072)");
        Schema::table('layout_entries',function(Blueprint $table): void {
            $table->foreign(['theme_id','kind','entry_id','draft_revision_id'],'layout_entry_draft_own_fk')
                ->references(['theme_id','kind','entry_id','id'])->on('layout_revisions')->restrictOnDelete();
            $table->foreign(['theme_id','kind','entry_id','published_revision_id'],'layout_entry_live_own_fk')
                ->references(['theme_id','kind','entry_id','id'])->on('layout_revisions')->restrictOnDelete();
        });
        DB::statement('CREATE TRIGGER kern_theme_versions_immutable BEFORE UPDATE OR DELETE ON theme_versions FOR EACH ROW EXECUTE FUNCTION kern_reject_revision_mutation()');
        DB::statement('CREATE TRIGGER kern_layout_revisions_immutable BEFORE UPDATE OR DELETE ON layout_revisions FOR EACH ROW EXECUTE FUNCTION kern_reject_revision_mutation()');

        Schema::table('site_publication_requests',function(Blueprint $table): void {
            $table->jsonb('layout_selection')->default('[]');
            $table->string('requested_theme_version',64)->nullable();
            // Freeze exact approved binary media fixture as base64 text. Theme
            // source and assets are already in the immutable snapshot package.
            $table->text('frozen_image_base64')->nullable();
        });
    }
    public function down(): void { throw new RuntimeException('Restore a pre-upgrade backup to remove immutable theme and layout history.'); }
};
