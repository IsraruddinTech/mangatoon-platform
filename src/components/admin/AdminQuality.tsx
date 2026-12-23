import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { CoverImage } from '../CoverImage';
import { apiRequest } from '../../lib/api';
import type { AdminQualityItem } from '../../types/comic';

interface QualityResponse {
  summary: {
    totalComics: number;
    withIssues: number;
    cleanCount: number;
  };
  items: AdminQualityItem[];
}

export function AdminQuality() {
  const [data, setData] = useState<QualityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'issues'>('issues');
  const [error, setError] = useState<string | null>(null);

  const loadQuality = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<QualityResponse>('/api/admin/quality');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat audit kualitas konten.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQuality();
  }, [loadQuality]);

  const rows = (data?.items ?? []).filter((item) =>
    filter === 'issues' ? item.issues.length > 0 : true,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Audit Kualitas Konten</h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Deteksi otomatis komik tanpa cover, sinopsis, genre, author, atau status publikasi
            yang perlu ditinjau.
          </p>
        </div>
        <button
          type="button"
          onClick={loadQuality}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#13151C] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Muat Ulang
        </button>
      </div>

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-lg border border-white/[0.08] bg-[#13151C] p-4">
            <p className="text-xs text-[#9EA4B4]">Total Komik Diaudit</p>
            <p className="mt-1 font-mono-num text-2xl font-semibold text-white">
              {data.summary.totalComics}
            </p>
          </div>
          <div className="rounded-lg border border-amber-500/30 bg-[#13151C] p-4">
            <p className="text-xs text-amber-300">Perlu Tinjauan</p>
            <p className="mt-1 font-mono-num text-2xl font-semibold text-white">
              {data.summary.withIssues}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-500/30 bg-[#13151C] p-4">
            <p className="text-xs text-emerald-300">Lengkap &amp; Sehat</p>
            <p className="mt-1 font-mono-num text-2xl font-semibold text-white">
              {data.summary.cleanCount}
            </p>
          </div>
        </div>
      )}

      <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#13151C] p-1 gap-1">
        <button
          type="button"
          onClick={() => setFilter('issues')}
          className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
            filter === 'issues' ? 'bg-[#E11D48] text-white' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Perlu Tinjauan
        </button>
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
            filter === 'all' ? 'bg-[#E11D48] text-white' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Semua Komik
        </button>
      </div>

      {loading ? (
        <div className="h-48 animate-pulse rounded-lg bg-[#13151C]" />
      ) : error ? (
        <div className="rounded-lg border border-rose-500/30 bg-[#13151C] p-6 text-sm text-rose-300">
          {error}
        </div>
      ) : (
        <div className="rounded-lg border border-white/[0.08] bg-[#13151C] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/[0.08] text-xs text-[#9EA4B4]">
                <tr>
                  <th className="px-5 py-3 font-medium">Komik</th>
                  <th className="px-4 py-3 font-medium">Jenis</th>
                  <th className="px-4 py-3 font-medium">Status Impor</th>
                  <th className="px-4 py-3 font-medium text-right">Chapter</th>
                  <th className="px-5 py-3 font-medium">Temuan Kualitas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {rows.map((item) => (
                  <tr key={item.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-11 w-8 shrink-0 overflow-hidden rounded bg-[#0E1017]">
                          <CoverImage
                            src={item.coverUrl}
                            alt={item.title}
                            showFallbackTitle={false}
                            iconClassName="h-4 w-4 text-zinc-500"
                            className="h-full w-full object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-white truncate max-w-[200px]">
                            {item.title}
                          </p>
                          <p className="text-xs text-zinc-500 truncate">
                            {item.sourceProvider || 'manual'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-300">{item.type}</td>
                    <td className="px-4 py-3 text-xs font-mono-num text-zinc-300">
                      {item.importStatus}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num text-zinc-200">
                      {item.chapterCount}
                    </td>
                    <td className="px-5 py-3">
                      {item.issues.length === 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Lengkap
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {item.issues.map((issue) => (
                            <span
                              key={issue}
                              className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200"
                            >
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              {issue}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-zinc-400">
                      Tidak ada komik yang memerlukan tinjauan saat ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
