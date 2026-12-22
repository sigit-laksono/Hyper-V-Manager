# Task 10 - Kebersihan Repo dan Konfigurasi

Status: `[x]` Selesai (diverifikasi 2026-12-22)

## Fase 1 - Rapikan git & kebijakan dist

- [x] Tinjau `git status` dan commit migrasi React/Astryx/Vite secara terpisah dari perubahan milestone lain.
- [x] Putuskan kebijakan `dist/` (tetap commit + cek sinkron, atau ignore + build saat deploy). Catat keputusan di README.
- [x] Bila tetap commit: tambahkan script `build:check` (rebuild lalu `git diff --exit-code dist`) dan pertimbangkan menjalankannya di CI.
- [x] Putuskan status `DESIGN.md` (disarankan di-commit) dan `anti-slop/` (pindah ke `Docs/audit/` atau ignore).
- [x] Perbarui `.gitignore` bila perlu.

## Fase 2 - Versi tunggal (`src/config.js`, `package.json`)

- [x] Baca `VERSION` dari `package.json` (bukan hardcode).
- [x] Pastikan tidak ada pemanggil yang mengharapkan format lain.
- [x] Verifikasi `/api/me` dan footer menampilkan versi yang sama.

## Fase 3 - Pengecekan start (`server.js`, `start.ps1`)

- [x] Cek `dist/index.html` saat server start; beri pesan jelas + perintah `npm run build` bila belum ada.
- [x] Cek versi Node >= 20 di `server.js` (atau `start.ps1`) dengan pesan yang jelas.
- [x] Di `start.ps1`, tambahkan pengecekan `dist/index.html`, keberadaan `node_modules`, dan instruksi build/install bila kurang.
- [x] Tambahkan peringatan konsol saat bind `0.0.0.0` dengan `cookieSecure: false`.
- [x] Uji `.\start.ps1 -Demo` dan `node server.js --demo` setelah perubahan.

## Fase 4 - Sinkronisasi dokumentasi & config

- [x] Sinkronkan `DEFAULT_CONFIG` (`src/config.js`), `config.example.json`, dan tabel konfigurasi `README.md` (termasuk opsi audit dari milestone 3).
- [x] Perbarui bagian struktur proyek di README (folder `Docs/`, test, dll).
- [x] Opsional: dokumentasikan/atur izin akses folder `data/` di Windows.
- [x] Cek ulang daftar batasan di README terhadap kondisi setelah milestone lain.

## Verifikasi

- [x] `git status` bersih / hanya file yang di-ignore.
- [x] `node server.js --demo` tanpa `dist` menampilkan pesan yang jelas.
- [x] Versi konsisten di package.json, `/api/me`, dan footer.
- [x] `npm run build` dan `npx astryx doctor --built dist` lulus.

## Definisi Selesai

- Repo bersih dan kebijakan artefak build jelas.
- Versi aplikasi satu sumber.
- Pengalaman start lebih informatif dan konfigurasi terdokumentasi sinkron.
