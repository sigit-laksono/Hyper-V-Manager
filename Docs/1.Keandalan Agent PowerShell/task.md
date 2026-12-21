# Task 01 - Keandalan Agent PowerShell

Status: `[x]` Selesai

## Fase 1 - Refactor Agent (`src/hyperv.js`)

- [x] Petakan semua pemanggilan `agent.request` (command baca vs tulis) dan timeout masing-masing.
- [x] Tambahkan struktur antrean request dengan status `queued` / `running` dan batas panjang antrean.
- [x] Pindahkan mulai hitung timeout ke saat request dikirim ke proses PowerShell.
- [x] Tambahkan error code pada `Error` (`AGENT_TIMEOUT`, `AGENT_BUSY`, `AGENT_EXITED`, `INDETERMINATE`) agar bisa dibedakan.
- [x] Untuk command baca yang timeout: jangan panggil `kill()`; tandai request gagal dan abaikan respons terlambat berdasarkan `id`.
- [x] Untuk command tulis yang timeout: tandai `INDETERMINATE`, jangan restart agent selama operasi tulis berjalan.
- [x] Tambahkan backoff spawn ulang saat agent gagal start berulang.
- [x] Pastikan `dispose()` tetap membersihkan timer dan proses.

## Fase 2 - Integrasi Manager & API (`src/manager.js`, `src/app.js`)

- [x] Di `_executeLocked`, tangani error `INDETERMINATE` sebagai kegagalan dengan pesan verifikasi status, tetap audit, lalu paksa `refresh()`.
- [x] Pastikan `refresh()` menunggu poll yang sedang berjalan tanpa menumpuk dua snapshot.
- [x] Tambahkan field error opsional di payload JSON (`code`, `indeterminate`) untuk dikonsumsi UI.
- [x] Petakan `AGENT_BUSY` ke HTTP 503 di handler error.

## Fase 3 - Test & Verifikasi

- [x] Tambahkan test unit dengan child process palsu yang tidak merespons untuk mensimulasikan timeout.
- [x] Test: snapshot timeout tidak menolak action yang sedang berjalan.
- [x] Test: request antre tidak kehilangan jatah timeout karena menunggu.
- [x] Test: setelah proses palsu exit, request berikutnya spawn ulang dan sukses.
- [x] Uji manual mode demo dan (bila tersedia) host Hyper-V: jalankan aksi sambil memicu poll. (Mode demo diuji; host Hyper-V nyata diuji ulang 2026-12-21: SSE aktif saat aksi start/pause/resume/save/turnoff/checkpoint/create/delete VM berjalan tanpa regresi, serta restart VM `test`.)

## Verifikasi

- [x] `npm test` lulus.
- [x] Tidak ada regresi pada alur start/shutdown/checkpoint/create VM.
- [x] Log server tidak menampilkan unhandled rejection saat timeout.

## Definisi Selesai

- Timeout satu request tidak lagi menggagalkan aksi tulis lain.
- Status timeout aksi tulis jelas dan tercatat di audit.
- Agent pulih otomatis setelah exit.
