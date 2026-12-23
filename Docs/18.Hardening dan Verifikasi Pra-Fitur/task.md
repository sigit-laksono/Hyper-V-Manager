# Task 18 - Hardening dan Verifikasi Pra-Fitur

Status: `[x]` Implementasi dan verifikasi otomatis selesai 2026-12-23; menunggu commit `dist/` dan verifikasi manual browser/host Hyper-V uji (bukan blocker implementasi)

## Fase 1 - Rate limit (HARDEN-03)

- [x] Batasi key limiter username hanya untuk username yang memenuhi format 2-32 karakter.
- [x] Tetap catat kegagalan pada limiter IP untuk username tidak valid.
- [x] Tambahkan test username panjang dan banyak username tidak valid; pastikan Map username tidak tumbuh.
- [x] Pastikan pesan login tetap generik.

## Fase 2 - Build dan artefak (BUILD-01)

- [x] Ganti `build:check` dengan pemeriksaan Node lintas platform yang membaca `git status --porcelain -- dist`.
- [x] Pastikan pemeriksaan menangkap file tracked yang berubah dan file untracked.
- [x] Uji pemeriksaan dengan satu file `dist` untracked sementara di luar kondisi commit.
- [ ] Pastikan aset `dist` hasil perubahan frontend saat ini ikut tercatat saat user memutuskan commit. Build terbaru terbukti menghasilkan hash berbeda dari `dist/` lama; jangan timpa aset user, commit seluruh penghapusan/aset baru saat user memutuskan.

## Fase 3 - Cakupan test (TEST-01, TEST-02)

- [x] Tambahkan harness test store dengan stub browser API.
- [x] Ubah skenario STATE-02/03/04 dan navigasi URL/deep link lokal menjadi test otomatis.
- [x] Tambahkan pemeriksaan parser/sintaks PowerShell pada runner Windows.
- [x] Tambahkan Pester untuk fungsi PowerShell yang bisa memakai mock cmdlet.
- [x] Dokumentasikan prosedur verifikasi manual/self-hosted untuk operasi Hyper-V nyata.
- [x] Pastikan CI tidak pernah menjalankan penghapusan VM/disk pada runner publik.

## Fase 4 - Node dan dokumentasi (BUILD-02)

- [x] Selaraskan `engines` dengan Vite 8: `^20.19.0 || >=22.12.0`.
- [x] Perbarui pemeriksaan versi di `server.js` dan `start.ps1`.
- [x] Perbarui matriks CI agar mencakup batas versi minimum yang didukung.
- [x] Sinkronkan prasyarat Node di README dan pesan error startup.

## Fase 5 - Verifikasi akhir pra-fitur

- [x] Jalankan `npm test` dan `npm run lint`.
- [ ] Jalankan `npm run build:check` dan pastikan `dist` bersih/sinkron. Script dan alur build+commit sudah lolos di repo sementara; di workspace nyata check sengaja melaporkan `dist` karena masih ada perubahan/aset untracked milik user yang belum di-commit.
- [x] Jalankan pemeriksaan Astryx terhadap hasil build.
- [x] Jalankan test/verifikasi PowerShell yang relevan pada lingkungan pengujian.
- [x] Catat hasil verifikasi dan tanggal pada checklist milestone terkait.

## Hasil Verifikasi Otomatis 2026-12-23

- `npm test`: 165/165 lulus, termasuk HARDEN-03, BUILD-01, BUILD-02, test store/EventSource/deep link, dan mock operasi PowerShell.
- `npm run lint`: lulus.
- `npm run test:powershell`: parser `start.ps1`, `agent.ps1`, `ops.ps1`, `winrm.ps1` lolos; Pester 5/5 lulus (Windows PowerShell 5.1, Pester 3.4).
- Build produksi ke direktori sementara: lulus; `npx astryx doctor --built <dir>` menghasilkan 13 lulus, 0 gagal.
- `npm run build:check` di repo sementara dengan `dist` hasil build yang sudah di-commit: lulus dan melaporkan `dist/` bersih.
- Di workspace nyata, `node scripts/check-dist.mjs` sengaja gagal karena masih ada aset `dist` tracked yang berubah/terhapus dan aset baru untracked. Ini perilaku yang diharapkan sampai user menjalankan build dan menyertakan seluruh hasil di `dist/` saat commit.
- Verifikasi manual browser dan host Hyper-V nyata belum dijalankan; lihat `manual-verification.md`.

## Definisi Selesai

- [x] Username tidak valid/panjang tidak menambah ukuran Map rate limit secara berarti.
- [x] Build check menangkap aset `dist` untracked.
- [x] Risiko utama frontend lokal memiliki test regresi otomatis.
- [x] Script PowerShell memiliki pemeriksaan otomatis yang aman dan prosedur verifikasi host nyata.
- [x] Versi runtime dan build terdokumentasi konsisten.