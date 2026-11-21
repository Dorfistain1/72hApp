"""Load and validate config.yaml into typed settings."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

import yaml
from pydantic import BaseModel, Field


class ProviderConfig(BaseModel):
    enabled: bool = False
    requests_per_second: float = 1.0
    api_key_env: Optional[str] = None
    mailto_env: Optional[str] = None
    base_url: Optional[str] = None
    headless: bool = True
    min_delay_seconds: float = 8.0
    max_delay_seconds: float = 15.0

    def api_key(self) -> Optional[str]:
        return os.environ.get(self.api_key_env) if self.api_key_env else None

    def mailto(self) -> Optional[str]:
        return os.environ.get(self.mailto_env) if self.mailto_env else None


class SearchConfig(BaseModel):
    languages: list[str] = Field(default_factory=lambda: ["en"])
    max_results_per_query_provider: int = 200


class SnowballConfig(BaseModel):
    enabled: bool = True
    max_depth: int = 2
    max_backward_per_paper: int = 100
    max_forward_per_paper: int = 100
    expand_only_if_priority_score_gte: float = 35.0
    max_total_new_nodes: int = 10000


class WorkersConfig(BaseModel):
    api: int = 4
    browser: int = 1


class BudgetConfig(BaseModel):
    max_total_works: int = 10000
    max_search_results_per_query_provider: int = 200
    max_snowball_depth: int = 2
    max_runtime_hours: Optional[float] = None


class ExportConfig(BaseModel):
    model_config = {"populate_by_name": True}

    jsonl: str = "data/exports/sources.jsonl"
    json_path: str = Field(default="data/exports/sources.json", alias="json")
    csv: str = "data/exports/sources.csv"


class RetryConfig(BaseModel):
    schedule_seconds: list[int] = Field(default_factory=lambda: [10, 30, 120, 600, 1800])


class DocumentsConfig(BaseModel):
    """Phase 5: fetch + extract text for the most promising works.

    Only ever fetches a URL the metadata itself already marked as a PDF/OA
    location (see document_fetch.py) -- never scrapes a paywalled landing
    page, per the plan's "no paywall circumvention" rule.
    """

    enabled: bool = True
    fetch_only_if_priority_score_gte: float = 60.0
    max_documents: int = 500
    max_file_size_mb: float = 25.0
    timeout_seconds: float = 30.0


class ProjectConfig(BaseModel):
    name: str = "Literature Discovery"
    timezone: str = "UTC"
    thesis_description: str = (
        "72hApp is an offline phone assistant for Czech citizens during a crisis such as a long "
        "blackout, the first 72 hours when the state cannot help each person. It answers only "
        "from short Knowledge Cards written by non-technical authors from official sources. We "
        "are collecting sources to write those cards from. A good source is official, current, "
        "applicable in Czechia, and gives steps an ordinary person can follow without "
        "electricity, internet or special equipment. Topics: water; food; heat and cooking "
        "without power; light and power; hygiene; first aid and CPR; medication and chronic "
        "illness; communication and warnings; documents, cash and evacuation bag; evacuation "
        "and shelter; children, elderly and disabled people; pets; CBRN and other hazards."
    )


class LlmScoringConfig(BaseModel):
    """Phase 6: local-LLM two-tier thesis-usefulness scoring.

    Backend-agnostic in principle (see llm_score.py's ScorerBackend protocol);
    only an Ollama backend is implemented so far, against whatever chat model
    is already pulled locally.

    Two tiers, deliberately not one merged score (see the "Two-tier LLM
    scoring" section of the README for the full rationale):

    - 'topic_fit' (tier 1) is mandatory -- it runs on every work meeting the
      priority thresholds below and is the only axis that sets
      works.llm_relevance_score, the primary sort key across all ~4.6k works.
    - 'research_value' (tier 2) is optional and only ever scored for the
      *current* top `tier2_top_n` works by topic_fit, via a separate manual
      pass (`litcrawl score --tier2`) -- never automatically, and never for
      the whole corpus (4 axes x thousands of works was the thing this
      design avoids).
    """

    enabled: bool = True
    backend: str = "ollama"
    base_url: str = "http://localhost:11434"
    model: str = "qwen3:14b"
    system_prompt_version: str = "v2"
    max_evidence_chars: int = 6000
    timeout_seconds: float = 120.0
    always_score_priority_gte: float = 60.0
    maybe_score_priority_gte: float = 35.0
    max_scored_works: int = 500
    tier2_top_n: int = 40


class Settings(BaseModel):
    project: ProjectConfig = Field(default_factory=ProjectConfig)
    db_path: str = "data/research.db"
    search: SearchConfig = Field(default_factory=SearchConfig)
    snowball: SnowballConfig = Field(default_factory=SnowballConfig)
    providers: dict[str, ProviderConfig] = Field(default_factory=dict)
    workers: WorkersConfig = Field(default_factory=WorkersConfig)
    budget: BudgetConfig = Field(default_factory=BudgetConfig)
    export: ExportConfig = Field(default_factory=ExportConfig)
    retry: RetryConfig = Field(default_factory=RetryConfig)
    documents: DocumentsConfig = Field(default_factory=DocumentsConfig)
    llm_scoring: LlmScoringConfig = Field(default_factory=LlmScoringConfig)

    config_dir: Path = Field(default_factory=Path.cwd, exclude=True)

    def resolve(self, rel_path: str) -> Path:
        p = Path(rel_path)
        return p if p.is_absolute() else self.config_dir / p

    def provider(self, name: str) -> ProviderConfig:
        return self.providers.get(name, ProviderConfig())


def load_settings(config_path: str | Path) -> Settings:
    path = Path(config_path)
    if not path.exists():
        raise FileNotFoundError(
            f"Config file not found: {path}. Copy config.example.yaml to config.yaml first."
        )
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    settings = Settings.model_validate(raw)
    settings.config_dir = path.resolve().parent
    return settings
