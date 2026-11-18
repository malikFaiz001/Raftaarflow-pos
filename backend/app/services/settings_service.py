"""Service layer for Shop Settings operations."""
import io
import os
import uuid
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ResourceNotFoundException
from app.models.shop import Shop
from app.repositories.settings_repo import SettingsRepository
from app.schemas.settings import ShopSettingsResponse, ShopSettingsUpdate
from app.storage import path_for


class SettingsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = SettingsRepository(session)

    async def get_settings(self, shop_id: int) -> ShopSettingsResponse:
        settings = await self.repo.get_settings(shop_id)
        if not settings:
            raise ResourceNotFoundException("Shop settings not found")
        return ShopSettingsResponse.model_validate(settings)

    async def update_settings(self, shop_id: int, data: ShopSettingsUpdate) -> ShopSettingsResponse:
        settings = await self.repo.get_settings(shop_id)
        if not settings:
            raise ResourceNotFoundException("Shop settings not found")

        if data.shop_name is not None:
            settings.shop_name = data.shop_name
        if data.phone_number is not None:
            settings.phone_number = data.phone_number
        if data.shop_address is not None:
            settings.shop_address = data.shop_address
        if data.tax_info is not None:
            settings.tax_info = data.tax_info
        if data.timezone is not None:
            settings.timezone = data.timezone

        updated = await self.repo.update_settings(settings)
        return ShopSettingsResponse.model_validate(updated)

    async def upload_logo(
        self, shop_id: int, raw_bytes: bytes, content_type: str, filename: str
    ) -> ShopSettingsResponse:
        """Persist a shop logo from raw bytes and validated content type.

        Validates the image content, writes the file to disk, and updates
        the database record for the given shop_id.
        """
        # --- content-type first-pass filter ---
        allowed = {"image/jpeg", "image/pjpeg", "image/png"}
        if content_type not in allowed:
            raise HTTPException(
                status_code=400,
                detail="Invalid file type. Only JPEG and PNG images are allowed.",
            )

        # --- size limit (2 MB) ---
        MAX_FILE_SIZE = 2 * 1024 * 1024
        if len(raw_bytes) > MAX_FILE_SIZE:
            raise HTTPException(
                status_code=400,
                detail="File too large. Maximum size is 2 MB.",
            )

        # --- validate actual image content using Pillow ---
        try:
            from PIL import Image

            img = Image.open(io.BytesIO(raw_bytes))
            fmt = img.format
            if fmt not in ("JPEG", "PNG"):
                raise HTTPException(
                    status_code=400,
                    detail="Invalid image content. Only valid JPEG and PNG files are accepted.",
                )
            width, height = img.size
            if width > 1024 or height > 1024:
                raise HTTPException(
                    status_code=400,
                    detail="Image dimensions exceed maximum of 1024 x 1024 pixels.",
                )
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(
                status_code=400,
                detail="Invalid image content. Only valid JPEG and PNG files are accepted.",
            )

        # --- generate server-side filename (UUID-based, strictly alphanumeric + extension) ---
        ext = ".jpg" if fmt == "JPEG" else ".png"
        safe_name = f"{uuid.uuid4().hex}{ext}"

        file_path = path_for(safe_name)

        try:
            with open(file_path, "wb") as f:
                f.write(raw_bytes)
        except Exception:
            raise HTTPException(
                status_code=500,
                detail="Failed to write logo file.",
            )

        # --- update database record ---
        settings = await self.repo.get_settings(shop_id)
        if not settings:
            try:
                os.remove(file_path)
            except Exception:
                pass
            raise ResourceNotFoundException("Shop settings not found")

        url_path = f"/uploads/{safe_name}"
        settings.logo_url = url_path

        try:
            updated = await self.repo.update_settings(settings)
        except Exception:
            # Clean up the uploaded file if the DB update fails
            try:
                os.remove(file_path)
            except Exception:
                pass
            raise

        return ShopSettingsResponse.model_validate(updated)
