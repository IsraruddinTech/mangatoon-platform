import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Info, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { isValidEmail, validatePassword } from '../utils/validation';

interface AuthPageProps {
  onNavigate: (path: string) => void;
}

type AuthTab = 'login' | 'register' | 'admin-setup' | 'forgot' | 'reset';

interface PasswordInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete?: string;
}

function PasswordInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-zinc-300">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          required
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] py-2.5 pl-3.5 pr-10 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Sembunyikan password' : 'Tampilkan password'}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:text-white focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
        >
          {visible ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}

export function AuthPage({ onNavigate }: AuthPageProps) {
  const {
    user,
    hasAdmin,
    requiresSetupToken,
    smtpConfigured,
    login,
    register,
    setupAdmin,
    forgotPassword,
    resetPassword,
  } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AuthTab>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    const token = params.get('token');
    if (mode === 'reset') {
      setTab('reset');
      if (token) setResetToken(token);
    } else if (mode === 'forgot') {
      setTab('forgot');
    } else if (mode === 'register') {
      setTab('register');
    }
  }, []);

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
            <button
              type="button"
              onClick={() => onNavigate('/profile')}
              className="rounded-lg border border-white/15 bg-[#1B1F2C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#242938]"
            >
              Profil & Password
            </button>
            {user.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="rounded-lg border border-white/15 bg-[#1B1F2C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#242938]"
              >
                Admin
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const showAdminSetupTab = !hasAdmin;
  const effectiveTab: AuthTab = !showAdminSetupTab && tab === 'admin-setup' ? 'login' : tab;
  const isRecoveryView = effectiveTab === 'forgot' || effectiveTab === 'reset';

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setFormError(null);
    setFormNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormNotice(null);

    if (effectiveTab === 'forgot') {
      const trimmedEmail = email.trim().toLowerCase();
      if (!isValidEmail(trimmedEmail)) {
        setFormError('Masukkan alamat email yang valid.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await forgotPassword(trimmedEmail);
        setFormNotice(res.message);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Gagal memproses permintaan reset.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (effectiveTab === 'reset') {
      if (resetToken.trim().length < 16) {
        setFormError('Masukkan token reset password yang valid.');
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
        const msg = await resetPassword({
          token: resetToken.trim(),
          password,
          confirmPassword,
        });
        showToast(msg, 'success');
        setPassword('');
        setConfirmPassword('');
        setResetToken('');
        switchTab('login');
        setFormNotice('Password berhasil diperbarui. Silakan masuk dengan password baru Anda.');
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Gagal mengatur ulang password.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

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
    if (effectiveTab === 'admin-setup' && requiresSetupToken && !setupToken.trim()) {
      setFormError('Token setup administrator wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      if (effectiveTab === 'register') {
        const created = await register(name.trim(), trimmedEmail, password, confirmPassword);
        showToast(`Registrasi berhasil. Selamat datang, ${created.name}!`, 'success');
        onNavigate('/');
      } else {
        const admin = await setupAdmin({
          name: name.trim(),
          email: trimmedEmail,
          password,
          confirmPassword,
          setupToken: setupToken.trim() || undefined,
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

  return (
    <main className="mx-auto max-w-md px-4 py-12 sm:py-16">
      <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5 text-center">
          <h1 className="font-display text-2xl font-bold text-white">
            {effectiveTab === 'login'
              ? 'Masuk ke MangaToon'
              : effectiveTab === 'register'
                ? 'Buat Akun Pembaca'
                : effectiveTab === 'forgot'
                  ? 'Lupa Password'
                  : effectiveTab === 'reset'
                    ? 'Atur Ulang Password'
                    : 'Aktivasi Administrator Awal'}
          </h1>
          <p className="text-sm text-[#9EA4B4]">
            {effectiveTab === 'login'
              ? 'Gunakan email dan password akun MangaToon Anda.'
              : effectiveTab === 'register'
                ? 'Daftar gratis untuk menyimpan komik favorit ke My Library.'
                : effectiveTab === 'forgot'
                  ? 'Ajukan pemulihan akses akun Anda.'
                  : effectiveTab === 'reset'
                    ? 'Masukkan token reset dan tentukan password baru.'
                    : 'Tetapkan akun administrator utama yang disimpan secara aman di database.'}
          </p>
        </div>

        {/* Mode Switcher */}
        {!isRecoveryView ? (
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
              onClick={() => switchTab('login')}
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
              onClick={() => switchTab('register')}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                effectiveTab === 'register'
                  ? 'bg-[#E11D48] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Daftar
            </button>
            {showAdminSetupTab && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'admin-setup'}
                onClick={() => switchTab('admin-setup')}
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
        ) : (
          <button
            type="button"
            onClick={() => switchTab('login')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Kembali ke halaman masuk
          </button>
        )}

        {effectiveTab === 'admin-setup' && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
            <p className="leading-relaxed">
              {requiresSetupToken
                ? 'Masukkan token setup administrator dari konfigurasi server untuk menetapkan akun administrator pertama.'
                : 'Belum ada akun administrator terdaftar. Formulir satu-kali ini akan mengunci otomatis secara permanen setelah administrator pertama dibuat.'}
            </p>
          </div>
        )}

        {effectiveTab === 'forgot' && !smtpConfigured && (
          <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.12] bg-[#0D0F15] p-3.5 text-xs text-zinc-300">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-[#E11D48]" aria-hidden="true" />
            <p className="leading-relaxed">
              Layanan email pemulihan password (SMTP) belum dikonfigurasi pada server. Anda dapat
              menghubungi administrator untuk reset password manual melalui panel Admin.
            </p>
          </div>
        )}

        {formNotice && (
          <div
            role="status"
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
          >
            {formNotice}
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
          {(effectiveTab === 'register' || effectiveTab === 'admin-setup') && (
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
                placeholder={
                  effectiveTab === 'admin-setup' ? 'Nama Administrator' : 'Contoh: Raka Pratama'
                }
                className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
              />
            </div>
          )}

          {effectiveTab !== 'reset' && (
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
          )}

          {effectiveTab === 'reset' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-reset-token" className="block text-xs font-medium text-zinc-300">
                Token Reset Password
              </label>
              <input
                id="auth-reset-token"
                type="text"
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                placeholder="Tempel token reset password"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F15] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
              />
            </div>
          )}

          {effectiveTab !== 'forgot' && (
            <PasswordInput
              id="auth-password"
              label={effectiveTab === 'reset' ? 'Password Baru' : 'Password'}
              value={password}
              onChange={setPassword}
              autoComplete={effectiveTab === 'login' ? 'current-password' : 'new-password'}
              placeholder={
                effectiveTab === 'login'
                  ? 'Masukkan password'
                  : 'Minimal 8 karakter (huruf & angka)'
              }
            />
          )}

          {(effectiveTab === 'register' ||
            effectiveTab === 'admin-setup' ||
            effectiveTab === 'reset') && (
            <PasswordInput
              id="auth-confirm-password"
              label="Konfirmasi Password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              placeholder="Ulangi password"
            />
          )}

          {effectiveTab === 'admin-setup' && requiresSetupToken && (
            <PasswordInput
              id="auth-setup-token"
              label="Token Setup Administrator"
              value={setupToken}
              onChange={setSetupToken}
              autoComplete="off"
              placeholder="Masukkan token setup server"
            />
          )}

          {effectiveTab === 'login' && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => switchTab('forgot')}
                className="text-xs font-medium text-[#E11D48] hover:text-rose-400"
              >
                Lupa password?
              </button>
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
                  : effectiveTab === 'forgot'
                    ? 'Ajukan Reset Password'
                    : effectiveTab === 'reset'
                      ? 'Simpan Password Baru'
                      : 'Aktifkan Akun Administrator'}
          </button>
        </form>

        {effectiveTab === 'forgot' && (
          <div className="border-t border-white/[0.08] pt-4 text-center">
            <button
              type="button"
              onClick={() => switchTab('reset')}
              className="text-xs font-medium text-zinc-400 hover:text-white"
            >
              Sudah memiliki token reset? Masukkan di sini
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
