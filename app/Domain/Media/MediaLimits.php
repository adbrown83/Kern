<?php

namespace App\Domain\Media;

use InvalidArgumentException;

/** Installation policy may lower, never raise, the independently tested hard ceilings. */
final readonly class MediaLimits
{
    public const HARD_UPLOAD_BYTES=8388608;
    public const HARD_DIMENSION=4096;
    public const HARD_PIXELS=16777216;

    private function __construct(public int $maxUploadBytes,public int $maxDimension,public int $maxPixels) {}

    public static function configured(): self
    {
        return new self(
            self::bounded(config('kern.media_limits.max_upload_bytes'),self::HARD_UPLOAD_BYTES),
            self::bounded(config('kern.media_limits.max_dimension'),self::HARD_DIMENSION),
            self::bounded(config('kern.media_limits.max_pixels'),self::HARD_PIXELS),
        );
    }

    private static function bounded(mixed $value,int $hard): int
    {
        if (is_string($value)) {
            // Canonical unsigned decimal only. Reject coercion, whitespace,
            // exponent notation, bool/null, overflow and untested higher caps.
            if (!preg_match('/\A[1-9][0-9]{0,7}\z/D',$value)) throw new InvalidArgumentException('Invalid media upload limit configuration.');
            $value=(int)$value;
        }
        if (!is_int($value)||$value<1||$value>$hard) throw new InvalidArgumentException('Invalid media upload limit configuration.');
        return $value;
    }

    public function resource(): array
    {
        return ['max_upload_bytes'=>$this->maxUploadBytes,'max_dimension'=>$this->maxDimension,'max_pixels'=>$this->maxPixels];
    }
}
