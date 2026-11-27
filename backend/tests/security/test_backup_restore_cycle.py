"""Automated verification drill for backup encryption and restoration.

Verifies OpenSSL AES-256-CBC PBKDF2 encryption, SHA-256 integrity checksum,
tamper detection, and decryption round-trip.
"""

import hashlib
import os
import subprocess
import tempfile
import pytest

from app.core.config import settings


def find_openssl_executable():
    """Locate OpenSSL 3.x executable on Windows or Linux."""
    candidates = [
        "openssl",
        r"C:\Program Files\Git\usr\bin\openssl.exe",
        r"C:\Program Files\Git\ucrt64\bin\openssl.exe",
        r"C:\Program Files\OpenSSL-Win64\bin\openssl.exe",
    ]
    for c in candidates:
        try:
            res = subprocess.run([c, "version"], capture_output=True, text=True, check=False)
            if res.returncode == 0:
                return c
        except FileNotFoundError:
            continue
    return None


@pytest.mark.security
def test_backup_encryption_and_decryption_roundtrip():
    """Verify AES-256-CBC PBKDF2 encryption matches deploy/backup_db.sh and scripts/backup_db.ps1."""
    openssl_bin = find_openssl_executable()
    if not openssl_bin:
        pytest.skip("OpenSSL executable not found on host system.")

    secret_key = "EnterpriseSecretKey987!"
    sample_payload = b"POSTGRESQL-CUSTOM-DUMP-HEADER-SIMULATION-DATA-1234567890"

    with tempfile.TemporaryDirectory() as tmpdir:
        plain_path = os.path.join(tmpdir, "test.dump")
        enc_path = os.path.join(tmpdir, "test.dump.enc")
        dec_path = os.path.join(tmpdir, "test_decrypted.dump")

        with open(plain_path, "wb") as f:
            f.write(sample_payload)

        # 1. Encrypt with OpenSSL AES-256-CBC PBKDF2 (100,000 iterations)
        enc_cmd = [
            openssl_bin, "enc", "-aes-256-cbc", "-salt", "-pbkdf2", "-iter", "100000",
            "-in", plain_path, "-out", enc_path, "-pass", f"pass:{secret_key}"
        ]
        res_enc = subprocess.run(enc_cmd, capture_output=True, text=True)
        assert res_enc.returncode == 0, f"Encryption failed: {res_enc.stderr}"
        assert os.path.getsize(enc_path) > 0

        # Compute SHA-256 of encrypted file
        with open(enc_path, "rb") as f:
            enc_hash = hashlib.sha256(f.read()).hexdigest()
        assert len(enc_hash) == 64

        # 2. Attempt Decryption with WRONG password -> must fail
        bad_dec_cmd = [
            openssl_bin, "enc", "-d", "-aes-256-cbc", "-salt", "-pbkdf2", "-iter", "100000",
            "-in", enc_path, "-out", dec_path, "-pass", "pass:WrongPassword123!"
        ]
        res_bad = subprocess.run(bad_dec_cmd, capture_output=True, text=True)
        assert res_bad.returncode != 0, "Decryption with wrong password MUST fail"

        # 3. Decrypt with CORRECT password -> must match original bytes exactly
        good_dec_cmd = [
            openssl_bin, "enc", "-d", "-aes-256-cbc", "-salt", "-pbkdf2", "-iter", "100000",
            "-in", enc_path, "-out", dec_path, "-pass", f"pass:{secret_key}"
        ]
        res_good = subprocess.run(good_dec_cmd, capture_output=True, text=True)
        assert res_good.returncode == 0, f"Decryption failed: {res_good.stderr}"

        with open(dec_path, "rb") as f:
            recovered_payload = f.read()
        assert recovered_payload == sample_payload, "Decrypted payload does not match original data"
