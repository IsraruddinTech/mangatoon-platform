import { useCallback, useEffect, useState } from 'react';
import { GenreDiscoverySection } from '../components/GenreDiscoverySection';
import { apiRequest } from '../lib/api';
import type { Genre } from '../types/comic';

interface GenresResponse {
  genres: Genre[];
  totalGenres?: number;
  totalComics?: number;
}

interface GenresPageProps {
  onNavigate: (path: string) => void;
}

export function GenresPage({ onNavigate }: GenresPageProps) {
  const [genres, setGenres] = useState<Genre[]>([]);
  const [totalComics, setTotalComics] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadGenres = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<GenresResponse>('/api/genres');
      setGenres(res.genres ?? []);
      setTotalComics(typeof res.totalComics === 'number' ? res.totalComics : undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar genre.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGenres();
  }, [loadGenres]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <GenreDiscoverySection
        genres={genres}
        totalComics={totalComics}
        loading={loading}
        error={error}
        onRetry={loadGenres}
        onNavigate={onNavigate}
        asPage
      />
    </main>
  );
}
