<?php

namespace App\Domain\Media;

use Illuminate\Validation\ValidationException;
use Symfony\Component\Process\Process;
use Symfony\Component\Process\Exception\ProcessTimedOutException;

/** Bounded single-frame raster decoder; argv paths are generated locally. */
final class ImageProcessor
{
    public const MAX_BYTES=MediaLimits::HARD_UPLOAD_BYTES;
    public const MAX_DIMENSION=MediaLimits::HARD_DIMENSION;
    public const MAX_PIXELS=MediaLimits::HARD_PIXELS;
    public const WIDTHS=[320,768,1280];

    /** @return array{primary:array,renditions:array} Sanitized bytes only. */
    public function process(string $input): array
    {
        $limits=MediaLimits::configured();
        $meta=$this->inspect($input,$limits);
        $coder=$meta['coder'];
        $dir=sys_get_temp_dir().'/kern-media-'.bin2hex(random_bytes(16));
        if (!mkdir($dir,0700)) throw new \RuntimeException('Unable to create private image processing directory.');
        try {
            $in=$dir.'/input'; $primaryPath=$dir.'/primary';
            if (file_put_contents($in,$input,LOCK_EX)!==strlen($input)) throw new \RuntimeException('Unable to stage raster.');
            chmod($in,0600);
            // The decoder cannot use an uploaded name as an option/coder or path.
            $this->singleFrame($dir,$coder,$in,$meta,$limits);
            $this->convert($dir,$coder,$in,$primaryPath,null,true,$limits);
            $primary=$this->readOutput($primaryPath,$meta['mime'],$limits);
            $this->singleFrame($dir,$coder,$primaryPath,$primary,$limits);
            $renditions=[];
            foreach (self::WIDTHS as $width) {
                if ($width >= $primary['width']) continue;
                $out=$dir.'/rendition-'.$width;
                $this->convert($dir,$coder,$primaryPath,$out,$width,false,$limits);
                $record=$this->readOutput($out,$meta['mime'],$limits);
                if ($record['width']!==$width || abs($record['height']-(int)round($primary['height']*$width/$primary['width']))>1) $this->invalid('Rendition dimensions do not match original.');
                $renditions[]=$record;
            }
            return ['primary'=>$primary,'renditions'=>$renditions];
        } finally {
            // Only a randomly named directory created by this invocation.
            foreach (new \FilesystemIterator($dir,\FilesystemIterator::SKIP_DOTS) as $child) {
                if ($child->isFile()||$child->isLink()) @unlink($child->getPathname());
            }
            @rmdir($dir);
        }
    }

    private function inspect(string $bytes,MediaLimits $limits,?string $requiredMime=null): array
    {
        $size=strlen($bytes);
        $byteLimit=$requiredMime===null?$limits->maxUploadBytes:self::MAX_BYTES;
        if ($size<16||$size>$byteLimit) $this->invalid('Image must be a nonempty raster up to '.$byteLimit.' bytes.');
        $mime=(new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
        $info=@getimagesizefromstring($bytes);
        $allowed=['image/png'=>[IMAGETYPE_PNG,'PNG'],'image/jpeg'=>[IMAGETYPE_JPEG,'JPEG'],'image/webp'=>[IMAGETYPE_WEBP,'WEBP']];
        if (!is_string($mime)||!isset($allowed[$mime])||$info===false||$info[2]!==$allowed[$mime][0]||($requiredMime!==null&&$mime!==$requiredMime)) $this->invalid('Only genuine PNG, JPEG or WebP raster bytes are supported.');
        if ($info[0]<1||$info[1]<1||$info[0]>$limits->maxDimension||$info[1]>$limits->maxDimension||$info[0]*$info[1]>$limits->maxPixels) $this->invalid('Image dimensions exceed '.$limits->maxDimension.' pixels per side or '.$limits->maxPixels.' total pixels.');
        $this->validateContainer($bytes,$mime);
        return ['mime'=>$mime,'coder'=>$allowed[$mime][1],'width'=>$info[0],'height'=>$info[1],'size'=>$size];
    }

    /** Reject structural animation and trailing payloads before decoding. */
    private function validateContainer(string $bytes,string $mime): void
    {
        $n=strlen($bytes);
        if ($mime==='image/jpeg') {
            if (!str_starts_with($bytes,"\xff\xd8")||!str_ends_with($bytes,"\xff\xd9")) $this->invalid('Malformed JPEG.');
            return;
        }
        if ($mime==='image/png') {
            if (!str_starts_with($bytes,"\x89PNG\r\n\x1a\n")) $this->invalid('Malformed PNG.');
            $p=8;$chunks=0;
            while ($p+12<=$n) {
                if (++$chunks>4096) $this->invalid('Image container has too many chunks.');
                $len=unpack('N',substr($bytes,$p,4))[1];$tag=substr($bytes,$p+4,4);
                if ($len>$n-$p-12||($p===8&&($tag!=='IHDR'||$len!==13))) $this->invalid('Malformed PNG chunk.');
                if (in_array($tag,['acTL','fcTL','fdAT'],true)) $this->invalid('Animated images are not supported.');
                $p+=12+$len;
                if ($tag==='IEND') {if ($len!==0||$p!==$n) $this->invalid('Malformed or trailing PNG data.');return;}
            }
            $this->invalid('PNG is missing a complete end chunk.');
        }
        if (substr($bytes,0,4)!=='RIFF'||substr($bytes,8,4)!=='WEBP'||unpack('V',substr($bytes,4,4))[1]!==$n-8) $this->invalid('Malformed WebP container.');
        $p=12;$chunks=0;
        while ($p+8<=$n) {
            if (++$chunks>4096) $this->invalid('Image container has too many chunks.');
            $tag=substr($bytes,$p,4);$len=unpack('V',substr($bytes,$p+4,4))[1];
            if ($len>$n-$p-8||$len+($len%2)>$n-$p-8) $this->invalid('Malformed WebP chunk.');
            if (in_array($tag,['ANIM','ANMF'],true)||($tag==='VP8X'&&$len>0&&(ord($bytes[$p+8])&2))) $this->invalid('Animated images are not supported.');
            $p+=8+$len+($len%2);
        }
        if ($p!==$n) $this->invalid('Malformed or trailing WebP data.');
    }

    private function run(string $dir,array $arguments): string
    {
        $binary=config('kern.media_magick_binary');
        if (!is_string($binary)||!str_starts_with($binary,'/')||!is_executable($binary)) throw new \RuntimeException('Approved raster decoder unavailable.');
        // Explicit argv, no shell, no user supplied file names or options.
        $process=new Process([$binary,...$arguments],$dir,[
            'MAGICK_CONFIGURE_PATH'=>base_path('config/media-policy'),
            'MAGICK_TEMPORARY_PATH'=>$dir,'HOME'=>$dir,
        ]);
        $process->setTimeout(25);
        try {$process->run();}
        catch (ProcessTimedOutException) {$this->invalid('Image decoding exceeded the resource limit.');}
        if (!$process->isSuccessful()) $this->invalid('Image decoder rejected the raster or exceeded a resource limit.');
        // Keep process output bounded and never expose stderr/path details.
        $out=$process->getOutput();if (strlen($out)>4096) $this->invalid('Unexpected image decoder response.');
        return $out;
    }

    private function limits(MediaLimits $policy): array
    {
        return ['-limit','memory','128MiB','-limit','map','256MiB','-limit','disk','512MiB','-limit','area',(string)$policy->maxPixels,'-limit','width',(string)$policy->maxDimension,'-limit','height',(string)$policy->maxDimension,'-limit','list-length','2','-limit','thread','1','-limit','time','20'];
    }

    private function singleFrame(string $dir,string $coder,string $path,array $expected,MediaLimits $policy): void
    {
        $out=trim($this->run($dir,['identify',...$this->limits($policy),'-ping','-format',"%m|%w|%h|%n\n",$coder.':'.$path]));
        if (!preg_match('/\A(PNG|JPEG|WEBP)\|([0-9]+)\|([0-9]+)\|1\z/D',$out,$m)||$m[1]!==$coder||(int)$m[2]!==$expected['width']||(int)$m[3]!==$expected['height']) $this->invalid('Image must be one valid static raster frame.');
    }

    private function convert(string $dir,string $coder,string $input,string $output,?int $width,bool $orient,MediaLimits $policy): void
    {
        $args=[...$this->limits($policy),$coder.':'.$input];
        if ($orient) $args[]='-auto-orient';
        array_push($args,'-strip','-colorspace','sRGB','-depth','8');
        if ($width!==null) array_push($args,'-resize',$width.'x>');
        if ($coder==='JPEG'||$coder==='WEBP') array_push($args,'-quality','88');
        if ($coder==='PNG') array_push($args,'-define','png:exclude-chunk=date,time,EXIF');
        $args[]=$coder.':'.$output;
        $this->run($dir,$args);
    }

    private function readOutput(string $path,string $mime,MediaLimits $policy): array
    {
        if (!is_file($path)||is_link($path)||filesize($path)>self::MAX_BYTES) $this->invalid('Decoded rendition exceeds the output limit.');
        $data=file_get_contents($path,false,null,0,self::MAX_BYTES+1);
        if (!is_string($data)) $this->invalid('Decoded rendition missing.');
        $meta=$this->inspect($data,$policy,$mime);
        unset($meta['coder']);
        return $meta+['sha256'=>hash('sha256',$data),'bytes'=>$data];
    }

    private function invalid(string $message): never { throw ValidationException::withMessages(['file'=>$message]); }
}
