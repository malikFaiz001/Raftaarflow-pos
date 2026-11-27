"""SQLAlchemy 2.0 model for registration_attempts table."""

from datetime import datetime
from sqlalchemy import (
    BigInteger,
    DateTime,
    Index,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column
from app.models.base import Base


class RegistrationAttempt(Base):
    """Store registration attempts for database-backed IP rate limiting across workers and restarts."""

    __tablename__ = "registration_attempts"

    id: Mapped[int] = mapped_column(
        BigInteger,
        primary_key=True,
        autoincrement=True,
        server_default=text("GENERATED ALWAYS AS IDENTITY"),
    )
    client_ip: Mapped[str] = mapped_column(String(45), nullable=False)
    attempted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
        server_default=func.now(),
    )

    __table_args__ = (
        Index("idx_registration_attempts_ip_time", "client_ip", "attempted_at"),
    )
