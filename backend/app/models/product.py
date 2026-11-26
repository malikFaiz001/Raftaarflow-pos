"""SQLAlchemy 2.0 model for products table."""

from datetime import datetime
from decimal import Decimal
from typing import Optional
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
from sqlalchemy.orm import Mapped, mapped_column, relationship, foreign

from app.models.base import Base


class Product(Base):
    __tablename__ = "products"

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
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    sku: Mapped[str] = mapped_column(String(100), nullable=False)
    category_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        nullable=True,
    )
    cost_price: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0.00"),
    )
    sale_price: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0.00"),
    )
    stock: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
        default=Decimal("0.000"),
        server_default=text("0.000"),
    )
    min_stock: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
        default=Decimal("5.000"),
        server_default=text("5.000"),
    )
    unit: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="Piece",
        server_default=text("'Piece'"),
    )
    parent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=True,
    )
    variant_name: Mapped[Optional[str]] = mapped_column(
        String(100),
        nullable=True,
    )
    pack_quantity: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 3),
        nullable=True,
        default=None,
    )
    content_unit: Mapped[Optional[str]] = mapped_column(
        String(50),
        nullable=True,
        default=None,
    )
    brand: Mapped[Optional[str]] = mapped_column(
        String(100),
        nullable=True,
        default=None,
    )
    description: Mapped[Optional[str]] = mapped_column(
        String(255),
        nullable=True,
    )
    has_variants: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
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

    shop = relationship("Shop", back_populates="products")
    category = relationship(
        "Category",
        back_populates="products",
        primaryjoin="and_(Product.shop_id == Category.shop_id, Product.category_id == Category.id)",
        foreign_keys="[Product.shop_id, Product.category_id]",
        lazy="selectin",
        overlaps="products,shop",
    )
    stock_movements = relationship(
        "StockMovement",
        back_populates="product",
        primaryjoin="and_(Product.shop_id == StockMovement.shop_id, Product.id == StockMovement.product_id)",
        foreign_keys="[StockMovement.shop_id, StockMovement.product_id]",
        lazy="selectin",
        overlaps="product,shop",
    )
    variants = relationship(
        "Product",
        back_populates="parent",
        foreign_keys="[Product.parent_id]",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    parent = relationship(
        "Product",
        back_populates="variants",
        foreign_keys="[Product.parent_id]",
        remote_side="[Product.id]",
        lazy="selectin",
    )

    @property
    def category_name(self) -> Optional[str]:
        from sqlalchemy import inspect
        insp = inspect(self)
        if "category" in insp.dict and self.category is not None:
            cat = self.category
            cat_insp = inspect(cat)
            if "parent" in cat_insp.dict and cat.parent is not None:
                return f"{cat.parent.name} > {cat.name}"
            return cat.name
        return None

    @property
    def content_quantity(self) -> Optional[Decimal]:
        return self.pack_quantity

    @content_quantity.setter
    def content_quantity(self, value: Optional[Decimal]) -> None:
        self.pack_quantity = value


    __table_args__ = (
        CheckConstraint("TRIM(name) != ''", name="ck_products_name_not_empty"),
        CheckConstraint("TRIM(sku) != ''", name="ck_products_sku_not_empty"),
        CheckConstraint("cost_price >= 0", name="ck_products_cost_price_non_negative"),
        CheckConstraint("sale_price >= 0", name="ck_products_sale_price_non_negative"),
        CheckConstraint("stock >= 0", name="ck_products_stock_non_negative"),
        CheckConstraint("min_stock >= 0", name="ck_products_min_stock_non_negative"),
        UniqueConstraint("shop_id", "id", name="uq_products_shop_id_id"),
        ForeignKeyConstraint(
            ["shop_id", "category_id"],
            ["categories.shop_id", "categories.id"],
            name="fk_products_category_shop",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["shop_id", "parent_id"],
            ["products.shop_id", "products.id"],
            name="fk_products_parent_shop",
            ondelete="RESTRICT",
        ),
        Index("idx_products_parent_id", "parent_id"),
        Index("idx_products_shop_parent", "shop_id", "parent_id"),
        Index(
            "uq_products_shop_sku_upper",
            "shop_id",
            text("upper(TRIM(BOTH FROM sku))"),
            unique=True,
            postgresql_where=text("is_active = TRUE"),
        ),
        Index("idx_products_shop_id", "shop_id"),
        Index("idx_products_category", "category_id"),
        Index("idx_products_active_stock", "is_active", "stock"),
        Index(
            "idx_products_shop_brand_lower",
            "shop_id",
            text("lower(TRIM(BOTH FROM brand))"),
            postgresql_where=text("brand IS NOT NULL"),
        ),
    )

