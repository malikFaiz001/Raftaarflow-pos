"""Security and authentication utilities (Argon2id password hashing and JWT management)."""

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple
import uuid
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
import jwt

from app.core.config import settings

_hasher = PasswordHasher()
# Pre-computed dummy Argon2id hash for constant-time authentication and timing attack mitigation
DUMMY_ARGON2_HASH = "$argon2id$v=19$m=65536,t=3,p=4$Ol8CLusr+99G+oonD04lxw$o6CX0pgXJAUG5xGVcKqoZUTXwD6OiTROVErxI35ro4k"


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id with secure defaults."""
    return _hasher.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against an Argon2id hash."""
    try:
        return _hasher.verify(hashed_password, plain_password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def create_access_token(
    data: Dict[str, Any],
    expires_delta: Optional[timedelta] = None,
) -> Tuple[str, str]:
    """Create a signed JWT access token.

    Returns:
        Tuple[str, str]: (encoded_jwt, unique_jti)
    """
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(minutes=settings.jwt_access_token_expire_minutes)

    jti = str(uuid.uuid4())
    token_iat = data.get("iat", now)
    to_encode = data.copy()
    to_encode.update({
        "exp": expire,
        "iat": token_iat,
        "jti": jti,
    })

    encoded_jwt = jwt.encode(
        to_encode,
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    return encoded_jwt, jti


def decode_access_token(token: str) -> Dict[str, Any]:
    """Decode and validate a signed JWT access token.

    Raises:
        jwt.PyJWTError: If signature, expiration, or format is invalid.
    """
    return jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[settings.jwt_algorithm],
        leeway=10,
    )


def get_client_ip(request: Any) -> str:
    """Extract real client IP safely behind reverse proxies (A2).
    
    Only trusts X-Forwarded-For if direct peer IP is in settings.trusted_proxies.
    """
    peer_ip = "127.0.0.1"
    if hasattr(request, "client") and request.client and request.client.host:
        peer_ip = request.client.host

    trusted = settings.trusted_proxies
    if isinstance(trusted, str):
        trusted = [p.strip() for p in trusted.split(",") if p.strip()]

    if peer_ip in trusted:
        forwarded = getattr(request, "headers", {}).get("x-forwarded-for")
        if forwarded:
            # First (leftmost) IP in X-Forwarded-For chain is client IP
            return forwarded.split(",")[0].strip()

    return peer_ip
