# Panduan Deployment Vercel & Neon PostgreSQL — MangaToon

Panduan ini merinci langkah deployment satu project Vercel untuk **React 19 + Vite**, **Express.js (`api/index.ts`)**, dan **Neon PostgreSQL**.

> **Catatan:** Jangan hapus database Cloud SQL lama sebelum seluruh data yang diperlukan berhasil diekspor dan diverifikasi di Neon PostgreSQL.

## 1. Struktur Deployment Vercel

- `vercel.json` mengarahkan `/api`, `/api/(.*)`, `/robots.txt`, dan `/sitemap.xml` ke satu Vercel Function (`api/index.ts`), sementara semua rute SPA lainnya diarahkan ke `dist/index.html`.
- `api/index.ts` membungkus aplikasi Express dari `src/server/app.ts` tanpa `app.listen()`.
- Static assets hasil `npm run build` dilayani langsung dari `dist/` oleh Vercel CDN.

## 2. Pasang Neon PostgreSQL dari Vercel Marketplace

1. Buka Vercel Project → tab **Storage / Integrations** → **Marketplace** → pilih **Neon**.
2. Pastikan environment variable berikut otomatis terpasang pada Environment Variables:
   - `DATABASE_URL` (pooled runtime connection)
   - `DATABASE_URL_UNPOOLED` (direct migration connection)
3. Untuk Production & Preview, server menolak fallback ke mock API apabila `DATABASE_URL` kosong atau gagal terhubung.

## 3. Environment Variables Lainnya

- `ADMIN_SETUP_TOKEN` — token rahasia untuk aktivasi akun administrator pertama (hanya dibaca di backend, terkunci otomatis setelah admin pertama dibuat).
- `APP_URL` — URL publik deployment (misalnya `https://mangatoon.vercel.app`) untuk `robots.txt` dan `sitemap.xml`.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — opsional untuk email recovery password (saat belum diset, `/api/auth/forgot-password` mengembalikan `503` jujur).

## 4. Migrasi Skema & Verifikasi

```bash
# Audit sebelum migrasi (memeriksa env, region Singapore, SELECT 1, dan status DB kosong/terisi)
node scripts/verify-db-migration.mjs --audit --strict-unpooled

# Terapkan migrasi idempotent berurutan (0001, 0002, 0003, 0004)
node scripts/verify-db-migration.mjs --apply --confirm-backup --strict-unpooled
```

Daftar tabel inti yang dipertahankan: `users`, `genres`, `mangas`, `manga_genres`, `chapters`, `chapter_pages`, `bookmarks`, `activity_logs`, `user_sessions`, `password_reset_tokens`, `reading_progress`, `reading_history`, `user_genre_preferences`, `manga_ratings`, `manga_reviews`, `review_likes`, `notifications`, `content_import_logs`.

## 5. Manajemen Gambar

- Aplikasi menggunakan **URL gambar eksternal (HTTPS)** untuk Cover, Hero Background (`bannerUrl`), Avatar, dan Halaman Chapter.
- Binary upload ke filesystem lokal/GCS telah dinonaktifkan karena filesystem Vercel Function bersifat sementara (*ephemeral*).
- Admin dapat memasukkan dan mempreview URL gambar langsung di `/admin`.

## 6. Smoke Test Pasca-Deployment

```bash
node scripts/verify-staging.mjs https://<URL_VERCEL_ANDA> --require-cloud --require-admin
```
