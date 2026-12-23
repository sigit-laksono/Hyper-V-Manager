# ARD 17 - Isolasi Target dan Konkurensi

- **Status:** Implemented (verifikasi manual browser/host Hyper-V uji tertunda)
- **Prioritas:** Tinggi
- **Estimasi:** 1,5-2 hari
- **Dependensi:** hasil audit 2026-12-23; idealnya dikerjakan setelah ARD 16

## Latar Belakang

Pada operasi single-host, masih ada beberapa risiko target dan state yang dapat membuat operasi mengenai objek yang salah atau memakai data basi:

- Nama virtual switch diteruskan ke parameter cmdlet yang menafsirkan wildcard.
- `UserStore` dapat ditulis bersamaan oleh server dan CLI tanpa koordinasi lintas proses.
- Perubahan role dan event SSE lama dapat membuat state frontend tidak sesuai dengan sesi/server terbaru.
- Navigasi history dan deep link lokal dapat meninggalkan URL dan halaman yang tidak sinkron.

Otorisasi server tetap menjadi pengaman utama. Temuan frontend di milestone ini bukan bypass role, tetapi dapat mengarahkan pengguna atau operasi ke target yang salah.

Temuan khusus multi-host, yaitu `TARGET-01` dan `TARGET-02`, dipindahkan ke milestone 90 dan ditunda (hold) sampai multi-host diprioritaskan kembali.

## Tujuan

- Operasi PowerShell tidak menafsirkan nama switch sebagai pola wildcard.
- Perubahan pengguna tidak hilang ketika server dan CLI berjalan bersamaan.
- State frontend mengikuti role dan koneksi SSE terbaru.
- URL sesuai dengan halaman setelah navigasi history dan deep link lokal.

## Non-Tujuan

- Tidak mendesain ulang store frontend atau menggantinya dengan library baru.
- Tidak mencakup penguncian host bulk action dan resolusi deep link lintas host; keduanya berada di milestone 90 (hold).
- Tidak menambah RBAC per host.

## Ruang Lingkup

- Frontend: `web/src/store.js`, khususnya role, SSE, URL/history, dan deep link lokal.
- Backend: `src/auth.js` dan CLI pengguna.
- PowerShell: `scripts/ops.ps1` untuk virtual switch.
- Test: store/frontend, integrasi HTTP, konkurensi `UserStore`, dan test PowerShell.

## Temuan yang Dicatat

### TARGET-03 - Wildcard pada operasi virtual switch

**Lokasi:** `scripts/ops.ps1`.

`Assert-SwitchName` mengizinkan `[` dan `]`, sedangkan `Set-VMSwitch -Name`, `Rename-VMSwitch -Name`, `Remove-VMSwitch -Name`, dan `Get-VMNetworkAdapter -SwitchName` dapat menafsirkan wildcard.

**Dampak:** nama seperti `A[1]` dapat mengarahkan operasi ke switch lain yang cocok dengan pola.

### STATE-01 - Lost update dan tabrakan file pengguna

**Lokasi:** `src/auth.js`.

`UserStore.save()` selalu memakai `users.json.tmp` dan tidak mengoordinasikan read-modify-write dengan proses lain. Server dan CLI dapat menulis bersamaan.

### STATE-02 - Role UI basi setelah diubah admin

**Lokasi:** `src/app.js` dan `web/src/store.js`.

Server menyiarkan `presence` setelah perubahan role, tetapi store hanya menyimpan daftar presence dan tidak memperbarui `state.me.role`.

### STATE-03 - Event EventSource lama dapat memengaruhi sesi baru

**Lokasi:** `web/src/store.js` `connectEvents()`.

Handler `expired` memanggil `sessionLost()` walaupun event berasal dari instance EventSource yang sudah diganti. Handler event lain juga belum memeriksa instance.

### STATE-04 - URL dan halaman tidak sinkron setelah history navigation

**Lokasi:** `web/src/store.js` `onPopState()` dan `openDrawerInternal()`.

Membuka VM dapat memaksa halaman menjadi `vms`, tetapi `onPopState()` tidak selalu memanggil `syncUrl()` setelahnya.

## Rancangan Teknis

### 1. Literal name atau objek untuk switch

- Gunakan objek switch untuk `Set-VMSwitch`, `Rename-VMSwitch`, dan `Remove-VMSwitch`.
- Enumerasi adapter lalu bandingkan `SwitchName` dengan `-eq`/`-ieq`, bukan meneruskan nama ke parameter wildcard.
- Terapkan pola yang sama pada lookup adapter fisik bila namanya dapat mengandung wildcard.

### 2. Transaksi UserStore lintas proses

- Gunakan lock file di direktori data dengan retry, timeout, dan penanganan stale lock.
- Di dalam lock: baca ulang state terbaru, mutasi, tulis ke file temp unik per proses, lalu rename.
- Lepaskan lock di `finally`.
- Terapkan untuk seluruh operasi `add`, `setPassword`, `setRole`, dan `remove` yang dipakai server maupun CLI.

### 3. Sinkronisasi role, SSE, dan URL lokal

- Saat `applyPresence()`, cari pengguna sendiri dan sinkronkan `me.role`.
- Jika role berubah, jalankan `normalizePage()` dan bersihkan state admin yang tidak lagi valid.
- Pada setiap handler event SSE, abaikan event bila `this.es !== es`.
- Setelah deep link lokal membuka VM dan mengubah halaman, selalu sinkronkan URL.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Lock file tertinggal setelah proses mati | Sertakan metadata proses/waktu, timeout, dan stale-lock recovery yang diuji |
| Mengubah perilaku URL/deep link lokal | Test VM ada, VM hilang, back/forward, dan `?vm=X#dashboard` |
| Test store sulit karena memakai browser API | Buat stub `window`, `fetch`, dan `EventSource`; jangan menunggu sampai menambah framework E2E |

## Kriteria Penerimaan

- Switch bernama pola wildcard tidak mengubah atau menghapus switch lain.
- Dua proses yang mengubah pengguna tidak menghasilkan file `.tmp` bertabrakan atau kehilangan update.
- Perubahan role segera mengubah kontrol dan halaman yang tersedia di UI.
- Event dari EventSource lama tidak mengubah sesi atau state baru.
- URL sesuai dengan halaman setelah back/forward dan deep link lokal.
- `npm test` dan `npm run lint` lulus.

## Catatan Implementasi (2026-12-23)

- TARGET-03: operasi switch memakai objek `-VMSwitch`, enumerasi adapter dengan perbandingan literal, dan escaping wildcard untuk nama adapter fisik. Lima test mock memverifikasi `A[1]` tidak mengenai `A1`; kelima test gagal terhadap script lama dari `HEAD`.
- STATE-01: `UserStore` memakai lock file lintas proses dengan metadata PID/token, retry/timeout, stale-lock recovery, pembacaan ulang di dalam lock, serta temp file unik. Test enam proses dan test perubahan role/password konkuren lulus.
- STATE-02/STATE-03: role pengguna sendiri disinkronkan dari presence, state admin dibersihkan saat demosi, dan semua handler SSE memeriksa instance EventSource aktif.
- STATE-04: `onPopState()` menormalkan URL setelah membuka/menutup drawer VM; deep link `?vm=X#dashboard` menjadi `?vm=X#vms`.
- Verifikasi otomatis: `npm test` 157/157, lint lulus, build Vite ke direktori sementara, dan `astryx doctor --built` 0 kegagalan. Verifikasi browser nyata dan operasi switch pada host Hyper-V uji belum dijalankan.