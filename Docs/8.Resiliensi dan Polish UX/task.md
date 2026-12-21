# Task 08 - Resiliensi dan Polish UX

Status: `[x]` Selesai (diverifikasi 2026-12-21)

## Fase 1 - Resiliensi jaringan & error

- [x] Tambahkan dukungan timeout `AbortController` di `web/src/api.js` dengan opsi `timeoutMs`.
- [x] Tetapkan timeout default untuk request biasa dan timeout khusus untuk aksi VM/checkpoint/create/delete.
- [x] Pastikan `runVmAction`, `runCheckpointOp`, `runDeleteVm` membersihkan `pending` saat timeout.
- [x] Tambahkan komponen `ErrorBoundary` dan bungkus view utama di `App.jsx` (opsional boundary untuk drawer/modal).
- [x] Tampilkan fallback `Spinner`/skeleton untuk `<Suspense>` di `AppShell.jsx`.
- [x] Ganti reconnect SSE di `store.js` dengan exponential backoff + jitter, reset saat `onopen`.

## Fase 2 - Konfirmasi & form

- [x] Tambahkan `save` ke `CONFIRM_ACTIONS` di `constants.js`.
- [x] Gunakan `CONFIRM_ACTIONS` di `askAction` (hapus hardcode).
- [x] Tambahkan teks konfirmasi `save` di `confirmInfoFor` (`Modals.jsx`).
- [x] Perbarui `CreateVmDialog` agar `memoryMinMB`/`memoryMaxMB` menyesuaikan saat `memoryMB` berubah dan dynamic memory aktif.
- [x] Tambahkan validasi klien ringan untuk min/max memory sebelum submit.

## Fase 3 - Aksesibilitas & konsistensi

- [x] Ganti tooltip pengguna online di `TopBar.jsx` dengan tombol/popover yang bisa diakses keyboard.
- [x] Tentukan dan terapkan pemetaan label status/aksi yang konsisten di `constants.js` dan komponen terkait.
- [x] Perbarui `DESIGN.md` bila aturan label berubah.
- [x] Hapus re-export `RotateCcw` yang tidak terpakai di `constants.js`.
- [x] Hapus prop `vmName` yang tidak dipakai di `BusyNote` (`VmCard.jsx`).
- [x] Cek dead code lain di `web/src/` yang muncul saat refactor.

## Fase 4 - Verifikasi

- [x] Simulasikan server mati/lambat (DevTools throttling/offline) dan pastikan UI menunjukkan error yang jelas serta bisa retry. (disimulasikan di browser dengan `fetch` gagal dan request menggantung: drawer menampilkan pesan koneksi gagal / waktu permintaan habis + tombol Coba Lagi, lalu pulih setelah retry)
- [x] Uji keyboard: tab ke info pengguna online dan baca daftar. (Tab mencapai tombol "Lihat daftar pengguna online", Enter membuka popover berisi admin/Administrator, Escape menutup)
- [x] Uji aksi Save memunculkan dialog konfirmasi. (dialog "Simpan State VM (Save)?" tampil dengan penjelasan Save-VM, lalu dibatalkan)
- [x] Uji form Buat VM dengan dynamic memory dan memoryMB diubah-ubah. (memoryMB 12000 menaikkan maksimum ke 12000; memoryMB 500 menurunkan minimum ke 500; max < min menampilkan validasi inline dan submit dicegah)
- [x] `npm run build` lulus dan `npx astryx doctor --built dist` lulus.
- [x] Uji klik-uji singkat: login, aksi VM, drawer, modal. (login admin, start/turnoff VM `test`, drawer detail + retry, modal Buat VM + dialog konfirmasi)

## Verifikasi

- [x] Tidak ada request menggantung tanpa batas. (timeout `api()` diuji: abort setelah `timeoutMs` dengan `ApiError` kode `TIMEOUT`; timeout dibersihkan setelah selesai)
- [x] Error render tertangani. (`ErrorBoundary` membungkus view utama dengan fallback + tombol Muat Ulang)
- [x] Semua kontrol dapat diakses keyboard. (tombol pengguna online dapat difokuskan, dibuka dengan Enter, ditutup Escape; kontrol lain memakai komponen native/Astryx)
- [x] Build dan doctor lulus.

## Definisi Selesai

- Frontend lebih tahan terhadap gangguan jaringan dan error render.
- Interaksi berisiko dikonfirmasi konsisten.
- Aksesibilitas dan konsistensi label membaik tanpa regresi visual.
