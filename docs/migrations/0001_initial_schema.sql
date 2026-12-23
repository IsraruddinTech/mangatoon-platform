-- MangaToon initial core schema migration (0001)
-- Mirrors src/db/schema.ts for fresh / empty Neon PostgreSQL databases.
-- Safe, transactional, and idempotent:
--   - NO DROP TABLE
--   - NO TRUNCATE
--   - NO DELETE
--   - Uses CREATE TABLE/INDEX IF NOT EXISTS so existing databases are never overwritten.

BEGIN;

-- Migration tracking table
CREATE TABLE IF NOT EXISTS schema_migrations (
  id text PRIMARY KEY,
  description text NOT NULL,
  applied_at timestamp NOT NULL DEFAULT now()
);

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  uid text UNIQUE,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text,
  role text NOT NULL DEFAULT 'USER',
  avatar_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_role_idx ON users(role);
CREATE INDEX IF NOT EXISTS users_created_at_idx ON users(created_at);

-- 2. Genres
CREATE TABLE IF NOT EXISTS genres (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  description text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS genres_name_idx ON genres(name);

-- 3. Mangas
CREATE TABLE IF NOT EXISTS mangas (
  id serial PRIMARY KEY,
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  alternative_title text,
  synopsis text,
  type text NOT NULL,
  country_of_origin text,
  author text,
  artist text,
  status text NOT NULL DEFAULT 'Ongoing',
  publication_year integer,
  cover_url text,
  cover_source_url text,
  banner_url text,
  rating real NOT NULL DEFAULT 4.5,
  views_count integer NOT NULL DEFAULT 0,
  is_featured boolean NOT NULL DEFAULT false,
  is_recommended boolean NOT NULL DEFAULT false,
  is_demo boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT true,
  source_provider text,
  external_id text,
  source_url text,
  official_url text,
  attribution text,
  import_status text NOT NULL DEFAULT 'APPROVED',
  manual_override_fields text,
  last_synced_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mangas_source_external_uidx ON mangas(source_provider, external_id);
CREATE INDEX IF NOT EXISTS mangas_type_idx ON mangas(type);
CREATE INDEX IF NOT EXISTS mangas_status_idx ON mangas(status);
CREATE INDEX IF NOT EXISTS mangas_views_idx ON mangas(views_count);
CREATE INDEX IF NOT EXISTS mangas_updated_at_idx ON mangas(updated_at);
CREATE INDEX IF NOT EXISTS mangas_is_demo_idx ON mangas(is_demo);
CREATE INDEX IF NOT EXISTS mangas_is_published_idx ON mangas(is_published);
CREATE INDEX IF NOT EXISTS mangas_import_status_idx ON mangas(import_status);
CREATE INDEX IF NOT EXISTS mangas_public_country_idx ON mangas(is_published, import_status, country_of_origin);
CREATE INDEX IF NOT EXISTS mangas_publication_year_idx ON mangas(publication_year);

-- 4. Manga <-> Genres join table
CREATE TABLE IF NOT EXISTS manga_genres (
  manga_id integer NOT NULL REFERENCES mangas(id) ON DELETE CASCADE,
  genre_id integer NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
  PRIMARY KEY (manga_id, genre_id)
);
CREATE INDEX IF NOT EXISTS manga_genres_genre_idx ON manga_genres(genre_id);

-- 5. Chapters
CREATE TABLE IF NOT EXISTS chapters (
  id serial PRIMARY KEY,
  manga_id integer NOT NULL REFERENCES mangas(id) ON DELETE CASCADE,
  chapter_number real NOT NULL,
  volume text,
  title text NOT NULL,
  published_at timestamp NOT NULL DEFAULT now(),
  views_count integer NOT NULL DEFAULT 0,
  source_provider text,
  external_id text,
  external_url text,
  scanlation_group text,
  read_mode text NOT NULL DEFAULT 'reader',
  attribution text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS chapters_manga_number_uidx ON chapters(manga_id, chapter_number);
CREATE INDEX IF NOT EXISTS chapters_manga_idx ON chapters(manga_id);
CREATE INDEX IF NOT EXISTS chapters_published_idx ON chapters(published_at);
CREATE INDEX IF NOT EXISTS chapters_source_external_idx ON chapters(source_provider, external_id);

-- 6. Chapter pages
CREATE TABLE IF NOT EXISTS chapter_pages (
  id serial PRIMARY KEY,
  chapter_id integer NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  page_number integer NOT NULL,
  image_url text NOT NULL,
  caption text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS chapter_pages_chapter_num_uidx ON chapter_pages(chapter_id, page_number);
CREATE INDEX IF NOT EXISTS chapter_pages_chapter_idx ON chapter_pages(chapter_id);

-- 7. Bookmarks
CREATE TABLE IF NOT EXISTS bookmarks (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  manga_id integer NOT NULL REFERENCES mangas(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_manga_uidx ON bookmarks(user_id, manga_id);
CREATE INDEX IF NOT EXISTS bookmarks_user_idx ON bookmarks(user_id);
CREATE INDEX IF NOT EXISTS bookmarks_manga_idx ON bookmarks(manga_id);

-- 8. Activity logs
CREATE TABLE IF NOT EXISTS activity_logs (
  id serial PRIMARY KEY,
  actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_name text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_logs_created_idx ON activity_logs(created_at);

-- Record migration idempotently
INSERT INTO schema_migrations (id, description)
VALUES ('0001_initial_schema', 'Create initial core tables (users, genres, mangas, manga_genres, chapters, chapter_pages, bookmarks, activity_logs)')
ON CONFLICT (id) DO NOTHING;

COMMIT;
