<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        // Bounded local prototype: bytes and registry live in the same
        // installation database, no mutable public upload directory.
        Schema::create('media_blobs', function(Blueprint $t):void {
            $t->char('sha256',64)->primary();
            $t->string('mime',32); $t->unsignedInteger('width'); $t->unsignedInteger('height');
            $t->unsignedInteger('size'); $t->binary('bytes');
            $t->timestampTz('created_at')->useCurrent();
        });
        DB::statement("ALTER TABLE media_blobs ADD CONSTRAINT media_blobs_shape CHECK(sha256 ~ '^[a-f0-9]{64}$' AND mime IN ('image/png','image/jpeg','image/webp') AND width BETWEEN 1 AND 4096 AND height BETWEEN 1 AND 4096 AND size BETWEEN 1 AND 8388608 AND octet_length(bytes)=size)");
        Schema::create('media_assets',function(Blueprint $t):void {
            $t->id(); $t->char('original_sha256',64)->unique();
            $t->string('title',200); $t->string('default_alt',500)->default('');
            $t->foreignId('author_id')->constrained('users')->restrictOnDelete();
            $t->timestampTz('created_at')->useCurrent();
            $t->foreign('original_sha256')->references('sha256')->on('media_blobs')->restrictOnDelete();
        });
        Schema::create('media_renditions',function(Blueprint $t):void {
            $t->foreignId('asset_id')->constrained('media_assets')->restrictOnDelete();
            $t->char('sha256',64); $t->unsignedInteger('width');
            $t->primary(['asset_id','width']); $t->unique(['asset_id','sha256']);
            $t->foreign('sha256')->references('sha256')->on('media_blobs')->restrictOnDelete();
        });
        DB::statement('ALTER TABLE media_renditions ADD CONSTRAINT media_renditions_width CHECK(width BETWEEN 1 AND 4096)');
        Schema::create('media_retirements',function(Blueprint $t):void {
            $t->foreignId('asset_id')->primary()->constrained('media_assets')->restrictOnDelete();
            $t->foreignId('author_id')->constrained('users')->restrictOnDelete();
            $t->timestampTz('created_at')->useCurrent();
        });
        foreach (['media_blobs','media_assets','media_renditions','media_retirements'] as $table) DB::statement('CREATE TRIGGER kern_'.$table.'_immutable BEFORE UPDATE OR DELETE ON '.$table.' FOR EACH ROW EXECUTE FUNCTION kern_reject_revision_mutation()');
    }
    public function down():void { throw new RuntimeException('Restore a backup to remove immutable media history.'); }
};
