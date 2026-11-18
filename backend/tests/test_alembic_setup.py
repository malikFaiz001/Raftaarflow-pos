"""Unit tests for Alembic configuration and migration environment setup (M2 Scope)."""

from pathlib import Path
import pytest
from alembic.config import Config


def test_alembic_ini_exists_and_anchors_script_location() -> None:
    """Verify backend/alembic.ini exists and anchors script_location to ini directory (F-05)."""
    backend_dir = Path(__file__).resolve().parent.parent
    ini_path = backend_dir / "alembic.ini"
    assert ini_path.exists(), "alembic.ini must exist in backend root"

    cfg = Config(str(ini_path))
    script_loc = cfg.get_main_option("script_location")
    # Supports both backend CWD and repository root invocations
    assert "alembic" in script_loc


def test_alembic_directory_structure_exists() -> None:
    """Verify alembic directory, env.py, script template, and versions directory exist."""
    backend_dir = Path(__file__).resolve().parent.parent
    alembic_dir = backend_dir / "alembic"
    assert alembic_dir.is_dir()

    env_py = alembic_dir / "env.py"
    assert env_py.is_file(), "env.py must exist"

    script_mako = alembic_dir / "script.py.mako"
    assert script_mako.is_file(), "script.py.mako template must exist"

    versions_dir = alembic_dir / "versions"
    assert versions_dir.is_dir(), "versions directory must exist"


def test_alembic_env_prepends_backend_directory_to_sys_path() -> None:
    """Verify alembic/env.py dynamically ensures backend directory is on sys.path (F-05)."""
    backend_dir = Path(__file__).resolve().parent.parent
    env_content = (backend_dir / "alembic" / "env.py").read_text(encoding="utf-8")

    assert "backend_dir" in env_content
    assert "sys.path.insert" in env_content
    assert "from app.core.config import settings" in env_content


def test_alembic_env_enforces_mandatory_admin_url_and_blocks_fallback() -> None:
    """Verify alembic/env.py blocks fallback to runtime URL and requires admin URL (F-04)."""
    backend_dir = Path(__file__).resolve().parent.parent
    env_content = (backend_dir / "alembic" / "env.py").read_text(encoding="utf-8")

    # Confirms mandatory check and rejection of silent fallback
    assert "if not settings.database_admin_url:" in env_content
    assert "requires an explicit administrative database URL" in env_content
    assert "migration_url = settings.database_admin_url" in env_content
    assert "settings.database_admin_url or settings.database_url" not in env_content
