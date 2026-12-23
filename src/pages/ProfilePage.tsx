import React, { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  Calendar,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Shield,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { validatePassword } from '../utils/validation';
import type { AuthUser, BookmarkItem, Genre, UserReadingStats } from '../types/comic';

interface ProfilePageProps {
  onNavigate: (path: string) => void;
}

interface ProfileResponse {
  user: AuthUser;
  favoriteGenres: Genre[];
  stats: UserReadingStats;
}

export function ProfilePage({ onNavigate }: ProfilePageProps) {
  const { user, loading: authLoading, refreshUser, changePassword } = useAuth();
  const { showToast } = useToast();

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [recentBookmarks, setRecentBookmarks] = useState<BookmarkItem[]>([]);
  const [name, setName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [profRes, bmRes] = await Promise.all([
        apiRequest<ProfileResponse>('/api/profile'),
        apiRequest<{ items: BookmarkItem[] }>('/api/bookmarks'),
      ]);
      setProfile(profRes);
      setName(profRes.user.name);
      setAvatarUrl(profRes.user.avatarUrl ?? '');
      setRecentBookmarks((bmRes.items ?? []).slice(0, 4));
    } catch {
      showToast('Gagal memuat profil.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    if (!authLoading) loadProfile();
  }, [authLoading, loadProfile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      showToast('Nama tampilan minimal 2 karakter.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: trimmedName,
          avatarUrl: avatarUrl.trim() || null,
        }),
      });
      setProfile((prev) => (prev ? { ...prev, user: res.user } : prev));
      await refreshUser();
      showToast('Profil berhasil diperbarui.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui profil.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);

    if (!currentPassword) {
      setPwdError('Password saat ini wajib diisi.');
      return;
    }
    const check = validatePassword(newPassword);
    if (!check.valid) {
      setPwdError(check.message ?? 'Password baru tidak memenuhi syarat.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Konfirmasi password baru tidak cocok.');
      return;
    }
    if (currentPassword === newPassword) {
      setPwdError('Password baru harus berbeda dari password saat ini.');
      return;
    }

    setChangingPwd(true);
    try {
      const msg = await changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast(msg, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mengubah password.';
      setPwdError(message);
      showToast(message, 'error');
    } finally {
      setChangingPwd(false);
    }
  };

  if (authLoading || loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12 space-y-6">
        <div className="h-10 w-48 animate-pulse rounded bg-[#141720]" />
        <div className="h-64 animate-pulse rounded-xl bg-[#141720]" />
      </main>
    );
  }

  if (!user || !profile) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-20">
        <div className="mx-auto max-w-md rounded-xl border border-white/[0.08] bg-[#13151C] p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1C202E] text-[#E11D48]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Login Diperlukan</h1>
          <p className="text-sm text-[#9EA4B4]">
            Masuk ke akun MangaToon Anda untuk melihat dan mengelola profil pengguna.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/auth')}
            className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C]"
          >
            Masuk ke Akun
          </button>
        </div>
      </main>
    );
  }

  const joined = new Date(profile.user.createdAt).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="border-b border-white/[0.08] pb-5">
        <h1 className="font-display text-3xl font-bold text-white">Profil Saya</h1>
        <p className="mt-1 text-sm text-[#9EA4B4]">
          Perbarui nama tampilan, avatar, keamanan password, dan tinjau statistik membaca akun Anda.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          {/* Account Form */}
          <section className="rounded-xl border border-white/[0.08] bg-[#13151C] p-6 space-y-6">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/[0.12] bg-[#0E1016]">
                {profile.user.avatarUrl ? (
                  <img
                    src={profile.user.avatarUrl}
                    alt={profile.user.name}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <UserIcon className="h-7 w-7 text-[#E11D48]" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-display text-lg font-bold text-white truncate">
                  {profile.user.name}
                </p>
                <p className="flex items-center gap-1.5 text-xs text-zinc-400 truncate">
                  <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {profile.user.email}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                  <span className="inline-flex items-center gap-1">
                    <Shield className="h-3.5 w-3.5 text-[#E11D48]" aria-hidden="true" />
                    {profile.user.role}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    Bergabung {joined}
                  </span>
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 border-t border-white/[0.08] pt-5">
              <div className="space-y-1.5">
                <label htmlFor="profile-name" className="block text-xs font-medium text-zinc-300">
                  Nama Tampilan
                </label>
                <input
                  id="profile-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                  maxLength={80}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] px-3.5 py-2.5 text-sm text-white focus:border-[#E11D48] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-avatar" className="block text-xs font-medium text-zinc-300">
                  URL Avatar (Opsional, HTTPS)
                </label>
                <input
                  id="profile-avatar"
                  type="url"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </form>
          </section>

          {/* Change Password Section */}
          <section className="rounded-xl border border-white/[0.08] bg-[#13151C] p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1C202E] text-[#E11D48]">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-white">Ubah Password</h2>
                <p className="mt-0.5 text-xs text-[#9EA4B4]">
                  Mengubah password akan mengeluarkan seluruh sesi aktif pada perangkat lain.
                </p>
              </div>
            </div>

            {pwdError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
              >
                {pwdError}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="profile-current-password"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Password Saat Ini
                </label>
                <div className="relative">
                  <input
                    id="profile-current-password"
                    type={showCurrentPwd ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Masukkan password saat ini"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] py-2.5 pl-3.5 pr-10 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPwd((p) => !p)}
                    aria-label={
                      showCurrentPwd ? 'Sembunyikan password saat ini' : 'Tampilkan password saat ini'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:text-white"
                  >
                    {showCurrentPwd ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-new-password"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Password Baru
                </label>
                <div className="relative">
                  <input
                    id="profile-new-password"
                    type={showNewPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 8 karakter (huruf & angka)"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] py-2.5 pl-3.5 pr-10 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPwd((p) => !p)}
                    aria-label={showNewPwd ? 'Sembunyikan password baru' : 'Tampilkan password baru'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:text-white"
                  >
                    {showNewPwd ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-confirm-password"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Konfirmasi Password Baru
                </label>
                <div className="relative">
                  <input
                    id="profile-confirm-password"
                    type={showConfirmPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] py-2.5 pl-3.5 pr-10 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPwd((p) => !p)}
                    aria-label={
                      showConfirmPwd
                        ? 'Sembunyikan konfirmasi password'
                        : 'Tampilkan konfirmasi password'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:text-white"
                  >
                    {showConfirmPwd ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={changingPwd}
                className="rounded-lg border border-white/[0.14] bg-[#1C202E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#252A3C] disabled:opacity-50"
              >
                {changingPwd ? 'Memperbarui...' : 'Perbarui Password'}
              </button>
            </form>
          </section>
        </div>

        {/* Stats & Favorite Genres */}
        <aside className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Statistik Membaca</h2>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg bg-[#0E1016] p-3">
                <dt className="text-xs text-zinc-500">Bookmark</dt>
                <dd className="mt-1 font-mono-num text-xl font-bold text-white">
                  {profile.stats.totalBookmarks}
                </dd>
              </div>
              <div className="rounded-lg bg-[#0E1016] p-3">
                <dt className="text-xs text-zinc-500">Judul Dibaca</dt>
                <dd className="mt-1 font-mono-num text-xl font-bold text-white">
                  {profile.stats.totalComicsRead}
                </dd>
              </div>
              <div className="rounded-lg bg-[#0E1016] p-3">
                <dt className="text-xs text-zinc-500">Chapter Dibaca</dt>
                <dd className="mt-1 font-mono-num text-xl font-bold text-white">
                  {profile.stats.totalChaptersRead}
                </dd>
              </div>
              <div className="rounded-lg bg-[#0E1016] p-3">
                <dt className="text-xs text-zinc-500">Aktivitas</dt>
                <dd className="mt-1 font-mono-num text-xl font-bold text-white">
                  {profile.stats.recentActivityCount}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">Genre Favorit</h2>
              <button
                type="button"
                onClick={() => onNavigate('/library?tab=genres')}
                className="text-xs font-medium text-[#E11D48] hover:text-rose-400"
              >
                Atur
              </button>
            </div>
            {profile.favoriteGenres.length === 0 ? (
              <p className="text-xs text-zinc-400">Belum ada genre favorit yang dipilih.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {profile.favoriteGenres.map((g) => (
                  <span
                    key={g.id}
                    className="rounded-md border border-white/[0.1] bg-[#0E1016] px-2.5 py-1 text-xs text-zinc-200"
                  >
                    {g.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">Bookmark Terbaru</h2>
              <button
                type="button"
                onClick={() => onNavigate('/library')}
                className="text-xs font-medium text-[#E11D48] hover:text-rose-400"
              >
                Lihat semua
              </button>
            </div>
            {recentBookmarks.length === 0 ? (
              <p className="text-xs text-zinc-400">Belum ada komik tersimpan.</p>
            ) : (
              <ul className="space-y-2">
                {recentBookmarks.map(({ bookmarkId, manga }) => (
                  <li key={bookmarkId}>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/comic/${manga.slug}`)}
                      className="flex w-full items-center gap-2 text-left text-xs text-zinc-200 hover:text-[#E11D48]"
                    >
                      <Bookmark className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                      <span className="truncate">{manga.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
