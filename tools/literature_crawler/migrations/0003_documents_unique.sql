-- Phase 5: one document row per work (ensure_document in db.py relies on this).
CREATE UNIQUE INDEX idx_documents_work_unique ON documents(work_id);
