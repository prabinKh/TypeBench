import mimetypes
from pathlib import Path

from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, Http404, JsonResponse
from django.urls import include, path, re_path

EXPLICIT_MIME_TYPES = {
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
}


def serve_spa_or_dist_asset(request, asset_path: str = ''):
    dist_dir = Path(settings.PROJECT_ROOT) / 'dist'
    if asset_path:
        candidate = (dist_dir / asset_path).resolve()
        if str(candidate).startswith(str(dist_dir.resolve())) and candidate.is_file():
            ext = candidate.suffix.lower()
            content_type = (
                EXPLICIT_MIME_TYPES.get(ext)
                or mimetypes.guess_type(str(candidate))[0]
                or 'application/octet-stream'
            )
            return FileResponse(open(candidate, 'rb'), content_type=content_type)

    index_file = dist_dir / 'index.html'
    if not index_file.is_file():
        if not asset_path:
            return JsonResponse(
                {
                    'ok': True,
                    'service': 'TypeBench Backend API',
                    'backend': 'django',
                    'database': 'sqlite3',
                    'endpoints': {
                        'health': '/api/health',
                        'admin': '/admin/',
                    },
                }
            )
        raise Http404('Frontend build (dist/index.html) not found.')
    return FileResponse(open(index_file, 'rb'), content_type='text/html; charset=utf-8')


urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', include('api.urls')),
    re_path(r'^(?P<asset_path>.*)$', serve_spa_or_dist_asset, name='spa-fallback'),
]
