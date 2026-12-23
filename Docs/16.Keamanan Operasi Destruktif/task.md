# Task 16 - Keamanan Operasi Destruktif

Status: Implementasi dan test mock selesai; verifikasi pada host Hyper-V uji belum dijalankan.

## Fase 0 - Persiapan test aman

- [ ] Siapkan VM dan disk uji khusus yang boleh dihapus; jangan gunakan VM produksi.
- [ ] Dokumentasikan cara membuat salinan/snapshot cadangan sebelum verifikasi destruktif.
- [x] Tambahkan test regresi yang gagal pada perilaku saat ini sebelum memperbaiki implementasi.
  - Test Node gagal sebelum perbaikan (`deleteVhds` string dan boolean longgar).
  - `test/ops.test.js` dijalankan ulang terhadap `scripts/ops.ps1` dari `HEAD`: 5 test gagal pada perilaku lama, sehingga test benar-benar menangkap regresi.
  - Test PowerShell memakai cmdlet Hyper-V palsu di proses terpisah; tidak menyentuh VM/host nyata.

## Fase 1 - Validasi boolean (DATA-02)

- [x] Tambahkan validasi ketat `deleteVhds` di endpoint `DELETE /api/vms/:name`.
- [x] Tolak `deleteVhds` non-boolean dengan HTTP 400 `INVALID_INPUT` sebelum memanggil manager/service.
- [x] Ganti konversi longgar `dynamicMemory` dan `startAfterCreate` dengan helper boolean yang menolak tipe salah.
- [x] Selaraskan validasi boolean di `scripts/ops.ps1` sebagai pertahanan kedua.
- [x] Tambahkan test untuk `true`, `false`, tidak ada field, `"false"`, `"true"`, angka, dan objek.

Catatan:
- `src/app.js` hanya meneruskan boolean; field tidak ada berarti `false`.
- `src/manager.js` memakai `optionalBooleanField`/`requireBooleanField`; `deleteVm` juga menolak tipe non-boolean.
- `scripts/ops.ps1` memakai `Get-StrictBool` untuk `deleteVhds`, `dynamicMemory`, `startAfterCreate`, dan `secureBoot`.

## Fase 2 - Proteksi disk bersama (DATA-01)

- [x] Buat fungsi PowerShell untuk mengumpulkan path disk seluruh VM dan snapshot pada host.
- [x] Sebelum `Remove-VM`, deteksi irisan path target dengan VM/snapshot lain bila `deleteVhds=true`.
- [x] Jika ada irisan atau enumerasi gagal, batalkan operasi sebelum VM target dihapus.
- [x] Kembalikan error `CONFLICT` yang jelas tanpa membocorkan informasi sensitif.
- [x] Normalisasi/bandingkan path secara case-insensitive dan deduplikasi path target.
- [x] Uji skenario dua VM yang mereferensikan VHDX yang sama: VM target dan file harus tetap ada setelah permintaan ditolak.

Catatan:
- `Get-VmAndSnapshotDiskPaths` mengumpulkan disk VM dan snapshot; `Normalize-DiskPath` menormalisasi path dan membandingkan case-insensitive.
- Preflight hanya berjalan saat `deleteVhds=true`; penghapusan VM tanpa opsi hapus disk tidak berubah.
- Pesan error tidak memuat path atau nama VM lain.
- Test mencakup irisan pada disk VM lain, irisan pada snapshot VM lain, kegagalan enumerasi, dan path dengan perbedaan huruf besar/kecil.

## Fase 3 - Rollback create-vm aman (DATA-03)

- [x] Catat status keberadaan VHD sebelum pembuatan.
- [x] Setelah kegagalan dan percobaan `Remove-VM`, periksa ulang keberadaan VM.
- [x] Hapus VHD hanya jika VM sudah tidak ada dan file dibuat oleh operasi ini.
- [x] Jika status VM atau file tidak pasti, pertahankan VHD dan tampilkan instruksi pemeriksaan manual.
- [x] Uji jalur cleanup ketika `Remove-VM` sengaja dibuat gagal; pastikan file tidak hilang.

Catatan:
- `$vhdExistedBefore` dan `$vhdCreatedByOperation` mengendalikan penghapusan file.
- Cleanup memeriksa ulang `Get-VM`; kegagalan verifikasi mempertahankan VHD.
- Test mencakup `Remove-VM` gagal, `New-VM` gagal setelah file dibuat, dan cleanup normal.

## Fase 4 - Verifikasi

- [x] Jalankan test regresi Node dan PowerShell yang relevan.
- [ ] Verifikasi pada host Hyper-V pengujian dengan VM/disk sekali pakai.
- [x] Jalankan `npm test`, `npm run lint`, dan build produksi.
- [x] Perbarui README bila perilaku error atau opsi hapus disk perlu dijelaskan.

Hasil verifikasi otomatis:
- `npm test`: 139 test lulus (termasuk 11 test PowerShell mock di `test/ops.test.js`).
- `npm run lint`: lulus.
- Build Vite ke direktori sementara: lulus; `astryx doctor --built` tidak melaporkan kegagalan.
- `scripts/ops.ps1`: parser PowerShell melaporkan syntax OK.
- Build tidak menulis ke `dist/` agar perubahan frontend yang belum di-commit tidak tertimpa.

## Definisi Selesai

- [x] Tidak ada skenario yang diketahui membuat penghapusan disk mengenai file milik VM lain.
- [x] Input boolean longgar tidak dapat mengaktifkan operasi destruktif.
- [x] Kegagalan pembuatan VM tidak lagi meninggalkan VM tanpa disk karena cleanup prematur.

## Verifikasi nyata yang masih diperlukan

- Jalankan `delete-vm` dengan dua VM uji yang mereferensikan VHDX yang sama; pastikan permintaan `deleteVhds=true` ditolak dan file tetap ada.
- Jalankan `create-vm` dengan kegagalan cleanup yang disengaja; pastikan VM/disk tidak hilang.
- Gunakan hanya VM dan disk sekali pakai pada host pengujian, bukan VM produksi.