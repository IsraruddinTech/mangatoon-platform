import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, MessageSquare, Star, ThumbsUp, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import type { ComicReviewItem, CommunityRatingSummary } from '../types/comic';

interface ComicReviewsSectionProps {
  slug: string;
  onNavigate: (path: string) => void;
}

interface ReviewsResponse {
  ratingSummary: CommunityRatingSummary;
  reviews: ComicReviewItem[];
}

function formatShortDate(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ComicReviewsSection({ slug, onNavigate }: ComicReviewsSectionProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [summary, setSummary] = useState<CommunityRatingSummary>({
    average: null,
    count: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    userScore: null,
  });
  const [reviews, setReviews] = useState<ComicReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [ratingBusy, setRatingBusy] = useState(false);

  const [reviewText, setReviewText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ReviewsResponse>(
        `/api/mangas/${encodeURIComponent(slug)}/reviews`,
      );
      setSummary(res.ratingSummary);
      setReviews(res.reviews ?? []);
    } catch {
      // Non-blocking section
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews, user?.id]);

  const handleRate = async (score: number) => {
    if (!user) {
      showToast('Masuk terlebih dahulu untuk memberi rating komik.', 'info');
      onNavigate('/auth');
      return;
    }
    setRatingBusy(true);
    try {
      const res = await apiRequest<{ ratingSummary: CommunityRatingSummary }>(
        `/api/mangas/${encodeURIComponent(slug)}/rating`,
        {
          method: 'POST',
          body: JSON.stringify({ score }),
        },
      );
      setSummary(res.ratingSummary);
      showToast(`Rating ${score}/5 tersimpan.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan rating.', 'error');
    } finally {
      setRatingBusy(false);
    }
  };

  const handleCreateReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      showToast('Masuk terlebih dahulu untuk menulis ulasan.', 'info');
      onNavigate('/auth');
      return;
    }
    const trimmed = reviewText.trim();
    if (trimmed.length < 10) {
      showToast('Ulasan minimal 10 karakter.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ review: ComicReviewItem }>(
        `/api/mangas/${encodeURIComponent(slug)}/reviews`,
        {
          method: 'POST',
          body: JSON.stringify({ content: trimmed, rating: summary.userScore ?? undefined }),
        },
      );
      setReviews((prev) => [res.review, ...prev]);
      setReviewText('');
      showToast('Ulasan berhasil diterbitkan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengirim ulasan.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (id: number) => {
    const trimmed = editingText.trim();
    if (trimmed.length < 10) {
      showToast('Ulasan minimal 10 karakter.', 'error');
      return;
    }
    try {
      const res = await apiRequest<{ review: ComicReviewItem }>(`/api/reviews/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ content: trimmed }),
      });
      setReviews((prev) => prev.map((r) => (r.id === id ? { ...r, ...res.review } : r)));
      setEditingId(null);
      setEditingText('');
      showToast('Ulasan diperbarui.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui ulasan.', 'error');
    }
  };

  const handleDeleteReview = async (id: number) => {
    try {
      await apiRequest(`/api/reviews/${id}`, { method: 'DELETE' });
      setReviews((prev) => prev.filter((r) => r.id !== id));
      setConfirmDeleteId(null);
      showToast('Ulasan dihapus.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus ulasan.', 'error');
    }
  };

  const handleToggleLike = async (id: number) => {
    if (!user) {
      showToast('Masuk terlebih dahulu untuk menyukai ulasan.', 'info');
      onNavigate('/auth');
      return;
    }
    try {
      const res = await apiRequest<{ likesCount: number; likedByMe: boolean }>(
        `/api/reviews/${id}/like`,
        { method: 'POST' },
      );
      setReviews((prev) =>
        prev.map((r) =>
          r.id === id ? { ...r, likesCount: res.likesCount, likedByMe: res.likedByMe } : r,
        ),
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui suka.', 'error');
    }
  };

  return (
    <section aria-labelledby="heading-reviews" className="space-y-6">
      <div className="border-b border-white/[0.08] pb-3.5">
        <h2 id="heading-reviews" className="font-display text-2xl font-bold text-white">
          Rating &amp; Ulasan Komunitas
        </h2>
        <p className="mt-1 text-sm text-[#9EA4B4]">
          Penilaian jujur langsung dari pembaca MangaToon yang terdaftar.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Rating Summary & User Score */}
        <div className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#13151C] p-5 space-y-5 h-fit">
          <div className="flex items-end gap-3">
            <span className="font-display text-4xl font-bold font-mono-num text-white">
              {summary.average !== null ? summary.average.toFixed(1) : '—'}
            </span>
            <div className="pb-1">
              <div className="flex items-center gap-0.5 text-amber-400">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`h-4 w-4 ${
                      summary.average !== null && star <= Math.round(summary.average)
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-zinc-600'
                    }`}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <p className="text-xs text-zinc-400 font-mono-num mt-0.5">
                {summary.count} penilaian pembaca
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {[5, 4, 3, 2, 1].map((score) => {
              const count = summary.distribution[score as 1 | 2 | 3 | 4 | 5] ?? 0;
              const pct = summary.count > 0 ? Math.round((count / summary.count) * 100) : 0;
              return (
                <div key={score} className="flex items-center gap-2.5 text-xs">
                  <span className="w-7 font-mono-num text-zinc-300">{score} ★</span>
                  <div className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-amber-400"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-8 text-right font-mono-num text-zinc-500">{count}</span>
                </div>
              );
            })}
          </div>

          <div className="border-t border-white/[0.08] pt-4 space-y-2.5">
            <p className="text-xs font-medium text-zinc-300">
              {summary.userScore
                ? `Rating Anda: ${summary.userScore}/5 (klik untuk ubah)`
                : 'Beri rating Anda:'}
            </p>
            <div className="flex items-center gap-1.5" role="group" aria-label="Pilih skor rating">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  disabled={ratingBusy}
                  onClick={() => handleRate(star)}
                  aria-label={`Beri rating ${star} dari 5`}
                  className="p-1.5 rounded-lg border border-white/[0.08] bg-[#0E1016] hover:border-amber-400/60 transition-colors disabled:opacity-50"
                >
                  <Star
                    className={`h-5 w-5 ${
                      summary.userScore && star <= summary.userScore
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-zinc-500'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Review Form + List */}
        <div className="lg:col-span-8 space-y-5">
          <form
            onSubmit={handleCreateReview}
            className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5 space-y-3"
          >
            <label htmlFor="review-textarea" className="block text-sm font-semibold text-white">
              Tulis Ulasan
            </label>
            <textarea
              id="review-textarea"
              rows={3}
              maxLength={1500}
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              placeholder={
                user
                  ? 'Bagikan pendapat Anda mengenai cerita, karakter, atau ilustrasi komik ini...'
                  : 'Masuk ke akun MangaToon untuk menulis ulasan.'
              }
              className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] p-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none resize-y"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-zinc-500 font-mono-num">
                {reviewText.length}/1500 karakter
              </span>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] transition-colors disabled:opacity-50"
              >
                {user ? (submitting ? 'Mengirim...' : 'Kirim Ulasan') : 'Masuk untuk Mengulas'}
              </button>
            </div>
          </form>

          {loading ? (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-xl bg-[#141720]" />
            </div>
          ) : reviews.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-8 text-center space-y-2">
              <MessageSquare className="mx-auto h-6 w-6 text-zinc-500" aria-hidden="true" />
              <p className="text-sm text-zinc-300 font-medium">Belum ada ulasan pembaca</p>
              <p className="text-xs text-zinc-500">
                Jadilah yang pertama berbagi pendapat tentang komik ini.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {reviews.map((review) => {
                const isOwner = user?.id === review.userId;
                const isEditing = editingId === review.id;
                return (
                  <article
                    key={review.id}
                    className="rounded-xl border border-white/[0.08] bg-[#13151C] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white">
                            {review.userName}
                          </span>
                          {review.rating && (
                            <span className="inline-flex items-center gap-0.5 text-xs font-mono-num text-amber-400">
                              <Star className="h-3 w-3 fill-amber-400" aria-hidden="true" />
                              {review.rating}/5
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-500 mt-0.5">
                          {formatShortDate(review.createdAt)}
                        </p>
                      </div>

                      {isOwner && !isEditing && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(review.id);
                              setEditingText(review.content);
                            }}
                            aria-label="Edit ulasan"
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeleteId === review.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteReview(review.id)}
                                className="rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-white/15 px-2 py-1 text-[11px] text-zinc-300"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(review.id)}
                              aria-label="Hapus ulasan"
                              className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/[0.06]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={3}
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          className="w-full rounded-lg border border-white/[0.12] bg-[#0E1016] p-2.5 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(review.id)}
                            className="rounded-lg bg-[#E11D48] px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-300"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-[#C4C8D4] leading-relaxed whitespace-pre-line">
                        {review.content}
                      </p>
                    )}

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => handleToggleLike(review.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                          review.likedByMe
                            ? 'border-[#E11D48]/50 bg-[#E11D48]/15 text-rose-200'
                            : 'border-white/[0.08] text-zinc-400 hover:text-white hover:border-white/20'
                        }`}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                        Membantu ({review.likesCount})
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
