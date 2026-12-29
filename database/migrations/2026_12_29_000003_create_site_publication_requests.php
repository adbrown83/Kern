<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('site_publication_requests', function (Blueprint $table): void {
            $table->bigIncrements('sequence');
            $table->uuid('request_id')->unique();
            $table->uuid('snapshot_id');
            $table->string('kind', 12);
            $table->char('fingerprint',64);
            $table->text('snapshot');
            $table->char('theme_sha256',64);
            $table->char('image_sha256',64);
            $table->jsonb('media_metadata');
            $table->jsonb('selection');
            $table->jsonb('archive_ids');
            $table->string('source_release_id',64)->nullable();
            $table->foreignId('author_id')->constrained('users')->restrictOnDelete();
            $table->timestampTz('created_at')->useCurrent();
        });
        DB::statement("ALTER TABLE site_publication_requests ADD CONSTRAINT site_publication_kind_check CHECK(kind IN ('publish','rollback'))");
        Schema::create('site_publication_failures', function (Blueprint $table): void {
            $table->uuid('request_id')->primary();
            $table->foreign('request_id')->references('request_id')->on('site_publication_requests')->restrictOnDelete();
            $table->string('reason',64);
            $table->timestampTz('created_at')->useCurrent();
        });
        DB::statement('CREATE TRIGGER kern_publication_requests_immutable BEFORE UPDATE OR DELETE ON site_publication_requests FOR EACH ROW EXECUTE FUNCTION kern_reject_revision_mutation()');
    }
    public function down(): void { Schema::dropIfExists('site_publication_failures'); Schema::dropIfExists('site_publication_requests'); }
};
