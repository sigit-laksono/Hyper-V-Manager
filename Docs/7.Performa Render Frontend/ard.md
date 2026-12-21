# ARD 07 - Performa Render Frontend

- **Status:** Draft
- **Prioritas:** Sedang
- **Estimasi:** 1-2 hari
- **Dependensi:** milestone 5 (build/chunk) disarankan selesai lebih dulu

## Latar Belakang

- `web/src/store.js` adalah store tunggal; setiap `set()` memanggil semua listener dan `App.jsx`/`AppShell` memakai `useSyncExternalStore` terhadap seluruh state. Akibatnya setiap event SSE `state` (tiap poll saat CPU/memori berubah) merender ulang seluruh pohon: TopBar, StatsCards, VmToolbar, semua VmCard, ActivityPanel.
- `VmCard` tidak di-memo; semua kartu ikut rerender meski datanya sama.
- `AppShell.jsx` memiliki `setInterval` 30 detik yang menaikkan tick untuk memperbarui teks waktu relatif ("2 mnt lalu"), dan ini merender ulang seluruh AppShell, bukan hanya komponen waktu.
- `VmGrid.jsx` melakukan sort dan filter di setiap render tanpa `useMemo`; untuk ratusan VM ini cukup berat, dan tidak ada virtualisasi/paginasi.

## Tujuan

- Event state yang hanya mengubah sebagian VM tidak merender ulang seluruh kartu.
- Tick waktu relatif hanya merender ulang komponen yang membutuhkannya.
- Grid siap untuk ratusan VM tanpa lag signifikan.
- Perubahan disertai bukti pengukuran (React Profiler/render count), bukan klaim.

## Non-Tujuan

- Tidak mengganti manajemen state ke library eksternal (Redux/Zustand) kecuali terbukti perlu.
- Tidak mengubah desain visual (mengikuti `DESIGN.md`).
- Tidak mengoptimasi backend (milestone 6).

## Ruang Lingkup

**Termasuk:**
- `web/src/store.js`: selektor/notifikasi granular bila diperlukan.
- `web/src/App.jsx`, `web/src/components/AppShell.jsx`, `VmGrid.jsx`, `VmCard.jsx`, `StatsCards.jsx`, `ActivityPanel.jsx`, `TopBar.jsx`.
- Hook kecil untuk waktu relatif atau memo.
- Pembatasan/segmentasi render ActivityPanel.

**Tidak termasuk:**
- Fitur baru pencarian/sort (milestone 11).
- Perubahan tampilan kartu VM.

## Rancangan Teknis

### 1. Memo komponen dan props stabil
- Bungkus `VmCard` dengan `React.memo`. Pastikan props yang dikirim primitif/stabil; saat ini `VmCard` menerima `vm` dan `state` (objek besar). Refactor agar `VmCard` menerima `vm`, `lock`, `busy`, `isAdmin` (bukan seluruh `state`), atau gunakan `useSyncExternalStore` dengan selektor per kartu.
- Hal yang sama untuk `ActivityPanel` (props `list`) dan `StatsCards` (props host/vms/ringkasan).
- `VmToolbar` tidak perlu ikut berubah saat metrics berubah; pisahkan sumber state yang dibaca.

### 2. Store dengan selektor
- Opsi minimal: pertahankan store, tetapi tambahkan `useStoreSelector(selector, isEqual)` berbasis `useSyncExternalStore` agar komponen hanya subscribe ke potongan state yang dipakai.
- Pastikan `getSnapshot` mengembalikan referensi stabil bila hasil selektor tidak berubah (cache hasil per store version) untuk menghindari loop render.
- Alternatif: pecah state menjadi beberapa store/event (state VM, presence, activity, UI) dan komponen subscribe sesuai kebutuhan.

### 3. Tick waktu relatif terisolasi
- Pindahkan `setInterval(30 dtk)` dari `AppShell` ke komponen kecil `RelativeTime({ value })` atau ke `ActivityPanel`.
- Atau hitung waktu relatif di `ActivityPanel` dengan state `now` lokal sehingga TopBar/Grid tidak rerender.

### 4. Grid untuk banyak VM
- Memoisasi hasil sort/filter (`useMemo` dengan dependency vms, query, filter).
- Gunakan `key={vm.id || vm.name}` yang stabil (nama sudah unik di Hyper-V).
- Untuk >100 VM: tambahkan paginasi ringan atau virtualisasi grid tanpa mengubah tampilan. Minimal: render sejumlah halaman dengan kontrol halaman di toolbar (koordinasi dengan milestone 11) atau `content-visibility: auto` pada kartu sebagai langkah awal.
- Hindari membuat array baru di render tanpa perlu.

### 5. Verifikasi performa
- Gunakan React DevTools Profiler atau hitungan render sederhana untuk membuktikan:
  - perubahan activity/presence tidak merender VmGrid;
  - tick 30 dtk tidak merender kartu VM;
  - perubahan 1 VM hanya merender 1 kartu (dengan memo/selektor).
- Uji dengan data demo yang diperbanyak (mis. skrip sementara memperbanyak VM di DemoService) untuk melihat perilaku 100+ VM.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Selektor memicu infinite loop karena snapshot tidak stabil | Implementasikan cache snapshot per versi store dan equality check |
| Memo tidak efektif karena props objek baru | Kirim props primitif/stabil; verifikasi dengan Profiler |
| Virtualisasi mengubah aksesibilitas/scroll | Mulai dengan paginasi atau `content-visibility`, hindari solusi yang merusak fokus |
| Refactor store menambah bug UI | Tambahkan test komponen sederhana atau uji manual klik-uji sebelum/sesudah |

## Kriteria Penerimaan

- Dengan Profiler, event presence/activity tidak merender `VmGrid`/`VmCard`.
- Tick 30 detik tidak merender kartu VM.
- Perubahan satu VM hanya merender kartu VM tersebut.
- Grid dengan 100+ VM tetap responsif (interaksi filter/search < 100 ms di mesin uji, dicatat).
- Tidak ada regresi fungsional pada aksi VM/drawer.
