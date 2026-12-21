# Task 12 - Manajemen Pengguna di UI

Status: `[ ]` Belum mulai

## Fase 1 - Backend API (`src/app.js`, `src/auth.js`)

- [ ] Tambahkan `GET /api/users` (admin) yang mengembalikan daftar tanpa hash.
- [ ] Tambahkan `POST /api/users` (admin) dengan validasi username/role/password; dukung generate password.
- [ ] Tambahkan `PATCH /api/users/:username` (admin) untuk role dan/atau reset password.
- [ ] Tambahkan `DELETE /api/users/:username` (admin) dengan proteksi admin terakhir.
- [ ] Tambahkan `POST /api/me/password` (semua user login) dengan verifikasi password lama.
- [ ] Pastikan semua endpoint non-GET melewati `checkCsrf` dan `requireAdmin`/`requireAuth`.
- [ ] Tambahkan audit untuk setiap aksi (tanpa password/hash).
- [ ] Implementasikan pemutusan sesi/SSE target saat reset/hapus (pakai mekanisme milestone 2).
- [ ] Petakan error validasi ke status 400/404/409.

## Fase 2 - Frontend modal & akses

- [ ] Tambahkan aksi "Kelola Pengguna" (admin) dan "Ganti Password" (semua) di TopBar/menu pengguna.
- [ ] Buat komponen Modal Manajemen Pengguna (daftar, tambah, ubah peran, reset password, hapus).
- [ ] Buat komponen Modal Ganti Password dengan field password lama, baru, konfirmasi.
- [ ] Tampilkan password hasil generate sekali dengan tombol salin dan peringatan.
- [ ] Gunakan AlertDialog untuk konfirmasi hapus/reset.
- [ ] Pastikan komponen mengikuti panduan Astryx di `AGENTS.md` (tanpa `<div>` mentah, token, dsb).
- [ ] Muat ulang daftar pengguna setelah mutasi; tampilkan loading/error/empty state.

## Fase 3 - Test & verifikasi

- [ ] Test otorisasi: tanpa login -> 401, viewer -> 403, admin -> sukses.
- [ ] Test tambah/ubah/hapus user dan proteksi admin terakhir.
- [ ] Test ganti password sendiri: password lama salah ditolak, benar berhasil, sesi lain terputus.
- [ ] Test audit entri tidak memuat password.
- [ ] Uji manual UI di mode demo: buat viewer, login sebagai viewer, pastikan menu tersembunyi.
- [ ] `npm run build` dan `npx astryx doctor --built dist` lulus.

## Verifikasi

- [ ] Semua alur pengguna bekerja dari UI dan API.
- [ ] Tidak ada kebocoran hash/password di respons atau audit.
- [ ] Peran dan sesi konsisten setelah perubahan.

## Definisi Selesai

- Admin bisa mengelola akun dari UI dan pengguna bisa ganti password sendiri dengan aman.
- Semua aksi terotorisasi, tercatat, dan teruji.
