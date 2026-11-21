"""Regression test: `--max-minutes 0` must mean "stop immediately", not
"unlimited". `0` is falsy in Python, and `deadline = ... if max_minutes else
None` silently treated 0 the same as not passing the flag at all -- caught
live when a `--max-minutes 0` smoke-test command kept running a real,
unbounded scoring pass instead of stopping right away. Fixed to `is not
None`; these pin the fix at the real deadline-check level (no mocking of
run()/run_score_pass()/run_auto() themselves, unlike test_run_auto.py)."""
import pytest

from litcrawler import scheduler
from litcrawler.config import Settings


@pytest.mark.asyncio
async def test_run_score_pass_with_max_minutes_zero_stops_immediately(conn):
    outcome = await scheduler.run_score_pass(Settings(), conn, max_minutes=0)
    assert outcome.processed == 0
    assert outcome.exhausted is False  # stopped on the deadline, not because work ran out


@pytest.mark.asyncio
async def test_run_with_max_minutes_zero_stops_immediately(conn):
    settings = Settings()
    settings.providers = {}  # no providers enabled -- claim would return nothing anyway, isolates the deadline check
    outcome = await scheduler.run(settings, conn, max_minutes=0)
    assert outcome.processed == 0
