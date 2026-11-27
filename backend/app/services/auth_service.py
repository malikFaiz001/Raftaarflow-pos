"""Service layer for cashier authentication and session management."""

from datetime import datetime, timedelta, timezone
from typing import Optional
import jwt
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import (
    AuthenticationException,
    ConflictException,
    FirstRunRegistrationException,
    ForbiddenException,
    RateLimitException,
    ResourceNotFoundException,
    ValidationException,
)
from app.core.security import (
    DUMMY_ARGON2_HASH,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.models.audit_log import AuditLog
from app.models.cashier import Cashier
from app.models.login_attempt import LoginAttempt
from app.models.registration_attempt import RegistrationAttempt
from app.models.shop import Shop
from app.repositories.cashier_repo import CashierRepository
from app.schemas.auth import CashierResponse, LogoutResponse, TokenResponse
from app.schemas.shop import ShopResponse

class AuthService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = CashierRepository(session)

    @classmethod
    def reset_rate_limits(cls) -> None:
        """Clear in-memory trackers if any."""
        pass

    async def clear_registration_attempts(self, client_ip: Optional[str] = None) -> None:
        """Clear database-backed registration attempts."""
        stmt = delete(RegistrationAttempt)
        if client_ip:
            stmt = stmt.where(RegistrationAttempt.client_ip == client_ip)
        await self.session.execute(stmt)
        await self.session.flush()

    async def clear_login_attempts(self, username: Optional[str] = None, client_ip: Optional[str] = None) -> None:
        """Clear database-backed login attempts (A2)."""
        stmt = delete(LoginAttempt)
        if username:
            stmt = stmt.where(LoginAttempt.username == username.strip().lower())
        if client_ip:
            stmt = stmt.where(LoginAttempt.client_ip == client_ip)
        await self.session.execute(stmt)
        await self.session.flush()

    async def login(self, username: str, password: str, client_ip: str = "127.0.0.1") -> TokenResponse:
        """Authenticate cashier credentials and issue signed JWT access token.
        
        Enforces database-backed rate limiting keyed by (username, client_ip) (A2):
        5 failed attempts from an IP locks out that IP-username combination for configurable seconds (default 120s).
        Does not reveal whether a username exists to prevent account enumeration.
        """
        uname = username.strip().lower()
        now = datetime.now(timezone.utc)

        # 1. Check existing DB-backed lockout
        stmt = select(LoginAttempt).where(
            LoginAttempt.username == uname,
            LoginAttempt.client_ip == client_ip,
        )
        res = await self.session.execute(stmt)
        record = res.scalar_one_or_none()

        if record and record.locked_until:
            if now < record.locked_until:
                remaining = max(1, int((record.locked_until - now).total_seconds()))
                raise RateLimitException(
                    f"Too many failed login attempts. Please try again in {remaining} seconds.",
                    retry_after_seconds=remaining,
                )
            else:
                # Lockout expired: reset failed_count and locked_until
                record.failed_count = 0
                record.locked_until = None
                await self.session.flush()

        cashier = await self.repo.get_by_username(username)
        # Constant-time verification: always execute Argon2id verification even if user does not exist
        # to prevent username enumeration via response timing discrepancy.
        target_hash = cashier.password_hash if cashier is not None else DUMMY_ARGON2_HASH
        is_valid_pwd = verify_password(password, target_hash)

        if cashier is None or not is_valid_pwd:
            lockout_max = settings.lockout_max_attempts
            # Progressive lockout: base delay starts at 15s, doubling on each subsequent failure
            # up to a strict maximum of 15 minutes (900 seconds).
            # 5th attempt: 15s; 6th: 30s; 7th: 60s; 8th: 120s; 9th: 240s; 10th+: up to 900s
            base_delay = 15
            max_delay = min(settings.lockout_duration_seconds, 900)

            if record is None:
                record = LoginAttempt(
                    username=uname,
                    client_ip=client_ip,
                    failed_count=1,
                    first_failed_at=now,
                    last_failed_at=now,
                    locked_until=None,
                )
                self.session.add(record)
            else:
                record.failed_count += 1
                record.last_failed_at = now

            if record.failed_count >= lockout_max:
                exponent = min(record.failed_count - lockout_max, 6)
                delay_sec = min(base_delay * (2 ** exponent), max_delay, 900)
                record.locked_until = now + timedelta(seconds=delay_sec)
                await self.session.commit()
                raise RateLimitException(
                    f"Too many failed login attempts. Account locked for {delay_sec} seconds.",
                    retry_after_seconds=delay_sec,
                )
            await self.session.commit()
            raise AuthenticationException("Invalid username or password")

        if not cashier.is_active:
            raise AuthenticationException("Cashier account is inactive")

        if cashier.shop_id is None or cashier.shop is None:
            raise AuthenticationException("Cashier account is not associated with an active shop")

        if not cashier.shop.is_active:
            raise AuthenticationException("Shop account is inactive")

        # Successful login: clear any failed attempts for this (username, IP) pair
        if record is not None:
            await self.session.delete(record)
            await self.session.flush()

        # Update last login timestamp
        await self.repo.update_last_login(cashier.id)

        # Audit log successful login
        audit_entry = AuditLog(
            shop_id=cashier.shop_id,
            cashier_id=cashier.id,
            action="login_success",
            entity_type="auth",
            entity_id=str(cashier.id),
            details=f"Successful login for cashier '{cashier.username}' (role: {cashier.role}) from IP {client_ip}",
        )
        self.session.add(audit_entry)
        await self.session.flush()

        # Issue JWT
        token_str, jti = create_access_token(
            data={
                "sub": str(cashier.id),
                "username": cashier.username,
                "shop_id": cashier.shop_id,
                "role": cashier.role,
            }
        )

        return TokenResponse(
            access_token=token_str,
            token_type="bearer",
            cashier=CashierResponse.model_validate(cashier),
            shop=ShopResponse.model_validate(cashier.shop),
        )

    async def register_cashier(
        self,
        name: str,
        username: str,
        password: str,
        shop_name: Optional[str] = None,
        logo_url: Optional[str] = None,
        client_ip: str = "127.0.0.1",
    ) -> CashierResponse:
        """Register a new cashier account with open self-registration, rate-limited by client IP."""
        now = datetime.now(timezone.utc)
        window = settings.registration_window_seconds
        max_reg = settings.registration_max_per_ip
        cutoff = now - timedelta(seconds=window)

        # 1. DB-backed registration rate limiting by IP across workers and restarts
        stmt_count = select(func.count(RegistrationAttempt.id)).where(
            RegistrationAttempt.client_ip == client_ip,
            RegistrationAttempt.attempted_at >= cutoff,
        )
        count_res = await self.session.execute(stmt_count)
        attempt_count = count_res.scalar_one()

        if attempt_count >= max_reg:
            stmt_oldest = (
                select(RegistrationAttempt.attempted_at)
                .where(
                    RegistrationAttempt.client_ip == client_ip,
                    RegistrationAttempt.attempted_at >= cutoff,
                )
                .order_by(RegistrationAttempt.attempted_at.asc())
                .limit(1)
            )
            oldest_res = await self.session.execute(stmt_oldest)
            oldest_at = oldest_res.scalar_one_or_none()
            if oldest_at:
                elapsed = (now - oldest_at).total_seconds()
                retry_after = max(1, int(window - elapsed))
            else:
                retry_after = window
            raise RateLimitException(
                f"Too many registration requests from this network. Please try again in {retry_after} seconds.",
                retry_after_seconds=retry_after,
            )

        reg_attempt = RegistrationAttempt(
            client_ip=client_ip,
            attempted_at=now,
        )
        self.session.add(reg_attempt)
        await self.session.flush()

        normalized_username = username.strip().lower()
        trimmed_name = name.strip()

        if not trimmed_name:
            raise ValidationException(message="Name cannot be blank")
        if len(trimmed_name) > 100:
            raise ValidationException(message="Name must be 100 characters or fewer")
        if not normalized_username:
            raise ValidationException(message="Username cannot be blank")
        if len(normalized_username) > 50:
            raise ValidationException(message="Username must be 50 characters or fewer")
        if " " in normalized_username:
            raise ValidationException(message="Username cannot contain spaces")
        if not password or len(password) < 8:
            raise ValidationException(message="Password must be at least 8 characters")

        # Check for existing username (case-insensitive)
        existing = await self.repo.get_by_username(normalized_username)
        if existing is not None:
            raise ConflictException(f"Username '{normalized_username}' is already taken")

        # Hash password using existing Argon2id implementation
        pwd_hash = hash_password(password)

        # Determine default or custom shop name
        effective_shop_name = (
            shop_name.strip() if shop_name and shop_name.strip() else f"{trimmed_name}'s Shop"
        )
        effective_logo = logo_url.strip() if logo_url and logo_url.strip() else None

        try:
            # 1. Create shop in atomic transaction
            shop = Shop(
                name=effective_shop_name,
                logo_url=effective_logo,
                timezone="Asia/Karachi",
                is_active=True,
            )
            self.session.add(shop)
            await self.session.flush()

            # Set session variable for the newly registered shop context
            await self.session.execute(
                text("SELECT set_config('app.current_shop_id', :shop_id, true)"),
                {"shop_id": str(shop.id)},
            )

            # 2. Create cashier linked to shop as owner
            new_cashier = Cashier(
                name=trimmed_name,
                username=normalized_username,
                password_hash=pwd_hash,
                shop_id=shop.id,
                role="owner",
                is_active=True,
            )
            await self.repo.create(new_cashier)
            new_cashier.shop = shop

            # Audit log owner account creation
            audit_entry = AuditLog(
                shop_id=shop.id,
                cashier_id=new_cashier.id,
                action="shop_registered",
                entity_type="shop",
                entity_id=str(shop.id),
                details=f"New shop '{effective_shop_name}' registered by owner '{normalized_username}' from IP {client_ip}",
            )
            self.session.add(audit_entry)

            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            # If the error is on cashiers_username_key or username duplicate
            orig_msg = str(exc.orig) if hasattr(exc, "orig") else str(exc)
            if "cashiers_username" in orig_msg or "username" in orig_msg:
                raise ConflictException(f"Username '{normalized_username}' is already taken")
            raise

        return CashierResponse.model_validate(new_cashier)

    async def register_first_cashier(self, username: str, password: str) -> TokenResponse:
        """Register the first cashier account in a fresh installation.

        This endpoint:
        1. Is only available when NO cashier account exists in the database.
        2. Is fully atomic: it acquires an advisory lock on the
           first_run_markers row, checks the cashier count, and conditionally
           creates the first cashier account.
        3. Once a first account is created, marks first-run as complete.
        4. Issues an access token immediately for convenience.

        Raises:
            FirstRunRegistrationException: If any cashier account already exists.
            ValidationException: If username or password is invalid.
        """
        # Normalize username
        normalized_username = username.strip().lower()

        # Validation
        if not normalized_username:
            raise ValidationException(message="Username cannot be blank")
        if len(normalized_username) > 50:
            raise ValidationException(message="Username must be 50 characters or fewer")
        if not password or len(password) < 8:
            raise ValidationException(message="Password must be at least 8 characters")

        # Acquire database-level lock on the first_run_markers row.
        # This SERIALIZES concurrent registration requests, guaranteeing exactly
        # one request succeeds per installation.
        stmt = text("SELECT is_complete FROM first_run_markers WHERE id = 1 FOR UPDATE")
        result = await self.session.execute(stmt)
        marker = result.scalar_one_or_none()

        if marker is None:
            # The marker table exists (migrated) but is empty (e.g. after TRUNCATE
            # in test setup, or if this is a fresh install before the marker was seeded).
            # We need to create a new marker row.
            stmt_check_table = text(
                "SELECT EXISTS ("
                "  SELECT 1 FROM information_schema.tables "
                "  WHERE table_schema = 'public' AND table_name = 'first_run_markers'"
                ")"
            )
            result_check = await self.session.execute(stmt_check_table)
            table_exists = result_check.scalar()

            if not table_exists:
                raise FirstRunRegistrationException(
                    "First-run state not found. Database may be out of sync. Contact support."
                )

            # Marker table exists but row is missing - create a fresh marker row
            await self.session.execute(
                text("INSERT INTO first_run_markers (id, is_complete) VALUES (1, FALSE) ON CONFLICT (id) DO NOTHING")
            )
            await self.session.flush()
            # Re-read the marker (another concurrent request may have inserted it)
            stmt = text("SELECT is_complete FROM first_run_markers WHERE id = 1 FOR UPDATE")
            result = await self.session.execute(stmt)
            marker = result.scalar_one_or_none()

        # Second guard: if any cashier exists, refuse registration
        if marker is True:
            raise FirstRunRegistrationException(
                "First-run registration is not available. An account already exists."
            )

        # Re-check cashier count under lock (the authoritative check)
        cashier_count = await self.repo.get_count()
        if cashier_count > 0:
            # Mark first-run as complete so no further attempts succeed
            await self.repo.mark_first_run_complete()
            raise FirstRunRegistrationException(
                "First-run registration is not available. An account already exists."
            )

        # Atomic creation of shop and first cashier
        shop = Shop(
            name=f"{normalized_username}'s Shop",
            timezone="Asia/Karachi",
            is_active=True,
        )
        self.session.add(shop)
        await self.session.flush()

        # Set session variable for the newly registered shop context
        await self.session.execute(
            text("SELECT set_config('app.current_shop_id', :shop_id, true)"),
            {"shop_id": str(shop.id)},
        )

        pwd_hash = hash_password(password)
        first_cashier = Cashier(
            username=normalized_username,
            name=normalized_username,
            password_hash=pwd_hash,
            shop_id=shop.id,
            role="owner",
            is_active=True,
        )
        await self.repo.create(first_cashier)
        first_cashier.shop = shop

        # Mark first-run as complete
        await self.repo.mark_first_run_complete()

        # Issue access token for immediate use
        token_str, jti = create_access_token(
            data={
                "sub": str(first_cashier.id),
                "username": first_cashier.username,
                "shop_id": first_cashier.shop_id,
                "role": first_cashier.role,
            }
        )

        return TokenResponse(
            access_token=token_str,
            token_type="bearer",
            cashier=CashierResponse.model_validate(first_cashier),
            shop=ShopResponse.model_validate(shop),
        )

    async def create_staff(
        self,
        caller: Cashier,
        name: str,
        username: str,
        password: str,
        role: str = "cashier",
    ) -> CashierResponse:
        """Create a staff account under the caller's shop (RBAC: owner/manager only)."""
        normalized_role = role.strip().lower()
        if normalized_role not in ("manager", "cashier"):
            raise ValidationException("Role must be 'manager' or 'cashier'")

        # Cashiers cannot create any staff
        if caller.role not in ("owner", "manager"):
            raise ValidationException("Only owners and managers can create staff accounts")

        # Managers cannot create managers (only owners can create managers or cashiers)
        if caller.role == "manager" and normalized_role == "manager":
            raise ValidationException("Only shop owners can create manager accounts")

        normalized_username = username.strip().lower()
        trimmed_name = name.strip()

        if not trimmed_name:
            raise ValidationException("Name cannot be blank")
        if not normalized_username:
            raise ValidationException("Username cannot be blank")
        if " " in normalized_username:
            raise ValidationException("Username cannot contain spaces")
        if not password or len(password) < 8:
            raise ValidationException("Password must be at least 8 characters")

        existing = await self.repo.get_by_username(normalized_username)
        if existing is not None:
            raise ConflictException(f"Username '{normalized_username}' is already taken")

        pwd_hash = hash_password(password)
        new_staff = Cashier(
            name=trimmed_name,
            username=normalized_username,
            password_hash=pwd_hash,
            shop_id=caller.shop_id,
            role=normalized_role,
            is_active=True,
        )
        await self.repo.create(new_staff)

        # Audit log staff creation
        audit_entry = AuditLog(
            shop_id=caller.shop_id,
            cashier_id=caller.id,
            action="staff_created",
            entity_type="cashier",
            entity_id=str(new_staff.id),
            details=f"Created {normalized_role} '{normalized_username}' by {caller.role} '{caller.username}'",
        )
        self.session.add(audit_entry)
        await self.session.commit()

        return CashierResponse.model_validate(new_staff)

    async def list_staff(self, shop_id: int) -> list[CashierResponse]:
        """List all staff accounts belonging strictly to the specified shop."""
        cashiers = await self.repo.list_by_shop(shop_id)
        return [CashierResponse.model_validate(c) for c in cashiers]


    async def logout(self, token: str) -> LogoutResponse:
        """Revoke active JWT token in the database to prevent replay."""
        try:
            payload = decode_access_token(token)
        except jwt.PyJWTError:
            # If token is already expired or invalid, logout succeeds as a no-op
            return LogoutResponse(message="Successfully logged out")

        jti = payload.get("jti")
        sub = payload.get("sub")
        exp = payload.get("exp")

        if jti and sub:
            if exp:
                expires_at = datetime.fromtimestamp(exp, tz=timezone.utc)
            else:
                from datetime import timedelta
                expires_at = datetime.now(timezone.utc) + timedelta(days=1)
            cashier_id = int(sub)
            await self.repo.revoke_token(jti=jti, cashier_id=cashier_id, expires_at=expires_at)

        return LogoutResponse(message="Successfully logged out")

    async def get_current_cashier(self, token: str) -> Cashier:
        """Validate bearer token, ensure token is not revoked, and return authenticated cashier."""
        try:
            payload = decode_access_token(token)
        except jwt.ExpiredSignatureError:
            raise AuthenticationException("Token has expired")
        except jwt.PyJWTError:
            raise AuthenticationException("Could not validate credentials")

        jti = payload.get("jti")
        sub = payload.get("sub")
        if not jti or not sub:
            raise AuthenticationException("Could not validate credentials")

        try:
            cashier_id = int(sub)
        except ValueError:
            raise AuthenticationException("Could not validate credentials")

        iat_ts = payload.get("iat")
        iat = datetime.fromtimestamp(iat_ts, tz=timezone.utc) if iat_ts is not None else None

        # Check token revocation (direct jti or user-wide invalidation)
        if await self.repo.is_token_revoked(jti, cashier_id=cashier_id, iat=iat):
            raise AuthenticationException("Token has been revoked")

        cashier = await self.repo.get_by_id(cashier_id)
        if cashier is None:
            raise AuthenticationException("Cashier not found")

        if not cashier.is_active:
            raise AuthenticationException("Cashier account is inactive")

        if cashier.shop_id is None or cashier.shop is None:
            raise AuthenticationException("Cashier account is not associated with an active shop")

        if not cashier.shop.is_active:
            raise AuthenticationException("Shop account is inactive")

        return cashier

    async def update_staff(
        self,
        caller: Cashier,
        staff_id: int,
        is_active: Optional[bool] = None,
        role: Optional[str] = None,
    ) -> CashierResponse:
        """Update staff active status or role (requires Manager or Owner)."""
        if caller.id == staff_id and is_active is False:
            raise ValidationException("You cannot deactivate your own account")

        staff = await self.repo.get_by_id(staff_id)
        if staff is None or staff.shop_id != caller.shop_id:
            raise ResourceNotFoundException("Staff member not found")

        # Manager cannot deactivate or modify an Owner or another Manager
        if caller.role == "manager" and staff.role in ("owner", "manager"):
            raise ForbiddenException("Managers cannot modify other managers or owners")

        # Guard rail: Cannot deactivate the only active owner in the shop
        if staff.role == "owner" and is_active is False:
            stmt = select(func.count(Cashier.id)).where(
                Cashier.shop_id == caller.shop_id,
                Cashier.role == "owner",
                Cashier.is_active == True,
            )
            active_owners_count = await self.session.scalar(stmt)
            if active_owners_count is not None and active_owners_count <= 1:
                raise ValidationException("Cannot deactivate the only active owner account")

        if role is not None:
            if caller.role != "owner":
                raise ForbiddenException("Only shop owners can change staff roles")
            if staff.role == "owner":
                raise ForbiddenException("Shop owner role cannot be changed")
            staff.role = role

        if is_active is not None and staff.is_active != is_active:
            staff.is_active = is_active
            if not is_active:
                # Immediately revoke all active tokens across all sessions
                await self.repo.revoke_token(
                    jti=f"ALL:{staff.id}",
                    cashier_id=staff.id,
                    expires_at=datetime.now(timezone.utc) + timedelta(days=30),
                )

        # Audit log staff update
        audit_entry = AuditLog(
            shop_id=caller.shop_id,
            cashier_id=caller.id,
            action="staff_updated",
            entity_type="cashier",
            entity_id=str(staff.id),
            details=f"Staff '{staff.username}' updated by {caller.role} '{caller.username}' (is_active={staff.is_active}, role={staff.role})",
        )
        self.session.add(audit_entry)
        await self.session.commit()

        return CashierResponse.model_validate(staff)

    async def change_password(
        self,
        caller: Cashier,
        current_password: str,
        new_password: str,
    ) -> TokenResponse:
        """Verify current password, update hash, revoke past tokens, and return a fresh token."""
        if not verify_password(current_password, caller.password_hash):
            raise AuthenticationException("Current password is incorrect")

        if len(new_password) < 8:
            raise ValidationException("Password must be at least 8 characters")

        if current_password == new_password:
            raise ValidationException("New password cannot be the same as current password")

        # Update password hash
        caller.password_hash = hash_password(new_password)

        now = datetime.now(timezone.utc)
        # Invalidate all prior sessions via user-wide marker
        await self.repo.revoke_token(
            jti=f"ALL:{caller.id}",
            cashier_id=caller.id,
            expires_at=now + timedelta(days=30),
            revoked_at=now,
        )

        # Issue fresh access token with iat ahead of revocation marker
        access_token, _ = create_access_token(
            {
                "sub": str(caller.id),
                "username": caller.username,
                "shop_id": caller.shop_id,
                "role": caller.role,
                "iat": now + timedelta(seconds=1),
            }
        )

        audit_entry = AuditLog(
            shop_id=caller.shop_id,
            cashier_id=caller.id,
            action="password_changed",
            entity_type="cashier",
            entity_id=str(caller.id),
            details=f"Password changed and previous sessions revoked for '{caller.username}'",
        )
        self.session.add(audit_entry)
        await self.session.commit()

        return TokenResponse(
            access_token=access_token,
            token_type="bearer",
            cashier=CashierResponse.model_validate(caller),
            shop=ShopResponse.model_validate(caller.shop) if caller.shop else None,
        )
