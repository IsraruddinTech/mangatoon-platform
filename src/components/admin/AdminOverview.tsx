import { useEffect, useState } from 'react';
import { CoverImage } from '../CoverImage';
import { apiRequest } from '../../lib/api';
import type { ActivityLog, AdminOverviewStats, Comic } from '../../types/comic';

interface OverviewResponse {
  stats: AdminOverviewStats;
  recentMangas: Comic[];
  recentActivities: ActivityLog[];
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminOverview() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<OverviewResponse>('/api/admin/overview')
      .then((res) => setData(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat overview.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg bg-[#151822]" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-lg bg-[#151822]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-[#151822] p-6 text-sm text-rose-300">
        {error ?? 'Data statistik tidak tersedia.'}
      </div>
    );
  }

      const statCards = [
    { label: 'Total Komik', value: data.stats.totalMangas },
    { label: 'Total Pengguna', value: data.stats.totalUsers },
    { label: 'Total Genre', value: data.stats.totalGenres },
    { label: 'Total Chapter', value: data.stats.totalChapters },
    { label: 'Total Halaman', value: data.stats.totalPages },
    { label: 'Total Bookmark', value: data.stats.totalBookmarks },
  ];

  const breakdownCards = [
    { label: 'Manga (Jepang)', value: data.stats.totalManga ?? 0 },
    { label: 'Manhwa (Korea)', value: data.stats.totalManhwa ?? 0 },
    { label: 'Manhua (China)', value: data.stats.totalManhua ?? 0 },
    { label: 'Total Review', value: data.stats.totalReviews ?? 0 },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Dashboard Overview</h1>
        <p className="mt-1 text-sm text-[#9EA4B4]">
          Ringkasan data konten, pengguna, dan aktivitas pengelolaan secara real-time.
        </p>
      </div>

      {/* KPI Grid */}
      <section aria-label="Statistik utama" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {statCards.map((item) => (
          <div
            key={item.label}
            className="rounded-lg border border-white/[0.08] bg-[#13151C] p-4 space-y-2"
          >
            <p className="text-xs font-medium text-[#9EA4B4]">{item.label}</p>
            <p className="font-mono-num text-2xl font-semibold text-white">{item.value}</p>
          </div>
        ))}
      </section>

      {/* Content Type & Community Breakdown */}
      <section aria-label="Rincian kategori konten" className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {breakdownCards.map((item) => (
          <div
            key={item.label}
            className="rounded-lg border border-white/[0.06] bg-[#101219] p-4 flex items-center justify-between gap-2"
          >
            <p className="text-xs font-medium text-[#9EA4B4]">{item.label}</p>
            <p className="font-mono-num text-lg font-semibold text-white">{item.value}</p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Recent Added Comics */}
        <section className="xl:col-span-7 rounded-lg border border-white/[0.08] bg-[#13151C] overflow-hidden">
          <div className="border-b border-white/[0.08] px-5 py-4">
            <h2 className="font-display text-base font-semibold text-white">
              Komik Terbaru Ditambahkan
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/[0.06] text-xs text-[#9EA4B4]">
                <tr>
                  <th className="px-5 py-3 font-medium">Komik</th>
                  <th className="px-4 py-3 font-medium">Jenis</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Chapter</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.recentMangas.map((comic) => (
                  <tr key={comic.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3">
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
                          <p className="font-medium text-white truncate max-w-[200px]">
                            {comic.title}
                          </p>
                          <p className="text-xs text-zinc-400 truncate max-w-[200px]">
                            {comic.author}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-300">{comic.type}</td>
                    <td className="px-4 py-3 text-zinc-300">{comic.status}</td>
                    <td className="px-4 py-3 text-right font-mono-num text-zinc-200">
                      {comic.chapterCount ?? 0}
                    </td>
                  </tr>
                ))}
                {data.recentMangas.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-zinc-500">
                      Belum ada komik tersimpan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Activity Log */}
        <section className="xl:col-span-5 rounded-lg border border-white/[0.08] bg-[#13151C] overflow-hidden">
          <div className="border-b border-white/[0.08] px-5 py-4">
            <h2 className="font-display text-base font-semibold text-white">
              Aktivitas Pengelolaan Konten
            </h2>
          </div>
          <div className="divide-y divide-white/[0.06] max-h-[420px] overflow-y-auto">
            {data.recentActivities.map((act) => (
              <div key={act.id} className="px-5 py-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#E11D48] font-mono-num">
                    {act.action} · {act.entityType}
                  </span>
                  <span className="text-zinc-500 font-mono-num">
                    {formatDateTime(act.createdAt)}
                  </span>
                </div>
                <p className="text-sm text-zinc-200 truncate">{act.entityName}</p>
                <p className="text-xs text-zinc-500">Oleh {act.actorName}</p>
              </div>
            ))}
            {data.recentActivities.length === 0 && (
              <p className="px-5 py-8 text-center text-sm text-zinc-500">
                Belum ada riwayat aktivitas.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
