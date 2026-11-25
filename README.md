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

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Deploy Manajemen Praktikum

### Web dan endpoint push di Vercel

1. Hubungkan root repo ke proyek Vercel. `vercel.json` memakai hasil ekspor Expo Web dan menyediakan endpoint `POST /api/notifications/dispatch`.
2. Isi variabel `EXPO_PUBLIC_FIREBASE_*` dari `.env.example` di Vercel. Isi `EXPO_PUBLIC_AI_CLASSIFIER_URL` bila menggunakan layanan klasifikasi izin.
3. Tambahkan `FIREBASE_SERVICE_ACCOUNT_JSON` sebagai variabel sensitif di Vercel. Isinya satu objek JSON service account dari proyek Firebase yang sama. Service account perlu akses verifikasi akun Firebase Auth serta akses baca dan tulis Firestore. Untuk proyek Expo dengan enhanced push security, tambahkan `EXPO_PUSH_ACCESS_TOKEN` sebagai variabel sensitif.
4. Jalankan `vercel deploy`, lalu `vercel deploy --prod` setelah preview tervalidasi.

### APK Android di EAS

1. Isi `EXPO_PUBLIC_FIREBASE_*`, `EXPO_PUBLIC_AI_CLASSIFIER_URL` jika digunakan, dan `EXPO_PUBLIC_NOTIFICATION_API_ORIGIN` dengan URL origin deployment Vercel pada environment EAS `preview`.
2. Tambahkan `GOOGLE_SERVICES_JSON` sebagai file environment variable di EAS dan konfigurasikan kredensial FCM v1 di proyek Expo. Gunakan Firebase Android app dengan package ID sesuai `app.json`.
3. Jalankan `npx eas-cli@latest build --profile preview --platform android`.
4. Instal APK pada perangkat praktikan, login dan izinkan notifikasi. Dari akun asisten kelas, buka sesi atau ubah jadwal untuk menguji notifikasi di perangkat praktikan. Untuk alur izin, uji pengajuan ke asisten lalu keputusan ke praktikan.

Koleksi `notifications` mencatat tiket per penerima. Status `sent` berarti Expo menerima push untuk diteruskan ke FCM atau APNs. Verifikasi penerimaan di perangkat saat uji akhir.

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
