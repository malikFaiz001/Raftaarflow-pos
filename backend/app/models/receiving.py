"""SQLAlchemy 2.0 model for receiving_records table (stock purchasing)."""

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


class ReceivingRecord(Base):
    __tablename__ = "receiving_records"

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
    quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
    )
    unit_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )
    total_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )
    supplier_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    invoice_reference: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )

    product = relationship(
        "Product",
        primaryjoin="and_(ReceivingRecord.shop_id == Product.shop_id, ReceivingRecord.product_id == Product.id)",
        foreign_keys="[ReceivingRecord.shop_id, ReceivingRecord.product_id]",
        lazy="selectin",
    )

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_receiving_quantity_positive"),
        CheckConstraint("unit_cost >= 0", name="ck_receiving_unit_cost_non_negative"),
        CheckConstraint("total_cost >= 0", name="ck_receiving_total_cost_non_negative"),
        Index("uq_receiving_shop_idempotency", "shop_id", "idempotency_key", unique=True, postgresql_where=text("idempotency_key IS NOT NULL")),
        ForeignKeyConstraint(
            ["shop_id", "product_id"],
            ["products.shop_id", "products.id"],
            name="fk_receiving_records_product_shop",
            ondelete="RESTRICT",
        ),
        Index("idx_receiving_records_shop", "shop_id"),
        Index("idx_receiving_records_product", "product_id", text("created_at DESC")),
        Index("idx_receiving_records_created_at", text("created_at DESC")),
    )
