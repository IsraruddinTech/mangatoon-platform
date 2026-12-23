import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createMockApiRouter } from './mockApi.ts';

async function withMockServer(
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/api', createMockApiRouter(false));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind ephemeral port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

async function reqJson(
  baseUrl: string,
  path: string,
  opts: RequestInit = {},
) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, headers: res.headers, body };
}

test('auth lifecycle (mock API): register, duplicate check, login, session, logout revocation, change-password, admin-setup lock, CSRF, forgot-password', async () => {
  const prevToken = process.env['ADMIN_SETUP_TOKEN'];
  process.env['ADMIN_SETUP_TOKEN'] = 'test-setup-token-2026';

  try {
    await withMockServer(async (baseUrl) => {
      // 1. Auth status never exposes token
      const status0 = await reqJson(baseUrl, '/api/auth/status');
      assert.equal(status0.status, 200);
      assert.equal(status0.body['hasAdmin'], false);
      assert.equal(status0.body['requiresSetupToken'], true);
      assert.equal('setupToken' in status0.body, false);
      assert.equal(status0.body['smtpConfigured'], false);

      // 2. Register new reader (forced USER role even if client passes role: ADMIN)
      const reg = await reqJson(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Raka Pembaca',
          email: 'raka@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
          role: 'ADMIN',
        }),
      });
      assert.equal(reg.status, 201);
      const userObj = reg.body['user'] as Record<string, unknown>;
      assert.equal(userObj['role'], 'USER');
      const userToken = String(reg.body['token']);
      assert.ok(userToken.length >= 40);
      assert.ok((reg.headers.get('set-cookie') || '').includes('HttpOnly'));

      // 3. Duplicate email rejected
      const dup = await reqJson(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Raka Duplicate',
          email: 'raka@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
        }),
      });
      assert.equal(dup.status, 409);

      // 4. Generic error on wrong password or unknown email
      const badPwd = await reqJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'raka@example.com', password: 'WrongPassword1' }),
      });
      const unknownEmail = await reqJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'nobody@example.com', password: 'WrongPassword1' }),
      });
      assert.equal(badPwd.status, 401);
      assert.equal(unknownEmail.status, 401);
      assert.equal(badPwd.body['error'], unknownEmail.body['error']);

      // 5. Protected /api/admin/overview forbidden for USER
      const forbiddenAdmin = await reqJson(baseUrl, '/api/admin/overview', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      assert.equal(forbiddenAdmin.status, 403);

      // 6. Cookie-based mutation without CSRF header/origin is rejected
      const csrfFail = await reqJson(baseUrl, '/api/auth/logout', {
        method: 'POST',
        headers: { Cookie: `mt_session=${encodeURIComponent(userToken)}` },
      });
      assert.equal(csrfFail.status, 403);

      // 7. Logout revokes session token immediately
      const logoutOk = await reqJson(baseUrl, '/api/auth/logout', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${userToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      assert.equal(logoutOk.status, 200);

      const afterLogout = await reqJson(baseUrl, '/api/auth/me', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      assert.equal(afterLogout.status, 401);

      // 8. Re-login and change password rotates session & revokes old token
      const login1 = await reqJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'raka@example.com', password: 'Password123' }),
      });
      assert.equal(login1.status, 200);
      const oldToken = String(login1.body['token']);

      const chg = await reqJson(baseUrl, '/api/auth/change-password', {
        method: 'POST',
        headers: { Authorization: `Bearer ${oldToken}` },
        body: JSON.stringify({
          currentPassword: 'Password123',
          newPassword: 'NewPassword456',
          confirmPassword: 'NewPassword456',
        }),
      });
      assert.equal(chg.status, 200);
      const rotatedToken = String(chg.body['token']);
      assert.notEqual(rotatedToken, oldToken);

      assert.equal(
        (await reqJson(baseUrl, '/api/auth/me', { headers: { Authorization: `Bearer ${oldToken}` } }))
          .status,
        401,
      );
      assert.equal(
        (
          await reqJson(baseUrl, '/api/auth/me', {
            headers: { Authorization: `Bearer ${rotatedToken}` },
          })
        ).status,
        200,
      );

      // 9. Forgot password reports SMTP unconfigured honestly (never fakes email delivery)
      const forgot = await reqJson(baseUrl, '/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: 'raka@example.com' }),
      });
      assert.equal(forgot.status, 503);
      assert.equal(forgot.body['smtpConfigured'], false);
      assert.equal(forgot.body['emailSent'], false);

      // 10. Admin setup rejects wrong token, succeeds with valid token, then locks permanently
      const badSetup = await reqJson(baseUrl, '/api/auth/admin-setup', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Admin Utama',
          email: 'admin@example.com',
          password: 'AdminPassword1',
          confirmPassword: 'AdminPassword1',
          setupToken: 'wrong-token',
        }),
      });
      assert.equal(badSetup.status, 403);

      const goodSetup = await reqJson(baseUrl, '/api/auth/admin-setup', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Admin Utama',
          email: 'admin@example.com',
          password: 'AdminPassword1',
          confirmPassword: 'AdminPassword1',
          setupToken: 'test-setup-token-2026',
        }),
      });
      assert.equal(goodSetup.status, 201);
      const adminToken = String(goodSetup.body['token']);

      const lockedSetup = await reqJson(baseUrl, '/api/auth/admin-setup', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Second Admin',
          email: 'admin2@example.com',
          password: 'AdminPassword2',
          confirmPassword: 'AdminPassword2',
          setupToken: 'test-setup-token-2026',
        }),
      });
      assert.equal(lockedSetup.status, 403);

      // 11. Admin can access /api/admin/overview and reset user password (revoking user's session)
      const overview = await reqJson(baseUrl, '/api/admin/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(overview.status, 200);

      const resetRes = await reqJson(baseUrl, `/api/admin/users/${String(userObj['id'])}/reset-password`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ newPassword: 'AdminSetPassword9' }),
      });
      assert.equal(resetRes.status, 200);
      assert.equal(
        (
          await reqJson(baseUrl, '/api/auth/me', {
            headers: { Authorization: `Bearer ${rotatedToken}` },
          })
        ).status,
        401,
      );
      const loginAfterReset = await reqJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'raka@example.com', password: 'AdminSetPassword9' }),
      });
      assert.equal(loginAfterReset.status, 200);
    });
  } finally {
    if (prevToken === undefined) {
      delete process.env['ADMIN_SETUP_TOKEN'];
    } else {
      process.env['ADMIN_SETUP_TOKEN'] = prevToken;
    }
  }
});
