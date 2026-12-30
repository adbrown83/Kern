<?php

namespace Tests;

use App\Http\Middleware\RequireCurrentCredential;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    // Existing native tests emulate an authenticated actor; seed the same marker a real login does.
    public function actingAs(Authenticatable $user, $guard = null)
    {
        parent::actingAs($user,$guard);
        $this->withSession([RequireCurrentCredential::KEY=>RequireCurrentCredential::fingerprint($user)]);
        return $this;
    }
}
