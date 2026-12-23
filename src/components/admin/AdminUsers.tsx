import React, { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Search, UserCheck, UserX, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { validatePassword } from '../../utils/validation';
import type { AdminUserItem } from '../../types/comic';

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function AdminUsers() {
  const { user: currentUser } = useAuth();
  const { showToast } = useToast();
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [resetTarget, setResetTarget] = useState<AdminUserItem | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);

  const loadUsers = useCallback(
    async (search = '') => {
      setLoading(true);
      try {
        const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
        const res = await apiRequest<{ items: AdminUserItem[] }>(`/api/admin/users${qs}`);
        setUsers(res.items);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat pengguna.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    loadUsers(query);
  };

  const handleToggleStatus = async (target: AdminUserItem) => {
    setBusyId(target.id);
    try {
      const nextStatus = !target.isActive;
      const res = await apiRequest<{ user: AdminUserItem }>(
        `/api/admin/users/${target.id}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isActive: nextStatus }),
        },
      );
      setUsers((prev) =>
        prev.map((u) => (u.id === target.id ? { ...u, isActive: res.user.isActive } : u)),
      );
      showToast(
        `Akun ${target.name} berhasil ${nextStatus ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'info',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui status.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openResetModal = (target: AdminUserItem) => {
    setResetTarget(target);
    setNewPassword('');
    setShowNewPassword(false);
    setResetError(null);
  };

  const handleAdminResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);

    const check = validatePassword(newPassword);
    if (!check.valid) {
      setResetError(check.message ?? 'Password baru tidak memenuhi syarat.');
      return;
    }

    setResetSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/users/${resetTarget.id}/reset-password`,
        {
          method: 'POST',
          body: JSON.stringify({ newPassword }),
        },
      );
      showToast(res.message, 'success');
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Gagal mengatur ulang password.');
    } finally {
      setResetSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Manajemen Pengguna</h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Pantau akun terdaftar, kelola status aktif, dan bantu reset password pengguna bila
            dibutuhkan. Password selalu terenkripsi dan tidak pernah ditampilkan.
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <label htmlFor="admin-user-search" className="sr-only">
              Cari pengguna
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              id="admin-user-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama atau email..."
              className="w-full rounded-lg border border-white/[0.1] bg-[#13151C] py-2 pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE123C]"
          >
            Cari
          </button>
        </form>
      </div>

      <div className="rounded-lg border border-white/[0.08] bg-[#13151C] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/[0.08] text-xs text-[#9EA4B4]">
              <tr>
                <th className="px-5 py-3.5 font-medium">Pengguna</th>
                <th className="px-4 py-3.5 font-medium">Role</th>
                <th className="px-4 py-3.5 font-medium">Status</th>
                <th className="px-4 py-3.5 font-medium text-right">Bookmark</th>
                <th className="px-4 py-3.5 font-medium">Terdaftar</th>
                <th className="px-5 py-3.5 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-zinc-500">
                    Memuat daftar pengguna...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-zinc-500">
                    Tidak ada pengguna yang cocok.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  return (
                    <tr key={u.id} className="hover:bg-white/[0.02]">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-white">{u.name}</p>
                        <p className="text-xs text-zinc-400">{u.email}</p>
                      </td>
                      <td className="px-4 py-3.5 font-mono-num text-xs font-semibold text-zinc-200">
                        {u.role}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-medium">
                        <span className={u.isActive ? 'text-emerald-400' : 'text-rose-400'}>
                          {u.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-num text-zinc-200">
                        {u.bookmarkCount}
                      </td>
                      <td className="px-4 py-3.5 font-mono-num text-xs text-zinc-400">
                        {formatDate(u.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openResetModal(u)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.06] whitespace-nowrap"
                          >
                            <KeyRound className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                            Reset Password
                          </button>
                          <button
                            type="button"
                            disabled={busyId === u.id || isSelf}
                            onClick={() => handleToggleStatus(u)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.06] disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            {u.isActive ? (
                              <>
                                <UserX className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                                Nonaktifkan
                              </>
                            ) : (
                              <>
                                <UserCheck
                                  className="h-3.5 w-3.5 text-emerald-400"
                                  aria-hidden="true"
                                />
                                Aktifkan
                              </>
                            )}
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

      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#13151C] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="reset-modal-title" className="font-display text-lg font-bold text-white">
                  Reset Password Pengguna
                </h2>
                <p className="mt-0.5 text-xs text-[#9EA4B4]">
                  {resetTarget.name} ({resetTarget.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Tutup dialog"
                className="rounded p-1 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs text-zinc-300 leading-relaxed">
              Password baru akan langsung di-hash dan seluruh sesi login lama pengguna akan
              dikeluarkan.
            </p>

            {resetError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                {resetError}
              </div>
            )}

            <form onSubmit={handleAdminResetPassword} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-reset-pwd"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Password Baru
                </label>
                <div className="relative">
                  <input
                    id="admin-reset-pwd"
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 8 karakter (huruf & angka)"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] py-2.5 pl-3.5 pr-10 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((p) => !p)}
                    aria-label={showNewPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:text-white"
                  >
                    {showNewPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg border border-white/[0.12] px-4 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/[0.06]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={resetSubmitting}
                  className="rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
                >
                  {resetSubmitting ? 'Menyimpan...' : 'Simpan Password Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
