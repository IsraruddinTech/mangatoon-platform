-- MangaToon Auth Refactor Migration (Non-Destructive & Idempotent)
-- Adds PostgreSQL-backed session storage and single-use password reset tokens.
-- Does NOT drop, truncate, or modify any existing users, mangas, chapters, or bookmarks.

BEGIN;

CREATE TABLE IF NOT EXISTS user_sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMP NOT NULL DEFAULT NOW(),
  user_agent TEXT,
  revoked_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS user_sessions_user_idx
  ON user_sessions (user_id);

CREATE INDEX IF NOT EXISTS user_sessions_expires_idx
  ON user_sessions (expires_at);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  used_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx
  ON password_reset_tokens (user_id);

CREATE INDEX IF NOT EXISTS password_reset_tokens_expires_idx
  ON password_reset_tokens (expires_at);

-- Keep users.uid nullable for backward compatibility with legacy databases.
ALTER TABLE users ALTER COLUMN uid DROP NOT NULL;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    INSERT INTO schema_migrations (id, description)
    VALUES (
      '0004_user_sessions_and_auth',
      'Add user_sessions and password_reset_tokens tables and keep users.uid nullable'
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

COMMIT;
