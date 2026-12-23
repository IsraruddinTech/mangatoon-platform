import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, RefreshCw, Star, Trash2 } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import type { ComicReviewItem } from '../../types/comic';

export function AdminReviews() {
  const { showToast } = useToast();
  const [reviews, setReviews] = useState<ComicReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: ComicReviewItem[] }>('/api/admin/reviews');
      setReviews(res.items ?? []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat daftar ulasan.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const handleToggleVisibility = async (review: ComicReviewItem) => {
    const nextHidden = !review.isHidden;
    try {
      await apiRequest(`/api/admin/reviews/${review.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isHidden: nextHidden,
          moderationNote: notes[review.id] ?? review.moderationNote ?? null,
        }),
      });
      setReviews((prev) =>
        prev.map((r) =>
          r.id === review.id
            ? {
                ...r,
                isHidden: nextHidden,
                moderationNote: notes[review.id] ?? r.moderationNote ?? null,
              }
            : r,
        ),
      );
      showToast(
        nextHidden ? 'Ulasan disembunyikan dari publik.' : 'Ulasan ditampilkan kembali.',
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui status ulasan.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/admin/reviews/${id}`, { method: 'DELETE' });
      setReviews((prev) => prev.filter((r) => r.id !== id));
      setConfirmDeleteId(null);
      showToast('Ulasan dihapus permanen.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus ulasan.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Moderasi Review</h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Tinjau, sembunyikan sementara, atau hapus ulasan pembaca yang melanggar panduan.
          </p>
        </div>
        <button
          type="button"
          onClick={loadReviews}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#13151C] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Muat Ulang
        </button>
      </div>

      {loading ? (
        <div className="h-48 animate-pulse rounded-lg bg-[#13151C]" />
      ) : reviews.length === 0 ? (
        <div className="rounded-lg border border-white/[0.08] bg-[#13151C] p-10 text-center text-sm text-zinc-400">
          Belum ada ulasan komunitas yang masuk.
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((review) => (
            <article
              key={review.id}
              className={`rounded-lg border p-5 space-y-3 ${
                review.isHidden
                  ? 'border-amber-500/35 bg-amber-500/[0.04]'
                  : 'border-white/[0.08] bg-[#13151C]'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-white">{review.userName}</span>
                    <span className="text-zinc-500">pada</span>
                    <span className="font-medium text-[#E11D48]">
                      {review.mangaTitle || `Komik #${review.mangaId}`}
                    </span>
                    {review.rating && (
                      <span className="inline-flex items-center gap-0.5 text-xs font-mono-num text-amber-400">
                        <Star className="h-3 w-3 fill-amber-400" />
                        {review.rating}/5
                      </span>
                    )}
                    {review.isHidden && (
                      <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200">
                        Disembunyikan
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500">
                    {new Date(review.createdAt).toLocaleString('id-ID')}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleVisibility(review)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.05]"
                  >
                    {review.isHidden ? (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        Tampilkan
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        Sembunyikan
                      </>
                    )}
                  </button>

                  {confirmDeleteId === review.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDelete(review.id)}
                        className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-zinc-300"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(review.id)}
                      aria-label="Hapus ulasan"
                      className="rounded-lg border border-white/[0.1] p-1.5 text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <p className="text-sm text-zinc-200 whitespace-pre-line">{review.content}</p>

              <div className="pt-1">
                <input
                  type="text"
                  value={notes[review.id] ?? review.moderationNote ?? ''}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [review.id]: e.target.value }))}
                  placeholder="Catatan moderasi opsional (mis. mengandung spoiler)..."
                  className="w-full max-w-md rounded-lg border border-white/[0.08] bg-[#0D0F15] px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
                />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
