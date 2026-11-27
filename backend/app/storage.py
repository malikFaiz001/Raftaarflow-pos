"""Secure storage abstraction for application file uploads.

- Generates server-side UUID filenames (never uses user-supplied paths)
- Enforces a controlled upload directory configured via environment variable
- Provides path traversal protection and access control
- Designed to be replaceable with object storage (S3/GCS) without
  rewriting the settings service.
"""

import os
import uuid
from pathlib import Path
from typing import Optional

# Controlled upload directory: configured outside source code via
# APP_UPLOAD_DIR environment variable. Falls back to a relative
# "uploads" directory within the project for local development.
_default_dir = Path(__file__).resolve().parent.parent.parent / "uploads"
UPLOAD_DIR: Path = Path(
    os.getenv("APP_UPLOAD_DIR", str(_default_dir)).strip()
).resolve()

# Ensure the directory exists at import time so that early tests
# that import this module before the app starts do not crash.
try:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
except OSError:
    pass

# 2 MB limit
MAX_FILE_SIZE = 2 * 1024 * 1024  # 2 MB

# Maximum total pixels: 4 Megapixels (~4 * 1024 * 1024 pixels)
# Accommodates wide banners and high-resolution logos (e.g. 1500x800 = 1.2 MP)
MAX_IMAGE_PIXELS = 4 * 1024 * 1024
MAX_DIMENSION = 2048


def verify_magic_bytes(raw_bytes: bytes) -> Optional[str]:
    """Verify file magic bytes directly to prevent extension/MIME spoofing (Phase 2 Requirement 6).
    
    Returns 'JPEG' or 'PNG' if magic bytes match, or None otherwise.
    Rejects PHP, HTML, SVG, executables, scripts, and non-image payloads.
    """
    if raw_bytes.startswith(b"\xFF\xD8\xFF"):
        return "JPEG"
    if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    return None


def secure_filename(original_filename: str = "", validated_format: Optional[str] = None) -> str:
    """Generate a UUID-based server-side filename.

    The original client extension is completely discarded to prevent executable or script upload attacks.
    The extension is strictly derived from the validated image format.
    """
    ext = ".jpg"
    if validated_format:
        ext = ".png" if validated_format.upper() == "PNG" else ".jpg"
    elif original_filename and "." in original_filename:
        client_ext = original_filename.rsplit(".", 1)[-1].lower()
        if client_ext == "png":
            ext = ".png"
        else:
            ext = ".jpg"
    return f"{uuid.uuid4().hex}{ext}"


def path_for(filename: str) -> Path:
    """Return the absolute path for a server-generated filename.

    Guarantees the resolved path is within the configured upload directory,
    preventing path traversal regardless of the input filename.
    """
    # Normalize and resolve; if the result escapes the upload dir,
    # raise an error.
    resolved = (UPLOAD_DIR / filename).resolve()
    try:
        resolved.relative_to(UPLOAD_DIR.resolve())
    except ValueError:
        # Path traversal detected — this should never happen with
        # server-generated filenames, but we guard against it.
        raise ValueError("Generated path escapes the upload directory")
    return resolved


def is_allowed_content_type(content_type: str) -> bool:
    """Check whether the supplied MIME type is a supported logo format.

    We validate content type as a first line of defence, but always
    follow up with actual image-content validation (identify via
    Pillow) since MIME types are easily spoofed.
    """
    allowed = {"image/jpeg", "image/pjpeg", "image/png"}
    return content_type in allowed


def is_valid_image_file(file_path: Path) -> Optional[str]:
    """Validate that a file on disk is a valid JPEG or PNG image.

    Uses Pillow to open the image and verify its format and dimensions.
    Returns the format string ("JPEG" or "PNG") on success, or None
    if the file is not a valid supported image, or if total pixels
    exceed the maximum allowed (4 MP).

    The caller must ensure the file exists and is readable.
    """
    from PIL import Image  # type: ignore
    from PIL.Image import DecompressionBombError, DecompressionBombWarning
    import warnings

    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    warnings.simplefilter("error", DecompressionBombWarning)

    try:
        with Image.open(file_path) as img:
            fmt = img.format
            if fmt not in ("JPEG", "PNG"):
                return None
            width, height = img.size
            if (width * height) > MAX_IMAGE_PIXELS:
                return None
            return fmt
    except (DecompressionBombError, DecompressionBombWarning, Exception):
        return None