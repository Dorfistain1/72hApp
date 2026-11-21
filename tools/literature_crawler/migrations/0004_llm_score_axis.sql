-- Two-tier LLM scoring: tier1 'topic_fit' (mandatory, runs on every
-- eligible work, drives the primary sort) vs tier2 'research_value'
-- (optional, only ever run on the current top-N by topic_fit -- see
-- llm_score.py / cli.py `score --tier2`). Old single-score rows predate
-- this split and are exactly what topic_fit replaced, so they backfill
-- correctly as 'topic_fit'.
ALTER TABLE llm_scores ADD COLUMN axis TEXT NOT NULL DEFAULT 'topic_fit';
CREATE INDEX idx_llm_scores_axis ON llm_scores(work_id, axis);
