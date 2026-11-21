"""Shared Playwright infra for browser-based discovery adapters (plan section 10).

Playwright is an optional dependency (`pip install -e ".[browser]"` +
`playwright install chromium`). This module only imports it lazily, inside
BrowserSession.start(), so the rest of the app works fine without it -- a
browser provider that's enabled without the extra installed fails loudly
with a clear message instead of being silently skipped.
"""
from __future__ import annotations

import asyncio
import random
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

CHALLENGE_MARKERS = [
    "detected unusual traffic",
    "unusual traffic from your computer",
    "captcha",
    "recaptcha",
    "are you a robot",
    "verify you are human",
    "checking your browser before accessing",
    "please verify you are a human",
    "access denied",
    # DuckDuckGo's html.duckduckgo.com/html/ anomaly-detection challenge
    "bots use duckduckgo too",
    "anomaly-modal",
    "confirm this search was made by a human",
    "select all squares containing",
    # DuckDuckGo's soft block of headless browsers: a bare page, no results, no challenge.
    # Without this the query would be saved as "0 results" and never retried.
    "error getting results",
]


def is_challenge_page(html: str) -> bool:
    lowered = html.lower()
    return any(marker in lowered for marker in CHALLENGE_MARKERS)


def save_snapshot(debug_dir: Path, provider: str, html: str, screenshot_bytes: Optional[bytes] = None) -> Path:
    out_dir = debug_dir / provider
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
    html_path = out_dir / f"{stamp}.html"
    html_path.write_text(html, encoding="utf-8")
    if screenshot_bytes is not None:
        (out_dir / f"{stamp}.png").write_bytes(screenshot_bytes)
    return html_path


class BrowserSession:
    """One reusable browser + context, shared across all pages/queries for a
    single provider within a run (plan section 10: 'one reusable
    browser/context per provider session')."""

    def __init__(
        self,
        *,
        headless: bool = True,
        min_delay_seconds: float = 8.0,
        max_delay_seconds: float = 15.0,
        navigation_timeout_ms: int = 30_000,
    ) -> None:
        self.headless = headless
        self.min_delay_seconds = min_delay_seconds
        self.max_delay_seconds = max_delay_seconds
        self.navigation_timeout_ms = navigation_timeout_ms
        self._playwright = None
        self._browser = None
        self._context = None
        self._last_nav = 0.0

    async def start(self) -> None:
        if self._context is not None:
            return
        try:
            from playwright.async_api import async_playwright
        except ImportError as exc:
            raise RuntimeError(
                "Browser adapters require the 'browser' extra: "
                "pip install -e \".[browser]\" && playwright install chromium"
            ) from exc
        self._playwright = await async_playwright().start()
        self._browser = await self._playwright.chromium.launch(headless=self.headless)
        self._context = await self._browser.new_context(
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 litcrawler/0.1 (72hApp source discovery)"
            )
        )
        self._context.set_default_navigation_timeout(self.navigation_timeout_ms)

    async def close(self) -> None:
        if self._context is not None:
            await self._context.close()
        if self._browser is not None:
            await self._browser.close()
        if self._playwright is not None:
            await self._playwright.stop()
        self._context = self._browser = self._playwright = None

    async def _delay_with_jitter(self) -> None:
        elapsed = time.monotonic() - self._last_nav
        target = random.uniform(self.min_delay_seconds, self.max_delay_seconds)
        remaining = target - elapsed
        if remaining > 0:
            await asyncio.sleep(remaining)
        self._last_nav = time.monotonic()

    async def goto_and_get_html(self, url: str) -> tuple[str, bytes]:
        """Navigate with a conservative delay, return (html, screenshot_png)."""
        await self.start()
        await self._delay_with_jitter()
        page = await self._context.new_page()
        try:
            await page.goto(url, wait_until="domcontentloaded")
            html = await page.content()
            screenshot = await page.screenshot()
        finally:
            await page.close()
        return html, screenshot
