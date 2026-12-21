# ARD 11 - Navigasi State dan Pencarian VM

- **Status:** Draft
- **Prioritas:** Sedang
- **Estimasi:** 2-3 hari
- **Dependensi:** milestone 7 (performa grid) dan 8 (UX) disarankan selesai lebih dulu

## Latar Belakang

Saat ini seluruh state UI (filter status, kata kunci pencarian, VM yang dibuka di drawer) hanya tersimpan di memori store frontend (`web/src/store.js`):

- Refresh halaman menghapus filter dan pencarian.
- Tidak ada deep link ke detail VM; membagikan tautan ke rekan kerja tidak bisa langsung membuka drawer VM tertentu.
- Tombol Back browser tidak menutup drawer/modal; navigasi terasa tidak alami.
- Pencarian hanya mencocokkan `vm.name` (`VmGrid.jsx`), padahal pengguna sering mencari berdasarkan IP, switch, atau catatan.
- Tidak ada opsi sorting (selalu alfabetis) dan tidak ada aksi massal (mis. start beberapa VM sekaligus).
- Panel aktivitas hanya menampilkan daftar; belum ada filter (jenis aksi/error) atau ekspor.

## Tujuan

- Filter, pencarian, dan drawer VM bisa dipulihkan dari URL (deep link + tombol back/forward).
- Pencarian lebih berguna (nama, IP, switch, catatan, status).
- Sorting dan (opsional) aksi massal untuk admin.
- Aktivitas bisa difilter.
- Tetap mempertahankan struktur DOM/aksesibilitas dan desain `DESIGN.md`.

## Non-Tujuan

- Tidak menambah router pihak ketiga yang berat bila implementasi ringan dengan History API sudah cukup.
- Tidak mengubah backend kecuali endpoint pendukung kecil (jika ada).
- Tidak membuat halaman terpisah untuk setiap VM (cukup state URL di halaman utama).

## Ruang Lingkup

**Termasuk:**
- `web/src/store.js`: sinkronisasi state dengan URL, backoff/forward, penanganan drawer dari URL.
- `web/src/components/VmGrid.jsx`, `VmToolbar`, `VmCard.jsx` (seleksi/bulk), `VmDrawer.jsx` (tutup/URL).
- `web/src/components/ActivityPanel.jsx` (filter, opsi ekspor).
- Hook kecil `useUrlSync` atau modul `web/src/router.js`.
- Opsional: endpoint `/api/activity?export=csv` atau cukup ekspor di klien.

**Tidak termasuk:**
- Edit konfigurasi VM (milestone 13).
- Manajemen pengguna (milestone 12).
- Perubahan backend polling.

## Rancangan Teknis

### 1. Sinkronisasi URL
- Gunakan `history.pushState`/`replaceState` + `popstate` (tanpa reload).
- Parameter yang disarankan:
  - `q` untuk pencarian,
  - `status` untuk filter (`all`/`running`/`paused`/`saved`/`off`),
  - `vm` untuk nama VM yang drawer-nya terbuka (mis. `?vm=DC-Primary`),
  - opsional `sort` dan `dir`.
- Saat store mengubah query/filter/drawer, perbarui URL dengan `replaceState` (untuk mengetik pencarian, hindari menumpuk history) dan `pushState` untuk aksi navigasi yang bermakna (buka/tutup drawer).
- Saat `popstate`, baca URL lalu terapkan ke store (termasuk membuka/menutup drawer dan memuat detail VM).
- Saat aplikasi boot dan pengguna sudah login, parse URL dan pulihkan state (jika belum login, simpan parameter dan terapkan setelah login, atau biarkan tetap di URL).
- Nama VM di URL di-encode; handle VM yang tidak ada (toast + drawer ditutup + bersihkan parameter).

### 2. Pencarian luas & sorting
- Perluas filter di `VmGrid.jsx`: cocokkan `name`, `notes`, `adapters[].switchName`, `adapters[].ipAddresses`, dan label state (case-insensitive).
- Tampilkan hint singkat di placeholder atau deskripsi bahwa pencarian mencakup nama/IP/switch.
- Sorting: pilihan di toolbar (nama A-Z, state, CPU tertinggi, memori tertinggi, uptime terlama) dengan arah toggle. Gunakan `useMemo` (koordinasi dengan milestone 7).
- Simpan pilihan sorting di URL seperti parameter lain.

### 3. Aksi massal (opsional tetapi disarankan untuk admin)
- Tambahkan checkbox seleksi pada kartu atau mode seleksi di toolbar; hanya tampil untuk admin.
- Aksi massal yang aman: Start, Shutdown (dengan konfirmasi), Pause, Resume. Hindari aksi destruktif massal seperti Turn Off/Reset/Delete tanpa konfirmasi ganda.
- Hormati lock per-VM: VM yang sedang diproses tidak ikut terpilih; tampilkan hasil sebagian (berhasil/gagal).
- Implementasi: kirim aksi berurutan atau paralel dengan batas, tampilkan ringkasan hasil. Backend tidak perlu endpoint baru (pakai endpoint aksi per VM), tetapi pertimbangkan rate/UX.

### 4. Filter aktivitas
- Tambahkan filter ringan di `ActivityPanel`: Semua / Aksi VM / Auth / Error.
- Opsional: tombol unduh JSON/CSV dari entri yang sedang ditampilkan (dibuat di klien dari state activity yang sudah ada; tidak perlu endpoint baru). Pastikan tidak melanggar CSP.

### 5. Aksesibilitas
- Pastikan perubahan drawer via URL tetap mengelola fokus dan Escape seperti sekarang.
- Jangan mengubah heading/landmark; pertahankan `h2` kartu VM.
- Untuk seleksi massal, sediakan label yang jelas dan status terpilih.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| URL berubah saat mengetik mengganggu history | Gunakan `replaceState` untuk perubahan query/filter; `pushState` hanya untuk drawer |
| Drawer dibuka dari URL sebelum state VM termuat | Tunggu data awal lalu buka drawer; tangani 404 dengan bersih |
| Aksi massal membebani host/PowerShell | Batasi konkurensi, hanya admin, konfirmasi, hormati lock |
| Nama VM dengan karakter khusus di URL | Selalu `encodeURIComponent`/`URLSearchParams` |
| Filter di URL tidak valid | Validasi nilai ke daftar yang dikenal, fallback ke default |

## Kriteria Penerimaan

- Refresh halaman mempertahankan pencarian, filter, sorting, dan drawer VM yang terbuka (bila sesi masih login).
- Membuka drawer menambah history; tombol Back browser menutup drawer; Forward membukanya lagi.
- Membuka URL dengan `?vm=...` langsung menampilkan drawer VM tersebut (setelah login).
- Pencarian menemukan VM berdasarkan IP dan switch.
- Sorting bekerja dan bisa dikombinasikan dengan filter/pencarian.
- Aksi massal (bila diimplementasikan) memberi ringkasan hasil dan tidak menjalankan aksi pada VM yang terkunci.
- Filter aktivitas berfungsi.
