"""SQLAlchemy 2.0 models for sale returns and return line items."""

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


class SaleReturn(Base):
    __tablename__ = "sale_returns"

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
    sale_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    return_number: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    refund_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    idempotency_key: Mapped[str] = mapped_column(String(64), nullable=False)
    cashier_id: Mapped[Optional[int]] = mapped_column(
        BigInteger,
        ForeignKey("cashiers.id", ondelete="RESTRICT"),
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

    sale = relationship(
        "Sale",
        primaryjoin="and_(SaleReturn.shop_id == Sale.shop_id, SaleReturn.sale_id == Sale.id)",
        foreign_keys="[SaleReturn.shop_id, SaleReturn.sale_id]",
    )
    cashier = relationship("Cashier")
    items: Mapped[List["SaleReturnItem"]] = relationship("SaleReturnItem", back_populates="sale_return", lazy="selectin")

    __table_args__ = (
        CheckConstraint("refund_total >= 0", name="ck_sale_returns_refund_total_non_negative"),
        UniqueConstraint("shop_id", "id", name="uq_sale_returns_shop_id_id"),
        UniqueConstraint("shop_id", "idempotency_key", name="uq_sale_returns_shop_idempotency"),
        ForeignKeyConstraint(
            ["shop_id", "sale_id"],
            ["sales.shop_id", "sales.id"],
            name="fk_sale_returns_sale_shop",
            ondelete="RESTRICT",
        ),
        Index("idx_sale_returns_shop", "shop_id"),
        Index("idx_sale_returns_sale", "sale_id"),
        Index("idx_sale_returns_created_at", text("created_at DESC")),
    )


class SaleReturnItem(Base):
    __tablename__ = "sale_return_items"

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
    return_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sale_item_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    product_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    unit_refund_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    line_refund_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    restock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )

    sale_return: Mapped["SaleReturn"] = relationship("SaleReturn", back_populates="items")
    product = relationship(
        "Product",
        primaryjoin="and_(SaleReturnItem.shop_id == Product.shop_id, SaleReturnItem.product_id == Product.id)",
        foreign_keys="[SaleReturnItem.shop_id, SaleReturnItem.product_id]",
        lazy="selectin",
        overlaps="items,sale_return",
    )

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_sale_return_items_qty_positive"),
        CheckConstraint("unit_refund_price >= 0", name="ck_sale_return_items_unit_price_non_negative"),
        CheckConstraint("line_refund_total >= 0", name="ck_sale_return_items_line_total_non_negative"),
        ForeignKeyConstraint(
            ["shop_id", "return_id"],
            ["sale_returns.shop_id", "sale_returns.id"],
            name="fk_sale_return_items_return_shop",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["shop_id", "sale_item_id"],
            ["sale_items.shop_id", "sale_items.id"],
            name="fk_sale_return_items_item_shop",
            ondelete="RESTRICT",
        ),
        Index("idx_sale_return_items_shop", "shop_id"),
        Index("idx_sale_return_items_return", "return_id"),
    )
