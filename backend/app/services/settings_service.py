"""Service layer for Shop Settings operations."""
from datetime import datetime, timezone, timedelta
import io
import os
import uuid
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ResourceNotFoundException
from app.models.sale import Sale
from app.models.shop import Shop
from app.repositories.settings_repo import SettingsRepository
from app.schemas.settings import RetentionStatusResponse, ShopSettingsResponse, ShopSettingsUpdate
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
        if data.retention_days is not None:
            settings.retention_days = data.retention_days
        if data.retention_auto_purge is not None:
            settings.retention_auto_purge = data.retention_auto_purge

        # Synchronize retention settings with shops table to prevent state drift
        shop = await self.session.get(Shop, shop_id)
        if shop is not None:
            if data.retention_days is not None:
                shop.retention_days = data.retention_days
            if data.retention_auto_purge is not None:
                shop.retention_auto_purge = data.retention_auto_purge

        updated = await self.repo.update_settings(settings)
        return ShopSettingsResponse.model_validate(updated)

    async def get_retention_status(self, shop_id: int) -> RetentionStatusResponse:
        settings = await self.repo.get_settings(shop_id)
        if not settings:
            raise ResourceNotFoundException("Shop settings not found")

        retention_days = settings.retention_days or 90
        retention_auto_purge = bool(settings.retention_auto_purge)

        # Check oldest sale in shop
        stmt = (
            select(func.min(Sale.created_at))
            .where(Sale.shop_id == shop_id)
        )
        res = await self.session.execute(stmt)
        oldest_sale = res.scalar_one_or_none()

        # Count sales older than retention_days
        now = datetime.now(timezone.utc)
        cutoff = now - timedelta(days=retention_days)
        warning_cutoff = now - timedelta(days=max(1, retention_days - 5))

        count_stmt = (
            select(func.count(Sale.id))
            .where(Sale.shop_id == shop_id, Sale.created_at <= cutoff)
        )
        c_res = await self.session.execute(count_stmt)
        eligible_count = int(c_res.scalar_one() or 0)

        warning_stmt = (
            select(func.count(Sale.id))
            .where(Sale.shop_id == shop_id, Sale.created_at <= warning_cutoff)
        )
        w_res = await self.session.execute(warning_stmt)
        warning_eligible_count = int(w_res.scalar_one() or 0)

        warning_active = warning_eligible_count > 0

        # Check if acknowledged within the last 24 hours
        acknowledged = False
        if settings.retention_warning_acknowledged_at:
            time_diff = (now - settings.retention_warning_acknowledged_at).total_seconds()
            if time_diff < 86400:
                acknowledged = True

        days_until_eligible = None
        if oldest_sale:
            days_old = (now - oldest_sale).days
            days_until_eligible = max(0, retention_days - days_old)

        return RetentionStatusResponse(
            retention_days=retention_days,
            retention_auto_purge=retention_auto_purge,
            warning_active=warning_active and not acknowledged,
            days_until_eligible=days_until_eligible,
            oldest_record_date=oldest_sale,
            eligible_sales_count=eligible_count,
            warning_acknowledged=acknowledged,
        )

    async def acknowledge_retention_warning(self, shop_id: int) -> bool:
        settings = await self.repo.get_settings(shop_id)
        if not settings:
            raise ResourceNotFoundException("Shop settings not found")
        settings.retention_warning_acknowledged_at = datetime.now(timezone.utc)
        await self.repo.update_settings(settings)
        return True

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

        # --- magic bytes signature check (Phase 2 Requirement 6) ---
        from app.storage import verify_magic_bytes
        magic_fmt = verify_magic_bytes(raw_bytes)
        if not magic_fmt:
            raise HTTPException(
                status_code=400,
                detail="Invalid file signature: file does not match JPEG or PNG magic bytes.",
            )

        # --- size limit (2 MB) ---
        MAX_FILE_SIZE = 2 * 1024 * 1024
        if len(raw_bytes) > MAX_FILE_SIZE:
            raise HTTPException(
                status_code=400,
                detail="File too large. Maximum size is 2 MB.",
            )

        # --- validate actual image content using Pillow with DecompressionBomb protection ---
        try:
            from PIL import Image
            from PIL.Image import DecompressionBombError, DecompressionBombWarning
            import warnings

            Image.MAX_IMAGE_PIXELS = 4 * 1024 * 1024
            warnings.simplefilter("error", DecompressionBombWarning)

            img = Image.open(io.BytesIO(raw_bytes))
            img.load()  # Ensure image data is decoded to catch bombs and corrupt data
            fmt = img.format
            if fmt not in ("JPEG", "PNG"):
                raise HTTPException(
                    status_code=400,
                    detail="Invalid image content. Only valid JPEG and PNG files are accepted.",
                )
            width, height = img.size
            if (width * height) > 4 * 1024 * 1024:
                raise HTTPException(
                    status_code=400,
                    detail="Image resolution exceeds maximum allowed size of 4 megapixels.",
                )
        except (DecompressionBombError, DecompressionBombWarning):
            raise HTTPException(
                status_code=400,
                detail="Image exceeds maximum pixel limit or is a potential decompression bomb.",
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

        # --- Re-encode image through Pillow to strip polyglot payloads/EXIF and safely serialize ---
        try:
            save_format = "PNG" if fmt == "PNG" else "JPEG"
            if save_format == "JPEG" and img.mode in ("RGBA", "P"):
                img = img.convert("RGB")
            img.save(file_path, format=save_format)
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
