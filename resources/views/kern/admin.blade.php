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
    <div id="kern-app" data-page-id="{{ $pageId ?? '' }}" data-content-id="{{ $contentId ?? '' }}" data-layout-kind="{{ $layoutKind ?? '' }}" data-layout-id="{{ $layoutId ?? '' }}" data-layout-directory="{{ !empty($layoutDirectory) ? '1' : '' }}" data-media-directory="{{ !empty($mediaDirectory) ? '1' : '' }}" data-users-directory="{{ !empty($usersDirectory) ? '1' : '0' }}" data-can-manage-users="{{ \Illuminate\Support\Facades\Gate::allows('kern.manage-users') ? '1' : '0' }}" data-can-view-media="{{ \Illuminate\Support\Facades\Gate::allows('kern.view-media') ? '1' : '0' }}">
        <p role="status">Opening the editor…</p>
    </div>
    <form method="post" action="{{ route('logout') }}" class="kern-session-actions">
        @csrf
        <button type="submit">Sign out</button>
    </form>
</body>
</html>
