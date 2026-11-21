"""Hierarchical 2-level categories and product brand.

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-11-21 16:30:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.sql import text


# revision identifiers, used by Alembic.
revision: str = 'd4e5f6a7b8c9'
down_revision: Union[str, None] = 'c3d4e5f6a7b8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Confirm composite unique constraint on categories (shop_id, id) exists
    # It was created as 'uq_categories_shop_id_id' in revision 8c1d2e3f4a5b.
    # To ensure idempotency and safety, check its existence:
    conn = op.get_bind()
    has_uq_shop_id = conn.execute(text("""
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_categories_shop_id_id'
    """)).scalar()
    if not has_uq_shop_id:
        op.create_unique_constraint('uq_categories_shop_id_id', 'categories', ['shop_id', 'id'])

    # 2. DROP uq_categories_shop_name_lower FIRST, before changing any rows
    op.execute(text("DROP INDEX IF EXISTS uq_categories_shop_name_lower;"))

    # 3. Add parent_id INTEGER NULL, composite FK (shop_id, parent_id) -> categories(shop_id, id) ON DELETE RESTRICT
    op.add_column('categories', sa.Column('parent_id', sa.Integer(), nullable=True))
    op.create_foreign_key(
        'fk_categories_parent_shop',
        'categories',
        'categories',
        ['shop_id', 'parent_id'],
        ['shop_id', 'id'],
        ondelete='RESTRICT',
    )
    op.create_check_constraint(
        'ck_categories_no_self_parent',
        'categories',
        'parent_id IS NULL OR parent_id <> id',
    )

    # 4. Enforce max depth 2 with a database trigger
    # A category that has a parent cannot be a parent (depth <= 2).
    # A category with existing children cannot be assigned a parent.
    op.execute(text("""
        CREATE OR REPLACE FUNCTION fn_check_category_depth()
        RETURNS TRIGGER AS $$
        BEGIN
            IF NEW.parent_id IS NOT NULL THEN
                -- Rule 4a: Referenced parent must not have a parent (max depth 2)
                IF EXISTS (
                    SELECT 1 FROM categories
                    WHERE id = NEW.parent_id AND shop_id = NEW.shop_id AND parent_id IS NOT NULL
                ) THEN
                    RAISE EXCEPTION 'Category hierarchy cannot exceed 2 levels (Main -> Sub). Referenced parent category % already has a parent.', NEW.parent_id;
                END IF;

                -- Rule 4b: Category being assigned a parent must not already have child subcategories
                IF TG_OP = 'UPDATE' AND EXISTS (
                    SELECT 1 FROM categories
                    WHERE parent_id = NEW.id AND shop_id = NEW.shop_id
                ) THEN
                    RAISE EXCEPTION 'Category hierarchy cannot exceed 2 levels (Main -> Sub). Category % already has subcategories and cannot be assigned a parent.', NEW.id;
                END IF;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    """))

    op.execute(text("""
        CREATE TRIGGER trg_categories_max_depth
        BEFORE INSERT OR UPDATE ON categories
        FOR EACH ROW
        EXECUTE FUNCTION fn_check_category_depth();
    """))

    # 5. New unique indexes:
    # Top-level: (shop_id, lower(trim(name))) WHERE parent_id IS NULL
    op.execute(text("""
        CREATE UNIQUE INDEX uq_categories_shop_parent_null_name
        ON categories (shop_id, lower(trim(name)))
        WHERE parent_id IS NULL;
    """))
    # Subs: (shop_id, parent_id, lower(trim(name))) WHERE parent_id IS NOT NULL
    op.execute(text("""
        CREATE UNIQUE INDEX uq_categories_shop_parent_name
        ON categories (shop_id, parent_id, lower(trim(name)))
        WHERE parent_id IS NOT NULL;
    """))

    # Helper indexes for FK lookups and hierarchy joins
    op.create_index('idx_categories_parent_id', 'categories', ['parent_id'])
    op.create_index('idx_categories_shop_parent', 'categories', ['shop_id', 'parent_id'])

    # 6. Data migration of flat names containing " > ":
    # Rules:
    # - Split on the FIRST " > " only.
    # - If name has more than one separator or an empty part, leave untouched and report.
    # - Reuse an existing top-level category with the same normalised main name instead of creating duplicate.
    # - If two flat names collapse to the same sub under the same main, report collision and stop that row.
    # - Keep existing category row IDs so products.category_id stays valid.
    # - Idempotent (running twice changes nothing).
    op.execute(text("""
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
                -- Count occurrences of ' > '
                v_sep_count := (length(r.name) - length(replace(r.name, ' > ', ''))) / 3;
                IF v_sep_count > 1 THEN
                    RAISE NOTICE 'Skipping category id=% shop_id=% name="%" (multiple separators: %)', r.id, r.shop_id, r.name, v_sep_count;
                    v_skipped_count := v_skipped_count + 1;
                    CONTINUE;
                END IF;

                -- Split on the first ' > '
                v_main_name := trim(split_part(r.name, ' > ', 1));
                v_sub_name := trim(substr(r.name, strpos(r.name, ' > ') + 3));

                IF v_main_name = '' OR v_sub_name = '' THEN
                    RAISE NOTICE 'Skipping category id=% shop_id=% name="%" (empty main or sub part)', r.id, r.shop_id, r.name;
                    v_skipped_count := v_skipped_count + 1;
                    CONTINUE;
                END IF;

                -- Find existing top-level main category in the same shop
                SELECT id INTO v_main_id
                FROM categories
                WHERE shop_id = r.shop_id
                  AND parent_id IS NULL
                  AND lower(trim(name)) = lower(v_main_name);

                IF v_main_id IS NULL THEN
                    -- Create new top-level main category
                    INSERT INTO categories (shop_id, name, is_active, created_at, updated_at)
                    VALUES (r.shop_id, v_main_name, TRUE, NOW(), NOW())
                    RETURNING id INTO v_main_id;
                    v_created_main_count := v_created_main_count + 1;
                    RAISE NOTICE 'Created main category "%" (id=%) for shop_id=%', v_main_name, v_main_id, r.shop_id;
                ELSE
                    v_reused_main_count := v_reused_main_count + 1;
                    RAISE NOTICE 'Reused main category "%" (id=%) for shop_id=%', v_main_name, v_main_id, r.shop_id;
                END IF;

                -- Check for subcategory collision under this main category
                IF EXISTS (
                    SELECT 1 FROM categories
                    WHERE shop_id = r.shop_id
                      AND parent_id = v_main_id
                      AND id <> r.id
                      AND lower(trim(name)) = lower(v_sub_name)
                ) THEN
                    RAISE NOTICE 'Collision detected for subcategory "%" under main id=% (shop_id=%). Leaving row id=% untouched.', v_sub_name, v_main_id, r.shop_id, r.id;
                    v_collision_count := v_collision_count + 1;
                    CONTINUE;
                END IF;

                -- Update the existing category row in place: preserve id so products.category_id remains valid!
                UPDATE categories
                SET name = v_sub_name,
                    parent_id = v_main_id,
                    updated_at = NOW()
                WHERE id = r.id;

                v_converted_count := v_converted_count + 1;
                RAISE NOTICE 'Converted category id=% to subcategory "%" under main id=%', r.id, v_sub_name, v_main_id;
            END LOOP;

            RAISE NOTICE '--- Migration Summary: converted=%, reused_main=%, created_main=%, skipped=%, collisions=% ---',
                v_converted_count, v_reused_main_count, v_created_main_count, v_skipped_count, v_collision_count;
        END $$;
    """))

    # 8. Add products.brand VARCHAR(100) NULL and index
    op.add_column('products', sa.Column('brand', sa.String(100), nullable=True))
    op.execute(text("""
        CREATE INDEX idx_products_shop_brand_lower
        ON products (shop_id, lower(trim(brand)))
        WHERE brand IS NOT NULL;
    """))
    # Under ADR-0004, lumapos_app has column-level UPDATE on products (stock is protected).
    # Grant UPDATE on new/variant columns to lumapos_app so variant editing and family conversion succeed.
    op.execute(text("""
        GRANT UPDATE (
            brand,
            has_variants,
            parent_id,
            variant_name,
            description,
            pack_quantity
        ) ON public.products TO lumapos_app;
    """))


def downgrade() -> None:
    # 1. Revoke column UPDATE permissions and drop products.brand
    op.execute(text("""
        REVOKE UPDATE (
            brand,
            has_variants,
            parent_id,
            variant_name,
            description,
            pack_quantity
        ) ON public.products FROM lumapos_app;
    """))
    op.execute(text("DROP INDEX IF EXISTS idx_products_shop_brand_lower;"))
    op.drop_column('products', 'brand')

    # 2. Re-join category names as 'main > sub' before dropping hierarchy
    op.execute(text("""
        DO $$
        DECLARE
            r RECORD;
            v_parent_name TEXT;
            v_joined_name TEXT;
        BEGIN
            FOR r IN (
                SELECT c.id, c.name, p.name AS parent_name
                FROM categories c
                JOIN categories p ON c.parent_id = p.id
                WHERE c.parent_id IS NOT NULL
                ORDER BY c.id
            ) LOOP
                v_joined_name := r.parent_name || ' > ' || r.name;
                IF length(v_joined_name) > 100 THEN
                    RAISE NOTICE 'Truncating joined category name id=% from % to 100 chars', r.id, length(v_joined_name);
                    v_joined_name := substring(v_joined_name FROM 1 FOR 100);
                END IF;

                UPDATE categories
                SET name = v_joined_name,
                    parent_id = NULL
                WHERE id = r.id;
            END LOOP;
        END $$;
    """))

    # 3. Drop trigger and depth function
    op.execute(text("DROP TRIGGER IF EXISTS trg_categories_max_depth ON categories;"))
    op.execute(text("DROP FUNCTION IF EXISTS fn_check_category_depth();"))

    # 4. Drop hierarchy indexes and check constraint
    op.drop_index('idx_categories_shop_parent', table_name='categories')
    op.drop_index('idx_categories_parent_id', table_name='categories')
    op.execute(text("DROP INDEX IF EXISTS uq_categories_shop_parent_name;"))
    op.execute(text("DROP INDEX IF EXISTS uq_categories_shop_parent_null_name;"))

    op.drop_constraint('ck_categories_no_self_parent', 'categories', type_='check')
    op.drop_constraint('fk_categories_parent_shop', 'categories', type_='foreignkey')
    op.drop_column('categories', 'parent_id')

    # 5. Restore old unique index uq_categories_shop_name_lower
    op.execute(text("""
        CREATE UNIQUE INDEX uq_categories_shop_name_lower
        ON categories (shop_id, lower(trim(name)));
    """))
