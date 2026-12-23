# MangaToon Platform

Platform katalog & pembaca komik (Manga, Manhwa, Manhua) dalam **satu repository dan satu Vercel project**:

- **Frontend:** React 19 + Vite + TypeScript + Tailwind CSS
- **Backend:** Express.js berjalan di atas **Vercel Functions** (`api/index.ts` → `src/server/app.ts`)
- **Database:** **Neon PostgreSQL** melalui Vercel Marketplace
- **ORM:** Drizzle ORM (`src/db/schema.ts`)
- **Gambar:** URL gambar eksternal yang valid dan diizinkan (`HTTPS`) dengan preview di Admin Dashboard
- **Hosting:** Vercel (frontend + backend dalam satu deployment)

Tidak menggunakan Firebase, Firestore, Firebase Auth, Google Cloud Run, Google Cloud SQL, atau Google Cloud Storage.

## Menjalankan Secara Lokal (Development)

```bash
npm install
npm run dev
```

Saat development lokal, bila `DATABASE_URL` belum disetel, backend berjalan dengan **mock API in-memory** untuk pengujian UI. Pada **Vercel Preview/Production**, `APP_ENV=staging`, atau `NODE_ENV=production`, server menerapkan kebijakan **fail-closed** dan menolak berjalan tanpa `DATABASE_URL` Neon PostgreSQL yang valid.

Perintah lainnya:

- `npm run build` — Build frontend Vite ke `dist/`
- `npm run lint` — Pemeriksaan TypeScript (`tsc --noEmit`)
- `npx tsx --test src/utils/*.test.ts src/server/*.test.ts` — Unit & auth integration tests

## Environment Variables (Vercel Project Settings)

Simpan seluruh kredensial di **Vercel Project Settings → Environment Variables** (pisahkan Development, Preview, Production):

| Variabel | Keterangan |
| --- | --- |
| `DATABASE_URL` | Koneksi runtime pooled **Neon PostgreSQL** (wajib) |
| `DATABASE_URL_UNPOOLED` | Koneksi langsung untuk migrasi Drizzle & `scripts/verify-db-migration.mjs` |
| `ADMIN_SETUP_TOKEN` | Token rahasia server-side untuk mengunci klaim administrator pertama (`/api/auth/admin-setup`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Opsional untuk email recovery (bila kosong, server jujur mengembalikan status SMTP belum dikonfigurasi) |
| `APP_URL`, `APP_ENV`, `ALLOW_MOCK_API`, `REQUIRE_REAL_DB` | Opsional kontrol URL & mode environment |

## Migrasi Database Neon PostgreSQL

Seluruh migrasi bersifat **idempotent dan non-destruktif** (tanpa `DROP`/`TRUNCATE`).

```bash
# 1. Audit tabel dan jumlah baris saat ini
node scripts/verify-db-migration.mjs --audit

# 2. Terapkan migrasi (0002, 0003, 0004 termasuk user_sessions & password_reset_tokens)
node scripts/verify-db-migration.mjs --apply --confirm-backup
```

Atau gunakan Drizzle Kit terhadap `DATABASE_URL_UNPOOLED`:

```bash
npx drizzle-kit push --config src/db/drizzle.config.ts
```

## Langkah Deployment ke Vercel (`IsraruddinTech/mangatoon-platform`)

1. Hubungkan repository `IsraruddinTech/mangatoon-platform` ke satu project di Vercel.
2. Pasang **Neon PostgreSQL** melalui **Vercel Marketplace** sehingga `DATABASE_URL` dan `DATABASE_URL_UNPOOLED` otomatis tersedia pada Environment Variables.
3. Tambahkan `ADMIN_SETUP_TOKEN` (acak & rahasia) pada Environment Variables untuk Preview dan Production.
4. Jalankan migrasi database (`node scripts/verify-db-migration.mjs --apply --confirm-backup`).
5. Lakukan **Preview Deployment** terlebih dahulu dan verifikasi menggunakan:
   ```bash
   node scripts/verify-staging.mjs https://<PREVIEW_URL> --require-cloud
   ```
6. Buka `/auth` pada Preview untuk mengklaim akun administrator pertama (otomatis terkunci permanen setelah dibuat).
7. Setelah seluruh fitur terverifikasi terhadap Neon PostgreSQL asli, arahkan branch produksi ke Vercel Production.
