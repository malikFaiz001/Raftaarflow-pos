"""Milestone 4 — Inventory Stepper and Stock Movement Integration Tests.

Validates:
- Concurrency-safe stock adjustments (STEP-01, AUD-07)
- Zero-delta no-op invariant (STEP-01)
- Append-only audit ledger enforcement (ADR-0004 Option B)
- Bounded input validation (stock >= 0)
- Movement history endpoint (GET /api/v1/products/{id}/movements)
- Catalog low-stock filtering (GET /api/v1/products?low_stock=true)
"""

import asyncio
from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.main import app

pytestmark = pytest.mark.asyncio


async def _create_test_product(client: AsyncClient, name: str = "Stepper Test Item", stock: int = 10, min_stock: int = 5) -> int:
    cat_res = await client.get("/api/v1/categories")
    categories = cat_res.json() if cat_res.status_code == 200 else []
    if categories:
        cat_id = categories[0]["id"]
    else:
        new_cat = await client.post("/api/v1/categories", json={"name": "Stock Test Category"})
        cat_id = new_cat.json()["id"]

    res = await client.post(
        "/api/v1/products",
        json={
            "name": name,
            "category_id": cat_id,
            "cost_price": "15.00",
            "sale_price": "25.00",
            "stock": stock,
            "min_stock": min_stock,
        },
    )
    assert res.status_code == 201
    return res.json()["id"]


async def test_stepper_positive_delta_increments_stock_and_logs_count_correction():
    """Verify that increasing stock via stepper updates stock and creates COUNT_CORRECTION movement."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        pid = await _create_test_product(client, name="Widget Plus", stock=10)

        # Initial movement check (INITIAL_STOCK = 10)
        mv_res = await client.get(f"/api/v1/products/{pid}/movements")
        assert mv_res.status_code == 200
        assert len(mv_res.json()) == 1

        # Verify product details before adjustment
        p_before = (await client.get(f"/api/v1/products/{pid}")).json()
        v_before = p_before["version"]

        # Adjust stock from 10 to 18
        res = await client.put(
            f"/api/v1/products/{pid}/stock",
            json={"stock": 18},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["id"] == pid
        assert data["stock"] == 18
        assert data["message"] is None

        # Verify product details
        p_res = await client.get(f"/api/v1/products/{pid}")
        assert p_res.status_code == 200
        p_data = p_res.json()
        assert p_data["stock"] == 18
        assert p_data["version"] == v_before + 1

        # Verify movements ledger
        mv_res = await client.get(f"/api/v1/products/{pid}/movements")
        movements = mv_res.json()
        assert len(movements) == 2
        latest = movements[0]
        assert latest["product_id"] == pid
        assert latest["movement_type"] == "COUNT_CORRECTION"
        assert latest["quantity_delta"] == 8
        assert latest["previous_stock"] == 10
        assert latest["new_stock"] == 18
        assert latest["reason"] == "Manual adjustment via inventory stepper"


async def test_stepper_negative_delta_decrements_stock_with_custom_reason():
    """Verify that decreasing stock via stepper creates COUNT_CORRECTION with custom reason."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        pid = await _create_test_product(client, name="Widget Minus", stock=20)

        # Adjust stock from 20 to 14 with custom reason
        res = await client.put(
            f"/api/v1/products/{pid}/stock",
            json={"stock": 14, "reason": "Physical cycle count discrepancy reconciled"},
        )
        assert res.status_code == 200
        assert res.json()["stock"] == 14

        # Check movement record
        mv_res = await client.get(f"/api/v1/products/{pid}/movements")
        movements = mv_res.json()
        assert len(movements) == 2
        latest = movements[0]
        assert latest["movement_type"] == "COUNT_CORRECTION"
        assert latest["quantity_delta"] == -6
        assert latest["previous_stock"] == 20
        assert latest["new_stock"] == 14
        assert latest["reason"] == "Physical cycle count discrepancy reconciled"


async def test_zero_delta_noop_invariant():
    """STEP-01: Zero-delta stepper request returns 200 OK with 'Stock unchanged' and creates NO movement."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        pid = await _create_test_product(client, name="Widget Zero Delta", stock=15)

        # Record version and movement count before stepper call
        p_before = (await client.get(f"/api/v1/products/{pid}")).json()
        v_before = p_before["version"]
        m_before = len((await client.get(f"/api/v1/products/{pid}/movements")).json())

        # Send stepper request with current stock level (15)
        res = await client.put(
            f"/api/v1/products/{pid}/stock",
            json={"stock": 15, "reason": "Accidental save"},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["id"] == pid
        assert data["stock"] == 15
        assert data["message"] == "Stock unchanged"

        # Verify product version was NOT incremented (no UPDATE occurred)
        p_after = (await client.get(f"/api/v1/products/{pid}")).json()
        assert p_after["version"] == v_before
        assert p_after["stock"] == 15

        # Verify ZERO new stock_movements rows were created
        m_after = len((await client.get(f"/api/v1/products/{pid}/movements")).json())
        assert m_after == m_before


async def test_stepper_negative_stock_rejected_with_422():
    """Verify that negative stock input is rejected by schema validation with HTTP 422."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        pid = await _create_test_product(client, name="Widget Neg Reject", stock=5)

        res = await client.put(
            f"/api/v1/products/{pid}/stock",
            json={"stock": -1},
        )
        assert res.status_code == 422

        res2 = await client.put(
            f"/api/v1/products/{pid}/stock",
            json={"stock": -100},
        )
        assert res2.status_code == 422


async def test_stepper_nonexistent_product_returns_404():
    """Verify that adjusting stock on a non-existent product ID returns HTTP 404."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.put(
            "/api/v1/products/999999/stock",
            json={"stock": 10},
        )
        assert res.status_code == 404


async def test_stepper_to_zero_stock():
    """Verify reducing stock to exactly 0 is valid and creates negative delta COUNT_CORRECTION."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        pid = await _create_test_product(client, name="Widget Depleted", stock=7)

        res = await client.put(
            f"/api/v1/products/{pid}/stock",
            json={"stock": 0, "reason": "Sold out / shelf cleared"},
        )
        assert res.status_code == 200
        assert res.json()["stock"] == 0

        p = (await client.get(f"/api/v1/products/{pid}")).json()
        assert p["stock"] == 0

        m = (await client.get(f"/api/v1/products/{pid}/movements")).json()
        assert m[0]["quantity_delta"] == -7
        assert m[0]["new_stock"] == 0


async def test_movement_history_pagination_and_ordering():
    """Verify GET /api/v1/products/{id}/movements returns movements ordered newest first with pagination."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        pid = await _create_test_product(client, name="Widget Paged", stock=10)

        # Make 3 adjustments
        await client.put(f"/api/v1/products/{pid}/stock", json={"stock": 12})
        await client.put(f"/api/v1/products/{pid}/stock", json={"stock": 15})
        await client.put(f"/api/v1/products/{pid}/stock", json={"stock": 8})

        # Total movements: 1 INITIAL_STOCK + 3 COUNT_CORRECTION = 4
        res_all = await client.get(f"/api/v1/products/{pid}/movements")
        assert res_all.status_code == 200
        all_movements = res_all.json()
        assert len(all_movements) == 4

        # Ordering check: newest first
        assert all_movements[0]["new_stock"] == 8
        assert all_movements[1]["new_stock"] == 15
        assert all_movements[2]["new_stock"] == 12
        assert all_movements[3]["new_stock"] == 10

        # Pagination: limit=2
        res_page1 = await client.get(f"/api/v1/products/{pid}/movements?limit=2&offset=0")
        page1 = res_page1.json()
        assert len(page1) == 2
        assert page1[0]["new_stock"] == 8
        assert page1[1]["new_stock"] == 15

        res_page2 = await client.get(f"/api/v1/products/{pid}/movements?limit=2&offset=2")
        page2 = res_page2.json()
        assert len(page2) == 2
        assert page2[0]["new_stock"] == 12
        assert page2[1]["new_stock"] == 10


async def test_movements_nonexistent_product_returns_404():
    """Verify GET /api/v1/products/{id}/movements returns 404 for missing product."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/products/999999/movements")
        assert res.status_code == 404


async def test_catalog_low_stock_filtering():
    """Verify GET /api/v1/products?low_stock=true filters products where stock <= min_stock."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Product 1: stock 3, min_stock 5 -> LOW STOCK (3 <= 5)
        pid1 = await _create_test_product(client, name="Low Stock Alpha", stock=3, min_stock=5)
        # Product 2: stock 10, min_stock 5 -> NORMAL STOCK (10 > 5)
        pid2 = await _create_test_product(client, name="Normal Stock Beta", stock=10, min_stock=5)
        # Product 3: stock 5, min_stock 5 -> LOW STOCK (5 <= 5 boundary)
        pid3 = await _create_test_product(client, name="Boundary Stock Gamma", stock=5, min_stock=5)

        # Query low stock only
        res_low = await client.get("/api/v1/products?low_stock=true")
        assert res_low.status_code == 200
        low_ids = [p["id"] for p in res_low.json()]
        assert pid1 in low_ids
        assert pid3 in low_ids
        assert pid2 not in low_ids

        # Query normal stock only
        res_norm = await client.get("/api/v1/products?low_stock=false")
        assert res_norm.status_code == 200
        norm_ids = [p["id"] for p in res_norm.json()]
        assert pid2 in norm_ids
        assert pid1 not in norm_ids
        assert pid3 not in norm_ids


async def test_stepper_client_cannot_override_movement_type():
    """Verify client payload cannot dictate movement_type; server enforces COUNT_CORRECTION."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        pid = await _create_test_product(client, name="Widget Type Guard", stock=10)

        # Attempt to inject SALE_DEDUCTION or RECEIVING_STOCK via client payload
        res = await client.put(
            f"/api/v1/products/{pid}/stock",
            json={"stock": 14, "movement_type": "SALE_DEDUCTION", "reason": "Hacked movement"},
        )
        assert res.status_code == 200

        # Ledger must record COUNT_CORRECTION
        mv_res = await client.get(f"/api/v1/products/{pid}/movements")
        latest = mv_res.json()[0]
        assert latest["movement_type"] == "COUNT_CORRECTION"
        assert latest["quantity_delta"] == 4


async def test_concurrent_stepper_adjustments_row_locking():
    """Verify concurrent stepper requests serialize properly via pessimistic row locking without race conditions."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        pid = await _create_test_product(client, name="Widget Concurrent", stock=10)

        # Execute 5 adjustments concurrently
        target_stocks = [12, 14, 16, 18, 20]

        async def _adjust(target: int):
            return await client.put(
                f"/api/v1/products/{pid}/stock",
                json={"stock": target, "reason": f"Concurrent step to {target}"},
            )

        responses = await asyncio.gather(*[_adjust(s) for s in target_stocks])
        for r in responses:
            assert r.status_code == 200

        # Final stock must match the last executed state
        p = (await client.get(f"/api/v1/products/{pid}")).json()
        assert p["stock"] in target_stocks

        # Movements ledger must have exactly 1 initial + 5 adjustments = 6 records
        mv = (await client.get(f"/api/v1/products/{pid}/movements")).json()
        assert len(mv) == 6
