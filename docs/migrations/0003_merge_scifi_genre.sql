-- Safe, idempotent migration: Merge duplicate genre "Sci-Fi" (sci-fi) into canonical "Science Fiction" (science-fiction)
-- Does NOT drop tables, reset data, or break foreign keys.
-- Preserves all manga_genres and user_genre_preferences links using ON CONFLICT DO NOTHING.

BEGIN;

DO $$
DECLARE
  v_source_id INTEGER;
  v_target_id INTEGER;
  v_remaining_manga_refs INTEGER;
  v_remaining_pref_refs INTEGER;
BEGIN
  SELECT id INTO v_source_id FROM genres WHERE slug = 'sci-fi' LIMIT 1;
  SELECT id INTO v_target_id FROM genres WHERE slug = 'science-fiction' LIMIT 1;

  -- Case 1: Only "sci-fi" exists — rename it cleanly to canonical "Science Fiction"
  IF v_source_id IS NOT NULL AND v_target_id IS NULL THEN
    UPDATE genres
    SET name = 'Science Fiction',
        slug = 'science-fiction',
        updated_at = NOW()
    WHERE id = v_source_id;
    RAISE NOTICE 'Renamed genre id=% from sci-fi to science-fiction.', v_source_id;
    RETURN;
  END IF;

  -- Case 2: Both "sci-fi" and "science-fiction" exist — safely merge relations first
  IF v_source_id IS NOT NULL AND v_target_id IS NOT NULL AND v_source_id <> v_target_id THEN
    -- Move manga_genres without creating duplicates
    INSERT INTO manga_genres (manga_id, genre_id)
    SELECT manga_id, v_target_id
    FROM manga_genres
    WHERE genre_id = v_source_id
    ON CONFLICT (manga_id, genre_id) DO NOTHING;

    DELETE FROM manga_genres WHERE genre_id = v_source_id;

    -- Move user_genre_preferences without creating duplicates
    INSERT INTO user_genre_preferences (user_id, genre_id, created_at)
    SELECT user_id, v_target_id, created_at
    FROM user_genre_preferences
    WHERE genre_id = v_source_id
    ON CONFLICT (user_id, genre_id) DO NOTHING;

    DELETE FROM user_genre_preferences WHERE genre_id = v_source_id;

    -- Verify zero remaining references before deleting duplicate row
    SELECT COUNT(*) INTO v_remaining_manga_refs FROM manga_genres WHERE genre_id = v_source_id;
    SELECT COUNT(*) INTO v_remaining_pref_refs FROM user_genre_preferences WHERE genre_id = v_source_id;

    IF v_remaining_manga_refs = 0 AND v_remaining_pref_refs = 0 THEN
      DELETE FROM genres WHERE id = v_source_id;
      RAISE NOTICE 'Merged sci-fi (id=%) into science-fiction (id=%) and removed duplicate row.', v_source_id, v_target_id;
    ELSE
      RAISE EXCEPTION 'Aborting delete: remaining references found (manga_genres=%, user_genre_preferences=%)',
        v_remaining_manga_refs, v_remaining_pref_refs;
    END IF;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    INSERT INTO schema_migrations (id, description)
    VALUES (
      '0003_merge_scifi_genre',
      'Merge duplicate sci-fi genre into canonical science-fiction without data loss'
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

COMMIT;
