<?php
declare(strict_types=1);

namespace App\Domain\Publishing;

/** Frozen, selected local raster artifacts. No file reads, URL fetch, SVG or arbitrary paths. */
final class MediaAssetPolicy
{
    public const LEGACY='/fixtures/kern-sample.png';
    private const MIMES=['png'=>'image/png','jpg'=>'image/jpeg','webp'=>'image/webp'];
    private const TYPES=['image/png'=>IMAGETYPE_PNG,'image/jpeg'=>IMAGETYPE_JPEG,'image/webp'=>IMAGETYPE_WEBP];

    public static function isRegistered(string $path): bool {
        return preg_match('~\A/media/[a-f0-9]{64}/[a-f0-9]{64}\.(?:png|jpg|webp)\z~D',$path)===1;
    }
    public static function pathInfo(string $path): array {
        if (!preg_match('~\A/media/([a-f0-9]{64})/([a-f0-9]{64})\.(png|jpg|webp)\z~D',$path,$m)) self::reject('unsafe_media_url','Invalid registered media path.');
        return ['original_sha256'=>$m[1],'sha256'=>$m[2],'mime'=>self::MIMES[$m[3]]];
    }
    private static function keys(array $record,array $allowed): void {
        foreach (array_keys($record) as $key) if (!in_array($key,$allowed,true)) self::reject('invalid_assets','Unsupported frozen media record property.');
    }
    private static function dimensions(array $record): void {
        foreach (['width','height'] as $key) {
            if (!is_int($record[$key]??null)||$record[$key]<1||$record[$key]>4096) self::reject('invalid_media_dimensions','Invalid approved media dimensions.');
        }
    }
    /** Validate one immutable registered record, recursively checking only declared companion descriptors. */
    public static function registeredRecord(string $path,array $record): array {
        $info=self::pathInfo($path);
        self::keys($record,['id','width','height','mime','sha256','original_sha256','renditions']);
        self::dimensions($record);
        if (!is_int($record['id']??null)||$record['id']<1||($record['mime']??null)!==$info['mime']||($record['sha256']??null)!==$info['sha256']||($record['original_sha256']??null)!==$info['original_sha256']) self::reject('invalid_assets','Media identity, MIME or digest disagrees with registered path.');
        if (array_key_exists('renditions',$record)) {
            if ($record['sha256']!==$record['original_sha256']) self::reject('invalid_assets','Only a normalized original may declare renditions.');
            $rows=$record['renditions'];
            if (!is_array($rows)||!array_is_list($rows)||count($rows)>3) self::reject('invalid_assets','Malformed media renditions.');
            $seen=[]; $last=0;
            foreach ($rows as $row) {
                if (!is_array($row)) self::reject('invalid_assets','Malformed rendition descriptor.');
                self::keys($row,['path','width','height','mime','sha256']);
                self::dimensions($row);
                if (!is_string($row['path']??null)) self::reject('invalid_assets','Missing rendition path.');
                $ri=self::pathInfo($row['path']);
                if ($row['path']===$path||isset($seen[$row['path']])||$row['width']<=$last||!in_array($row['width'],[320,768,1280],true)
                    ||$row['width']>=$record['width']||abs($row['height']-(int)round($record['height']*$row['width']/$record['width']))>1
                    ||($row['mime']??null)!==$record['mime']||($row['mime']??null)!==$ri['mime']||($row['sha256']??null)!==$ri['sha256']||$ri['original_sha256']!==$record['original_sha256']) self::reject('invalid_assets','Rendition path/size/order/type does not match normalized original.');
                $last=$row['width']; $seen[$row['path']]=true;
            }
        }
        if ($record['sha256']===$record['original_sha256']) {
            $expected=array_values(array_filter([320,768,1280],fn(int $w)=>$w<$record['width']));
            if (array_column($record['renditions']??[],'width')!==$expected) self::reject('invalid_assets','Original lacks the exact required companion widths.');
        }
        return $record;
    }

    /** Canonical key ordering for comparison/fingerprints; legacy fixture accepted only explicitly. */
    public static function normalize(array $map): array {
        if (count($map)>256) self::reject('invalid_assets','Selected asset count exceeds limit.');
        foreach ($map as $path=>&$record) {
            if (!is_string($path)||!is_array($record)) self::reject('invalid_assets','Malformed media map.');
            if ($path===self::LEGACY) {
                self::keys($record,['id','width','height']);
                self::dimensions($record);
                if (isset($record['id'])&&(!is_int($record['id'])||$record['id']<1)) self::reject('invalid_media_id','Invalid fixture ID.');
            } else {
                self::registeredRecord($path,$record);
                if (isset($record['renditions'])) foreach ($record['renditions'] as &$row) {ksort($row,SORT_STRING);}
                unset($row);
            }
            ksort($record,SORT_STRING);
        }
        unset($record);
        ksort($map,SORT_STRING);
        foreach ($map as $path=>$record) {
            if ($path===self::LEGACY) continue;
            foreach ($record['renditions']??[] as $row) {
                $expected=$row; unset($expected['path']); $expected['id']=$record['id']; $expected['original_sha256']=$record['original_sha256']; ksort($expected,SORT_STRING);
                if (($map[$row['path']]??null)!==$expected) self::reject('invalid_assets','Rendition is missing or disagrees with its frozen record.');
            }
        }
        return $map;
    }

    /** Selected ordinary-body references must resolve to registered originals, not draft assets or companions. */
    public static function assertSelected(array $map,array $references): array {
        $map=self::normalize($map);$required=[];$ids=[];$companions=[];
        foreach ($map as $path=>$record) if ($path!==self::LEGACY) foreach ($record['renditions']??[] as $row) $companions[$row['path']]=true;
        foreach ($references as $ref) {
            $path=$ref['path']; $id=$ref['id'];
            if (!isset($map[$path])||($map[$path]['id']??null)!==$id) self::reject('invalid_media_id','Selected body image missing or mismatches the frozen media map.');
            if ($path!==self::LEGACY) {
                if (isset($companions[$path])||$map[$path]['sha256']!==$map[$path]['original_sha256']) self::reject('invalid_assets','Body must use its normalized original, not a rendition.');
                if (isset($ids[$id])&&$ids[$id]!==$path) self::reject('invalid_media_id','An image ID maps to conflicting originals.');
                $ids[$id]=$path;
            }
            $required[$path]=true;
            foreach ($map[$path]['renditions']??[] as $r) $required[$r['path']]=true;
        }
        // The existing explicit synthetic fixture may also be used in an approved
        // legacy layout. Only registered body media are subject to exact reachability.
        foreach ($map as $path=>$r) {
            if ($path!==self::LEGACY&&!isset($required[$path])) self::reject('invalid_assets','Unreferenced registered asset in selected release.');
        }
        return $map;
    }

    public static function validateBytes(array $map,array $bytes): void {
        $map=self::normalize($map);ksort($bytes,SORT_STRING);
        if (array_keys($map)!==array_keys($bytes)) self::reject('invalid_assets','Frozen media records and bytes must match exactly.');
        $total=0;
        foreach ($map as $path=>$record) {
            $raw=$bytes[$path];
            if (!is_string($raw)||$raw===''||strlen($raw)>8*1024*1024) self::reject('invalid_asset_bytes','Missing or oversized selected raster.');
            $total+=strlen($raw);
            if ($total>64*1024*1024) self::reject('invalid_asset_bytes','Selected raster bytes exceed release limit.');
            $mime=$path===self::LEGACY?'image/png':$record['mime'];
            if ($path===self::LEGACY && (strlen($raw)>2097152||!str_starts_with($raw,"\x89PNG\r\n\x1a\n"))) self::reject('invalid_asset_bytes','Invalid synthetic fixture bytes.');
            if ($path!==self::LEGACY&&hash('sha256',$raw)!==$record['sha256']) self::reject('invalid_asset_bytes','Registered raster digest mismatch.');
            $info=@getimagesizefromstring($raw);
            if ($info===false||$info[2]!==self::TYPES[$mime]||($info['mime']??null)!==$mime||$info[0]!==$record['width']||$info[1]!==$record['height']) self::reject('invalid_asset_bytes','Raster MIME or dimensions do not match immutable record.');
        }
    }

    private static function reject(string $reason,string $message): never {throw new RenderValidationException($reason,$message);}
}
