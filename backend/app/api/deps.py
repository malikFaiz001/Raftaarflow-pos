"""FastAPI endpoint dependencies."""

from typing import Annotated, Optional
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.exceptions import AuthenticationException
from app.models.cashier import Cashier
from app.services.auth_service import AuthService

security_scheme = HTTPBearer(auto_error=False)

DBSession = Annotated[AsyncSession, Depends(get_db_session)]


async def get_current_cashier(
    session: DBSession,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
) -> Cashier:
    """Validate Bearer JWT and return authenticated Cashier."""
    if credentials is None or not credentials.credentials:
        raise AuthenticationException("Not authenticated")

    service = AuthService(session)
    cashier = await service.get_current_cashier(credentials.credentials)
    # Set transaction-scoped PostgreSQL session variable for database-level tenancy enforcement
    from sqlalchemy import text
    await session.execute(
        text("SELECT set_config('app.current_shop_id', :shop_id, true)"),
        {"shop_id": str(cashier.shop_id)},
    )
    return cashier


AuthenticatedCashier = Annotated[Cashier, Depends(get_current_cashier)]


async def get_current_token(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
) -> str:
    """Extract raw bearer token for logout."""
    if credentials is None or not credentials.credentials:
        raise AuthenticationException("Not authenticated")
    return credentials.credentials


CurrentToken = Annotated[str, Depends(get_current_token)]
