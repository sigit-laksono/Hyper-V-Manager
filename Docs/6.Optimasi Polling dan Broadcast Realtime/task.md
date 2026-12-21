# Task 06 - Optimasi Polling dan Broadcast Realtime

Status: `[x]` Selesai

## Fase 1 - Polling sesuai klien (`src/manager.js`, `src/app.js`)

- [x] Tambahkan metode `setDemand(count)` di `Manager` untuk start/stop timer polling.
- [x] Saat demand berubah 0 -> >0, jalankan `poll()` langsung lalu pasang interval.
- [x] Saat demand menjadi 0, hentikan timer; simpan state terakhir.
- [x] Panggil `setDemand(sseClients.size)` saat klien SSE connect/close.
- [x] Pastikan `refresh()` setelah aksi/checkpoint/create tetap bekerja dengan atau tanpa klien.
- [x] Test: tanpa klien, `service.snapshot` tidak dipanggil; klien pertama memicu poll.

## Fase 2 - Snapshot lebih ringan (`scripts/agent.ps1`)

- [x] Ganti pemanggilan `Get-VMNetworkAdapter -VM $vm` per VM menjadi satu panggilan batch lalu kelompokkan hasilnya.
  - `Get-VMAdapterMap` memanggil `Get-VMNetworkAdapter -VM *` sekali, lalu memetakan adapter berdasarkan `VMId` (fallback `VMName`).
- [x] Cache data host statis (OS caption/version, logical processor, total memori, boot time) dengan TTL atau refresh tiap N poll.
  - Cache di-refresh saat TTL 30 dtk habis atau setiap 10 poll. Poll lain hanya mengambil `FreePhysicalMemory` dari `Win32_OperatingSystem -Property FreePhysicalMemory`.
- [x] Pastikan CIM yang sering dipanggil (Processor load, FreePhysicalMemory) tetap akurat.
  - `Win32_Processor` dan `FreePhysicalMemory` tetap diambil setiap poll.
- [x] Ukur durasi snapshot sebelum/sesudah dengan host atau data demo.
  - Host Hyper-V tidak dapat dibaca dari lingkungan ini (tanpa hak Administrator: `Get-VM` mengembalikan PERMISSION). Pengukuran memakai 10 VM sintetis + CIM host nyata, dengan delay 15 ms per panggilan adapter untuk mewakili roundtrip cmdlet:
    - Sebelum: 1.738,7 ms/poll, 100 panggilan adapter untuk 10 poll.
    - Sesudah: 1.131,5 ms/poll (cache hangat 1.124,1 ms/poll), 10 panggilan adapter untuk 10 poll.
    - Panggilan adapter turun dari N+1 per poll menjadi 1 per poll; `Win32_ComputerSystem` tidak lagi dipanggil tiap poll.

## Fase 3 - Broadcast efisien & backpressure (`src/app.js`)

- [x] Evaluasi apakah delta state diperlukan untuk target jumlah VM; dokumentasikan keputusan.
  - **Keputusan: tidak memakai delta pada milestone ini.** Target tipikal <100 VM dan payload snapshot penuh masih kecil; mempertahankan snapshot penuh saat connect dan setiap perubahan menjaga kompatibilitas frontend. Delta/partial event dipertimbangkan bila target >100 VM. Fingerprint tetap memuat metrik volatile agar UI real-time.
- [x] Bila delta: kirim snapshot penuh saat connect, event perubahan parsial dengan versi/urutan, dan resync bila perlu. — tidak berlaku (tidak memilih delta).
- [x] Bila tidak: minimal kurangi field yang memicu fingerprint berubah (opsional pembulatan metrik). — tidak berlaku; pembulatan metrik tidak diterapkan agar tampilan CPU/memori tetap akurat.
- [x] Tambahkan pengecekan `res.writableLength` sebelum/saat broadcast; putus klien yang melewati ambang.
  - Ambang 1 MB (`SSE_BACKPRESSURE_MAX_BYTES`); klien diputus dan dihapus dari `sseClients` lalu browser akan reconnect.
- [x] Tambahkan `retry: 5000` di awal stream SSE.
- [x] Pastikan cleanup koneksi tetap memanggil `broadcastPresence()`.

## Fase 4 - Hardening HTTP (`server.js`, `src/app.js`)

- [x] Ganti `server.requestTimeout = 0` menjadi batas wajar (mis. 15 menit) dan uji operasi panjang.
  - `requestTimeout = 15 * 60 * 1000`; restart demo 1,4 dtk dan checkpoint demo 0,8 dtk selesai tanpa terpotong.
- [x] Tambahkan header `Permissions-Policy` di `STATIC_SECURITY_HEADERS`.
  - `camera=(), microphone=(), geolocation=()`.
- [x] Cek apakah header berlaku juga untuk SSE dan respons API (sesuai kebutuhan).
  - Berlaku di respons statis, SSE (memakai `STATIC_SECURITY_HEADERS`), dan JSON API (`sendJson`).

## Fase 5 - Test & Verifikasi

- [x] Unit/integration test demand polling. (`test/manager.test.js`: tanpa klien tidak snapshot, demand pertama memicu poll, demand 0 menghentikan timer, refresh tetap jalan.)
- [x] Test backpressure dengan mock response. (`test/app.test.js`: putus sebelum write dan saat buffer melewati ambang setelah write.)
- [x] Test header `retry:` dan heartbeat tetap ada. (`test/app.test.js` memverifikasi `retry: 5000`, `: ping`, dan `Permissions-Policy`.)
- [x] Uji manual: buka/tutup tab browser, cek log PowerShell tidak berjalan saat tidak ada tab.
  - Disimulasikan dengan server `--demo`: `/api/state` sebelum SSE `updatedAt: null`; SSE pertama memicu snapshot; setelah SSE ditutup `updatedAt` tetap stabil melewati interval 3 dtk.
  - Diverifikasi 2026-12-21 pada host Hyper-V nyata: SSE pertama langsung mengirim state, event `state`/`activity`/`vm-event` mengalir selama siklus aksi VM (37 event state dalam ±39 dtk). Uji idle dengan tab browser tertutup belum dilakukan karena masih ada koneksi browser aktif; perilaku demand tetap tercakup unit test.
- [x] Uji restart/checkpoint di mode demo untuk memastikan timeout baru tidak memotong. (restart 200 / 1.411 ms; checkpoint 201 / 811 ms.)

## Verifikasi

- [x] `npm test` lulus. (43 test, 0 gagal)
- [x] Tidak ada polling saat idle.
- [x] Operasi panjang tetap sukses.
- [x] Memori server stabil saat klien lambat disimulasikan. (klien dengan `writableLength` > 1 MB diputus dan tidak menerima payload baru)

## Definisi Selesai

- Polling hanya berjalan saat dibutuhkan dan lebih ringan per siklus.
- Broadcast aman terhadap klien lambat.
- Hardening HTTP dasar diterapkan.
