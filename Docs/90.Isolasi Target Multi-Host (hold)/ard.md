# ARD 90 - Isolasi Target Multi-Host (hold)

- **Status:** Ditunda (hold) — jangan dikerjakan sebelum multi-host diprioritaskan kembali
- **Prioritas:** Ditunda (sebelumnya bagian dari ARD 17)
- **Estimasi:** 1-2 hari saat diaktifkan
- **Dependensi:** hasil audit 2026-12-23; perbaikan lokal ARD 17; keputusan produk untuk memakai multi-host secara operasional
- **Asal:** TARGET-01 dan TARGET-02 dari ARD 17

## Latar Belakang

Dua temuan audit hanya relevan ketika aplikasi dipakai untuk mengelola lebih dari satu host:

- Worker bulk action membaca host aktif setiap kali mengirim request.
- Deep link dapat membuka VM pada host aktif ketika parameter host tidak valid.

Karena pengembangan saat ini difokuskan pada satu host lokal, perbaikan ini ditunda. Temuan konkurensi dan state yang tetap terjadi pada single-host tetap berada di milestone 17.

## Kondisi Aktivasi

Aktifkan milestone ini ketika:

- Multi-host akan dipakai untuk operasi nyata, bukan hanya tersedia sebagai fitur.
- Milestone 17 bagian lokal sudah selesai.
- Tersedia sedikitnya dua target host uji, termasuk satu host yang dapat dibuat tidak valid/offline untuk pengujian deep link.

## Tujuan

- Setiap operasi multi-VM dan deep link terikat ke host yang eksplisit.
- Deep link tidak pernah membuka VM pada host fallback yang salah.
- Target request tidak berubah ketika pengguna mengganti host di tengah operasi.

## Non-Tujuan

- Tidak menambah RBAC per host.
- Tidak mendesain ulang store frontend atau menggantinya dengan library baru.
- Tidak mengubah protokol multi-host dan alias API lama.
- Tidak mencakup perbaikan konkurensi/state single-host yang berada di milestone 17.

## Ruang Lingkup

- Frontend: `web/src/store.js`, khususnya `executeBulkAction()`, `runVmAction()`, `onPopState()`, dan `restoreUrlState()`.
- Test: store/frontend dengan stub browser API serta verifikasi manual dua host.

## Temuan yang Dicatat

### TARGET-01 - Bulk action memakai host yang berubah-ubah

**Lokasi:** `web/src/store.js` `executeBulkAction()` dan `runVmAction()`.

Antrean hanya menyimpan nama VM. Host diambil dari `getHostId()` tepat sebelum setiap request. Jika pengguna mengganti host saat antrean berjalan, sisa request memakai host baru.

**Dampak:** satu bulk action dapat mengenai VM pada host yang berbeda dari target awal.

### TARGET-02 - Deep link host tidak valid jatuh ke host aktif

**Lokasi:** `web/src/store.js` `onPopState()` dan `restoreUrlState()`.

Hasil `switchHost()` tidak dipakai untuk menghentikan alur. Pada jalur restore, kegagalan `refreshHostState()` juga ditelan. VM kemudian dicari pada state host yang sedang aktif.

**Dampak:** deep link dapat membuka VM pada host yang salah ketika host di URL tidak valid atau tidak dapat dimuat.

## Rancangan Teknis

### 1. Kunci target bulk action

- Tangkap `{ hostId, vmNames, action }` sekali sebelum worker dimulai.
- Berikan `hostId` eksplisit ke `runVmAction()` dan gunakan untuk URL, refresh, dan key `pending`.
- Gunakan key pending berbasis `hostId:vmName` agar nama VM yang sama di host berbeda tidak bertabrakan.
- Saat host tampilan diganti, operasi lama boleh selesai pada host asal, tetapi toast/status harus menyebut host tersebut. Alternatif yang lebih ketat adalah menonaktifkan perpindahan host selama `bulkBusy`.
- Jangan pernah mengambil ulang host dari state global di dalam worker.

### 2. Resolusi deep link yang fail-closed

- `switchHost()` harus mengembalikan hasil yang diperiksa pemanggil.
- Jika host URL tidak terdaftar, jangan buka VM pada host lain. Tampilkan error dan bersihkan parameter VM/host yang tidak valid.
- Untuk host valid, tunggu pengambilan state host berhasil sebelum memutuskan VM tidak ditemukan.
- Terapkan alur yang sama pada `onPopState()` dan `restoreUrlState()`.
- Gunakan sequence/token agar respons deep link lama tidak menimpa navigasi yang lebih baru.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Operasi lama tetap berjalan setelah host UI diganti | Tampilkan host asal dan pastikan target request tidak berubah |
| Mengubah perilaku deep link lama | Test host valid, host invalid, VM ada, VM hilang, dan back/forward |
| Test store sulit karena memakai browser API | Buat stub `window`, `fetch`, dan `EventSource`; jangan menunggu framework E2E |

## Kriteria Penerimaan

- Seluruh request satu bulk action menggunakan host yang sama meskipun pengguna berpindah host.
- Deep link host tidak valid tidak pernah membuka VM pada host lain.
- URL tetap sinkron setelah back/forward dan deep link lintas host.
- `npm test` dan `npm run lint` lulus saat milestone diaktifkan.