"""Provider adapter base class + capability flags (plan section 9)."""
from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from typing import Optional

import httpx

from ..models import SearchPage


@dataclass
class ProviderCapabilities:
    search: bool = False
    get_work: bool = False
    references: bool = False
    citations: bool = False


class RateLimiter:
    """Simple async min-interval limiter, one instance per provider."""

    def __init__(self, requests_per_second: float) -> None:
        self._min_interval = 1.0 / requests_per_second if requests_per_second > 0 else 0.0
        self._lock = asyncio.Lock()
        self._last_call = 0.0

    async def wait(self) -> None:
        if self._min_interval <= 0:
            return
        async with self._lock:
            now = time.monotonic()
            elapsed = now - self._last_call
            remaining = self._min_interval - elapsed
            if remaining > 0:
                await asyncio.sleep(remaining)
            self._last_call = time.monotonic()


class ProviderError(Exception):
    """Raised for retryable provider failures (network/5xx/429)."""


class ProviderPermanentError(Exception):
    """Raised for non-retryable provider failures (4xx other than 429, bad request)."""


class ProviderBlockedError(ProviderError):
    """Raised when a browser adapter detects a CAPTCHA/challenge page.

    Distinct from a plain retryable ProviderError: the scheduler responds to
    this by putting the whole provider on a cooldown (plan section 4.2/11),
    not just backing off the one job.
    """


class BaseProvider:
    name: str = "base"
    capabilities = ProviderCapabilities()

    def __init__(self, http_client: httpx.AsyncClient, rate_limiter: RateLimiter) -> None:
        self.http = http_client
        self.limiter = rate_limiter

    async def _get(self, url: str, **kwargs) -> httpx.Response:
        await self.limiter.wait()
        try:
            resp = await self.http.get(url, **kwargs)
        except httpx.TransportError as exc:
            raise ProviderError(str(exc)) from exc
        if resp.status_code == 429 or resp.status_code >= 500:
            raise ProviderError(f"HTTP {resp.status_code} from {self.name}: {resp.text[:200]}")
        if resp.status_code >= 400:
            raise ProviderPermanentError(f"HTTP {resp.status_code} from {self.name}: {resp.text[:200]}")
        return resp

    async def search(self, query: str, cursor: Optional[str] = None) -> SearchPage:
        raise NotImplementedError

    async def get_work(self, external_id: str) -> Optional[SearchPage]:
        raise NotImplementedError

    async def get_references(self, external_id: str, cursor: Optional[str] = None) -> SearchPage:
        raise NotImplementedError

    async def get_citations(self, external_id: str, cursor: Optional[str] = None) -> SearchPage:
        raise NotImplementedError
