# ARD 06 - Optimasi Polling dan Broadcast Realtime

- **Status:** Selesai
- **Prioritas:** Sedang
- **Estimasi:** 2-3 hari
- **Dependensi:** milestone 1 (agent) dan 5 (aset) sebaiknya selesai lebih dulu

## Latar Belakang

- `Manager.start()` di `src/manager.js` menjalankan polling setiap `pollIntervalMs` (default 3 dtk) terus-menerus, termasuk saat tidak ada klien SSE yang terhubung. Di host Hyper-V, tiap poll menjalankan PowerShell yang memanggil CIM (`Win32_OperatingSystem`, `Win32_ComputerSystem`, `Win32_Processor`) dan `Get-VMNetworkAdapter` untuk setiap VM (N+1 query) sehingga membebani CPU host saat idle.
- `_broadcastState` membandingkan fingerprint yang memasukkan `cpuUsage` dan memori terpakai yang hampir selalu berubah, sehingga setiap poll mengirim seluruh state VM ke semua klien SSE.
- `broadcast()` di `src/app.js` menulis ke semua klien tanpa memeriksa backpressure (`res.write` bisa mengembalikan false) dan tanpa batas; klien lambat bisa menumpuk buffer di memori server.
- Belum ada event `retry:` di stream SSE; browser memakai default reconnection.
- `server.js` menyetel `requestTimeout = 0` (tanpa timeout request) dan belum ada header `Permissions-Policy`.

## Tujuan

- Tidak ada polling PowerShell ketika tidak ada klien yang membutuhkan.
- Beban polling per siklus lebih ringan untuk host dengan banyak VM.
- Payload broadcast lebih efisien untuk banyak VM/perubahan kecil.
- Klien SSE yang lambat tidak membebani memori server.
- Hardening HTTP: timeout request terbatas, header keamanan tambahan.

## Non-Tujuan

- Tidak mengganti SSE dengan WebSocket.
- Tidak membuat riwayat metrik (milestone 14).
- Tidak mengubah format event SSE yang sudah dikonsumsi frontend tanpa pembaruan kompatibel.

## Ruang Lingkup

**Termasuk:**
- `src/manager.js`: manajemen siklus poll berdasarkan jumlah klien, mode `ensureFresh`.
- `src/app.js`: notifikasi saat klien SSE bertambah/hilang, backpressure, event `retry`.
- `scripts/agent.ps1`: optimasi snapshot (batch adapter, pengurangan CIM per poll).
- `server.js`: `requestTimeout`, `Permissions-Policy`.
- Test perilaku poll dan backpressure.

**Tidak termasuk:**
- Perubahan UI statistik/metrik.
- Dukungan multi-host.

## Rancangan Teknis

### 1. Polling sesuai kebutuhan klien
- Tambahkan mekanisme di `Manager` (`setDemand(count)` atau `startPolling`/`stopPolling`).
- `app.js` memanggil `manager.setDemand(sseClients.size)` setiap ada koneksi SSE baru/close.
- Saat demand 0: hentikan timer poll (biarkan state terakhir tersimpan). Saat demand > 0 pertama: langsung panggil `poll()` lalu mulai timer.
- Pastikan `refresh()` setelah aksi VM tetap berjalan meski demand 0 (karena aksi berasal dari request HTTP, biasanya ada klien; bila 0 tetap lakukan satu kali poll).
- Opsional: jitter kecil pada interval atau pertahankan interval tetap.

### 2. Snapshot PowerShell lebih ringan
- Ambil semua adapter sekali: `Get-VMNetworkAdapter -VM *` lalu kelompokkan berdasarkan VM Id/Name, bukan memanggil per VM.
- Pisahkan data yang jarang berubah (host OS, logical processor, total memori) dari yang sering (cpuLoad, memoryFree, state VM). Cache host statis di agent dan refresh tiap N poll (mis. 10 poll) atau dengan TTL.
- Pertimbangkan interval terpisah untuk host metrics vs status VM bila diperlukan.

### 3. Broadcast efisien
- Pisahkan payload "struktur" (nama, state, adapters, generation, dll) dari "volatile" (cpuUsage, memoryAssigned, uptime) atau kirim hanya VM yang berubah.
- Minimal: dokumentasikan bahwa setiap poll mengirim snapshot penuh dan untuk skala >100 VM pertimbangkan event delta. Implementasi delta harus tetap menyediakan snapshot penuh saat klien connect.
- Jangan kirim state jika tidak ada perubahan (perilaku sekarang dipertahankan) dan pertimbangkan pembulatan `cpuUsage`/memori ke granularitas tertentu untuk mengurangi broadcast tag.

### 4. Backpressure SSE
- Saat `res.write()` mengembalikan `false`, cek `res.writableLength` pada broadcast berikutnya; jika melewati ambang (mis. 1 MB), tutup koneksi klien tersebut dan hapus dari `sseClients` (klien browser akan reconnect dan menerima state penuh).
- Tambahkan `retry: 5000` di awal stream agar interval reconnect terkendali.
- Tetap kirim heartbeat `: ping` tiap 20 dtk.

### 5. Hardening HTTP
- Ganti `server.requestTimeout = 0` dengan nilai besar terbatas (mis. 15 menit) atau atur per route; `headersTimeout` tetap 65 dtk.
- Tambahkan `Permissions-Policy: camera=(), microphone=(), geolocation=()` pada header keamanan statis/SSE.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Klien pertama melihat data basi sesaat | Saat demand 0 -> 1, panggil `poll()` segera; SSE mengirim state terbaru setelahnya |
| Delta broadcast menyebabkan state klien tidak sinkron | Kirim snapshot penuh saat connect; sediakan mekanisme resync; mulai dari opsi non-delta jika ragu |
| Menutup klien lambat memutus pengguna wajar di jaringan lambat | Ambang writableLength cukup besar dan klien reconnect otomatis |
| Timeout request terbatas memotong operasi panjang | Tetapkan nilai > durasi maksimum ops (mis. 240 dtk/15 mnt) dan uji ulang restart/checkpoint |
| Cache host statis membuat info host basi | TTL pendek (mis. 30 dtk) dan refresh saat ping/action |

## Kriteria Penerimaan

- Dengan 0 klien SSE, tidak ada pemanggilan `service.snapshot()` selama periode uji.
- Klien pertama yang connect segera menerima state segar.
- Snapshot untuk 10 VM tidak lagi memanggil `Get-VMNetworkAdapter` per VM (diverifikasi di log/agent).
- Klien SSE yang tidak membaca (simulasi backpressure) diputus dan tidak menumbuhkan memori tanpa batas.
- `requestTimeout` tidak 0; operasi panjang (restart 120 dtk, checkpoint) tetap berhasil.
- Header `Permissions-Policy` ada di respons statis.

## Keputusan Implementasi

- **Polling:** `Manager.setDemand(count)` menyimpan jumlah klien SSE. Transisi 0 -> >0 memanggil `poll()` segera lalu memasang interval; transisi ke 0 menghentikan timer dan mempertahankan state terakhir. `refresh()` tetap memaksa poll walau demand 0.
- **Snapshot agent:** adapter diambil sekali lewat `Get-VMNetworkAdapter -VM *` dan dikelompokkan per `VMId`/`VMName`. Data host statis di-cache 30 dtk atau 10 poll; `FreePhysicalMemory` dan `Win32_Processor` tetap diambil tiap poll.
- **Broadcast:** tidak memakai delta event. Snapshot penuh tetap dikirim saat perubahan; keputusan ini dipilih karena target tipikal <100 VM dan menjaga kompatibilitas frontend. Delta dipertimbangkan untuk skala lebih besar.
- **Backpressure:** klien diputus bila `res.writableLength` melewati 1 MB sebelum/sesudah write. Stream dibuka dengan `retry: 5000` dan heartbeat `: ping` setiap 20 dtk.
- **HTTP:** `requestTimeout` 15 menit; `Permissions-Policy: camera=(), microphone=(), geolocation=()` diterapkan pada respons statis, SSE, dan API JSON.
