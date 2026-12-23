# Docs - Roadmap Perbaikan HyperV Web Manager

Kumpulan milestone perbaikan berdasarkan analisis project. Setiap milestone memiliki satu folder dengan format `N.<Judul>` dan berisi:

- `ard.md` - Analisis & Rancangan Dokumen: latar belakang, tujuan, ruang lingkup, rancangan teknis, risiko, dan kriteria penerimaan.
- `task.md` - Checklist implementasi yang bisa dicentang, termasuk file terdampak dan langkah verifikasi.

Nomor 90-99 dipakai untuk milestone yang ditunda (hold). Jangan kerjakan sebelum prioritas produk mengaktifkannya kembali.

## Daftar Milestone

| # | Folder | Prioritas | Ringkasan |
| --- | --- | --- | --- |
| 1 | `1.Keandalan Agent PowerShell` | Tinggi | Timeout satu request tidak boleh membunuh agent dan menggagalkan aksi VM lain |
| 2 | `2.Hardening Autentikasi dan Sesi` | Tinggi | Rate limit, kebijakan password, CLI aman, invalidasi sesi saat password berubah |
| 3 | `3.Rotasi dan Integritas Audit Log` | Tinggi | Rotasi audit.log, I/O tidak memblokir, audit aksi CLI |
| 4 | `4.Error Terstruktur dan Konsistensi Validasi` | Tinggi | Kode error terstruktur dari PowerShell, mapping HTTP benar, validasi selaras |
| 5 | `5.Kompresi dan Optimasi Aset Statis` | Tinggi | gzip/brotli, cache, stat async, chunk vendor |
| 6 | `6.Optimasi Polling dan Broadcast Realtime` | Sedang | Poll hanya saat ada klien, snapshot lebih efisien, backpressure SSE, hardening HTTP |
| 7 | `7.Performa Render Frontend` | Sedang | Memo komponen, kurangi rerender global, siap untuk banyak VM |
| 8 | `8.Resiliensi dan Polish UX` | Sedang | Timeout fetch, ErrorBoundary, Suspense fallback, backoff SSE, aksesibilitas, konsistensi label |
| 9 | `9.Testing Lint dan CI` | Tinggi | Unit test, integration test mode demo, ESLint, CI |
| 10 | `10.Kebersihan Repo dan Konfigurasi` | Sedang | Commit migrasi, kebijakan dist, versi tunggal, cek start.ps1, dead code |
| 11 | `11.Navigasi State dan Pencarian VM` | Sedang | Deep link drawer, persist filter, pencarian luas, sorting, aksi massal, paginasi |
| 12 | `12.Manajemen Pengguna di UI` | Sedang | CRUD pengguna oleh admin, ganti password sendiri, audit |
| 13 | `13.Edit Konfigurasi VM` | Sedang | Edit CPU/RAM/disk/NIC/ISO, rename, catatan |
| 14 | `14.Riwayat Metrik dan Ringkasan Storage` | Rendah | Riwayat CPU/memori, grafik ringan, ringkasan storage host |
| 15 | `15.Dukungan Multi-Host` | Rendah | Registry host, manager per host, UI pemilih host |
| 16 | `16.Keamanan Operasi Destruktif` | Kritis | Proteksi disk bersama, validasi boolean ketat, rollback create-vm |
| 17 | `17.Isolasi Target dan Konkurensi` | Tinggi | Scope single-host: switch literal, UserStore lintas proses, role/SSE, dan URL/navigasi |
| 18 | `18.Hardening dan Verifikasi Pra-Fitur` | Sedang | Scope single-host: rate limit, build check, cakupan test, dan versi Node |
| 90 | `90.Isolasi Target Multi-Host (hold)` | Ditunda | `(hold)` Kunci host bulk action dan deep link lintas host; aktifkan saat multi-host dipakai |
| 91 | `91.Hardening Multi-Host (hold)` | Ditunda | `(hold)` Fail-fast konfigurasi host dan kredensial WinRM; aktifkan saat host remote dipakai |

## Urutan Pengerjaan yang Disarankan

1. **Gelombang 1 (quick wins & fondasi):** 1, 2, 3, 4, 5, 9, 10.
2. **Gelombang 2 (kualitas & performa):** 6, 7, 8.
3. **Gelombang 3 (fitur):** 11, 12, 13.
4. **Gelombang 4 (ekspansi):** 14, 15.
5. **Gelombang 5 (pra-fitur berikutnya):** 16, 17, 18.
6. **Ditunda (hold):** 90, 91.

Milestone 16-18 berasal dari audit 2026-12-23. Kerjakan 16 paling awal karena menyangkut kehilangan data. Milestone 17 dan 18 kini hanya mencakup pekerjaan single-host. Bagian multi-host dipisahkan ke 90/91 dan di-hold sampai multi-host/WinRM benar-benar diprioritaskan.

Status 2026-12-23: milestone 16, 17, dan 18 selesai diimplementasikan dan diuji otomatis. Verifikasi destruktif milestone 16 pada host Hyper-V uji masih menunggu lingkungan sekali pakai. Verifikasi manual browser dan operasi switch milestone 17/18 pada host Hyper-V uji belum dijalankan. Build check milestone 18 sudah menangkap perubahan dan aset untracked `dist/`; workspace akan tetap merah sampai aset tersebut disertakan saat user memutuskan commit. Milestone 90 dan 91 berstatus hold.

Milestone 9 (Testing) dan 10 (Kebersihan Repo) bisa dikerjakan lebih awal karena memudahkan verifikasi milestone lain.
