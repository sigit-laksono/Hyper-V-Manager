# Task 05 - Kompresi dan Optimasi Aset Statis

Status: `[x]` Selesai

## Fase 1 - Baseline pengukuran

- [x] Catat ukuran `dist/assets/*.js` dan `*.css` sebelum perubahan. (total raw 1.603.044 B)
- [x] Ukur ukuran gzip/brotli dengan alat (mis. `gzip -c file | wc -c` atau Node zlib).
- [x] Simpan angka baseline di catatan PR/commit. (lihat bagian Hasil Pengukuran di bawah)

## Fase 2 - Kompresi (`src/app.js`)

- [x] Pilih pendekatan (precompress saat build atau cache on-the-fly); dokumentasikan pilihan di komentar/PR.
  - Dipilih **on-the-fly + cache LRU di memori** (ket: path + mtimeMs + size, maks 50 file, kualitas brotli 5 / gzip level 6). Tidak ada file `.br`/`.gz` tambahan di `dist/`.
- [x] Implementasikan deteksi `Accept-Encoding` untuk `br` dan `gzip`. (`parseAcceptedEncodings` + `selectEncoding`, menghormati q-value dan wildcard)
- [x] Set header `Content-Encoding`, `Vary: Accept-Encoding`, `Content-Length` sesuai.
- [x] Pastikan `HEAD` request mengembalikan header sama tanpa body.
- [x] Batasi kompresi hanya untuk tipe teks dan ukuran > 1 KB. (`.html`, `.js`, `.mjs`, `.css`, `.json`, `.svg`, `.txt`; `> 1024 B`)
- [x] Tambahkan cache terkompresi dengan key path + mtimeMs + size (dibatasi jumlahnya) bila memakai on-the-fly.
- [x] Bila memilih precompress: tambahkan script build (`scripts/precompress.mjs` atau plugin Vite) dan pastikan `npm run build` menjalankannya. — tidak berlaku, memilih on-the-fly + cache.
- [x] Ganti `fs.statSync` di `serveStatic` dengan versi async/cache. (`fs.promises.stat` + `serveStatic` async)
- [x] Pastikan error stream ditangani (tidak crash). (stream hanya di-pipe setelah `open`; error sebelum header -> 404, sesudah header -> `res.destroy()`; fallback aman ke identity bila kompresi gagal)

## Fase 3 - Chunk vendor (`vite.config.js`)

- [x] Tambahkan `build.rollupOptions.output.manualChunks` untuk react, astryx/stylex, lucide.
  - Catatan: Vite 8 memakai Rolldown. `manualChunks` di-shim dan menarik dependency rekursif (React ikut masuk ke `vendor-astryx`). Implementasi memakai API setara yang direkomendasikan: `build.rolldownOptions.output.codeSplitting.groups` dengan `includeDependenciesRecursively: false`, sehingga `vendor-react`, `vendor-astryx`, dan `vendor-icons` terpisah.
- [x] Build dua kali dengan perubahan kecil fiktif pada kode aplikasi (lalu kembalikan) untuk memastikan hash vendor stabil.
  - Hash `vendor-react-B-TpFxQF.js`, `vendor-astryx-D0agrors.js`, `vendor-astryx-BesoYOsE.css`, `vendor-icons-DA2c2qLi.js` identik sebelum/sesudah perubahan kecil pada `web/src/format.js`.
- [x] Cek tidak ada chunk yang gagal dimuat oleh CSP (`script-src 'self'`). Semua chunk same-origin di `/assets/`, `dist/index.html` tidak memuat script inline.

## Fase 4 - Test & Verifikasi

- [x] Tambahkan test HTTP untuk header kompresi (menggunakan `createRequestHandler` dan file fixture). (`test/static.test.js`)
- [x] Verifikasi dengan `curl -I -H "Accept-Encoding: br"` dan `gzip`.
- [x] Jalankan `npm run build` dan `npx astryx doctor --built dist`. (lulus, 0 fail)
- [x] Uji manual mode demo: halaman termuat, chunk lazy (drawer/modal) tetap jalan. (server `--demo` diuji via curl: HTML/JS/CSS dan chunk `Modals-*.js` merespons 200; verifikasi visual browser tidak tersedia di lingkungan ini)
- [x] Catat hasil before/after di ringkasan milestone. (lihat Hasil Pengukuran)

## Hasil Pengukuran (sebelum vs sesudah, JS+CSS di `dist/assets/`)

Baseline (sebelum perubahan):

| Ukuran | Byte | KB |
| --- | ---: | ---: |
| Raw | 1.603.044 | 1.565,5 |
| Gzip (zlib default, level 6) | 457.126 | 446,4 |
| Brotli (zlib default, q11) | 378.329 | 369,5 |

Sesudah perubahan (setelah split vendor + pengaturan kompresi server br q5 / gzip level 6):

| Ukuran | Byte | KB | Hemat vs raw |
| --- | ---: | ---: | ---: |
| Raw | 1.598.573 | 1.561,1 | - |
| Gzip (level 6) | 449.529 | 439,0 | 71,9% |
| Brotli (q5) | 408.735 | 399,2 | 74,4% |

Chunk hasil build: `vendor-react` (217,8 KB), `vendor-astryx` (895,8 KB + CSS 372,2 KB), `vendor-icons` (14,6 KB), `intl-messageformat` (32,8 KB), `index` (38,7 KB), chunk lazy `Modals`/`VmDrawer`, `rolldown-runtime`, `preload-helper`.

Verifikasi `curl -I` pada server `--demo`:
- `Accept-Encoding: br` -> `Content-Encoding: br`, `Vary: Accept-Encoding`, `Content-Length` sesuai body terkompresi.
- `Accept-Encoding: gzip` -> `Content-Encoding: gzip`, `Vary: Accept-Encoding`.
- Tanpa `Accept-Encoding` -> identity tanpa `Content-Encoding`, `Content-Length` ukuran mentah.

## Verifikasi

- [x] `Content-Encoding` benar untuk br/gzip/identity.
- [x] `Vary: Accept-Encoding` ada.
- [x] Pengurangan ukuran transfer minimal 60% untuk JS+CSS. (brotli -74,4% / gzip -71,9%)
- [x] Build & doctor lulus.
- [x] `npm test` lulus (37 test, termasuk 7 test kompresi statis).

## Definisi Selesai

- Aset statis disajikan terkompresi dengan fallback yang aman.
- Chunk vendor terpisah dan stabil.
- Baseline dan hasil pengukuran terdokumentasi.
