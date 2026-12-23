# ARD 18 - Hardening dan Verifikasi Pra-Fitur

- **Status:** Implemented 2026-12-23 — scope single-host; verifikasi otomatis lulus. Commit artefak `dist/` dan verifikasi manual browser/host Hyper-V uji menunggu lingkungan sekali pakai.
- **Prioritas:** Sedang
- **Estimasi:** 1-2 hari
- **Dependensi:** hasil audit 2026-12-23; test regresi ARD 16 dan 17 menjadi bagian dari fondasi verifikasi

## Latar Belakang

Setelah risiko kehilangan data dan salah target lokal ditangani, masih ada beberapa celah konsumsi resource, build, dan pengujian yang membuat proyek sulit dianggap siap untuk fitur baru:

- Username login yang sangat panjang dapat menjadi key rate limit berukuran besar.
- `build:check` tidak melihat file `dist` yang untracked.
- Store/React dan perilaku script PowerShell belum memiliki cakupan test yang memadai.
- Deklarasi versi Node belum selaras dengan Vite 8.

Temuan konfigurasi multi-host dan kredensial WinRM, yaitu `HARDEN-01` dan `HARDEN-02`, dipindahkan ke milestone 91 dan ditunda (hold) sampai host remote/WinRM diprioritaskan kembali.

## Tujuan

- Resource rate limit tidak tumbuh berdasarkan panjang input yang tidak valid.
- Artefak build yang direferensikan aplikasi dipastikan lengkap dan sinkron.
- Risiko utama dari ARD 16 dan 17 memiliki test regresi yang dapat diulang.
- Versi runtime dan build terdokumentasi konsisten.

## Non-Tujuan

- Tidak menambah fitur baru Hyper-V.
- Tidak memindahkan CI ke runner self-hosted Windows secara wajib untuk semua perubahan.
- Tidak menjalankan operasi VM destruktif pada runner CI publik.
- Tidak mencakup hardening konfigurasi host dan WinRM yang berada di milestone 91 (hold).

## Ruang Lingkup

- Rate limit: `src/app.js`.
- Build/CI: `package.json`, script pemeriksaan `dist`, `.github/workflows/ci.yml`.
- Test: `test/`, test PowerShell/Pester, dan prosedur verifikasi host nyata.
- Versi Node: `package.json`, `server.js`, `start.ps1`, README, dan CI.

## Temuan yang Dicatat

### HARDEN-03 - Key rate limit username tidak dibatasi panjangnya

**Lokasi:** `src/app.js`.

Username dipakai sebagai key `loginUserFails` sebelum diperiksa terhadap format 2-32 karakter. Satu body dapat membawa username mendekati batas body 256 KB; Map dibatasi 1000 entri, tetapi ukuran key tidak dibatasi.

### BUILD-01 - build:check mengabaikan file untracked

**Lokasi:** `package.json` dan `.github/workflows/ci.yml`.

`git diff --exit-code -- dist` tidak memeriksa `??`. Saat audit, beberapa aset baru `dist` masih untracked. Deployment tanpa build dapat kehilangan aset yang direferensikan `index.html`, sementara CI tetap hijau karena build lokal CI membuatnya.

### TEST-01 - Store dan perilaku React belum diuji

Test frontend saat ini hanya mencakup fungsi murni seperti navigasi, URL state, dan reconcile. `store.js`, `AppShell`, `VmDetailPage`, dan `Modals` tidak diimpor test.

### TEST-02 - Script PowerShell belum diverifikasi otomatis

CI berjalan di Ubuntu dan tidak mengeksekusi `agent.ps1`, `ops.ps1`, atau `winrm.ps1`. Sintaks dapat diperiksa di Windows, tetapi perilaku cmdlet Hyper-V dan operasi destruktif membutuhkan host pengujian.

### BUILD-02 - Engines Node tidak sesuai Vite 8

Proyek mendeklarasikan Node `>=20.0.0`, sedangkan Vite 8 membutuhkan `^20.19.0 || >=22.12.0`.

## Rancangan Teknis

### 1. Rate limit dengan key terbatas

- Limiter IP tetap memproses semua kegagalan login.
- Limiter username hanya menyimpan username yang memenuhi format yang mungkin valid, maksimal 32 karakter.
- Username tidak valid tetap mendapat respons generik dan tidak masuk Map username.

### 2. Pemeriksaan dist lengkap

- Buat pemeriksaan berbasis Node agar berjalan di Windows dan Linux.
- Setelah build, gagalkan bila `git status --porcelain -- dist` menghasilkan perubahan tracked maupun untracked.
- Pastikan seluruh aset baru yang direferensikan `dist/index.html` tercatat dalam commit ketika perubahan frontend disimpan.

### 3. Lapisan test

- Tambahkan `test/store.test.js` dengan stub `window`, `fetch`, dan `EventSource`.
- Tambahkan test untuk role, SSE lama, dan navigasi URL/deep link lokal dari ARD 17.
- Tambahkan pemeriksaan sintaks PowerShell di job Windows.
- Tambahkan Pester untuk fungsi PowerShell yang dapat diuji dengan mock cmdlet.
- Dokumentasikan suite manual/self-hosted untuk skenario Hyper-V nyata; jangan jalankan operasi destruktif di CI publik.

### 4. Versi Node

- Selaraskan `engines` dengan kebutuhan Vite 8.
- Selaraskan pemeriksaan versi di `server.js`, `start.ps1`, README, dan matriks CI.

## Baseline Audit 2026-12-23

- `npm test`: 126 test lulus.
- `npm run lint`: lulus.
- Build Vite ke direktori sementara: lulus; `astryx doctor --built` tidak menemukan kegagalan.
- Parser PowerShell: `agent.ps1`, `ops.ps1`, `winrm.ps1`, dan `start.ps1` lolos sintaks.
- Operasi destruktif terhadap Hyper-V nyata tidak dijalankan selama audit.
- Working tree memiliki perubahan frontend yang belum di-commit dan beberapa aset `dist` untracked.
- Setelah implementasi milestone 16, `npm test` memiliki 139 test yang lulus, termasuk test mock PowerShell untuk operasi destruktif.

## Hasil Implementasi dan Verifikasi

- `src/app.js` hanya membuat key limiter username untuk username yang lolos `validateUsername` (2–32 karakter, karakter yang diizinkan). Kegagalan tetap dicatat pada limiter IP dan audit dipotong 64 karakter.
- `scripts/check-dist.mjs` memakai `git status --porcelain -- dist`; perubahan tracked dan untracked menggagalkan check. Test otomatis memakai repo Git sementara sehingga tidak menyentuh aset user.
- Test store dari milestone 17 menjadi bagian suite; CI Windows menambahkan parser PowerShell dan Pester dengan mock cmdlet, tanpa operasi VM destruktif.
- `src/node-version.js`, `server.js`, `start.ps1`, `package.json`, README, dan CI memakai rentang `^20.19.0 || >=22.12.0`.
- Verifikasi 2026-12-23: 165 test Node lulus, lint lulus, 5 Pester lulus, build produksi lulus, Astryx doctor 0 kegagalan. Build check juga lolos pada repo sementara setelah aset hasil build di-commit.
- `dist/` workspace masih memuat perubahan user dan belum sinkron dengan build terbaru. Karena commit tidak diminta, aset tersebut sengaja tidak ditimpa atau di-stage. Build check akan tetap merah sampai user menjalankan build dan menyertakan seluruh perubahan `dist/` dalam commit.

## Kriteria Penerimaan

- Username tidak valid/panjang tidak menambah ukuran Map rate limit secara berarti.
- `build:check` gagal bila ada aset `dist` untracked.
- Test store mencakup role, EventSource lama, dan navigasi URL/deep link lokal.
- CI memiliki pemeriksaan sintaks/test PowerShell yang sesuai tanpa operasi destruktif.
- Versi Node di package, script start, README, dan CI konsisten.
- `npm test`, `npm run lint`, dan build produksi lulus.