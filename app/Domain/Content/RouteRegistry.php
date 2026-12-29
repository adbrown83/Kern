<?php

namespace App\Domain\Content;

use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class RouteRegistry
{
    // All registry writes and snapshot capture/commit must take this site-wide
    // transaction advisory lock before row locks, including Phase 1 aliases.
    public static function lock(): void { DB::select('SELECT pg_advisory_xact_lock(527164, 1)'); }

    public static function validatePath(string $path, string $key='path', bool $system404=false): string
    {
        try {
            return \App\Domain\Publishing\SiteRoutePolicy::path($path,$system404);
        } catch (\App\Domain\Publishing\RenderValidationException $e) {
            throw ValidationException::withMessages([$key=>$e->getMessage()]);
        }
    }

    public static function reserve(string $itemId, string $new, ?string $old, ?string $published): void
    {
        $claimed = DB::table('content_routes')->where('path',$new)->first();
        if ($claimed && $claimed->item_id!==$itemId) {
            throw ValidationException::withMessages(['path'=>'This path is already reserved.']);
        }
        if ($old!==null && $old!==$new) {
            $oldRow=DB::table('content_routes')->where('path',$old)->where('item_id',$itemId)->first();
            if ($old===$published || ($oldRow && ($oldRow->kind==='retained' || $oldRow->ever_published))) {
                DB::table('content_routes')->where('path',$old)->update(['kind'=>'retained']);
            } else {
                DB::table('content_routes')->where('path',$old)->where('item_id',$itemId)->delete();
            }
        }
        DB::table('content_routes')->upsert([['path'=>$new,'item_id'=>$itemId,'kind'=>'draft']],['path'],['kind']);
    }
}
