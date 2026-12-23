Status: Implementasi dan test otomatis selesai; verifikasi manual browser dan operasi switch pada host Hyper-V uji belum dijalankan.

## Fase 1 - URL dan navigasi lokal (STATE-04)

- [x] Sinkronkan URL setelah `openDrawerInternal()` mengubah halaman menjadi `vms`.
- [x] Pastikan `onPopState()` memulihkan halaman dan state VM secara konsisten.
- [x] Tambahkan test untuk VM ada, VM hilang, back/forward, dan `?vm=X#dashboard`.

Catatan:
- `onPopState()` selalu menormalkan URL setelah membuka VM dan saat drawer ditutup.
- Kasus `?vm=X#dashboard` diarahkan menjadi `?vm=X#vms` karena drawer VM berada di halaman VM.
- Test memakai stub `window.history` dan data VM/di store; belum diuji di browser nyata.

## Fase 2 - Virtual switch literal (TARGET-03)

- [x] Ganti `Set-VMSwitch -Name`, `Rename-VMSwitch -Name`, dan `Remove-VMSwitch -Name` agar memakai objek switch.
- [x] Ganti pemeriksaan adapter berbasis `Get-VMNetworkAdapter -SwitchName` dengan enumerasi dan perbandingan literal.
- [x] Periksa lookup adapter fisik agar tidak memilih objek via wildcard.
- [x] Uji dengan switch bernama `A[1]` dan switch lain yang cocok dengan pola tersebut.

Catatan:
- `Set-VMSwitch`, `Rename-VMSwitch`, dan `Remove-VMSwitch` memakai `-VMSwitch`.
- Preflight adapter memakai `Get-VMNetworkAdapter -All` lalu `SwitchName -ieq`.
- Lookup adapter fisik memakai enumerasi `Get-NetAdapter` dan `-eq`/`-ieq`; nama adapter untuk cmdlet yang menafsirkan wildcard di-escape dengan `WildcardPattern.Escape`.
- `test/ops.test.js` menjalankan lima test `TARGET-03` terhadap mock PowerShell. Test yang sama dijalankan terhadap `scripts/ops.ps1` dari `HEAD`: 5/5 gagal, sehingga regresi wildcard benar-benar tertangkap.

## Fase 3 - UserStore lintas proses (STATE-01)

- [x] Rancang lock file dengan timeout, pelepasan di `finally`, dan stale-lock handling.
- [x] Di dalam lock, baca ulang user terbaru sebelum setiap mutasi.
- [x] Gunakan nama file temp unik per proses dan rename atomik.
- [x] Terapkan pada semua mutasi yang dipakai server dan CLI.
- [x] Tambahkan test dua proses yang menambah/mengubah user secara konkuren.
- [x] Pastikan tidak ada password atau hash yang masuk ke log/audit.

Catatan:
- Lock berada di `<users.json>.lock` dengan metadata PID/token/waktu, retry, timeout, dan reaper guard `<users.json>.lock.reap`.
- PID yang sudah mati dianggap lock yatim; PID hidup tidak direbut walau lambat.
- Mutasi `add`, `setPassword`, `setRole`, dan `remove` memakai transaksi `_mutate()` dengan `load(true)` dan pelepasan lock di `finally`.
- File temp memakai PID + random suffix. Test konkurensi menjalankan enam proses tambah user dan dua proses yang mengubah role/password secara bersamaan.

## Fase 4 - Role dan SSE (STATE-02, STATE-03)

- [x] Sinkronkan `me.role` dari presence milik pengguna sendiri.
- [x] Jalankan `normalizePage()` dan bersihkan state admin ketika role berubah.
- [x] Tambahkan guard `this.es !== es` pada handler `state`, `presence`, `activity`, `vm-event`, dan `expired`.
- [x] Tambahkan test perubahan admin menjadi viewer dan sebaliknya.
- [x] Tambahkan test event `expired` dari EventSource lama agar tidak memutus sesi baru.

Catatan:
- Demosi admin menutup modal admin, mengosongkan seleksi/mode bulk, dan menormalkan halaman terbatas.
- Test store mencakup admin -> viewer, viewer -> admin, serta semua event dari EventSource lama.

## Fase 5 - Verifikasi

- [x] Jalankan test store/HTTP/auth dan test PowerShell virtual switch.
- [ ] Uji manual back/forward dan deep link lokal di browser.
  - Belum dijalankan; skenario yang sama sudah diotomatisasi di `test/store.test.js` dengan stub browser.
- [x] Jalankan `npm test`, `npm run lint`, dan build produksi.

Catatan verifikasi otomatis 2026-12-23:
- `npm test`: 157/157 lulus.
- `npm run lint`: lulus.
- Build Vite ke direktori sementara dan `npx astryx doctor --built <dir>`: 0 kegagalan; `dist/` tidak disentuh.

## Definisi Selesai

- [x] URL sesuai dengan halaman setelah back/forward dan deep link lokal.
- [x] Operasi switch tidak menggunakan wildcard secara tidak sengaja.
- [x] UserStore aman terhadap writer server dan CLI yang bersamaan.
- [x] Role UI dan event SSE mengikuti sesi terbaru.