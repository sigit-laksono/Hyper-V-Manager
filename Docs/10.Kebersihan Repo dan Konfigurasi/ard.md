# ARD 10 - Kebersihan Repo dan Konfigurasi

- **Status:** Draft
- **Prioritas:** Sedang
- **Estimasi:** 0,5-1 hari
- **Dependensi:** tidak ada

## Latar Belakang

- Working tree saat analisis berisi migrasi frontend ke React 19 + Astryx + Vite yang belum di-commit: banyak `dist/assets/*` lama terhapus dan aset baru masih untracked, banyak file `web/src`, `src/hyperv.js`, `src/manager.js` termodifikasi. Selain itu `DESIGN.md` dan folder `anti-slop/` (laporan audit) untracked.
- `README.md` menyatakan `dist/` sengaja di-commit agar deployment tanpa npm bisa langsung jalan. Kebijakan ini sah, tetapi belum ada mekanisme yang memastikan `dist/` sinkron dengan source (risiko menjalankan build lama setelah pull).
- Nilai versi ada di dua tempat: `src/config.js` (`VERSION = '1.0.0'`) dan `package.json` (`"version": "1.0.0"`).
- `start.ps1` tidak memeriksa apakah `dist/index.html` ada, apakah `node_modules` terpasang, atau versi Node memenuhi `engines` (>=20).
- `config.js` membuat `config.json` default tanpa warning ketika bind ke `0.0.0.0` tanpa TLS.
- Ada dead code kecil di frontend (lihat milestone 8) dan laporan audit anti-slop tidak jelas apakah bagian dari repo atau artefak sementara.
- `requestTimeout`/default config lain dibahas di milestone 6, tetapi dokumentasi konfigurasi perlu sinkron.

## Tujuan

- Repo bersih: tidak ada perubahan migrasi menggantung; keputusan tentang `dist/`, `DESIGN.md`, dan `anti-slop/` jelas.
- Versi aplikasi berasal dari satu sumber (`package.json`).
- `start.ps1`/`server.js` memberi pesan jelas bila build belum ada atau Node tidak memenuhi syarat.
- Default config lebih aman atau terdokumentasi tegas.

## Non-Tujuan

- Tidak mengubah fitur aplikasi.
- Tidak memindahkan repo ke monorepo.
- Tidak menambah dependency build baru yang berat.

## Ruang Lingkup

**Termasuk:**
- Git: commit/rapikan migrasi, `.gitignore`, keputusan `dist/` dan `anti-slop/`.
- `package.json`, `src/config.js`, `server.js`: versi tunggal, cek versi Node.
- `start.ps1`: cek `dist/index.html`, Node version, pesan build.
- `README.md`, `config.example.json`: dokumentasi sinkron.
- Opsional: script `check:dist` atau pre-commit hook.

**Tidak termasuk:**
- Perubahan logika autentikasi (milestone 2).
- Hardening HTTP (milestone 6).

## Rancangan Teknis

### 1. Kebijakan git & dist
- Commit perubahan migrasi dalam satu commit yang rapi (source + `dist/` hasil build terbaru).
- Putuskan kebijakan `dist/`:
  - **Opsi A (sesuai README sekarang):** tetap commit `dist/`, tambahkan script `npm run build:check` yang rebuild lalu `git diff --exit-code dist/` (berguna di CI/pre-commit) agar build tidak tertinggal.
  - **Opsi B:** ignore `dist/`, wajibkan `npm install && npm run build` saat deploy, `start.ps1` menawarkan build otomatis.
- Tambahkan `dist/` policy ke `README.md`.
- Putuskan `DESIGN.md` di-commit (disarankan, karena jadi acuan desain). Untuk `anti-slop/`, pindahkan ke `Docs/audit/` atau tambahkan ke `.gitignore` bila hanya artefak lokal.

### 2. Versi tunggal
- Di `src/config.js`, baca versi dari `package.json` (mis. `JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)))`) atau `createRequire`. Ekspor `VERSION` tetap sama agar pemanggil tidak berubah.
- Pastikan `/api/me` dan tampilan footer mengikuti versi package.

### 3. Pengecekan saat start
- `server.js`: cek `public/index.html` (di `dist/`) ada; jika tidak, cetak pesan bahwa frontend belum di-build beserta perintahnya dan tetap jalankan API atau exit dengan jelas.
- `server.js`/`start.ps1`: cek `process.versions.node` mayor >= 20; beri pesan upgrade.
- `start.ps1`: bila `dist/index.html` tidak ada dan `node_modules` ada, tampilkan instruksi atau jalankan `npm run build` (dengan konfirmasi/opsi); bila `node_modules` tidak ada, sarankan `npm install`.
- Tambahkan peringatan di konsol bila `host` adalah `0.0.0.0` dan `cookieSecure` false: ingatkan hanya untuk LAN/HTTPS.

### 4. Konfigurasi & dokumentasi
- Pastikan semua kunci di `DEFAULT_CONFIG` ada di `config.example.json` dan tabel README (termasuk `auditMaxBytes`, `auditMaxFiles` dari milestone 3).
- Validasi nilai boolean dengan benar (mis. string `"false"` di JSON tidak terjadi; cukup).
- Opsional: perketat izin file `data/` di Windows (ACL) lewat `start.ps1`/dokumentasi.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Menghapus `dist/` dari git memutus alur deploy tanpa npm | Pilih opsi secara sadar bersama pemilik produk; default disarankan tetap commit + cek sinkron |
| Commit migrasi besar bercampur perubahan lain | Pisahkan commit sesuai milestone; commit migrasi dulu sebelum perbaikan |
| Cek build di pre-commit memperlambat commit | Jadikan opsional atau hanya di CI |
| Membaca package.json dengan path salah saat dibundel | Server dijalankan langsung dari Node ESM, gunakan `new URL` relatif modul |

## Kriteria Penerimaan

- `git status` bersih setelah milestone selesai (atau hanya file yang memang di-ignore).
- Versi di `/api/me`, footer UI, dan `package.json` selalu sama.
- Menjalankan `node server.js` tanpa `dist/index.html` memberi pesan jelas.
- `start.ps1` memeriksa build/Node/deps dan memberi instruksi yang bisa ditindaklanjuti.
- `config.example.json`, README, dan `DEFAULT_CONFIG` sinkron.
