# Verifikasi Manual Host Hyper-V dan Browser

Terakhir diperbarui: 2026-12-23.

Prosedur ini **hanya** untuk host Hyper-V uji/non-produksi dan VM sekali pakai. Jangan jalankannya pada host produksi atau VM yang berisi data. CI publik tidak menjalankan prosedur ini; CI hanya memakai mock dan tidak pernah menghapus VM atau disk.

## Persiapan

1. Gunakan host Hyper-V yang boleh dimodifikasi dan akun anggota `Hyper-V Administrators` atau Administrator.
2. Siapkan VM disposable dengan nama unik, misalnya `HVWEB-T18-<tanggal>`, tanpa data penting. Catat nama persisnya.
3. Pastikan tidak ada VM/switch produksi yang namanya memuat pola yang akan diuji.
4. Jalankan `node server.js` dari PowerShell biasa bila izin grup sudah aktif. Untuk perubahan frontend, jalankan `npm run dev` dan buka `http://localhost:5173`; jika tidak, buka `http://localhost:8787`.
5. Siapkan dua browser/profil untuk menguji perubahan peran tanpa menutup sesi pertama.

## Pemeriksaan browser dan state (STATE-02/03/04)

- [ ] Login sebagai admin, buka `/?vm=<nama-vm>#dashboard`. Halaman harus pindah ke daftar VM, drawer VM terbuka, query `?vm=` tetap ada, dan hash menjadi `#vms`.
- [ ] Buka halaman lain lalu gunakan Back/Forward. Drawer, halaman, query, dan hash harus selalu menunjuk target yang sama.
- [ ] Buka detail VM lewat UI, salin URL, lalu buka di tab baru. VM yang sama harus terbuka tanpa duplikasi drawer.
- [ ] Dari sesi admin kedua, ubah akun pertama menjadi `viewer` saat akun pertama berada di halaman Pengguna. Halaman pertama harus kembali ke dashboard; kontrol admin dan mode seleksi massal harus hilang.
- [ ] Kembalikan peran akun pertama menjadi `admin`; kontrol admin harus muncul kembali tanpa reload yang berlebihan.
- [ ] Putuskan koneksi SSE dengan me-restart server atau memutus jaringan sesaat, lalu pulihkan. Setelah tersambung lagi, state VM dan presence harus sinkron sekali, tanpa event dari koneksi lama yang menimpa state baru.

## Pemeriksaan target switch Hyper-V (TARGET-03)

Gunakan dua virtual switch Internal sekali pakai:

```powershell
New-VMSwitch -Name 'HVWEB-T18-A1' -SwitchType Internal
New-VMSwitch -Name 'HVWEB-T18-A[1]' -SwitchType Internal
```

- [ ] Di halaman Jaringan, ubah catatan switch `HVWEB-T18-A[1]`. Switch `HVWEB-T18-A1` tidak boleh ikut berubah.
- [ ] Rename `HVWEB-T18-A[1]` menjadi `HVWEB-T18-B[1]`. Hanya nama target yang berubah.
- [ ] Coba hapus switch yang sedang dipakai adapter VM uji; operasi harus ditolak oleh preflight dan switch tetap ada.
- [ ] Lepaskan adapter uji, lalu hapus `HVWEB-T18-B[1]`. `HVWEB-T18-A1` harus tetap ada.

## Pemeriksaan operasi destruktif milestone 16

- [ ] Buat VM disposable melalui UI dengan `dynamicMemory` dan `startAfterCreate` boolean normal; pembuatan berhasil.
- [ ] Kirim payload dengan nilai boolean berupa string melalui API uji; server menolak sebelum membuat VM atau disk.
- [ ] Hapus VM uji tanpa opsi hapus disk; file VHDX harus tetap ada.
- [ ] Hapus VM uji lain dengan opsi hapus disk; hanya disk milik VM target yang boleh terhapus setelah prasyarat shared-disk lolos.
- [ ] Untuk skenario kegagalan/shared disk, gunakan hanya dua VM dan VHDX disposable khusus pengujian. Jika ragu terhadap kepemilikan disk, batalkan dan periksa manual; jangan memakai disk produksi.

## Bersih-bersih

- [ ] Hapus hanya VM, disk, dan switch bernama `HVWEB-T18-*` yang dibuat untuk pengujian.
- [ ] Verifikasi VM/switch lain tidak berubah.
- [ ] Hapus akun atau password uji bila dibuat khusus untuk verifikasi.
- [ ] Catat tanggal, build/commit, host uji, hasil tiap centang, dan penyimpangan pada `task.md` milestone 18.