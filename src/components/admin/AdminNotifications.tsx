import React, { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import type { AdminUserItem } from '../../types/comic';

export function AdminNotifications() {
  const { showToast } = useToast();
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [targetUserId, setTargetUserId] = useState<string>('');
  const [type, setType] = useState<
    'SYSTEM' | 'CHAPTER_UPDATE' | 'BOOKMARK_UPDATE' | 'REVIEW_MODERATION'
  >('SYSTEM');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiRequest<{ items: AdminUserItem[] }>('/api/admin/users')
      .then((res) => setUsers(res.items ?? []))
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const payload: Record<string, unknown> = {
        type,
        title: title.trim(),
        message: message.trim(),
        linkUrl: linkUrl.trim() || null,
      };
      if (targetUserId) {
        payload.userId = Number.parseInt(targetUserId, 10);
      } else {
        payload.broadcast = true;
      }

      const res = await apiRequest<{ sentCount?: number }>('/api/admin/notifications', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast(
        `Notifikasi terkirim ke ${res.sentCount ?? (targetUserId ? 1 : users.length)} pengguna.`,
        'success',
      );
      setTitle('');
      setMessage('');
      setLinkUrl('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengirim notifikasi.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Kirim Notifikasi</h1>
        <p className="mt-1 text-sm text-[#9EA4B4]">
          Sampaikan pengumuman sistem atau pembaruan chapter kepada semua pembaca atau pengguna
          tertentu.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-white/[0.08] bg-[#13151C] p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="notif-target" className="block text-xs text-zinc-400">
              Penerima
            </label>
            <select
              id="notif-target"
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="">Semua Pengguna (Broadcast)</option>
              {users.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="notif-type" className="block text-xs text-zinc-400">
              Kategori Notifikasi
            </label>
            <select
              id="notif-type"
              value={type}
              onChange={(e) =>
                setType(
                  e.target.value as
                    | 'SYSTEM'
                    | 'CHAPTER_UPDATE'
                    | 'BOOKMARK_UPDATE'
                    | 'REVIEW_MODERATION',
                )
              }
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="SYSTEM">Sistem / Pengumuman</option>
              <option value="CHAPTER_UPDATE">Update Chapter</option>
              <option value="BOOKMARK_UPDATE">Update Bookmark</option>
              <option value="REVIEW_MODERATION">Moderasi Review</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="notif-title" className="block text-xs text-zinc-400">
            Judul Notifikasi *
          </label>
          <input
            id="notif-title"
            type="text"
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contoh: Pembaruan Koleksi Minggu Ini"
            className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="notif-message" className="block text-xs text-zinc-400">
            Isi Pesan *
          </label>
          <textarea
            id="notif-message"
            required
            rows={4}
            maxLength={600}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Tulis informasi yang jelas dan ringkas untuk pembaca..."
            className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="notif-link" className="block text-xs text-zinc-400">
            Tautan Internal (Opsional, diawali /)
          </label>
          <input
            id="notif-link"
            type="text"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="/explore atau /comic/one-piece"
            className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3 py-2 text-sm text-white focus:border-[#E11D48] focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={sending}
          className="inline-flex items-center gap-2 rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          {sending ? 'Mengirim...' : 'Kirim Notifikasi'}
        </button>
      </form>
    </div>
  );
}
