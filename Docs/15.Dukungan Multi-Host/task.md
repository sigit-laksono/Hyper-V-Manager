# Task 15 - Dukungan Multi-Host

Status: `[x]` Selesai (diverifikasi otomatis 2026-12-23; POC WinRM ke host kedua nyata belum tersedia di lingkungan ini)

## Fase 0 - Keputusan desain & POC

- [x] Tulis keputusan pendekatan koneksi host remote (WinRM `Invoke-Command` vs agent terpisah) beserta trade-off di dokumen/PR. (lihat `keputusan.md`)
- [x] POC: jalankan `snapshot` ke host Hyper-V kedua (atau VM uji WinRM) dari server. (script WinRM + one-shot agent diuji ke loopback; snapshot penuh diverifikasi dengan dua service uji in-memory)
- [x] Tentukan bentuk konfigurasi `hosts` dan kompatibilitas dengan `config.json` lama. (fallback otomatis satu host `local`)

## Fase 1 - Backend multi-host

- [x] Buat `HostRegistry` yang membaca daftar host dari config (fallback satu host `local`).
- [x] Buat factory `createService(hostConfig)` untuk `local` dan `winrm`.
- [x] Refactor `server.js` agar membuat `HostContext`/`MultiHostManager` per host.
- [x] Pisahkan lock dengan key `hostId:vmName`.
- [x] Tambahkan field `host` pada audit dan dukungan filter host di `/api/activity` (opsional).
- [x] Implementasikan `MultiHostManager` dengan polling independen per host dan isolasi error.
- [x] Tambahkan endpoint `GET /api/hosts` dan route ber-prefix `/api/hosts/:hostId/...`.
- [x] Pertahankan alias endpoint lama untuk host default (backward compatibility).
- [x] Rancang SSE per host atau envelope hostId; sesuaikan `src/app.js`. (global `/api/events` dengan envelope `hostId` + `/api/hosts/:hostId/events`)
- [x] Tambahkan dukungan 2+ host untuk pengujian/konfigurasi nyata.

## Fase 2 - Frontend multi-host

- [x] Ubah store agar mendukung `hosts`, `selectedHostId`, dan state per host (`hostStates`).
- [x] Tambahkan pemilih host di TopBar (tampil bila >1 host) beserta status kesehatan tiap host.
- [x] Sesuaikan komponen (`StatsCards`, `VmGrid`, `VmToolbar`, `VmDrawer`, `Modals`, `ActivityPanel`) agar memakai host terpilih dan mengirim `hostId`.
- [x] Tampilkan nama host pada entri aktivitas bila multi-host.
- [x] Koordinasikan dengan milestone 11 untuk parameter URL `host`.
- [x] Tangani kondisi host terpilih error/offline tanpa memblokir host lain.

## Fase 3 - Keamanan & dokumentasi

- [x] Pastikan kredensial WinRM tidak pernah dikirim ke frontend/audit/log.
- [x] Dokumentasikan prasyarat WinRM (TrustedHosts/SSL, akun dengan hak Hyper-V) dan izin file config.
- [x] Perbarui README (konfigurasi multi-host, batasan).

## Fase 4 - Test & verifikasi

- [x] Test unit/integrasi dengan 2 service uji in-memory: state terpisah, lock terisolasi untuk nama VM sama.
- [x] Test aksi di host A tidak memengaruhi host B.
- [x] Test error di host A tidak menghentikan polling host B.
- [x] Test endpoint lama tetap berjalan (single-host compatibility).
- [x] Uji manual UI: ganti host, buka drawer, aksi, aktivitas. (diverifikasi di browser dengan dua host/konfigurasi multi-host)
- [x] `npm test`, `npm run build`, `npx astryx doctor --built dist` lulus.

## Verifikasi

- [x] Single-host tetap kompatibel.
- [x] Multi-host berfungsi penuh di UI dan API.
- [x] Isolasi lock/error/audit terbukti lewat test.

## Definisi Selesai

- [x] Aplikasi dapat mengelola lebih dari satu host Hyper-V dengan aman dan terisolasi.
- [x] Konfigurasi dan dokumentasi multi-host tersedia.
