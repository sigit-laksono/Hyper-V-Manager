# ARD 16 - Keamanan Operasi Destruktif

- **Status:** Implemented (verifikasi host Hyper-V uji tertunda)
- **Prioritas:** Kritis
- **Estimasi:** 1-2 hari
- **Dependensi:** hasil audit 2026-12-23; perubahan frontend yang sedang berjalan tidak boleh ditimpa

## Latar Belakang

Audit pra-fitur menemukan tiga celah pada operasi yang dapat menghapus data atau meninggalkan VM dalam keadaan rusak:

- `delete-vm` mengumpulkan disk VM target dan snapshot-nya, lalu menghapus file VHD/VHDX setelah `Remove-VM` tanpa memeriksa apakah path yang sama masih dipakai VM atau snapshot lain.
- Konversi boolean memakai `Boolean(value)` di Node dan `[bool]$value` di PowerShell. String JSON `"false"` karena itu dianggap benar.
- Cleanup `create-vm` menghapus VHD tanpa memastikan `Remove-VM` berhasil. Kegagalan cleanup dapat meninggalkan VM terdaftar dengan disk yang sudah hilang.

Skenario disk bersama tidak ada di semua instalasi Hyper-V. Risiko terutama berlaku untuk Shared VHDX/VHD Set, guest failover cluster, atau konfigurasi keliru yang menunjuk ke path yang sama. Namun operasi hapus disk tidak boleh mengandalkan asumsi bahwa disk selalu dimiliki eksklusif oleh satu VM.

## Tujuan

- Tidak ada file virtual disk yang dihapus jika masih direferensikan VM atau snapshot lain.
- Semua flag yang mengendalikan operasi destruktif divalidasi ketat sebagai boolean.
- Kegagalan pembuatan VM tidak pernah menghapus disk yang masih dibutuhkan VM yang tersisa.
- Perilaku aman dibuktikan oleh test regresi dan verifikasi pada host Hyper-V pengujian.

## Non-Tujuan

- Tidak menambah fitur pengelolaan shared disk atau failover cluster.
- Tidak mengubah arti opsi hapus VM tanpa `deleteVhds`.
- Tidak menjalankan test destruktif terhadap VM produksi atau host Hyper-V pengembangan utama.

## Ruang Lingkup

- API: `src/app.js` untuk validasi `deleteVhds`.
- Validasi/service Node: `src/manager.js` untuk `deleteVhds`, `dynamicMemory`, dan `startAfterCreate`.
- PowerShell: `scripts/ops.ps1` untuk pemeriksaan kepemilikan disk, urutan delete, dan cleanup create.
- Test: API/manager dan test PowerShell yang sesuai; verifikasi nyata memakai VM serta disk uji yang boleh dibuang.

## Temuan yang Dicatat

### DATA-01 - Hapus disk tanpa pemeriksaan kepemilikan

**Lokasi:** `scripts/ops.ps1` bagian `delete-vm`.

`$files` diisi dari disk VM target dan snapshot target. Setelah `Remove-VM`, semua path dengan ekstensi `.vhd`, `.vhdx`, `.avhd`, atau `.avhdx` dihapus bila `deleteVhds` aktif. Tidak ada enumerasi konfigurasi VM lain.

**Dampak:** VM lain yang berbagi path dapat kehilangan disk meskipun sedang Off dan tidak mengunci file.

### DATA-02 - String boolean dapat mengaktifkan penghapusan

**Lokasi:** `src/app.js`, `src/manager.js`, dan `scripts/ops.ps1`.

`Boolean(body.deleteVhds)` dan `[bool]$p.deleteVhds` menganggap setiap string non-kosong sebagai true. Masalah serupa ada pada `dynamicMemory` dan `startAfterCreate` di `validateCreateSpec`.

**Dampak:** klien API yang mengirim `"false"` dapat memicu penghapusan disk atau konfigurasi yang tidak diminta.

### DATA-03 - Rollback create-vm menghapus VHD setelah Remove-VM gagal

**Lokasi:** `scripts/ops.ps1` bagian `create-vm`.

Cleanup memanggil `Remove-VM -ErrorAction SilentlyContinue`, lalu tetap menjalankan `Remove-Item $vhdFile` tanpa memeriksa apakah VM benar-benar sudah hilang.

**Dampak:** VM dapat tersisa dalam keadaan terdaftar tetapi kehilangan file disknya.

## Rancangan Teknis

### 1. Validasi boolean ketat di batas kepercayaan

- Untuk `deleteVhds`, terima hanya nilai boolean JSON `true` atau `false`.
- Jika field ada tetapi tipenya string, angka, array, atau objek, kembalikan HTTP 400 `INVALID_INPUT`; jangan meneruskan operasi ke PowerShell.
- Gunakan helper validasi boolean yang sama untuk field create/config yang bersifat boolean.
- PowerShell tetap memeriksa tipe/nilai yang diterimanya sebagai pertahanan kedua.

### 2. Preflight kepemilikan disk sebelum menghapus VM

Sebelum `Remove-VM` ketika `deleteVhds=true`:

1. Kumpulkan path disk VM target dan snapshot target.
2. Enumerasi disk seluruh VM lain dan snapshot-nya pada host yang sama.
3. Bandingkan path secara case-insensitive dan normalisasi bentuk path bila memungkinkan.
4. Jika ada irisan, batalkan seluruh operasi sebelum `Remove-VM` dan kembalikan error `CONFLICT` yang menjelaskan path mana yang masih dipakai.
5. Jika enumerasi VM lain gagal, jangan melanjutkan penghapusan disk. Lebih aman gagal daripada menganggap disk eksklusif.

Penghapusan VM tanpa `deleteVhds` tetap mengikuti perilaku lama.

### 3. Cleanup create-vm berbasis status

- Catat bahwa VHD belum ada sebelum operasi dimulai.
- Setelah kegagalan, coba hapus VM setengah jadi.
- Periksa ulang dengan `Get-VM` apakah VM masih ada.
- Hapus VHD hanya jika VM sudah tidak ada dan file tersebut memang dibuat oleh operasi ini.
- Jika VM masih ada atau statusnya tidak dapat dipastikan, pertahankan VHD dan sertakan peringatan cleanup manual pada pesan error.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Pemeriksaan lintas VM menambah waktu operasi hapus | Lakukan hanya saat `deleteVhds=true`; operasinya jarang dibanding polling |
| Path yang sama ditulis dalam bentuk berbeda | Normalisasi dan bandingkan case-insensitive; bila ragu, anggap masih dipakai |
| Test shared disk berbahaya jika salah konfigurasi | Gunakan host, VM, dan disk uji khusus; jangan jalankan pada VM produksi |
| Cleanup terlalu agresif setelah kegagalan | Hapus file hanya setelah memastikan VM hilang dan file dibuat oleh operasi ini |

## Kriteria Penerimaan

- `{"deleteVhds":"false"}` dan tipe non-boolean lain ditolak dengan HTTP 400 tanpa memanggil service PowerShell.
- `dynamicMemory` dan `startAfterCreate` tidak lagi mengubah string `"false"` menjadi true.
- Ketika disk VM target juga direferensikan VM lain, operasi dengan `deleteVhds=true` berhenti sebelum VM target dihapus dan tidak menghapus file.
- Kegagalan `Remove-VM` pada cleanup membuat VHD tetap dipertahankan.
- Ada test regresi untuk boolean, shared path, dan kegagalan cleanup.
- `npm test`, `npm run lint`, dan verifikasi build lulus.
