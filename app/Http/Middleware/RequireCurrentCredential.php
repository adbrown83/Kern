<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/** Bind a real login to the account's current credential without storing its raw hash. */
final class RequireCurrentCredential
{
    public const KEY = 'kern_auth_credential';

    public static function fingerprint(Authenticatable $user): string
    {
        return Auth::guard('web')->hashPasswordForCookie((string)$user->getAuthIdentifier().':'.$user->getAuthPassword());
    }

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $stored = $request->session()->get(self::KEY);
        // Never initialize a missing marker on an authenticated request.
        if (!$user || !$user->getAuthPassword() || !is_string($stored) || !hash_equals(self::fingerprint($user),$stored)) {
            Auth::guard('web')->logoutCurrentDevice();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
            throw new AuthenticationException('Unauthenticated.',['web'],route('login'));
        }
        return $next($request);
    }
}
