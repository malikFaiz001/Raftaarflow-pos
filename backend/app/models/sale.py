"""SQLAlchemy 2.0 models for Sales and Sale Line Items (immutable financial ledger)."""

from datetime import datetime
from decimal import Decimal
from typing import List, Optional
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Sale(Base):
    """Immutable master sales transaction record."""

    __tablename__ = "sales"

    id: Mapped[int] = mapped_column(
        BigInteger,
        primary_key=True,
        autoincrement=True,
        server_default=text("GENERATED ALWAYS AS IDENTITY"),
    )
    shop_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("shops.id", ondelete="RESTRICT"),
        nullable=False,
    )
    sale_number: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        unique=True,
    )
    total_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )
    items_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )
    total_cost: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    gross_profit: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    has_unknown_costs: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
    )
    payment_method: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="cash",
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="completed",
    )
    idempotency_key: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
    )
    payload_hash: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
    )
    cashier_id: Mapped[Optional[int]] = mapped_column(
        BigInteger,
        ForeignKey("cashiers.id", ondelete="RESTRICT"),
        nullable=True,
    )
    cashier_reference: Mapped[Optional[str]] = mapped_column(
        String(100),
        nullable=True,
    )
    cash_received: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    change_due: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    cash_session_id: Mapped[Optional[int]] = mapped_column(
        BigInteger,
        ForeignKey("cash_sessions.id", ondelete="RESTRICT"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )
    voided_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    items: Mapped[List["SaleItem"]] = relationship(
        "SaleItem",
        back_populates="sale",
        order_by="SaleItem.id",
    )
    cashier = relationship("Cashier")
    shop = relationship("Shop", back_populates="sales")

    __table_args__ = (
        CheckConstraint("total_amount >= 0", name="ck_sales_total_amount_positive"),
        CheckConstraint("items_count > 0", name="ck_sales_items_count_positive"),
        CheckConstraint("payment_method IN ('cash')", name="ck_sales_payment_method"),
        CheckConstraint("status IN ('completed')", name="ck_sales_status"),
        UniqueConstraint("shop_id", "id", name="uq_sales_shop_id_id"),
        UniqueConstraint("shop_id", "idempotency_key", name="uq_sales_shop_idempotency"),
        Index("idx_sales_created_at", text("created_at DESC")),
        Index("idx_sales_status", "status"),
        Index("idx_sales_cashier", "cashier_id"),
        Index("idx_sales_shop", "shop_id"),
    )


class SaleItem(Base):
    """Immutable line item snapshot captured at moment of sale."""

    __tablename__ = "sale_items"

    id: Mapped[int] = mapped_column(
        BigInteger,
        primary_key=True,
        autoincrement=True,
        server_default=text("GENERATED ALWAYS AS IDENTITY"),
    )
    shop_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("shops.id", ondelete="RESTRICT"),
        nullable=False,
    )
    sale_id: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )
    product_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        nullable=True,
    )
    item_name: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )
    sku_snapshot: Mapped[Optional[str]] = mapped_column(
        String(100),
        nullable=True,
    )
    category_name_snapshot: Mapped[Optional[str]] = mapped_column(
        String(100),
        nullable=True,
    )
    variant_name_snapshot: Mapped[Optional[str]] = mapped_column(
        String(100),
        nullable=True,
    )
    product_description_snapshot: Mapped[Optional[str]] = mapped_column(
        String(255),
        nullable=True,
    )
    bill_description: Mapped[Optional[str]] = mapped_column(
        String(500),
        nullable=True,
    )
    quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
    )
    unit_sale_price_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )
    unit_cost_price_snapshot: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    cost_unknown: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
    )
    line_total: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )
    line_cost: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    line_gross_profit: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    is_custom: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )

    sale: Mapped["Sale"] = relationship(
        "Sale",
        back_populates="items",
        primaryjoin="and_(SaleItem.shop_id == Sale.shop_id, SaleItem.sale_id == Sale.id)",
        foreign_keys="[SaleItem.shop_id, SaleItem.sale_id]",
        overlaps="items,shop",
    )
    product = relationship(
        "Product",
        primaryjoin="and_(SaleItem.shop_id == Product.shop_id, SaleItem.product_id == Product.id)",
        foreign_keys="[SaleItem.shop_id, SaleItem.product_id]",
        lazy="selectin",
        overlaps="items,sale,product",
    )

    __table_args__ = (
        UniqueConstraint("shop_id", "id", name="uq_sale_items_shop_id_id"),
        CheckConstraint("quantity > 0", name="ck_sale_items_quantity_positive"),
        CheckConstraint("unit_sale_price_snapshot >= 0", name="ck_sale_items_unit_sale_price_positive"),
        CheckConstraint("line_total >= 0", name="ck_sale_items_line_total_positive"),
        ForeignKeyConstraint(
            ["shop_id", "sale_id"],
            ["sales.shop_id", "sales.id"],
            name="fk_sale_items_sale_shop",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["shop_id", "product_id"],
            ["products.shop_id", "products.id"],
            name="fk_sale_items_product_shop",
            ondelete="RESTRICT",
        ),
        Index("idx_sale_items_shop", "shop_id"),
        Index("idx_sale_items_sale", "sale_id"),
        Index("idx_sale_items_product", "product_id"),
        Index("idx_sale_items_category_snapshot", "category_name_snapshot"),
    )
