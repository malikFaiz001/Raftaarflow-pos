"""SQLAlchemy 2.0 model for stock_movements audit ledger table."""

from datetime import datetime
from decimal import Decimal
from typing import Optional
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class StockMovement(Base):
    __tablename__ = "stock_movements"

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
    product_id: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )
    product_name_snapshot: Mapped[str] = mapped_column(String(255), nullable=False)
    sku_snapshot: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    movement_type: Mapped[str] = mapped_column(String(32), nullable=False)
    quantity_delta: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    previous_stock: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    new_stock: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    reference_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    actor_reference: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )

    product = relationship(
        "Product",
        back_populates="stock_movements",
        primaryjoin="and_(StockMovement.shop_id == Product.shop_id, StockMovement.product_id == Product.id)",
        foreign_keys="[StockMovement.shop_id, StockMovement.product_id]",
        overlaps="stock_movements,shop",
    )

    __table_args__ = (
        CheckConstraint("previous_stock >= 0", name="ck_stock_movements_previous_stock_non_negative"),
        CheckConstraint("new_stock >= 0", name="ck_stock_movements_new_stock_non_negative"),
        CheckConstraint(
            "quantity_delta = new_stock - previous_stock",
            name="ck_stock_movements_delta",
        ),
        CheckConstraint(
            "(movement_type = 'INITIAL_STOCK' AND quantity_delta >= 0 AND previous_stock = 0) "
            "OR (movement_type = 'RECEIVING_STOCK' AND quantity_delta > 0) "
            "OR (movement_type = 'COUNT_CORRECTION' AND quantity_delta != 0) "
            "OR (movement_type = 'DAMAGE_OR_LOSS' AND quantity_delta < 0) "
            "OR (movement_type = 'SALE_DEDUCTION' AND quantity_delta < 0) "
            "OR (movement_type = 'RETURN_RESTOCK' AND quantity_delta > 0)",
            name="ck_stock_movements_direction",
        ),
        ForeignKeyConstraint(
            ["shop_id", "product_id"],
            ["products.shop_id", "products.id"],
            name="fk_stock_movements_product_shop",
            ondelete="RESTRICT",
        ),
        Index("idx_stock_movements_shop", "shop_id"),
        Index("idx_stock_movements_product", "product_id", text("created_at DESC")),
        Index("idx_stock_movements_created_at", text("created_at DESC")),
    )
