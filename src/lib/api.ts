import { auth } from './firebase';

// In-memory Bearer token store (never written to localStorage/sessionStorage)
let sessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

async function resolveAuthHeader(): Promise<string | null> {
  if (sessionToken) {
    return `Bearer ${sessionToken}`;
  }
  const fbUser = auth.currentUser;
  if (fbUser) {
    try {
      const idToken = await fbUser.getIdToken();
      return `Bearer ${idToken}`;
    } catch {
      return null;
    }
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  const authHeader = await resolveAuthHeader();
  if (authHeader && !headers.has('Authorization')) {
    headers.set('Authorization', authHeader);
  }
  if (
    options.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers,
  });

  let data: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  }

  if (!response.ok) {
    const errorMessage =
      (data as { error?: string } | null)?.error ||
      `Permintaan gagal (status ${response.status}).`;
    throw new ApiError(errorMessage, response.status);
  }

  return data as T;
}
