"""Normalized data models shared between providers and the DB layer."""
from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field


def utcnow_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class DiscoveryMethod(str, Enum):
    SEARCH = "search"
    BACKWARD_SNOWBALL = "backward_snowball"
    FORWARD_SNOWBALL = "forward_snowball"
    MANUAL = "manual"


class JobState(str, Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED_RETRYABLE = "failed_retryable"
    FAILED_PERMANENT = "failed_permanent"
    BLOCKED = "blocked"


class CandidateIdentifier(BaseModel):
    scheme: str
    value: str


class CandidateUrl(BaseModel):
    url: str
    url_type: str = "landing"  # landing, pdf, repository, publisher, search_result, other


class CandidateWork(BaseModel):
    """Normalized representation of a work as returned by any provider,
    prior to canonicalization/merge into the `works` table."""

    title: str
    abstract: Optional[str] = None
    authors: list[str] = Field(default_factory=list)
    source_type: Optional[str] = None
    year: Optional[int] = None
    published_date: Optional[str] = None
    language: Optional[str] = None
    venue: Optional[str] = None
    doi: Optional[str] = None
    identifiers: list[CandidateIdentifier] = Field(default_factory=list)
    urls: list[CandidateUrl] = Field(default_factory=list)
    is_open_access: Optional[bool] = None
    citation_count: Optional[int] = None
    reference_count: Optional[int] = None
    provider: str = ""
    provider_native_id: Optional[str] = None
    raw: Optional[dict] = None

    def identifier(self, scheme: str) -> Optional[str]:
        for ident in self.identifiers:
            if ident.scheme == scheme:
                return ident.value
        return None


class SearchPage(BaseModel):
    """One page of results from a provider search/references/citations call."""

    items: list[CandidateWork] = Field(default_factory=list)
    next_cursor: Optional[str] = None
    total_estimate: Optional[int] = None
    has_more: bool = False
