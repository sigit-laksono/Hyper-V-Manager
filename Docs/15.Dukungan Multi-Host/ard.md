# ARD 15 - Dukungan Multi-Host

- **Status:** Draft
- **Prioritas:** Rendah (ekspansi besar)
- **Estimasi:** 1-2 minggu (bertahap)
- **Dependensi:** milestone 1-14 (arsitektur agent, error, test, UI state) sangat disarankan selesai lebih dulu

## Latar Belakang

Project saat ini dikelola untuk **satu host lokal**:
- `server.js` membuat satu `HyperVService` (atau `DemoService`) dan satu `Manager`.
- Agent PowerShell memanggil modul Hyper-V lokal (`Import-Module Hyper-V`, `Get-VM`, dll).
- Lock per-VM memakai nama VM lowercase; audit hanya mencatat target nama VM tanpa host.
- Frontend menampilkan satu host (`/api/state` mengembalikan `host` dan `vms` datar), tanpa pemilih host.

Organisasi dengan beberapa server Hyper-V tidak bisa memantau/mengelola semuanya dari satu panel.

## Tujuan

- Arsitektur mendukung beberapa host Hyper-V (minimal host lokal + host remote via WinRM atau mekanisme yang dipilih).
- Semua operasi (state, aksi, checkpoint, create/delete, details) sadar host.
- Lock, audit, SSE, dan UI terisolasi/terlabel per host.
- Konfigurasi single-host tetap kompatibel (tanpa konfigurasi tambahan, berperilaku seperti sekarang).
- Demo mode bisa mensimulasikan lebih dari satu host untuk pengujian.

## Non-Tujuan

- Tidak membangun orkestrasi/migrasi VM antar-host (live migration) pada milestone ini.
- Tidak menambah RBAC per host (bisa fase lanjutan).
- Tidak mengubah mekanisme autentikasi pengguna aplikasi.

## Ruang Lingkup

**Termasuk (bertahap):**
- Backend:
  - Konfigurasi daftar host di `config.json` (id, nama tampilan, tipe: `local`/`winrm`, kredensial/opsi koneksi).
  - `HostRegistry` dan `HyperVService` per host (agent PowerShell lokal atau remote; untuk remote pilih pendekatan: PowerShell `Invoke-Command -ComputerName`/WinRM ke host target yang sudah menjalankan script, atau agent di tiap host via HTTP? Keputusan desain harus final sebelum implementasi).
  - `Manager` per host atau `MultiHostManager` yang mengelola map `hostId -> Manager`, dengan lock key `hostId:vmName`.
  - Endpoint API ber-prefix host, mis. `/api/hosts`, `/api/hosts/:hostId/state`, `/api/hosts/:hostId/vms/...`; pertahankan alias lama untuk host default (backward compatibility) atau versi API baru.
  - Audit entri menambah field `host`.
  - SSE: event state menyertakan hostId, atau stream per host (`/api/hosts/:hostId/events`); presence tetap global.
  - Polling per host dengan kontrol demand (milestone 6).
- Frontend:
  - Store mendukung state per host + host terpilih.
  - Pemilih host di TopBar/sidebar; tampilan ringkasan gabungan (opsional) dan daftar VM per host.
  - Drawer/modal/aksi mengirim hostId; URL menyertakan host (koordinasi milestone 11).
  - Indikator kesehatan tiap host (agentOk/agentError per host).
- Test: dua host demo, isolasi lock, audit host, error satu host tidak mematikan host lain.

**Tidak termasuk:**
- Live migration/export/import antar host.
- Manajemen kredensial host di UI (bisa lewat config/CLI dulu).
- High availability/clustering.

## Rancangan Teknis

### 1. Model konfigurasi host
Contoh `config.json`:
```json
{
  "hosts": [
    { "id": "local", "name": "Hyper-V Lokal", "type": "local" },
    { "id": "hv-02", "name": "HV-02", "type": "winrm", "computerName": "hv-02.corp.local", "useSsl": true }
  ],
  "defaultHostId": "local"
}
```
- Jika `hosts` tidak ada, otomatis buat satu host `local` dari konfigurasi lama (kompatibel).
- `type: "winrm"`: PowerShell di server menjalankan `Invoke-Command -ComputerName ... -ScriptBlock { ... }` ke host target dengan modul Hyper-V. Perlu mempertimbangkan kredensial (akun layanan dengan hak di target) dan latensi. Alternatif yang lebih bersih: program agent yang sama dipasang di tiap host dan berkomunikasi lewat mekanisme aman; pilihan ini memperbesar scope.
- Putuskan pendekatan koneksi remote secara eksplisit di awal implementasi (spike/POC).

### 2. Abstraksi service & manager
- `createService(hostConfig)` mengembalikan `HyperVService` (baik lokal maupun remote) atau `DemoService` untuk mode demo multi-host.
- `HostContext` berisi `{ config, service, manager, audit }` atau audit tetap satu dengan field `host`.
- `MultiHostManager`:
  - `start()` menjalankan manager tiap host independen (satu host lambat/error tidak memblokir host lain).
  - `getHosts()` mengembalikan ringkasan host (nama, agentOk, jumlah VM, versi).
  - Lock key = `${hostId}:${vmName.toLowerCase()}`.
- Bila memilih mempertahankan `Manager` tunggal, tambahkan dimensi hostId pada state/lock, tetapi memisahkan `Manager` per host lebih bersih.

### 3. API & SSE
- Endpoint host eksplisit:
  - `GET /api/hosts` -> daftar host + status ringkas.
  - `/api/hosts/:hostId/...` untuk state, events, activity? (activity bisa global dengan filter host).
- Backward compatibility: `GET /api/state` default ke `defaultHostId` (atau mengembalikan state host default) agar frontend lama tetap jalan; frontend baru memakai endpoint host.
- SSE: pertimbangkan satu stream per host (`/api/hosts/:hostId/events`) agar klien hanya menerima data host yang relevan/dibuka, atau satu stream global dengan envelope `{ hostId, ... }`. Stream per host lebih sederhana untuk isolasi beban; presence tetap stream global terpisah.
- Rate limit login tetap global.

### 4. Audit
- Tambahkan field `host` (id) pada setiap entri audit; `target` tetap VM/user.
- `/api/activity?host=...` mendukung filter host (opsional).
- UI menampilkan nama host pada aktivitas jika multi-host aktif.

### 5. Frontend
- State baru: `hosts: []`, `selectedHostId`, `hostStates: { [id]: state }` atau store per host.
- TopBar menampilkan pemilih host (bila >1 host) + status koneksi host terpilih; indikator error per host di daftar.
- Semua komponen yang memakai `state.state` diambil dari host terpilih; operasi mengirim `hostId`.
- URL (milestone 11) menyertakan `?host=hv-02&vm=...`.
- Mode demo: sediakan minimal 2 host tiruan untuk menguji pemilih dan isolasi.

### 6. Tahapan implementasi
1. Spike koneksi remote (WinRM) + POC 1 command snapshot dari host kedua.
2. Refactor backend ke `HostContext`/`MultiHostManager` + endpoint host + test dengan 2 DemoService.
3. Frontend: pemilih host, state per host, aksi/URL.
4. Hardening: isolasi error, pengujian beban, dokumentasi konfigurasi & keamanan WinRM.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| WinRM/kredensial rumit dan bervariasi | POC dulu, dokumentasikan prasyarat; pertimbangkan agent terpisah bila WinRM tidak andal |
| Latensi remote memperlambat polling/aksi | Polling per host independen + timeout per host + interval dapat dikonfigurasi |
| Satu host error memengaruhi host lain | Proses/manager per host, error terisolasi, UI menampilkan status per host |
| Refactor besar merusak perilaku single-host | Pertahankan alias/config default; test integrasi single-host dan multi-host demo |
| Lock/audit tertukar antar host | Key lock menyertakan hostId; audit mencatat host; test isolasi |
| Keamanan kredensial remote | Simpan di config dengan catatan izin akses, jangan pernah ditampilkan di API/UI/audit |

## Kriteria Penerimaan

- Konfigurasi single-host lama tetap berjalan tanpa perubahan perilaku.
- Dua host (minimal via dua `DemoService` atau satu lokal + satu remote) tampil di UI, masing-masing dengan state VM sendiri.
- Aksi pada VM di host A hanya mengunci VM tersebut dan tidak memengaruhi VM bernama sama di host B.
- Audit mencatat host untuk setiap aksi.
- Kegagalan satu host tidak menghentikan polling/operasi host lain.
- Ada test isolasi host dan dokumentasi konfigurasi.
