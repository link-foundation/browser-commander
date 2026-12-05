# feature-parity: launch.diagnostics@native-typed
"""Stable, redacted launch failures, independent of browser error wording."""

import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from browser_commander.browser.launch_diagnostics import (
    BrowserLaunchError,
    launch_failure,
    redact_launch_evidence,
)
from browser_commander.browser.real_browser import (
    RealBrowserOptions,
    launch_real_browser,
    launch_real_browser_with_dependencies,
)


def test_attachment_timeout_remains_visible_alongside_browser_stderr():
    error = launch_failure(
        TimeoutError("connect_over_cdp: Timeout 30000ms exceeded"),
        phase="connect",
        options=RealBrowserOptions(),
        process=SimpleNamespace(
            exit_code=None,
            stderr_tail="DevTools listening on ws://127.0.0.1:9222/devtools/browser/private\nCVDisplayLinkCreateWithCGDisplay failed",
        ),
    )
    assert "connect_over_cdp: Timeout 30000ms exceeded" in str(error)
    assert "CVDisplayLinkCreateWithCGDisplay failed" in str(error)
    assert "private" not in str(error)


async def test_bad_executable_preserves_stderr_and_cleanup():
    # Model an observed process exit. Interpreter startup on a cold Windows
    # runner can exceed the old one-second deadline before producing stderr.
    profiles = []

    def spawn(executable, arguments, **_options):
        assert executable == sys.executable
        profiles.append(
            Path(
                next(
                    a.split("=", 1)[1]
                    for a in arguments
                    if a.startswith("--user-data-dir=")
                )
            )
        )
        return SimpleNamespace(
            exit_code=2, stderr_tail=f"unknown option: --user-data-dir={profiles[-1]}"
        )

    with pytest.raises(BrowserLaunchError) as failure:
        await launch_real_browser_with_dependencies(
            RealBrowserOptions(executable_path=sys.executable, headless=True),
            resolve_executable=lambda **_options: sys.executable,
            spawn_browser=spawn,
        )
    error = failure.value
    assert error.phase == "endpoint"
    assert error.category == "early_exit"
    assert error.exit_code is not None
    assert error.stderr_tail
    assert len(error.stderr_tail) <= 4096
    assert error.__cause__ is not None
    assert sys.executable not in str(error)
    assert profiles and all(not profile.exists() for profile in profiles)


def test_timeout_stays_a_timeout_after_cleanup_exits_the_process():
    error = launch_failure(
        TimeoutError("DevTools startup timed out"),
        phase="endpoint",
        options=RealBrowserOptions(),
        process=SimpleNamespace(exit_code=1, stderr_tail=""),
    )
    assert error.category == "startup_timeout"


async def test_missing_executable_has_stable_category():
    with pytest.raises(BrowserLaunchError) as failure:
        await launch_real_browser(
            RealBrowserOptions(executable_path="/private/token-secret/no-browser")
        )
    assert failure.value.category == "missing_executable"
    assert "/private/token-secret" not in str(failure.value)


def test_redaction_scrubs_urls_and_bounds_multibyte_evidence():
    redacted = redact_launch_evidence(
        "".join(("https://", "user:", "private@example.test/secret?access=private"))
    )
    assert "private" not in redacted and "example.test" not in redacted
    assert len(redact_launch_evidence("😀" * 4096).encode("utf-8")) <= 4096
