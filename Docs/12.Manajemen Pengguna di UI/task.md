# Task 12 - Manajemen Pengguna di UI

Status: `[x]` Selesai

## Fase 1 - Backend API (`src/app.js`, `src/auth.js`)

- [x] Tambahkan `GET /api/users` (admin) yang mengembalikan daftar tanpa hash.
- [x] Tambahkan `POST /api/users` (admin) dengan validasi username/role/password; dukung generate password.
- [x] Tambahkan `PATCH /api/users/:username` (admin) untuk role dan/atau reset password.
- [x] Tambahkan `DELETE /api/users/:username` (admin) dengan proteksi admin terakhir.
- [x] Tambahkan `POST /api/me/password` (semua user login) dengan verifikasi password lama.
- [x] Pastikan semua endpoint non-GET melewati `checkCsrf` dan `requireAdmin`/`requireAuth`.
- [x] Tambahkan audit untuk setiap aksi (tanpa password/hash).
- [x] Implementasikan pemutusan sesi/SSE target saat reset/hapus (pakai mekanisme milestone 2).
- [x] Petakan error validasi ke status 400/404/409.

## Fase 2 - Frontend modal & akses

- [x] Tambahkan aksi "Kelola Pengguna" (admin) dan "Ganti Password" (semua) di TopBar/menu pengguna.
- [x] Buat komponen Modal Manajemen Pengguna (daftar, tambah, ubah peran, reset password, hapus).
- [x] Buat komponen Modal Ganti Password dengan field password lama, baru, konfirmasi.
- [x] Tampilkan password hasil generate sekali dengan tombol salin dan peringatan.
- [x] Gunakan AlertDialog untuk konfirmasi hapus/reset.
- [x] Pastikan komponen mengikuti panduan Astryx di `AGENTS.md` (tanpa `<div>` mentah, token, dsb).
- [x] Muat ulang daftar pengguna setelah mutasi; tampilkan loading/error/empty state.

## Fase 3 - Test & verifikasi

- [x] Test otorisasi: tanpa login -> 401, viewer -> 403, admin -> sukses.
- [x] Test tambah/ubah/hapus user dan proteksi admin terakhir.
- [x] Test ganti password sendiri: password lama salah ditolak, benar berhasil, sesi lain terputus.
- [x] Test audit entri tidak memuat password.
- [x] Uji manual UI di mode demo: buat viewer, login sebagai viewer, pastikan menu tersembunyi.
- [x] `npm run build` dan `npx astryx doctor --built dist` lulus.

## Verifikasi

- [x] Semua alur pengguna bekerja dari UI dan API.
- [x] Tidak ada kebocoran hash/password di respons atau audit.
- [x] Peran dan sesi konsisten setelah perubahan.

## Definisi Selesai

- Admin bisa mengelola akun dari UI dan pengguna bisa ganti password sendiri dengan aman.
- Semua aksi terotorisasi, tercatat, dan teruji.
