"""phase1_multitenancy_shops

Revision ID: 7a8b9c0d1e2f
Revises: 6f8a9b0c1d2e
Create Date: 2026-11-18 11:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '7a8b9c0d1e2f'
down_revision: Union[str, None] = '6f8a9b0c1d2e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create shops table
    op.create_table(
        'shops',
        sa.Column('id', sa.BigInteger(), server_default=sa.text('GENERATED ALWAYS AS IDENTITY'), autoincrement=True, nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('phone_number', sa.String(length=50), server_default=sa.text("''"), nullable=False),
        sa.Column('shop_address', sa.Text(), server_default=sa.text("''"), nullable=False),
        sa.Column('tax_info', sa.String(length=100), server_default=sa.text("''"), nullable=False),
        sa.Column('logo_url', sa.String(length=500), nullable=True),
        sa.Column('timezone', sa.String(length=50), server_default=sa.text("'Asia/Karachi'"), nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default=sa.text('TRUE'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id')
    )

    # 2. Add nullable shop_id columns to tenant-owned tables
    op.add_column('cashiers', sa.Column('shop_id', sa.BigInteger(), nullable=True))
    op.add_column('categories', sa.Column('shop_id', sa.BigInteger(), nullable=True))
    op.add_column('products', sa.Column('shop_id', sa.BigInteger(), nullable=True))
    op.add_column('sales', sa.Column('shop_id', sa.BigInteger(), nullable=True))

    # 3. Create foreign keys with RESTRICT
    op.create_foreign_key('fk_cashiers_shop', 'cashiers', 'shops', ['shop_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_categories_shop', 'categories', 'shops', ['shop_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_products_shop', 'products', 'shops', ['shop_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_sales_shop', 'sales', 'shops', ['shop_id'], ['id'], ondelete='RESTRICT')

    # 4. Enforce 1-to-1 unique constraint on cashiers(shop_id)
    op.create_index('uq_cashiers_shop_id', 'cashiers', ['shop_id'], unique=True)

    # 5. Deterministic historical data backfill if legacy records exist
    op.execute("""
        DO $$
        DECLARE
            v_default_shop_id bigint;
            v_new_shop_id bigint;
            v_cashier_rec RECORD;
            v_has_trg boolean;
        BEGIN
            IF EXISTS (SELECT 1 FROM cashiers WHERE shop_id IS NULL) OR
               EXISTS (SELECT 1 FROM products WHERE shop_id IS NULL) THEN

                -- Temporarily disable immutability trigger for backfill
                SELECT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname = 'trg_sales_immutable') INTO v_has_trg;
                IF v_has_trg THEN
                    ALTER TABLE sales DISABLE TRIGGER trg_sales_immutable;
                END IF;

                -- Migrate from shop_settings if present
                IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'shop_settings') THEN
                    INSERT INTO shops (name, phone_number, shop_address, tax_info, logo_url, timezone)
                    SELECT COALESCE(NULLIF(shop_name, ''), 'Default Shop'), phone_number, shop_address, tax_info, logo_url, timezone
                    FROM shop_settings WHERE id = 1;
                END IF;

                IF NOT EXISTS (SELECT 1 FROM shops) THEN
                    INSERT INTO shops (name, timezone) VALUES ('Default Shop', 'Asia/Karachi');
                END IF;

                SELECT id INTO v_default_shop_id FROM shops ORDER BY id ASC LIMIT 1;

                -- Assign legacy catalog and sales to the default shop
                UPDATE categories SET shop_id = v_default_shop_id WHERE shop_id IS NULL;
                UPDATE products SET shop_id = v_default_shop_id WHERE shop_id IS NULL;
                UPDATE sales SET shop_id = v_default_shop_id WHERE shop_id IS NULL;

                -- Restore immutability trigger
                IF v_has_trg THEN
                    ALTER TABLE sales ENABLE TRIGGER trg_sales_immutable;
                END IF;

                -- Assign first cashier to default shop, and subsequent cashiers to their own new shop
                FOR v_cashier_rec IN SELECT id, username, name FROM cashiers WHERE shop_id IS NULL ORDER BY id ASC LOOP
                    IF NOT EXISTS (SELECT 1 FROM cashiers WHERE shop_id = v_default_shop_id) THEN
                        UPDATE cashiers SET shop_id = v_default_shop_id WHERE id = v_cashier_rec.id;
                    ELSE
                        INSERT INTO shops (name, timezone)
                        VALUES (COALESCE(NULLIF(v_cashier_rec.name, ''), v_cashier_rec.username) || '''s Shop', 'Asia/Karachi')
                        RETURNING id INTO v_new_shop_id;

                        UPDATE cashiers SET shop_id = v_new_shop_id WHERE id = v_cashier_rec.id;
                    END IF;
                END LOOP;
            END IF;
        END $$;
    """)

    # 6. Alter columns to NOT NULL
    op.alter_column('cashiers', 'shop_id', nullable=False)
    op.alter_column('categories', 'shop_id', nullable=False)
    op.alter_column('products', 'shop_id', nullable=False)
    op.alter_column('sales', 'shop_id', nullable=False)

    # 7. Drop legacy global unique indexes
    op.drop_index('uq_categories_name_lower', table_name='categories')
    op.drop_index('uq_products_sku_upper', table_name='products')

    # 8. Create shop-scoped composite unique indexes
    op.create_index('uq_categories_shop_name_lower', 'categories', ['shop_id', sa.literal_column('lower(trim(name))')], unique=True)
    op.create_index(
        'uq_products_shop_sku_upper',
        'products',
        ['shop_id', sa.literal_column('upper(trim(sku))')],
        unique=True,
        postgresql_where=sa.text('is_active = TRUE')
    )
    op.create_index('idx_categories_shop', 'categories', ['shop_id'])
    op.create_index('idx_products_shop', 'products', ['shop_id'])
    op.create_index('idx_sales_shop', 'sales', ['shop_id'])

    # 9. Drop singleton constraint on shop_settings if present
    op.execute("ALTER TABLE shop_settings DROP CONSTRAINT IF EXISTS ck_shop_settings_single_row")

    # 10. Grant permissions to runtime application role
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON shops TO lumapos_app")


def downgrade() -> None:
    op.drop_index('idx_sales_shop', table_name='sales')
    op.drop_index('idx_products_shop', table_name='products')
    op.drop_index('idx_categories_shop', table_name='categories')
    op.drop_index('uq_products_shop_sku_upper', table_name='products', postgresql_where=sa.text('is_active = TRUE'))
    op.drop_index('uq_categories_shop_name_lower', table_name='categories')

    op.create_index('uq_products_sku_upper', 'products', [sa.literal_column('upper(trim(sku))')], unique=True, postgresql_where=sa.text('is_active = TRUE'))
    op.create_index('uq_categories_name_lower', 'categories', [sa.literal_column('lower(trim(name))')], unique=True)

    op.drop_constraint('fk_sales_shop', 'sales', type_='foreignkey')
    op.drop_constraint('fk_products_shop', 'products', type_='foreignkey')
    op.drop_constraint('fk_categories_shop', 'categories', type_='foreignkey')
    op.drop_constraint('fk_cashiers_shop', 'cashiers', type_='foreignkey')

    op.drop_index('uq_cashiers_shop_id', table_name='cashiers')

    op.drop_column('sales', 'shop_id')
    op.drop_column('products', 'shop_id')
    op.drop_column('categories', 'shop_id')
    op.drop_column('cashiers', 'shop_id')

    op.drop_table('shops')
