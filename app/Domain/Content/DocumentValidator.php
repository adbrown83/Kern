<?php

namespace App\Domain\Content;

interface DocumentValidator
{
    /**
     * Throw an actionable validation exception if canonical markup is malformed,
     * unsupported, or unsafe. Do not normalize or rewrite the supplied string.
     */
    public function validate(string $body): void;
}
