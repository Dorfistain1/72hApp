-- Different topic_fit rubric versions have different point totals (v1: 100,
-- v2: 80) but works.llm_relevance_score (the primary sort/rank key used
-- everywhere -- web viewer sort, tier2 selection, exports) compared raw
-- scores directly across versions, e.g. a v1 73 (73/100) sorted as if
-- equal to a v2 73 (73/80 = 91.25%). normalized_score puts every row on a
-- common 0-100 scale for comparison while `score` keeps the original
-- rubric-scale value for audit. See db.py's backfill_normalized_scores for
-- the one-time correction of already-stored rows and works.llm_relevance_score.
ALTER TABLE llm_scores ADD COLUMN normalized_score REAL;
