-- MangaToon backward-compatible platform enhancements migration (0002)
-- Safe additive DDL only:
--   - NO DROP TABLE
--   - NO TRUNCATE
--   - NO DELETE
--   - NO destructive column type changes
-- All statements are transactional and idempotent on PostgreSQL.

BEGIN;

-- Migration tracking table (idempotent)
CREATE TABLE IF NOT EXISTS schema_migrations (
  id text PRIMARY KEY,
  description text NOT NULL,
  applied_at timestamp NOT NULL DEFAULT now()
);

-- 1. Extend existing users table with optional avatar URL
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text;

-- 2. Reading progress (per user & manga)
CREATE TABLE IF NOT EXISTS reading_progress (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  manga_id integer NOT NULL REFERENCES mangas(id) ON DELETE CASCADE,
  chapter_id integer NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  page_number integer NOT NULL DEFAULT 1 CHECK (page_number >= 1),
  scroll_percent real NOT NULL DEFAULT 0 CHECK (scroll_percent >= 0 AND scroll_percent <= 100),
  last_read_at timestamp NOT NULL DEFAULT now(),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS reading_progress_user_manga_uidx ON reading_progress(user_id, manga_id);
CREATE INDEX IF NOT EXISTS reading_progress_user_last_idx ON reading_progress(user_id, last_read_at);

-- 3. Reading history (per user & chapter)
CREATE TABLE IF NOT EXISTS reading_history (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  manga_id integer NOT NULL REFERENCES mangas(id) ON DELETE CASCADE,
  chapter_id integer NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  page_number integer NOT NULL DEFAULT 1 CHECK (page_number >= 1),
  last_read_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS reading_history_user_chapter_uidx ON reading_history(user_id, chapter_id);
CREATE INDEX IF NOT EXISTS reading_history_user_last_idx ON reading_history(user_id, last_read_at);

-- 4. User genre preferences (many-to-many)
CREATE TABLE IF NOT EXISTS user_genre_preferences (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  genre_id integer NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, genre_id)
);
CREATE INDEX IF NOT EXISTS user_genre_prefs_genre_idx ON user_genre_preferences(genre_id);

-- 5. Community manga ratings (1..5 integer, one per user per manga)
CREATE TABLE IF NOT EXISTS manga_ratings (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  manga_id integer NOT NULL REFERENCES mangas(id) ON DELETE CASCADE,
  score integer NOT NULL CHECK (score >= 1 AND score <= 5),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS manga_ratings_user_manga_uidx ON manga_ratings(user_id, manga_id);
CREATE INDEX IF NOT EXISTS manga_ratings_manga_idx ON manga_ratings(manga_id);

-- 6. Community manga reviews (one per user per manga, moderatable)
CREATE TABLE IF NOT EXISTS manga_reviews (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  manga_id integer NOT NULL REFERENCES mangas(id) ON DELETE CASCADE,
  rating integer CHECK (rating >= 1 AND rating <= 5),
  content text NOT NULL,
  is_hidden boolean NOT NULL DEFAULT false,
  moderation_note text,
  likes_count integer NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS manga_reviews_user_manga_uidx ON manga_reviews(user_id, manga_id);
CREATE INDEX IF NOT EXISTS manga_reviews_manga_idx ON manga_reviews(manga_id);
CREATE INDEX IF NOT EXISTS manga_reviews_hidden_idx ON manga_reviews(is_hidden);

-- 7. Review likes (composite PK prevents duplicate likes)
CREATE TABLE IF NOT EXISTS review_likes (
  review_id integer NOT NULL REFERENCES manga_reviews(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, user_id)
);
CREATE INDEX IF NOT EXISTS review_likes_user_idx ON review_likes(user_id);

-- 8. In-app notifications
CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'SYSTEM' CHECK (type IN ('SYSTEM', 'CHAPTER_UPDATE', 'BOOKMARK_UPDATE', 'REVIEW_MODERATION')),
  title text NOT NULL,
  message text NOT NULL,
  link_url text,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_read_idx ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications(user_id, created_at);

-- 9. Content import audit logs
CREATE TABLE IF NOT EXISTS content_import_logs (
  id serial PRIMARY KEY,
  actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  source_provider text NOT NULL,
  external_id text,
  title text,
  status text NOT NULL,
  message text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS content_import_logs_created_idx ON content_import_logs(created_at);

-- 10. Performance indexes on existing mangas table for Explore facets & sitemap
CREATE INDEX IF NOT EXISTS mangas_public_country_idx ON mangas(is_published, import_status, country_of_origin);
CREATE INDEX IF NOT EXISTS mangas_publication_year_idx ON mangas(publication_year);

-- Record migration idempotently
INSERT INTO schema_migrations (id, description)
VALUES ('0002_platform_enhancements', 'Add avatar_url, reading progress/history, genre prefs, ratings/reviews/likes, notifications, import logs, and query indexes')
ON CONFLICT (id) DO NOTHING;

COMMIT;
