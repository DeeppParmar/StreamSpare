import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PY_DIR = os.path.join(ROOT, 'py')
if PY_DIR not in sys.path:
    sys.path.insert(0, PY_DIR)

from app.main import app as fastapi_app  # noqa: E402


class PrefixStripperASGI:
    def __init__(self, asgi_app, prefix: str = '/api/py'):
        self.app = asgi_app
        self.prefix = prefix

    async def __call__(self, scope, receive, send):
        if scope.get('type') in ('http', 'websocket'):
            path = scope.get('path', '')
            if path.startswith(self.prefix):
                new_path = path[len(self.prefix):] or '/'
                scope = {**scope, 'path': new_path}
        await self.app(scope, receive, send)


app = PrefixStripperASGI(fastapi_app)
