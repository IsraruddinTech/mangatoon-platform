import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    role: text('role').notNull().default('USER'), // 'USER' | 'ADMIN'
    avatarUrl: text('avatar_url'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('users_role_idx').on(table.role),
    index('users_created_at_idx').on(table.createdAt),
  ],
);

export const genres = pgTable(
  'genres',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull().unique(),
    slug: text('slug').notNull().unique(),
    description: text('description'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('genres_name_idx').on(table.name)],
);

export const mangas = pgTable(
  'mangas',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    alternativeTitle: text('alternative_title'),
    synopsis: text('synopsis'),
    type: text('type').notNull(), // 'Manga' | 'Manhwa' | 'Manhua'
    countryOfOrigin: text('country_of_origin'), // 'Japan' | 'South Korea' | 'China'
    author: text('author'),
    artist: text('artist'),
    status: text('status').notNull().default('Ongoing'), // 'Ongoing' | 'Completed' | 'Hiatus' | 'Cancelled'
    publicationYear: integer('publication_year'),
    coverUrl: text('cover_url'),
    coverSourceUrl: text('cover_source_url'),
    bannerUrl: text('banner_url'),
    rating: real('rating').notNull().default(4.5),
    viewsCount: integer('views_count').notNull().default(0),
    isFeatured: boolean('is_featured').notNull().default(false),
    isRecommended: boolean('is_recommended').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(false),
    isPublished: boolean('is_published').notNull().default(true),
    sourceProvider: text('source_provider'), // 'mangadex' | 'smithsonian_cc0' | 'demo_seed' | 'manual'
    externalId: text('external_id'),
    sourceUrl: text('source_url'),
    officialUrl: text('official_url'),
    attribution: text('attribution'),
    importStatus: text('import_status').notNull().default('APPROVED'), // 'APPROVED' | 'PENDING_REVIEW' | 'NEEDS_REVIEW' | 'REJECTED' | 'TAKEDOWN'
    manualOverrideFields: text('manual_override_fields'), // JSON string[] of admin-locked fields
    lastSyncedAt: timestamp('last_synced_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mangas_source_external_uidx').on(table.sourceProvider, table.externalId),
    index('mangas_type_idx').on(table.type),
    index('mangas_status_idx').on(table.status),
    index('mangas_views_idx').on(table.viewsCount),
    index('mangas_updated_at_idx').on(table.updatedAt),
    index('mangas_is_demo_idx').on(table.isDemo),
    index('mangas_is_published_idx').on(table.isPublished),
    index('mangas_import_status_idx').on(table.importStatus),
    index('mangas_public_country_idx').on(
      table.isPublished,
      table.importStatus,
      table.countryOfOrigin,
    ),
    index('mangas_publication_year_idx').on(table.publicationYear),
  ],
);

export const mangaGenres = pgTable(
  'manga_genres',
  {
    mangaId: integer('manga_id')
      .notNull()
      .references(() => mangas.id, { onDelete: 'cascade' }),
    genreId: integer('genre_id')
      .notNull()
      .references(() => genres.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.mangaId, table.genreId] }),
    index('manga_genres_genre_idx').on(table.genreId),
  ],
);

export const chapters = pgTable(
  'chapters',
  {
    id: serial('id').primaryKey(),
    mangaId: integer('manga_id')
      .notNull()
      .references(() => mangas.id, { onDelete: 'cascade' }),
    chapterNumber: real('chapter_number').notNull(),
    volume: text('volume'),
    title: text('title').notNull(),
    publishedAt: timestamp('published_at').defaultNow().notNull(),
    viewsCount: integer('views_count').notNull().default(0),
    sourceProvider: text('source_provider'), // 'mangadex' | 'smithsonian_cc0' | 'demo_seed' | 'manual'
    externalId: text('external_id'),
    externalUrl: text('external_url'),
    scanlationGroup: text('scanlation_group'),
    readMode: text('read_mode').notNull().default('reader'), // 'reader' | 'external'
    attribution: text('attribution'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('chapters_manga_number_uidx').on(table.mangaId, table.chapterNumber),
    index('chapters_manga_idx').on(table.mangaId),
    index('chapters_published_idx').on(table.publishedAt),
    index('chapters_source_external_idx').on(table.sourceProvider, table.externalId),
  ],
);

export const chapterPages = pgTable(
  'chapter_pages',
  {
    id: serial('id').primaryKey(),
    chapterId: integer('chapter_id')
      .notNull()
      .references(() => chapters.id, { onDelete: 'cascade' }),
    pageNumber: integer('page_number').notNull(),
    imageUrl: text('image_url').notNull(),
    caption: text('caption'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('chapter_pages_chapter_num_uidx').on(table.chapterId, table.pageNumber),
    index('chapter_pages_chapter_idx').on(table.chapterId),
  ],
);

export const bookmarks = pgTable(
  'bookmarks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mangaId: integer('manga_id')
      .notNull()
      .references(() => mangas.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bookmarks_user_manga_uidx').on(table.userId, table.mangaId),
    index('bookmarks_user_idx').on(table.userId),
    index('bookmarks_manga_idx').on(table.mangaId),
  ],
);

export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityName: text('entity_name').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('activity_logs_created_idx').on(table.createdAt)],
);

export const readingProgress = pgTable(
  'reading_progress',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mangaId: integer('manga_id')
      .notNull()
      .references(() => mangas.id, { onDelete: 'cascade' }),
    chapterId: integer('chapter_id')
      .notNull()
      .references(() => chapters.id, { onDelete: 'cascade' }),
    pageNumber: integer('page_number').notNull().default(1),
    scrollPercent: real('scroll_percent').notNull().default(0),
    lastReadAt: timestamp('last_read_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reading_progress_user_manga_uidx').on(table.userId, table.mangaId),
    index('reading_progress_user_last_idx').on(table.userId, table.lastReadAt),
  ],
);

export const readingHistory = pgTable(
  'reading_history',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mangaId: integer('manga_id')
      .notNull()
      .references(() => mangas.id, { onDelete: 'cascade' }),
    chapterId: integer('chapter_id')
      .notNull()
      .references(() => chapters.id, { onDelete: 'cascade' }),
    pageNumber: integer('page_number').notNull().default(1),
    lastReadAt: timestamp('last_read_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reading_history_user_chapter_uidx').on(table.userId, table.chapterId),
    index('reading_history_user_last_idx').on(table.userId, table.lastReadAt),
  ],
);

export const userGenrePreferences = pgTable(
  'user_genre_preferences',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    genreId: integer('genre_id')
      .notNull()
      .references(() => genres.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.genreId] }),
    index('user_genre_prefs_genre_idx').on(table.genreId),
  ],
);

export const mangaRatings = pgTable(
  'manga_ratings',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mangaId: integer('manga_id')
      .notNull()
      .references(() => mangas.id, { onDelete: 'cascade' }),
    score: integer('score').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('manga_ratings_user_manga_uidx').on(table.userId, table.mangaId),
    index('manga_ratings_manga_idx').on(table.mangaId),
  ],
);

export const mangaReviews = pgTable(
  'manga_reviews',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mangaId: integer('manga_id')
      .notNull()
      .references(() => mangas.id, { onDelete: 'cascade' }),
    rating: integer('rating'),
    content: text('content').notNull(),
    isHidden: boolean('is_hidden').notNull().default(false),
    moderationNote: text('moderation_note'),
    likesCount: integer('likes_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('manga_reviews_user_manga_uidx').on(table.userId, table.mangaId),
    index('manga_reviews_manga_idx').on(table.mangaId),
    index('manga_reviews_hidden_idx').on(table.isHidden),
  ],
);

export const reviewLikes = pgTable(
  'review_likes',
  {
    reviewId: integer('review_id')
      .notNull()
      .references(() => mangaReviews.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.reviewId, table.userId] }),
    index('review_likes_user_idx').on(table.userId),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull().default('SYSTEM'), // 'SYSTEM' | 'CHAPTER_UPDATE' | 'BOOKMARK_UPDATE' | 'REVIEW_MODERATION'
    title: text('title').notNull(),
    message: text('message').notNull(),
    linkUrl: text('link_url'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('notifications_user_read_idx').on(table.userId, table.isRead),
    index('notifications_user_created_idx').on(table.userId, table.createdAt),
  ],
);

export const contentImportLogs = pgTable(
  'content_import_logs',
  {
    id: serial('id').primaryKey(),
    actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    sourceProvider: text('source_provider').notNull(),
    externalId: text('external_id'),
    title: text('title'),
    status: text('status').notNull(),
    message: text('message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('content_import_logs_created_idx').on(table.createdAt)],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    lastUsedAt: timestamp('last_used_at').defaultNow().notNull(),
    userAgent: text('user_agent'),
    revokedAt: timestamp('revoked_at'),
  },
  (table) => [
    index('user_sessions_user_idx').on(table.userId),
    index('user_sessions_expires_idx').on(table.expiresAt),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('password_reset_tokens_user_idx').on(table.userId),
    index('password_reset_tokens_expires_idx').on(table.expiresAt),
  ],
);

// Drizzle Relations
export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(userSessions),
  passwordResetTokens: many(passwordResetTokens),
  bookmarks: many(bookmarks),
  activityLogs: many(activityLogs),
  readingProgress: many(readingProgress),
  readingHistory: many(readingHistory),
  genrePreferences: many(userGenrePreferences),
  ratings: many(mangaRatings),
  reviews: many(mangaReviews),
  notifications: many(notifications),
}));

export const userSessionsRelations = relations(userSessions, ({ one }) => ({
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id],
  }),
}));

export const passwordResetTokensRelations = relations(passwordResetTokens, ({ one }) => ({
  user: one(users, {
    fields: [passwordResetTokens.userId],
    references: [users.id],
  }),
}));

export const genresRelations = relations(genres, ({ many }) => ({
  mangaGenres: many(mangaGenres),
  userPreferences: many(userGenrePreferences),
}));

export const mangasRelations = relations(mangas, ({ many }) => ({
  mangaGenres: many(mangaGenres),
  chapters: many(chapters),
  bookmarks: many(bookmarks),
  readingProgress: many(readingProgress),
  readingHistory: many(readingHistory),
  ratings: many(mangaRatings),
  reviews: many(mangaReviews),
}));

export const mangaGenresRelations = relations(mangaGenres, ({ one }) => ({
  manga: one(mangas, {
    fields: [mangaGenres.mangaId],
    references: [mangas.id],
  }),
  genre: one(genres, {
    fields: [mangaGenres.genreId],
    references: [genres.id],
  }),
}));

export const chaptersRelations = relations(chapters, ({ one, many }) => ({
  manga: one(mangas, {
    fields: [chapters.mangaId],
    references: [mangas.id],
  }),
  pages: many(chapterPages),
}));

export const chapterPagesRelations = relations(chapterPages, ({ one }) => ({
  chapter: one(chapters, {
    fields: [chapterPages.chapterId],
    references: [chapters.id],
  }),
}));

export const bookmarksRelations = relations(bookmarks, ({ one }) => ({
  user: one(users, {
    fields: [bookmarks.userId],
    references: [users.id],
  }),
  manga: one(mangas, {
    fields: [bookmarks.mangaId],
    references: [mangas.id],
  }),
}));
