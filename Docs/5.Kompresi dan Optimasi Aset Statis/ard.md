# ARD 05 - Kompresi dan Optimasi Aset Statis

- **Status:** Draft
- **Prioritas:** Tinggi
- **Estimasi:** 1 hari
- **Dependensi:** tidak ada

## Latar Belakang

Build produksi saat ini di `dist/assets/`:
- `index-*.js` sekitar **1.016 KB** (belum terkompresi).
- `index-*.css` sekitar **378 KB** (belum terkompresi).
- Beberapa chunk lazy (`Modals`, `VmDrawer`, `SelectorBottomSheetFrame`, dll).

`src/app.js` (`serveStatic`) menyajikan file apa adanya tanpa negosiasi `Accept-Encoding`, sehingga browser di LAN menerima ~1,4 MB teks mentah pada kunjungan pertama. Vite sudah memberi peringatan chunk >500 KB. Selain itu:

- Cache header untuk `/assets/` sudah `immutable`, tetapi tidak ada kompresi.
- `serveStatic` memanggil `fs.statSync` sinkron pada setiap request.
- Belum ada pemisahan chunk vendor yang stabil antar-build (React/Astryx/Lucide bercampur dengan kode aplikasi), sehingga perubahan kecil pada aplikasi bisa mengubah hash chunk utama.

## Tujuan

- Aset teks (JS, CSS, HTML, SVG, JSON, font tidak perlu) dikirim terkompresi (Brotli/Gzip) sesuai `Accept-Encoding`.
- Waktu muat awal turun signifikan (target: >60% ukuran transfer JS+CSS).
- Chunk vendor stabil dan bisa di-cache lintas rilis.
- Penanganan file statis tidak memblokir event loop.

## Non-Tujuan

- Tidak mengganti Astryx atau menghapus komponen yang dipakai.
- Tidak menambah CDN eksternal (proyek tetap self-hosted, CSP `'self'`).
- Tidak mengubah desain UI.

## Ruang Lingkup

**Termasuk:**
- `src/app.js`: kompresi on-the-fly dengan cache atau penyajian file `.gz`/`.br` precompressed; `fs.promises.stat`; `Vary: Accept-Encoding`.
- `vite.config.js`: `manualChunks` untuk vendor; konfigurasi build yang relevan.
- `package.json`: script build (bila perlu precompress).
- Test header respons statis.
- Pengukuran before/after di laporan.

**Tidak termasuk:**
- Optimasi polling backend (milestone 6).
- Perubahan frontend React (milestone 7).

## Rancangan Teknis

### 1. Kompresi respons statis
Pilihan pendekatan:
- **A. On-the-fly dengan cache di memori**: saat file statis berukuran > 1 KB dan tipenya kompresibel, kompresi dengan `zlib.brotliCompressSync`/`gzipSync` sekali, simpan `{ mtimeMs, size, br, gz }` di Map (dibatasi ukurannya, mis. LRU 50 file). Request berikutnya tinggal mengirim buffer. Sederhana, tanpa mengubah alur build.
- **B. Precompress saat build**: script kecil setelah `vite build` membuat `.br`/`.gz` untuk tiap aset, server memilih file precompressed jika ada. Paling hemat CPU runtime.

Rekomendasi: **B** untuk aset `/assets/` (hash tetap, dibuat saat build) plus fallback **A** untuk `index.html`/file kecil, atau cukup **A** dengan cache bila ingin minim perubahan tooling. Keduanya harus:
- Cek `req.headers['accept-encoding']` untuk `br` lalu `gzip`.
- Set `Content-Encoding`, `Vary: Accept-Encoding`, dan `Content-Length` yang sesuai.
- Tidak mengompresi file yang sudah kecil (< 1 KB) atau tipe non-teks.
- Tetap mendukung `HEAD` tanpa body (header benar).

### 2. Stat file async & cache metadata
- Ganti `fs.statSync` + `fs.createReadStream` dengan `fs.promises.stat` (atau cache stat berbasis path+mtime) dan `fs.createReadStream` tetap untuk streaming file besar.
- Tangani error stream dengan benar (404/500).

### 3. Chunk vendor (`vite.config.js`)
- Gunakan `build.rollupOptions.output.manualChunks` untuk memisahkan:
  - `react`, `react-dom` (vendor-react),
  - `@astryxdesign/*` dan `@stylexjs/*` (vendor-astryx),
  - `lucide-react` (vendor-icons).
- Pastikan chunk lazy tetap terpisah.
- Evaluasi `build.chunkSizeWarningLimit` hanya untuk dokumentasi, bukan menyembunyikan masalah.

### 4. Pengukuran
- Catat ukuran file sebelum/sesudah (raw, gzip, brotli) dan jumlah request/chunk.
- Verifikasi `Content-Encoding` dengan `curl -H "Accept-Encoding: br" -I` dan di DevTools.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Kompresi on-the-fly memakan CPU saat banyak request | Cache buffer terkompresi per file/mtime; atau precompress saat build |
| Browser/proxy tidak mendukung br | Fallback gzip lalu identity |
| Cache salah menyajikan versi lama | Key cache memakai path + mtime + size; aset hashed immutable |
| Chunk vendor tidak sengaja memuat modul yang berubah-ubah | Hanya masukkan node_modules spesifik; verifikasi hash stabil setelah build berulang |

## Kriteria Penerimaan

- Request dengan `Accept-Encoding: br` atau `gzip` menerima `Content-Encoding` yang sesuai dan `Vary: Accept-Encoding`.
- Ukuran transfer JS+CSS turun minimal 60% dibanding sebelum (dicatat di task).
- `npm run build` tetap sukses dan `npx astryx doctor --built dist` lulus.
- Request statis tidak memakai `statSync` di jalur utama.
- Chunk vendor terpisah dan tidak berubah hash saat hanya kode aplikasi yang diubah.
