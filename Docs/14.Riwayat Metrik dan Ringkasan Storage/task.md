# Task 14 - Riwayat Metrik dan Ringkasan Storage

Status: `[x]` Selesai (diverifikasi otomatis & demo 2026-12-22; uji manual host Hyper-V nyata belum dilakukan)

## Fase 1 - Ring buffer metrik (`src/metrics.js`)

- [x] Buat kelas `MetricsStore` dengan ring buffer untuk host dan per VM.
- [x] Tentukan interval sampling (mis. tiap 15 dtk atau setiap N poll) dan jumlah maksimum sampel (mis. 1 jam).
- [x] Sambungkan pencatatan sampel di `Manager.poll` saat snapshot sukses.
- [x] Bersihkan data VM yang sudah tidak ada.
- [x] Tambahkan test unit: penambahan sampel, batas ukuran, pembersihan VM, query rentang.

## Fase 2 - Endpoint & storage host

- [x] Tambahkan `GET /api/metrics?range=...` (auth) di `src/app.js`.
- [x] Tambahkan `GET /api/vms/:name/metrics?range=...` (auth).
- [x] Validasi parameter `range` dan batasi maksimum (mis. 1 jam).
- [x] Tambahkan ringkasan storage host di `scripts/agent.ps1` (dengan cache/TTL dan fallback aman).
- [x] Normalisasi field storage di `src/hyperv.js`.
- [x] Pastikan `DemoService` menyediakan data storage dan variasi metrik.

## Fase 3 - UI

- [x] Buat komponen grafik SVG ringan (token tema Astryx, label aksesibel, tanpa gradient/glow).
- [x] Tampilkan tren CPU/memori host di `StatsCards`.
- [x] Tampilkan tren CPU/memori VM di drawer detail.
- [x] Tampilkan ringkasan storage host (sembunyi bila data kosong).
- [x] Ambil data metrik saat mount + refresh berkala dengan efisien (koordinasi dengan milestone 7).
- [x] Pastikan responsif di layar sempit dan tidak overflow.

## Fase 4 - Test & verifikasi

- [x] Test endpoint metrik: butuh login, rentang valid, rentang invalid ditolak/fallback.
- [x] Uji mode demo: grafik bergerak dan storage tampil.
- [x] Uji performa: jumlah request dan ukuran payload wajar.
- [x] `npm run build`, `npx astryx doctor --built dist`, dan `npm test` lulus.
- [x] Uji manual tampilan grafik di desktop dan mobile (320px/360px).

## Verifikasi

- [x] Riwayat metrik tersedia dan terbatas memori.
- [x] Grafik ringan tampil konsisten dengan tema.
- [x] Ringkasan storage atau fallback aman berfungsi.

## Catatan Implementasi

- **Ring buffer:** sampel host/VM dicatat dari snapshot yang sudah ada, throttle 15 dtk (bukan tiap poll 3 dtk), maksimal 240 titik (1 jam) dan 150 VM. `metricsIntervalMs` bisa diatur di `config.json` (clamp 5-300 dtk).
- **Endpoint:** `range` menerima `90s`/`15m`/`1h`; rentang >1 jam dipotong, format salah → 400, VM tidak ada → 404. Payload 15 menit sekitar 5 KB.
- **Storage host:** `Win32_LogicalDisk` (drive tetap) dengan fallback `Get-Volume`, cache TTL 60 dtk; `normalizeSnapshot` membuang volume tanpa ukuran sehingga UI menyembunyikannya bila kosong.
- **Frontend:** `MetricChart` SVG murni (polyline, token `--color-text-info`/`--color-border`), data host diambil saat mount + tiap 15 dtk; tren VM diambil saat drawer dibuka dan ikut refresh selama drawer terbuka.
- **Memori VM (alokasi vs terpakai):** `memoryStartup` = total alokasi yang di-set pengguna (mis. 4 GB), `memoryDemand` = pemakaian nyata, `memoryAssigned` = yang sedang terpasang. Kartu VM menampilkan `terpakai / alokasi`, drawer menampilkan rentang dinamis + batas alokasi + terpakai/terpasang, dan grafik tren memori VM diskalakan ke alokasi (bukan `memoryMaximum` 1 TB). Sampel metrik VM menyimpan `memoryAllocated` dan `memoryUsed` selain `memoryAssigned`.
- **Demo:** riwayat sintetis 1 jam di-seed sekali saat poll pertama agar grafik langsung terlihat; storage demo 3 volume dengan pemakaian bergerak lambat.
- **Sisa:** uji manual pada host Hyper-V nyata (query storage & grafik dengan beban asli) belum dilakukan.

## Definisi Selesai

- Pengguna bisa melihat tren metrik host/VM dan ringkasan storage host tanpa membebani server.