"""SQLAlchemy 2.0 models for cashier accounts and token revocation."""

from datetime import datetime
from typing import Optional
from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Cashier(Base):
    """Cashier account model.

    LumaPOS serves cashiers only: all authenticated cashiers have identical permissions.
    No role hierarchies, admin roles, or elevated privileges exist.
    """

    __tablename__ = "cashiers"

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
        unique=True,
    )
    username: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        unique=True,
    )
    name: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        default="",
        server_default=text("''"),
    )
    password_hash: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )
    last_login_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    revoked_tokens = relationship("RevokedToken", back_populates="cashier", cascade="all, delete-orphan")
    shop = relationship("Shop", back_populates="cashier")

    __table_args__ = (
        Index("uq_cashiers_username_lower", func.lower(func.trim(username)), unique=True),
        Index("uq_cashiers_shop_id", "shop_id", unique=True),
        Index("idx_cashiers_is_active", "is_active"),
    )


class RevokedToken(Base):
    """Store revoked JWT identifiers (jti) for immediate, database-backed logout."""

    __tablename__ = "revoked_tokens"

    jti: Mapped[str] = mapped_column(
        String(64),
        primary_key=True,
    )
    cashier_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("cashiers.id", ondelete="CASCADE"),
        nullable=False,
    )
    revoked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )

    cashier = relationship("Cashier", back_populates="revoked_tokens")

    __table_args__ = (
        Index("idx_revoked_tokens_expires_at", "expires_at"),
        Index("idx_revoked_tokens_cashier", "cashier_id"),
    )
