import { useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BookMarked,
  FileStack,
  Images,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  Tags,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { AdminOverview } from '../components/admin/AdminOverview';
import { AdminMangas } from '../components/admin/AdminMangas';
import { AdminGenres } from '../components/admin/AdminGenres';
import { AdminChapters } from '../components/admin/AdminChapters';
import { AdminPages } from '../components/admin/AdminPages';
import { AdminUsers } from '../components/admin/AdminUsers';
import { AdminQuality } from '../components/admin/AdminQuality';
import { AdminReviews } from '../components/admin/AdminReviews';
import { AdminNotifications } from '../components/admin/AdminNotifications';

interface AdminDashboardProps {
  onNavigate: (path: string) => void;
}

type AdminSection =
  | 'overview'
  | 'mangas'
  | 'genres'
  | 'chapters'
  | 'pages'
  | 'users'
  | 'quality'
  | 'reviews'
  | 'notifications';

export function AdminDashboard({ onNavigate }: AdminDashboardProps) {
  const { user, loading, logout } = useAuth();
  const { showToast } = useToast();

  const [section, setSection] = useState<AdminSection>('overview');
  const [pagesContext, setPagesContext] = useState<{ mangaId?: number; chapterId?: number }>({});

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0C10] flex items-center justify-center text-sm text-zinc-400">
        Memverifikasi sesi administrator...
      </div>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen bg-[#0B0C10] flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-xl border border-white/[0.08] bg-[#13151C] p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1C202E] text-[#E11D48]">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Autentikasi Administrator</h1>
          <p className="text-sm text-[#9EA4B4]">
            Silakan masuk dengan akun administrator atau selesaikan aktivasi admin awal terlebih
            dahulu.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/auth')}
              className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C]"
            >
              Ke Halaman Masuk
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="rounded-lg border border-white/15 px-4 py-2.5 text-sm text-zinc-300 hover:text-white"
            >
              Beranda
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (user.role !== 'ADMIN') {
    return (
      <main className="min-h-screen bg-[#0B0C10] flex items-center justify-center px-4">
        <div
          role="alert"
          className="max-w-md w-full rounded-xl border border-rose-500/40 bg-[#13151C] p-8 text-center space-y-4"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/15 text-rose-400">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">403 — Akses Ditolak</h1>
          <p className="text-sm text-[#9EA4B4]">
            Akun Anda ({user.email}) terdaftar dengan role{' '}
            <span className="font-mono-num text-white">{user.role}</span> dan tidak memiliki izin
            untuk mengakses Dashboard Administrator.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C]"
          >
            Kembali ke Beranda
          </button>
        </div>
      </main>
    );
  }

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'mangas', label: 'Komik', icon: BookMarked },
    { id: 'genres', label: 'Genre', icon: Tags },
    { id: 'chapters', label: 'Chapter', icon: FileStack },
    { id: 'pages', label: 'Halaman Gambar', icon: Images },
    { id: 'quality', label: 'Kualitas Konten', icon: ShieldCheck },
    { id: 'reviews', label: 'Moderasi Review', icon: MessageSquare },
    { id: 'notifications', label: 'Notifikasi', icon: Bell },
    { id: 'users', label: 'Pengguna', icon: Users },
  ];

  const currentLabel = navItems.find((n) => n.id === section)?.label ?? 'Overview';

  const handleLogout = async () => {
    await logout();
    showToast('Keluar dari sesi administrator.', 'info');
    onNavigate('/');
  };

  return (
    <div className="min-h-screen bg-[#0B0C10] text-[#F4F4F6] flex flex-col lg:flex-row">
      {/* Sidebar Workspace Navigation */}
      <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#0F1118] flex flex-col">
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08]">
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              setSection('overview');
            }}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap"
          >
            Manga<span className="text-[#E11D48]">Toon</span> Admin
          </a>
        </div>

        <nav
          aria-label="Navigasi dashboard admin"
          className="flex lg:flex-col gap-1 p-3 overflow-x-auto lg:overflow-visible flex-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#E11D48] text-white'
                    : 'text-[#A1A6B5] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex flex-col gap-2 border-t border-white/[0.08] p-4">
          <div className="text-xs">
            <p className="font-semibold text-white truncate">{user.name}</p>
            <p className="text-zinc-500 truncate">{user.email}</p>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.05] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Situs Utama
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar dari admin"
              className="inline-flex items-center justify-center rounded-lg border border-white/[0.1] p-2 text-rose-400 hover:bg-rose-500/10"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-white/[0.08] bg-[#0D0F15] px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="text-sm text-[#9EA4B4] truncate">
            <span>Admin</span>
            <span className="mx-2 text-zinc-600">/</span>
            <span className="font-semibold text-white">{currentLabel}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="lg:hidden rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-zinc-200"
            >
              Situs Utama
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-300"
            >
              Keluar
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-7xl w-full mx-auto">
          {section === 'overview' && <AdminOverview />}
          {section === 'mangas' && <AdminMangas />}
          {section === 'genres' && <AdminGenres />}
          {section === 'chapters' && (
            <AdminChapters
              onManagePages={(mangaId, chapterId) => {
                setPagesContext({ mangaId, chapterId });
                setSection('pages');
              }}
            />
          )}
          {section === 'pages' && (
            <AdminPages
              initialMangaId={pagesContext.mangaId}
              initialChapterId={pagesContext.chapterId}
            />
          )}
          {section === 'quality' && <AdminQuality />}
          {section === 'reviews' && <AdminReviews />}
          {section === 'notifications' && <AdminNotifications />}
          {section === 'users' && <AdminUsers />}
        </main>
      </div>
    </div>
  );
}
