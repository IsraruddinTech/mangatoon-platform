# Panduan Konfigurasi Cloud, Staging & Persiapan Produksi — MangaToon

Panduan ini merinci langkah konfigurasi infrastruktur Google Cloud Platform (Secret Manager, Cloud Storage, IAM, Cloud Run Staging) serta prosedur klaim administrator pertama sebelum deployment produksi disetujui.

> **Penting:** Jangan pernah menyimpan secret, passcode, atau file kunci JSON service account di dalam repositori maupun frontend.

---

## 1. Konfigurasi `SESSION_SECRET` (Permanen & Fail-Closed di Produksi)

Aplikasi menerapkan kebijakan **fail-closed** (`src/utils/crypto.ts`): ketika `NODE_ENV=production`, server **menolak berjalan** bila `SESSION_SECRET` tidak terpasang atau panjangnya kurang dari 32 karakter (fallback acak dinonaktifkan pada mode produksi agar sesi tidak pernah terputus secara diam-diam saat Cloud Run restart atau scale-out).

### Langkah Provisioning di Google Secret Manager
Jalankan perintah berikut dari terminal lokal Anda yang sudah terautentikasi ke proyek GCP (`yodeling-firefly-vk4jk`):

```bash
# 1. Buat secret acak 256-bit (64 karakter hex) secara lokal tanpa mencetaknya ke log permanen
#    dan langsung simpan ke Secret Manager
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create mangatoon-session-secret \
  --project="yodeling-firefly-vk4jk" \
  --replication-policy="user-managed" \
  --locations="asia-southeast1" \
  --data-file=-

# 2. Berikan akses baca hanya kepada Cloud Run Runtime Service Account
gcloud secrets add-iam-policy-binding mangatoon-session-secret \
  --project="yodeling-firefly-vk4jk" \
  --member="serviceAccount:<CLOUD_RUN_SERVICE_ACCOUNT>" \
  --role="roles/secretmanager.secretAccessor"
```

> **Catatan Rotasi:** Setelah pengguna aktif, jangan mengganti versi `SESSION_SECRET` sembarangan karena seluruh cookie sesi `mt_session` yang sudah beredar akan menjadi tidak valid.

---

## 2. Provisioning Google Cloud Storage (Bucket Privat di `asia-southeast1`)

Abstraksi storage di `src/utils/storage.ts` otomatis beralih dari penyimpanan lokal ke `GcsImageStorage` (`@google-cloud/storage`) menggunakan **Application Default Credentials (IAM Service Account)** segera setelah `GCS_BUCKET_NAME` dikonfigurasi. Gambar tetap disajikan secara aman melalui `/uploads/:filename` dengan header `Content-Security-Policy: default-src 'none'; sandbox` dan `X-Content-Type-Options: nosniff` sehingga bucket tetap **privat**.

### Langkah Pembuatan Bucket & IAM
```bash
# 1. Buat bucket privat di region asia-southeast1 dengan Uniform Bucket-Level Access
gcloud storage buckets create gs://mangatoon-uploads-prod \
  --project="yodeling-firefly-vk4jk" \
  --location="asia-southeast1" \
  --uniform-bucket-level-access \
  --public-access-prevention

# 2. Berikan izin baca/tulis/hapus objek hanya kepada Cloud Run Runtime Service Account
gcloud storage buckets add-iam-policy-binding gs://mangatoon-uploads-prod \
  --member="serviceAccount:<CLOUD_RUN_SERVICE_ACCOUNT>" \
  --role="roles/storage.objectAdmin"
```

### Environment Variable yang Dipasang pada Cloud Run
- `GCS_BUCKET_NAME=mangatoon-uploads-prod` *(ganti dengan nama bucket unik global milik Anda)*
- `GCS_UPLOAD_PREFIX=uploads`
- *(Opsional)* `GCS_PUBLIC_BASE_URL` — biarkan kosong agar bucket tetap 100% privat dan dilayani aman oleh backend `/uploads/:filename`.

> Seluruh gambar demo bawaan (`/src/assets/images/...` dan `/api/demo-pages/...`) tidak terpengaruh oleh migrasi GCS.

---

## 3. Konfigurasi `ADMIN_BOOTSTRAP_PASSCODE` (Opsional & Sangat Disarankan)

Sebelum membuka akses staging/produksi, siapkan passcode rahasia Anda sendiri di Secret Manager untuk melindungi aktivasi administrator pertama:

```bash
# Ketik passcode pilihan Anda sendiri (jangan gunakan nilai dari AI atau log)
read -s -p "Masukkan ADMIN_BOOTSTRAP_PASSCODE pilihan Anda: " PASSCODE && echo
printf "%s" "$PASSCODE" | gcloud secrets create mangatoon-admin-bootstrap-passcode \
  --project="yodeling-firefly-vk4jk" \
  --replication-policy="user-managed" \
  --locations="asia-southeast1" \
  --data-file=-
unset PASSCODE

# Berikan izin baca kepada Cloud Run Runtime Service Account
gcloud secrets add-iam-policy-binding mangatoon-admin-bootstrap-passcode \
  --project="yodeling-firefly-vk4jk" \
  --member="serviceAccount:<CLOUD_RUN_SERVICE_ACCOUNT>" \
  --role="roles/secretmanager.secretAccessor"
```

---

## 4. Deployment Staging Terisolasi (Tanpa Publikasi Production)

Deploy terlebih dahulu ke service staging terpisah (atau revisi `--no-traffic`) sebelum persetujuan deployment produksi:

```bash
gcloud run deploy mangatoon-staging \
  --project="yodeling-firefly-vk4jk" \
  --region="asia-southeast1" \
  --source="." \
  --no-allow-unauthenticated \
  --set-env-vars="NODE_ENV=production,GCS_BUCKET_NAME=mangatoon-uploads-prod,GCS_UPLOAD_PREFIX=uploads" \
  --set-secrets="SESSION_SECRET=mangatoon-session-secret:latest,ADMIN_BOOTSTRAP_PASSCODE=mangatoon-admin-bootstrap-passcode:latest"
```

> Pastikan variabel koneksi Cloud SQL PostgreSQL (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) dan konektor Cloud SQL (`--add-cloudsql-instances`) juga terpasang sesuai konfigurasi instance `ai-studio-83a4757b`.

---

## 5. Prosedur Klaim Administrator Pertama Melalui `/auth`

1. Buka URL staging Anda pada path `/auth`.
2. Pastikan tab **Setup Admin** tampil (hanya muncul bila `admin_count = 0`).
3. Isi **Nama Lengkap**, **Alamat Email**, **Password** (minimal 8 karakter, kombinasi huruf & angka) yang **Anda tentukan sendiri**, serta **Passcode Aktivasi Server** (bila `ADMIN_BOOTSTRAP_PASSCODE` terpasang).
4. Klik **Aktifkan Akun Administrator**.
5. Setelah berhasil masuk ke `/admin`:
   - Buka kembali `/api/auth/status` -> pastikan `hasAdmin: true` dan `bootstrapAvailable: false`.
   - Buka kembali `/auth` -> pastikan tab **Setup Admin** sudah hilang permanen.

---

## 6. Verifikasi Staging Otomatis & Checklist GCS

### A. Smoke Test Otomatis (Non-Destruktif)
```bash
node scripts/verify-staging.mjs https://<URL_STAGING_ANDA> --require-cloud --require-admin
```
Verifikasi akan memastikan:
- `/api/health` mengembalikan `status: "ok"`, `database: "connected"`, `sessionSecretConfigured: true`, `storageProvider: "gcs"`, `adminInitialized: true`.
- `/api/auth/status` mengembalikan `hasAdmin: true` dan `bootstrapAvailable: false` tanpa mengekspos passcode.
- Homepage, Explore, Detail Komik, Comic Reader, Demo SVG, serta proteksi keamanan (`401`, SQLi, path traversal, security headers) seluruhnya **PASS**.

### B. Verifikasi Manual Siklus Upload GCS di Admin Dashboard (`/admin`)
1. Masuk ke `/admin` -> **Komik** -> tambahkan komik uji dengan unggah gambar cover PNG -> pastikan gambar tampil di halaman publik (`/uploads/...`).
2. Ubah cover komik tersebut dengan gambar PNG baru -> pastikan objek cover lama otomatis terhapus di bucket GCS (tidak meninggalkan *orphan*).
3. Tambahkan 1 chapter uji -> unggah 2 halaman gambar -> ubah urutan halaman -> hapus 1 halaman -> pastikan objek halaman tersebut terhapus di bucket GCS.
4. Hapus komik uji tersebut -> pastikan seluruh chapter, halaman, dan objek GCS terkait bersih, sementara 6 komik bawaan tetap utuh.
