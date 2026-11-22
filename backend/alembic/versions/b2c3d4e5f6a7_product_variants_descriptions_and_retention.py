"""Product variants, descriptions, bill descriptions, and data retention settings.

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-11-20 21:35:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b2c3d4e5f6a7'
down_revision: Union[str, None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Product variants and description additions
    op.add_column('products', sa.Column('parent_id', sa.Integer(), nullable=True))
    op.add_column('products', sa.Column('variant_name', sa.String(length=100), nullable=True))
    op.add_column('products', sa.Column('description', sa.String(length=255), nullable=True))
    op.add_column('products', sa.Column('has_variants', sa.Boolean(), server_default=sa.text('FALSE'), nullable=False))

    op.create_foreign_key(
        'fk_products_parent_id',
        'products', 'products',
        ['parent_id'], ['id'],
        ondelete='RESTRICT'
    )
    op.create_foreign_key(
        'fk_products_parent_shop',
        'products', 'products',
        ['shop_id', 'parent_id'], ['shop_id', 'id'],
        ondelete='RESTRICT'
    )
    op.create_index('idx_products_parent_id', 'products', ['parent_id'])
    op.create_index('idx_products_shop_parent', 'products', ['shop_id', 'parent_id'])

    # 2. Sale item bill-specific description and snapshots
    op.add_column('sale_items', sa.Column('bill_description', sa.String(length=500), nullable=True))
    op.add_column('sale_items', sa.Column('product_description_snapshot', sa.String(length=255), nullable=True))
    op.add_column('sale_items', sa.Column('variant_name_snapshot', sa.String(length=100), nullable=True))

    # 3. Shop settings data retention configuration
    op.add_column('shop_settings', sa.Column('retention_days', sa.Integer(), server_default=sa.text('90'), nullable=False))
    op.add_column('shop_settings', sa.Column('retention_auto_purge', sa.Boolean(), server_default=sa.text('FALSE'), nullable=False))
    op.add_column('shop_settings', sa.Column('retention_warning_acknowledged_at', sa.DateTime(timezone=True), nullable=True))

    op.add_column('shops', sa.Column('retention_days', sa.Integer(), server_default=sa.text('90'), nullable=False))
    op.add_column('shops', sa.Column('retention_auto_purge', sa.Boolean(), server_default=sa.text('FALSE'), nullable=False))
    op.add_column('shops', sa.Column('retention_warning_acknowledged_at', sa.DateTime(timezone=True), nullable=True))

    # 4. Grant DELETE privilege on products to lumapos_app for hard delete
    op.execute("GRANT DELETE ON public.products TO lumapos_app")


def downgrade() -> None:
    op.execute("REVOKE DELETE ON public.products FROM lumapos_app")
    op.drop_column('shops', 'retention_warning_acknowledged_at')
    op.drop_column('shops', 'retention_auto_purge')
    op.drop_column('shops', 'retention_days')

    op.drop_column('shop_settings', 'retention_warning_acknowledged_at')
    op.drop_column('shop_settings', 'retention_auto_purge')
    op.drop_column('shop_settings', 'retention_days')

    op.drop_column('sale_items', 'variant_name_snapshot')
    op.drop_column('sale_items', 'product_description_snapshot')
    op.drop_column('sale_items', 'bill_description')

    op.drop_index('idx_products_shop_parent', table_name='products')
    op.drop_index('idx_products_parent_id', table_name='products')
    op.drop_constraint('fk_products_parent_shop', 'products', type_='foreignkey')
    op.drop_constraint('fk_products_parent_id', 'products', type_='foreignkey')
    op.drop_column('products', 'has_variants')
    op.drop_column('products', 'description')
    op.drop_column('products', 'variant_name')
    op.drop_column('products', 'parent_id')
