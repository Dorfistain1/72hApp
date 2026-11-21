"""Regression tests for the "ensure_crawl_job is idempotent" family of bugs:
counting loop iterations over an idempotent insert-if-missing call reports
misleading numbers, since most of those calls just find an existing row and
do nothing. `litcrawl enrich --refresh` had this (silently no-op'd on
already-completed jobs); `litcrawl score --rescan` had the inverse shape --
it *did* the right thing but *reported* the same "N eligible" count every
run regardless of how much was actually new, caught live: a user re-ran
--rescan after 2 hours and 152 real scores landed and got the identical
"Queued 548" message both times."""
from litcrawler import db
from litcrawler.dedupe import upsert_work
from litcrawler.models import CandidateWork


def test_reset_crawl_jobs_to_pending_requeues_completed_jobs(conn):
    work_id, _ = upsert_work(conn, CandidateWork(title="Some Paper", provider="test"))
    job_id = db.ensure_crawl_job(conn, work_id, "enrich", None, priority=80)
    db.complete_crawl_job(conn, job_id)
    assert conn.execute("SELECT state FROM crawl_jobs WHERE id=?", (job_id,)).fetchone()["state"] == "completed"

    # ensure_crawl_job alone must NOT resurrect a completed job (it's an
    # idempotent insert-if-missing, used by the normal discovery path)
    db.ensure_crawl_job(conn, work_id, "enrich", None, priority=80)
    assert conn.execute("SELECT state FROM crawl_jobs WHERE id=?", (job_id,)).fetchone()["state"] == "completed"

    n = db.reset_crawl_jobs_to_pending(conn, "enrich")
    assert n == 1
    assert conn.execute("SELECT state FROM crawl_jobs WHERE id=?", (job_id,)).fetchone()["state"] == "pending"


def test_reset_crawl_jobs_to_pending_does_not_disturb_running_jobs(conn):
    work_id, _ = upsert_work(conn, CandidateWork(title="Another Paper", provider="test"))
    db.ensure_crawl_job(conn, work_id, "enrich", None, priority=80)
    claimed = db.claim_crawl_job(conn, ["enrich"])
    assert claimed is not None

    n = db.reset_crawl_jobs_to_pending(conn, "enrich")
    assert n == 0
    row = conn.execute("SELECT state FROM crawl_jobs WHERE id=?", (claimed["id"],)).fetchone()
    assert row["state"] == "running"


def test_reset_crawl_jobs_to_pending_only_touches_matching_job_type(conn):
    work_id, _ = upsert_work(conn, CandidateWork(title="Third Paper", provider="test"))
    enrich_job = db.ensure_crawl_job(conn, work_id, "enrich", None, priority=80)
    fetch_job = db.ensure_crawl_job(conn, work_id, "fetch_document", None, priority=10)
    db.complete_crawl_job(conn, enrich_job)
    db.complete_crawl_job(conn, fetch_job)

    db.reset_crawl_jobs_to_pending(conn, "enrich")

    assert conn.execute("SELECT state FROM crawl_jobs WHERE id=?", (enrich_job,)).fetchone()["state"] == "pending"
    assert conn.execute("SELECT state FROM crawl_jobs WHERE id=?", (fetch_job,)).fetchone()["state"] == "completed"


def _rescan(conn):
    return db.queue_score_rescan(
        conn,
        model_name="qwen3:14b",
        system_prompt_version="v2",
        always_score_priority_gte=60,
        maybe_score_priority_gte=35,
        max_scored_works=500,
    )


def test_queue_score_rescan_reports_zero_new_on_second_call_with_no_progress(conn):
    for i in range(5):
        work_id, _ = upsert_work(conn, CandidateWork(title=f"Eligible Paper {i}", provider="test"))
        conn.execute("UPDATE works SET crawl_priority_score=70 WHERE id=?", (work_id,))

    first = _rescan(conn)
    assert first.new_jobs_queued == 5
    assert first.eligible_total == 5

    # nothing was actually scored between calls (this is exactly what the
    # user's "run --rescan, wait 2 hours, run --rescan again" did) -- the
    # eligible count staying at 5 is correct, but new_jobs_queued must now
    # be 0, not another 5.
    second = _rescan(conn)
    assert second.new_jobs_queued == 0
    assert second.eligible_total == 5


def test_queue_score_rescan_counts_only_genuinely_new_jobs_after_partial_progress(conn):
    work_ids = []
    for i in range(5):
        work_id, _ = upsert_work(conn, CandidateWork(title=f"Partial Paper {i}", provider="test"))
        conn.execute("UPDATE works SET crawl_priority_score=70 WHERE id=?", (work_id,))
        work_ids.append(work_id)

    first = _rescan(conn)
    assert first.new_jobs_queued == 5

    # simulate 2 of the 5 having actually been scored since
    for wid in work_ids[:2]:
        db.insert_llm_score(
            conn, work_id=wid, model_name="qwen3:14b", system_prompt_version="v2",
            inference_params_json="{}", scoring_input_hash="x", score=60,
            subscores_json="{}", classification="relevant", raw_output_json="{}", axis="topic_fit",
        )
    # and add one brand-new eligible work that showed up since the last rescan
    new_work_id, _ = upsert_work(conn, CandidateWork(title="Freshly Discovered Paper", provider="test"))
    conn.execute("UPDATE works SET crawl_priority_score=70 WHERE id=?", (new_work_id,))

    second = _rescan(conn)
    assert second.eligible_total == 6  # the 5 original + the new one
    assert second.already_scored == 2
    assert second.new_jobs_queued == 1  # only the newly-discovered work got a genuinely new job
