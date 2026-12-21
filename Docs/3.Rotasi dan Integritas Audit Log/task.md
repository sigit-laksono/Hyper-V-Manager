# Task 03 - Rotasi dan Integritas Audit Log

Status: `[x]` Selesai

## Fase 1 - Rotasi & load efisien (`src/audit.js`)

- [x] Tambahkan opsi konstruktor `{ maxBytes, maxFiles }` dengan default dari config.
- [x] Implementasikan rotasi sebelum append saat ukuran melewati `maxBytes`.
- [x] Ganti `load()` agar membaca ekor file saja (offset N KB terakhir / 500 baris terakhir).
- [x] Buang baris pertama yang terpotong saat pembacaan dengan offset.
- [x] Pastikan `nextId` tetap benar setelah rotasi dan restart.
- [x] Tambahkan `flush()` dan panggil dari `server.js` saat shutdown.

## Fase 2 - Penulisan non-blocking

- [x] Pilih pendekatan: antrean `fs.appendFile` async berurutan atau `appendFileSync` dengan optimasi `stat`.
- [x] Pastikan `emit('entry')` tetap langsung agar SSE realtime tidak tertunda.
- [x] Tangani error tulis tanpa menggagalkan aksi VM.
- [x] Hindari rotasi ganda bersamaan (guard flag di proses server).

## Fase 3 - Config (`src/config.js`, `config.example.json`)

- [x] Tambahkan `auditMaxBytes` (default 5242880) dan `auditMaxFiles` (default 3).
- [x] Tambahkan clamp nilai di `loadConfig`.
- [x] Dokumentasikan di `README.md` tabel konfigurasi dan daftar file di `data/`.

## Fase 4 - Audit CLI (`cli.js`)

- [x] Saat perintah `add`, `passwd`, `role`, `remove` berhasil, tulis entri audit.
- [x] Saat perintah gagal (validasi), tulis entri audit `result: 'error'` bila memungkinkan (jangan sampai error audit menutupi error asli).
- [x] Pastikan password/hash tidak pernah masuk ke field audit.
- [x] Tentukan perilaku bila file audit sedang dirotasi oleh server.

## Fase 5 - Test & Verifikasi

- [x] Unit test rotasi: tulis banyak entri dengan maxBytes kecil, verifikasi file yang terbentuk dan urutan.
- [x] Unit test load file besar: hanya ekor yang dimuat, `nextId` benar.
- [x] Test CLI audit: jalankan perintah CLI di direktori data sementara lalu baca audit.log.
- [x] Uji manual: panel Aktivitas tetap update realtime setelah perubahan.

## Verifikasi

- [x] `npm test` lulus.
- [x] `data/audit.log` tidak tumbuh tanpa batas pada uji beban sederhana.
- [x] Aksi CLI terlihat di `/api/activity` setelah refresh.

## Definisi Selesai

- Audit log berotasi otomatis dan startup tidak membaca seluruh file.
- Penulisan audit tidak memblokir event loop secara signifikan.
- Semua perubahan pengguna via CLI tercatat tanpa membocorkan kredensial.
