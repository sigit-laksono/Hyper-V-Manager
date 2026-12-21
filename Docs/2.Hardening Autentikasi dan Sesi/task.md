# Task 02 - Hardening Autentikasi dan Sesi

Status: `[x]` Selesai

## Fase 1 - Rate limit & password (`src/app.js`, `src/auth.js`)

- [x] Tambahkan fungsi pruning `loginFails` berkala (heartbeat) dan batas ukuran maksimum Map.
- [x] Tambahkan rate limit per username dengan jendela waktu terpisah.
- [x] Evaluasi `trustProxy`: tambahkan konfigurasi opsional `trustedProxies` atau dokumentasikan batasannya.
- [x] Naikkan `validatePassword` minimum menjadi 8 karakter dan perbarui pesan error.
- [x] Tambahkan validasi password tidak sama dengan username.
- [x] Perbarui test yang ada untuk batas password baru.

## Fase 2 - CLI aman (`cli.js`)

- [x] Tambahkan pembacaan password dari stdin tersembunyi (mask) bila `--password` tidak diberikan.
- [x] Dukung env `HV_PASSWORD` untuk kebutuhan otomasi.
- [x] Bila `--password` dipakai, tampilkan peringatan ke stderr.
- [x] Terapkan alur yang sama untuk `user add` dan `user passwd`.

## Fase 3 - Invalidasi sesi (`src/auth.js`, `src/app.js`, `cli.js`)

- [x] Tambahkan `passwordChangedAt` (atau `credentialVersion`) ke user saat `add` dan `setPassword`.
- [x] Saat login, simpan stamp kredensial di sesi (`SessionStore.create`).
- [x] Di `getSession`, bandingkan stamp dengan user terbaru; jika beda, destroy sesi dan return `null`.
- [x] Pastikan SSE untuk sesi tersebut menerima event `expired` pada heartbeat/request berikutnya.
- [x] Pastikan `users.json` lama tanpa field baru tetap terbaca (fallback ke hash atau `createdAt`).

## Fase 4 - Test & Dokumentasi

- [x] Unit test pruning rate limit dengan banyak IP.
- [x] Unit test password 7 karakter ditolak, 8 diterima.
- [x] Integration test: login, ganti password via store, request berikutnya 401.
- [x] Perbarui `README.md` bagian keamanan, perintah CLI, dan batasan sesi.

## Verifikasi

- [x] `npm test` lulus.
- [x] Uji manual: login di browser, jalankan `node cli.js user passwd`, refresh browser -> kembali ke layar login dengan pesan sesi berakhir.
- [x] `node cli.js user add tester --role viewer` tanpa `--password` menampilkan prompt tersembunyi.

## Definisi Selesai

- Rate limit aman dari pertumbuhan memori dan lebih sulit diakali.
- Kebijakan password lebih kuat dan CLI tidak membocorkan password default.
- Perubahan password langsung memutus sesi aktif pengguna tersebut.
