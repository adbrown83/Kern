<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="csrf-token" content="{{ csrf_token() }}"><title>Kern sign in</title></head>
<body>
<main>
    <h1>Kern sign in</h1>
    <form method="post" action="{{ url('/login') }}">
        @csrf
        <label for="email">Email</label><input id="email" name="email" type="email" value="{{ old('email') }}" required autocomplete="username">
        <label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">
        @error('email') <p role="alert">{{ $message }}</p> @enderror
        @error('password') <p role="alert">{{ $message }}</p> @enderror
        <button type="submit">Sign in</button>
    </form>
</main>
</body></html>
