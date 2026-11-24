"""Middleware enforcing minimum supported mobile application version (PROP-14)."""

import re
from typing import Callable, Tuple
from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import settings


def parse_semver(v_str: str) -> Tuple[int, ...]:
    """Parse semver string like '0.2.0' into a comparable tuple of ints."""
    clean = re.sub(r"[^\d.]", "", v_str.strip())
    parts = clean.split(".")
    return tuple(int(p) if p.isdigit() else 0 for p in parts[:3])


class VersionGuardMiddleware(BaseHTTPMiddleware):
    """Enforce minimum mobile version header 'X-App-Version'.
    Returns HTTP 426 Upgrade Required if an outdated client connects.
    """

    EXEMPT_PATHS = {
        "/health",
        "/ready",
        "/api/v1/health",
        "/api/v1/ready",
        "/docs",
        "/redoc",
        "/openapi.json",
    }

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        path = request.url.path

        if path in self.EXEMPT_PATHS or path.startswith("/static"):
            return await call_next(request)

        client_version_hdr = request.headers.get("X-App-Version")
        if client_version_hdr:
            try:
                min_v = parse_semver(settings.min_supported_mobile_version)
                client_v = parse_semver(client_version_hdr)
                if client_v < min_v:
                    return JSONResponse(
                        status_code=426,
                        headers={"X-Upgrade-Required": "true"},
                        content={
                            "code": "APP_UPGRADE_REQUIRED",
                            "detail": "upgrade_required",
                            "message": f"App update required. Minimum version supported is {settings.min_supported_mobile_version}.",
                            "min_version": settings.min_supported_mobile_version,
                            "client_version": client_version_hdr,
                            "download_url": "https://theluma.tweenova.online/downloads/app-release.apk",
                        },
                    )
            except Exception:
                # If header is malformed, proceed safely rather than crashing
                pass

        return await call_next(request)
