import { isValidEmail, validatePassword } from '../utils/validation.ts';

/**
 * Shared PostgreSQL advisory lock key used by both HTTP `/api/auth/admin-setup`
 * and CLI `scripts/bootstrap-admin.ts` so concurrent bootstrap attempts serialize safely.
 */
export const ADMIN_BOOTSTRAP_LOCK_KEY = 831947201;

export interface AdminBootstrapValidationResult {
  valid: boolean;
  errors: string[];
  /** Never contains password or password hash */
  sanitized?: {
    name: string;
    email: string;
    role: 'ADMIN';
  };
  /** Kept in memory solely for scrypt hashing; NEVER log or serialize this field. */
  passwordForHashing?: string;
}

/**
 * Reads and validates initial Super Admin / Administrator credentials strictly from
 * environment variables without logging or returning secrets in error messages.
 *
 * Uses role `'ADMIN'` to match the actual MangaToon database schema and authorization
 * middleware (`requireAdmin` checks `role === 'ADMIN'`).
 */
export function validateAdminBootstrapEnv(
  env: Record<string, string | undefined> = process.env,
): AdminBootstrapValidationResult {
  const errors: string[] = [];
  const rawEmail = (env['SUPER_ADMIN_EMAIL'] || '').trim().toLowerCase();
  const rawPassword = env['SUPER_ADMIN_PASSWORD'] || '';
  const rawName = (env['SUPER_ADMIN_NAME'] || 'Super Admin').trim();

  if (!rawEmail) {
    errors.push('Environment variable SUPER_ADMIN_EMAIL wajib diisi.');
  } else if (!isValidEmail(rawEmail)) {
    errors.push('Format SUPER_ADMIN_EMAIL tidak valid.');
  }

  if (!rawPassword) {
    errors.push('Environment variable SUPER_ADMIN_PASSWORD wajib diisi.');
  } else {
    const pwdCheck = validatePassword(rawPassword);
    if (!pwdCheck.valid) {
      errors.push(pwdCheck.message || 'SUPER_ADMIN_PASSWORD tidak memenuhi syarat keamanan.');
    }
  }

  if (rawName.length < 2 || rawName.length > 80) {
    errors.push('SUPER_ADMIN_NAME harus antara 2 hingga 80 karakter.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    sanitized: {
      name: rawName,
      email: rawEmail,
      role: 'ADMIN',
    },
    passwordForHashing: rawPassword,
  };
}
