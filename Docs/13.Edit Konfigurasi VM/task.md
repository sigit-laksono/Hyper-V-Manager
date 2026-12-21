# Task 13 - Edit Konfigurasi VM

Status: `[ ]` Belum mulai

## Fase 1 - Perancangan & backend validasi

- [ ] Finalisasi daftar field yang didukung dan batasan state masing-masing (tulis di `src/limits.js`/`manager.js`).
- [ ] Tambahkan validator `validateVmConfig(input)` di `src/manager.js` (tipe, rentang, nama field dikenal).
- [ ] Definisikan pemetaan state yang diizinkan per field (`ALLOWED_CONFIG_STATES`).
- [ ] Tambahkan dukungan data yang kurang di `normalizeDetails`/`agent.ps1` bila diperlukan.

## Fase 2 - Operasi PowerShell (`scripts/ops.ps1`)

- [ ] Tambahkan op `config-vm` dengan payload field yang berubah.
- [ ] Implementasikan perubahan: CPU, memori statis, dynamic memory, notes, automation, checkpoint settings.
- [ ] Implementasikan attach/detach ISO (Gen 1 & Gen 2).
- [ ] Implementasikan connect/ganti switch NIC pada adapter yang dipilih.
- [ ] Implementasikan rename VM dengan batasan state dan validasi nama (pakai `validateCreateSpec`-style).
- [ ] (Opsional fase 2) Implementasikan expand disk dengan validasi ukuran.
- [ ] Lakukan validasi lengkap sebelum mengeksekusi perubahan; kembalikan ringkasan changes di `data`.
- [ ] Pastikan error memakai kode terstruktur (milestone 4).

## Fase 3 - Manager & API

- [ ] Tambahkan `updateVmConfig(vmName, input, user, ip)` di `Manager` memakai `_executeLocked`.
- [ ] Audit `vm.config` dengan detail field yang berubah (tanpa data sensitif).
- [ ] Tambahkan route `PATCH /api/vms/:name/config` di `src/app.js` dengan `requireAdmin` + CSRF.
- [ ] Perbarui `DemoService` agar mendukung perubahan yang sama.
- [ ] Pastikan refresh state dan emit `vmChanged` setelah perubahan.

## Fase 4 - Frontend

- [ ] Tambahkan tombol "Edit Konfigurasi" di `VmDrawer.jsx` (admin).
- [ ] Buat komponen dialog edit konfigurasi (gunakan komponen Astryx, tanpa `<div>` mentah).
- [ ] Prefill form dari detail VM; tampilkan state loading/error.
- [ ] Nonaktifkan/peringatkan field yang membutuhkan VM Off saat VM tidak Off.
- [ ] Tangani submit sukses (toast, tutup modal, refresh) dan error (Banner).
- [ ] Jika rename, perbarui `drawerVm` dan URL ke nama baru.
- [ ] Pastikan viewer tidak bisa membuka dialog dan endpoint menolak.

## Fase 5 - Test & verifikasi

- [ ] Unit test validator config untuk kasus valid/invalid/state salah.
- [ ] Integration test endpoint: admin sukses, viewer 403, input invalid 400, state salah 409, lock 409.
- [ ] Test mode demo untuk perubahan konfigurasi.
- [ ] Uji manual di host Hyper-V nyata bila tersedia (CPU/memori saat Off, ISO, switch, rename).
- [ ] `npm run build`, `npx astryx doctor --built dist`, dan `npm test` lulus.

## Verifikasi

- [ ] Semua field yang disepakati bisa diubah lewat UI dan tercermin di detail.
- [ ] Audit mencatat perubahan dengan detail.
- [ ] Batasan state dan peran ditegakkan di server.

## Definisi Selesai

- Admin dapat mengelola konfigurasi VM umum dari UI dengan aman, teraudit, dan teruji.
