"""Native, isolated Safari sessions through Apple's W3C WebDriver."""

from __future__ import annotations

import asyncio
import contextlib
import os
import re
import sys
import tempfile
from collections.abc import Mapping
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from browser_commander.browser.browser_sources import find_browser_source
from browser_commander.browser.storage_state import load_storage_state
from browser_commander.core.logger import is_verbose_enabled
from browser_commander.utilities.subprocess import run_command


def is_safari_channel(channel: str | None) -> bool:
    source = find_browser_source(channel)
    return source is not None and source["family"] == "safari"


class SafariUnsupportedError(NotImplementedError):
    """An operation Safari's classic WebDriver cannot perform."""

    code = "SAFARI_UNSUPPORTED"

    def __init__(self, feature: str):
        self.feature = feature
        super().__init__(f"{feature} is unsupported on safari")


class SafariSetupError(RuntimeError):
    """One-time authorization failure with an explicit settings opener."""

    code = "SAFARI_SETUP_REQUIRED"

    def __init__(self, cause: Exception, channel: str):
        self.channel = channel
        source = find_browser_source(channel)
        assert source is not None
        driver = source["executables"]["darwin"][0]
        super().__init__(
            f"Safari automation setup required: {cause}. In Safari → Settings → "
            'Advanced enable "Show features for web developers", then Develop → '
            f'"Allow Remote Automation". Run "{driver}" --enable once '
            "(an admin password may be required). Call error.open_settings() "
            "to open Safari's Advanced settings."
        )

    async def open_settings(self) -> Any:
        return await open_safari_settings(self.channel)


async def open_safari_settings(channel: str = "safari") -> Any:
    """Open Advanced settings only when explicitly requested."""
    if sys.platform != "darwin":
        raise SafariUnsupportedError("Safari settings outside macOS")
    source = find_browser_source(channel)
    app = (
        "Safari Technology Preview"
        if source and source["id"] == "safari-technology-preview"
        else "Safari"
    )
    return await run_command(
        "osascript",
        [
            "-e",
            f'tell application "{app}" to activate',
            "-e",
            f'tell application "{app}" to open location "x-safari-preferences:com.apple.Safari.preferences.Advanced"',
        ],
    )


def require_safari_feature(page: Any, feature: str) -> None:
    """Raise a typed error before attempting unsupported Safari operations."""
    capabilities = getattr(page, "capabilities", {})
    if isinstance(capabilities, Mapping) and str(
        capabilities.get("browserName", "")
    ).lower().startswith("safari"):
        raise SafariUnsupportedError(feature)


def validate_safari_options(options: Any) -> None:
    for name in (
        "headless",
        "user_data_dir",
        "migrate_from",
        "remote_debugging_port",
        "fingerprint",
        "color_scheme",
        "downloads",
        "preferences",
        "local_state",
        "default_browser_check",
        "first_run",
        "headers",
    ):
        value = getattr(options, name, None)
        if value is not None and value is not False:
            raise SafariUnsupportedError(name)
    for name in ("args", "extra_args", "restrictions"):
        if getattr(options, name, None):
            raise SafariUnsupportedError(name)


def safari_session_cookie_warnings(options: Any) -> list[dict[str, str]]:
    """safaridriver has no profile directory, so an explicit request to keep
    session cookies is reported instead of honoured (issue #187)."""

    from browser_commander.browser.persistent_profile import (
        session_cookie_warning,
        validate_session_cookie_options,
    )

    keep = getattr(options, "keep_session_cookies", None)
    validate_session_cookie_options(keep, getattr(options, "restore_tabs", None))
    if keep is not True:
        return []
    return [
        session_cookie_warning(
            "safari-no-profile-directory",
            "safaridriver runs Safari in an isolated automation session without a profile directory, so its session cookies end with the session",
        )
    ]


async def seed_safari_state(driver: Any, state: Mapping[str, Any]) -> None:
    """Visit each cookie domain, add cookies, and restore the original page."""

    def seed() -> None:
        previous = driver.current_url
        try:
            for raw in state.get("cookies", []):
                cookie = dict(raw)
                cookie_url = cookie.pop("url", None)
                domain = cookie.get("domain") or (
                    urlsplit(cookie_url).hostname if cookie_url else None
                )
                if not domain:
                    raise ValueError("Safari seed cookies require a domain or URL")
                origin = next(
                    (
                        item["origin"]
                        for item in state.get("origins", [])
                        if urlsplit(item["origin"]).hostname == domain.lstrip(".")
                    ),
                    None,
                )
                driver.get(
                    cookie_url
                    or origin
                    or f"{'https' if cookie.get('secure') else 'http'}://{domain.lstrip('.')}/"
                )
                expires = cookie.pop("expires", None)
                if expires is not None and expires > 0:
                    cookie["expiry"] = int(expires)
                cookie.setdefault("path", "/")
                driver.add_cookie(cookie)
            for entry in state.get("origins", []):
                driver.get(entry["origin"])
                driver.execute_script(
                    "for (const item of arguments[0]) localStorage.setItem(item.name, item.value)",
                    entry.get("localStorage", []),
                )
        finally:
            driver.get(previous)

    await asyncio.to_thread(seed)


def _create_safari(options: Any, driver_path: str) -> Any:
    from selenium import webdriver
    from selenium.webdriver.safari.options import Options
    from selenium.webdriver.safari.service import Service

    class SafariService(Service):
        def send_remote_shutdown_command(self) -> None:
            # SafariDriver only supports deleting the session. Selenium's stop()
            # still terminates the owned process and closes its streams.
            pass

    safari_options = Options()
    source = find_browser_source(options.channel)
    safari_options.use_technology_preview = bool(
        source and source["id"] == "safari-technology-preview"
    )
    with tempfile.TemporaryDirectory(prefix="browser-commander-safari-") as logs:
        output = Path(logs) / "safaridriver.log"
        service = SafariService(
            executable_path=driver_path,
            env={**os.environ, **(options.env or {})},
            log_output=str(output),
        )
        try:
            return webdriver.Safari(service=service, options=safari_options)
        except Exception as error:
            with contextlib.suppress(Exception):
                service.stop()
            with output.open("rb") as stream:
                stream.seek(0, 2)
                stream.seek(max(0, stream.tell() - 4000))
                details = stream.read().decode("utf-8", errors="replace").strip()
            if details:
                raise RuntimeError(f"{error}: {details}") from error
            raise


# safaridriver serves one Safari automation session at a time. Launched right
# after a previous session closed, CI saw a new driver exit with code 1 before
# it was ready, and a ready driver refuse the new-session request (issue #128).
# Both are start-up failures of a driver this process owns, so a Safari launch
# starts a fresh driver for them, a bounded number of times.
SAFARI_LAUNCH_ATTEMPTS = 3
SAFARI_RETRY_DELAY = 1.0
_TRANSIENT_DRIVER_START_ERROR = re.compile(
    r"unexpectedly exited|Connection refused|Connection reset|ECONNREFUSED|ECONNRESET"
    r"|RemoteDisconnected"
)


async def _create_safari_with_retry(
    create: Any, options: Any, driver_path: str, delay: float
) -> Any:
    attempt = 1
    while True:
        try:
            return await asyncio.to_thread(create, options, driver_path)
        except Exception as error:
            if (
                attempt >= SAFARI_LAUNCH_ATTEMPTS
                or not _TRANSIENT_DRIVER_START_ERROR.search(str(error))
            ):
                raise
            if is_verbose_enabled():
                print(
                    f"[webdriver] Safari launch attempt {attempt} failed,"
                    f" retrying in {delay}s: {error}",
                    file=sys.stderr,
                )
            attempt += 1
            await asyncio.sleep(delay)


async def launch_safari(
    options: Any, dependencies: Mapping[str, Any] | None = None
) -> Any:
    """Launch headed Safari, then seed cookies through domain-scoped add_cookie."""
    from browser_commander.browser.real_browser import RealBrowserResult

    dependencies = dependencies or {}
    validate_safari_options(options)
    warnings = safari_session_cookie_warnings(options)
    if dependencies.get("platform", sys.platform) != "darwin":
        raise SafariUnsupportedError("Safari launch outside macOS")
    source = find_browser_source(options.channel)
    assert source is not None
    driver_path = options.executable_path or source["executables"]["darwin"][0]
    create = dependencies.get("create_safari", _create_safari)
    try:
        driver = await _create_safari_with_retry(
            create,
            options,
            driver_path,
            dependencies.get("safari_retry_delay", SAFARI_RETRY_DELAY),
        )
    except Exception as error:
        message = str(error).lower()
        if (
            "allow remote automation" in message
            or "--enable" in message
            or "not authorized" in message
            or "remote automation is disabled" in message
        ):
            raise SafariSetupError(error, source["id"]) from error
        raise

    closing: asyncio.Task[None] | None = None

    async def close() -> None:
        nonlocal closing
        if closing is None:

            async def quit_driver() -> None:
                with contextlib.suppress(Exception):
                    await asyncio.to_thread(driver.quit)

            closing = asyncio.create_task(quit_driver())
        await asyncio.shield(closing)

    try:
        from browser_commander.browser.storage_state import restore_storage_state

        # Safari reports an empty URL until the first navigation.
        await asyncio.to_thread(driver.get, "about:blank")
        state = load_storage_state(options.storage_state) or {
            "cookies": [],
            "origins": [],
        }
        state["cookies"] = [*state["cookies"], *getattr(options, "seed_cookies", [])]
        await restore_storage_state("selenium", driver, driver, state)
    except BaseException:
        await close()
        raise
    return RealBrowserResult(
        browser=driver,
        page=driver,
        close=close,
        launch=getattr(options, "launch", "real"),
        executable_path=driver_path,
        temporary_profile=False,
        warnings=warnings,
    )
