<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('content_type_registry', function(Blueprint $table):void {
            $table->string('type',32)->primary();
            $table->jsonb('fields');
            $table->jsonb('descriptor');
        });
        DB::statement("ALTER TABLE content_type_registry ADD CONSTRAINT content_type_registry_safe_id CHECK(type ~ '^[a-z][a-z0-9-]{0,31}$')");
        // Preserve actual historical rows from an earlier prototype schema;
        // only register optional legacy types when an existing item needs them.
        $definitions=[
            'page'=>[],
            'article'=>[['name'=>'summary','type'=>'string','required'=>true,'max_length'=>500],['name'=>'published_on','type'=>'date','required'=>true]],
            'service'=>[['name'=>'summary','type'=>'string','required'=>true,'max_length'=>500]],
            'staff'=>[['name'=>'role','type'=>'string','required'=>true,'max_length'=>160]],
        ];
        $needed=array_unique(array_merge(['page','article'],DB::table('content_items')->distinct()->pluck('type')->all()));
        foreach ($needed as $type) {
            $descriptor=['type'=>$type,'label'=>ucfirst($type),'plural_label'=>match($type){'staff'=>'Staff',default=>ucfirst($type).'s'},'path_prefix'=>match($type){'page'=>'/','article'=>'/news','staff'=>'/staff',default=>'/services'},'fields'=>$definitions[$type]];
            DB::table('content_type_registry')->insert(['type'=>$type,'fields'=>json_encode($definitions[$type],JSON_THROW_ON_ERROR),'descriptor'=>json_encode($descriptor,JSON_THROW_ON_ERROR)]);
        }
        DB::statement("ALTER TABLE content_items DROP CONSTRAINT content_items_type_check, ALTER COLUMN type TYPE varchar(32), ADD CONSTRAINT content_items_type_registry_fk FOREIGN KEY(type) REFERENCES content_type_registry(type) ON DELETE RESTRICT");
        DB::unprepared("CREATE FUNCTION kern_type_registry_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Registered type schema is immutable'; END; $$; CREATE TRIGGER kern_type_registry_immutable BEFORE UPDATE OR DELETE ON content_type_registry FOR EACH ROW EXECUTE FUNCTION kern_type_registry_immutable()");
    }
    public function down(): void { throw new RuntimeException('Restore a pre-registry backup for rollback.'); }
};
