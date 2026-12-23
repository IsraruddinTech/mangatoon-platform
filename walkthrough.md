# Security Summary

Audit keamanan dan kesiapan produksi telah diselesaikan untuk platform **MangaToon** (Express + Vite + React + Cloud SQL PostgreSQL + Firebase Authentication). Seluruh temuan kritis dan tinggi telah diperbaiki dan diverifikasi melalui unit test, integration/security test langsung terhadap server berjalan, serta uji end-to-end browser.

### Perlindungan yang Diterapkan & Diverifikasi

- **Admin Bootstrap Satu-Kali & Bebas Race Condition**: Endpoint `POST /api/auth/admin-setup` dibungkus dalam transaksi database dengan `pg_advisory_xact_lock`, selalu menolak pembuatan admin jika sudah ada minimal satu akun `ADMIN` (bahkan bila `ADMIN_BOOTSTRAP_PASSCODE` dikonfigurasi), menolak kenaikan hak akses atau penimpaan akun `USER` yang sudah ada (`409`), membaca passcode hanya di sisi server, membandingkan passcode dengan *constant-time comparison*, serta menyembunyikan tab Setup Admin di frontend segera setelah admin pertama aktif.
- **Autentikasi, Google Sign-In & Kontrol Akses Berbasis Role**: Email admin tidak lagi di-hardcode di kode sumber. Verifikasi Firebase ID Token mewajibkan `email_verified === true` sebelum menautkan atau membuat akun, dan pengguna baru Google Sign-In selalu dibuat dengan role `USER`. Password di-hash menggunakan `scrypt` dengan salt acak 16-byte, cookie sesi menggunakan atribut `HttpOnly; Secure; SameSite=None; Partitioned` dengan proteksi CSRF (`X-Requested-With` / validasi `Origin`), seluruh endpoint `/api/admin/*` dilindungi `requireAuth` + `requireAdmin` dengan pemeriksaan status aktif terbaru dari database, serta rate limiting diterapkan pada endpoint autentikasi.
- **Keamanan API, Database & Upload File**: Seluruh query database menggunakan Drizzle ORM terparameterisasi untuk mencegah SQL injection. Upload gambar menerapkan `multer` `fileFilter` berbasis allowlist MIME dan ekstensi (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif` — memblokir `.svg`, `.html`, `.js`, `.php`), verifikasi *magic bytes* sebelum penulisan ke disk, batas maksimal `5 MB`, pembersihan otomatis file jika gagal simpan, header `Content-Security-Policy: default-src 'none'; sandbox` + `X-Content-Type-Options: nosniff` saat penyajian `/uploads/:filename`, serta validasi ketat `PUT /api/admin/chapters/:chapterId/pages/reorder` untuk memblokir ID asing, duplikat, atau urutan parsial.

- **Abstraksi Storage Gambar (Local Dev & Google Cloud Storage Produksi) + Anti-Orphan**: Modul `src/utils/storage.ts` menyediakan abstraksi `LocalImageStorage` (development) dan `GcsImageStorage` (`@google-cloud/storage` menggunakan Application Default Credentials / Service Account IAM tanpa credential hardcoded) yang otomatis aktif ketika `GCS_BUCKET_NAME` dikonfigurasi. Seluruh validasi MIME, ekstensi, *magic bytes*, batas 5 MB, header CSP sandbox, dan aset demo tetap dipertahankan. Penggantian cover/banner/halaman serta penghapusan komik/chapter/halaman kini otomatis membersihkan file terkelola yang tidak lagi direferensikan di database (*zero orphan*).
- **Validasi `SESSION_SECRET` & Kebersihan Dependensi**: `resolveSessionSecret` memvalidasi minimal panjang/entropi 32 karakter serta mencatat peringatan startup (tanpa pernah mencetak nilai secret) bila berjalan di produksi tanpa secret persisten. Kerentanan moderate transitif `esbuild@0.18.20` (`GHSA-67mh-4wv8-2f99`) pada `drizzle-kit > @esbuild-kit/core-utils` diselesaikan melalui scoped override ke `^0.25.12` dan pemindahan `drizzle-kit` ke `devDependencies` (`bun audit`: `0` kerentanan pada 439 paket).

### Catatan Konfigurasi Produksi (Memerlukan Tindakan Operator di Cloud / Secrets)

- **Konfigurasi `SESSION_SECRET` di Cloud Run / Secret Manager**: Akses langsung ke Secret Manager / konfigurasi Cloud Run tidak tersedia dari lingkungan workspace ini. Tetapkan secret acak minimal 32 byte (`openssl rand -hex 32`) sebagai `SESSION_SECRET` sebelum publikasi agar sesi pengguna konsisten lintas restart dan multi-instance.
- **Konfigurasi Bucket GCS Permanen**: Siapkan bucket GCS privat dengan Uniform Bucket-Level Access, berikan peran `roles/storage.objectAdmin` ke Service Account Cloud Run, lalu tetapkan `GCS_BUCKET_NAME` (dan opsional `GCS_UPLOAD_PREFIX`) pada environment produksi.
- **Aktivasi Admin Pertama**: Database saat ini bersih (`0` user, `0` admin) tanpa akun admin buatan AI. Pemilik aplikasi perlu mengklaim akun administrator pertama melalui `/auth` (dan opsional mengatur `ADMIN_BOOTSTRAP_PASSCODE`) sebelum URL dibagikan ke publik.

---

## PoC Verification

### 1. Race Condition & Re-Claim pada Admin Bootstrap (`POST /api/auth/admin-setup`)

- **Skenario Pengujian**: Lima permintaan `POST /api/auth/admin-setup` dengan email berbeda dikirim secara paralel (`Promise.all`) ke server ketika jumlah admin di database masih `0`, diikuti satu permintaan tambahan setelah admin pertama terbentuk, serta satu percobaan menggunakan email milik `USER` biasa yang sudah terdaftar.
- **Alur Eksekusi & Hasil**:
  1. Permintaan dengan email milik `USER` yang sudah terdaftar ditolak dengan HTTP `409` tanpa mengubah role atau password akun tersebut.
  2. Kelima permintaan paralel diserialisasi oleh `pg_advisory_xact_lock(831947201)` di PostgreSQL. Tepat **1 permintaan** berhasil (`201 Created`, `role: "ADMIN"`) dan **4 permintaan lainnya** ditolak (`403 Forbidden`).
  3. Permintaan lanjutan ke `POST /api/auth/admin-setup` ditolak (`403 Forbidden`), `GET /api/auth/status` mengembalikan `{ hasAdmin: true, bootstrapAvailable: false, requiresPasscode: false }`, dan tab `Setup Admin` tidak lagi dirender di `/auth`.

### 2. Privilege Escalation & Akses Tidak Sah ke `/api/admin/*`

- **Skenario Pengujian**: Klien tanpa autentikasi mengakses `/api/admin/overview`, `/api/admin/mangas`, dan `/api/bookmarks`; kemudian klien mendaftar melalui `POST /api/auth/register` dengan menyisipkan `"role": "ADMIN"` di payload, lalu menggunakan token tersebut untuk memanggil endpoint admin dan mengakses halaman `/admin` di browser.
- **Alur Eksekusi & Hasil**:
  1. Seluruh request tanpa sesi menerima HTTP `401 Unauthorized`.
  2. Registrasi mengabaikan field `role` dari klien dan membuat akun dengan `role: "USER"`.
  3. Request `USER` ke `GET /api/admin/overview`, `GET /api/admin/users`, `POST /api/admin/genres`, dan `PATCH /api/admin/users/:id/status` seluruhnya ditolak dengan HTTP `403 Forbidden`. Di browser, kunjungan ke `/admin` menampilkan halaman `403 — Akses Ditolak`.
  4. Penonaktifan akun `USER` oleh admin langsung membatalkan token sesi aktifnya (`401`) dan memblokir login ulang (`403`).

### 3. Proteksi CSRF pada Sesi Cookie

- **Skenario Pengujian**: Menggunakan cookie sesi `mt_session` hasil login untuk mengirim `POST /api/bookmarks/1` tanpa header `X-Requested-With` maupun `Origin` yang cocok, kemudian mengulangi dengan header `X-Requested-With: XMLHttpRequest`.
- **Alur Eksekusi & Hasil**:
  1. Request mutasi berbasis cookie tanpa header/origin yang valid ditolak dengan HTTP `403 Forbidden`.
  2. Request dengan `X-Requested-With: XMLHttpRequest` berhasil (`201 Created`).

### 4. Upload File Berbahaya, Spoofing Magic Bytes, Batas 5 MB & Path Traversal

- **Skenario Pengujian**: Dengan token `ADMIN`, dikirim unggahan file `.html` (`<script>alert(1)</script>`), `.svg` (`<svg onload=alert(1)>`), file `.png` palsu berisi HTML/JS, file PNG berukuran `> 5 MB`, file PNG valid 1x1 piksel, serta request `GET /uploads/..%2Fpackage.json`.
- **Alur Eksekusi & Hasil**:
  1. File `.html`, `.svg`, `.png` spoofed (gagal magic bytes), dan file `> 5 MB` seluruhnya ditolak dengan HTTP `400 Bad Request`.
  2. File PNG valid diterima (`201 Created`) dan saat diakses melalui `/uploads/:filename` disajikan dengan `Content-Type: image/png`, `Content-Security-Policy: default-src 'none'; sandbox`, dan `X-Content-Type-Options: nosniff`.
  3. Percobaan path traversal `GET /uploads/..%2Fpackage.json` ditolak dengan HTTP `404 Not Found`.

### 5. Manipulasi Urutan Halaman Chapter (`PUT /api/admin/chapters/:chapterId/pages/reorder`)

- **Skenario Pengujian**: Pada chapter yang memiliki 2 halaman (`[p1, p2]`), dikirim payload manipulasi berisi ID halaman asing (`[p1, 999999]`), ID duplikat (`[p1, p1]`), dan daftar parsial (`[p2]`), kemudian urutan balik yang sah (`[p2, p1]`).
- **Alur Eksekusi & Hasil**:
  1. Payload ID asing, duplikat, dan parsial seluruhnya ditolak oleh `validateStrictPageReorder` dengan HTTP `400 Bad Request`.
  2. Payload `[p2, p1]` berhasil disimpan secara atomik (`200 OK`) dengan nomor halaman berurutan `1, 2`.

### 6. Resistensi SQL Injection & Verifikasi End-to-End Browser

- **Skenario Pengujian**: Mengirim payload `' OR 1=1--` pada `GET /api/mangas?q=...` dan `' OR '1'='1` pada `GET /api/mangas/:slug`, serta menjalankan pengujian Playwright menyeluruh (Homepage, Explore, Filter Genre, Detail, Reader, Navigasi Chapter, Auth, Bookmark, Admin Dashboard 6 modul, dan viewport mobile `390x844`).
- **Alur Eksekusi & Hasil**:
  1. Query SQL injection dikembalikan aman tanpa kebocoran data (`0` hasil / `404`), dan proyeksi `/api/admin/users` tidak pernah mengembalikan `passwordHash`.
  2. Seluruh alur browser desktop (`1440x900`) dan mobile (`390x844`) lulus dengan `0` console error dan `0` horizontal overflow.
