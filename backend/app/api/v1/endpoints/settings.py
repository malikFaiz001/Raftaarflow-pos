"""Shop settings API endpoints."""
from fastapi import APIRouter, UploadFile, File, HTTPException

from app.api.deps import AuthenticatedCashier, DBSession, RequireManager
from app.schemas.settings import RetentionStatusResponse, ShopSettingsResponse, ShopSettingsUpdate
from app.services.settings_service import SettingsService
from app.storage import is_allowed_content_type, secure_filename, path_for, MAX_FILE_SIZE

router = APIRouter(prefix="/settings", tags=["Settings"])


@router.get(
    "",
    response_model=ShopSettingsResponse,
    summary="Get Store Settings",
    description="Retrieve the store settings for the authenticated shop (Requires Manager or Owner role).",
)
async def get_settings(
    session: DBSession,
    current_cashier: RequireManager,
) -> ShopSettingsResponse:
    service = SettingsService(session)
    return await service.get_settings(shop_id=current_cashier.shop_id)


@router.put(
    "",
    response_model=ShopSettingsResponse,
    summary="Update Store Settings",
    description="Update store configuration (shop name, address, phone, tax info, timezone, retention). Requires Manager or Owner role.",
)
async def update_settings(
    settings_in: ShopSettingsUpdate,
    session: DBSession,
    current_cashier: RequireManager,
) -> ShopSettingsResponse:
    service = SettingsService(session)
    return await service.update_settings(shop_id=current_cashier.shop_id, data=settings_in)


@router.get(
    "/retention",
    response_model=RetentionStatusResponse,
    summary="Get Data Retention Status",
    description="Get current data retention policy and 5-day warning check for current shop (Requires Manager or Owner role).",
)
async def get_retention_status(
    session: DBSession,
    current_cashier: RequireManager,
) -> RetentionStatusResponse:
    service = SettingsService(session)
    return await service.get_retention_status(shop_id=current_cashier.shop_id)


@router.post(
    "/retention/acknowledge",
    summary="Acknowledge Retention Warning",
    description="Acknowledge the 5-day data retention warning banner (Requires Manager or Owner role).",
)
async def acknowledge_retention_warning(
    session: DBSession,
    current_cashier: RequireManager,
) -> dict:
    service = SettingsService(session)
    await service.acknowledge_retention_warning(shop_id=current_cashier.shop_id)
    return {"status": "acknowledged"}


import re
from fastapi.responses import FileResponse
from app.core.exceptions import ResourceNotFoundException

_VALID_ASSET_REGEX = re.compile(r"^[a-f0-9]{32}\.(jpe?g|png)$", re.IGNORECASE)


@router.get(
    "/logo",
    summary="Get Shop Logo Image",
    description="Retrieve the logo image file for the currently authenticated shop.",
)
async def get_shop_logo(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
):
    service = SettingsService(session)
    settings = await service.get_settings(current_cashier.shop_id)
    if not settings.logo_url:
        raise ResourceNotFoundException("No logo configured for this shop")

    filename = settings.logo_url.rsplit("/", 1)[-1]
    if not _VALID_ASSET_REGEX.match(filename):
        raise ResourceNotFoundException("Invalid logo reference")

    try:
        file_path = path_for(filename)
    except ValueError:
        raise ResourceNotFoundException("Invalid logo reference")

    if not file_path.is_file():
        raise ResourceNotFoundException("Logo image file not found on server")

    ext = file_path.suffix.lower()
    media_type = "image/png" if ext == ".png" else "image/jpeg"

    return FileResponse(
        path=str(file_path),
        media_type=media_type,
        headers={
            "Cache-Control": "private, max-age=3600",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post(
    "/logo",
    response_model=ShopSettingsResponse,
    summary="Upload Shop Logo",
    description="Upload a shop logo image (JPEG or PNG, max 2 MB, max 4 MP). Requires Manager or Owner role.",
)
async def upload_logo(
    logo: UploadFile = File(...),
    session: DBSession = ...,
    current_cashier: RequireManager = ...,
) -> ShopSettingsResponse:
    """Upload a shop logo.

    - Multipart form-field name: ``logo``
    - Accepted MIME types: ``image/jpeg``, ``image/pjpeg``, ``image/png``
    - Maximum file size: 2 MB
    - Maximum resolution: 4 Megapixels (accommodates 1500x800 and high-res logos)
    - Actual image content is validated and safely re-encoded (strips polyglots/EXIF)
    - Returns the updated ``ShopSettingsResponse`` with the new ``logo_url``.
    """
    # Read the uploaded content into memory
    raw = await logo.read()

    # Delegate validation, storage, and persistence to SettingsService
    service = SettingsService(session)
    return await service.upload_logo(
        shop_id=current_cashier.shop_id,
        raw_bytes=raw,
        content_type=logo.content_type or "",
        filename=logo.filename or "logo",
    )