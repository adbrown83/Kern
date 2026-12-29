<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>Kern editor</title>
    @vite('resources/js/kern/main.tsx')
</head>
<body>
    <form method="post" action="{{ route('logout') }}" class="kern-session-actions">
        @csrf
        <button type="submit">Sign out</button>
    </form>
    <div id="kern-app" data-page-id="{{ $pageId }}">
        <p role="status">Opening the editor…</p>
    </div>
</body>
</html>
