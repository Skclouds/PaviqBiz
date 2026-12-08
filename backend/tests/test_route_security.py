"""Guards against shipping an endpoint that forgot its auth dependency."""

from collections.abc import Iterator, Sequence
from typing import Any

from fastapi import FastAPI
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from app.api.dependencies import get_auth_context

# The only routes anyone may call without a session.
PUBLIC = {
    ("GET", "/api/v1/"),  # API name and version
    ("POST", "/api/v1/auth/signup"),
    ("POST", "/api/v1/auth/login"),
    ("POST", "/api/v1/auth/refresh"),
    ("POST", "/api/v1/auth/logout"),
    # Android app sign-in (M1): same AuthService as above, tokens in the body instead of cookies.
    ("POST", "/api/v1/auth/mobile/signup"),
    ("POST", "/api/v1/auth/mobile/login"),
    ("POST", "/api/v1/auth/mobile/refresh"),
    ("POST", "/api/v1/auth/mobile/logout"),
    # Phase 13: opened from emailed links, often on another device. Each needs a single-use
    # token (or, for "forgot", only sends an email and answers the same either way).
    ("POST", "/api/v1/auth/verify-email"),
    ("POST", "/api/v1/auth/password/forgot"),
    ("POST", "/api/v1/auth/password/reset"),
    ("POST", "/api/v1/invitations/preview"),
    ("POST", "/api/v1/invitations/accept"),  # signed-in users are recognised if present
    # Phase 17: called by Meta. The path holds a per-business random key; GET needs the
    # business's verify token, POST an HMAC-SHA256 signature with its app secret.
    ("GET", "/api/v1/webhooks/whatsapp/{key}"),
    ("POST", "/api/v1/webhooks/whatsapp/{key}"),
    # Phase 19: called by Razorpay; every request needs an HMAC-SHA256 signature made with the
    # webhook secret, and only confirms payments for orders PaviqBiz itself created.
    ("POST", "/api/v1/webhooks/razorpay"),
    # Landing page pricing: the plans table only (and nothing while PUBLISH_PRICING is off).
    ("GET", "/api/v1/public/pricing"),
}


def _requires_auth(dependant: Dependant) -> bool:
    return any(
        dep.call is get_auth_context or _requires_auth(dep) for dep in dependant.dependencies
    )


def _routes(routes: Sequence[Any], prefix: str = "", guarded: bool = False) -> Iterator[Any]:
    """(path, route, guarded_by_router) for every APIRoute. FastAPI keeps included routers
    nested (not flattened), so walk them, carrying prefixes and router-level dependencies."""
    for route in routes:
        if isinstance(route, APIRoute):
            yield prefix + route.path, route, guarded
        elif hasattr(route, "original_router"):
            ctx = route.include_context
            router_guard = any(d.dependency is get_auth_context for d in ctx.dependencies)
            yield from _routes(
                route.original_router.routes, prefix + ctx.prefix, guarded or router_guard
            )


def test_every_api_route_requires_a_session_unless_public(app: FastAPI) -> None:
    found = set()
    unprotected = set()
    for path, route, guarded in _routes(app.routes):
        if not path.startswith("/api/v1"):
            continue
        for method in (route.methods or set()) - {"HEAD", "OPTIONS"}:
            found.add((method, path))
            if not guarded and not _requires_auth(route.dependant):
                unprotected.add((method, path))

    assert len(found) > 50  # the walk really saw the API
    assert not unprotected - PUBLIC, f"Unexpected public routes: {unprotected - PUBLIC}"
    assert not PUBLIC - unprotected, f"Allowlisted but protected: {PUBLIC - unprotected}"
