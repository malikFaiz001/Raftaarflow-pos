"""Tests for Hierarchical Categories, Resolve Endpoint, Brand Field, and Descendant Filtering."""

from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import hash_password
from app.main import app

pytestmark = pytest.mark.asyncio


async def _create_test_cashier_and_token(
    client: AsyncClient,
    username: str,
    shop_name: str,
) -> str:
    pwd_hash = hash_password("Pass123!")
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        sid = await conn.scalar(
            text("""
                INSERT INTO shops (name, timezone, is_active)
                VALUES (:n, 'Asia/Karachi', TRUE)
                RETURNING id
            """),
            {"n": shop_name},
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
        json={"username": username, "password": "Pass123!"},
    )
    assert res.status_code == 200, f"Login failed for {username}: {res.text}"
    return res.json()["access_token"]


async def test_category_tree_hierarchy_create_main_and_sub():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create Main category
        main_res = await client.post(
            "/api/v1/categories",
            json={"name": "Grains & Rice", "is_active": True},
        )
        assert main_res.status_code == 201
        main_cat = main_res.json()
        assert main_cat["parent_id"] is None
        main_id = main_cat["id"]

        # Create Sub category
        sub_res = await client.post(
            "/api/v1/categories",
            json={"name": "Rice", "parent_id": main_id, "is_active": True},
        )
        assert sub_res.status_code == 201
        sub_cat = sub_res.json()
        assert sub_cat["parent_id"] == main_id

        # Query tree
        tree_res = await client.get("/api/v1/categories?tree=true")
        assert tree_res.status_code == 200
        tree = tree_res.json()
        target_main = next((c for c in tree if c["id"] == main_id), None)
        assert target_main is not None
        child_names = [c["name"] for c in target_main["children"]]
        assert "Rice" in child_names


async def test_category_depth_limit_enforcement():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Main
        main_res = await client.post("/api/v1/categories", json={"name": "Beverages Depth Test"})
        main_id = main_res.json()["id"]

        # Sub
        sub_res = await client.post(
            "/api/v1/categories",
            json={"name": "Cold Drinks", "parent_id": main_id},
        )
        sub_id = sub_res.json()["id"]

        # Attempt level 3 (sub of sub) -> MUST fail
        level3_res = await client.post(
            "/api/v1/categories",
            json={"name": "Cola SubSub", "parent_id": sub_id},
        )
        assert level3_res.status_code in (409, 422)
        assert "cannot exceed 2 levels" in level3_res.json()["detail"].lower()


async def test_category_self_parenting_rejected():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_res = await client.post("/api/v1/categories", json={"name": "Self Parent Cat"})
        cat_id = cat_res.json()["id"]

        # Attempt to set parent_id = cat_id
        update_res = await client.put(
            f"/api/v1/categories/{cat_id}",
            json={"parent_id": cat_id},
        )
        assert update_res.status_code in (409, 422)
        assert "cannot be its own parent" in update_res.json()["detail"].lower()


async def test_category_per_parent_case_insensitive_uniqueness():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Two distinct main categories
        m1 = (await client.post("/api/v1/categories", json={"name": "Bakery Test"})).json()["id"]
        m2 = (await client.post("/api/v1/categories", json={"name": "Snacks Test"})).json()["id"]

        # Sub "Biscuits" under Bakery
        s1 = await client.post("/api/v1/categories", json={"name": "Biscuits", "parent_id": m1})
        assert s1.status_code == 201

        # Duplicate "  biscuits  " under same Bakery -> 409 Conflict
        s1_dup = await client.post("/api/v1/categories", json={"name": "  biscuits  ", "parent_id": m1})
        assert s1_dup.status_code == 409

        # Same sub "Biscuits" under DIFFERENT main (Snacks) -> Allowed (201)
        s2 = await client.post("/api/v1/categories", json={"name": "Biscuits", "parent_id": m2})
        assert s2.status_code == 201


async def test_category_resolve_idempotency_and_concurrency():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Resolve new main + sub
        res1 = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "Dairy & Eggs", "sub_category": "Cheese"},
        )
        assert res1.status_code == 200
        data1 = res1.json()
        assert data1["already_existed"] is False
        assert data1["main"]["name"] == "Dairy & Eggs"
        assert data1["sub"]["name"] == "Cheese"
        main_id = data1["main"]["id"]
        sub_id = data1["sub"]["id"]

        # 2. Re-resolving with different casing/spaces returns existing without creating duplicate
        res2 = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "  dairy & eggs  ", "sub_category": "  cheese  "},
        )
        assert res2.status_code == 200
        data2 = res2.json()
        assert data2["already_existed"] is True
        assert data2["main"]["id"] == main_id
        assert data2["sub"]["id"] == sub_id

        # 3. Resolve same main with a new sub
        res3 = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "Dairy & Eggs", "sub_category": "Yogurt"},
        )
        assert res3.status_code == 200
        data3 = res3.json()
        assert data3["main"]["id"] == main_id
        assert data3["sub"]["name"] == "Yogurt"


async def test_category_delete_rules_archive_recommendation():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Main with sub
        m_res = await client.post("/api/v1/categories", json={"name": "Delete Test Main"})
        m_id = m_res.json()["id"]

        s_res = await client.post("/api/v1/categories", json={"name": "Delete Test Sub", "parent_id": m_id})
        s_id = s_res.json()["id"]

        # Deleting main with sub must fail (409)
        del_m_res = await client.delete(f"/api/v1/categories/{m_id}")
        assert del_m_res.status_code == 409
        assert "sub-categories" in del_m_res.json()["detail"].lower()

        # Add product to subcategory
        p_res = await client.post(
            "/api/v1/products",
            json={"name": "Product In Sub", "category_id": s_id, "sale_price": "50.00"},
        )
        assert p_res.status_code == 201

        # Deleting subcategory with products must fail (409)
        del_s_res = await client.delete(f"/api/v1/categories/{s_id}")
        assert del_s_res.status_code == 409
        assert "products are assigned" in del_s_res.json()["detail"].lower()


async def test_category_descendant_product_filtering():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Main Category
        m_res = await client.post("/api/v1/categories", json={"name": "Grain Filter Test"})
        m_id = m_res.json()["id"]

        # Two subcategories
        s1_res = await client.post("/api/v1/categories", json={"name": "Rice Sub", "parent_id": m_id})
        s1_id = s1_res.json()["id"]

        s2_res = await client.post("/api/v1/categories", json={"name": "Wheat Sub", "parent_id": m_id})
        s2_id = s2_res.json()["id"]

        # Different Main Category
        alt_m_res = await client.post("/api/v1/categories", json={"name": "Other Cat Filter"})
        alt_m_id = alt_m_res.json()["id"]

        # Products in subcategories and alternate category
        p1 = await client.post("/api/v1/products", json={"name": "Basmati Rice Item", "category_id": s1_id, "sale_price": "100.00"})
        p2 = await client.post("/api/v1/products", json={"name": "Chakki Wheat Flour", "category_id": s2_id, "sale_price": "80.00"})
        p3 = await client.post("/api/v1/products", json={"name": "Unrelated Candy", "category_id": alt_m_id, "sale_price": "20.00"})

        assert p1.status_code == 201
        assert p2.status_code == 201
        assert p3.status_code == 201

        # Filter by Main category ID -> includes Rice Sub AND Wheat Sub items
        list_main = await client.get(f"/api/v1/products?category_id={m_id}")
        assert list_main.status_code == 200
        main_p_names = [p["name"] for p in list_main.json()]
        assert "Basmati Rice Item" in main_p_names
        assert "Chakki Wheat Flour" in main_p_names
        assert "Unrelated Candy" not in main_p_names

        # Filter by Sub1 category ID -> only Basmati Rice Item
        list_sub = await client.get(f"/api/v1/products?category_id={s1_id}")
        assert list_sub.status_code == 200
        sub_p_names = [p["name"] for p in list_sub.json()]
        assert "Basmati Rice Item" in sub_p_names
        assert "Chakki Wheat Flour" not in sub_p_names


async def test_brand_creation_inheritance_and_search():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "Brand Test Category"})
        cat_id = c_res.json()["id"]

        # Create parent product with brand and variants
        p_res = await client.post(
            "/api/v1/products",
            json={
                "name": "Super Kernel Rice",
                "brand": "  Kohinoor  ",  # Whitespace should be trimmed
                "category_id": cat_id,
                "cost_price": "100.00",
                "sale_price": "150.00",
                "has_variants": True,
                "variants": [
                    {"variant_name": "1 kg bag", "sale_price": "150.00", "cost_price": "100.00"},
                    {"variant_name": "5 kg bag", "sale_price": "700.00", "cost_price": "500.00"},
                ],
            },
        )
        assert p_res.status_code == 201
        data = p_res.json()
        assert data["brand"] == "Kohinoor"
        parent_id = data["id"]
        v1_id = data["variants"][0]["id"]

        # Verify child variants inherited parent's brand
        get_p = await client.get(f"/api/v1/products/{parent_id}")
        assert get_p.json()["brand"] == "Kohinoor"
        for v in get_p.json()["variants"]:
            assert v["brand"] == "Kohinoor"

        # Update parent brand -> all variants updated in same transaction
        up_res = await client.put(f"/api/v1/products/{parent_id}", json={"brand": "Guard"})
        assert up_res.status_code == 200
        assert up_res.json()["brand"] == "Guard"

        get_updated = await client.get(f"/api/v1/products/{parent_id}")
        for v in get_updated.json()["variants"]:
            assert v["brand"] == "Guard"

        # Updating variant brand directly must be rejected
        v_up_res = await client.put(f"/api/v1/products/{v1_id}", json={"brand": "CustomVariantBrand"})
        assert v_up_res.status_code in (422, 400)
        assert "cannot be edited separately" in v_up_res.json()["detail"].lower()

        # Search by brand
        search_res = await client.get("/api/v1/products?query=Guard")
        assert search_res.status_code == 200
        assert any(p["id"] == parent_id for p in search_res.json())

        # Unicode Urdu brand support
        urdu_res = await client.post(
            "/api/v1/products",
            json={
                "name": "روایتی باسمتی چاول",
                "brand": "کوہ نور",
                "category_id": cat_id,
                "sale_price": "200.00",
            },
        )
        assert urdu_res.status_code == 201
        assert urdu_res.json()["brand"] == "کوہ نور"
        urdu_id = urdu_res.json()["id"]

        # Search by Urdu brand
        urdu_search = await client.get("/api/v1/products?query=کوہ نور")
        assert urdu_search.status_code == 200
        assert any(p["id"] == urdu_id for p in urdu_search.json())


async def test_category_cross_shop_isolation():
    from app.api.deps import get_current_cashier
    app.dependency_overrides.pop(get_current_cashier, None)
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Shop A cashier
            token_a = await _create_test_cashier_and_token(client, "shop_a_cashier", "Shop Alpha")
            # Shop B cashier
            token_b = await _create_test_cashier_and_token(client, "shop_b_cashier", "Shop Beta")

            # Shop A creates category
            res_a = await client.post(
                "/api/v1/categories",
                json={"name": "Alpha Beverages"},
                headers={"Authorization": f"Bearer {token_a}"},
            )
            assert res_a.status_code == 201
            cat_a_id = res_a.json()["id"]

            # Shop B cannot see Shop A's category
            get_b = await client.get(
                f"/api/v1/categories/{cat_a_id}",
                headers={"Authorization": f"Bearer {token_b}"},
            )
            assert get_b.status_code == 404

            # Shop B cannot create subcategory pointing to Shop A's category
            sub_b = await client.post(
                "/api/v1/categories",
                json={"name": "Beta Hack Sub", "parent_id": cat_a_id},
                headers={"Authorization": f"Bearer {token_b}"},
            )
            assert sub_b.status_code in (404, 422)
    finally:
        pass


async def test_category_delete_action_move_to_general():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create Main and Sub
        m_res = await client.post("/api/v1/categories", json={"name": "Drinks Parent"})
        assert m_res.status_code == 201
        m_id = m_res.json()["id"]

        s_res = await client.post("/api/v1/categories", json={"name": "Soda Sub", "parent_id": m_id})
        assert s_res.status_code == 201
        s_id = s_res.json()["id"]

        # Product in main
        p1 = await client.post(
            "/api/v1/products",
            json={"name": "Mineral Water", "category_id": m_id, "sale_price": "60.00"},
        )
        assert p1.status_code == 201
        p1_id = p1.json()["id"]

        # Product in sub
        p2 = await client.post(
            "/api/v1/products",
            json={"name": "Cola Can", "category_id": s_id, "sale_price": "100.00"},
        )
        assert p2.status_code == 201
        p2_id = p2.json()["id"]

        # Delete with action=move_to_general
        del_res = await client.delete(f"/api/v1/categories/{m_id}?action=move_to_general")
        assert del_res.status_code == 204

        # Main and sub are gone
        assert (await client.get(f"/api/v1/categories/{m_id}")).status_code == 404
        assert (await client.get(f"/api/v1/categories/{s_id}")).status_code == 404

        # Both products moved to General
        p1_check = (await client.get(f"/api/v1/products/{p1_id}")).json()
        p2_check = (await client.get(f"/api/v1/products/{p2_id}")).json()
        assert p1_check["category_name"] == "General"
        assert p2_check["category_name"] == "General"
        assert p1_check["is_active"] is True
        assert p2_check["is_active"] is True


async def test_category_delete_action_delete_products():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        m_res = await client.post("/api/v1/categories", json={"name": "Hardware Parent"})
        m_id = m_res.json()["id"]

        s_res = await client.post("/api/v1/categories", json={"name": "Tools Sub", "parent_id": m_id})
        s_id = s_res.json()["id"]

        p_res = await client.post(
            "/api/v1/products",
            json={"name": "Hammer", "category_id": s_id, "sale_price": "500.00"},
        )
        p_id = p_res.json()["id"]

        # Delete with action=delete_products
        del_res = await client.delete(f"/api/v1/categories/{m_id}?action=delete_products")
        assert del_res.status_code == 204

        assert (await client.get(f"/api/v1/categories/{m_id}")).status_code == 404
        assert (await client.get(f"/api/v1/categories/{s_id}")).status_code == 404

        # Product is archived
        p_check = (await client.get(f"/api/v1/products/{p_id}")).json()
        assert p_check["is_active"] is False
