# Manajemen Praktikum

Aplikasi **Manajemen Praktikum** berbasis **Expo (React Native + Expo Router)**, **Firebase (Authentication, Firestore, Storage, Cloud Functions)**, **Midtrans Sandbox**, dan **AI Classifier (EDOM + Gemini)** untuk mengelola operasional praktikum laboratorium.

Aplikasi ini menggunakan kontrol akses berbasis peran (**RBAC**) dengan 3 peran utama:
- **Praktikan (`student`)**: melihat jadwal & peta lab, melakukan presensi QR berbasis geofencing, mengajukan izin dengan lampiran & klasifikasi AI, memantau kehadiran/denda, dan membayar denda via Midtrans Snap.
- **Asisten Praktikum (`assistant`)**: mengelola kelas dan siklus sesi (`scheduled` → `open` → `closed`), menampilkan QR presensi dinamis, memantau roster kehadiran real-time, meninjau pengajuan izin, dan melihat rekap kehadiran.
- **Asisten Laboratorium (`aslab`)**: memantau dashboard operasional lab, mengelola master data lab (koordinat, radius geofence, grace period), melakukan bulk insert data (CSV/JSON), serta memindahkan anggota antar kelas.

---

## Prasyarat

Pastikan lingkungan lokal sudah memiliki:
- **Node.js v22+** dan **npm** (dibutuhkan untuk `node --env-file=.env`, `node --test`, dan runtime Cloud Functions).
- **Git**.
- **Project Firebase** yang sudah mengaktifkan:
  - Firebase Authentication (**Email/Password**)
  - Cloud Firestore
  - Firebase Storage
  - Cloud Functions (opsional jika ingin menjalankan fitur AI fallback Gemini, denda otomatis, notifikasi push, dan pembayaran Midtrans secara penuh).
- *(Opsional untuk mobile native)* **Android Studio** (Android) atau **Xcode** (iOS).
  > **Catatan:** Karena aplikasi menggunakan modul native seperti `@maplibre/maplibre-react-native` dan `expo-dev-client`, pengujian di perangkat/emulator mobile memerlukan **Development Build** (`npm run android` / `npm run ios`), bukan Expo Go. Untuk pengujian paling cepat di lokal, gunakan mode **Web** (`npm run web`).

---

## Tutorial Menjalankan Repository di Lokal (Dari Awal hingga Akhir)

### 1. Clone Repository

```bash
git clone <url-repository-anda>
cd ManajemenPraktikum
```

### 2. Install Dependencies

Install dependencies aplikasi utama dan backend Cloud Functions:

```bash
npm install
npm --prefix functions install
```

### 3. Konfigurasi Environment Variables (`.env`)

Salin file contoh `.env.example` menjadi `.env`:

```bash
# macOS / Linux
cp .env.example .env

# Windows (PowerShell)
Copy-Item .env.example .env
```

Buka `.env` dan isi nilainya sesuai konfigurasi proyek Anda:

| Variabel | Wajib | Keterangan |
| :--- | :---: | :--- |
| `EXPO_PUBLIC_FIREBASE_API_KEY` | Ya | API Key Web App dari Firebase Console |
| `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` | Ya | Auth Domain Web App Firebase |
| `EXPO_PUBLIC_FIREBASE_PROJECT_ID` | Ya | Project ID Firebase (mis. `manajemenpraktikum`) |
| `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET` | Ya | Storage Bucket Firebase |
| `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Ya | Messaging Sender ID Firebase |
| `EXPO_PUBLIC_FIREBASE_APP_ID` | Ya | App ID Web App Firebase |
| `EXPO_PUBLIC_FIREBASE_VAPID_KEY` | Opsional | VAPID Key untuk Web Push Notification |
| `SEED_PASSWORD` | Ya (untuk seed) | Password akun data uji yang dibuat oleh `npm run seed` (jika kosong saat seed, fallback default `11111111`) |
| `GEMINI_API_KEY` | Opsional | API Key Gemini untuk fallback klasifikasi alasan izin di Cloud Function |
| `GEMINI_MODEL` | Opsional | Override model Gemini (default di backend) |
| `EXPO_PUBLIC_MIDTRANS_CLIENT_KEY` | Opsional | Client Key Midtrans Sandbox untuk Snap di client |
| `MIDTRANS_IS_PRODUCTION` | Opsional | `false` untuk Sandbox, `true` untuk Production |
| `MIDTRANS_SERVER_KEY` | Opsional | Server Key Midtrans Sandbox (hanya untuk backend Cloud Functions) |
| `MIDTRANS_SIGNATURE_SECRET_KEY` | Opsional | Secret key validasi signature webhook Midtrans |

> **Keamanan:** Semua variabel berawalan `EXPO_PUBLIC_` akan masuk ke bundle client dan dapat dilihat publik. **Jangan pernah** menaruh `GEMINI_API_KEY`, `MIDTRANS_SERVER_KEY`, atau credential server lain dengan prefix `EXPO_PUBLIC_`.

### 4. Setup Firebase (Rules, Indexes, dan Cloud Functions)

1. Login ke Firebase CLI dan pilih proyek Firebase Anda:

   ```bash
   npx firebase-tools login
   npx firebase-tools use <project-id-firebase-anda>
   ```

2. Deploy Firestore Rules, Firestore Indexes, dan Storage Rules agar query dan hak akses aplikasi berjalan sesuai RBAC:

   ```bash
   npx firebase-tools deploy --only firestore,storage
   ```

3. *(Opsional — untuk fitur AI Gemini, denda otomatis, notifikasi, dan Midtrans)* Jalankan Cloud Functions secara lokal lewat emulator **atau** deploy langsung ke Firebase:

   - **Menjalankan lokal (Emulator):**
     ```bash
     npm --prefix functions run serve
     ```
     Perintah ini otomatis menyalin variabel backend (`GEMINI_*`, `MIDTRANS_*`) dari `.env` root ke `functions/.env` melalui `scripts/sync-functions-env.mjs`, lalu menjalankan build TypeScript dan emulator Functions.

   - **Deploy ke Firebase:**
     ```bash
     npx firebase-tools deploy --only functions
     ```

### 5. Seed Data Uji ke Firestore & Auth

Sebelum menulis ke database, Anda dapat memverifikasi susunan data uji dengan mode `--dry-run`:

```bash
node --env-file=.env scripts/seed-firestore.mjs --dry-run
```

Setelah siap, jalankan seeder:

```bash
npm run seed
```

Seeder akan membuat/memverifikasi:
- **97 akun pengguna** (`1 Aslab`, `6 Asisten Praktikum`, `90 Praktikan`) di Firebase Auth & koleksi `users`.
- **4 Master Lab** FSM UNDIP (`Lab Informatika B`, `Lab Informatika C`, `Lab Informatika D`, `Lab AP (Dekanat FSM UNDIP)`), masing-masing dengan radius geofence `50m` dan grace period `15 menit`. Denda tetap Rp5.000 untuk setiap sesi yang melewati toleransi keterlambatan.
- **5 Kelas Praktikum** (`Dasar Pemrograman A1`, `Dasar Pemrograman A2`, `Struktur Data B1`, `Basis Data C1`, `Sistem Operasi D1`), masing-masing berisi 2 Asprak & 18 Praktikan.
- **20 Sesi Praktikum** (4 sesi per kelas):
  - **Pertemuan 1**: status `closed` (sudah memiliki presensi awal).
  - **Pertemuan 2**: status `open` (siap untuk uji presensi QR live; praktikan pertama seperti Wawan Sumanto sengaja disisakan belum presensi).
  - **Pertemuan 3 & 4**: status `scheduled` (terjadwal untuk hari kerja berikutnya).

> Jika hanya ingin menyinkronkan ulang koleksi `users` tanpa menyentuh kelas/sesi:
> ```bash
> node --env-file=.env scripts/seed-firestore.mjs --users-only
> ```

### 6. Menjalankan Aplikasi di Lokal

Pilih platform yang diinginkan:

```bash
# 1. Web (direkomendasikan untuk testing lokal paling cepat & multi-role via Incognito)
npm run web

# 2. Metro Bundler interaktif
npm start

# 3. Android Development Build (memerlukan Android SDK/Emulator atau perangkat USB)
npm run android

# 4. iOS Development Build (khusus macOS dengan Xcode)
npm run ios
```

Untuk mode Web, buka URL lokal yang tampil di terminal (biasanya `http://localhost:8081`).

---

## Akun Uji Cepat (Quick Profiles)

Di layar Login (`/login`), tersedia tombol **Profil Demo** yang otomatis mengisi email akun uji. **Kata sandi tetap harus dimasukkan secara manual** sesuai nilai `SEED_PASSWORD` di `.env` (default fallback `11111111` jika tidak diisi saat seed).

| Peran | Nama | Email | Identifier / NIM | Kelas Terkait (Contoh) |
| :--- | :--- | :--- | :--- | :--- |
| **Praktikan** | Wawan Sumanto | `praktikan24.056@praktikum.ac.id` | `24060124130056` | Dasar Pemrograman A1 (belum presensi di Pertemuan 2) |
| **Asisten Praktikum** | Al Rivaldi | `asprak.al@praktikum.ac.id` | `24060122120001` | Dasar Pemrograman A1, Struktur Data B1 |
| **Asisten Praktikum** | Galang Bintang | `asprak.galang@praktikum.ac.id` | `24060122140123` | Struktur Data B1, Basis Data C1 |
| **Asisten Laboratorium** | Asisten Laboratorium | `aslab1@praktikum.ac.id` | `ASLAB-001` | Seluruh Master Lab & Dashboard |

---

## Flow Testing Fitur (End-to-End)

Tips testing lokal: buka **2 jendela browser berbeda** (mis. Chrome normal + Chrome Incognito) agar bisa login sebagai **Asprak** dan **Praktikan** secara bersamaan untuk menguji alur QR presensi, izin, denda, dan notifikasi secara real-time.

### Flow 1: Autentikasi, Registrasi, dan RBAC
1. Buka `/login`, pilih salah satu profil uji cepat, masukkan password, lalu klik **Masuk**.
2. Pastikan halaman awal & tab navigasi sesuai peran:
   - `student` → `/` (Beranda), `/schedule`, `/maps`, `/kehadiran`, `/profil`.
   - `assistant` → `/` (Beranda), `/schedule`, `/maps`, `/classes`, `/rekap`, `/review-izin`.
   - `aslab` → `/dashboard`, `/aslab/master-lab`, `/aslab/bulk-insert`, `/maps`, `/profil`.
3. Uji pembatasan rute (RBAC): saat login sebagai `student`, coba akses URL `/dashboard` atau `/aslab/master-lab` → aplikasi harus menolak/mengarahkan kembali.
4. Buka `/profil` → klik **Keluar**, lalu uji pendaftaran akun baru melalui `/register`.

### Flow 2: Operasional Asisten Laboratorium (`aslab1@praktikum.ac.id`)
1. **Dashboard Operasional (`/dashboard`)**:
   - Ubah filter periode (`Hari`, `Minggu`, `Bulan`) dan pindah tab antara **Status Lab**, **Jadwal**, dan **Laporan**.
   - Verifikasi status lab (`Berlangsung`, `Terjadwal`, `Siaga`, `Nonaktif`) dan metrik kehadiran/denda tampil akurat.
2. **Master Data Lab (`/aslab/master-lab` & `/aslab/lab-editor`)**:
   - Buka salah satu lab atau buat lab baru.
   - Uji perubahan nama ruangan, kapasitas, koordinat peta, radius geofence (meter), grace period (menit), serta toggle aktif/nonaktif lab.
   - Simpan dan pastikan perubahan langsung tersinkron di daftar lab dan `/maps`.
3. **Bulk Insert Data (`/aslab/bulk-insert`)**:
   - Pilih tipe data (`Lab`, `Praktikan`, atau `Asprak`) dan target lab/kelas (untuk praktikan/asprak).
   - Klik unduh template (CSV/JSON), isi beberapa baris data uji (sertakan 1 baris invalid untuk menguji validasi), lalu unggah kembali.
   - Review hasil parsing, edit/terima baris yang valid, lalu klik simpan dan verifikasi data tersimpan di Firestore.
4. **Transfer Anggota Kelas (`/aslab/lab-member-transfer`)**:
   - Pilih **Kelas Asal**, cari dan pilih anggota (Praktikan/Asprak), pilih **Kelas Tujuan**, lalu konfirmasi pemindahan.
   - Pastikan anggota berpindah ke kelas tujuan dan tidak lagi tercatat di kelas asal.

### Flow 3: Manajemen Kelas, Sesi, & QR Presensi oleh Asprak (`asprak.al@praktikum.ac.id`)
1. **Kelola Kelas (`/classes`)**:
   - Lihat daftar kelas yang diampu (`Dasar Pemrograman A1`, `Struktur Data B1`).
   - Uji tambah/edit kelas dan lihat daftar anggota kelas pada modal anggota.
2. **Siklus Hidup Sesi (`/schedule` & `/schedule/[sessionId]`)**:
   - Buat sesi baru atau buka sesi berstatus `scheduled` (mis. Pertemuan 3) → uji transisi status ke `open`, lalu ke `closed`.
   - Buka **Pertemuan 2 - Praktik Modul 1 Dasar Pemrograman (A1)** yang berstatus `open`.
   - Klik tombol **QR Presensi** untuk membuka QR Session Bottom Sheet dan menampilkan kode QR aktif.
   - Pantau **Roster Kehadiran** di halaman detail sesi untuk melihat pembaruan presensi praktikan secara real-time.
3. **Rekap Kehadiran (`/rekap`)**:
   - Verifikasi statistik kehadiran per kelas/sesi terhitung dengan benar.

### Flow 4: Presensi Geofencing & QR oleh Praktikan (`praktikan24.056@praktikum.ac.id`)
1. Login sebagai **Wawan Sumanto** (terdaftar di `Dasar Pemrograman A1` dan belum presensi pada Pertemuan 2).
2. **Simulasi Lokasi di Browser (untuk uji Geofencing)**:
   - Buka Chrome DevTools (`F12`) → menu `...` → **More tools** → **Sensors** → **Location** → pilih *Other...*.
   - **Skenario Dalam Radius (Valid)**: masukkan koordinat Gedung E FSM UNDIP: Latitude `-7.0482375`, Longitude `110.440765625` (jarak ~0m, batas 50m).
   - **Skenario Luar Radius (Ditolak)**: masukkan koordinat jauh (mis. `-7.055000, 110.450000`) untuk memastikan presensi ditolak oleh validasi geofence.
3. **Lakukan Presensi (`/scan` atau `/presensi`)**:
   - Buka detail sesi Pertemuan 2 atau halaman `/scan`, pindai QR yang ditampilkan Asprak (atau masukkan kode verifikasi sesi), lalu kirim presensi.
   - Pastikan status kehadiran Wawan berubah menjadi hadir di `/kehadiran` dan langsung muncul di roster Asprak.
4. **Uji Denda Keterlambatan**:
   - Untuk menguji penerbitan denda otomatis, gunakan sesi yang waktu mulainya sudah melewati `gracePeriodMinutes` (default 15 menit) saat praktikan melakukan presensi.
   - Cloud Function `issueFineOnLateAttendance` akan membuat tagihan denda di koleksi `fines` dan mengirim notifikasi ke praktikan.

### Flow 5: Pengajuan Izin (AI EDOM + Gemini) & Review Asprak
1. **Praktikan (`/izin`)**:
   - Pilih sesi praktikum yang belum dihadiri, isi alasan izin (mis. sakit atau keperluan akademik), unggah lampiran bukti, lalu kirim pengajuan.
   - Sistem akan menjalankan model **EDOM** secara lokal (batas waktu 1 detik); jika tidak konklusif, aplikasi otomatis memanggil Cloud Function `classifyLeaveReason` (Gemini).
2. **Asisten Praktikum (`/review-izin`)**:
   - Login sebagai `asprak.al@praktikum.ac.id`, buka menu **Review Izin**.
   - Periksa detail pengajuan izin, kategori/skor analisis AI, dan preview lampiran.
   - Klik **Setujui** atau **Tolak**.
3. **Verifikasi Dampak**:
   - Status izin pada sisi Praktikan berubah sesuai keputusan dan memicu notifikasi (`notifyLeaveDecision`).
   - Jika izin disetujui untuk sesi yang memiliki denda keterlambatan, Cloud Function `waiveFineOnLeaveApproved` otomatis mengubah status denda menjadi **Dibebaskan (`waived`)**.

### Flow 6: Pembayaran Denda via Midtrans Sandbox
1. **Praktikan (`/kehadiran` → `/payments/history` → `/payments/checkout`)**:
   - Pastikan praktikan memiliki tagihan denda berstatus **Belum Bayar**.
   - Buka detail tagihan dan klik tombol bayar untuk memanggil Cloud Function `createMidtransSnapTransaction` dan membuka **Midtrans Snap Sandbox**.
2. **Simulasi Pembayaran**:
   - Pilih metode pembayaran uji (mis. Virtual Account / QRIS / GoPay Sandbox) dan selesaikan simulasi melalui [Midtrans Payment Simulator](https://simulator.sandbox.midtrans.com/).
3. **Sinkronisasi Status**:
   - Kembali ke layar Checkout di aplikasi dan klik sinkronisasi status (memanggil `syncMidtransTransactionStatus`) atau tunggu callback `midtransWebhook`.
   - Verifikasi status denda berubah menjadi **Lunas (`paid`)**, muncul di `/payments/history`, dan tercatat di laporan `/dashboard` milik Aslab.

---

## Pengujian Otomatis & Kualitas Kode

Jalankan perintah berikut dari root proyek untuk memverifikasi kode:

```bash
# 1. Typecheck TypeScript (client)
npx tsc --noEmit

# 2. Linting Expo
npx expo lint

# 3. Typecheck & Build Cloud Functions
npm --prefix functions run lint
npm --prefix functions run build
```

### Menjalankan Unit Test (`node --test`)

Unit test terletak di `src/features/*/__tests__/*.test.mjs`:

```bash
# macOS / Linux (bash/zsh)
node --test src/features/*/__tests__/*.test.mjs

# Windows (PowerShell)
Get-ChildItem -Recurse -Path src/features -Filter *.test.mjs | ForEach-Object { node --test $_.FullName }
```

---

## Struktur Kode

- `src/app/` — layar dan layout berbasis [Expo Router](https://docs.expo.dev/router/introduction).
- `src/features/auth/` — autentikasi Firebase, registrasi, dan layar login (termasuk Quick Profiles).
- `src/features/navigation/` — konfigurasi RBAC (`rbac.ts`) dan tab bar per peran.
- `src/features/aslab/` — manajemen master lab, editor lab, dan transfer anggota kelas.
- `src/features/bulk_insert/` — parser CSV/JSON, validasi baris, dan penyimpanan massal untuk Aslab.
- `src/features/dashboard/` — dashboard operasional lab, filter periode, dan metrik laporan Aslab.
- `src/features/practicum/` — manajemen kelas, sesi praktikum, dan kontrol siklus hidup sesi.
- `src/features/attendance/` — logika presensi, geofencing, pemindaian & generator QR, serta roster real-time.
- `src/features/maps/` — peta interaktif lab (MapLibre native & web) beserta pemantauan lokasi.
- `src/features/labs/` — referensi lab FSM UNDIP dan sinkronisasi data lab Firestore.
- `src/features/leave/` — pengajuan & review izin, unggah lampiran, serta klasifikasi AI (EDOM lokal + fallback Gemini).
- `src/features/fines/` — perhitungan grace period dan layanan denda keterlambatan.
- `src/features/payments/` — checkout Midtrans Snap dan riwayat pembayaran denda.
- `src/features/notifications/` — pusat notifikasi, registrasi token perangkat/web push, dan deep-linking.
- `src/components/ui/` — komponen UI bersama lintas fitur.
- `scripts/` — utilitas seeder (`seed-firestore.mjs`) dan sinkronisasi env functions (`sync-functions-env.mjs`).
- `functions/` — backend Firebase Cloud Functions:
  - `src/classify-leave-reason.ts` — klasifikasi alasan izin via Gemini.
  - `src/fines.ts` — penerbitan denda otomatis (`issueFineOnLateAttendance`) & pembebasan denda (`waiveFineOnLeaveApproved`).
  - `src/midtrans.ts` — transaksi Snap (`createMidtransSnapTransaction`), webhook (`midtransWebhook`), dan sinkronisasi status (`syncMidtransTransactionStatus`).
  - `src/notifications.ts` — trigger notifikasi sesi, izin, denda, dan status pembayaran.

---

## Deployment

### Deploy Cloud Functions

Jalankan dari root proyek untuk men-deploy seluruh Cloud Functions:

```bash
npx firebase-tools deploy --only functions --project manajemenpraktikum
```

Untuk men-deploy fungsi tertentu saja (contoh notifikasi):

```bash
npx firebase-tools deploy --only "functions:notifySessionCreated,functions:notifySessionUpdated,functions:notifyLeaveCreated,functions:notifyLeaveDecision,functions:notifyFineCreated,functions:notifyPaymentTransactionStatus" --project manajemenpraktikum
```

### Deploy Web ke Vercel

1. Pasang CLI Vercel (`npm install --global vercel@latest`), login dengan `vercel login`, lalu jalankan `vercel` (preview) atau `vercel --prod` (produksi) dari root proyek. Alternatifnya, hubungkan repositori Git langsung dari dashboard Vercel.
2. Konfigurasi `vercel.json` mengekspor aplikasi web Expo ke `dist` dan mengarahkan semua rute SPA (termasuk URL sesi dinamis).
3. Tambahkan environment variables berikut di pengaturan Vercel (Preview & Production) dengan nilai yang sama seperti `.env` lokal:
   - `EXPO_PUBLIC_FIREBASE_API_KEY`
   - `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `EXPO_PUBLIC_FIREBASE_PROJECT_ID`
   - `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`
   - `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
   - `EXPO_PUBLIC_FIREBASE_APP_ID`
   - `EXPO_PUBLIC_FIREBASE_VAPID_KEY` *(opsional, jika menggunakan web push)*
   - `EXPO_PUBLIC_MIDTRANS_CLIENT_KEY` *(opsional, jika menggunakan Midtrans Snap)*
   - `EXPO_PUBLIC_AI_CLASSIFIER_URL` atau `EXPO_PUBLIC_AI_API_URL` *(opsional, jika memakai URL classifier khusus)*
4. Jangan masukkan `GEMINI_API_KEY`, `MIDTRANS_SERVER_KEY`, atau secret server lainnya ke Vercel; kelola secret tersebut di backend Firebase Cloud Functions.
5. Setelah mengubah environment variables di Vercel, lakukan redeploy dan pastikan domain Vercel sudah didaftarkan di **Firebase Authentication → Authorized domains**.
