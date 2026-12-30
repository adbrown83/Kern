<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequireCurrentCredential;

use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;

final class KernSessionController extends Controller
{
    public function loginForm(): View|RedirectResponse
    {
        return Auth::check() ? redirect()->route(Auth::user()->kern_role==='viewer' ? 'kern.profile' : 'kern.admin') : view('kern.login');
    }

    public function login(Request $request): RedirectResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => ['required', 'string', 'max:1024'],
        ]);

        if (! Auth::attempt($credentials)) {
            throw ValidationException::withMessages(['email' => 'Invalid credentials.']);
        }

        $request->session()->regenerate();
        $request->session()->put(RequireCurrentCredential::KEY,RequireCurrentCredential::fingerprint(Auth::user()));

        return redirect()->route(Auth::user()->kern_role==='viewer' ? 'kern.profile' : 'kern.admin');
    }

    public function logout(Request $request): RedirectResponse
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login');
    }
}
