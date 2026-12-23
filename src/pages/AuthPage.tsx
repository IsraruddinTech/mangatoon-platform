import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { isValidEmail, validatePassword } from '../utils/validation';

interface AuthPageProps {
  onNavigate: (path: string) => void;
}

type AuthTab = 'login' | 'register' | 'admin-setup';

export function AuthPage({ onNavigate }: AuthPageProps) {
  const { user, hasAdmin, requiresPasscode, login, register, setupAdmin, loginWithGoogle } =
    useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AuthTab>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (user) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-8 text-center space-y-5">
          <h1 className="font-display text-2xl font-bold text-white">Anda Sudah Masuk</h1>
          <p className="text-sm text-[#A1A6B5]">
            Masuk sebagai <span className="text-white font-semibold">{user.name}</span> ({user.email}
            ) — Role: <span className="font-mono-num text-[#E11D48]">{user.role}</span>
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/library')}
              className="rounded-lg bg-[#E11D48] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C]"
            >
              Buka My Library
            </button>
            {user.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="rounded-lg border border-white/15 bg-[#1B1F2C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#242938]"
              >
                Admin Dashboard
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const showAdminSetupTab = !hasAdmin;
  const effectiveTab: AuthTab = !showAdminSetupTab && tab === 'admin-setup' ? 'login' : tab;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!isValidEmail(trimmedEmail)) {
      setFormError('Masukkan alamat email yang valid.');
      return;
    }

    if (effectiveTab === 'login') {
      if (!password) {
        setFormError('Password wajib diisi.');
        return;
      }
      setSubmitting(true);
      try {
        const loggedIn = await login(trimmedEmail, password);
        showToast(`Selamat datang kembali, ${loggedIn.name}!`, 'success');
        onNavigate(loggedIn.role === 'ADMIN' ? '/admin' : '/');
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Login gagal.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Register or First-Run Admin Setup validation
    if (name.trim().length < 2) {
      setFormError('Nama lengkap minimal 2 karakter.');
      return;
    }
    const pwdResult = validatePassword(password);
    if (!pwdResult.valid) {
      setFormError(pwdResult.message ?? 'Password tidak memenuhi syarat.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Konfirmasi password tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      if (effectiveTab === 'register') {
        const created = await register(name.trim(), trimmedEmail, password);
        showToast(`Registrasi berhasil. Selamat datang, ${created.name}!`, 'success');
        onNavigate('/');
      } else {
        const admin = await setupAdmin({
          name: name.trim(),
          email: trimmedEmail,
          password,
          passcode: passcode.trim() || undefined,
        });
        showToast(`Akun administrator ${admin.email} berhasil diaktifkan!`, 'success');
        onNavigate('/admin');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Permintaan gagal diproses.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setFormError(null);
    setSubmitting(true);
    try {
      const signedUser = await loginWithGoogle();
      showToast(`Masuk dengan Google sebagai ${signedUser.name}.`, 'success');
      onNavigate(signedUser.role === 'ADMIN' ? '/admin' : '/');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal masuk menggunakan akun Google.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-md px-4 py-12 sm:py-16">
      <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5 text-center">
          <h1 className="font-display text-2xl font-bold text-white">
            {effectiveTab === 'login'
              ? 'Masuk ke MangaToon'
              : effectiveTab === 'register'
                ? 'Buat Akun Pembaca'
                : 'Aktivasi Administrator Awal'}
          </h1>
          <p className="text-sm text-[#9EA4B4]">
            {effectiveTab === 'login'
              ? 'Akses bookmark pribadi atau dashboard administrator.'
              : effectiveTab === 'register'
                ? 'Daftar gratis untuk menyimpan komik favorit ke My Library.'
                : 'Tetapkan akun administrator utama yang disimpan secara aman di database.'}
          </p>
        </div>

        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Pilihan autentikasi"
          className="grid gap-1 rounded-lg bg-[#0D0F15] p-1 border border-white/[0.06]"
          style={{ gridTemplateColumns: showAdminSetupTab ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'login'}
            onClick={() => {
              setTab('login');
              setFormError(null);
            }}
            className={`rounded-md py-2 text-xs font-semibold transition-colors ${
              effectiveTab === 'login' ? 'bg-[#E11D48] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Masuk
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'register'}
            onClick={() => {
              setTab('register');
              setFormError(null);
            }}
            className={`rounded-md py-2 text-xs font-semibold transition-colors ${
              effectiveTab === 'register' ? 'bg-[#E11D48] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Daftar
          </button>
          {showAdminSetupTab && (
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'admin-setup'}
              onClick={() => {
                setTab('admin-setup');
                setFormError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                effectiveTab === 'admin-setup'
                  ? 'bg-[#E11D48] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Setup Admin
            </button>
          )}
        </div>

        {effectiveTab === 'admin-setup' && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
            <p className="leading-relaxed">
              {requiresPasscode
                ? 'Masukkan passcode aktivasi dari konfigurasi server untuk menetapkan akun administrator pertama.'
                : 'Belum ada akun administrator terdaftar. Formulir satu-kali ini akan mengunci otomatis setelah akun administrator pertama dibuat.'}
            </p>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {effectiveTab !== 'login' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="block text-xs font-medium text-zinc-300">
                Nama Lengkap
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={effectiveTab === 'admin-setup' ? 'Nama Administrator' : 'Contoh: Raka Pratama'}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-300">
              Alamat Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@email.com"
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-300">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              autoComplete={effectiveTab === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={effectiveTab === 'login' ? 'Masukkan password' : 'Minimal 8 karakter (huruf & angka)'}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
            />
          </div>

          {effectiveTab !== 'login' && (
            <div className="space-y-1.5">
              <label
                htmlFor="auth-confirm-password"
                className="block text-xs font-medium text-zinc-300"
              >
                Konfirmasi Password
              </label>
              <input
                id="auth-confirm-password"
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi password"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
              />
            </div>
          )}

          {effectiveTab === 'admin-setup' && requiresPasscode && (
            <div className="space-y-1.5">
              <label htmlFor="auth-passcode" className="block text-xs font-medium text-zinc-300">
                Passcode Aktivasi Server
              </label>
              <input
                id="auth-passcode"
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Masukkan passcode aktivasi"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-[#E11D48] py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors disabled:opacity-50"
          >
            {submitting
              ? 'Memproses...'
              : effectiveTab === 'login'
                ? 'Masuk'
                : effectiveTab === 'register'
                  ? 'Daftar Sekarang'
                  : 'Aktifkan Akun Administrator'}
          </button>
        </form>

        {effectiveTab !== 'admin-setup' && (
          <>
            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-white/[0.08]" />
              <span className="mx-3 shrink text-xs text-zinc-500">atau</span>
              <div className="flex-grow border-t border-white/[0.08]" />
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleSignIn}
              className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-white/[0.12] bg-[#181B26] py-2.5 text-sm font-medium text-white hover:bg-[#202433] transition-colors disabled:opacity-50"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.86-3c-.98.66-2.23 1.06-3.42 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
              </svg>
              Lanjutkan dengan Google
            </button>
          </>
        )}
      </div>
    </main>
  );
}
