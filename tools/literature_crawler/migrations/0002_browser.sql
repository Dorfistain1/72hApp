-- Phase 4: browser adapters. Persistent provider-level cooldowns so a
-- CAPTCHA/challenge detection survives process restarts (plan 4.2/11).

CREATE TABLE provider_cooldowns (
    provider     TEXT PRIMARY KEY,
    blocked_until TEXT NOT NULL,
    reason        TEXT,
    updated_at    TEXT NOT NULL
);
