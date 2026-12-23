# Task 90 - Isolasi Target Multi-Host (hold)

Status: `[hold]` Ditunda. Jangan kerjakan sebelum multi-host diprioritaskan kembali.

## Fase 1 - Kunci host bulk action (TARGET-01)

- [ ] Ubah `executeBulkAction()` agar menangkap `hostId` sekali di awal.
- [ ] Teruskan host eksplisit ke `runVmAction()` untuk URL, pending key, dan refresh.
- [ ] Gunakan key pending berbasis `hostId:vmName` agar nama VM sama di host berbeda tidak bertabrakan.
- [ ] Tampilkan host asal pada ringkasan hasil atau kunci perpindahan host selama bulk action.
- [ ] Tambahkan test store: mulai empat VM dengan konkurensi tiga, ganti host setelah request pertama, dan pastikan semua request tetap menuju host asal.

## Fase 2 - Deep link lintas host (TARGET-02)

- [ ] Periksa return value `switchHost()` di `onPopState()` dan `restoreUrlState()`.
- [ ] Validasi host URL terhadap `state.hosts` sebelum mencari VM.
- [ ] Jika host tidak valid/offline atau state gagal dimuat, batalkan pembukaan VM dan tampilkan error yang jelas.
- [ ] Jadikan resolusi `onPopState()` asinkron dan tunggu state host valid sebelum menyimpulkan VM tidak ditemukan.
- [ ] Tambahkan sequence agar respons resolusi lama tidak menimpa navigasi baru.
- [ ] Tambahkan test untuk host invalid, host valid, VM ada, VM hilang, dan back/forward.

## Fase 3 - Verifikasi

- [ ] Jalankan test store/HTTP/auth/multi-host.
- [ ] Uji manual bulk action sambil berpindah host.
- [ ] Uji manual deep link host valid dan host yang sudah dihapus.
- [ ] Jalankan `npm test`, `npm run lint`, dan build produksi.

## Definisi Selesai

- [ ] Tidak ada operasi multi-VM yang dapat berpindah host di tengah antrean.
- [ ] Deep link tidak lagi dapat membuka VM pada host fallback yang salah.
- [ ] URL sesuai dengan halaman setelah back/forward dan deep link lintas host.