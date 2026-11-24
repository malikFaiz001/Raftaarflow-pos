"""SQLAlchemy 2.0 models for cashier accounts and token revocation."""

from datetime import datetime
from typing import Optional
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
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
    """Staff account model supporting roles: owner, manager, cashier."""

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
    role: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="cashier",
        server_default=text("'cashier'"),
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

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"

    @property
    def is_manager(self) -> bool:
        return self.role in ("owner", "manager")

    __table_args__ = (
        CheckConstraint("role IN ('owner', 'manager', 'cashier')", name="chk_cashiers_role"),
        Index("uq_cashiers_username_lower", func.lower(func.trim(username)), unique=True),
        Index("idx_cashiers_shop_id", "shop_id"),
        Index("idx_cashiers_shop_role", "shop_id", "role"),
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
