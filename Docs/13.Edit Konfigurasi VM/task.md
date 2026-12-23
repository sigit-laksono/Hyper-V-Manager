# Task 13 - Edit Konfigurasi VM

Status: `[x]` Selesai (diverifikasi otomatis & demo 2026-12-22; uji manual host Hyper-V nyata belum dilakukan)

## Fase 1 - Perancangan & backend validasi

- [x] Finalisasi daftar field yang didukung dan batasan state masing-masing (tulis di `src/limits.js`/`manager.js`).
- [x] Tambahkan validator `validateVmConfig(input)` di `src/manager.js` (tipe, rentang, nama field dikenal).
- [x] Definisikan pemetaan state yang diizinkan per field (`ALLOWED_CONFIG_STATES`).
- [x] Tambahkan dukungan data yang kurang di `normalizeDetails`/`agent.ps1` bila diperlukan.
- [x] Tambahkan data firmware Gen 2 di `Get-VmDetails`/`normalizeDetails`: `secureBoot`, `secureBootTemplate`, `bootOrder` (via `Get-VMFirmware`).
- [x] Definisikan validasi field firmware (`secureBoot`, `secureBootTemplate`, `bootOrder`) di `src/limits.js`/`manager.js`, termasuk daftar template yang diizinkan dan penolakan untuk VM Gen 1.

## Fase 2 - Operasi PowerShell (`scripts/ops.ps1`)

- [x] Tambahkan op `config-vm` dengan payload field yang berubah.
- [x] Implementasikan perubahan: CPU, memori statis, dynamic memory, notes, automation, checkpoint settings.
- [x] Implementasikan attach/detach ISO (Gen 1 & Gen 2), termasuk menjaga/mengatur boot device DVD untuk Gen 2.
- [x] Implementasikan perubahan firmware Gen 2: aktif/mati Secure Boot, pilih template (`MicrosoftWindows`/`MicrosoftUEFICertificateAuthority`), dan boot order/first boot device via `Set-VMFirmware`; wajib VM Off.
- [x] Perluas `create-vm` untuk menerima opsi Secure Boot/template pada Gen 2 dan menerapkannya via `Set-VMFirmware`.
- [x] Implementasikan connect/ganti switch NIC pada adapter yang dipilih.
- [x] Implementasikan rename VM dengan batasan state dan validasi nama (pakai `validateCreateSpec`-style).
- [ ] (Opsional fase 2) Implementasikan expand disk dengan validasi ukuran.
- [x] Lakukan validasi lengkap sebelum mengeksekusi perubahan; kembalikan ringkasan changes di `data`.
- [x] Pastikan error memakai kode terstruktur (milestone 4).

## Fase 3 - Manager & API

- [x] Tambahkan `updateVmConfig(vmName, input, user, ip)` di `Manager` memakai `_executeLocked`.
- [x] Audit `vm.config` dengan detail field yang berubah (tanpa data sensitif).
- [x] Tambahkan route `PATCH /api/vms/:name/config` di `src/app.js` dengan `requireAdmin` + CSRF.
- [x] Perbarui `DemoService` agar mendukung perubahan yang sama (termasuk Secure Boot/template/boot order dan opsi saat create Gen 2).
- [x] Pastikan refresh state dan emit `vmChanged` setelah perubahan.

## Fase 4 - Frontend

- [x] Tambahkan tombol "Edit Konfigurasi" di `VmDrawer.jsx` (admin).
- [x] Buat komponen dialog edit konfigurasi (gunakan komponen Astryx, tanpa `<div>` mentah).
- [x] Prefill form dari detail VM; tampilkan state loading/error.
- [x] Nonaktifkan/peringatkan field yang membutuhkan VM Off saat VM tidak Off.
- [x] Tambahkan section "Firmware / Boot" untuk VM Gen 2 di dialog edit: Enable Secure Boot, Selector Template, dan boot order/first boot device; nonaktifkan saat VM tidak Off.
- [x] Tambahkan opsi Secure Boot/template di dialog "Buat VM" untuk Gen 2 (default Windows, opsi Linux `MicrosoftUEFICertificateAuthority`, atau Secure Boot off).
- [x] Tangani submit sukses (toast, tutup modal, refresh) dan error (Banner).
- [x] Jika rename, perbarui `drawerVm` dan URL ke nama baru.
- [x] Pastikan viewer tidak bisa membuka dialog dan endpoint menolak.

## Fase 5 - Test & verifikasi

- [x] Unit test validator config untuk kasus valid/invalid/state salah, termasuk field firmware Gen 2 valid dan penolakan Gen 1.
- [x] Integration test endpoint: admin sukses, viewer 403, input invalid 400, state salah 409, lock 409.
- [x] Test mode demo untuk perubahan konfigurasi (termasuk Secure Boot/template/boot order dan create Gen 2 dengan opsi Linux).
- [ ] Uji manual di host Hyper-V nyata bila tersedia (CPU/memori saat Off, ISO, switch, rename, Secure Boot/template/boot order Gen 2 saat Off, create VM Gen 2 Linux).
- [x] `npm run build`, `npx astryx doctor --built dist`, dan `npm test` lulus.

## Verifikasi

- [x] Semua field yang disepakati bisa diubah lewat UI dan tercermin di detail, termasuk Secure Boot/template/boot order untuk VM Gen 2.
- [x] VM Gen 2 Linux bisa dibuat dari dialog Buat VM dengan Secure Boot template yang tepat (atau Secure Boot off).
- [x] Audit mencatat perubahan dengan detail.
- [x] Batasan state (termasuk firmware wajib Off) dan peran ditegakkan di server.

## Definisi Selesai

- Admin dapat mengelola konfigurasi VM umum dari UI dengan aman, teraudit, dan teruji.
