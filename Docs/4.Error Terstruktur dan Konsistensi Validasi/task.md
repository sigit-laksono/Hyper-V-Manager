# Task 04 - Error Terstruktur dan Konsistensi Validasi

Status: `[x]` Selesai (uji manual host Hyper-V diverifikasi 2026-12-21 lewat server elevated)

## Fase 1 - Kode error PowerShell (`scripts/ops.ps1`, `scripts/agent.ps1`)

- [x] Buat helper error yang membawa `code` di `ops.ps1` (mis. `New-OpsError -Code ... -Message ...`).
- [x] Terapkan `INVALID_INPUT`, `NOT_FOUND`, `CONFLICT`, `PERMISSION`, `TIMEOUT`, `INTERNAL` pada semua `throw`/catch yang relevan.
- [x] Ubah output catch utama menjadi `{ ok, code, error }` tanpa menghapus `error`.
- [x] Terapkan hal yang sama di `agent.ps1` untuk command `details`, `action`, `snapshot`, `switches`.
- [x] Pastikan error dari cmdlet Hyper-V (permission, not found) dipetakan ke kode yang tepat.

## Fase 2 - Penerusan & pemetaan Node (`src/hyperv.js`, `src/manager.js`)

- [x] Di `runOpsScript`, baca `parsed.code` dan set `err.code`.
- [x] Di `Agent._onLine`, baca `msg.code` dan set `err.code`.
- [x] Buat `httpStatusForError(err)` di `manager.js` (atau modul terpisah).
- [x] Terapkan pemetaan di `createVm`, `deleteVm`, `performAction`, checkpoint operations, `getDetails`, `getSwitches`.
- [x] Ganti deteksi 404 regex di `getDetails` dengan pemetaan kode.
- [x] Sesuaikan `cleanError` agar memakai kode `PERMISSION` bila tersedia.

## Fase 3 - Satukan batas validasi

- [x] Buat `src/limits.js` berisi batas nama, CPU, memori, disk, panjang path/switch/ISO, dll.
- [x] Pakai konstanta tersebut di `validateCreateSpec`.
- [x] Samakan angka batas di `ops.ps1` dengan `limits.js` (minimal memory max dan switch name).
- [x] Dokumentasikan batas di `README.md` bila belum.

## Fase 4 - Test & Verifikasi

- [x] Unit test `httpStatusForError` untuk setiap kode.
- [x] Unit test `validateCreateSpec` dengan `limits.js`.
- [x] Integration test memakai service palsu yang melempar error ber-kode, verifikasi status HTTP.
- [x] Uji manual di host Hyper-V (bila ada): create VM dengan folder tidak ada dan ISO tidak ada. (diverifikasi 2026-12-21: keduanya mengembalikan HTTP 404 `NOT_FOUND`; agent non-elevated juga terpetakan ke `PERMISSION`)
- [x] Pastikan `npm test` lulus.

## Verifikasi

- [x] Semua endpoint mengembalikan status HTTP yang sesuai untuk error input/not found/conflict.
- [x] Tidak ada lagi tebakan status lewat regex pesan error.
- [x] Batas validasi JS dan PowerShell tidak berbeda.

## Definisi Selesai

- PowerShell mengirim kode error terstruktur.
- Node memetakan kode ke HTTP status secara konsisten.
- Validasi input memakai satu sumber angka/aturan.
