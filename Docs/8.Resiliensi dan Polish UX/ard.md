# ARD 08 - Resiliensi dan Polish UX

- **Status:** Draft
- **Prioritas:** Sedang
- **Estimasi:** 1-2 hari
- **Dependensi:** tidak ada (sebagian kecil bersinggungan dengan milestone 7)

## Latar Belakang

Temuan pada frontend (`web/src/`) yang memengaruhi keandalan dan kenyamanan:

1. **Fetch tanpa timeout** (`web/src/api.js`): `fetch` tidak memakai `AbortController`. Jika jaringan putus di tengah request, state `pending` bisa bertahan lama dan spinner tidak berhenti.
2. **Tidak ada ErrorBoundary**: error render di React membuat seluruh layar blank tanpa jalan pulih.
3. **Lazy loading tanpa fallback**: `AppShell.jsx` memakai `<Suspense fallback={null}>` untuk `VmDrawer` dan `Modals`; saat chunk dimuat, pengguna tidak mendapat umpan balik.
4. **Reconnect SSE statis**: `scheduleReconnect` di `store.js` mencoba tiap 3 dtk tanpa backoff/jitter.
5. **Aksi Save tanpa konfirmasi** padahal `Save-VM` menghentikan VM yang sedang berjalan (menyimpan state lalu VM tidak Running). Daftar aksi konfirmasi di-hardcode di `store.js`, sementara `CONFIRM_ACTIONS` di `constants.js` tidak dipakai.
6. **Dialog Buat VM**: `memoryMinMB`/`memoryMaxMB` tidak menyesuaikan bila `memoryMB` diubah setelah dynamic memory diaktifkan, sehingga bisa muncul error validasi server yang bisa dicegah di UI.
7. **Aksesibilitas TopBar**: tooltip daftar pengguna online membungkus `HStack` non-interaktif sehingga pengguna keyboard tidak bisa mengakses daftar tersebut.
8. **Konsistensi label**: beberapa label aksi/status masih Inggris (`Running`, `Shutdown`, `Save`, `Turn Off`) sementara `DESIGN.md` menekankan label Indonesia yang jelas.
9. **Dead code kecil**: re-export `RotateCcw` di `constants.js`, prop `vmName` di `BusyNote` tidak dipakai.

## Tujuan

- Request frontend tidak menggantung tanpa batas dan error bisa dipulihkan.
- Pengguna mendapat umpan balik saat memuat chunk lazy.
- Reconnect lebih tahan terhadap server restart massal.
- Aksi berisiko (termasuk Save) dikonfirmasi secara konsisten.
- Form Buat VM mencegah error validasi yang jelas-jelas bisa diketahui.
- Aksesibilitas keyboard untuk informasi pengguna online.
- Label UI konsisten dan dead code dihapus.

## Non-Tujuan

- Tidak menambah routing/deep link (milestone 11).
- Tidak menambah fitur besar (edit VM, user management).
- Tidak mengubah tema/warna.

## Ruang Lingkup

**Termasuk:**
- `web/src/api.js`: timeout `AbortController`.
- `web/src/App.jsx`: ErrorBoundary.
- `web/src/components/AppShell.jsx`: fallback Suspense.
- `web/src/store.js`: backoff reconnect, daftar konfirmasi memakai konstanta, penanganan error timeout.
- `web/src/components/Modals.jsx`: auto-clamp memory dynamic, label.
- `web/src/components/TopBar.jsx`: popover/button pengguna online.
- `web/src/constants.js`, `VmCard.jsx`, `VmDrawer.jsx`, `DESIGN.md`: konsistensi label & pembersihan.

**Tidak termasuk:**
- Refactor performa render (milestone 7).
- Perubahan istilah di backend (pesan error server tetap).

## Rancangan Teknis

### 1. Timeout request & pembatalan
- Di `api.js`, buat `AbortController` dengan timeout default (mis. 15 dtk untuk request biasa, 30 dtk untuk operasi cepat) dan opsi `timeoutMs` untuk operasi panjang. Saat abort, lempar `ApiError('Waktu permintaan habis...', 0)`.
- Operasi VM panjang di server (restart s/d 120 dtk, checkpoint s/d 300 dtk) memerlukan timeout lebih besar dari sisi fetch (mis. `runVmAction` 150 dtk, checkpoint/create/delete VM 320 dtk) atau mekanisme background job. Minimal: bedakan timeout per jenis request.
- Saat modal/drawer ditutup, jika perlu batalkan request detail (`AbortSignal` dari store) agar hasil lama tidak menimpa state.

### 2. ErrorBoundary
- Buat komponen `ErrorBoundary` (class component) di `App.jsx` atau file terpisah yang menampilkan Card dengan pesan, tombol "Muat Ulang", dan detail error ringkas.
- Bungkus seluruh view; pertimbangkan boundary terpisah untuk drawer/modal agar error satu panel tidak mematikan seluruh app.

### 3. Suspense fallback
- Ganti `fallback={null}` dengan fallback visual kecil (mis. overlay dengan `Spinner` atau skeleton) saat `drawerVm`/`modal` aktif; boleh `null` hanya bila tidak ada yang dibuka, atau gunakan spinner halus.

### 4. Backoff reconnect
- Ganti delay tetap 3 dtk dengan exponential backoff (mis. 1, 2, 4, 8, maks 30 dtk) + jitter acak.
- Reset backoff saat `onopen`.
- Tetap periksa `/api/me` untuk membedakan 401 (sesi habis -> login) dan error jaringan.

### 5. Konfirmasi aksi konsisten
- Gunakan `CONFIRM_ACTIONS` dari `constants.js` di `askAction` (hilangkan hardcode).
- Tambahkan `save` ke daftar konfirmasi dengan teks yang menjelaskan VM akan dihentikan dan state disimpan.
- Pastikan `confirmInfoFor` di `Modals.jsx` punya teks untuk `save`.

### 6. Validasi dynamic memory di form
- Saat `memoryMB` berubah dan `dynamicMemory` aktif, clamp otomatis `memoryMaxMB >= memoryMB` dan `memoryMinMB <= memoryMB`, atau tampilkan error inline sebelum submit.
- Tampilkan pesan validasi klien yang sama dengan batas server.

### 7. Aksesibilitas pengguna online
- Ganti pembungkus tooltip dengan tombol native (`IconButton`/`Button`) yang membuka popover/daftar pengguna online, atau pastikan elemen bisa difokuskan (`tabIndex=0` dengan label) sehingga daftar bisa diakses keyboard dan pembaca layar.
- Jangan mengandalkan tooltip hover saja.

### 8. Konsistensi label & dead code
- Putuskan peta label (mis. `Running -> Berjalan`, `Saved -> Tersimpan`, `Paused -> Dijeda`, aksi tetap istilah Hyper-V yang dikenal seperti `Start`, `Shutdown` boleh dipertahankan tetapi konsisten di kartu, filter, drawer).
- Perbarui `DESIGN.md` bila aturan label diperjelas.
- Hapus re-export `RotateCcw` di `constants.js` (impor langsung di `VmDrawer.jsx` sudah ada) dan prop `vmName` yang tidak dipakai di `BusyNote`.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Timeout fetch terlalu pendek memutus operasi legal | Bedakan timeout per jenis operasi; sesuaikan dengan timeout server |
| ErrorBoundary menyembunyikan bug saat development | Tampilkan pesan error di console dan mode development |
| Perubahan label membingungkan pengguna lama | Pertahankan istilah Hyper-V di aksi, ubah hanya status yang tidak konsisten; catat di DESIGN.md |
| Popover pengguna online menambah kompleksitas | Cukup daftar sederhana dengan focus management standar Astryx |

## Kriteria Penerimaan

- Fetch yang tidak direspons dalam batas waktu menolak dengan pesan jelas dan state `pending` bersih kembali.
- Error saat render menampilkan layar fallback dengan tombol muat ulang.
- Saat chunk lazy dimuat, ada indikator loading.
- Reconnect memakai backoff bertambah dan reset setelah sukses.
- Aksi Save memunculkan konfirmasi.
- Dynamic memory tidak bisa submit nilai tidak valid tanpa peringatan di form.
- Daftar pengguna online bisa diakses dengan keyboard.
- Tidak ada dead code yang disebut di atas.
