# Task 11 - Navigasi State dan Pencarian VM

Status: `[ ]` Belum mulai

## Fase 1 - Sinkronisasi URL (`web/src/store.js` + modul baru)

- [ ] Buat modul `web/src/urlState.js` untuk membaca/menulis parameter `q`, `status`, `vm`, `sort`, `dir`.
- [ ] Validasi nilai parameter terhadap daftar yang dikenal; abaikan/fallback yang tidak valid.
- [ ] Terapkan state dari URL saat boot setelah login berhasil.
- [ ] Sinkronkan perubahan `query`/`filter`/`sort` ke URL dengan `replaceState`.
- [ ] Sinkronkan buka/tutup drawer ke URL dengan `pushState`/`replaceState`.
- [ ] Tangani event `popstate`: buka/tutup drawer dan muat detail VM sesuai URL.
- [ ] Tangani VM yang tidak ditemukan (404): tampilkan toast, tutup drawer, bersihkan parameter `vm`.
- [ ] Pastikan Escape/close drawer juga memperbarui URL.

## Fase 2 - Pencarian & sorting (`web/src/components/VmGrid.jsx`)

- [ ] Perluas filter pencarian ke nama, catatan, switch, IP, dan state.
- [ ] Perbarui placeholder/deskripsi pencarian.
- [ ] Tambahkan kontrol sorting (nama, state, CPU, memori, uptime) dan arah asc/desc.
- [ ] Terapkan sorting setelah filter, dengan `useMemo`.
- [ ] Simpan sorting di URL.
- [ ] Tampilkan state kosong yang sesuai saat hasil kosong (sudah ada, pastikan pesannya cocok).

## Fase 3 - Aksi massal (admin)

- [ ] Tambahkan mekanisme seleksi VM di kartu/toolbar (hanya admin).
- [ ] Sediakan aksi Start, Shutdown (konfirmasi), Pause, Resume untuk seleksi.
- [ ] Hormati lock: nonaktifkan VM terkunci dari seleksi/aksi.
- [ ] Batasi konkurensi request (mis. 3 sekaligus) dan tampilkan ringkasan hasil.
- [ ] Bersihkan seleksi setelah aksi atau saat filter berubah.

## Fase 4 - Filter aktivitas (`web/src/components/ActivityPanel.jsx`)

- [ ] Tambahkan filter Semua / Aksi VM / Auth / Error.
- [ ] Opsional: tombol unduh JSON/CSV dari entri yang tampil.
- [ ] Pastikan filter tidak mengubah data store global, cukup tampilan.

## Fase 5 - Verifikasi

- [ ] Uji manual: cari "192.168", buka drawer, refresh, back/forward browser.
- [ ] Uji deep link `/?vm=Nama-VM` setelah login dan sebelum login.
- [ ] Uji sorting + filter + pencarian bersamaan.
- [ ] Uji aksi massal dengan mode demo (termasuk VM terkunci bila bisa disimulasikan).
- [ ] Uji aksesibilitas keyboard untuk drawer dan seleksi.
- [ ] `npm run build` dan `npx astryx doctor --built dist` lulus.
- [ ] Pastikan tidak ada regresi performa dari milestone 7.

## Verifikasi

- [ ] URL mencerminkan state penting dan bisa dibagikan.
- [ ] Back/Forward bekerja sesuai harapan.
- [ ] Pencarian, sorting, aksi massal, filter aktivitas berfungsi di mode demo.

## Definisi Selesai

- Navigasi state berbasis URL berjalan mulus.
- Pencarian dan pengelolaan daftar VM lebih produktif.
- Aktivitas lebih mudah difilter.
