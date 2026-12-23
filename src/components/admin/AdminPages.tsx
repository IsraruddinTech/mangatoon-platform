import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import type { ChapterPage, ChapterSummary, Comic } from '../../types/comic';

interface AdminPagesProps {
  initialMangaId?: number;
  initialChapterId?: number;
}

export function AdminPages({ initialMangaId, initialChapterId }: AdminPagesProps) {
  const { showToast } = useToast();
  const [mangas, setMangas] = useState<Comic[]>([]);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [selectedMangaId, setSelectedMangaId] = useState<number>(initialMangaId ?? 0);
  const [selectedChapterId, setSelectedChapterId] = useState<number>(initialChapterId ?? 0);
  const [pages, setPages] = useState<ChapterPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [reordering, setReordering] = useState(false);

  const [newPageUrl, setNewPageUrl] = useState('');
  const [newPageCaption, setNewPageCaption] = useState('');
  const [previewPage, setPreviewPage] = useState<ChapterPage | null>(null);
  const [editingPage, setEditingPage] = useState<ChapterPage | null>(null);
  const [editPageUrl, setEditPageUrl] = useState('');

  useEffect(() => {
    apiRequest<{ items: Comic[] }>('/api/admin/mangas')
      .then((res) => {
        setMangas(res.items);
        if (!selectedMangaId && res.items.length > 0) {
          setSelectedMangaId(res.items[0].id);
        }
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Gagal memuat komik.', 'error'));
  }, [selectedMangaId, showToast]);

  useEffect(() => {
    if (!selectedMangaId) {
      setChapters([]);
      setSelectedChapterId(0);
      return;
    }
    apiRequest<{ items: ChapterSummary[] }>(`/api/admin/mangas/${selectedMangaId}/chapters`)
      .then((res) => {
        setChapters(res.items);
        const match = res.items.find((c) => c.id === selectedChapterId);
        if (!match) {
          setSelectedChapterId(res.items[0]?.id ?? 0);
        }
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Gagal memuat chapter.', 'error'));
  }, [selectedMangaId, selectedChapterId, showToast]);

  const loadPages = useCallback(
    async (chapterId: number) => {
      if (!chapterId) {
        setPages([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const res = await apiRequest<{ items: ChapterPage[] }>(
          `/api/admin/chapters/${chapterId}/pages`,
        );
        setPages(res.items);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat halaman.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    loadPages(selectedChapterId);
  }, [selectedChapterId, loadPages]);

  const handleAddByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChapterId || !newPageUrl.trim()) return;
    try {
      await apiRequest(`/api/admin/chapters/${selectedChapterId}/pages`, {
        method: 'POST',
        body: JSON.stringify({
          imageUrl: newPageUrl.trim(),
          caption: newPageCaption.trim() || undefined,
        }),
      });
      setNewPageUrl('');
      setNewPageCaption('');
      showToast('Halaman baru ditambahkan.', 'success');
      await loadPages(selectedChapterId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambahkan halaman.', 'error');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= pages.length || !selectedChapterId) return;

    const reordered = [...pages];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);

    setReordering(true);
    try {
      const res = await apiRequest<{ items: ChapterPage[] }>(
        `/api/admin/chapters/${selectedChapterId}/pages/reorder`,
        {
          method: 'PUT',
          body: JSON.stringify({ pageIds: reordered.map((p) => p.id) }),
        },
      );
      setPages(res.items);
      showToast('Urutan halaman disimpan ke database.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah urutan halaman.', 'error');
    } finally {
      setReordering(false);
    }
  };

  const handleOpenReplaceModal = (page: ChapterPage) => {
    setEditingPage(page);
    setEditPageUrl(page.imageUrl);
  };

  const handleReplaceImageUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPage || !editPageUrl.trim()) return;
    try {
      await apiRequest(`/api/admin/pages/${editingPage.id}`, {
        method: 'PUT',
        body: JSON.stringify({ imageUrl: editPageUrl.trim() }),
      });
      showToast('URL gambar halaman berhasil diperbarui.', 'success');
      setEditingPage(null);
      setEditPageUrl('');
      await loadPages(selectedChapterId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui URL gambar.', 'error');
    }
  };

  const handleDelete = async (page: ChapterPage) => {
    try {
      await apiRequest(`/api/admin/pages/${page.id}`, { method: 'DELETE' });
      showToast(`Halaman ${page.pageNumber} dihapus.`, 'info');
      await loadPages(selectedChapterId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus halaman.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Manajemen Halaman Chapter</h1>
        <p className="mt-1 text-sm text-[#9EA4B4]">
          Unggah banyak gambar sekaligus, atur urutan halaman, ganti gambar, dan lihat preview
          sebelum dibaca pengguna.
        </p>
      </div>

      {/* Comic & Chapter Selectors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-lg border border-white/[0.08] bg-[#13151C] p-5">
        <div>
          <label htmlFor="pages-manga-select" className="block text-xs text-zinc-400 mb-1.5">
            1. Pilih Komik
          </label>
          <select
            id="pages-manga-select"
            value={selectedMangaId}
            onChange={(e) => {
              setSelectedMangaId(Number.parseInt(e.target.value, 10));
              setSelectedChapterId(0);
            }}
            className="w-full rounded-lg border border-white/[0.12] bg-[#0D0F15] px-3.5 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
          >
            {mangas.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="pages-chapter-select" className="block text-xs text-zinc-400 mb-1.5">
            2. Pilih Chapter
          </label>
          <select
            id="pages-chapter-select"
            value={selectedChapterId}
            onChange={(e) => setSelectedChapterId(Number.parseInt(e.target.value, 10))}
            className="w-full rounded-lg border border-white/[0.12] bg-[#0D0F15] px-3.5 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
          >
            {chapters.length === 0 ? (
              <option value={0}>Belum ada chapter</option>
            ) : (
              chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Ch. {ch.chapterNumber} — {ch.title}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* External URL Add Bar */}
      {selectedChapterId > 0 && (
        <form
          onSubmit={handleAddByUrl}
          className="rounded-lg border border-white/[0.08] bg-[#13151C] p-5 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-xs font-medium text-zinc-200">
              Tambah Halaman Chapter via URL Gambar Eksternal (HTTPS)
            </span>
            <span className="text-[11px] text-zinc-400">
              File binary tidak disimpan di filesystem Vercel atau PostgreSQL.
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newPageUrl}
              onChange={(e) => setNewPageUrl(e.target.value)}
              placeholder="https://cdn.example.com/chapter-1/page-1.webp"
              aria-label="URL gambar halaman"
              className="flex-1 rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
            />
            <input
              type="text"
              value={newPageCaption}
              onChange={(e) => setNewPageCaption(e.target.value)}
              placeholder="Keterangan (opsional)"
              aria-label="Keterangan halaman"
              className="sm:w-48 rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE123C] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tambah Halaman
            </button>
          </div>
        </form>
      )}

      {/* Pages Grid */}
      {loading ? (
        <div className="py-10 text-center text-sm text-zinc-500">Memuat daftar halaman...</div>
      ) : pages.length === 0 ? (
        <div className="rounded-lg border border-white/[0.08] bg-[#13151C] p-10 text-center text-sm text-zinc-400">
          Belum ada halaman gambar pada chapter ini. Unggah gambar di atas untuk menambahkan
          halaman.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="admin-pages-grid">
          {pages.map((page, idx) => (
            <div
              key={page.id}
              className="flex flex-col rounded-lg border border-white/[0.08] bg-[#13151C] overflow-hidden"
            >
              <div className="relative aspect-[3/4] bg-[#0B0C10] overflow-hidden">
                <img
                  src={page.imageUrl}
                  alt={page.caption || `Halaman ${page.pageNumber}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute top-2 left-2 rounded bg-black/80 px-2 py-0.5 font-mono-num text-xs font-semibold text-white">
                  Hal. {page.pageNumber}
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewPage(page)}
                  aria-label={`Preview halaman ${page.pageNumber}`}
                  className="absolute top-2 right-2 rounded bg-black/80 p-1.5 text-zinc-200 hover:text-white"
                >
                  <Eye className="h-4 w-4" />
                </button>
              </div>

              <div className="p-3 space-y-3">
                <p className="text-xs text-zinc-400 truncate">
                  {page.caption || `Halaman ${page.pageNumber}`}
                </p>

                <div className="flex items-center justify-between gap-1.5">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0 || reordering}
                      onClick={() => handleMove(idx, -1)}
                      aria-label={`Pindah halaman ${page.pageNumber} ke atas`}
                      className="rounded border border-white/[0.1] p-1.5 text-zinc-300 hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === pages.length - 1 || reordering}
                      onClick={() => handleMove(idx, 1)}
                      aria-label={`Pindah halaman ${page.pageNumber} ke bawah`}
                      className="rounded border border-white/[0.1] p-1.5 text-zinc-300 hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      title="Ganti URL gambar halaman"
                      onClick={() => handleOpenReplaceModal(page)}
                      aria-label={`Ganti URL halaman ${page.pageNumber}`}
                      className="rounded border border-white/[0.1] p-1.5 text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(page)}
                      aria-label={`Hapus halaman ${page.pageNumber}`}
                      className="rounded border border-white/[0.1] p-1.5 text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Full Preview Modal */}
      {previewPage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview halaman ${previewPage.pageNumber}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <div className="relative max-w-2xl w-full max-h-[90vh] flex flex-col rounded-xl border border-white/[0.12] bg-[#13151C] overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3">
              <span className="font-mono-num text-sm font-semibold text-white">
                Preview Halaman {previewPage.pageNumber}
              </span>
              <button
                type="button"
                onClick={() => setPreviewPage(null)}
                aria-label="Tutup preview"
                className="text-zinc-400 hover:text-white p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-4 bg-[#090A0F]">
              <img
                src={previewPage.imageUrl}
                alt={previewPage.caption || `Halaman ${previewPage.pageNumber}`}
                referrerPolicy="no-referrer"
                className="mx-auto w-full h-auto rounded"
              />
            </div>
          </div>
        </div>
      )}

      {/* Replace Page URL Modal */}
      {editingPage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Ganti URL halaman ${editingPage.pageNumber}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <form
            onSubmit={handleReplaceImageUrl}
            className="w-full max-w-md rounded-xl border border-white/[0.12] bg-[#13151C] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white">
                Ganti URL Halaman {editingPage.pageNumber}
              </h2>
              <button
                type="button"
                onClick={() => setEditingPage(null)}
                aria-label="Tutup dialog"
                className="rounded p-1 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-page-url" className="block text-xs font-medium text-zinc-300">
                URL Gambar Baru (HTTPS)
              </label>
              <input
                id="edit-page-url"
                type="text"
                required
                value={editPageUrl}
                onChange={(e) => setEditPageUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPage(null)}
                className="rounded-lg border border-white/[0.12] px-4 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/[0.06]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE123C]"
              >
                Simpan URL
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
