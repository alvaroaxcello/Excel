# Menyiapkan catur live

Game memakai halaman GitHub Pages, Firebase Authentication (login GitHub), Realtime Database untuk siaran, dan Cloud Functions untuk memvalidasi semua langkah di server. Owner bermain putih, satu pengunjung bermain hitam, dan penonton yang masuk dengan GitHub dapat melihat papan serta riwayat langkah secara langsung.

## 1. Buat dan siapkan Firebase

1. Buat project di [Firebase Console](https://console.firebase.google.com/), tambahkan aplikasi Web, lalu salin konfigurasi web ke `docs/firebase-config.js`.
2. Di **Authentication → Sign-in method**, aktifkan **GitHub**. Buat GitHub OAuth App dengan callback URL yang diberikan Firebase, lalu masukkan Client ID dan Client Secret ke pengaturan provider.
3. Tambahkan domain GitHub Pages-mu ke **Authentication → Settings → Authorized domains**.
4. Buat **Realtime Database**. Lokasi database dan URL-nya perlu cocok dengan `databaseURL` di konfigurasi aplikasi.
5. Login dari halaman game setelah GitHub Pages diterbitkan. Salin Firebase UID yang ditampilkan di bawah status akun; UID ini menjadi identitas owner.

## 2. Deploy fungsi yang memvalidasi langkah

Firebase Cloud Functions memerlukan paket **Blaze** dan akun penagihan. Penggunaan rendah dapat berada dalam kuota gratis Firebase/Google Cloud, tetapi penggunaan di luar kuota bisa dikenai biaya.

1. Pasang Firebase CLI, login, lalu pilih project Firebase yang dibuat:

   ```sh
   npm install --global firebase-tools
   firebase login
   firebase use --add
   ```

2. Di folder `functions`, salin `.env.example` menjadi `.env.<project-id>` (ganti `<project-id>` dengan ID project Firebase), lalu isi `OWNER_UID` dengan UID owner yang tadi dicatat dan `DATABASE_URL` dengan URL Realtime Database dari Firebase Console.
3. Jalankan `npm install` dari folder `functions`, lalu kembali ke folder utama dan deploy:

   ```sh
   firebase deploy --only database,functions
   ```

Rules database membuat semua pengunjung yang sudah login dapat membaca pertandingan, tetapi hanya fungsi server yang dapat mengubah data game. Jangan mengubah rules agar klien bisa menulis langsung.

## 3. Terbitkan halaman game

Aktifkan **Settings → Pages** pada repository, pilih branch utama dan folder `/docs` sebagai sumber. Setelah GitHub Pages selesai menerbitkan situs, halaman game tersedia di alamat Pages repository. Ganti tautan game pada profil README dengan alamat tersebut.

## Aturan permainan

Langkah divalidasi menggunakan `chess.js` pada server, termasuk skak, rokade, en passant, promosi, dan langkah legal. Skakmat, stalemate, materi tidak cukup, aturan 75 langkah, serta pengulangan lima kali mengakhiri pertandingan otomatis. Klaim aturan 50 langkah dan pengulangan tiga kali, tawaran remis, penerimaan remis, dan menyerah juga didukung. Permainan tidak memakai jam.

Jalankan tes aturan game dari folder `functions` dengan `npm test`.
