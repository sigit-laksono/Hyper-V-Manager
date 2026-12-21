# ARD 01 - Keandalan Agent PowerShell

- **Status:** Draft
- **Prioritas:** Tinggi
- **Estimasi:** 1-2 hari
- **Dependensi:** tidak ada

## Latar Belakang

`src/hyperv.js` menjalankan satu proses PowerShell persisten (`scripts/agent.ps1`) yang melayani semua request secara berurutan lewat protokol JSON per baris. Saat satu request melewati batas waktu (`timeoutMs`), `Agent.request()` memanggil `kill()` yang:

1. menolak **semua** pending request lain, termasuk aksi VM yang sedang berjalan;
2. mematikan proses PowerShell, padahal aksi yang sudah dikirim ke Hyper-V mungkin masih berjalan di sisi host.

Contoh skenario bermasalah: polling `snapshot` (20 dtk) timeout bersamaan dengan `action` (60 dtk) yang sedang antre. Keduanya gagal, pengguna melihat error pada aksi VM yang mungkin sebenarnya berhasil, dan status di UI menjadi ambigu. Selain itu, request yang antre ikut menghitung waktu tunggu ke dalam timeout-nya sendiri.

## Tujuan

- Timeout pada request baca (`snapshot`, `details`, `switches`, `ping`) tidak menggagalkan aksi tulis yang sedang berjalan.
- Aksi tulis yang timeout menghasilkan status yang jelas ("tidak diketahui") dan memicu refresh state.
- Agent dapat pulih otomatis setelah crash/exit tanpa menolak request baru secara permanen.
- Request tidak saling menumpuk tanpa batas saat operasi lambat.

## Non-Tujuan

- Tidak mengubah protokol operasi panjang (`ops.ps1`) kecuali penyesuaian pemanggilan.
- Tidak menambah dukungan multi-host (lihat milestone 15).

## Ruang Lingkup

**Termasuk:**
- `src/hyperv.js`: `Agent`, antrean request, timeout, respawn, pemisahan error timeout vs error operasi.
- `src/manager.js`: penanganan hasil aksi yang timeout/tidak pasti, pencegahan poll tumpang tindih.
- `scripts/agent.ps1`: bila perlu, dukungan pembatalan atau penanda operasi yang sedang berjalan.
- `src/app.js`: payload error untuk status "tidak diketahui".
- Test unit untuk simulasi timeout (lihat milestone 9).

**Tidak termasuk:**
- Rotasi/kompresi output PowerShell.
- Perubahan alur `ops.ps1` (restart, checkpoint, create/delete VM) selain pemanggilan.

## Rancangan Teknis

### 1. Antrean dan timeout per request
- Buat antrean request di `Agent` dengan status: `queued`, `running`, `done`.
- Timeout dihitung sejak request **mulai dikirim** ke proses PowerShell, bukan sejak masuk antrean (atau sediakan timeout antre terpisah).
- Maksimalkan jumlah request antre; jika penuh, tolak cepat dengan error `AGENT_BUSY` (HTTP 503) alih-alih menumpuk.

### 2. Jangan kill agent untuk timeout baca
- Untuk command baca (`snapshot`, `details`, `switches`, `ping`): tandai request gagal, biarkan proses selesai atau lepaskan hasilnya dengan mencocokkan `id` saat respons terlambat datang.
- Jika proses benar-benar macet (tidak ada respons dalam batas keras), restart agent hanya setelah tidak ada operasi tulis yang aktif, atau tunggu operasi tulis selesai lalu restart.
- Untuk command tulis via agent (`action`): jika timeout, kembalikan error bertipe `indeterminate` sehingga `manager.js` tetap audit `result: 'error'` dengan pesan bahwa status harus diverifikasi, lalu paksa `refresh()`.
- Pertimbangkan memisahkan proses agent baca dan agent tulis, atau memastikan operasi `ops.ps1` (yang one-shot) tidak berbagi proses dengan snapshot.

### 3. Respawn dan backoff
- Saat proses exit, bersihkan pending, catat `lastExitReason`, dan spawn ulang secara lazy saat request berikutnya (perilaku sekarang sudah lazy, pertahankan).
- Tambahkan batas backoff jika agent gagal spawn berulang (mis. 1 dtk, 2 dtk, 5 dtk) agar tidak spam proses.

### 4. Polling tidak tumpang tindih
- `Manager.poll` sudah mencegah overlap lewat `pollPromise`; pastikan `refresh()` tidak menumpuk saat poll berjalan dan gunakan `poll(force)` dengan benar.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Perubahan protokol agent merusak pemanggilan yang ada | Pertahankan format respons `{id, ok, data/error}`; tambah field opsional |
| Aksi tulis timeout tapi sebenarnya berhasil | Kembalikan status `indeterminate`, refresh state, tampilkan pesan jelas di UI |
| Antrean penuh memblokir detail VM | Batasi hanya request baca berulang (snapshot) yang boleh di-drop; detail tetap prioritas |
| PowerShell 5.1 tidak mendukung pembatalan cmdlet | Gunakan pendekatan tunggu/restart aman, bukan pembatalan paksa |

## Kriteria Penerimaan

- Ada test yang mensimulasikan `snapshot` timeout saat `action` berjalan: aksi tidak ikut gagal.
- Request yang timeout karena antrean tidak mengurangi timeout eksekusinya.
- Setelah proses agent crash, request berikutnya berhasil (agent spawn ulang).
- Error timeout aksi tulis memuat penanda `indeterminate` dan UI menampilkan pesan yang sesuai.
- `npm test` (setelah milestone 9) mencakup skenario di atas.
