# ARD 02 - Hardening Autentikasi dan Sesi

- **Status:** Draft
- **Prioritas:** Tinggi
- **Estimasi:** 1-2 hari
- **Dependensi:** disarankan setelah milestone 9 (test) tersedia

## Latar Belakang

Beberapa kelemahan pada autentikasi dan manajemen sesi di `src/app.js`, `src/auth.js`, dan `cli.js`:

1. **Rate limit login** (`loginFails` Map) hanya dibersihkan saat IP yang sama gagal lagi. Banyak IP berbeda (atau `X-Forwarded-For` palsu bila `trustProxy` aktif) membuat Map tumbuh tanpa batas. Belum ada pembatasan per username.
2. **Kebijakan password lemah**: `validatePassword` hanya mewajibkan 6 karakter.
3. **CLI membocorkan password**: `--password <pw>` terlihat di process list dan shell history.
4. **Sesi tidak invalid saat password berubah**: `cli.js user passwd` mengubah hash di `data/users.json`, tetapi sesi aktif tetap valid sampai logout/kedaluwarsa.
5. **Sesi hanya disimpan di memori**: restart server membuat semua pengguna logout (sudah didokumentasikan, tetapi perlu keputusan eksplisit apakah dipertahankan).

## Tujuan

- Map rate limit selalu terbatas ukurannya dan tidak bisa diakali dengan mudah lewat header proxy.
- Password baru memenuhi panjang minimum yang lebih aman tanpa memutus akun lama.
- Password tidak muncul di argumen proses/history CLI.
- Perubahan password (dan penghapusan pengguna) langsung memutus sesi pengguna tersebut di server yang sedang berjalan.
- Peran pengguna tetap dibaca fresh dari `users.json` (sudah berjalan).

## Non-Tujuan

- Tidak menambah 2FA/OIDC pada milestone ini.
- Tidak mengubah skema hash scrypt yang sudah ada (tetap kompatibel dengan hash lama).
- Tidak wajib memindahkan sesi ke database; bila dipertahankan di memori, dokumentasikan keputusannya.

## Ruang Lingkup

**Termasuk:**
- `src/app.js`: pruning loginFails, limit ukuran, throttle per username, `trustProxy` policy, `getSession` validasi versi kredensial.
- `src/auth.js`: `validatePassword`, `UserStore` field `passwordChangedAt`/`credentialVersion`, `SessionStore` menyimpan penanda kredensial.
- `cli.js`: input password interaktif/stdin, pembaruan field penanda kredensial, opsi `--password` (tetap ada dengan peringatan atau dihapus).
- `server.js`/`README.md`: dokumentasi perilaku baru.

**Tidak termasuk:**
- Manajemen pengguna di UI (milestone 12).
- Rotasi audit log (milestone 3).

## Rancangan Teknis

### 1. Rate limit yang terbatas
- Simpan `loginFails` sebagai Map dengan TTL; jalankan pruning berkala pada heartbeat (setInterval 20 dtk yang sudah ada) atau saat ukuran melewati ambang (mis. 1000 entri).
- Batasi ukuran maksimum entri; buang yang paling lama.
- Tambahkan penghitung gagal per username (mis. 10 gagal / 15 menit) terlepas dari IP.
- Bila `trustProxy` aktif, hanya percaya `X-Forwarded-For` dari alamat proxy yang dikonfigurasi (opsional `trustedProxies`), atau dokumentasikan tegas bahwa `trustProxy` hanya untuk proxy tepercaya.

### 2. Kebijakan password
- Naikkan minimum ke 8 karakter (atau 10 untuk admin), maksimal tetap 200.
- Tolak password yang sama dengan username atau terlalu umum (opsional daftar kecil).
- Akun lama tetap bisa login; validasi hanya saat membuat/mengganti password.

### 3. CLI input password aman
- Jika `--password` tidak diberikan, minta password secara interaktif tanpa echo (atau baca dari stdin/env `HV_PASSWORD` untuk otomasi).
- Jika `--password` tetap dipakai, tampilkan peringatan ke stderr bahwa password terlihat di riwayat.
- Tetap cetak password acak bila mode generate yang dipakai.

### 4. Invalidasi sesi saat kredensial berubah
- Tambahkan `credentialVersion` (mis. timestamp `passwordChangedAt` atau hash pendek dari `passwordHash`) pada data pengguna.
- Saat login, simpan nilai ini di objek sesi (`authStamp`).
- Di `getSession`, setelah `users.find(sess.username)`, bandingkan stamp sesi dengan stamp pengguna saat ini. Jika berbeda: `sessions.destroy(token)` dan kembalikan `null` (401), SSE akan menerima `expired`.
- Dengan cara ini perubahan dari proses `cli.js` langsung terdeteksi tanpa komunikasi antarproses.
- Saat pengguna dihapus, perilaku sekarang sudah memutus sesi.

### 5. Keputusan sesi penyimpanan
- Dokumentasikan bahwa sesi in-memory adalah keputusan sadar untuk alat LAN.
- Opsional: tambahkan idle timeout terpisah dari TTL absolut, atau sliding renewal dengan batas absolut.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Naiknya minimum password mengganggu pembuatan user lama | Validasi hanya saat set/create; login tetap menerima hash lama |
| `credentialVersion` berubah saat edit manual users.json | Itu memang perilaku yang diinginkan; sesi lama logout |
| Prompt password interaktif tidak cocok untuk skrip otomasi | Sediakan env `HV_PASSWORD` atau flag dengan peringatan |
| Throttle per username bisa dipakai untuk DoS akun | Gunakan jendela waktu pendek dan pesan generik; rate limit IP tetap ada |

## Kriteria Penerimaan

- Map `loginFails` tidak melebihi batas yang ditetapkan walau ada ribuan IP berbeda.
- Password 7 karakter ditolak saat `user add`/`passwd`; password lama tetap bisa login.
- `node cli.js user passwd admin` tanpa `--password` meminta input tersembunyi dan tidak mencetak password ke riwayat.
- Setelah `cli.js user passwd`, request berikutnya dari sesi lama mendapat 401 dan SSE menerima event `expired`.
- Ada test untuk invalidasi sesi dan pruning rate limit.
