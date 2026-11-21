"""SQLAlchemy 2.0 model for categories table."""

from datetime import datetime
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
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
        autoincrement=True,
        server_default=text("GENERATED ALWAYS AS IDENTITY"),
    )
    shop_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("shops.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    parent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        nullable=True,
        default=None,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("TRUE"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        onupdate=func.now(),
        server_default=func.now(),
    )

    shop = relationship("Shop", back_populates="categories")
    parent = relationship(
        "Category",
        remote_side="[Category.id]",
        foreign_keys="[Category.parent_id]",
        lazy="selectin",
    )
    products = relationship(
        "Product",
        back_populates="category",
        primaryjoin="and_(Category.shop_id == Product.shop_id, Category.id == Product.category_id)",
        foreign_keys="[Product.shop_id, Product.category_id]",
        passive_deletes="all",
        overlaps="category,shop",
    )

    __table_args__ = (
        CheckConstraint("TRIM(name) != ''", name="ck_categories_name_not_empty"),
        CheckConstraint("parent_id IS NULL OR parent_id != id", name="ck_categories_no_self_parent"),
        UniqueConstraint("shop_id", "id", name="uq_categories_shop_id_id"),
        ForeignKeyConstraint(
            ["shop_id", "parent_id"],
            ["categories.shop_id", "categories.id"],
            name="fk_categories_parent_shop",
            ondelete="RESTRICT",
        ),
        Index(
            "uq_categories_shop_parent_null_name",
            "shop_id",
            text("lower(TRIM(BOTH FROM name))"),
            unique=True,
            postgresql_where=text("parent_id IS NULL"),
        ),
        Index(
            "uq_categories_shop_parent_name",
            "shop_id",
            "parent_id",
            text("lower(TRIM(BOTH FROM name))"),
            unique=True,
            postgresql_where=text("parent_id IS NOT NULL"),
        ),
        Index("idx_categories_shop_id", "shop_id"),
        Index("idx_categories_parent_id", "parent_id"),
        Index("idx_categories_shop_parent", "shop_id", "parent_id"),
    )
