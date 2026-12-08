"""Migrate Chromium saved passwords by re-encrypting ``Login Data``.

The source ``Login Data`` is prepared privately, then merged into compatible
closed target stores. Existing target identities win conflicts. Every ``password_value`` is decrypted with the source profile's OSCrypt
key and re-encrypted with the target profile's key. Values that cannot move
are reported per row: Windows app-bound ``v20`` values (only the browser's
elevation service can decrypt them), unknown prefixes and decryption
failures.
"""

from __future__ import annotations

import contextlib
import shutil
import sqlite3
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from browser_commander.browser.browser_cookie_crypto import decrypt_chromium_cookie
from browser_commander.browser.migration.chromium_crypto import encrypt_chromium_value
from browser_commander.browser.migration.fs_utils import PathLike
from browser_commander.browser.migration.password_metadata import (
    migrate_password_metadata,
)
from browser_commander.browser.migration.sqlite_snapshot import (
    with_database_snapshot,
)

from .password_store import preflight_password_store, with_password_store

__all__ = ["default_target_prefix", "migrate_passwords"]


def default_target_prefix(platform: str) -> str:
    """The prefix Chromium writes on ``platform``: ``v11`` on Linux, else ``v10``."""

    return "v11" if platform == "linux" else "v10"


def _to_bytes(value: Any) -> bytes:
    if value is None:
        return b""
    if isinstance(value, str):
        return value.encode("utf-8")
    return bytes(value)


def _host_from_origin(origin_url: Any) -> str:
    """The origin's host name, or the origin itself when it is not a URL."""

    if origin_url is None:
        return ""
    try:
        parts = urlsplit(str(origin_url))
        if not parts.scheme:
            return str(origin_url)
        return parts.hostname or ""
    except ValueError:
        return str(origin_url)


def _skip(origin_url: Any, reason: str, detail: str | None = None) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "type": "passwords",
        "item": "Login Data",
        "reason": reason,
    }
    if detail is not None:
        entry["detail"] = detail
    return entry


def migrate_passwords(
    *,
    source_profile_dir: PathLike,
    target_profile_dir: PathLike,
    platform: str = sys.platform,
    resolve_source_key: Callable[[str], bytes] | None = None,
    target_key: bytes | None = None,
    target_prefix: str | None = None,
    domains=None,
) -> dict[str, Any]:
    """Copy ``Login Data`` and re-encrypt its passwords for the target.

    Args:
        resolve_source_key: ``resolve(prefix) -> key`` for the source profile
            (see :func:`create_source_key_resolver`).
        target_key: The dedicated profile's OSCrypt key.
        target_prefix: Prefix for re-encrypted values; ``v10`` on Windows and
            ``v11`` elsewhere by default.

    Raises:
        TypeError: When the source resolver or the target key is missing.
    """

    preflight_password_store(source_profile_dir, target_profile_dir)
    source_path = Path(source_profile_dir) / "Login Data"
    if not source_path.exists():
        return {
            "migrated": 0,
            "skipped": [
                {"type": "passwords", "item": "Login Data", "reason": "source-missing"}
            ],
            "warnings": [],
        }
    if not callable(resolve_source_key):
        msg = "migrate_passwords requires a resolve_source_key function"
        raise TypeError(msg)
    if not isinstance(target_key, (bytes, bytearray)):
        msg = "migrate_passwords requires a target encryption key"
        raise TypeError(msg)
    prefix_for_target = (
        default_target_prefix(platform) if target_prefix is None else target_prefix
    )

    target_dir = Path(target_profile_dir)

    def rewrite_secret(
        value: Any, origin: Any
    ) -> tuple[bytes | None, dict[str, Any] | None]:
        encrypted = _to_bytes(value)
        if not encrypted:
            return encrypted, None
        prefix = encrypted[:3].decode("ascii", errors="replace")
        if prefix == "v20":
            return None, _skip(origin, "app-bound-v20")
        if prefix not in ("v10", "v11"):
            return None, _skip(origin, "unsupported-encryption")
        try:
            plaintext = decrypt_chromium_cookie(
                encrypted,
                host=_host_from_origin(origin),
                database_version=0,
                platform=platform,
                key=resolve_source_key(prefix),
            )
        except Exception:
            return None, _skip(origin, "decrypt-failed")
        return encrypt_chromium_value(
            plaintext,
            key=bytes(target_key),
            platform=platform,
            prefix=prefix_for_target,
        ), None

    def rewrite(snapshot_path: Path, target_path: Path) -> dict[str, Any]:
        shutil.copyfile(snapshot_path, target_path)
        skipped: list[dict[str, Any]] = []
        warnings: list[dict[str, Any]] = []
        migrated = 0
        with contextlib.closing(sqlite3.connect(target_path)) as database:
            rows = database.execute(
                "SELECT rowid AS rowid, origin_url, password_value FROM logins"
            ).fetchall()
            for rowid, origin_url, password_value in rows:
                from .domains import matches_domains

                if not matches_domains(origin_url or "", domains):
                    database.execute("DELETE FROM logins WHERE rowid = ?", (rowid,))
                    continue
                encrypted_value = _to_bytes(password_value)
                if not encrypted_value:
                    continue
                reencrypted, error = rewrite_secret(encrypted_value, origin_url)
                if error is not None:
                    database.execute("DELETE FROM logins WHERE rowid = ?", (rowid,))
                    skipped.append(error)
                    continue
                database.execute(
                    "UPDATE logins SET password_value = ? WHERE rowid = ?",
                    (reencrypted, rowid),
                )
                migrated += 1
            migrate_password_metadata(
                database, domains, rewrite_secret, skipped, warnings
            )
            database.commit()
            database.execute("VACUUM")
        return {"migrated": migrated, "skipped": skipped, "warnings": warnings}

    return with_password_store(
        source_profile_dir=source_profile_dir,
        target_profile_dir=target_dir,
        target_key=target_key,
        platform=platform,
        prepare=lambda staged: with_database_snapshot(
            source_path, lambda snapshot: rewrite(snapshot, staged)
        ),
    )
