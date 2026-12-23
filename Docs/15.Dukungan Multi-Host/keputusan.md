# Keputusan Desain & POC - Dukungan Multi-Host

## Keputusan koneksi host remote

**Dipilih: WinRM `Invoke-Command` dari server**, memakai script lokal yang sudah ada:

- `scripts/winrm.ps1` membuka koneksi `Invoke-Command -ComputerName <host>`
  (opsional `-UseSSL`, `-Port`, `-Credential`) dan menjalankan `scripts/agent.ps1`
  dalam mode one-shot (`-PayloadBase64`) atau `scripts/ops.ps1` langsung di host target.
- `WinrmService` di `src/hyperv.js` membungkus pemanggilan tersebut dengan antarmuka
  yang sama seperti `HyperVService` lokal (ping, snapshot, details, switches, action,
  restart, checkpoint, create/update/delete VM).
- Host lokal tetap memakai agent PowerShell persisten (`HyperVService`).

### Alternatif yang dipertimbangkan

| Pendekatan | Kelebihan | Kekurangan |
| --- | --- | --- |
| WinRM `Invoke-Command` (dipilih) | Tidak perlu memasang aplikasi tambahan di host target; memakai PowerShell + modul Hyper-V yang sudah ada; cocok dengan model keamanan Windows/AD; script `agent.ps1`/`ops.ps1` dipakai ulang. | Perlu mengaktifkan WinRM dan hak akses (Hyper-V Administrators/Administrator) di target; tiap request remote membuka sesi baru sehingga lebih lambat dari agent persisten lokal; `TrustedHosts`/SSL perlu diatur untuk host non-domain. |
| Agent terpisah (service/HTTP di tiap host) | Latensi rendah jika koneksi persisten; isolasi proses paling kuat; bisa punya antrean sendiri. | Menambah komponen yang harus dipasang, di-update, diamankan (port + auth), dan dipantau di setiap host; memperbesar scope operasional. |

Keputusan ini dapat diganti ke agent terpisah nanti tanpa mengubah kontrak `createService`
maupun API/UI karena semua host sudah diabstraksi lewat `HostRegistry` + `MultiHostManager`.

## Bentuk konfigurasi

```json
{
  "hosts": [
    { "id": "local", "name": "Hyper-V Lokal", "type": "local" },
    {
      "id": "hv-02",
      "name": "HV-02",
      "type": "winrm",
      "computerName": "hv-02.corp.local",
      "useSsl": true,
      "port": 5986,
      "username": "svc-hv",
      "passwordEnv": "HV_WINRM_PASSWORD"
    }
  ],
  "defaultHostId": "local"
}
```

- Kompatibilitas: bila `hosts` tidak ada (config lama), otomatis dibuat satu host
  `{ "id": "local", "name": "Hyper-V Lokal", "type": "local" }` dan `defaultHostId: "local"`.
- `type` yang didukung: `local`, `winrm`.
- Kredensial WinRM bisa memakai `password` atau `passwordEnv` (nama variabel lingkungan
  di server). Kredensial tidak pernah dikirim ke frontend, API `/api/hosts`, audit, atau log;
  `/api/hosts` hanya mengembalikan id, nama, tipe, computerName, useSsl, status, dan jumlah VM.
- Untuk host `winrm`: `computerName` wajib; `useSsl` boolean; `port` opsional (default WinRM);
  `authentication` opsional diteruskan ke `Invoke-Command`.

## Prasyarat WinRM di host target

1. Aktifkan WinRM: `Enable-PSRemoting -Force` (PowerShell Administrator di host target).
2. Akun layanan yang dipakai harus punya hak mengelola Hyper-V (grup **Hyper-V Administrators**
   atau Administrator) dan diizinkan masuk lewat WinRM.
3. Untuk HTTPS: siapkan listener WinRM SSL di port (mis. 5986) lalu set `"useSsl": true`.
4. Untuk host non-domain/workgroup: atur `TrustedHosts` di server (atau gunakan HTTPS + sertifikat)
   sesuai kebijakan keamanan.
5. Batasi izin file `config.json` (mis. hanya akun server + Administrators yang bisa membaca)
   karena dapat memuat password WinRM; lebih disarankan memakai `passwordEnv`.

## POC

- Script `scripts/winrm.ps1` + `scripts/agent.ps1 -PayloadBase64` dapat dijalankan
  dari server ke host target dan mengembalikan JSON protokol agent (`{ id, ok, data/code/error }`).
- Di lingkungan pengembangan ini, WinRM lokal aktif tetapi koneksi `Invoke-Command -ComputerName localhost`
  dari akun non-elevasi mengembalikan error terstruktur `PERMISSION: Access is denied`
  (pemetaan kode berjalan benar). Snapshot penuh diverifikasi otomatis dengan dua service uji
  in-memory lewat `MultiHostManager` (state terpisah, lock `hostId:vmName` terisolasi,
  error satu host tidak menghentikan host lain, endpoint `/api/hosts/:hostId/...` + alias lama).
- Host Hyper-V kedua/VM uji WinRM nyata dengan akun berhak belum tersedia di lingkungan ini;
  langkah verifikasi manual: isi `hosts` dengan host `winrm`, jalankan server, lalu cek
  `GET /api/hosts` (`agentOk: true`) dan uji UI pemilih host/aksi/aktivitas pada host nyata.
