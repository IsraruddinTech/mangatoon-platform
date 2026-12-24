import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  CloudDownload,
  ExternalLink,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CoverImage } from '../CoverImage';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import type { Comic, ComicImportStatus, Genre } from '../../types/comic';

interface MangaFormState {
  title: string;
  alternativeTitle: string;
  synopsis: string;
  type: 'Manga' | 'Manhwa' | 'Manhua';
  countryOfOrigin: string;
  author: string;
  artist: string;
  status: 'Ongoing' | 'Completed' | 'Hiatus' | 'Cancelled';
  publicationYear: string;
  coverUrl: string;
  coverSourceUrl: string;
  bannerUrl: string;
  sourceUrl: string;
  officialUrl: string;
  attribution: string;
  rating: string;
  isFeatured: boolean;
  isRecommended: boolean;
  isPublished: boolean;
  importStatus: ComicImportStatus;
  genreIds: number[];
}

interface MangaDexSearchCandidate {
  title: string;
  alternativeTitle: string | null;
  type: 'Manga' | 'Manhwa' | 'Manhua';
  countryOfOrigin: string | null;
  author: string | null;
  status: string;
  publicationYear: number | null;
  coverUrl: string | null;
  externalId: string;
  sourceUrl: string;
}

const EMPTY_FORM: MangaFormState = {
  title: '',
  alternativeTitle: '',
  synopsis: '',
  type: 'Manga',
  countryOfOrigin: '',
  author: '',
  artist: '',
  status: 'Ongoing',
  publicationYear: '',
  coverUrl: '',
  coverSourceUrl: '',
  bannerUrl: '',
  sourceUrl: '',
  officialUrl: '',
  attribution: '',
  rating: '4.5',
  isFeatured: false,
  isRecommended: false,
  isPublished: true,
  importStatus: 'APPROVED',
  genreIds: [],
};

type FilterTab = 'all' | 'real' | 'review' | 'demo';

export function AdminMangas() {
  const { showToast } = useToast();
  const [mangas, setMangas] = useState<Comic[]>([]);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<MangaFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [busyId, setBusyId] = useState<number | null>(null);
  const [batchImporting, setBatchImporting] = useState(false);
  const [togglingDemo, setTogglingDemo] = useState(false);

  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [mdQuery, setMdQuery] = useState('');
  const [mdSearching, setMdSearching] = useState(false);
  const [mdResults, setMdResults] = useState<MangaDexSearchCandidate[]>([]);
  const [importingExternalId, setImportingExternalId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, gRes] = await Promise.all([
        apiRequest<{ items: Comic[] }>('/api/admin/mangas'),
        apiRequest<{ items: Genre[] }>('/api/admin/genres'),
      ]);
      setMangas(mRes.items);
      setGenres(gRes.items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat daftar komik.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const demoMangas = mangas.filter((m) => m.isDemo);
  const hasVisibleDemo = demoMangas.some((m) => m.isPublished);

  const filteredMangas = mangas.filter((m) => {
    if (filterTab === 'real') return !m.isDemo;
    if (filterTab === 'demo') return Boolean(m.isDemo);
    if (filterTab === 'review') return m.importStatus !== 'APPROVED' || !m.isPublished;
    return true;
  });

  const openCreateModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (comic: Comic) => {
    setEditingId(comic.id);
    setForm({
      title: comic.title,
      alternativeTitle: comic.alternativeTitle ?? '',
      synopsis: comic.synopsis ?? '',
      type: comic.type,
      countryOfOrigin: comic.countryOfOrigin ?? '',
      author: comic.author ?? '',
      artist: comic.artist ?? '',
      status: comic.status,
      publicationYear: comic.publicationYear ? String(comic.publicationYear) : '',
      coverUrl: comic.coverUrl ?? '',
      coverSourceUrl: comic.coverSourceUrl ?? '',
      bannerUrl: comic.bannerUrl ?? '',
      sourceUrl: comic.sourceUrl ?? '',
      officialUrl: comic.officialUrl ?? '',
      attribution: comic.attribution ?? '',
      rating: String(comic.rating),
      isFeatured: comic.isFeatured,
      isRecommended: comic.isRecommended,
      isPublished: comic.isPublished ?? true,
      importStatus: comic.importStatus ?? 'APPROVED',
      genreIds: comic.genres.map((g) => g.id),
    });
    setModalOpen(true);
  };

  const toggleGenre = (genreId: number) => {
    setForm((prev) => ({
      ...prev,
      genreIds: prev.genreIds.includes(genreId)
        ? prev.genreIds.filter((id) => id !== genreId)
        : [...prev.genreIds, genreId],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        publicationYear: form.publicationYear.trim()
          ? Number.parseInt(form.publicationYear, 10)
          : null,
        rating: Number.parseFloat(form.rating) || 4.5,
      };
      if (editingId) {
        await apiRequest(`/api/admin/mangas/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast(
          `Komik "${form.title}" diperbarui (field yang diubah dilindungi dari sinkronisasi otomatis).`,
          'success',
        );
      } else {
        await apiRequest('/api/admin/mangas', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(`Komik "${form.title}" berhasil ditambahkan.`, 'success');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan komik.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewAction = async (
    comic: Comic,
    importStatus: ComicImportStatus,
    isPublished: boolean,
  ) => {
    setBusyId(comic.id);
    try {
      await apiRequest(`/api/admin/mangas/${comic.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ importStatus, isPublished }),
      });
      showToast(
        isPublished
          ? `"${comic.title}" disetujui dan ditampilkan ke katalog publik.`
          : `"${comic.title}" disembunyikan (${importStatus}).`,
        'success',
      );
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status review.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncSingle = async (comic: Comic) => {
    setBusyId(comic.id);
    try {
      await apiRequest(`/api/admin/mangas/${comic.id}/sync`, { method: 'POST' });
      showToast(
        `Metadata "${comic.title}" disinkronkan dari sumber tanpa menimpa perubahan manual.`,
        'success',
      );
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyinkronkan metadata.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleTakedown = async (comic: Comic) => {
    setBusyId(comic.id);
    try {
      await apiRequest(`/api/admin/mangas/${comic.id}/takedown`, {
        method: 'POST',
        body: JSON.stringify({
          reason: 'Permintaan penghapusan konten hak cipta diproses oleh administrator.',
        }),
      });
      showToast(`Takedown diproses: "${comic.title}" disembunyikan dari publik.`, 'info');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memproses takedown.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleBatchSyncCatalog = async () => {
    setBatchImporting(true);
    try {
      const res = await apiRequest<{
        summary: { succeededCount: number; hiddenDemoCount: number };
      }>('/api/admin/import/catalog', {
        method: 'POST',
        body: JSON.stringify({ includePublicDomainShowcase: false, hideDemoAfterSuccess: false }),
      });
      showToast(
        `Sinkronisasi katalog selesai: ${res.summary.succeededCount}/18 judul MangaDex terverifikasi.`,
        'success',
      );
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyinkronkan katalog.', 'error');
    } finally {
      setBatchImporting(false);
    }
  };

  const handleToggleDemoVisibility = async () => {
    setTogglingDemo(true);
    try {
      const nextVisible = !hasVisibleDemo;
      const res = await apiRequest<{ affectedCount: number }>('/api/admin/demo/visibility', {
        method: 'PATCH',
        body: JSON.stringify({ visible: nextVisible }),
      });
      showToast(
        nextVisible
          ? `Rollback aktif: ${res.affectedCount} komik demo ditampilkan kembali.`
          : `${res.affectedCount} komik demo disembunyikan dari katalog publik.`,
        'info',
      );
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status demo.', 'error');
    } finally {
      setTogglingDemo(false);
    }
  };

  const handleSearchMangaDex = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mdQuery.trim().length < 2) return;
    setMdSearching(true);
    try {
      const res = await apiRequest<{ items: MangaDexSearchCandidate[] }>(
        `/api/admin/import/search-mangadex?q=${encodeURIComponent(mdQuery.trim())}`,
      );
      setMdResults(res.items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mencari di MangaDex.', 'error');
    } finally {
      setMdSearching(false);
    }
  };

  const handleImportCandidate = async (candidate: MangaDexSearchCandidate) => {
    setImportingExternalId(candidate.externalId);
    try {
      await apiRequest('/api/admin/import/mangadex', {
        method: 'POST',
        body: JSON.stringify({
          mangadexId: candidate.externalId,
          preferredEnglishTitle: candidate.title,
          publishImmediately: false,
        }),
      });
      showToast(
        `"${candidate.title}" berhasil diimpor (status: perlu review sebelum dipublikasikan).`,
        'success',
      );
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengimpor judul.', 'error');
    } finally {
      setImportingExternalId(null);
    }
  };

  const handleDelete = async (comic: Comic) => {
    try {
      await apiRequest(`/api/admin/mangas/${comic.id}`, { method: 'DELETE' });
      showToast(`Komik "${comic.title}" telah dihapus.`, 'info');
      setMangas((prev) => prev.filter((m) => m.id !== comic.id));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus komik.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Manajemen Komik &amp; Sumber Eksternal
          </h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Kelola katalog, verifikasi sumber MangaDex / CC0, sinkronisasi metadata aman, review,
            dan takedown konten.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={batchImporting}
            onClick={handleBatchSyncCatalog}
            className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#161924] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-[#1E2231] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${batchImporting ? 'animate-spin' : ''}`} />
            {batchImporting ? 'Menyinkronkan...' : 'Sinkronkan 18 Judul'}
          </button>

          <button
            type="button"
            onClick={() => setSearchModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#161924] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-[#1E2231] whitespace-nowrap"
          >
            <CloudDownload className="h-3.5 w-3.5" />
            Impor MangaDex
          </button>

          {demoMangas.length > 0 && (
            <button
              type="button"
              disabled={togglingDemo}
              onClick={handleToggleDemoVisibility}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#161924] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-[#1E2231] disabled:opacity-50 whitespace-nowrap"
            >
              {hasVisibleDemo ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {hasVisibleDemo ? 'Sembunyikan Demo' : 'Rollback Demo'}
            </button>
          )}

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tambah Komik
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] pb-3 text-xs">
        {(
          [
            { id: 'all', label: `Semua (${mangas.length})` },
            { id: 'real', label: `Katalog Nyata (${mangas.filter((m) => !m.isDemo).length})` },
            {
              id: 'review',
              label: `Review / Tersembunyi (${mangas.filter((m) => m.importStatus !== 'APPROVED' || !m.isPublished).length})`,
            },
            { id: 'demo', label: `Arsip Demo (${demoMangas.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterTab(tab.id)}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
              filterTab === tab.id
                ? 'bg-[#E11D48] text-white'
                : 'bg-[#13151C] text-zinc-400 hover:text-white border border-white/[0.08]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="rounded-lg border border-white/[0.08] bg-[#13151C] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/[0.08] text-xs text-[#9EA4B4]">
              <tr>
                <th className="px-5 py-3.5 font-medium">Komik &amp; Cover</th>
                <th className="px-4 py-3.5 font-medium">Jenis / Negara</th>
                <th className="px-4 py-3.5 font-medium">Sumber &amp; External ID</th>
                <th className="px-4 py-3.5 font-medium">Status Review</th>
                <th className="px-4 py-3.5 font-medium text-right">Chapter</th>
                <th className="px-5 py-3.5 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-zinc-500">
                    Memuat data komik...
                  </td>
                </tr>
              ) : filteredMangas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-zinc-500">
                    Tidak ada komik pada kategori ini.
                  </td>
                </tr>
              ) : (
                filteredMangas.map((comic) => {
                  const isBusy = busyId === comic.id;
                  const canSync =
                    comic.sourceProvider === 'mangadex' ||
                    comic.sourceProvider === 'smithsonian_cc0';

                  return (
                    <tr key={comic.id} className="hover:bg-white/[0.02]">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="relative h-12 w-8 rounded overflow-hidden bg-[#0E1017] shrink-0">
                            <CoverImage
                              src={comic.coverUrl}
                              alt={comic.title}
                              loading="lazy"
                              decoding="async"
                              showFallbackTitle={false}
                              iconClassName="h-4 w-4 text-zinc-500"
                              fallbackClassName="flex h-full w-full items-center justify-center bg-[#0E1017]"
                              className="h-full w-full object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-white truncate max-w-[210px]">
                              {comic.title}
                            </p>
                            <p className="text-xs text-zinc-400 truncate max-w-[210px]">
                              {comic.author || 'Author tidak tersedia'}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-xs">
                        <p className="text-zinc-200 font-medium">{comic.type}</p>
                        <p className="text-zinc-500">
                          {comic.countryOfOrigin || '—'} · {comic.status}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-xs">
                        <div className="space-y-0.5">
                          <span className="font-medium text-zinc-200">
                            {comic.sourceProvider || 'manual'}
                          </span>
                          {comic.externalId && (
                            <p
                              className="font-mono-num text-[11px] text-zinc-500 truncate max-w-[150px]"
                              title={comic.externalId}
                            >
                              {comic.externalId}
                            </p>
                          )}
                          {comic.sourceUrl && (
                            <a
                              href={comic.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-[#E11D48] hover:underline"
                            >
                              Verifikasi <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-xs">
                        <div className="space-y-0.5">
                          <span
                            className={`font-semibold ${
                              comic.importStatus === 'APPROVED'
                                ? 'text-emerald-400'
                                : comic.importStatus === 'TAKEDOWN' ||
                                    comic.importStatus === 'REJECTED'
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                            }`}
                          >
                            {comic.importStatus ?? 'APPROVED'}
                          </span>
                          <p className="text-[11px] text-zinc-500">
                            {comic.isPublished ? 'Publik' : 'Tersembunyi'}
                            {comic.isDemo ? ' · Demo' : ''}
                          </p>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono-num text-zinc-200">
                        {comic.chapterCount ?? 0}
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {comic.isPublished && comic.importStatus === 'APPROVED' ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleReviewAction(comic, 'PENDING_REVIEW', false)}
                              title="Sembunyikan dari publik"
                              aria-label={`Sembunyikan ${comic.title}`}
                              className="rounded-md border border-white/[0.1] p-1.5 text-zinc-300 hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                            >
                              <EyeOff className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleReviewAction(comic, 'APPROVED', true)}
                              title="Setujui & tampilkan publik"
                              aria-label={`Setujui ${comic.title}`}
                              className="rounded-md border border-emerald-500/30 p-1.5 text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-40"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {canSync && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleSyncSingle(comic)}
                              title="Sinkronkan metadata tanpa menimpa edit manual"
                              aria-label={`Sinkronkan ${comic.title}`}
                              className="rounded-md border border-white/[0.1] p-1.5 text-zinc-300 hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                            >
                              <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditModal(comic)}
                            title="Edit metadata"
                            aria-label={`Edit komik ${comic.title}`}
                            className="rounded-md border border-white/[0.1] p-1.5 text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>

                          {comic.importStatus !== 'TAKEDOWN' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleTakedown(comic)}
                              title="Proses permintaan penghapusan (Takedown)"
                              aria-label={`Takedown ${comic.title}`}
                              className="rounded-md border border-amber-500/30 p-1.5 text-amber-400 hover:bg-amber-500/10 disabled:opacity-40"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDelete(comic)}
                            title="Hapus permanen"
                            aria-label={`Hapus komik ${comic.title}`}
                            className="rounded-md border border-white/[0.1] p-1.5 text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MangaDex Live Search & Import Modal */}
      {searchModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="md-import-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
        >
          <div className="my-8 w-full max-w-2xl rounded-xl border border-white/[0.1] bg-[#13151C] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <h2 id="md-import-title" className="font-display text-lg font-bold text-white">
                Cari &amp; Impor dari MangaDex API
              </h2>
              <button
                type="button"
                onClick={() => setSearchModalOpen(false)}
                aria-label="Tutup modal impor"
                className="text-zinc-400 hover:text-white p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              <form onSubmit={handleSearchMangaDex} className="flex gap-2">
                <input
                  type="search"
                  value={mdQuery}
                  onChange={(e) => setMdQuery(e.target.value)}
                  placeholder="Cari judul resmi di MangaDex (misal: Vinland Saga)..."
                  className="flex-1 rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3.5 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={mdSearching}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
                >
                  <Search className="h-4 w-4" />
                  {mdSearching ? 'Mencari...' : 'Cari'}
                </button>
              </form>

              <p className="text-xs text-zinc-400">
                Judul baru yang diimpor akan berstatus <strong className="text-white">PENDING_REVIEW</strong> hingga Anda menyetujuinya untuk katalog publik.
              </p>

              <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#0D0F15]">
                {mdResults.length === 0 ? (
                  <p className="p-6 text-center text-xs text-zinc-500">
                    Masukkan judul komik untuk mencari metadata terverifikasi dari MangaDex API.
                  </p>
                ) : (
                  mdResults.map((cand) => (
                    <div key={cand.externalId} className="flex items-center justify-between gap-3 p-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative h-15 w-10 rounded overflow-hidden bg-[#0E1017] shrink-0">
                          <CoverImage
                            src={cand.coverUrl}
                            alt={cand.title}
                            loading="lazy"
                            decoding="async"
                            showFallbackTitle={false}
                            iconClassName="h-4 w-4 text-zinc-500"
                            fallbackClassName="flex h-full w-full items-center justify-center bg-[#0E1017]"
                            className="h-full w-full object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{cand.title}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            {cand.type} · {cand.countryOfOrigin || '—'} · {cand.publicationYear ?? '—'} · {cand.author || '—'}
                          </p>
                          <p className="text-[11px] font-mono-num text-zinc-500 truncate">
                            ID: {cand.externalId}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={importingExternalId === cand.externalId}
                        onClick={() => handleImportCandidate(cand)}
                        className="rounded-lg bg-[#E11D48] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {importingExternalId === cand.externalId ? 'Mengimpor...' : 'Impor'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manga-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
        >
          <div className="my-8 w-full max-w-2xl rounded-xl border border-white/[0.1] bg-[#13151C] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <h2 id="manga-modal-title" className="font-display text-lg font-bold text-white">
                {editingId ? 'Ubah Informasi Komik' : 'Tambah Komik Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup modal komik"
                className="text-zinc-400 hover:text-white p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="manga-title" className="block text-xs font-medium text-zinc-300">
                    Judul Komik *
                  </label>
                  <input
                    id="manga-title"
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="manga-alt" className="block text-xs font-medium text-zinc-300">
                    Judul Alternatif
                  </label>
                  <input
                    id="manga-alt"
                    type="text"
                    value={form.alternativeTitle}
                    onChange={(e) => setForm((p) => ({ ...p, alternativeTitle: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="manga-type" className="block text-xs font-medium text-zinc-300">
                    Jenis Komik *
                  </label>
                  <select
                    id="manga-type"
                    value={form.type}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        type: e.target.value as 'Manga' | 'Manhwa' | 'Manhua',
                      }))
                    }
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  >
                    <option value="Manga">Manga</option>
                    <option value="Manhwa">Manhwa</option>
                    <option value="Manhua">Manhua</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="manga-country" className="block text-xs font-medium text-zinc-300">
                    Negara Asal
                  </label>
                  <input
                    id="manga-country"
                    type="text"
                    placeholder="Japan / South Korea / China"
                    value={form.countryOfOrigin}
                    onChange={(e) => setForm((p) => ({ ...p, countryOfOrigin: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="manga-status" className="block text-xs font-medium text-zinc-300">
                    Status *
                  </label>
                  <select
                    id="manga-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        status: e.target.value as 'Ongoing' | 'Completed' | 'Hiatus' | 'Cancelled',
                      }))
                    }
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  >
                    <option value="Ongoing">Ongoing</option>
                    <option value="Completed">Completed</option>
                    <option value="Hiatus">Hiatus</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="manga-year" className="block text-xs font-medium text-zinc-300">
                    Tahun Rilis
                  </label>
                  <input
                    id="manga-year"
                    type="number"
                    min="1800"
                    max="2100"
                    value={form.publicationYear}
                    onChange={(e) => setForm((p) => ({ ...p, publicationYear: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm font-mono-num text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="manga-author" className="block text-xs font-medium text-zinc-300">
                    Author
                  </label>
                  <input
                    id="manga-author"
                    type="text"
                    value={form.author}
                    onChange={(e) => setForm((p) => ({ ...p, author: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="manga-artist" className="block text-xs font-medium text-zinc-300">
                    Artist
                  </label>
                  <input
                    id="manga-artist"
                    type="text"
                    value={form.artist}
                    onChange={(e) => setForm((p) => ({ ...p, artist: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="manga-rating" className="block text-xs font-medium text-zinc-300">
                    Rating (0–5)
                  </label>
                  <input
                    id="manga-rating"
                    type="number"
                    step="0.1"
                    min="0"
                    max="5"
                    value={form.rating}
                    onChange={(e) => setForm((p) => ({ ...p, rating: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm font-mono-num text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
              </div>

              {/* Cover URL & Hero Background URL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label htmlFor="manga-cover-url" className="block text-xs font-medium text-zinc-300">
                    URL Cover Komik (HTTPS)
                  </label>
                  <div className="flex gap-3 items-start">
                    <div className="relative h-24 w-16 rounded-md overflow-hidden bg-[#0E1017] border border-white/10 shrink-0">
                      <CoverImage
                        src={form.coverUrl}
                        alt="Preview cover"
                        loading="eager"
                        decoding="async"
                        showFallbackTitle={false}
                        iconClassName="h-5 w-5 text-zinc-600"
                        fallbackClassName="flex h-full w-full items-center justify-center bg-[#0E1017]"
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="flex-1 w-full space-y-1.5">
                      <input
                        id="manga-cover-url"
                        type="text"
                        placeholder="https://..."
                        value={form.coverUrl}
                        onChange={(e) => setForm((p) => ({ ...p, coverUrl: e.target.value }))}
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
                      />
                      <p className="text-[11px] text-zinc-400">
                        Gunakan URL gambar eksternal yang valid (HTTPS) atau jalur aset bawaan.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="manga-banner-url" className="block text-xs font-medium text-zinc-300">
                    URL Hero Background (HTTPS, Opsional)
                  </label>
                  <div className="flex gap-3 items-start">
                    <div className="relative h-24 w-28 rounded-md overflow-hidden bg-[#0E1017] border border-white/10 shrink-0">
                      <CoverImage
                        src={form.bannerUrl || form.coverUrl}
                        alt="Preview hero background"
                        loading="eager"
                        decoding="async"
                        showFallbackTitle={false}
                        iconClassName="h-5 w-5 text-zinc-600"
                        fallbackClassName="flex h-full w-full items-center justify-center bg-[#0E1017]"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex-1 w-full space-y-1.5">
                      <input
                        id="manga-banner-url"
                        type="text"
                        placeholder="https://..."
                        value={form.bannerUrl}
                        onChange={(e) => setForm((p) => ({ ...p, bannerUrl: e.target.value }))}
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
                      />
                      <p className="text-[11px] text-zinc-400">
                        Dipakai sebagai latar belakang hero tajam; jika kosong akan memakai cover.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Source & Attribution */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="manga-source-url" className="block text-xs font-medium text-zinc-300">
                    URL Sumber Katalog
                  </label>
                  <input
                    id="manga-source-url"
                    type="url"
                    value={form.sourceUrl}
                    onChange={(e) => setForm((p) => ({ ...p, sourceUrl: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="manga-official-url" className="block text-xs font-medium text-zinc-300">
                    URL Penerbit Resmi
                  </label>
                  <input
                    id="manga-official-url"
                    type="url"
                    value={form.officialUrl}
                    onChange={(e) => setForm((p) => ({ ...p, officialUrl: e.target.value }))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="manga-attribution" className="block text-xs font-medium text-zinc-300">
                  Atribusi &amp; Lisensi Sumber
                </label>
                <input
                  id="manga-attribution"
                  type="text"
                  value={form.attribution}
                  onChange={(e) => setForm((p) => ({ ...p, attribution: e.target.value }))}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                />
              </div>

              {/* Multi-Genre Selection */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-zinc-300">Pilih Genre</span>
                <div className="flex flex-wrap gap-2">
                  {genres.map((g) => {
                    const selected = form.genreIds.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => toggleGenre(g.id)}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[#E11D48] bg-[#E11D48]/20 text-white'
                            : 'border-white/[0.1] bg-[#0D0F15] text-zinc-400 hover:text-white'
                        }`}
                      >
                        {g.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Synopsis */}
              <div className="space-y-1.5">
                <label htmlFor="manga-synopsis" className="block text-xs font-medium text-zinc-300">
                  Sinopsis
                </label>
                <textarea
                  id="manga-synopsis"
                  rows={4}
                  value={form.synopsis}
                  onChange={(e) => setForm((p) => ({ ...p, synopsis: e.target.value }))}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                />
              </div>

              {/* Editorial & Review flags */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5">
                  <label htmlFor="manga-import-status" className="block text-xs font-medium text-zinc-300">
                    Status Review Konten
                  </label>
                  <select
                    id="manga-import-status"
                    value={form.importStatus}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        importStatus: e.target.value as ComicImportStatus,
                      }))
                    }
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                  >
                    <option value="APPROVED">APPROVED</option>
                    <option value="PENDING_REVIEW">PENDING_REVIEW</option>
                    <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                    <option value="REJECTED">REJECTED</option>
                    <option value="TAKEDOWN">TAKEDOWN</option>
                  </select>
                </div>

                <div className="flex flex-col justify-end gap-2">
                  <label className="inline-flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isPublished}
                      onChange={(e) => setForm((p) => ({ ...p, isPublished: e.target.checked }))}
                      className="h-4 w-4 accent-[#E11D48]"
                    />
                    Tampilkan di Katalog Publik
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isFeatured}
                    onChange={(e) => setForm((p) => ({ ...p, isFeatured: e.target.checked }))}
                    className="h-4 w-4 accent-[#E11D48]"
                  />
                  Tampilkan di Hero Unggulan
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isRecommended}
                    onChange={(e) => setForm((p) => ({ ...p, isRecommended: e.target.checked }))}
                    className="h-4 w-4 accent-[#E11D48]"
                  />
                  Masuk Rekomendasi Editorial
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-white/[0.08] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-white/[0.1] px-4 py-2 text-sm text-zinc-300 hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#E11D48] px-5 py-2 text-sm font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Simpan Komik'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
