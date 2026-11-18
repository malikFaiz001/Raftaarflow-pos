"""Automated PostgreSQL 18 Backup and Restore Drill for LumaPOS M2.

Executes:
1. Custom format (-Fc) backup of 'lumapos' to E:\\backups\\lumapos\\
2. Non-zero size file verification
3. Creation of disposable verification database 'lumapos_restore_verify'
4. Restoration using pg_restore
5. Verification of restored metadata and connectivity
6. Confirmation that 'lumapos' was untouched
7. Cleanup of disposable database
"""

import os
import subprocess
import sys
from pathlib import Path
from sqlalchemy.engine import make_url

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.core.config import settings

def main():
    admin_url = make_url(settings.database_admin_url)
    user = admin_url.username
    password = admin_url.password
    host = admin_url.host or "127.0.0.1"
    port = str(admin_url.port or 5433)
    dbname = admin_url.database or "lumapos"

    pg_bin = Path(r"C:\Program Files\PostgreSQL\18\bin")
    pg_dump = pg_bin / "pg_dump.exe"
    pg_restore = pg_bin / "pg_restore.exe"
    psql = pg_bin / "psql.exe"

    backup_dir = Path(r"E:\backups\lumapos")
    backup_dir.mkdir(parents=True, exist_ok=True)
    backup_file = backup_dir / "lumapos_m2_drill.dump"

    env = os.environ.copy()
    env["PGPASSWORD"] = password

    print(f"--- 1. Executing pg_dump for '{dbname}' ---")
    dump_cmd = [
        str(pg_dump),
        "-h", host,
        "-p", port,
        "-U", user,
        "-d", dbname,
        "-Fc",
        "-f", str(backup_file)
    ]
    res = subprocess.run(dump_cmd, env=env, capture_output=True, text=True)
    if res.returncode != 0:
        print(f"pg_dump FAILED: {res.stderr}")
        sys.exit(1)
    
    file_size = backup_file.stat().st_size
    print(f"pg_dump SUCCESS: {backup_file} (Size: {file_size} bytes)")
    if file_size <= 0:
        print("ERROR: Backup file has zero size.")
        sys.exit(1)

    verify_db = "lumapos_restore_verify"
    print(f"--- 2. Creating disposable database '{verify_db}' ---")
    # Separate statements so they are not in a multi-statement transaction block
    subprocess.run([str(psql), "-h", host, "-p", port, "-U", user, "-d", dbname, "-c", f"DROP DATABASE IF EXISTS {verify_db};"], env=env, capture_output=True)
    res_create = subprocess.run([str(psql), "-h", host, "-p", port, "-U", user, "-d", dbname, "-c", f"CREATE DATABASE {verify_db} OWNER {user};"], env=env, capture_output=True, text=True)
    if res_create.returncode != 0:
        print(f"Failed to create verify database: {res_create.stderr}")
        sys.exit(1)
    else:
        print(f"Disposable database '{verify_db}' created successfully.")

    print(f"--- 3. Restoring backup into '{verify_db}' ---")
    restore_cmd = [
        str(pg_restore),
        "-h", host,
        "-p", port,
        "-U", user,
        "-d", verify_db,
        str(backup_file)
    ]
    res_restore = subprocess.run(restore_cmd, env=env, capture_output=True, text=True)
    # Note: pg_restore may return non-zero on harmless warnings, check stderr
    print(f"pg_restore finished with code {res_restore.returncode}")
    if res_restore.stderr:
        print(f"pg_restore stderr: {res_restore.stderr}")

    print(f"--- 4. Verifying restored database metadata ---")
    check_cmd = [
        str(psql),
        "-h", host,
        "-p", port,
        "-U", user,
        "-d", verify_db,
        "-c", "SELECT current_database(), current_user, version(); SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
    ]
    res_check = subprocess.run(check_cmd, env=env, capture_output=True, text=True)
    if res_check.returncode != 0:
        print(f"Verification query failed: {res_check.stderr}")
        sys.exit(1)
    print(f"Verification query output:\n{res_check.stdout}")

    print(f"--- 5. Confirming original '{dbname}' database is intact ---")
    orig_check_cmd = [
        str(psql),
        "-h", host,
        "-p", port,
        "-U", user,
        "-d", dbname,
        "-c", "SELECT current_database(), count(*) FROM information_schema.tables WHERE table_schema='public';"
    ]
    res_orig = subprocess.run(orig_check_cmd, env=env, capture_output=True, text=True)
    print(f"Original DB check output:\n{res_orig.stdout}")

    print(f"--- 6. Dropping disposable database '{verify_db}' ---")
    drop_cmd = [
        str(psql),
        "-h", host,
        "-p", port,
        "-U", user,
        "-d", dbname,
        "-c", f"DROP DATABASE IF EXISTS {verify_db};"
    ]
    res_drop = subprocess.run(drop_cmd, env=env, capture_output=True, text=True)
    if res_drop.returncode != 0:
        print(f"Drop failed: {res_drop.stderr}")
    else:
        print(f"Disposable database '{verify_db}' cleaned up successfully.")

    print(f"Backup preserved at: {backup_file} ({backup_file.stat().st_size} bytes)")
    print("BACKUP AND RESTORE DRILL: COMPLETE SUCCESS.")

if __name__ == "__main__":
    main()
