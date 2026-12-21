# ARD 03 - Rotasi dan Integritas Audit Log

- **Status:** Draft
- **Prioritas:** Tinggi
- **Estimasi:** 0,5-1 hari
- **Dependensi:** tidak ada

## Latar Belakang

`src/audit.js` menulis ke `data/audit.log` dengan `fs.appendFileSync` tanpa batas ukuran dan tanpa rotasi. Saat startup, seluruh file dibaca dengan `readFileSync` lalu di-split ke baris. Dampak jangka panjang:

- File audit terus membesar (setiap login, logout, aksi VM, error tercatat).
- `load()` membaca seluruh file ke memori sehingga startup makin lambat.
- `appendFileSync` memblokir event loop pada setiap entri; kombinasi dengan polling dan SSE bisa menambah latensi.
- Aksi manajemen pengguna via `cli.js` (tambah/hapus/role/passwd) tidak tercatat di audit sama sekali.

## Tujuan

- Ukuran dan jumlah file audit terkendali lewat rotasi.
- Memuat audit saat startup hanya membaca bagian yang relevan.
- Penulisan audit tidak mengganggu loop utama secara signifikan.
- Semua perubahan pengguna dari CLI tercatat di audit.
- Entri audit tetap valid JSON Lines dan bisa dibaca berurutan.

## Non-Tujuan

- Tidak membangun UI khusus audit/export (bisa jadi task opsional di milestone 11).
- Tidak mengganti format JSON Lines.
- Tidak menambah pengiriman log ke syslog/remote.

## Ruang Lingkup

**Termasuk:**
- `src/audit.js`: rotasi berbasis ukuran, streaming load, penulisan aman.
- `src/config.js` + `config.example.json`: opsi `auditMaxBytes`, `auditMaxFiles`.
- `cli.js`: pencatatan aksi pengguna ke audit log.
- Test rotasi dan load.

**Tidak termasuk:**
- Enkripsi file audit.
- Audit akses baca (GET) atau perubahan konfigurasi server.

## Rancangan Teknis

### 1. Rotasi berbasis ukuran
- Sebelum append, cek ukuran file (cache ukuran di memori, perbarui setelah tulis) atau `stat` berkala.
- Jika ukuran melebihi `auditMaxBytes` (default mis. 5 MB): rename `audit.log` -> `audit.log.1` (geser `.1` -> `.2`, dst, hingga `auditMaxFiles`, default 3), lalu buat file baru.
- Lakukan rotasi secara sinkron sebelum append agar urutan tidak rusak, tetapi hemat jumlah `stat` dengan menghitung byte yang ditulis.

### 2. Load hanya ekor file
- Baca file aktif dari bagian akhir (mis. ambil N KB terakhir atau 500 baris terakhir) menggunakan `fs.open` + `read` pada offset, bukan `readFileSync` seluruh file.
- Jika baris pertama hasil offset terpotong, buang baris pertama.
- `nextId` diturunkan dari entri terakhir yang valid.

### 3. Penulisan non-blocking / aman
- Gunakan antrean tulis (`fs.createWriteStream` atau `fs.appendFile` async berurutan) agar tidak memblokir event loop dan urutan entri tetap terjaga.
- Tetap `emit('entry', entry)` segera untuk feed realtime; kegagalan tulis tidak boleh menggagalkan aksi VM (pertahankan perilaku sekarang).
- Flush antrean saat shutdown (`server.js` memanggil `audit.flush()` sebelum exit) atau gunakan `appendFileSync` yang dibungkus antrean microtask bila volume rendah; pilih pendekatan yang paling sederhana dengan risiko kehilangan log minimal.

### 4. Audit aksi CLI
- `cli.js` memuat atau membuka `AuditLog` dan menambahkan entri dengan:
  - `user`: nama OS saat ini (mis. `process.env.USERNAME`) atau `cli`,
  - `role`: `system`/`admin`,
  - `action`: `user.add`, `user.remove`, `user.role`, `user.passwd`,
  - `target`: username target,
  - `detail`: mis. role baru (tanpa password/hash!),
  - `result`: `ok`/`error`.
- Jangan pernah menulis password atau hash ke audit.

### 5. Konfigurasi
- Tambahkan `auditMaxBytes` dan `auditMaxFiles` ke `DEFAULT_CONFIG` dan `config.example.json`, clamp ke rentang wajar (mis. 64 KB - 100 MB, 1-20 file).

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Rotasi menghapus riwayat penting | Default simpan 3 file x 5 MB; dokumentasikan cara backup |
| Penulisan async kehilangan entri saat crash | Antrean + flush saat shutdown; atau tetap sinkron dengan batas ukuran kecil |
| Dua proses (server + CLI) menulis bersamaan | Append atomik per baris (satu write per entri); rotasi CLI bisa bertabrakan, gunakan lock sederhana atau rotasi hanya di server dan CLI append biasa |
| Pembacaan ekor memotong baris JSON | Buang baris pertama hasil potongan offset |

## Kriteria Penerimaan

- Dengan `auditMaxBytes` kecil (mis. 2 KB) dan ratusan entri, terbentuk `audit.log`, `audit.log.1`, `audit.log.2` sesuai batas.
- `AuditLog.load()` tidak membaca seluruh file besar (diverifikasi lewat test dengan file besar).
- Aksi `cli.js user add/passwd/role/remove` muncul di audit dengan data yang benar dan tanpa password.
- Feed aktivitas realtime dan `/api/activity` tetap berfungsi.
