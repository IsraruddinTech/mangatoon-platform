import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import type { Genre } from '../../types/comic';

export function AdminGenres() {
  const { showToast } = useToast();
  const [genres, setGenres] = useState<Genre[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [sourceGenreId, setSourceGenreId] = useState('');
  const [targetGenreId, setTargetGenreId] = useState('');
  const [merging, setMerging] = useState(false);

  const loadGenres = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: Genre[] }>('/api/admin/genres');
      setGenres(res.items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat genre.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadGenres();
  }, [loadGenres]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        await apiRequest(`/api/admin/genres/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({ name, description }),
        });
        showToast(`Genre "${name}" diperbarui.`, 'success');
      } else {
        await apiRequest('/api/admin/genres', {
          method: 'POST',
          body: JSON.stringify({ name, description }),
        });
        showToast(`Genre "${name}" ditambahkan.`, 'success');
      }
      resetForm();
      await loadGenres();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan genre.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (g: Genre) => {
    setEditingId(g.id);
    setName(g.name);
    setDescription(g.description ?? '');
  };

  const handleDelete = async (g: Genre) => {
    try {
      await apiRequest(`/api/admin/genres/${g.id}`, { method: 'DELETE' });
      showToast(`Genre "${g.name}" dihapus.`, 'info');
      setGenres((prev) => prev.filter((item) => item.id !== g.id));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus genre.', 'error');
    }
  };

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    const sourceId = Number.parseInt(sourceGenreId, 10);
    const targetId = Number.parseInt(targetGenreId, 10);
    if (!sourceId || !targetId || sourceId === targetId) {
      showToast('Pilih dua genre yang berbeda untuk digabungkan.', 'error');
      return;
    }
    setMerging(true);
    try {
      await apiRequest('/api/admin/genres/merge', {
        method: 'POST',
        body: JSON.stringify({ sourceGenreId: sourceId, targetGenreId: targetId }),
      });
      showToast('Genre berhasil digabungkan secara aman.', 'success');
      setSourceGenreId('');
      setTargetGenreId('');
      await loadGenres();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menggabungkan genre.', 'error');
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Manajemen Genre</h1>
        <p className="mt-1 text-sm text-[#9EA4B4]">
          Kelola kategori genre untuk pengelompokan dan filter komik.
        </p>
      </div>

      {/* Inline Create/Edit Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-white/[0.08] bg-[#13151C] p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            {editingId ? 'Ubah Genre' : 'Tambah Genre Baru'}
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
          <div className="md:col-span-4">
            <label htmlFor="genre-name" className="block text-xs text-zinc-400 mb-1.5">
              Nama Genre *
            </label>
            <input
              id="genre-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Psychological"
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            />
          </div>
          <div className="md:col-span-6">
            <label htmlFor="genre-desc" className="block text-xs text-zinc-400 mb-1.5">
              Deskripsi Singkat
            </label>
            <input
              id="genre-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Deskripsi singkat tentang genre ini"
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {saving ? '...' : editingId ? 'Update' : 'Simpan'}
            </button>
          </div>
        </div>
      </form>

      {/* Safe Merge Genre Tool */}
      <form
        onSubmit={handleMerge}
        className="rounded-lg border border-white/[0.08] bg-[#101219] p-5 space-y-3"
      >
        <div>
          <h2 className="text-sm font-semibold text-white">Gabungkan Genre (Merge Genre)</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Pindahkan seluruh relasi komik dari genre sumber ke genre tujuan tanpa duplikasi, lalu
            hapus genre sumber.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <select
              aria-label="Genre sumber"
              value={sourceGenreId}
              onChange={(e) => setSourceGenreId(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="">Pilih genre sumber (akan dihapus)</option>
              {genres.map((g) => (
                <option key={g.id} value={String(g.id)}>
                  {g.name} ({g.mangaCount ?? 0})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-5">
            <select
              aria-label="Genre tujuan"
              value={targetGenreId}
              onChange={(e) => setTargetGenreId(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="">Pilih genre tujuan (dipertahankan)</option>
              {genres.map((g) => (
                <option key={g.id} value={String(g.id)}>
                  {g.name} ({g.mangaCount ?? 0})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={merging || !sourceGenreId || !targetGenreId}
              className="w-full rounded-lg border border-[#E11D48]/60 bg-[#E11D48]/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-[#E11D48] hover:text-white transition-colors disabled:opacity-40"
            >
              {merging ? '...' : 'Gabungkan'}
            </button>
          </div>
        </div>
      </form>

      {/* Genres Table */}
      <div className="rounded-lg border border-white/[0.08] bg-[#13151C] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/[0.08] text-xs text-[#9EA4B4]">
              <tr>
                <th className="px-5 py-3.5 font-medium">Nama Genre</th>
                <th className="px-4 py-3.5 font-medium">Slug</th>
                <th className="px-4 py-3.5 font-medium">Deskripsi</th>
                <th className="px-4 py-3.5 font-medium text-right">Jumlah Komik</th>
                <th className="px-5 py-3.5 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-zinc-500">
                    Memuat daftar genre...
                  </td>
                </tr>
              ) : (
                genres.map((g) => (
                  <tr key={g.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3.5 font-semibold text-white">{g.name}</td>
                    <td className="px-4 py-3.5 font-mono-num text-xs text-zinc-400">{g.slug}</td>
                    <td className="px-4 py-3.5 text-zinc-400 max-w-xs truncate">
                      {g.description || '-'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-num text-zinc-200">
                      {g.mangaCount ?? 0}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEdit(g)}
                          aria-label={`Edit genre ${g.name}`}
                          className="rounded-md border border-white/[0.1] p-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(g)}
                          aria-label={`Hapus genre ${g.name}`}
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
