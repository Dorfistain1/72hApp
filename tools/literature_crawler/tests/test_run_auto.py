"""`litcrawl auto`: alternates discovery and scoring passes until both are
genuinely exhausted. These tests fake out scheduler.run / run_score_pass
entirely -- no real network, no real Ollama -- to exercise just the
cycling/stopping logic."""
import pytest

from litcrawler import scheduler
from litcrawler.config import Settings
from litcrawler.scheduler import RunOutcome


@pytest.mark.asyncio
async def test_auto_stops_as_soon_as_both_passes_report_exhausted(conn, monkeypatch):
    calls = {"run": 0, "score": 0}

    async def fake_run(settings, conn, max_minutes=None, headed=False, shutdown=None):
        calls["run"] += 1
        return RunOutcome(processed=0, exhausted=True, interrupted=False)

    async def fake_score(settings, conn, max_minutes=None, shutdown=None):
        calls["score"] += 1
        return RunOutcome(processed=0, exhausted=True, interrupted=False)

    monkeypatch.setattr(scheduler, "run", fake_run)
    monkeypatch.setattr(scheduler, "run_score_pass", fake_score)

    await scheduler.run_auto(Settings(), conn, discovery_minutes=1, scoring_minutes=1)

    assert calls == {"run": 1, "score": 1}  # exactly one cycle, then stop


@pytest.mark.asyncio
async def test_auto_keeps_cycling_while_either_pass_still_has_work(conn, monkeypatch):
    calls = {"run": 0, "score": 0}

    async def fake_run(settings, conn, max_minutes=None, headed=False, shutdown=None):
        calls["run"] += 1
        # discovery finds work for the first 2 cycles, then dries up
        return RunOutcome(processed=5, exhausted=calls["run"] >= 3, interrupted=False)

    async def fake_score(settings, conn, max_minutes=None, shutdown=None):
        calls["score"] += 1
        return RunOutcome(processed=0, exhausted=True, interrupted=False)

    monkeypatch.setattr(scheduler, "run", fake_run)
    monkeypatch.setattr(scheduler, "run_score_pass", fake_score)

    await scheduler.run_auto(Settings(), conn, discovery_minutes=1, scoring_minutes=1)

    assert calls == {"run": 3, "score": 3}  # stops the cycle discovery first reports exhausted


@pytest.mark.asyncio
async def test_auto_stops_immediately_if_discovery_pass_gets_interrupted(conn, monkeypatch):
    calls = {"run": 0, "score": 0}

    async def fake_run(settings, conn, max_minutes=None, headed=False, shutdown=None):
        calls["run"] += 1
        shutdown.requested = True  # simulate Ctrl+C firing mid-pass
        return RunOutcome(processed=1, exhausted=False, interrupted=True)

    async def fake_score(settings, conn, max_minutes=None, shutdown=None):
        calls["score"] += 1
        return RunOutcome(processed=0, exhausted=True, interrupted=False)

    monkeypatch.setattr(scheduler, "run", fake_run)
    monkeypatch.setattr(scheduler, "run_score_pass", fake_score)

    await scheduler.run_auto(Settings(), conn, discovery_minutes=1, scoring_minutes=1)

    assert calls == {"run": 1, "score": 0}  # never even starts the scoring pass


@pytest.mark.asyncio
async def test_auto_respects_max_hours_before_starting_a_new_cycle(conn, monkeypatch):
    """Real wall-clock time barely advances between two instant fakes, so
    this drives scheduler.time.monotonic() with a deterministic fake clock
    instead of relying on an near-zero max_hours racing actual clock
    resolution (which is what made this flaky on the first attempt)."""
    calls = {"run": 0, "score": 0}
    fake_clock = {"t": 0.0}

    def fake_monotonic():
        return fake_clock["t"]

    async def fake_run(settings, conn, max_minutes=None, headed=False, shutdown=None):
        calls["run"] += 1
        fake_clock["t"] += 10_000  # jump well past any max_hours deadline
        return RunOutcome(processed=1, exhausted=False, interrupted=False)  # "always more to do"

    async def fake_score(settings, conn, max_minutes=None, shutdown=None):
        calls["score"] += 1
        return RunOutcome(processed=1, exhausted=False, interrupted=False)

    monkeypatch.setattr(scheduler.time, "monotonic", fake_monotonic)
    monkeypatch.setattr(scheduler, "run", fake_run)
    monkeypatch.setattr(scheduler, "run_score_pass", fake_score)

    await scheduler.run_auto(Settings(), conn, discovery_minutes=1, scoring_minutes=1, max_hours=1.0)

    assert calls == {"run": 1, "score": 1}  # deadline check before cycle 2 stops it
