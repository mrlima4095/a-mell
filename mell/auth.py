"""Bearer-token authentication for Mell.

Disabled by default: if ``auth_token`` in config.json is empty, every request is
allowed. When it is set, every route except the login endpoint, the health probe
and the static assets requires ``Authorization: Bearer <token>``.

The token travels in a header on purpose (the browser stores it in localStorage
and attaches it on each fetch). There is no cookie, so nothing is sent
automatically by the browser from another page.
"""

from __future__ import annotations

import hmac
import time
from threading import Lock

from flask import jsonify, request

PUBLIC_PATHS = ("/", "/index.html", "/api/health", "/api/auth")
PUBLIC_PREFIXES = ("/static/",)

ATTEMPT_WINDOW = 60.0
MAX_ATTEMPTS = 5

_LOCK = Lock()
_ATTEMPTS: dict[str, list[float]] = {}


def required(config: dict) -> bool:
    """True when a token is configured and therefore must be presented."""
    return bool(str(config.get("auth_token") or "").strip())


def is_public(path: str) -> bool:
    return path in PUBLIC_PATHS or path.startswith(PUBLIC_PREFIXES)


def bearer() -> str:
    header = request.headers.get("Authorization", "")
    if header[:7].lower() == "bearer ":
        return header[7:].strip()
    return ""


def matches(config: dict, candidate: str) -> bool:
    expected = str(config.get("auth_token") or "")
    if not expected or not candidate:
        return False
    return hmac.compare_digest(expected, candidate)


def _client() -> str:
    return request.remote_addr or "?"


def _recent(ip: str) -> list[float]:
    now = time.monotonic()
    hits = [stamp for stamp in _ATTEMPTS.get(ip, []) if now - stamp < ATTEMPT_WINDOW]
    if hits:
        _ATTEMPTS[ip] = hits
    else:
        _ATTEMPTS.pop(ip, None)
    return hits


def retry_after() -> int:
    """Seconds to wait before another attempt, or 0 when it is allowed."""
    ip = _client()
    with _LOCK:
        hits = _recent(ip)
        if len(hits) < MAX_ATTEMPTS:
            return 0
        return int(ATTEMPT_WINDOW - (time.monotonic() - hits[0])) + 1


def fail() -> None:
    ip = _client()
    with _LOCK:
        _ATTEMPTS.setdefault(ip, []).append(time.monotonic())


def reset() -> None:
    with _LOCK:
        _ATTEMPTS.pop(_client(), None)


def throttled_response(seconds: int):
    response = jsonify({"error": "too many attempts", "retry_after": seconds})
    response.status_code = 429
    response.headers["Retry-After"] = str(seconds)
    return response


def unauthorized_response(message: str = "unauthorized"):
    response = jsonify({"error": message})
    response.status_code = 401
    response.headers["WWW-Authenticate"] = 'Bearer realm="mell"'
    return response


def check(config: dict):
    """Return None when the request may proceed, or a Flask response to send."""
    if not required(config) or is_public(request.path):
        return None

    wait = retry_after()
    if wait:
        return throttled_response(wait)

    if matches(config, bearer()):
        return None

    fail()
    return unauthorized_response()
