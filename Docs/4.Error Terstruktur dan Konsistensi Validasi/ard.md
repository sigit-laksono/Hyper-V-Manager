# ARD 04 - Error Terstruktur dan Konsistensi Validasi

- **Status:** Draft
- **Prioritas:** Tinggi
- **Estimasi:** 1-2 hari
- **Dependensi:** tidak ada

## Latar Belakang

Operasi yang dijalankan lewat `scripts/ops.ps1` (restart graceful, checkpoint, create/delete VM) saat gagal hanya mengembalikan `{ ok: false, error: "..." }`. Di sisi Node:

- `Manager.createVm` selalu melempar `UserError(..., 500)` untuk semua kegagalan, padahal banyak yang sifatnya input pengguna (folder tidak ada, ISO tidak ditemukan, nama VM sudah ada, switch tidak valid) sehingga seharusnya 400/404/409.
- `Manager.getDetails` menebak status 404 lewat regex `/tidak ditemukan/i` terhadap pesan error.
- `Manager.performAction` dan operasi checkpoint melempar 500 untuk error yang bisa jadi 409/400.
- Validasi input diduplikasi di `manager.js` (`validateCreateSpec`) dan `scripts/ops.ps1` (`create-vm`) serta `scripts/agent.ps1`, dan batasnya sudah mulai berbeda (mis. `memoryMB` maksimum di JS 4.194.304 MB, di ops.ps1 16.777.216 MB; validasi nama switch hanya di JS).
- `cleanError` mengandalkan regex untuk mendeteksi masalah permission.

Akibatnya UI menampilkan "error server" untuk kesalahan yang bisa diperbaiki pengguna, log server penuh error 500 untuk hal biasa, dan perilaku validasi bisa berbeda tergantung jalur.

## Tujuan

- PowerShell mengembalikan kode error terstruktur, bukan hanya pesan bebas.
- Node memetakan kode error ke status HTTP yang tepat dan pesan yang ramah.
- Satu sumber kebenaran untuk batas validasi (nilai dan aturan).
- Menghilangkan ketergantungan pada regex untuk menentukan status/penanganan error.

## Non-Tujuan

- Tidak mengubah pesan error UI secara besar-besaran selain penyesuaian status.
- Tidak menambah i18n/pesan multi-bahasa.
- Tidak mengubah kontrak protokol SSE.

## Ruang Lingkup

**Termasuk:**
- `scripts/agent.ps1` dan `scripts/ops.ps1`: field `code` pada respons error.
- `src/hyperv.js`: meneruskan `code` dari PowerShell menjadi properti error.
- `src/manager.js`: helper pemetaan kode -> status HTTP, menghapus heuristik regex, menyelaraskan validasi.
- `src/app.js`: memastikan status HTTP yang dipetakan dipakai di semua endpoint.
- Test pemetaan error.

**Tidak termasuk:**
- Timeout/indeterminate agent (milestone 1).
- Rotasi audit (milestone 3).

## Rancangan Teknis

### 1. Kode error standar di PowerShell
Definisikan himpunan kode (string konstan):
- `INVALID_INPUT` - validasi input gagal.
- `NOT_FOUND` - VM, checkpoint, switch, folder, ISO tidak ditemukan.
- `CONFLICT` - VM sudah ada, state tidak mengizinkan, nama sedang diproses.
- `PERMISSION` - akses ditolak / bukan admin Hyper-V.
- `TIMEOUT` - operasi melewati batas waktu.
- `INTERNAL` - kegagalan lain.

Implementasi: helper `throw`/fungsi `New-OpsError($code, $message)` di `ops.ps1` dan `agent.ps1` yang melempar exception dengan properti/penanda, lalu catch utama mengeluarkan:
```json
{ "ok": false, "code": "NOT_FOUND", "error": "VM 'X' tidak ditemukan." }
```
Pertahankan field `error` agar kompatibel dengan pemanggil lama.

### 2. Penerusan kode di Node (`src/hyperv.js`)
- `runOpsScript` dan `Agent._onLine` membuat `Error` dengan `.code = parsed.code || 'INTERNAL'`.
- Pastikan `code` tidak tertimpa saat error dibungkus.

### 3. Pemetaan di Manager (`src/manager.js`)
- Buat fungsi `httpStatusForError(err)`:
  - `INVALID_INPUT` -> 400
  - `NOT_FOUND` -> 404
  - `CONFLICT` -> 409
  - `PERMISSION` -> 403 (atau 500 dengan pesan saran admin bila server kurang hak)
  - `TIMEOUT` -> 504
  - lainnya -> 500
- `UserError` tetap memakai `status` eksplisit bila ada; error dari service memakai peta kode.
- Terapkan di `createVm`, `deleteVm`, `performAction`, checkpoint create/apply/delete, `getDetails`, `getSwitches`.
- Hapus regex `/tidak ditemukan/i` di `getDetails`.
- `cleanError` tetap mempertahankan saran Administrator untuk error permission (bisa memakai kode `PERMISSION`).

### 4. Selaraskan validasi
- Pilih Node (`validateCreateSpec`) sebagai sumber kebenaran untuk batas (nama, generation, cpu, memory, dynamic memory min/max, disk, panjang path/switch/ISO).
- PowerShell tetap melakukan validasi defensif untuk keamanan (path traversal, keberadaan file) tetapi batasnya disamakan.
- Ekspor konstanta batas dari modul bersama (mis. `src/limits.js`) agar test dan UI bisa merujuk nilai yang sama.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Kode error salah klasifikasi | Test setiap cabang error utama; default aman ke `INTERNAL`/500 |
| Implementasi try/catch PowerShell 5.1 tidak konsisten | Buat helper error khusus dan uji dengan Pester/manual |
| Klien lama mengandalkan field tertentu | Field `error` dan `ok` tetap dipertahankan; `code` hanya tambahan |
| Validasi JS lebih ketat dari PS mengubah pesan | Dokumentasikan batas di README; pesan tetap jelas |

## Kriteria Penerimaan

- `POST /api/vms` dengan folder tidak ada atau ISO tidak ada mengembalikan 400/404, bukan 500.
- `GET /api/vms/:nama/tidak-ada/details` mengembalikan 404 berdasarkan kode, bukan regex.
- Aksi saat VM state tidak cocok (race) mengembalikan 409.
- Respons error PowerShell memuat `code` dan `error`; pemanggil lama tetap jalan.
- Batas validasi di JS dan PS tidak berbeda (ada test/konstanta bersama).
