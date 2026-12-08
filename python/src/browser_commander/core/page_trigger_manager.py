"""PageTriggerManager - Manage page triggers with stoppable actions.

This module provides the page trigger system for registering URL-based
triggers with actions that can be safely stopped when navigation occurs.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from typing import Any

from browser_commander.core.logger import Logger
from browser_commander.core.navigation_manager import NavigationManager
from browser_commander.core.subscriptions import subscribe_callbacks


class ActionStoppedError(Exception):
    """Exception raised when an action is stopped due to navigation."""

    pass


def is_action_stopped_error(error: Exception) -> bool:
    """Check if an error is an ActionStoppedError.

    Args:
        error: The exception to check

    Returns:
        True if this is an ActionStoppedError
    """
    return isinstance(error, ActionStoppedError)


def make_url_condition(pattern: str | re.Pattern | Callable) -> Callable[[str], bool]:
    """Create a URL condition from various pattern types.

    Supports:
    - Exact match: 'https://example.com/page'
    - Wildcard: '*checkout*', '/api/*', '*.json'
    - Express-style patterns: '/vacancy/:id', 'https://hh.ru/vacancy/:vacancyId'
    - RegExp: re.compile(r'/product/\\d+')
    - Custom function: lambda url: bool

    Args:
        pattern: URL pattern to match

    Returns:
        Function that checks if URL matches the pattern
    """
    # Already a function
    if callable(pattern):
        return pattern

    # Compiled regex
    if isinstance(pattern, re.Pattern):
        return lambda url: pattern.search(url) is not None

    # String pattern
    if isinstance(pattern, str):
        # Convert wildcard pattern to regex
        if "*" in pattern:
            # Escape special regex chars except *
            escaped = re.escape(pattern).replace(r"\*", ".*")
            regex = re.compile(escaped)
            return lambda url: regex.search(url) is not None

        # Check for Express-style pattern with :param
        if ":" in pattern:
            # Convert :param to regex group
            param_pattern = re.sub(r":(\w+)", r"(?P<\1>[^/]+)", pattern)
            regex = re.compile(param_pattern)
            return lambda url: regex.search(url) is not None

        # Exact match
        return lambda url: url == pattern or url.startswith(pattern)

    msg = f"Invalid pattern type: {type(pattern)}"
    raise ValueError(msg)


def all_conditions(*conditions: Callable[[str], bool]) -> Callable[[str], bool]:
    """Combine conditions with AND logic.

    Args:
        *conditions: URL condition functions

    Returns:
        Function that returns True if all conditions match
    """
    return lambda url: all(cond(url) for cond in conditions)


def any_condition(*conditions: Callable[[str], bool]) -> Callable[[str], bool]:
    """Combine conditions with OR logic.

    Args:
        *conditions: URL condition functions

    Returns:
        Function that returns True if any condition matches
    """
    return lambda url: any(cond(url) for cond in conditions)


def not_condition(condition: Callable[[str], bool]) -> Callable[[str], bool]:
    """Negate a condition.

    Args:
        condition: URL condition function

    Returns:
        Function that returns True if condition doesn't match
    """
    return lambda url: not condition(url)


class ActionContext:
    """Context passed to trigger actions for safe execution."""

    def __init__(
        self,
        url: str,
        trigger_name: str,
        abort_signal: asyncio.Event,
        commander: Any,
    ) -> None:
        """Initialize action context.

        Args:
            url: Current page URL
            trigger_name: Name of the trigger
            abort_signal: Abort signal event
            commander: Browser commander instance
        """
        self.url = url
        self.trigger_name = trigger_name
        self._abort_signal = abort_signal
        self.commander = commander
        self._cleanup_callbacks: list[Callable] = []

    def is_stopped(self) -> bool:
        """Check if action should stop."""
        return self._abort_signal.is_set()

    def check_stopped(self) -> None:
        """Raise ActionStoppedError if action should stop."""
        if self.is_stopped():
            raise ActionStoppedError(f"Action '{self.trigger_name}' was stopped")

    async def wait(self, ms: int) -> None:
        """Safe wait that respects abort signal.

        Args:
            ms: Milliseconds to wait

        Raises:
            ActionStoppedError: If action is stopped during wait
        """
        try:
            await asyncio.wait_for(
                self._abort_signal.wait(),
                timeout=ms / 1000,
            )
            # If we get here, abort was signaled
            raise ActionStoppedError(f"Action '{self.trigger_name}' was stopped")
        except TimeoutError:
            # Timeout means wait completed normally
            pass

    async def for_each(
        self,
        items: list[Any],
        fn: Callable[[Any, int], Any],
    ) -> list[Any]:
        """Safe iteration that checks for stop between items.

        Args:
            items: Items to iterate over
            fn: Async function to call for each item (item, index)

        Returns:
            List of results

        Raises:
            ActionStoppedError: If action is stopped during iteration
        """
        results = []
        for i, item in enumerate(items):
            self.check_stopped()
            result = await fn(item, i)
            results.append(result)
        return results

    def on_cleanup(self, callback: Callable) -> Callable:
        """Register cleanup callback.

        Args:
            callback: Function to call during cleanup
        """
        return subscribe_callbacks(self._cleanup_callbacks, callback)

    async def cleanup(self) -> None:
        """Run all cleanup callbacks."""
        for callback in self._cleanup_callbacks:
            try:
                result = callback()
                if asyncio.iscoroutine(result):
                    await result
            except Exception:
                pass  # Ignore cleanup errors


class PageTriggerManager:
    """Manage page triggers with stoppable actions."""

    def __init__(
        self,
        navigation_manager: NavigationManager,
        log: Logger,
    ) -> None:
        """Initialize PageTriggerManager.

        Args:
            navigation_manager: NavigationManager instance
            log: Logger instance
        """
        self.navigation_manager = navigation_manager
        self.log = log
        self._triggers: list[dict] = []
        self._active_actions: list[ActionContext] = []
        self._commander: Any = None
        self._background_tasks: set[asyncio.Task] = set()
        self._subscriptions: list[tuple[Any, str, Callable]] = []
        self._in_flight: dict[int, asyncio.Task] = {}
        self._trigger_lock = asyncio.Lock()
        self._pending: dict[int, tuple[str, str]] = {}
        self._contexts: dict[int, ActionContext] = {}
        self._destroyed = False

    def initialize(self, commander: Any) -> None:
        """Initialize with commander reference.

        Args:
            commander: Browser commander instance
        """
        self._commander = commander

        # Subscribe to URL changes
        self.navigation_manager.on("on_url_change", self._on_url_change)
        self.navigation_manager.on("on_page_ready", self._on_page_ready)
        page = getattr(commander, "page", None)
        if page is not None and hasattr(page, "on"):
            for ready_on in ("domcontentloaded", "load"):

                def listener(*args, level=ready_on):
                    self._schedule(self.navigation_manager._get_current_url(), level)

                page.on(ready_on, listener)
                self._subscriptions.append((page, ready_on, listener))

    def _schedule(self, url: str, ready_on: str) -> None:
        if self._destroyed:
            return
        task = asyncio.create_task(self._check_triggers(url, ready_on))
        self._background_tasks.add(task)
        task.add_done_callback(self._background_tasks.discard)

    def _on_page_ready(self, event: dict) -> None:
        self._schedule(event["url"], "networkidle")

    def _on_url_change(self, event: dict) -> None:
        """Handle URL change event."""
        new_url = event["new_url"]
        self._pending.clear()

        # Stop all active actions
        for ctx in self._active_actions:
            ctx._abort_signal.set()

        # Check triggers for new URL
        self._schedule(new_url, "urlchange")

    async def _check_triggers(self, url: str, ready_on: str = "networkidle") -> None:
        async with self._trigger_lock:
            await self._check_triggers_locked(url, ready_on)

    async def _check_triggers_locked(self, url: str, ready_on: str) -> None:
        """Check and run matching triggers for URL.

        Args:
            url: Current URL to check
        """
        for trigger in self._triggers:
            condition = trigger["condition"]
            if trigger["ready_on"] == ready_on and condition(url):
                previous = self._in_flight.get(id(trigger))
                if previous is not None and not previous.done():
                    context = self._contexts.get(id(trigger))
                    stopping = context is not None and context._abort_signal.is_set()
                    if trigger["concurrency"] == "skip" and not stopping:
                        continue
                    self._pending[id(trigger)] = (url, ready_on)
                    if trigger["concurrency"] == "restart":
                        if context is not None:
                            context._abort_signal.set()
                        previous.cancel()
                    continue
                task = asyncio.create_task(self._run_trigger(trigger, url))
                self._in_flight[id(trigger)] = task
                self._background_tasks.add(task)
                task.add_done_callback(self._background_tasks.discard)
                task.add_done_callback(
                    lambda completed, item=trigger: self._trigger_done(completed, item)
                )

    def _trigger_done(self, task: asyncio.Task, trigger: dict) -> None:
        if self._in_flight.get(id(trigger)) is task:
            self._in_flight.pop(id(trigger), None)
            self._start_pending(trigger)

    def _start_pending(self, trigger: dict) -> None:
        pending = self._pending.pop(id(trigger), None)
        if (
            pending
            and trigger in self._triggers
            and not self._destroyed
            and self.navigation_manager._get_current_url() == pending[0]
        ):
            self._schedule(*pending)

    async def _run_trigger(self, trigger: dict, url: str) -> None:
        """Run a trigger's action.

        Args:
            trigger: Trigger configuration
            url: Current URL
        """
        name = trigger.get("name", "unnamed")
        action = trigger["action"]

        self.log.debug(lambda: f"Running trigger '{name}' for URL: {url}")

        abort_signal = asyncio.Event()
        ctx = ActionContext(
            url=url,
            trigger_name=name,
            abort_signal=abort_signal,
            commander=self._commander,
        )
        self._active_actions.append(ctx)
        self._contexts[id(trigger)] = ctx

        try:
            await action(ctx)
        except ActionStoppedError:
            self.log.debug(lambda: f"Trigger '{name}' was stopped")
        except Exception as e:
            self.log.debug(lambda _e=e: f"Trigger '{name}' error: {_e}")
        finally:
            await ctx.cleanup()
            if ctx in self._active_actions:
                self._active_actions.remove(ctx)
            self._contexts.pop(id(trigger), None)
            self._in_flight.pop(id(trigger), None)
            self._start_pending(trigger)

    def page_trigger(self, config: dict) -> None:
        """Register a page trigger.

        Args:
            config: Trigger configuration with:
                - condition: URL condition (string, regex, or function)
                - action: Async function to run when condition matches
                - name: Optional trigger name for debugging
        """
        condition = config.get("condition")
        action = config.get("action")
        name = config.get("name", "unnamed")
        ready_on = config.get("ready_on", config.get("readyOn", "networkidle"))
        concurrency = config.get("concurrency", "skip")
        if ready_on not in {"urlchange", "domcontentloaded", "load", "networkidle"}:
            raise ValueError(f"Unknown ready_on: {ready_on}")
        if concurrency not in {"skip", "restart", "queue"}:
            raise ValueError(f"Unknown concurrency: {concurrency}")

        if not condition or not action:
            msg = "page_trigger requires 'condition' and 'action'"
            raise ValueError(msg)

        # Convert condition to callable
        if not callable(condition):
            condition = make_url_condition(condition)

        self._triggers.append(
            {
                "condition": condition,
                "action": action,
                "name": name,
                "ready_on": ready_on,
                "concurrency": concurrency,
            }
        )

    async def destroy(self) -> None:
        """Clean up and stop all actions."""
        self._destroyed = True
        self._pending.clear()
        # Stop all active actions
        for ctx in self._active_actions:
            ctx._abort_signal.set()
            await ctx.cleanup()

        self._active_actions.clear()
        self._triggers.clear()

        # Unsubscribe from events
        self.navigation_manager.off("on_url_change", self._on_url_change)
        self.navigation_manager.off("on_page_ready", self._on_page_ready)
        for page, event, listener in self._subscriptions:
            remover = getattr(page, "off", None) or page.remove_listener
            remover(event, listener)
        self._subscriptions.clear()
        tasks = list(self._background_tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
