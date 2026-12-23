import React, { useCallback, useEffect, useState } from 'react';
import { Images, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import type { ChapterSummary, Comic } from '../../types/comic';

interface AdminChaptersProps {
  onManagePages: (mangaId: number, chapterId: number) => void;
}

function toDateInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function AdminChapters({ onManagePages }: AdminChaptersProps) {
  const { showToast } = useToast();
  const [mangas, setMangas] = useState<Comic[]>([]);
  const [selectedMangaId, setSelectedMangaId] = useState<number>(0);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [chapterNumber, setChapterNumber] = useState('1');
  const [title, setTitle] = useState('');
  const [publishedAt, setPublishedAt] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest<{ items: Comic[] }>('/api/admin/mangas')
      .then((res) => {
        setMangas(res.items);
        if (res.items.length > 0) {
          setSelectedMangaId(res.items[0].id);
        }
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Gagal memuat komik.', 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  const loadChapters = useCallback(
    async (mangaId: number) => {
      if (!mangaId) {
        setChapters([]);
        return;
      }
      setLoading(true);
      try {
        const res = await apiRequest<{ items: ChapterSummary[] }>(
          `/api/admin/mangas/${mangaId}/chapters`,
        );
        setChapters(res.items);
        const maxNum = res.items.reduce((acc, ch) => Math.max(acc, ch.chapterNumber), 0);
        setChapterNumber(String(Math.floor(maxNum) + 1));
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat chapter.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (selectedMangaId) {
      loadChapters(selectedMangaId);
    }
  }, [selectedMangaId, loadChapters]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setPublishedAt(new Date().toISOString().slice(0, 10));
    const maxNum = chapters.reduce((acc, ch) => Math.max(acc, ch.chapterNumber), 0);
    setChapterNumber(String(Math.floor(maxNum) + 1));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMangaId) return;
    setSaving(true);
    try {
      const payload = {
        chapterNumber: Number.parseFloat(chapterNumber),
        title,
        publishedAt: new Date(`${publishedAt}T12:00:00Z`).toISOString(),
      };
      if (editingId) {
        await apiRequest(`/api/admin/chapters/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast(`Chapter ${chapterNumber} berhasil diperbarui.`, 'success');
      } else {
        await apiRequest(`/api/admin/mangas/${selectedMangaId}/chapters`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(`Chapter ${chapterNumber} berhasil ditambahkan.`, 'success');
      }
      resetForm();
      await loadChapters(selectedMangaId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan chapter.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (ch: ChapterSummary) => {
    setEditingId(ch.id);
    setChapterNumber(String(ch.chapterNumber));
    setTitle(ch.title);
    setPublishedAt(toDateInputValue(ch.publishedAt));
  };

  const handleDelete = async (ch: ChapterSummary) => {
    try {
      await apiRequest(`/api/admin/chapters/${ch.id}`, { method: 'DELETE' });
      showToast(`Chapter ${ch.chapterNumber} dihapus.`, 'info');
      setChapters((prev) => prev.filter((item) => item.id !== ch.id));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus chapter.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Manajemen Chapter</h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Tambah, ubah nomor dan judul chapter, atur tanggal rilis, serta kelola halaman gambar.
          </p>
        </div>

        <div className="min-w-[240px]">
          <label htmlFor="chapter-manga-select" className="block text-xs text-zinc-400 mb-1.5">
            Pilih Komik
          </label>
          <select
            id="chapter-manga-select"
            value={selectedMangaId}
            onChange={(e) => {
              setEditingId(null);
              setSelectedMangaId(Number.parseInt(e.target.value, 10));
            }}
            className="w-full rounded-lg border border-white/[0.12] bg-[#13151C] px-3.5 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
          >
            {mangas.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} ({m.type})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Add / Edit Chapter Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-white/[0.08] bg-[#13151C] p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            {editingId ? 'Ubah Chapter' : 'Tambah Chapter Baru'}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              Batal Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="ch-num" className="block text-xs text-zinc-400 mb-1.5">
              Nomor Ch. *
            </label>
            <input
              id="ch-num"
              type="number"
              step="0.5"
              min="0"
              required
              value={chapterNumber}
              onChange={(e) => setChapterNumber(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm font-mono-num text-white focus:border-[#E11D48] focus:outline-none"
            />
          </div>
          <div className="md:col-span-5">
            <label htmlFor="ch-title" className="block text-xs text-zinc-400 mb-1.5">
              Judul Chapter *
            </label>
            <input
              id="ch-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Pertarungan di Gerbang Utara"
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="ch-date" className="block text-xs text-zinc-400 mb-1.5">
              Tanggal Publikasi
            </label>
            <input
              id="ch-date"
              type="date"
              required
              value={publishedAt}
              onChange={(e) => setPublishedAt(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm font-mono-num text-white focus:border-[#E11D48] focus:outline-none"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={saving || !selectedMangaId}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {saving ? '...' : editingId ? 'Update' : 'Tambah'}
            </button>
          </div>
        </div>
      </form>

      {/* Chapters Table */}
      <div className="rounded-lg border border-white/[0.08] bg-[#13151C] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/[0.08] text-xs text-[#9EA4B4]">
              <tr>
                <th className="px-5 py-3.5 font-medium">Chapter</th>
                <th className="px-4 py-3.5 font-medium">Judul</th>
                <th className="px-4 py-3.5 font-medium">Publikasi</th>
                <th className="px-4 py-3.5 font-medium text-right">Halaman</th>
                <th className="px-5 py-3.5 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-zinc-500">
                    Memuat chapter...
                  </td>
                </tr>
              ) : chapters.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-zinc-500">
                    Belum ada chapter untuk komik ini.
                  </td>
                </tr>
              ) : (
                chapters.map((ch) => (
                  <tr key={ch.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3.5 font-mono-num font-semibold text-[#E11D48]">
                      Ch. {ch.chapterNumber}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-white">{ch.title}</td>
                    <td className="px-4 py-3.5 font-mono-num text-xs text-zinc-400">
                      {toDateInputValue(ch.publishedAt)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-num text-zinc-200">
                      {ch.pageCount ?? 0} hal
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onManagePages(selectedMangaId, ch.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] bg-[#181C28] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#E11D48] hover:text-white whitespace-nowrap"
                        >
                          <Images className="h-3.5 w-3.5" aria-hidden="true" />
                          Kelola Halaman
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEdit(ch)}
                          aria-label={`Edit chapter ${ch.chapterNumber}`}
                          className="rounded-md border border-white/[0.1] p-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(ch)}
                          aria-label={`Hapus chapter ${ch.chapterNumber}`}
                          className="rounded-md border border-white/[0.1] p-2 text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
