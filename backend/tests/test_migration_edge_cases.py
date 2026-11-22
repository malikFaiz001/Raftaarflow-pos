"""Repeatable unit tests for hierarchical category migration logic and depth trigger edge cases."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings

pytestmark = pytest.mark.asyncio


async def _create_scratch_test_shop(conn, name: str) -> int:
    return await conn.scalar(
        text("INSERT INTO shops (name, timezone, is_active) VALUES (:n, 'Asia/Karachi', TRUE) RETURNING id"),
        {"n": name},
    )


async def test_depth_trigger_direction_1_child_under_child_rejected():
    """Trigger rejection direction 1: A category cannot have a parent that itself has a parent."""
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        sid = await _create_scratch_test_shop(conn, "Depth Shop 1")
        # Level 1: Root category
        c1 = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Root 1', TRUE) RETURNING id"),
            {"s": sid},
        )
        # Level 2: Subcategory
        c2 = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, parent_id, is_active) VALUES (:s, 'Sub 1', :p, TRUE) RETURNING id"),
            {"s": sid, "p": c1},
        )

        # Level 3: Child under subcategory MUST fail with 23514 / trigger exception
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(
                text("INSERT INTO categories (shop_id, name, parent_id, is_active) VALUES (:s, 'Sub-Sub 1', :p, TRUE)"),
                {"s": sid, "p": c2},
            )
        assert "Category hierarchy cannot exceed 2 levels" in str(exc_info.value)
        await conn.rollback()
    await engine.dispose()


async def test_depth_trigger_direction_2_parent_assigned_new_parent_rejected():
    """Trigger rejection direction 2: Updating a parent category's parent_id when it already has children MUST fail."""
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        sid = await _create_scratch_test_shop(conn, "Depth Shop 2")
        # Main A
        main_a = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Main A', TRUE) RETURNING id"),
            {"s": sid},
        )
        # Sub under Main A
        await conn.scalar(
            text("INSERT INTO categories (shop_id, name, parent_id, is_active) VALUES (:s, 'Child A1', :p, TRUE) RETURNING id"),
            {"s": sid, "p": main_a},
        )
        # Main B
        main_b = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Main B', TRUE) RETURNING id"),
            {"s": sid},
        )

        # Attempt to set Main A's parent_id to Main B (which would make Child A1 level 3)
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(
                text("UPDATE categories SET parent_id = :pb WHERE id = :ma"),
                {"pb": main_b, "ma": main_a},
            )
        assert "Category hierarchy cannot exceed 2 levels" in str(exc_info.value)
        await conn.rollback()
    await engine.dispose()


async def test_migration_plpgsql_data_conversion_and_edge_cases():
    """Verify PL/pgSQL migration logic for:
    1. Multi-separator names: skipped.
    2. Empty main/sub parts: skipped.
    3. Existing main reuse: reused.
    4. Subcategory name collision: collision counted, row left untouched.
    5. Clean conversion and product reference preservation.
    6. Unicode Urdu text handling.
    """
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        sid = await _create_scratch_test_shop(conn, "Migration Drill Shop")

        # 1. Multi-separator category
        multi_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Bakery > Pastry > Croissant', TRUE) RETURNING id"),
            {"s": sid},
        )
        # 2. Empty main part
        empty_main_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, ' > Broken Main', TRUE) RETURNING id"),
            {"s": sid},
        )
        # 3. Empty sub part
        empty_sub_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Broken Sub > ', TRUE) RETURNING id"),
            {"s": sid},
        )
        # 4. Pre-existing main category
        beverages_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Beverages', TRUE) RETURNING id"),
            {"s": sid},
        )
        # 5. Flat category to be converted and reuse 'Beverages'
        beverages_sub_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Beverages > Cold Drinks', TRUE) RETURNING id"),
            {"s": sid},
        )
        # 6. Pre-existing subcategory to cause a collision
        dairy_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Dairy', TRUE) RETURNING id"),
            {"s": sid},
        )
        existing_sub_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, parent_id, is_active) VALUES (:s, 'Whole Milk', :p, TRUE) RETURNING id"),
            {"s": sid, "p": dairy_id},
        )
        # 7. Flat category that collides with 'Dairy > Whole Milk'
        colliding_flat_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Dairy > whole milk ', TRUE) RETURNING id"),
            {"s": sid},
        )
        # 8. Clean flat category requiring brand new main
        snacks_flat_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Snacks > Potato Chips', TRUE) RETURNING id"),
            {"s": sid},
        )
        # 9. Clean Urdu category
        urdu_flat_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'مشروبات > جوس', TRUE) RETURNING id"),
            {"s": sid},
        )

        # Attach a product to snacks_flat_id to ensure products.category_id reference stays valid
        prod_id = await conn.scalar(
            text("""
                INSERT INTO products (shop_id, category_id, name, sku, sale_price, cost_price, stock, min_stock, unit, is_active)
                VALUES (:s, :cid, 'Lays Masala 50g', 'SKU-SNK-01', 50.00, 40.00, 20.000, 5.000, 'pack', TRUE)
                RETURNING id
            """),
            {"s": sid, "cid": snacks_flat_id},
        )

        await conn.commit()

        # Execute migration logic DO block
        migration_sql = """
        DO $$
        DECLARE
            r RECORD;
            v_main_name TEXT;
            v_sub_name TEXT;
            v_main_id INT;
            v_sep_count INT;
            v_converted_count INT := 0;
            v_reused_main_count INT := 0;
            v_created_main_count INT := 0;
            v_skipped_count INT := 0;
            v_collision_count INT := 0;
        BEGIN
            FOR r IN (
                SELECT id, shop_id, name
                FROM categories
                WHERE parent_id IS NULL AND name LIKE '% > %'
                ORDER BY shop_id, id
            ) LOOP
                v_sep_count := (length(r.name) - length(replace(r.name, ' > ', ''))) / 3;
                IF v_sep_count > 1 THEN
                    v_skipped_count := v_skipped_count + 1;
                    CONTINUE;
                END IF;

                v_main_name := trim(split_part(r.name, ' > ', 1));
                v_sub_name := trim(substr(r.name, strpos(r.name, ' > ') + 3));

                IF v_main_name = '' OR v_sub_name = '' THEN
                    v_skipped_count := v_skipped_count + 1;
                    CONTINUE;
                END IF;

                SELECT id INTO v_main_id
                FROM categories
                WHERE shop_id = r.shop_id
                  AND parent_id IS NULL
                  AND lower(trim(name)) = lower(v_main_name);

                IF v_main_id IS NULL THEN
                    INSERT INTO categories (shop_id, name, is_active, created_at, updated_at)
                    VALUES (r.shop_id, v_main_name, TRUE, NOW(), NOW())
                    RETURNING id INTO v_main_id;
                    v_created_main_count := v_created_main_count + 1;
                ELSE
                    v_reused_main_count := v_reused_main_count + 1;
                END IF;

                IF EXISTS (
                    SELECT 1 FROM categories
                    WHERE shop_id = r.shop_id
                      AND parent_id = v_main_id
                      AND id <> r.id
                      AND lower(trim(name)) = lower(v_sub_name)
                ) THEN
                    v_collision_count := v_collision_count + 1;
                    CONTINUE;
                END IF;

                UPDATE categories
                SET name = v_sub_name,
                    parent_id = v_main_id,
                    updated_at = NOW()
                WHERE id = r.id;

                v_converted_count := v_converted_count + 1;
            END LOOP;

            -- Store summary in temporary table for assertion verification
            CREATE TEMP TABLE IF NOT EXISTS _migration_counts (
                converted INT,
                reused_main INT,
                created_main INT,
                skipped INT,
                collisions INT
            );
            TRUNCATE _migration_counts;
            INSERT INTO _migration_counts VALUES (
                v_converted_count, v_reused_main_count, v_created_main_count, v_skipped_count, v_collision_count
            );
        END $$;
        """
        await conn.execute(text(migration_sql))
        await conn.commit()

        # Verify summary counts
        counts_row = (await conn.execute(text("SELECT converted, reused_main, created_main, skipped, collisions FROM _migration_counts"))).one()
        converted, reused_main, created_main, skipped, collisions = counts_row

        # Verification of results:
        # Skipped: 3 (multi_id, empty_main_id, empty_sub_id)
        assert skipped == 3, f"Expected 3 skipped, got {skipped}"
        # Collisions: 1 (colliding_flat_id collided with existing Whole Milk under Dairy)
        assert collisions == 1, f"Expected 1 collision, got {collisions}"
        # Created main: 2 ('Snacks' and 'مشروبات')
        assert created_main == 2, f"Expected 2 created_main, got {created_main}"
        # Reused main: 2 ('Beverages' and 'Dairy')
        assert reused_main == 2, f"Expected 2 reused_main, got {reused_main}"
        # Converted: 3 ('Cold Drinks' under Beverages, 'Potato Chips' under Snacks, 'جوس' under مشروبات)
        assert converted == 3, f"Expected 3 converted, got {converted}"

        # Verify multi-separator row was untouched
        multi_row = (await conn.execute(text("SELECT name, parent_id FROM categories WHERE id = :id"), {"id": multi_id})).one()
        assert multi_row[0] == "Bakery > Pastry > Croissant"
        assert multi_row[1] is None

        # Verify product category link was preserved
        p_row = (await conn.execute(text("SELECT category_id FROM products WHERE id = :id"), {"id": prod_id})).one()
        assert p_row[0] == snacks_flat_id

        # Verify snacks_flat_id is now 'Potato Chips' under 'Snacks'
        c_row = (await conn.execute(text("SELECT name, parent_id FROM categories WHERE id = :id"), {"id": snacks_flat_id})).one()
        assert c_row[0] == "Potato Chips"
        assert c_row[1] is not None
        parent_name = await conn.scalar(text("SELECT name FROM categories WHERE id = :id"), {"id": c_row[1]})
        assert parent_name == "Snacks"

        # Verify Urdu category was converted cleanly
        urdu_row = (await conn.execute(text("SELECT name, parent_id FROM categories WHERE id = :id"), {"id": urdu_flat_id})).one()
        assert urdu_row[0] == "جوس"
        urdu_parent_name = await conn.scalar(text("SELECT name FROM categories WHERE id = :id"), {"id": urdu_row[1]})
        assert urdu_parent_name == "مشروبات"

    await engine.dispose()


async def test_migration_duplicate_collapse_and_whitespace():
    """Verify migration collapses whitespace/case duplicates and logs collision (A4).

    Scenario:
    Two flat categories: 'Bakery > Plain Bread' and ' bakery >  plain bread '.
    Expected result:
    - 1st row creates main 'Bakery' and converts to sub 'Plain Bread'.
    - 2nd row reuses main 'Bakery', detects collision with existing 'Plain Bread',
      leaves row untouched, and increments collision counter.
    - Summary counters: converted=1, reused_main=1, created_main=1, skipped=0, collisions=1.
    """
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        sid = await _create_scratch_test_shop(conn, "Whitespace Duplicate Shop")

        c1_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, 'Bakery > Plain Bread', TRUE) RETURNING id"),
            {"s": sid},
        )
        c2_id = await conn.scalar(
            text("INSERT INTO categories (shop_id, name, is_active) VALUES (:s, ' bakery >  plain bread ', TRUE) RETURNING id"),
            {"s": sid},
        )
        await conn.commit()

        # Run the PL/pgSQL migration DO block
        migration_sql = """
        DO $$
        DECLARE
            r RECORD;
            v_main_name TEXT;
            v_sub_name TEXT;
            v_main_id INT;
            v_sep_count INT;
            v_converted_count INT := 0;
            v_reused_main_count INT := 0;
            v_created_main_count INT := 0;
            v_skipped_count INT := 0;
            v_collision_count INT := 0;
        BEGIN
            FOR r IN (
                SELECT id, shop_id, name
                FROM categories
                WHERE parent_id IS NULL AND name LIKE '% > %'
                ORDER BY shop_id, id
            ) LOOP
                v_sep_count := (length(r.name) - length(replace(r.name, ' > ', ''))) / 3;
                IF v_sep_count > 1 THEN
                    v_skipped_count := v_skipped_count + 1;
                    CONTINUE;
                END IF;

                v_main_name := trim(split_part(r.name, ' > ', 1));
                v_sub_name := trim(substr(r.name, strpos(r.name, ' > ') + 3));

                IF v_main_name = '' OR v_sub_name = '' THEN
                    v_skipped_count := v_skipped_count + 1;
                    CONTINUE;
                END IF;

                SELECT id INTO v_main_id
                FROM categories
                WHERE shop_id = r.shop_id
                  AND parent_id IS NULL
                  AND lower(trim(name)) = lower(v_main_name);

                IF v_main_id IS NULL THEN
                    INSERT INTO categories (shop_id, name, is_active, created_at, updated_at)
                    VALUES (r.shop_id, v_main_name, TRUE, NOW(), NOW())
                    RETURNING id INTO v_main_id;
                    v_created_main_count := v_created_main_count + 1;
                ELSE
                    v_reused_main_count := v_reused_main_count + 1;
                END IF;

                IF EXISTS (
                    SELECT 1 FROM categories
                    WHERE shop_id = r.shop_id
                      AND parent_id = v_main_id
                      AND id <> r.id
                      AND lower(trim(name)) = lower(v_sub_name)
                ) THEN
                    v_collision_count := v_collision_count + 1;
                    CONTINUE;
                END IF;

                UPDATE categories
                SET name = v_sub_name,
                    parent_id = v_main_id,
                    updated_at = NOW()
                WHERE id = r.id;

                v_converted_count := v_converted_count + 1;
            END LOOP;

            CREATE TEMP TABLE IF NOT EXISTS _migration_counts (
                converted INT,
                reused_main INT,
                created_main INT,
                skipped INT,
                collisions INT
            );
            TRUNCATE _migration_counts;
            INSERT INTO _migration_counts VALUES (
                v_converted_count, v_reused_main_count, v_created_main_count, v_skipped_count, v_collision_count
            );
        END $$;
        """
        await conn.execute(text(migration_sql))
        await conn.commit()

        # Verify summary counters: converted=1, reused_main=1, created_main=1, skipped=0, collisions=1
        counts_row = (await conn.execute(text("SELECT converted, reused_main, created_main, skipped, collisions FROM _migration_counts"))).one()
        converted, reused_main, created_main, skipped, collisions = counts_row

        assert converted == 1, f"Expected converted=1, got {converted}"
        assert reused_main == 1, f"Expected reused_main=1, got {reused_main}"
        assert created_main == 1, f"Expected created_main=1, got {created_main}"
        assert skipped == 0, f"Expected skipped=0, got {skipped}"
        assert collisions == 1, f"Expected collisions=1, got {collisions}"

        # Verify c1_id was converted to 'Plain Bread' under main category 'Bakery'
        c1_row = (await conn.execute(text("SELECT name, parent_id FROM categories WHERE id = :id"), {"id": c1_id})).one()
        assert c1_row[0] == "Plain Bread"
        assert c1_row[1] is not None
        parent_name = await conn.scalar(text("SELECT name FROM categories WHERE id = :id"), {"id": c1_row[1]})
        assert parent_name == "Bakery"

        # Verify c2_id was left untouched due to collision
        c2_row = (await conn.execute(text("SELECT name, parent_id FROM categories WHERE id = :id"), {"id": c2_id})).one()
        assert c2_row[0] == " bakery >  plain bread "
        assert c2_row[1] is None

    await engine.dispose()
