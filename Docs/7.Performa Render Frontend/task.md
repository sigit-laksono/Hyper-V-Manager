# Task 07 - Performa Render Frontend

Status: `[x]` Selesai

## Fase 1 - Baseline & isolasi tick

- [x] Pasang cara pengukuran render (React DevTools Profiler atau counter sementara).
  - Counter render sementara dipasang di komponen yang diuji, diaktifkan lewat `window.__HV_RENDER_COUNTS__`, lalu dihapus dari kode produksi setelah pengukuran. Baseline diukur dari commit `19bdb4f` di Chrome headless dengan data dan skenario yang sama.
- [x] Pindahkan `setInterval` 30 dtk dari `AppShell` ke komponen waktu relatif di `ActivityPanel`.
  - Komponen `RelativeTime` memakai satu interval bersama untuk semua entri aktivitas; interval berhenti saat tidak ada lagi `RelativeTime` yang terpasang.
- [x] Pastikan tick tidak lagi merender `TopBar`, `StatsCards`, `VmGrid`.
  - Terverifikasi: tick 30 dtk hanya merender `RelativeTime` (2 instance), tanpa render `TopBar`, `StatsCards`, `VmGrid`, atau `VmCard`.
- [x] Pindahkan `fmtRelative` yang bergantung `Date.now()` ke komponen kecil yang punya `now` lokal.
  - `fmtRelative(value, now)` menerima `now` eksplisit; `RelativeTime` menyimpan `now` lokal dan memakai `title` absolut dari `fmtDateTime`.

## Fase 2 - Memo & selektor (`web/src/store.js`, komponen)

- [x] Tambahkan hook `useStoreSelector(selector, isEqual)` di `web/src/components/useStoreState.js` (atau file baru).
  - Juga menambahkan `shallowEqual`.
- [x] Implementasikan cache snapshot per versi state agar `getSnapshot` stabil.
  - `store.version` naik pada setiap `set()`; hook menyimpan cache nilai per versi + selector dan mempertahankan referensi lama bila `isEqual` menganggap nilainya sama.
- [x] Refactor `VmCard` agar menerima props minimal (vm, lock, busy, isAdmin) dan bungkus `React.memo`.
  - Props akhir: `vm`, `lock`, `busy`, `isAdmin`, `username` (primitif tambahan untuk catatan lock).
- [x] Pastikan `VmGrid` mengirim props stabil (hindari arrow/inline object baru yang tidak perlu).
  - `VmCard` menerima `vm` hasil rekonsiliasi referensi, `lock`/`busy`, dan primitif; `key={vm.id || vm.name}`.
- [x] Bungkus `StatsCards` dan `ActivityPanel` dengan memo dan props minimal.
  - `StatsCards` menerima `summary` datar; `ActivityPanel` menerima `list` dan dibungkus wrapper yang memilih `activity`.
- [x] Pastikan `TopBar` tidak ikut rerender saat metrics VM berubah.
  - `TopBar` hanya memilih subtitle, jumlah online, tooltip pengguna, koneksi, mode demo, dan `me`; `updatedAt` juga dipisahkan ke komponen `LastUpdated` sendiri.
- [x] Tambahkan `reconcile.js` (deep equality + pertukaran referensi VM/lock) agar memo tidak jebol oleh snapshot SSE baru yang isinya sama.
- [x] `VmDrawer` dan `Modals` memakai wrapper yang hanya berlangganan state lengkap saat terbuka.

## Fase 3 - Grid untuk banyak VM (`web/src/components/VmGrid.jsx`)

- [x] Memoisasi sort dan filter dengan `useMemo`.
- [x] Gunakan key stabil (`vm.id || vm.name`).
- [x] Tambahkan paginasi ringan atau `content-visibility: auto` untuk daftar besar (koordinasikan dengan milestone 11).
  - Dipilih `content-visibility: auto` + `contain-intrinsic-size: auto 280px` pada `.vm-card`; tidak menambah kontrol paginasi agar tidak mengubah UI (dikoordinasikan dengan milestone 11).
- [x] Uji dengan 100+ VM (perbanyak sementara data demo atau skrip uji).
  - Diuji dengan 150 VM sintetis di browser headless; lihat hasil pengukuran.

## Fase 4 - Verifikasi

- [x] Profiler: event `presence`/`activity` tidak merender `VmGrid`.
  - `presence`: hanya `TopBar` ×1. `activity`: hanya `ActivityPanel` ×1 dan `RelativeTime` entri baru ×1.
- [x] Profiler: tick 30 dtk tidak merender `VmCard`.
  - Hanya `RelativeTime` ×2; `VmCard`/`VmGrid`/`TopBar`/`StatsCards` 0 render.
- [x] Profiler: update 1 VM hanya merender 1 kartu.
  - Hanya `VmGrid` ×1 dan `VmCard` ×1.
- [x] Uji manual: search, filter, buka drawer, aksi VM, logout/login tetap berjalan.
  - Semua lolos pada build produksi di Chrome headless; tidak ada exception atau warning React.
- [x] Catat hasil pengukuran sebelum/sesudah di ringkasan milestone.

## Verifikasi

- [x] Tidak ada warning React tentang `getSnapshot should be cached`.
- [x] Tidak ada regresi fungsional.
  - `npm test` lulus (46 test, 0 gagal), termasuk test unit baru untuk `reconcile.js`.
  - `npm run build` lulus; `npx astryx doctor --built dist` lulus tanpa failure.
- [x] Hasil pengukuran render terdokumentasi.

## Hasil Pengukuran

**Lingkungan:** Windows, Node 26.13.1, Chrome `--headless=new` (build produksi Vite, React 19), server demo di `127.0.0.1` dengan 7 VM untuk skenario kecil dan 150 VM sintetis untuk skenario grid besar. Skenario dan waktu pengukuran sama untuk baseline (commit `19bdb4f`) dan sesudah perubahan. Waktu diukur di browser dengan `performance.now()` hingga dua `requestAnimationFrame` setelah aksi; counter render dihitung per komponen.

### Jumlah render per komponen

| Skenario | Sebelum (baseline) | Sesudah (Task 07) |
| --- | --- | --- |
| Event `presence` (7 VM) | `App`, `AppShell`, `TopBar`, `Banners`, `StatsCards`, `VmToolbar`, `VmGrid`, `VmCard` ×7, `ActivityPanel` | `TopBar` ×1 |
| Event `activity` (7 VM) | `App`, `AppShell`, `TopBar`, `Banners`, `StatsCards`, `VmToolbar`, `VmGrid`, `VmCard` ×7, `ActivityPanel` | `ActivityPanel` ×1, `RelativeTime` entri baru ×1 |
| Tick waktu relatif 30 dtk | `AppShell`, `TopBar`, `Banners`, `StatsCards`, `VmToolbar`, `VmGrid`, `VmCard` ×7, `ActivityPanel` | `RelativeTime` ×2 |
| Update metrik 1 VM | `App`, `AppShell`, `TopBar`, `Banners`, `StatsCards`, `VmToolbar`, `VmGrid`, `VmCard` ×7, `ActivityPanel` | `VmGrid` ×1, `VmCard` ×1 |
| Inject 150 VM | `App`, `AppShell`, `TopBar`, `Banners`, `StatsCards`, `VmToolbar`, `VmGrid`, `VmCard` ×150, `ActivityPanel` | `StatsCards` ×1, `VmGrid` ×1, `VmCard` ×150 |
| Cari `VM-05` (150 VM → 10 kartu) | Semua komponen induk ×1 + `VmCard` ×10 | `VmToolbar` ×1, `VmGrid` ×1 (`VmCard` ×0 karena kartu yang bertahan memakai referensi yang sama) |
| Filter `running` (150 VM → 38 kartu) | Semua komponen induk ×1 + `VmCard` ×38 | `VmToolbar` ×1, `VmGrid` ×1 (`VmCard` ×0) |

### Waktu interaksi grid 150 VM

| Aksi | Sebelum | Sesudah |
| --- | --- | --- |
| Inject snapshot 150 VM | 214,9 ms | 126,3 ms |
| Cari `VM-05` | 31,8 ms | 20,8 ms |
| Filter `running` | 50,1 ms | 33,5 ms |

Kedua interaksi search/filter berada di bawah target 100 ms. `VmGrid` tetap merender saat query/filter berubah (memang diperlukan), tetapi `VmCard` yang sudah ada tidak ikut dirender ulang karena `React.memo` + props stabil.

### Uji fungsional manual

- Buka drawer VM: lolos (drawer muncul dengan detail, lalu tertutup kembali).
- Search `Backend`: lolos (jumlah kartu menyusut sesuai hasil).
- Filter `running`: lolos (jumlah kartu sama dengan jumlah VM Running/Starting/Resuming).
- Aksi VM `start` pada VM Off: lolos (status berubah menjadi Running).
- Logout lalu login lagi: lolos (layar login muncul, sesi baru memuat 7 VM).
- Konsol browser: tidak ada warning `getSnapshot should be cached`, tidak ada exception; hanya respons 401 yang memang diharapkan dari `/api/me` sebelum login.

## Definisi Selesai

- Render frontend granular dan terukur.
- Grid siap untuk ratusan VM.
- Tidak ada regresi UI/fungsional.
