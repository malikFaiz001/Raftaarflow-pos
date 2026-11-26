"""Integration and schema tests for Quantity per Unit and Product Content Measurement."""

from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def get_test_cat_id(client: AsyncClient, name: str = "Grocery") -> int:
    res = await client.post("/api/v1/categories", json={"name": name})
    if res.status_code == 201:
        return res.json()["id"]
    # If already exists or error, list categories
    cats = await client.get("/api/v1/categories")
    return cats.json()[0]["id"]


async def test_simple_product_quantity_per_unit_creation_and_retrieval():
    """Create Olper's Milk as simple product with Bottle selling unit, 1 content_qty, Litre content_unit."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await get_test_cat_id(client, "Dairy")
        # Create product without variants
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Olper's Milk",
                "brand": "Olper's",
                "category_id": cat_id,
                "unit": "Bottle",
                "content_quantity": 1,
                "content_unit": "Litre",
                "cost_price": "220.00",
                "sale_price": "250.00",
                "stock": 30,
                "min_stock": 5,
            },
        )
        assert res.status_code == 201, res.text
        data = res.json()
        assert data["name"] == "Olper's Milk"
        assert data["brand"] == "Olper's"
        assert data["unit"] == "Bottle"
        assert data["content_quantity"] == 1
        assert data["pack_quantity"] == 1
        assert data["content_unit"] == "Litre"
        assert data["stock"] == 30
        assert data["has_variants"] is False

        # Retrieve product by ID
        get_res = await client.get(f"/api/v1/products/{data['id']}")
        assert get_res.status_code == 200
        get_data = get_res.json()
        assert get_data["unit"] == "Bottle"
        assert get_data["content_quantity"] == 1
        assert get_data["pack_quantity"] == 1
        assert get_data["content_unit"] == "Litre"


async def test_simple_product_quantity_per_unit_update():
    """Edit existing simple product to update content_quantity and content_unit."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await get_test_cat_id(client, "Pantry")
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Sugar",
                "category_id": cat_id,
                "unit": "Bag",
                "content_quantity": 1,
                "content_unit": "Kilogram",
                "cost_price": "130.00",
                "sale_price": "150.00",
                "stock": 25,
            },
        )
        assert res.status_code == 201
        prod_data = res.json()
        prod_id = prod_data["id"]
        prod_version = prod_data["version"]

        # Update to 5 kg Bag
        update_res = await client.put(
            f"/api/v1/products/{prod_id}",
            json={
                "content_quantity": 5,
                "content_unit": "Kilogram",
                "version": prod_version,
            },
        )
        assert update_res.status_code == 200
        up_data = update_res.json()
        assert up_data["unit"] == "Bag"
        assert up_data["content_quantity"] == 5
        assert up_data["pack_quantity"] == 5
        assert up_data["content_unit"] == "Kilogram"


async def test_product_with_variants_individual_measurements():
    """Variants have their own independent content quantity and measurement unit while inheriting selling unit."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await get_test_cat_id(client, "Beverages")
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Coca-Cola",
                "brand": "Coca-Cola",
                "category_id": cat_id,
                "unit": "Bottle",
                "has_variants": True,
                "variants": [
                    {
                        "variant_name": "250 ml",
                        "content_quantity": 250,
                        "content_unit": "ml",
                        "cost_price": "50.00",
                        "sale_price": "65.00",
                        "stock": 48,
                    },
                    {
                        "variant_name": "500 ml",
                        "content_quantity": 500,
                        "content_unit": "ml",
                        "cost_price": "90.00",
                        "sale_price": "110.00",
                        "stock": 24,
                    },
                    {
                        "variant_name": "1.5 L",
                        "content_quantity": 1.5,
                        "content_unit": "Litre",
                        "cost_price": "160.00",
                        "sale_price": "190.00",
                        "stock": 12,
                    },
                ],
            },
        )
        assert res.status_code == 201, res.text
        data = res.json()
        assert data["unit"] == "Bottle"
        assert len(data["variants"]) == 3

        v1 = data["variants"][0]
        assert v1["unit"] == "Bottle"
        assert v1["content_quantity"] == 250
        assert v1["content_unit"] == "Millilitre"

        v2 = data["variants"][1]
        assert v2["unit"] == "Bottle"
        assert v2["content_quantity"] == 500
        assert v2["content_unit"] == "Millilitre"

        v3 = data["variants"][2]
        assert v3["unit"] == "Bottle"
        assert v3["content_quantity"] == 1.5
        assert v3["content_unit"] == "Litre"


async def test_quantity_per_unit_validation():
    """Negative/zero content_quantity and unsupported measurement units must be rejected."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await get_test_cat_id(client, "Misc")
        # Zero quantity rejected
        r_zero = await client.post(
            "/api/v1/products",
            json={"name": "Bad Zero", "category_id": cat_id, "unit": "Bottle", "content_quantity": 0, "content_unit": "Litre"},
        )
        assert r_zero.status_code == 422

        # Negative quantity rejected
        r_neg = await client.post(
            "/api/v1/products",
            json={"name": "Bad Neg", "category_id": cat_id, "unit": "Bottle", "content_quantity": -1.5, "content_unit": "Litre"},
        )
        assert r_neg.status_code == 422

        # Unsupported unit rejected
        r_unit = await client.post(
            "/api/v1/products",
            json={"name": "Bad Unit", "category_id": cat_id, "unit": "Bottle", "content_quantity": 500, "content_unit": "Kilowatt"},
        )
        assert r_unit.status_code == 422
        assert "Unsupported content measurement unit" in r_unit.text


async def test_legacy_products_without_measurements():
    """Existing products without measurement info return null/None and preserve selling unit."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await get_test_cat_id(client, "Stationery")
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "General Notebook",
                "category_id": cat_id,
                "unit": "Piece",
                "cost_price": "40.00",
                "sale_price": "60.00",
                "stock": 15,
            },
        )
        assert res.status_code == 201
        data = res.json()
        assert data["unit"] == "Piece"
        assert data["content_quantity"] is None
        assert data["content_unit"] is None


async def test_stock_mutation_counts_selling_units_not_content():
    """Verify that stock adjustments and sales count selling units (bottles), not content quantity."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await get_test_cat_id(client, "Dairy2")
        # Create 1 Bottle of 1 Litre with stock 20
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Dairy Fresh Milk",
                "category_id": cat_id,
                "unit": "Bottle",
                "content_quantity": 1,
                "content_unit": "Litre",
                "cost_price": "200.00",
                "sale_price": "230.00",
                "stock": 20,
            },
        )
        assert res.status_code == 201
        prod = res.json()
        assert prod["stock"] == 20

        # Adjust stock by setting to 25 bottles
        adj_res = await client.put(
            f"/api/v1/products/{prod['id']}/stock",
            json={"stock": 25, "reason": "Restocked 5 more bottles"},
        )
        assert adj_res.status_code == 200
        adj_data = adj_res.json()
        assert adj_data["stock"] == 25
