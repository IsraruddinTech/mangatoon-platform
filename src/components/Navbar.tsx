import React, { useState } from 'react';
import {
  Bookmark,
  LogOut,
  Menu,
  Search,
  Shield,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

interface NavbarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

export function Navbar({ currentPath, onNavigate }: NavbarProps) {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const navItems = [
    { label: 'Home', path: '/' },
    { label: 'Explore', path: '/explore' },
    { label: 'Popular', path: '/explore?sort=popular' },
    { label: 'Latest', path: '/explore?sort=latest' },
    { label: 'Genre', path: '/#genres' },
  ];

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    setMobileMenuOpen(false);
    if (q) {
      onNavigate(`/explore?q=${encodeURIComponent(q)}`);
    } else {
      onNavigate('/explore');
    }
  };

  const handleNavClick = (path: string) => {
    setMobileMenuOpen(false);
    if (path === '/#genres') {
      if (currentPath !== '/') {
        onNavigate('/');
        window.setTimeout(() => {
          document.getElementById('genres')?.scrollIntoView({ behavior: 'smooth' });
        }, 120);
      } else {
        document.getElementById('genres')?.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }
    onNavigate(path);
  };

  const handleLogout = async () => {
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
    await logout();
    showToast('Anda telah keluar dari akun.', 'info');
    if (currentPath.startsWith('/admin')) {
      onNavigate('/');
    }
  };

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-white/[0.08] bg-[#0B0C10]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Brand wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48] rounded"
        >
          Manga<span className="text-[#E11D48]">Toon</span>
        </a>

        {/* Zone 2: Primary navigation + search */}
        <div className="hidden lg:flex items-center gap-7 flex-1 justify-center">
          <nav aria-label="Navigasi utama" className="flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => {
              const isActive =
                item.path === '/'
                  ? currentPath === '/'
                  : item.path === '/explore'
                    ? currentPath === '/explore'
                    : currentPath === item.path;
              return (
                <a
                  key={item.label}
                  href={item.path}
                  onClick={(e) => {
                    e.preventDefault();
                    handleNavClick(item.path);
                  }}
                  className={`whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
                    isActive
                      ? 'text-white border-[#E11D48]'
                      : 'text-[#A1A6B5] border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <form onSubmit={handleSearch} className="relative w-64 xl:w-72 shrink-0" role="search">
            <label htmlFor="navbar-search" className="sr-only">
              Cari komik
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              id="navbar-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul atau author..."
              className="w-full rounded-lg border border-white/[0.1] bg-[#141720] py-2 pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
            />
          </form>
        </div>

        {/* Zone 3: Primary action / Account */}
        <div className="hidden lg:flex items-center gap-3 shrink-0 relative">
          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                className="flex items-center gap-2.5 rounded-lg border border-white/[0.1] bg-[#141720] px-3.5 py-2 text-sm font-medium text-white hover:border-white/20 transition-colors whitespace-nowrap shrink-0"
              >
                <UserIcon className="h-4 w-4 text-[#E11D48]" aria-hidden="true" />
                <span className="max-w-[120px] truncate">{user.name}</span>
              </button>

              {userMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 rounded-lg border border-white/[0.1] bg-[#141720] py-1.5 shadow-2xl shadow-black/60"
                >
                  <div className="px-3.5 py-2 border-b border-white/[0.08]">
                    <p className="text-sm font-semibold text-white truncate">{user.name}</p>
                    <p className="text-xs text-zinc-400 truncate">{user.email}</p>
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onNavigate('/library');
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-zinc-200 hover:bg-white/[0.06] transition-colors"
                  >
                    <Bookmark className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                    My Library
                  </button>

                  {user.role === 'ADMIN' && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onNavigate('/admin');
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-zinc-200 hover:bg-white/[0.06] transition-colors"
                    >
                      <Shield className="h-4 w-4 text-[#E11D48]" aria-hidden="true" />
                      Admin Dashboard
                    </button>
                  )}

                  <div className="my-1 border-t border-white/[0.08]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-rose-400 hover:bg-white/[0.06] transition-colors"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Keluar
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('/auth')}
              className="rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Masuk
            </button>
          )}
        </div>

        {/* Mobile menu trigger */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-label={mobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
          aria-expanded={mobileMenuOpen}
          className="lg:hidden inline-flex h-11 w-11 items-center justify-center rounded-lg border border-white/[0.1] bg-[#141720] text-zinc-200 hover:text-white"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile slide-down drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-b border-white/[0.08] bg-[#101219] px-4 pb-5 pt-4 space-y-4">
          <form onSubmit={handleSearch} className="relative" role="search">
            <label htmlFor="mobile-search" className="sr-only">
              Cari komik
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              id="mobile-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul atau author..."
              className="w-full rounded-lg border border-white/[0.1] bg-[#161923] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none"
            />
          </form>

          <nav aria-label="Navigasi mobile" className="flex flex-col gap-1">
            {navItems.map((item) => (
              <a
                key={item.label}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleNavClick(item.path);
                }}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-200 hover:bg-white/[0.06]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="border-t border-white/[0.08] pt-3 flex flex-col gap-2">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('/library');
                  }}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-200 hover:bg-white/[0.06]"
                >
                  <Bookmark className="h-4 w-4 text-zinc-400" />
                  My Library
                </button>
                {user.role === 'ADMIN' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate('/admin');
                    }}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-200 hover:bg-white/[0.06]"
                  >
                    <Shield className="h-4 w-4 text-[#E11D48]" />
                    Admin Dashboard
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-rose-400 hover:bg-white/[0.06]"
                >
                  <LogOut className="h-4 w-4" />
                  Keluar ({user.name})
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('/auth');
                }}
                className="w-full rounded-lg bg-[#E11D48] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C]"
              >
                Masuk / Daftar
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
