# ARD 91 - Hardening Konfigurasi dan WinRM Multi-Host (hold)

- **Status:** Ditunda (hold) — jangan dikerjakan sebelum multi-host diprioritaskan kembali
- **Prioritas:** Ditunda (sebelumnya bagian dari ARD 18)
- **Estimasi:** 0,5-1 hari saat diaktifkan
- **Dependensi:** hasil audit 2026-12-23; bagian lokal ARD 18; keputusan produk untuk memakai host remote/WinRM
- **Asal:** HARDEN-01 dan HARDEN-02 dari ARD 18

## Latar Belakang

Dua temuan audit berkaitan dengan konfigurasi multi-host dan kredensial host remote:

- Konfigurasi host yang salah dapat jatuh ke host lokal tanpa error.
- Fallback kredensial WinRM dapat memakai environment variable global yang tidak sesuai maksud konfigurasi.

Selama aplikasi hanya memakai satu host lokal, dampak dan kebutuhan verifikasinya berbeda. Hardening rate limit, build, test, dan versi Node tetap berada di milestone 18.

## Kondisi Aktivasi

Aktifkan milestone ini ketika:

- Host remote/WinRM akan dipakai secara operasional.
- Milestone 18 bagian lokal sudah selesai.
- Tersedia host WinRM uji dan konfigurasi yang sengaja dibuat salah untuk menguji fail-fast tanpa memakai kredensial produksi.

## Tujuan

- Konfigurasi host dan kredensial gagal cepat ketika maksud operator tidak jelas.
- Operasi tidak pernah diam-diam berpindah ke host lokal atau kredensial global.
- Pesan error dapat ditindaklanjuti tanpa membocorkan password.

## Non-Tujuan

- Tidak menambah tipe host atau mekanisme autentikasi baru.
- Tidak menjalankan koneksi WinRM nyata di CI publik.
- Tidak mengubah hardening single-host yang berada di milestone 18.

## Ruang Lingkup

- Konfigurasi: `src/config.js`, `config.example.json`, dan README.
- WinRM: `scripts/winrm.ps1`.
- Test: konfigurasi dan pemilihan kredensial tanpa koneksi WinRM nyata.

## Temuan yang Dicatat

### HARDEN-01 - Konfigurasi host jatuh ke lokal secara diam-diam

**Lokasi:** `src/config.js`.

`hosts` yang bukan array menghasilkan satu host lokal. Entri eksplisit tanpa `type` dianggap lokal. `defaultHostId` yang tidak dikenal diganti host pertama.

**Dampak:** operator dapat mengira operasi diarahkan ke host remote, padahal memakai host lokal/default.

### HARDEN-02 - Fallback kredensial WinRM ambigu

**Lokasi:** `scripts/winrm.ps1`.

Jika `passwordEnv` diisi tetapi environment variable kosong, `password` dari config tidak dipakai karena berada di `elseif`. Kode kemudian dapat memakai `HV_WINRM_PASSWORD` global.

**Dampak:** operasi dapat memakai kredensial yang tidak dimaksudkan oleh konfigurasi host.

## Rancangan Teknis

### 1. Validasi konfigurasi host yang eksplisit

- `hosts` yang tidak ada tetap memakai fallback legacy satu host `local`.
- `hosts: []` dapat tetap memakai fallback lokal sesuai dokumentasi.
- Jika properti `hosts` ada tetapi bukan array, hentikan startup dengan error konfigurasi.
- Entri host eksplisit wajib memiliki `type: local|winrm`; jangan menebak remote menjadi lokal.
- `defaultHostId` yang tidak ada dalam registry menghentikan startup, bukan diam-diam memilih host pertama.
- Pesan error menyebut field yang salah dan pilihan perbaikan, tanpa memuat kredensial.

### 2. Kredensial WinRM fail-fast

- Jika `passwordEnv` terisi dan nilainya non-kosong, gunakan nilai tersebut.
- Jika environment variable kosong, gunakan `password` config bila tersedia.
- Jika sumber kredensial eksplisit tidak menghasilkan password, hentikan dengan error konfigurasi yang jelas.
- `HV_WINRM_PASSWORD` global hanya dipakai jika tidak ada sumber kredensial eksplisit pada host.
- Jangan pernah masukkan nilai password, secure string, atau connection payload ke pesan error atau log.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Konfigurasi lama yang ambigu berhenti bekerja setelah fail-fast | Dokumentasikan migrasi dan sediakan pesan error yang menyebut field serta perbaikan |
| Operator kehilangan akses karena salah konfigurasi kredensial | Uji semua kombinasi sumber kredensial dengan mock; jangan cetak nilai rahasia |
| Test membutuhkan host WinRM nyata | Gunakan fungsi pemilihan kredensial yang dapat diuji tanpa membuka koneksi |

## Kriteria Penerimaan

- Konfigurasi host yang ambigu menghentikan startup dengan pesan yang dapat ditindaklanjuti.
- Kredensial WinRM tidak lagi jatuh ke environment global ketika sumber eksplisit gagal.
- Password dan secure string tidak muncul di error atau log.
- Test mencakup setiap kombinasi `passwordEnv`, `password`, dan fallback global tanpa koneksi nyata.
- `npm test` dan `npm run lint` lulus saat milestone diaktifkan.