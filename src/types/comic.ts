export interface AuthUser {
  id: number;
  uid: string | null;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  avatarUrl?: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface Genre {
  id: number;
  name: string;
  slug: string;
  description?: string | null;
  mangaCount?: number;
  featuredCoverUrl?: string | null;
  featuredTitle?: string | null;
}

export interface ChapterSummary {
  id: number;
  mangaId?: number;
  chapterNumber: number;
  volume?: string | null;
  title: string;
  publishedAt: string;
  viewsCount?: number;
  pageCount?: number;
  sourceProvider?: string | null;
  externalId?: string | null;
  externalUrl?: string | null;
  scanlationGroup?: string | null;
  readMode?: 'reader' | 'external';
  attribution?: string | null;
}

export type ComicImportStatus =
  | 'APPROVED'
  | 'PENDING_REVIEW'
  | 'NEEDS_REVIEW'
  | 'REJECTED'
  | 'TAKEDOWN';

export interface Comic {
  id: number;
  title: string;
  slug: string;
  alternativeTitle?: string | null;
  synopsis: string | null;
  type: 'Manga' | 'Manhwa' | 'Manhua';
  countryOfOrigin?: string | null;
  author: string | null;
  artist?: string | null;
  status: 'Ongoing' | 'Completed' | 'Hiatus' | 'Cancelled';
  publicationYear?: number | null;
  coverUrl: string | null;
  coverSourceUrl?: string | null;
  coverAttribution?: string | null;
  bannerUrl?: string | null;
  rating: number;
  viewsCount: number;
  isFeatured: boolean;
  isRecommended: boolean;
  isDemo?: boolean;
  isPublished?: boolean;
  sourceProvider?: string | null;
  externalId?: string | null;
  sourceUrl?: string | null;
  officialUrl?: string | null;
  attribution?: string | null;
  importStatus?: ComicImportStatus;
  manualOverrideFields?: string | null;
  lastSyncedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  genres: Genre[];
  latestChapter?: ChapterSummary | null;
  chapterCount?: number;
  recommendationReason?: string;
}

export interface ChapterPage {
  id: number;
  chapterId: number;
  pageNumber: number;
  imageUrl: string;
  caption?: string | null;
  createdAt?: string;
}

export interface BookmarkItem {
  bookmarkId: number;
  bookmarkedAt: string;
  manga: Comic;
}

export interface ReadingProgressItem {
  id: number;
  mangaId: number;
  chapterId: number;
  pageNumber: number;
  scrollPercent: number;
  lastReadAt: string;
  manga: Comic;
  chapter: ChapterSummary;
}

export interface ReadingHistoryItem {
  id: number;
  mangaId: number;
  chapterId: number;
  pageNumber: number;
  lastReadAt: string;
  manga: Comic;
  chapter: ChapterSummary;
}

export interface RatingDistribution {
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
}

export interface CommunityRatingSummary {
  average: number | null;
  count: number;
  distribution: RatingDistribution;
  userScore: number | null;
}

export interface ComicReviewItem {
  id: number;
  userId: number;
  userName: string;
  userAvatarUrl?: string | null;
  mangaId: number;
  mangaTitle?: string;
  mangaSlug?: string;
  rating: number | null;
  content: string;
  isHidden: boolean;
  moderationNote?: string | null;
  likesCount: number;
  likedByMe?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: number;
  type: 'SYSTEM' | 'CHAPTER_UPDATE' | 'BOOKMARK_UPDATE' | 'REVIEW_MODERATION';
  title: string;
  message: string;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface UserReadingStats {
  totalBookmarks: number;
  totalChaptersRead: number;
  totalComicsRead: number;
  topGenres: Array<{ id: number; name: string; slug: string; count: number }>;
  recentActivityCount: number;
}

export interface AdminOverviewStats {
  totalMangas: number;
  totalManga?: number;
  totalManhwa?: number;
  totalManhua?: number;
  totalUsers: number;
  totalGenres: number;
  totalChapters: number;
  totalPages: number;
  totalBookmarks: number;
  totalReviews?: number;
}

export interface AdminQualityItem {
  id: number;
  title: string;
  slug: string;
  type: string;
  isPublished: boolean;
  importStatus: string;
  sourceProvider: string | null;
  issues: string[];
  coverUrl: string | null;
  chapterCount: number;
}

export interface ContentImportLog {
  id: number;
  actorName: string;
  sourceProvider: string;
  externalId: string | null;
  title: string | null;
  status: string;
  message: string | null;
  createdAt: string;
}

export interface ActivityLog {
  id: number;
  actorId: number | null;
  actorName: string;
  action: string;
  entityType: string;
  entityName: string;
  createdAt: string;
}

export interface AdminUserItem {
  id: number;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  isActive: boolean;
  createdAt: string;
  bookmarkCount: number;
}
