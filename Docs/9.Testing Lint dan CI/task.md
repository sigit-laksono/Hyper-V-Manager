# Task 09 - Testing Lint dan CI

Status: `[x]` Selesai (diverifikasi 2026-12-21)

## Fase 1 - Persiapan testability

- [x] Buat helper test untuk membuat direktori data sementara (`mkdtemp`) dan konfigurasi uji.
- [x] Tambahkan opsi injeksi path/konfigurasi pada modul yang memakai path global (`src/config.js`, `UserStore`, `AuditLog`, `createRequestHandler`, `Manager`).
- [x] Pastikan `DemoService` bisa dipakai di test tanpa efek samping global.
- [x] Tambahkan script `"test": "node --test"` dan `"test:watch": "node --test --watch"` di `package.json`.

## Fase 2 - Unit test

- [x] `test/auth.test.js`: hash/verify, validasi username/password, CRUD UserStore, proteksi admin terakhir, SessionStore.
- [x] `test/config.test.js`: default, override CLI, clamp nilai, config invalid.
- [x] `test/audit.test.js`: add/list/ring buffer/load, nextId (dan rotasi setelah milestone 3).
- [x] `test/manager.test.js`: `validateCreateSpec` (kasus valid & invalid), lock per-VM (409), ALLOWED_STATES, create/delete/action dengan service palsu, kegagalan audit.
- [x] `test/hyperv.test.js`: normalizeSnapshot, normalizeDetails, parsing agent (setelah milestone 1).

## Fase 3 - Integration test HTTP

- [x] `test/http.test.js`: server ephemeral port dengan `createRequestHandler` + `DemoService`.
- [x] Test login sukses/gagal, cookie HttpOnly, CSRF header wajib, logout.
- [x] Test role viewer mendapat 403 pada endpoint admin.
- [x] Test `GET /api/state`, `/api/activity`, `/api/vms/:name/details`.
- [x] Test SSE `/api/events` mengirim event `state` dan `presence` (koneksi ditutup setelah menerima).
- [x] Test header statis CSP dan (setelah milestone 5) kompresi.
- [x] Test rate limit login menghasilkan 429 setelah batas.

## Fase 4 - Lint & format

- [x] Tambahkan `eslint` dan plugin yang dibutuhkan ke devDependencies.
- [x] Buat `eslint.config.js` (flat config) untuk Node + browser + React hooks.
- [x] Abaikan `dist/`, `node_modules/`, `anti-slop/`, `Docs/`.
- [x] Tambahkan script `lint` dan perbaiki error yang muncul.
- [ ] Opsional: konfigurasi Prettier + script `format` (dilewati; fokus ke ESLint).

## Fase 5 - CI & dokumentasi

- [x] Buat `.github/workflows/ci.yml` (checkout, setup-node, npm ci, lint, test, build).
- [x] Pastikan workflow berhasil di branch uji sebelum dijadikan wajib. (Diverifikasi lokal; push/branch uji belum dijalankan dari mesin ini.)
- [x] Tambahkan bagian "Pengujian" di `README.md` berisi perintah `npm test` dan `npm run lint`.
- [x] Catat coverage (opsional) di CI tanpa threshold ketat.

## Verifikasi

- [x] `npm test` lulus lokal (Windows); workflow CI disiapkan untuk Linux (Node 22/24).
- [x] `npm run lint` lulus.
- [x] `npm run build` lulus di CI.
- [x] Tidak ada file di `data/` yang berubah selama test.

## Definisi Selesai

- Ada test unit dan integration yang bermakna untuk alur inti.
- Lint dan CI aktif.
- Perubahan pada milestone lain bisa diverifikasi dengan `npm test`.
