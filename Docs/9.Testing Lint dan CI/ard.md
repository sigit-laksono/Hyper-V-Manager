# ARD 09 - Testing Lint dan CI

- **Status:** Draft
- **Prioritas:** Tinggi
- **Estimasi:** 1-2 hari
- **Dependensi:** tidak ada (disarankan dikerjakan lebih awal untuk mendukung milestone lain)

## Latar Belakang

Project belum memiliki:
- test otomatis (tidak ada file `*.test.*`/`*.spec.*`, `package.json` tidak punya script `test`),
- linter/formatter (tidak ada konfigurasi ESLint/Prettier),
- type checking (JavaScript murni tanpa `checkJs`/JSDoc),
- CI (tidak ada folder `.github`).

Padahal bagian kritis seperti `validateCreateSpec`, `UserStore`/`SessionStore`, `AuditLog`, lock per-VM di `Manager`, dan handler HTTP di `src/app.js` mudah diuji tanpa Hyper-V karena `DemoService` sudah tersedia. Tanpa test, perubahan pada milestone 1-15 berisiko menimbulkan regresi.

## Tujuan

- Test unit untuk modul inti backend.
- Test integrasi HTTP memakai `DemoService` (tanpa PowerShell/Hyper-V).
- Linter berjalan konsisten untuk backend dan frontend.
- CI menjalankan test, lint, dan build pada setiap push/PR.
- Struktur kode memungkinkan test berjalan tanpa menyentuh `data/` produksi.

## Non-Tujuan

- Tidak menulis test E2E browser (bisa ditambahkan terpisah bila perlu).
- Tidak mewajibkan migrasi ke TypeScript (opsional jangka panjang).
- Tidak menguji perilaku Hyper-V nyata di CI (Windows runner tanpa Hyper-V).

## Ruang Lingkup

**Termasuk:**
- `test/` (atau `tests/`): unit + integration test memakai `node:test` dan `node:assert/strict`.
- `package.json`: script `test`, `test:watch`, `lint`, `lint:fix`, mungkin `check`.
- `eslint.config.js` (flat config) untuk `src/`, `web/src/`, `test/`, `server.js`, `cli.js`.
- `.github/workflows/ci.yml`.
- Penyesuaian kecil `src/config.js`/`createRequestHandler` agar path data/log bisa diinjeksi untuk test.
- Dokumentasi di `README.md`.

**Tidak termasuk:**
- Perbaikan bug yang ditemukan test (dibuat task terpisah di milestone terkait).
- Pengukuran coverage threshold ketat (boleh laporan coverage opsional).

## Rancangan Teknis

### 1. Test runner bawaan Node
- Gunakan `node --test` (Node >=20, project mensyaratkan >=20; environment saat ini Node 26).
- Struktur:
  - `test/auth.test.js`: hash/verify password, validasi username/password, UserStore add/role/remove, admin terakhir, SessionStore TTL/destroy.
  - `test/audit.test.js`: add/list, ring buffer, load, nextId, rotasi (setelah milestone 3).
  - `test/config.test.js`: default, override, clamp.
  - `test/manager.test.js`: `validateCreateSpec` (batas dan kombinasi), lock per-VM (aksi kedua 409), ALLOWED_STATES, alur sukses/gagal dengan service palsu.
  - `test/hyperv.test.js`: normalizeSnapshot/normalizeDetails, Agent parsing (setelah milestone 1).
  - `test/http.test.js`: integration dengan `createRequestHandler` + `DemoService` + server di port 0: login, CSRF wajib, viewer 403 pada aksi admin, GET `/api/state`, SSE event awal, static headers/CSP, logout, rate limit.
- Gunakan `mkdtemp` untuk `users.json`, `audit.log`, dan konfigurasi agar tidak menyentuh `data/`.
- Untuk modul yang saat ini memakai path global (`DATA_DIR`, `USERS_FILE`, `AUDIT_FILE`), tambahkan opsi injeksi path atau env override (mis. `HV_DATA_DIR`) dan pastikan aman.
- `DemoService` punya state acak/berbasis waktu; test yang membutuhkannya harus menentukan asersi yang stabil (mis. tidak bergantung nilai CPU persis).

### 2. Linter
- ESLint flat config untuk ESM (`type: module`).
- Aturan yang realistis: no-unused-vars, no-undef via globals Node/browser, eqeqeq, prefer-const, no-var, no-console di `web/src` (kecuali store toast fallback), aturan React hooks untuk `web/src` (eslint-plugin-react-hooks), JSX parsing.
- Pastikan tidak memicu ribuan error dari `dist/` (ignore `dist/`, `node_modules/`, `anti-slop/`, `Docs/`).
- Opsional Prettier untuk konsistensi format.

### 3. CI
- `.github/workflows/ci.yml`: trigger push & pull_request, `actions/checkout`, `actions/setup-node` dengan Node 22/24, `npm ci`, `npm run lint`, `npm test`, `npm run build`.
- Jalankan di `ubuntu-latest` (server Hyper-V tidak dibutuhkan untuk unit/integration demo). Windows runner opsional untuk memastikan path/test kompatibel Windows.
- Simpan artefak build bila perlu.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Test menyentuh data/users.json asli | Injeksi path + mkdtemp; jangan pernah memakai path default di test |
| Test flaky karena waktu/acak di DemoService | Gunakan asersi longgar/struktural atau fake timers/seed |
| Lint error menumpuk di kode lama | Mulai dari aturan inti, perbaiki error bertahap, jangan langsung banyak aturan hanya-gaya |
| CI gagal karena `astryx doctor` butuh CLI global | Jalankan lewat `npx astryx ...` (sudah devDependency) atau pisahkan langkah opsional |
| npm ci berbeda dari lock di Windows | Uji workflow di fork/PR sebelum diwajibkan |

## Kriteria Penerimaan

- `npm test` menjalankan seluruh test dan lulus tanpa Hyper-V/PowerShell.
- `npm run lint` lulus (0 error).
- CI berjalan pada push/PR dan menjalankan lint, test, build.
- Test tidak membuat/mengubah file di `data/` milik pengembangan.
- README menjelaskan cara menjalankan test dan lint.
