# ARD 12 - Manajemen Pengguna di UI

- **Status:** Draft
- **Prioritas:** Sedang
- **Estimasi:** 2-3 hari
- **Dependensi:** milestone 2 (hardening auth/sesi) dan 4 (error terstruktur) disarankan selesai lebih dulu

## Latar Belakang

Saat ini pengguna hanya bisa dikelola lewat CLI (`node cli.js user add/list/passwd/role/remove`). Di UI:

- Admin tidak bisa menambah, menghapus, atau mengubah peran pengguna.
- Pengguna (termasuk admin) tidak bisa mengganti password sendiri.
- Pesan CLI sendiri mengingatkan bahwa sesi aktif tetap berjalan setelah password diubah sampai logout/kedaluwarsa (akan diperbaiki di milestone 2).

Untuk alat operasi LAN multi-pengguna, kemampuan admin mengelola akun dari UI dan pengguna mengganti password sendiri adalah fitur yang wajar dan mengurangi ketergantungan akses RDP/CLI.

## Tujuan

- Admin bisa mengelola pengguna dari UI: daftar, tambah, ubah peran, reset password, hapus.
- Setiap pengguna bisa mengganti password sendiri.
- Semua aksi tercatat di audit log (tanpa password/hash).
- Peran dicek di server; viewer tidak bisa mengakses endpoint manajemen pengguna.
- Konsisten dengan aturan keamanan yang ada (CSRF, sesi, validasi, proteksi admin terakhir).

## Non-Tujuan

- Tidak menambah self-registration publik.
- Tidak menambah peran baru di luar `admin`/`viewer` (bisa jadi milestone lanjutan).
- Tidak mengelola autentikasi Windows/AD.

## Ruang Lingkup

**Termasuk:**
- Backend endpoint di `src/app.js`:
  - `GET /api/users` (admin) - daftar pengguna tanpa hash.
  - `POST /api/users` (admin) - tambah pengguna (`username`, `role`, `password` opsional/generate).
  - `PATCH /api/users/:username` (admin) - ubah peran dan/atau reset password.
  - `DELETE /api/users/:username` (admin) - hapus pengguna.
  - `POST /api/me/password` (semua pengguna login) - ganti password sendiri (butuh password lama).
- `src/auth.js`: validasi & operasi UserStore yang sudah ada; tambahkan `verifyPassword` untuk password lama.
- Invalidasi sesi terkait (pakai mekanisme milestone 2).
- Frontend: modal/halaman Manajemen Pengguna (admin) dan modal Ganti Password (semua pengguna), akses dari TopBar/menu pengguna.
- `web/src/store.js`, komponen baru, `constants.js` jika perlu.
- Audit log untuk aksi-aksi tersebut.
- Test endpoint dan proteksi peran.

**Tidak termasuk:**
- Login/SSO eksternal.
- Profil pengguna lanjutan (avatar upload, preferensi).
- Multi-tenant.

## Rancangan Teknis

### 1. Endpoint backend

| Method & Path | Akses | Body | Perilaku |
| --- | --- | --- | --- |
| `GET /api/users` | admin | - | `{ users: [{ username, role, createdAt }] }` tanpa hash |
| `POST /api/users` | admin | `{ username, role, password? }` | Buat user; jika password kosong, generate dan kembalikan sekali di respons (atau tampilkan di UI) |
| `PATCH /api/users/:username` | admin | `{ role?, password? }` | Ubah peran dan/atau reset password; cegah menurunkan admin terakhir |
| `DELETE /api/users/:username` | admin | - | Hapus user; cegah menghapus admin terakhir; putus sesi dan SSE user |
| `POST /api/me/password` | login | `{ currentPassword, newPassword }` | Verifikasi password lama, set password baru, invalidasi sesi lain (olet current session dipertahankan dengan stamp baru) |

- Semua endpoint non-GET melewati `checkCsrf` yang sudah ada.
- Gunakan validasi `UserStore` yang sudah ada; petakan error ke status HTTP (400/404/409) memakai kode atau `UserError`.
- Jangan pernah mengembalikan `passwordHash`.
- Untuk reset password oleh admin: hasilkan password acak jika tidak diisi; kembalikan sekali ke admin untuk ditampilkan, dan jangan simpan di log.

### 2. Invalidasi sesi
- Setelah `setPassword`/`setRole`/`remove` via API:
  - Hapus: `sessions.destroyForUser(username)` dan tutup SSE untuk token user tersebut (perlu helper untuk mencari token berdasarkan username).
  - Reset password: putus semua sesi user tersebut kecuali sesi admin yang melakukan? Untuk reset oleh admin, putus semua sesi target.
  - Ganti password sendiri: pertahankan sesi saat ini (perbarui stamp di sesi terkait) atau minta login ulang; putus sesi lain.
- Mengandalkan stamp kredensial (milestone 2) akan otomatis memutus sesi saat stamp berubah; untuk sesi saat ini perlu pembaruan stamp agar tidak ikut logout, atau minta login ulang dengan pesan jelas.

### 3. Audit
- Entri: `user.add`, `user.role`, `user.password_reset`, `user.remove`, `auth.password_change`.
- `user`: admin yang melakukan; `target`: username; `detail`: mis. role lama -> role baru; tidak pernah password.

### 4. Frontend
- Ikon/tombol di area pengguna TopBar: "Ganti Password" (semua) dan "Kelola Pengguna" (admin).
- Modal Manajemen Pengguna:
  - Daftar pengguna (username, role, tanggal dibuat) menggunakan komponen tabel/list yang sesuai Astryx (tokens, tanpa `<div>` mentah sesuai `AGENTS.md`).
  - Form tambah pengguna (username, role, password opsional).
  - Aksi ubah peran, reset password, hapus dengan konfirmasi (gunakan AlertDialog).
  - Tampilkan password hasil generate sekali dengan tombol salin (clipboard) dan peringatan.
- Modal Ganti Password: currentPassword, newPassword, konfirmasi; validasi klien minimal sesuai server; tampilkan error dari server.
- Muat daftar pengguna saat modal dibuka (state `users` di store atau local state komponen dengan api langsung).
- Pastikan hanya admin yang melihat menu; viewer tidak.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Admin terkunci karena menghapus dirinya sendiri/admin terakhir | Cegah di server (sudah ada `countAdmins`), cegah di UI, tampilkan pesan jelas |
| Password sementara tampil di layar/log | Tampilkan sekali, jangan logging, jangan masukkan ke audit |
| Sesi lama masih aktif setelah reset | Invalidasi sesi via milestone 2 + helper destroy; test |
| Pengguna mengetik password salah saat ganti sendiri | Verifikasi password lama dengan `verifyPassword`, batasi percobaan (gunakan rate limit) |
| Endpoint baru lupa otorisasi | Test matrix: tanpa login 401, viewer 403, admin 200 |

## Kriteria Penerimaan

- Admin dapat melihat daftar pengguna, menambah, mengubah peran, reset password, dan menghapus lewat UI.
- Viewer tidak melihat menu dan mendapat 403 bila memanggil endpoint langsung.
- Admin terakhir tidak bisa diturunkan/dihapus.
- Pengguna bisa mengganti password sendiri dengan verifikasi password lama; sesi lain terputus.
- Semua aksi tercatat di audit tanpa membocorkan password.
- Test backend mencakup otorisasi dan alur utama.
