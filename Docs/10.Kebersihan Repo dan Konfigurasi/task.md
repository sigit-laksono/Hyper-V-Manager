# Task 10 - Kebersihan Repo dan Konfigurasi

Status: `[ ]` Belum mulai

## Fase 1 - Rapikan git & kebijakan dist

- [ ] Tinjau `git status` dan commit migrasi React/Astryx/Vite secara terpisah dari perubahan milestone lain.
- [ ] Putuskan kebijakan `dist/` (tetap commit + cek sinkron, atau ignore + build saat deploy). Catat keputusan di README.
- [ ] Bila tetap commit: tambahkan script `build:check` (rebuild lalu `git diff --exit-code dist`) dan pertimbangkan menjalankannya di CI.
- [ ] Putuskan status `DESIGN.md` (disarankan di-commit) dan `anti-slop/` (pindah ke `Docs/audit/` atau ignore).
- [ ] Perbarui `.gitignore` bila perlu.

## Fase 2 - Versi tunggal (`src/config.js`, `package.json`)

- [ ] Baca `VERSION` dari `package.json` (bukan hardcode).
- [ ] Pastikan tidak ada pemanggil yang mengharapkan format lain.
- [ ] Verifikasi `/api/me` dan footer menampilkan versi yang sama.

## Fase 3 - Pengecekan start (`server.js`, `start.ps1`)

- [ ] Cek `dist/index.html` saat server start; beri pesan jelas + perintah `npm run build` bila belum ada.
- [ ] Cek versi Node >= 20 di `server.js` (atau `start.ps1`) dengan pesan yang jelas.
- [ ] Di `start.ps1`, tambahkan pengecekan `dist/index.html`, keberadaan `node_modules`, dan instruksi build/install bila kurang.
- [ ] Tambahkan peringatan konsol saat bind `0.0.0.0` dengan `cookieSecure: false`.
- [ ] Uji `.\start.ps1 -Demo` dan `node server.js --demo` setelah perubahan.

## Fase 4 - Sinkronisasi dokumentasi & config

- [ ] Sinkronkan `DEFAULT_CONFIG` (`src/config.js`), `config.example.json`, dan tabel konfigurasi `README.md` (termasuk opsi audit dari milestone 3).
- [ ] Perbarui bagian struktur proyek di README (folder `Docs/`, test, dll).
- [ ] Opsional: dokumentasikan/atur izin akses folder `data/` di Windows.
- [ ] Cek ulang daftar batasan di README terhadap kondisi setelah milestone lain.

## Verifikasi

- [ ] `git status` bersih / hanya file yang di-ignore.
- [ ] `node server.js --demo` tanpa `dist` menampilkan pesan yang jelas.
- [ ] Versi konsisten di package.json, `/api/me`, dan footer.
- [ ] `npm run build` dan `npx astryx doctor --built dist` lulus.

## Definisi Selesai

- Repo bersih dan kebijakan artefak build jelas.
- Versi aplikasi satu sumber.
- Pengalaman start lebih informatif dan konfigurasi terdokumentasi sinkron.
