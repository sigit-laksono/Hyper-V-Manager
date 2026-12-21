# Task 14 - Riwayat Metrik dan Ringkasan Storage

Status: `[ ]` Belum mulai

## Fase 1 - Ring buffer metrik (`src/metrics.js`)

- [ ] Buat kelas `MetricsStore` dengan ring buffer untuk host dan per VM.
- [ ] Tentukan interval sampling (mis. tiap 15 dtk atau setiap N poll) dan jumlah maksimum sampel (mis. 1 jam).
- [ ] Sambungkan pencatatan sampel di `Manager.poll` saat snapshot sukses.
- [ ] Bersihkan data VM yang sudah tidak ada.
- [ ] Tambahkan test unit: penambahan sampel, batas ukuran, pembersihan VM, query rentang.

## Fase 2 - Endpoint & storage host

- [ ] Tambahkan `GET /api/metrics?range=...` (auth) di `src/app.js`.
- [ ] Tambahkan `GET /api/vms/:name/metrics?range=...` (auth).
- [ ] Validasi parameter `range` dan batasi maksimum (mis. 1 jam).
- [ ] Tambahkan ringkasan storage host di `scripts/agent.ps1` (dengan cache/TTL dan fallback aman).
- [ ] Normalisasi field storage di `src/hyperv.js`.
- [ ] Pastikan `DemoService` menyediakan data storage dan variasi metrik.

## Fase 3 - UI

- [ ] Buat komponen grafik SVG ringan (token tema Astryx, label aksesibel, tanpa gradient/glow).
- [ ] Tampilkan tren CPU/memori host di `StatsCards`.
- [ ] Tampilkan tren CPU/memori VM di drawer detail.
- [ ] Tampilkan ringkasan storage host (sembunyi bila data kosong).
- [ ] Ambil data metrik saat mount + refresh berkala dengan efisien (koordinasi dengan milestone 7).
- [ ] Pastikan responsif di layar sempit dan tidak overflow.

## Fase 4 - Test & verifikasi

- [ ] Test endpoint metrik: butuh login, rentang valid, rentang invalid ditolak/fallback.
- [ ] Uji mode demo: grafik bergerak dan storage tampil.
- [ ] Uji performa: jumlah request dan ukuran payload wajar.
- [ ] `npm run build`, `npx astryx doctor --built dist`, dan `npm test` lulus.
- [ ] Uji manual tampilan grafik di desktop dan mobile (320px/360px).

## Verifikasi

- [ ] Riwayat metrik tersedia dan terbatas memori.
- [ ] Grafik ringan tampil konsisten dengan tema.
- [ ] Ringkasan storage atau fallback aman berfungsi.

## Definisi Selesai

- Pengguna bisa melihat tren metrik host/VM dan ringkasan storage host tanpa membebani server.
