# Task 11 - Navigasi State dan Pencarian VM

Status: `[x]` Selesai (diverifikasi 2026-12-22)

## Fase 1 - Sinkronisasi URL (`web/src/store.js` + modul baru)

- [x] Buat modul `web/src/urlState.js` untuk membaca/menulis parameter `q`, `status`, `vm`, `sort`, `dir`.
- [x] Validasi nilai parameter terhadap daftar yang dikenal; abaikan/fallback yang tidak valid.
- [x] Terapkan state dari URL saat boot setelah login berhasil.
- [x] Sinkronkan perubahan `query`/`filter`/`sort` ke URL dengan `replaceState`.
- [x] Sinkronkan buka/tutup drawer ke URL dengan `pushState`/`replaceState`.
- [x] Tangani event `popstate`: buka/tutup drawer dan muat detail VM sesuai URL.
- [x] Tangani VM yang tidak ditemukan (404): tampilkan toast, tutup drawer, bersihkan parameter `vm`.
- [x] Pastikan Escape/close drawer juga memperbarui URL.

## Fase 2 - Pencarian & sorting (`web/src/components/VmGrid.jsx`)

- [x] Perluas filter pencarian ke nama, catatan, switch, IP, dan state.
- [x] Perbarui placeholder/deskripsi pencarian.
- [x] Tambahkan kontrol sorting (nama, state, CPU, memori, uptime) dan arah asc/desc.
- [x] Terapkan sorting setelah filter, dengan `useMemo`.
- [x] Simpan sorting di URL.
- [x] Tampilkan state kosong yang sesuai saat hasil kosong (sudah ada, pastikan pesannya cocok).

## Fase 3 - Aksi massal (admin)

- [x] Tambahkan mekanisme seleksi VM di kartu/toolbar (hanya admin).
- [x] Sediakan aksi Start, Shutdown (konfirmasi), Pause, Resume untuk seleksi.
- [x] Hormati lock: nonaktifkan VM terkunci dari seleksi/aksi.
- [x] Batasi konkurensi request (mis. 3 sekaligus) dan tampilkan ringkasan hasil.
- [x] Bersihkan seleksi setelah aksi atau saat filter berubah.

## Fase 4 - Filter aktivitas (`web/src/components/ActivityPanel.jsx`)

- [x] Tambahkan filter Semua / Aksi VM / Auth / Error.
- [x] Opsional: tombol unduh JSON/CSV dari entri yang tampil.
- [x] Pastikan filter tidak mengubah data store global, cukup tampilan.

## Fase 5 - Verifikasi

- [x] Uji manual: cari "192.168", buka drawer, refresh, back/forward browser.
- [x] Uji deep link `/?vm=Nama-VM` setelah login dan sebelum login.
- [x] Uji sorting + filter + pencarian bersamaan.
- [x] Uji aksi massal dengan mode demo (termasuk VM terkunci bila bisa disimulasikan).
- [x] Uji aksesibilitas keyboard untuk drawer dan seleksi.
- [x] `npm run build` dan `npx astryx doctor --built dist` lulus.
- [x] Pastikan tidak ada regresi performa dari milestone 7.

## Verifikasi

- [x] URL mencerminkan state penting dan bisa dibagikan.
- [x] Back/Forward bekerja sesuai harapan.
- [x] Pencarian, sorting, aksi massal, filter aktivitas berfungsi di mode demo.

## Definisi Selesai

- Navigasi state berbasis URL berjalan mulus.
- Pencarian dan pengelolaan daftar VM lebih produktif.
- Aktivitas lebih mudah difilter.
