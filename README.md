# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

Untuk menjalankan `npm run seed`, isi `SEED_PASSWORD` di `.env` dengan kata sandi khusus data uji. Pilihan profil demo di layar login hanya mengisi identitas; kata sandi harus dimasukkan secara manual.

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

## Deploy web ke Vercel

CLI Vercel dapat dipasang dengan `npm install --global vercel@latest` jika belum tersedia. Login dengan `vercel login`, lalu jalankan `vercel` dari root proyek untuk membuat atau menghubungkan proyek dan membuat preview deployment. Untuk deployment produksi, jalankan `vercel --prod`. Alternatifnya, impor repositori Git melalui dashboard Vercel agar setiap push dapat memicu deployment otomatis.

Konfigurasi `vercel.json` menjalankan ekspor web Expo ke `dist` dan mengarahkan URL ke aplikasi SPA, termasuk URL sesi dinamis. Atur environment variables berikut pada Vercel untuk setiap environment yang digunakan (Preview dan Production), menggunakan nilai Firebase Web App yang sama seperti di `.env` lokal:

- `EXPO_PUBLIC_FIREBASE_API_KEY`
- `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `EXPO_PUBLIC_FIREBASE_PROJECT_ID`
- `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `EXPO_PUBLIC_FIREBASE_APP_ID`
- `EXPO_PUBLIC_FIREBASE_VAPID_KEY` jika menggunakan web push
- `EXPO_PUBLIC_AI_CLASSIFIER_URL` atau `EXPO_PUBLIC_AI_API_URL` jika menggunakan URL classifier khusus

Nilai `EXPO_PUBLIC_` disertakan dalam bundle web dan dapat dilihat publik. Jangan masukkan `GEMINI_API_KEY` atau credential server ke variabel publik maupun deployment web; kelola secret tersebut di backend Firebase. Setelah mengubah environment variables di Vercel, lakukan deployment ulang. Tambahkan domain Vercel yang digunakan ke Firebase Authentication **Authorized domains** jika metode login yang dipakai memerlukannya. Firebase Cloud Functions dan rules tetap dideploy terpisah dari Vercel.

## Struktur kode

- `src/app/` berisi layar dan layout [Expo Router](https://docs.expo.dev/router/introduction).
- `src/features/attendance/` berisi logika presensi, geofencing, dan komponen QR.
- `src/features/labs/fsm-undip-labs.ts` menyimpan data referensi lab yang dipakai master lab dan presensi.
- `src/features/leave/` menjalankan EDOM sekali per pengajuan izin dengan batas 1 detik. Jika EDOM tidak memberi hasil, aplikasi meminta Gemini lewat Cloud Function.
- `src/features/notifications/` berisi pusat notifikasi, token perangkat, dan navigasi dari notifikasi.
- `src/features/practicum/` mengelola kelas dan sesi, termasuk komponen aksi sesi untuk asisten.
- `src/components/ui/` berisi komponen UI yang dipakai lintas fitur.
- `functions/` berisi backend Firebase dalam satu paket. `src/classify-leave-reason.ts` menangani klasifikasi izin, `src/notifications.ts` menangani notifikasi, dan `src/index.ts` mengekspor fungsi yang dideploy.

### Deploy Cloud Functions

Jalankan dari root proyek untuk memperbarui kelima fungsi dalam satu codebase.

```bash
npx firebase-tools deploy --only functions --project manajemenpraktikum
```

Untuk deploy notifikasi saja, pilih empat fungsi berdasarkan namanya.

```bash
npx firebase-tools deploy --only "functions:notifySessionCreated,functions:notifySessionUpdated,functions:notifyLeaveCreated,functions:notifyLeaveDecision" --project manajemenpraktikum
```

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
