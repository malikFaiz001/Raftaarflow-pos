"""SQLAlchemy 2.0 models for cash drawer sessions and cash movements."""

from datetime import datetime
from decimal import Decimal
from typing import List, Optional
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base


class CashSession(Base):
    __tablename__ = "cash_sessions"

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
    cashier_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("cashiers.id", ondelete="RESTRICT"),
        nullable=False,
    )
    session_number: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open", server_default=text("'open'"))
    opened_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    opening_float: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0.00"),
    )
    closing_counted_cash: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)
    expected_closing_cash: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)
    closing_difference: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)

    cashier = relationship("Cashier")
    movements: Mapped[List["CashMovement"]] = relationship("CashMovement", back_populates="session", lazy="selectin")

    __table_args__ = (
        CheckConstraint("status IN ('open', 'closed')", name="ck_cash_sessions_status"),
        CheckConstraint("opening_float >= 0", name="ck_cash_sessions_float_non_negative"),
        UniqueConstraint("shop_id", "id", name="uq_cash_sessions_shop_id_id"),
        Index(
            "uq_cash_sessions_single_open_per_shop",
            "shop_id",
            unique=True,
            postgresql_where=text("status = 'open'"),
        ),
        Index("idx_cash_sessions_shop", "shop_id"),
        Index("idx_cash_sessions_created_at", text("opened_at DESC")),
    )


class CashMovement(Base):
    __tablename__ = "cash_movements"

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
    session_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    cashier_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("cashiers.id", ondelete="RESTRICT"),
        nullable=False,
    )
    movement_type: Mapped[str] = mapped_column(String(32), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    reference_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )

    session: Mapped["CashSession"] = relationship("CashSession", back_populates="movements")
    cashier = relationship("Cashier")

    __table_args__ = (
        CheckConstraint(
            "movement_type IN ('PAY_IN', 'PAY_OUT', 'SALE_CASH', 'REFUND_CASH')",
            name="ck_cash_movements_type",
        ),
        CheckConstraint("amount > 0", name="ck_cash_movements_amount_positive"),
        ForeignKeyConstraint(
            ["shop_id", "session_id"],
            ["cash_sessions.shop_id", "cash_sessions.id"],
            name="fk_cash_movements_session_shop",
            ondelete="RESTRICT",
        ),
        Index("idx_cash_movements_shop", "shop_id"),
        Index("idx_cash_movements_session", "session_id"),
        Index(
            "uq_cash_movements_shop_idempotency",
            "shop_id",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
    )
