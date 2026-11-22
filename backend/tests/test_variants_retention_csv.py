"""Tests for Product Variants, Descriptions, Bill Snapshots, Data Retention, and CSV Export."""

from decimal import Decimal
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import hash_password
from app.main import app

pytestmark = pytest.mark.asyncio


async def _create_cashier_and_login(client: AsyncClient, username: str = "variant_cashier", password: str = "Pass123!") -> str:
    pwd_hash = hash_password(password)
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        sid = await conn.scalar(
            text("""
                INSERT INTO shops (name, timezone, is_active)
                VALUES (:n, 'Asia/Karachi', TRUE)
                RETURNING id
            """),
            {"n": f"{username}'s Shop"},
        )
        await conn.execute(
            text("""
                INSERT INTO cashiers (username, password_hash, is_active, shop_id, created_at)
                VALUES (:u, :p, TRUE, :sid, NOW())
                ON CONFLICT (username) DO NOTHING
            """),
            {"u": username, "p": pwd_hash, "sid": sid},
        )
        await conn.commit()
    await engine.dispose()

    res = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert res.status_code == 200
    return res.json()["access_token"]


async def test_product_variants_creation_and_listing():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "Dairy & Milk"})
        assert c_res.status_code == 201
        cat_id = c_res.json()["id"]

        # Create parent product with 3 variants
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Olpers Milk",
                "category_id": cat_id,
                "cost_price": "80.00",
                "sale_price": "100.00",
                "stock": 0,
                "min_stock": 5,
                "description": "Pure UHT treated milk in tetra pack",
                "has_variants": True,
                "variants": [
                    {
                        "variant_name": "250 ml",
                        "unit": "Bottle",
                        "cost_price": "70.00",
                        "sale_price": "90.00",
                        "stock": 15,
                        "min_stock": 5,
                    },
                    {
                        "variant_name": "500 ml",
                        "unit": "Bottle",
                        "cost_price": "130.00",
                        "sale_price": "160.00",
                        "stock": 25,
                        "min_stock": 5,
                    },
                    {
                        "variant_name": "1 Litre",
                        "unit": "Pack",
                        "cost_price": "240.00",
                        "sale_price": "280.00",
                        "stock": 40,
                        "min_stock": 10,
                    },
                ],
            },
        )
        assert res.status_code == 201
        data = res.json()
        assert data["name"] == "Olpers Milk"
        assert data["has_variants"] is True
        assert data["description"] == "Pure UHT treated milk in tetra pack"
        assert len(data["variants"]) == 3

        # Verify child variants
        v_names = [v["variant_name"] for v in data["variants"]]
        assert "250 ml" in v_names
        assert "500 ml" in v_names
        assert "1 Litre" in v_names


async def test_description_word_limit_validation():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "Snacks"})
        cat_id = c_res.json()["id"]

        # Valid <= 30 words description
        valid_desc = "Crispy golden potato chips seasoned with Himalayan salt and black pepper"
        res_ok = await client.post(
            "/api/v1/products",
            json={
                "name": "Lays Salted",
                "category_id": cat_id,
                "sale_price": "50.00",
                "description": valid_desc,
            },
        )
        assert res_ok.status_code == 201
        assert res_ok.json()["description"] == valid_desc

        # Invalid > 30 words description (35 words)
        long_desc = " ".join(["word"] * 35)
        res_fail = await client.post(
            "/api/v1/products",
            json={
                "name": "Invalid Long Desc Product",
                "category_id": cat_id,
                "sale_price": "50.00",
                "description": long_desc,
            },
        )
        assert res_fail.status_code == 422
        assert "30 words maximum" in str(res_fail.json())


async def test_sale_with_bill_description_and_snapshot():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client)
        headers = {"Authorization": f"Bearer {token}"}

        c_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Bakery"})
        assert c_res.status_code == 201
        cat_id = c_res.json()["id"]

        p_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={
                "name": "Special Chocolate Cake",
                "category_id": cat_id,
                "cost_price": "500.00",
                "sale_price": "800.00",
                "stock": 10,
                "description": "Rich dark Belgian chocolate fudge cake",
            },
        )
        assert p_res.status_code == 201
        prod_id = p_res.json()["id"]

        # Checkout with bill description
        bill_desc = "Custom birthday message: Happy 25th Birthday Sarah"
        idem_key = str(uuid.uuid4())
        co_res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": idem_key,
                "payment_method": "cash",
                "cash_received": "1000.00",
                "change_due": "200.00",
                "items": [
                    {
                        "product_id": prod_id,
                        "item_name": "Special Chocolate Cake",
                        "quantity": 1,
                        "unit_sale_price": "800.00",
                        "is_custom": False,
                        "bill_description": bill_desc,
                    }
                ],
            },
        )
        assert co_res.status_code == 201
        sale_id = co_res.json()["id"]

        # Fetch sale details and verify snapshots
        detail_res = await client.get(f"/api/v1/sales/{sale_id}", headers=headers)
        assert detail_res.status_code == 200
        detail = detail_res.json()
        assert len(detail["items"]) == 1
        item = detail["items"][0]
        assert item["bill_description"] == bill_desc
        assert item["product_description_snapshot"] == "Rich dark Belgian chocolate fudge cake"


async def test_retention_status_and_update():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Check current retention status
        ret_res = await client.get("/api/v1/settings/retention")
        assert ret_res.status_code == 200
        ret_data = ret_res.json()
        assert "retention_days" in ret_data
        assert "warning_active" in ret_data

        # Update retention days
        up_res = await client.put(
            "/api/v1/settings",
            json={"retention_days": 180},
        )
        assert up_res.status_code == 200
        assert up_res.json()["retention_days"] == 180

        # Acknowledge warning
        ack_res = await client.post("/api/v1/settings/retention/acknowledge")
        assert ack_res.status_code == 200
        assert ack_res.json()["status"] == "acknowledged"


async def test_csv_export_endpoints_and_formula_injection_mitigation():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "Formula Security Cat"})
        cat_id = c_res.json()["id"]

        # Product with formula characters in name
        await client.post(
            "/api/v1/products",
            json={
                "name": "=SUM(A1:A10) Risky Item",
                "category_id": cat_id,
                "sale_price": "100.00",
                "description": "+cmd|' /C calc'!A0",
            },
        )

        # Export products CSV
        csv_res = await client.get("/api/v1/products/export/csv")
        assert csv_res.status_code == 200
        assert "text/csv" in csv_res.headers["content-type"]
        csv_text = csv_res.content.decode("utf-8-sig")

        # Confirm formula characters are escaped with leading single quote
        assert "'=SUM(A1:A10)" in csv_text or "\\'=SUM" in csv_text or "'=SUM" in csv_text

        # Export sales CSV
        sales_csv = await client.get("/api/v1/sales/export/csv")
        assert sales_csv.status_code == 200
        assert "text/csv" in sales_csv.headers["content-type"]

        # Export returns CSV
        returns_csv = await client.get("/api/v1/returns/export/csv")
        assert returns_csv.status_code == 200
        assert "text/csv" in returns_csv.headers["content-type"]


async def test_cash_session_close_regression_422():
    """Verify cash session close succeeds with closing_count (reproducing & fixing 422)."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cash_session_cashier")
        headers = {"Authorization": f"Bearer {token}"}

        # Open session
        open_res = await client.post(
            "/api/v1/cash-sessions/open",
            headers=headers,
            json={"opening_float": "500.00", "notes": "Morning Shift"},
        )
        assert open_res.status_code in (200, 201)
        session_id = open_res.json()["id"]

        # Close session using closing_count (the payload mobile was sending that produced 422)
        close_res = await client.post(
            f"/api/v1/cash-sessions/{session_id}/close",
            headers=headers,
            json={"closing_count": "550.00", "notes": "End of shift count"},
        )
        assert close_res.status_code == 200
        closed_data = close_res.json()
        assert closed_data["status"] == "closed"
        assert Decimal(str(closed_data["closing_counted_cash"])) == Decimal("550.00")


async def test_product_hard_delete_and_conflict():
    """Verify permanent delete is allowed only when unused, and blocked with 409 when historical records exist."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="delete_test_cashier")
        headers = {"Authorization": f"Bearer {token}"}

        c_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Delete Test Cat"})
        assert c_res.status_code == 201
        cat_id = c_res.json()["id"]

        # 1. Product never used, 0 stock, no movements -> DELETE succeeds
        p1 = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Unused Disposable Product", "category_id": cat_id, "sale_price": "50.00", "stock": 0},
        )
        assert p1.status_code == 201
        p1_id = p1.json()["id"]

        del_res = await client.delete(f"/api/v1/products/{p1_id}", headers=headers)
        assert del_res.status_code == 204

        # Confirm 404 on fetch
        get_res = await client.get(f"/api/v1/products/{p1_id}", headers=headers)
        assert get_res.status_code == 404

        # 2. Product with initial stock (has StockMovement) -> DELETE blocked with 409
        p2 = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Product With Stock Movement", "category_id": cat_id, "sale_price": "75.00", "stock": 10},
        )
        assert p2.status_code == 201
        p2_id = p2.json()["id"]

        del2_res = await client.delete(f"/api/v1/products/{p2_id}", headers=headers)
        assert del2_res.status_code == 409
        assert "historical" in del2_res.json()["detail"].lower()
        assert "archive" in del2_res.json()["detail"].lower()


async def test_archived_product_checkout_rejection_409():
    """Verify checkout rejects selling an archived product with 409 Conflict."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="archived_checkout_cashier")
        headers = {"Authorization": f"Bearer {token}"}

        c_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Archive Checkout Cat"})
        assert c_res.status_code == 201
        cat_id = c_res.json()["id"]

        # Create product with stock
        p = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Big Apple-250ml", "category_id": cat_id, "sale_price": "60.00", "stock": 20},
        )
        assert p.status_code == 201
        pid = p.json()["id"]

        # Archive the product
        patch_res = await client.patch(f"/api/v1/products/{pid}", headers=headers, json={"is_active": False})
        assert patch_res.status_code == 200
        assert patch_res.json()["is_active"] is False

        # Attempt to checkout with the archived product
        checkout_res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "product_id": pid,
                        "item_name": "Big Apple-250ml",
                        "quantity": 1,
                        "unit_sale_price": "60.00",
                    }
                ],
                "payment_method": "cash",
                "total_amount": "60.00",
                "items_count": 1,
            },
        )
        assert checkout_res.status_code == 409
        assert "is archived and cannot be sold" in checkout_res.json()["detail"]


async def test_bill_description_word_limit():
    """Verify bill description accepts up to 50 words and rejects > 50 words with 422."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="desc_word_cashier")
        headers = {"Authorization": f"Bearer {token}"}

        valid_desc = " ".join([f"word{i}" for i in range(50)])
        invalid_desc = " ".join([f"word{i}" for i in range(51)])

        # 50 words succeeds in validation
        res50 = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "item_name": "Custom item 50",
                        "quantity": 1,
                        "unit_sale_price": "100.00",
                        "is_custom": True,
                        "cost_unknown": True,
                        "bill_description": valid_desc,
                    }
                ],
                "payment_method": "cash",
                "total_amount": "100.00",
                "items_count": 1,
            },
        )
        assert res50.status_code == 201

        # 51 words fails with 422
        res51 = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "item_name": "Custom item 51",
                        "quantity": 1,
                        "unit_sale_price": "100.00",
                        "is_custom": True,
                        "cost_unknown": True,
                        "bill_description": invalid_desc,
                    }
                ],
                "payment_method": "cash",
                "total_amount": "100.00",
                "items_count": 1,
            },
        )
        assert res51.status_code == 422


async def test_variant_unit_inheritance_and_pack_quantity():
    """Verify variant unit inherits parent's Unit of Measurement and pack_quantity is stored independently."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "Oils & Ghee"})
        assert c_res.status_code == 201
        cat_id = c_res.json()["id"]

        # 1. Create parent with Unit of Measurement "ml"
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Cooking Oil",
                "category_id": cat_id,
                "unit": "ml",
                "cost_price": "200.00",
                "sale_price": "250.00",
                "has_variants": True,
                "variants": [
                    {
                        "variant_name": "Small",
                        "pack_quantity": 250,
                        "cost_price": "70.00",
                        "sale_price": "90.00",
                        "stock": 10,
                    },
                    {
                        "variant_name": "Medium",
                        "pack_quantity": 500,
                        "cost_price": "130.00",
                        "sale_price": "160.00",
                        "stock": 20,
                    },
                    {
                        "variant_name": "Large",
                        "pack_quantity": 1000,
                        "cost_price": "240.00",
                        "sale_price": "300.00",
                        "stock": 15,
                    },
                ],
            },
        )
        assert res.status_code == 201
        data = res.json()
        assert data["unit"] == "ml"
        assert len(data["variants"]) == 3

        # Verify all variants inherited "ml" and independently stored pack_quantity
        for v in data["variants"]:
            assert v["unit"] == "ml"
        assert data["variants"][0]["pack_quantity"] == 250
        assert data["variants"][0]["variant_name"] == "Small"
        assert data["variants"][1]["pack_quantity"] == 500
        assert data["variants"][1]["variant_name"] == "Medium"
        assert data["variants"][2]["pack_quantity"] == 1000
        assert data["variants"][2]["variant_name"] == "Large"

        parent_id = data["id"]

        # 2. Add another variant to existing parent: unit must inherit parent "ml"
        add_res = await client.post(
            f"/api/v1/products/{parent_id}/variants",
            json={
                "variant_name": "Family Pack",
                "pack_quantity": 2500,
                "cost_price": "600.00",
                "sale_price": "720.00",
                "stock": 5,
            },
        )
        assert add_res.status_code == 201
        add_data = add_res.json()
        assert add_data["unit"] == "ml"
        assert add_data["pack_quantity"] == 2500
        assert add_data["variant_name"] == "Family Pack"

        # 3. Reject non-positive pack quantity
        neg_res = await client.post(
            f"/api/v1/products/{parent_id}/variants",
            json={
                "variant_name": "Invalid Pack",
                "pack_quantity": -50,
                "sale_price": "100.00",
            },
        )
        assert neg_res.status_code == 422


async def test_checkout_insufficient_cash_rejection():
    """Verify backend financial validation rejects cash underpayment and change calculation mismatch."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cash_test_cashier")
        headers = {"Authorization": f"Bearer {token}"}

        # 1. Underpayment: cash_received (50) < total_amount (100) -> 422
        res_under = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "item_name": "General Item",
                        "quantity": 1,
                        "unit_sale_price": "100.00",
                        "is_custom": True,
                        "cost_unknown": True,
                    }
                ],
                "payment_method": "cash",
                "total_amount": "100.00",
                "items_count": 1,
                "cash_received": "50.00",
                "change_due": "0.00",
            },
        )
        assert res_under.status_code == 422
        assert "Insufficient cash tendered" in res_under.json()["detail"]

        # 2. Change mismatch: received 150 for 100, but claims change_due = 20 -> 422
        res_mismatch = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "item_name": "General Item",
                        "quantity": 1,
                        "unit_sale_price": "100.00",
                        "is_custom": True,
                        "cost_unknown": True,
                    }
                ],
                "payment_method": "cash",
                "total_amount": "100.00",
                "items_count": 1,
                "cash_received": "150.00",
                "change_due": "20.00",
            },
        )
        assert res_mismatch.status_code == 422
        assert "change due" in res_mismatch.json()["detail"].lower()

        # 3. Exact payment: received 100 for 100 -> 201 Created
        res_exact = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "item_name": "General Item",
                        "quantity": 1,
                        "unit_sale_price": "100.00",
                        "is_custom": True,
                        "cost_unknown": True,
                    }
                ],
                "payment_method": "cash",
                "total_amount": "100.00",
                "items_count": 1,
                "cash_received": "100.00",
                "change_due": "0.00",
            },
        )
        assert res_exact.status_code == 201

        # 4. Valid overpayment: received 150 for 100 with change 50 -> 201 Created
        res_over = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "item_name": "General Item",
                        "quantity": 1,
                        "unit_sale_price": "100.00",
                        "is_custom": True,
                        "cost_unknown": True,
                    }
                ],
                "payment_method": "cash",
                "total_amount": "100.00",
                "items_count": 1,
                "cash_received": "150.00",
                "change_due": "50.00",
            },
        )
        assert res_over.status_code == 201
        assert Decimal(str(res_over.json()["change_due"])) == Decimal("50.00")


async def test_retention_shops_and_shop_settings_synchronization():
    """Verify retention settings are synchronized across both shop_settings and shops tables."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="sync_retention_cashier")
        headers = {"Authorization": f"Bearer {token}"}

        update_res = await client.put(
            "/api/v1/settings",
            headers=headers,
            json={
                "retention_days": 180,
                "retention_auto_purge": True,
            },
        )
        assert update_res.status_code == 200
        assert update_res.json()["retention_days"] == 180
        assert update_res.json()["retention_auto_purge"] is True

        # Check retention endpoint
        ret_res = await client.get("/api/v1/settings/retention", headers=headers)
        assert ret_res.status_code == 200
        assert ret_res.json()["retention_days"] == 180
        assert ret_res.json()["retention_auto_purge"] is True


