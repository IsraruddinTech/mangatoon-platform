export interface AuthUser {
  id: number;
  uid: string | null;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  isActive: boolean;
  createdAt: string;
}

export interface Genre {
  id: number;
  name: string;
  slug: string;
  description?: string | null;
  mangaCount?: number;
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

export interface AdminOverviewStats {
  totalMangas: number;
  totalUsers: number;
  totalGenres: number;
  totalChapters: number;
  totalPages: number;
  totalBookmarks: number;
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
