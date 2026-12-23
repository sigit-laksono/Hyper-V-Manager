# Task 91 - Hardening Konfigurasi dan WinRM Multi-Host (hold)

Status: `[hold]` Ditunda. Jangan kerjakan sebelum multi-host/WinRM diprioritaskan kembali.

## Fase 1 - Konfigurasi host (HARDEN-01)

- [ ] Bedakan properti `hosts` yang tidak ada dari properti yang tipenya salah.
- [ ] Tolak `hosts` non-array; pertahankan fallback lokal untuk config lama dan `hosts: []` sesuai keputusan dokumentasi.
- [ ] Wajibkan `type` pada entri host eksplisit dan tolak type tidak dikenal.
- [ ] Tolak `defaultHostId` yang tidak terdaftar saat startup.
- [ ] Tambahkan test untuk config legacy, config salah, host tanpa type, dan defaultHostId invalid.
- [ ] Perbarui `config.example.json` dan README bila kontrak konfigurasi berubah.

## Fase 2 - Kredensial WinRM (HARDEN-02)

- [ ] Perbaiki urutan pemilihan `passwordEnv`, `password`, dan fallback global.
- [ ] Gagalkan konfigurasi ketika sumber kredensial eksplisit kosong dan tidak ada alternatif.
- [ ] Pastikan pesan error tidak memuat password, secure string, atau connection payload.
- [ ] Tambahkan test untuk setiap kombinasi sumber kredensial tanpa melakukan koneksi WinRM nyata.

## Fase 3 - Verifikasi

- [ ] Jalankan test konfigurasi dan kredensial.
- [ ] Uji startup dengan konfigurasi host yang sengaja dibuat salah.
- [ ] Jalankan `npm test`, `npm run lint`, dan build produksi.

## Definisi Selesai

- [ ] Konfigurasi host yang ambigu menghentikan startup, bukan memilih host lokal/default lain.
- [ ] Kredensial WinRM tidak lagi jatuh ke environment global ketika sumber eksplisit gagal.
- [ ] Tidak ada password atau secure string yang muncul di error/log.