<?php

namespace App\Domain\Media;

use App\Domain\Content\RouteRegistry;
use App\Domain\Publishing\BlockRenderer;
use App\Domain\Publishing\RenderValidationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use stdClass;

/** Installation-local immutable approved raster library, no public uploads. */
final class MediaRepository
{
    public const MAX_ASSETS=500;
    public const MAX_LIBRARY_BYTES=268435456;

    public static function extension(string $mime): string
    {
        return match($mime){'image/png'=>'png','image/jpeg'=>'jpg','image/webp'=>'webp',default=>throw new RuntimeException('Unsupported approved media MIME.')};
    }
    public static function path(string $original,string $sha,string $mime): string
    {
        foreach ([$original,$sha] as $value) if (!preg_match('/^[a-f0-9]{64}$/D',$value)) throw new RuntimeException('Invalid approved media digest.');
        return '/media/'.$original.'/'.$sha.'.'.self::extension($mime);
    }

    /** @return array{item:array,created:bool} */
    public function import(array $processed,string $title,string $defaultAlt,int $author): array
    {
        return DB::transaction(function() use($processed,$title,$defaultAlt,$author) {
            RouteRegistry::lock(); // serialize quota, media identity and release freeze
            $primary=$processed['primary'];
            $existing=DB::table('media_assets')->where('original_sha256',$primary['sha256'])->first();
            if ($existing) return ['item'=>$this->show((int)$existing->id),'created'=>false];
            $count=DB::table('media_assets')->count();
            self::assertCapacity($count,0,0);
            $records=[$primary,...$processed['renditions']];
            $new=[];
            foreach ($records as $record) {
                if (!hash_equals($record['sha256'],hash('sha256',$record['bytes']))||strlen($record['bytes'])!==$record['size']) throw new RuntimeException('Raster processor returned inconsistent bytes.');
                $old=DB::table('media_blobs')->where('sha256',$record['sha256'])->first(['width','height','mime','size']);
                if ($old) {
                    if ((int)$old->width!==$record['width']||(int)$old->height!==$record['height']||$old->mime!==$record['mime']||(int)$old->size!==$record['size']) throw new RuntimeException('Approved byte identity collision.');
                } else $new[$record['sha256']]=$record;
            }
            self::assertCapacity($count,(int)DB::table('media_blobs')->sum('size'),array_sum(array_column($new,'size')));
            foreach ($new as $record) {
                DB::insert('INSERT INTO media_blobs (sha256,mime,width,height,size,bytes) VALUES (?,?,?,?,?,decode(?,\'base64\'))',
                    [$record['sha256'],$record['mime'],$record['width'],$record['height'],$record['size'],base64_encode($record['bytes'])]);
            }
            $assetId=(int)DB::table('media_assets')->insertGetId(['original_sha256'=>$primary['sha256'],'title'=>$title,'default_alt'=>$defaultAlt,'author_id'=>$author]);
            if ($assetId<1||$assetId>9007199254740991) throw new RuntimeException('Media identifier exceeds native editor bounds.');
            foreach ($processed['renditions'] as $record) DB::table('media_renditions')->insert(['asset_id'=>$assetId,'sha256'=>$record['sha256'],'width'=>$record['width']]);
            return ['item'=>$this->show($assetId),'created'=>true];
        });
    }

    private function query()
    {
        return DB::table('media_assets as a')->join('media_blobs as b','b.sha256','=','a.original_sha256')
            ->leftJoin('media_retirements as r','r.asset_id','=','a.id')
            ->select('a.id','a.title','a.default_alt','a.original_sha256','a.created_at','b.mime','b.width','b.height','r.created_at as retired_at');
    }

    public function list(string $q,string $status,int $page,int $pageSize): array
    {
        $query=$this->query();
        if ($status==='active') $query->whereNull('r.asset_id');
        if ($status==='retired') $query->whereNotNull('r.asset_id');
        if ($q!=='') {
            $term='%'.strtr($q,['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
            $query->where(fn($where)=>$where->whereRaw("a.title ILIKE ? ESCAPE '!'",[$term])->orWhereRaw("a.default_alt ILIKE ? ESCAPE '!'",[$term]));
        }
        $total=(clone $query)->count();
        $lastPage=max(1,(int)ceil($total/$pageSize));$page=min($page,$lastPage);
        $rows=$query->orderByDesc('a.created_at')->orderByDesc('a.id')->offset(($page-1)*$pageSize)->limit($pageSize)->get();
        $renditions=$this->renditions(array_map('intval',$rows->pluck('id')->all()));
        return ['items'=>$rows->map(fn($row)=>$this->resource($row,$renditions[(int)$row->id]??[]))->all(),'pagination'=>[
            'page'=>$page,'per_page'=>$pageSize,'total'=>$total,'last_page'=>$lastPage,
        ]];
    }

    private function renditions(array $ids): array
    {
        if ($ids===[]) return [];
        $grouped=[];
        foreach (DB::table('media_renditions as r')->join('media_blobs as b','b.sha256','=','r.sha256')->whereIn('r.asset_id',$ids)
            ->orderBy('r.width')->get(['r.asset_id','b.sha256','b.mime','b.width','b.height']) as $row) {
            $grouped[(int)$row->asset_id][]=$row;
        }
        return $grouped;
    }

    public function show(int $id): array
    {
        $row=$this->query()->where('a.id',$id)->first();
        abort_if(!$row,404);
        return $this->resource($row,$this->renditions([$id])[$id]??[]);
    }

    private function resource(stdClass $row,array $renditions): array
    {
        return ['id'=>(int)$row->id,'title'=>$row->title,'default_alt'=>$row->default_alt,'mime'=>$row->mime,
            'width'=>(int)$row->width,'height'=>(int)$row->height,'original_sha256'=>$row->original_sha256,
            'src'=>self::path($row->original_sha256,$row->original_sha256,$row->mime),'retired'=>$row->retired_at!==null,'created_at'=>$row->created_at,
            'renditions'=>array_map(fn($r)=>['path'=>self::path($row->original_sha256,$r->sha256,$r->mime),'width'=>(int)$r->width,'height'=>(int)$r->height,'mime'=>$r->mime,'sha256'=>$r->sha256],$renditions),
        ];
    }

    public function retire(int $id,int $author): array
    {
        return DB::transaction(function() use($id,$author) {
            RouteRegistry::lock();
            abort_unless(DB::table('media_assets')->where('id',$id)->exists(),404);
            DB::table('media_retirements')->insertOrIgnore(['asset_id'=>$id,'author_id'=>$author]);
            return $this->show($id);
        });
    }

    /** No arbitrary raw-blob lookup: prove membership in original asset first. */
    public function readRendition(string $original,string $sha,string $extension): ?array
    {
        if (!preg_match('/^[a-f0-9]{64}$/D',$original)||!preg_match('/^[a-f0-9]{64}$/D',$sha)||!in_array($extension,['png','jpg','webp'],true)) return null;
        $asset=DB::table('media_assets')->where('original_sha256',$original)->first(['id']);
        if (!$asset || ($sha!==$original&&!DB::table('media_renditions')->where('asset_id',$asset->id)->where('sha256',$sha)->exists())) return null;
        $row=DB::table('media_blobs')->where('sha256',$sha)->select('mime','width','height','size')->selectRaw("encode(bytes,'base64') as encoded")->first();
        if (!$row||self::extension($row->mime)!==$extension) return null;
        $bytes=base64_decode($row->encoded,true);
        if (!is_string($bytes)||strlen($bytes)!==(int)$row->size||!hash_equals($sha,hash('sha256',$bytes))) throw new RuntimeException('Stored immutable media verification failed.');
        return ['bytes'=>$bytes,'mime'=>$row->mime,'width'=>(int)$row->width,'height'=>(int)$row->height,'id'=>(int)$asset->id];
    }

    /** Exact primary + companions for referenced body images, plus approved demo fixture if configured. */
    public function mapForBodies(array $bodies): array
    {
        $media=config('kern.fixture_media',[]);
        $seen=[];
        foreach ($bodies as $body) foreach (app(BlockRenderer::class)->mediaReferences($body) as $ref) {
            $path=$ref['path'];$id=$ref['id'];
            if (isset($media[$path])&&!str_starts_with($path,'/media/')) continue;
            if (isset($seen[$path])) { if ($seen[$path]!==$id) throw new RenderValidationException('invalid_media_id','Conflicting media identifier.'); continue; }
            $seen[$path]=$id;
            if (!is_int($id)||$id<1||!preg_match('~^/media/([a-f0-9]{64})/\1\.(?:png|jpg|webp)$~D',$path,$m)) throw new RenderValidationException('unsafe_media_url','Image must reference an approved primary media item.');
            $row=$this->query()->where('a.id',$id)->where('a.original_sha256',$m[1])->first();
            if (!$row) throw new RenderValidationException('invalid_media_id','Image ID or source not approved.');
            $item=$this->resource($row,$this->renditions([$id])[$id]??[]);
            if ($item['src']!==$path) throw new RenderValidationException('invalid_media_id','Image source does not match approved primary format.');
            $base=['id'=>$id,'original_sha256'=>$item['original_sha256']];
            $media[$path]=$base+['width'=>$item['width'],'height'=>$item['height'],'mime'=>$item['mime'],'sha256'=>$item['original_sha256'],'renditions'=>$item['renditions']];
            foreach ($item['renditions'] as $rendition) {
                $comp=$rendition;$compPath=$comp['path'];unset($comp['path']);
                $media[$compPath]=$base+$comp;
            }
        }
        ksort($media,SORT_STRING);
        return $media;
    }

    /** Read only frozen approved map's exact referenced bytes, verify each. */
    public function bytesForMap(array $media,?string $legacyBytes=null): array
    {
        $out=[];$total=0;
        foreach($media as $path=>$record) {
            if ($path==='/fixtures/kern-sample.png'&&($legacyBytes!==null||isset(config('kern.fixture_media',[])[$path]))) {
                $bytes=$legacyBytes??file_get_contents(public_path(ltrim($path,'/')));
                if (!is_string($bytes)) throw new RuntimeException('Demo fixture unavailable.');
            } elseif (preg_match('~^/media/([a-f0-9]{64})/([a-f0-9]{64})\.(png|jpg|webp)$~D',$path,$m)) {
                $actual=$this->readRendition($m[1],$m[2],$m[3]);
                if (!$actual||!hash_equals($record['sha256'],$m[2])||$record['original_sha256']!==$m[1]||$actual['id']!==$record['id']||$actual['width']!==$record['width']||$actual['height']!==$record['height']||$actual['mime']!==$record['mime']) throw new RuntimeException('Frozen media cannot be verified.');
                $bytes=$actual['bytes'];
            } else throw new RuntimeException('Unknown frozen media path.');
            $total+=strlen($bytes);
            if (count($out)>=256||$total>67108864) throw new RuntimeException('Selected media exceeds release bounds.');
            $out[$path]=$bytes;
        }
        return $out;
    }

    public static function assertCapacity(int $assetCount,int $existingBytes,int $newBytes): void
    {
        if ($assetCount<0||$existingBytes<0||$newBytes<0) throw new RuntimeException('Invalid media quota accounting.');
        if ($assetCount>=self::MAX_ASSETS) throw ValidationException::withMessages(['file'=>'Library asset limit reached.']);
        if ($existingBytes>self::MAX_LIBRARY_BYTES||$newBytes>self::MAX_LIBRARY_BYTES-$existingBytes)
            throw ValidationException::withMessages(['file'=>'Library byte limit reached.']);
    }
}
