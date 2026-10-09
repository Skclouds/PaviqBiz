"""CSRF defence for cookie-authenticated requests.

Browsers attach an Origin header to cross-site (and same-site) state-changing requests. If one
is present and is neither an allowed frontend origin nor this API's own origin, the request is
rejected before any cookie is used. Requests without Origin (curl, server-to-server) carry no
browser cookies by accident, so they pass. SameSite=Lax cookies are the second layer.
"""

from collections.abc import Awaitable, Callable

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response
from starlette.types import ASGIApp

from app.core.exceptions import error_response

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


class OriginCheckMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: ASGIApp, allowed_origins: list[str]) -> None:
        super().__init__(app)
        self.allowed_origins = {o.rstrip("/") for o in allowed_origins}

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        origin = request.headers.get("origin")
        if request.method not in _SAFE_METHODS and origin:
            own_origin = f"{request.url.scheme}://{request.url.netloc}"
            if origin.rstrip("/") not in self.allowed_origins and origin != own_origin:
                return error_response(
                    403, "ORIGIN_NOT_ALLOWED", "This request was blocked for your security."
                )
        return await call_next(request)
