"""Integration and unit tests for Shop Settings (M3)."""

import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def test_get_settings_default():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/settings")
        assert res.status_code == 200
        data = res.json()
        assert data["id"] == 1
        assert "shop_name" in data
        assert "timezone" in data
        assert "updated_at" in data


async def test_update_settings_success():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.put(
            "/api/v1/settings",
            json={
                "shop_name": "LumaPOS Mega Store",
                "phone_number": "+92-300-1234567",
                "shop_address": "Shop 42, Hafeez Centre, Lahore",
                "tax_info": "NTN: 1234567-8",
                "timezone": "Asia/Karachi",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["shop_name"] == "LumaPOS Mega Store"
        assert data["phone_number"] == "+92-300-1234567"
        assert data["shop_address"] == "Shop 42, Hafeez Centre, Lahore"
        assert data["tax_info"] == "NTN: 1234567-8"
        assert data["timezone"] == "Asia/Karachi"

        # Verify persistence with follow-up GET
        get_res = await client.get("/api/v1/settings")
        assert get_res.status_code == 200
        assert get_res.json()["shop_name"] == "LumaPOS Mega Store"


async def test_update_settings_invalid_timezone_rejected():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.put(
            "/api/v1/settings",
            json={"timezone": "Invalid/Fake_Zone_999"},
        )
        assert res.status_code == 422
        assert "Invalid IANA timezone identifier" in str(res.json())


async def test_update_settings_valid_alternate_iana_timezone():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.put(
            "/api/v1/settings",
            json={"timezone": "UTC"},
        )
        assert res.status_code == 200
        assert res.json()["timezone"] == "UTC"

        # Restore to Asia/Karachi
        res_rest = await client.put(
            "/api/v1/settings",
            json={"timezone": "Asia/Karachi"},
        )
        assert res_rest.status_code == 200
        assert res_rest.json()["timezone"] == "Asia/Karachi"
