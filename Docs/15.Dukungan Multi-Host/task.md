# Task 15 - Dukungan Multi-Host

Status: `[ ]` Belum mulai

## Fase 0 - Keputusan desain & POC

- [ ] Tulis keputusan pendekatan koneksi host remote (WinRM `Invoke-Command` vs agent terpisah) beserta trade-off di dokumen/PR.
- [ ] POC: jalankan `snapshot` ke host Hyper-V kedua (atau VM uji WinRM) dari server.
- [ ] Tentukan bentuk konfigurasi `hosts` dan kompatibilitas dengan `config.json` lama.

## Fase 1 - Backend multi-host

- [ ] Buat `HostRegistry` yang membaca daftar host dari config (fallback satu host `local`).
- [ ] Buat factory `createService(hostConfig)` untuk `local`, `winrm`, dan `demo`.
- [ ] Refactor `server.js` agar membuat `HostContext`/`MultiHostManager` per host.
- [ ] Pisahkan lock dengan key `hostId:vmName`.
- [ ] Tambahkan field `host` pada audit dan dukungan filter host di `/api/activity` (opsional).
- [ ] Implementasikan `MultiHostManager` dengan polling independen per host dan isolasi error.
- [ ] Tambahkan endpoint `GET /api/hosts` dan route ber-prefix `/api/hosts/:hostId/...`.
- [ ] Pertahankan alias endpoint lama untuk host default (backward compatibility).
- [ ] Rancang SSE per host atau envelope hostId; sesuaikan `src/app.js`.
- [ ] Tambahkan dukungan 2+ host di mode demo.

## Fase 2 - Frontend multi-host

- [ ] Ubah store agar mendukung `hosts`, `selectedHostId`, dan state per host.
- [ ] Tambahkan pemilih host di TopBar (tampil bila >1 host) beserta status kesehatan tiap host.
- [ ] Sesuaikan komponen (`StatsCards`, `VmGrid`, `VmToolbar`, `VmDrawer`, `Modals`, `ActivityPanel`) agar memakai host terpilih dan mengirim `hostId`.
- [ ] Tampilkan nama host pada entri aktivitas bila multi-host.
- [ ] Koordinasikan dengan milestone 11 untuk parameter URL `host`.
- [ ] Tangani kondisi host terpilih error/offline tanpa memblokir host lain.

## Fase 3 - Keamanan & dokumentasi

- [ ] Pastikan kredensial WinRM tidak pernah dikirim ke frontend/audit/log.
- [ ] Dokumentasikan prasyarat WinRM (TrustedHosts/SSL, akun dengan hak Hyper-V) dan izin file config.
- [ ] Perbarui README (konfigurasi multi-host, batasan).

## Fase 4 - Test & verifikasi

- [ ] Test unit/integrasi dengan 2 `DemoService`: state terpisah, lock terisolasi untuk nama VM sama.
- [ ] Test aksi di host A tidak memengaruhi host B.
- [ ] Test error di host A tidak menghentikan polling host B.
- [ ] Test endpoint lama tetap berjalan (single-host compatibility).
- [ ] Uji manual UI: ganti host, buka drawer, aksi, aktivitas.
- [ ] `npm test`, `npm run build`, `npx astryx doctor --built dist` lulus.

## Verifikasi

- [ ] Single-host tetap kompatibel.
- [ ] Multi-host demo berfungsi penuh di UI dan API.
- [ ] Isolasi lock/error/audit terbukti lewat test.

## Definisi Selesai

- Aplikasi dapat mengelola lebih dari satu host Hyper-V dengan aman dan terisolasi.
- Konfigurasi dan dokumentasi multi-host tersedia.
