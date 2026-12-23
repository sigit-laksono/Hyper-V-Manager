# ARD 14 - Riwayat Metrik dan Ringkasan Storage

- **Status:** Selesai (2026-12-22)
- **Prioritas:** Rendah
- **Estimasi:** 2-3 hari
- **Dependensi:** milestone 6 (polling) dan 7 (performa frontend) disarankan selesai lebih dulu

## Latar Belakang

Saat ini UI hanya menampilkan metrik sesaat: beban CPU host, memori host, CPU/memori per VM (dari poll 3 dtk). Tidak ada riwayat, sehingga sysadmin tidak bisa melihat tren (mis. lonjakan CPU beberapa menit terakhir, memori VM naik terus) atau kapasitas storage host.

README juga belum menyediakan ringkasan storage (volume host / ukuran VHD per VM sudah ada di detail, tetapi tidak ada gambaran total kapasitas host).

## Tujuan

- Menyimpan riwayat ringkas metrik host dan VM di memori (ring buffer) dengan ukuran terbatas.
- Menyediakan endpoint untuk mengambil riwayat dengan rentang waktu.
- Menampilkan grafik ringan (SVG buatan sendiri atau komponen ringan, tanpa library chart berat) di UI.
- Menampilkan ringkasan storage host (volume dan pemakaian) dari data PowerShell.

## Non-Tujuan

- Tidak membuat sistem monitoring/alerting lengkap (threshold alert, notifikasi).
- Tidak menyimpan metrik jangka panjang ke database eksternal (bisa sementara JSONL opsional).
- Tidak menambah halaman khusus monitoring terpisah (cukup di panel/drawer).

## Ruang Lingkup

**Termasuk:**
- Backend:
  - `src/metrics.js`: ring buffer metrik host + per VM (timestamp, cpuLoad, memoryFree/used, cpuUsage VM, memoryAssigned).
  - Integrasi di `Manager.poll` atau subscriber state.
  - Endpoint `GET /api/metrics?range=15m|1h` (auth) dan/atau `GET /api/vms/:name/metrics`.
  - `scripts/agent.ps1`: data storage host (mis. `Get-Volume` atau WMI logical disk, kapasitas VHD) untuk ringkasan.
  - `normalizeSnapshot` menambah field storage host (kompatibel mundur).
- Frontend:
  - Komponen grafik sparkline/line chart SVG ringan di `StatsCards` (tren host) dan `VmDrawer` (tren VM).
  - Ringkasan storage di `StatsCards` atau drawer.
  - Polling/refresh ringan untuk data metrik (mis. ambil ulang tiap 10-15 dtk atau sertakan dalam state).
- `DemoService`: hasilkan data metrik yang bervariasi untuk demo.
- Test ring buffer dan endpoint.

**Tidak termasuk:**
- Alerting, export jangka panjang, multi-host metrics.
- Grafik interaktif kompleks (zoom/pan).

## Rancangan Teknis

### 1. Ring buffer metrik (`src/metrics.js`)
- Simpan sampel pada setiap poll sukses (atau setiap N poll agar tidak terlalu rapat):
  ```js
  {
    ts: Date.now(),
    host: { cpuLoad, memoryUsed, memoryTotal },
    vms: { [vm.id atau nama]: { cpuUsage, memoryAssigned } }
  }
  ```
- Batas memori: simpan sampel untuk rentang maksimum (mis. 1 jam dengan interval efektif 15 dtk = 240 sampel; atau ambil 1 dari tiap 3 poll). Saat ini poll default 3 dtk; sebaiknya sampling metrik dilakukan tiap ~10-15 dtk agar 1 jam = 240-360 titik.
- Untuk VM: simpan map per VM dengan ring buffer masing-masing (mis. 240 titik) atau satu array sampel host yang berisi map VM; bersihkan VM yang sudah dihapus.
- Jangan menyimpan ke disk secara default; opsional konfigurasi `metricsPersist` bila diperlukan.

### 2. Endpoint
- `GET /api/metrics?range=15m` mengembalikan sampel host dalam rentang tersebut (maks 1 jam).
- `GET /api/vms/:name/metrics?range=15m` mengembalikan sampel VM (cari berdasarkan nama/id, normalisasi nama case-insensitive).
- Respons ringkas: `{ range, intervalMs, points: [...] }`.
- Endpoint dilindungi `requireAuth` (viewer boleh melihat).

### 3. Storage host (`scripts/agent.ps1`)
- Tambahkan `Get-StorageSummary` di snapshot host:
  - Volume yang relevan (mis. `Get-Volume` atau CIM `Win32_LogicalDisk` untuk drive tetap): drive letter/label, total, free.
  - Opsional: total ukuran VHD/VHDX yang terdaftar atau per-VM sudah ada di detail. Hindari query berat per poll; cache/refresh berinterval.
- Normalisasi di `src/hyperv.js` (`host.storage: [{ name, total, free }]`), toleran jika cmdlet tidak tersedia (fallback array kosong).

### 4. Frontend grafik ringan
- Buat komponen `Sparkline`/`MetricChart` berbasis SVG murni (path polyline) memakai token warna dari tema Astryx (tanpa hex mentah), dengan label aksesibel (`role="img"` + `aria-label` atau tabel ringkas).
- Tampilkan tren host CPU/memori di `StatsCards` (ukuran kecil) dan tren VM di drawer (CPU/memori beberapa menit terakhir).
- Ambil data metrik saat mount dan refresh berkala (interval terpisah dari SSE state atau ikut event state dengan throttling).
- Pastikan mengikuti `DESIGN.md` (tanpa gradient/glow, warna semantik, gerak minimal).

### 5. Demo
- `DemoService` mengembalikan data yang bervariasi sehingga grafik terlihat hidup di mode demo.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Memori server naik karena menyimpan metrik banyak VM | Batasi jumlah VM (mis. top 100 atau ring buffer per VM dihapus saat VM hilang) dan jumlah sampel |
| Polling tambahan membebani host | Sampling dilakukan dari snapshot yang sudah ada, bukan query baru ke Hyper-V |
| Query storage PowerShell berat/tidak tersedia | Cache dengan TTL panjang (mis. 60 dtk) dan fallback aman |
| Grafik menambah bundle/kompleksitas | SVG kustom ringan tanpa library chart |
| Tanggal/waktu zona waktu membingungkan | Gunakan timestamp ISO/epoch dan format lokal di klien |

## Kriteria Penerimaan

- Ring buffer menyimpan minimal 15 menit data dengan batas memori tetap dan pembersihan VM terhapus.
- Endpoint mengembalikan titik sesuai rentang dan dilindungi autentikasi.
- UI menampilkan grafik tren host dan VM tanpa lag berarti dan mengikuti token tema.
- Ringkasan storage host tampil (atau sembunyi dengan sopan bila data tidak tersedia).
- Mode demo menampilkan data bervariasi.
- Ada test unit untuk ring buffer/perhitungan rentang.
