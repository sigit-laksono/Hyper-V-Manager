# ARD 13 - Edit Konfigurasi VM

- **Status:** Draft
- **Prioritas:** Sedang
- **Estimasi:** 3-5 hari
- **Dependensi:** milestone 1, 4 (error/validasi), dan 6 (opsi polling) disarankan selesai lebih dulu

## Latar Belakang

Saat ini aplikasi mendukung pembuatan VM, siklus hidup (start/shutdown/turnoff/restart/reset/pause/resume/save), checkpoint, dan hapus VM. Namun setelah VM dibuat, konfigurasinya tidak bisa diubah dari UI. README juga mencatat batasan ini. Pengguna harus kembali ke Hyper-V Manager/RDP untuk perubahan umum seperti:

- menambah/mengurangi CPU virtual dan memori (statis/dinamis),
- attach/detach ISO installer,
- mengubah koneksi jaringan/NIC,
- rename VM atau mengubah catatan,
- memperbesar ukuran disk (expand),
- mengubah pengaturan start/stop otomatis dan checkpoint otomatis,
- mengubah firmware/boot VM Generasi 2: Secure Boot (aktif/mati + template sertifikat) dan urutan/first boot device. Ini penting untuk instalasi Linux Gen 2 yang secara default gagal boot karena Secure Boot Hyper-V memakai template Microsoft Windows, sehingga perlu diganti ke Microsoft UEFI Certificate Authority atau dimatikan.

Ini adalah gap fungsional terbesar untuk alat operasi sehari-hari.

## Tujuan

- Admin bisa mengubah konfigurasi VM yang aman dan umum lewat drawer detail VM.
- Semua perubahan mengikuti aturan state Hyper-V (mis. memori/CPU paling aman saat Off; penambahan CPU saat Off; resize disk aturan khusus; perubahan firmware/Secure Boot wajib VM Off).
- Admin bisa mengubah firmware/boot VM Gen 2 (Secure Boot, template, boot order) dan memasang opsi yang sama saat membuat VM Gen 2 agar instalasi Linux tidak perlu kembali ke Hyper-V Manager.
- Semua perubahan memakai lock per-VM, validasi terpusat, audit dengan detail perubahan, dan refresh state.
- Perubahan tercermin di UI tanpa perlu reload.

## Non-Tujuan

- Tidak membuat editor konfigurasi tingkat lanjut semua properti Hyper-V (hanya subset yang dipilih).
- Tidak menambah live migration, export/import, atau manajemen switch host (bisa milestone terpisah).
- Tidak memindahkan storage VM antar-volume secara otomatis (kecuali diputuskan terpisah).

## Ruang Lingkup

**Termasuk (bertahap):**
- Backend:
  - Operasi PowerShell di `scripts/ops.ps1` (atau agent jika cepat): `set-vm` (CPU, memori statis/dinamis), `set-vm-memory`, `set-vm-iso` (attach/detach), `set-vm-nic` (connect/switch), `set-vm-firmware` (Secure Boot, template, boot order Gen 2), `rename-vm`, `set-vm-notes`, `set-vm-automation`, opsional `resize-disk`.
  - Dukungan opsi Secure Boot/template saat `create-vm` untuk VM Gen 2.
  - Data firmware (`secureBoot`, `secureBootTemplate`, `bootOrder`) di `Get-VmDetails`/`normalizeDetails`.
  - Validasi baru di `src/manager.js` / `src/limits.js` (termasuk penolakan field firmware untuk VM Gen 1).
  - Endpoint `PATCH /api/vms/:name/config` (atau endpoint spesifik) dengan admin guard, lock, audit.
  - Dukungan di `DemoService` agar mode demo bisa diuji.
- Frontend:
  - Tombol "Edit Konfigurasi" di drawer VM (admin).
  - Modal edit dengan field sesuai subset; prefill dari detail VM.
  - Section Firmware/Boot untuk VM Gen 2 (Secure Boot, template, boot order) di modal edit.
  - Opsi Secure Boot/template di dialog "Buat VM" untuk Gen 2 (mis. preset Windows vs Linux/Matikan Secure Boot).
  - Tampilkan batasan state (mis. field dinonaktifkan saat VM Running dan butuh Off).
- Test validasi, state constraint, audit, dan demo.

**Tidak termasuk:**
- Mengubah ukuran/memindahkan VHDX saat VM menyala (butuh panduan kompleks).
- Mengubah controller type atau menambah disk baru (bisa fase lanjutan setelah resize).
- Mengelola virtual switch (buat/hapus switch host).

## Rancangan Teknis

### 1. Operasi yang didukung dan batasan state

| Perubahan | Aman saat | Catatan |
| --- | --- | --- |
| Jumlah CPU | Off (untuk menambah); mengurangi bisa saat Off | Hyper-V: tambah processor butuh VM Off |
| Memori statis/startup | Off (atau sesuai dukungan Hyper-V) | Validasi min/max seperti create |
| Dynamic memory (min/max/startup) | Off atau selama memori tidak dikunci | Ikuti aturan Hyper-V; jika ragu wajibkan Off |
| Catatan (Notes) | Kapan saja | Aman |
| Start/stop otomatis & jenis checkpoint | Kapan saja | Aman |
| Attach/detach ISO | Kapan saja (sesuai dukungan) | Untuk Gen2 bisa ada efek boot device; sediakan juga kontrol boot order |
| Connect NIC / ganti switch | Kapan saja selama adapter ada | Validasi switch ada |
| Secure Boot aktif/mati & template (Gen 2) | Off | Mengikuti aturan Hyper-V (`Set-VMFirmware`); Gen 1 ditolak. Template relevan hanya saat Secure Boot aktif: `MicrosoftWindows` untuk Windows, `MicrosoftUEFICertificateAuthority` untuk Linux, atau matikan Secure Boot |
| Boot order / first boot device (Gen 2) | Off | Mengikuti aturan Hyper-V (`Set-VMFirmware`); Gen 1 ditolak |
| Rename VM | Off paling aman | Perlu perhatian path file/checkpoint; batasi bila Running |
| Resize disk (expand) | Off | Hanya memperbesar; jangan mengecilkan; validasi ukuran |

- Definisikan `ALLOWED_CONFIG_STATES` per field di backend dan tampilkan di frontend.
- Untuk fase pertama, disarankan mewajibkan VM Off untuk semua perubahan konfigurasi kecuali Notes/automation/ISO/NIC untuk mengurangi risiko.
- Perubahan firmware (`secureBoot`, `secureBootTemplate`, `bootOrder`) wajib VM Off sesuai perilaku Hyper-V; UI menonaktifkan field saat VM tidak Off.

### 2. Desain endpoint
- `GET /api/vms/:name/details` sudah mengembalikan sebagian besar data (CPU, memori, dynamic, notes, ISO, adapters, disks, automation, checkpointType). Perluas dengan data firmware Gen 2 (`secureBoot`, `secureBootTemplate`, `bootOrder` via `Get-VMFirmware`) dan field lain bila kurang (mis. ukuran disk sudah ada, controller, dll).
- `PATCH /api/vms/:name/config` menerima objek parsial:
  ```json
  {
    "cpuCount": 4,
    "memoryMB": 8192,
    "dynamicMemory": true,
    "memoryMinMB": 2048,
    "memoryMaxMB": 12288,
    "notes": "...",
    "automaticStartAction": "...",
    "automaticStopAction": "...",
    "automaticCheckpointsEnabled": true,
    "checkpointType": "...",
    "switchName": "...",
    "adapterName": "...",
    "isoPath": "...",
    "secureBoot": true,
    "secureBootTemplate": "MicrosoftUEFICertificateAuthority",
    "bootOrder": ["DvdDrive", "HardDrive"],
    "renameTo": "..."
  }
  ```
- Hanya field yang dikirim yang diubah; validasi ketat tipe dan rentang.
- Lock: gunakan `_executeLocked` dengan `lockAction: 'config'`, `lockLabel: 'Ubah Konfigurasi'`, `auditAction: 'vm.config'`, `auditDetail` berisi ringkasan field yang berubah (tanpa data sensitif).
- Refresh state setelah selesai dan emit `vmChanged`.

### 3. Implementasi PowerShell (`ops.ps1`)
- Tambahkan op `config-vm` dengan payload berisi field yang berubah.
- Urutan: validasi semua dulu (state VM, nilai, keberadaan switch/ISO) sebelum mengubah apa pun; jika satu langkah gagal setelah sebagian berubah, catat error yang jelas (idealnya validasi dulu agar perubahan atomik secara logis).
- Gunakan cmdlet: `Set-VMProcessor`, `Set-VMMemory`, `Set-VM` (Notes, AutomaticStartAction, AutomaticStopAction, AutomaticCheckpointsEnabled, CheckpointType), `Connect-VMNetworkAdapter`, `Add-VMDvdDrive`/`Set-VMDvdDrive`/`Remove-VMDvdDrive` atau `Set-VMDvdDrive -Path $null` untuk detach, `Set-VMFirmware`/`Get-VMFirmware` (Gen 2: `-EnableSecureBoot On/Off`, `-SecureBootTemplate`, `-FirstBootDevice`/`-BootOrder`), `Rename-VM`.
- Untuk `create-vm` Gen 2: terima opsi Secure Boot/template (default tetap perilaku Hyper-V saat ini, `MicrosoftWindows`; sediakan pilihan `MicrosoftUEFICertificateAuthority` dan Secure Boot off untuk Linux) dan set lewat `Set-VMFirmware`.
- Resize disk (opsional fase 2): `Resize-VHD -SizeBytes` hanya jika ukuran baru > lama dan VM Off; pertimbangkan apakah partisi guest perlu diperluas (di luar lingkup, beri catatan).
- Kembalikan `{ ok: true, data: { message, changes } }`.

### 4. Frontend
- Di `VmDrawer.jsx`, tambahkan tombol "Edit Konfigurasi" (admin) di `drawer-actions`.
- Modal edit memakai komponen Astryx (NumberInput, TextInput, Selector, CheckboxInput, Banner error) serupa `CreateVmDialog`.
- Prefill dari `state.details.data`; jika VM sedang Running dan field butuh Off, nonaktifkan field dengan keterangan atau tampilkan peringatan.
- Section "Firmware / Boot" hanya tampil untuk VM Gen 2: checkbox Enable Secure Boot, Selector Template (aktif hanya saat Secure Boot dicentang), dan kontrol boot order/first boot device; semua dinonaktifkan saat VM tidak Off.
- Dialog "Buat VM": untuk Gen 2 tambahkan opsi Secure Boot/template agar VM Linux bisa langsung dibuat dengan template `MicrosoftUEFICertificateAuthority` (atau Secure Boot off) tanpa edit terpisah.
- Setelah sukses, tutup modal, tampilkan toast, dan refresh detail (emit `vmChanged` sudah memicu refresh).
- Jika rename VM, perbarui `drawerVm` dan URL (`vm=...`) ke nama baru.

## Risiko & Mitigasi

| Risiko | Mitigasi |
| --- | --- |
| Perubahan sebagian berhasil lalu gagal | Validasi semua input dan state sebelum eksekusi; pesan error jelas; audit mencatat kegagalan |
| Perubahan CPU/memori saat VM Running menyebabkan error Hyper-V | Wajibkan state yang didukung di validasi Node + PowerShell; UI menonaktifkan field |
| Rename membuat path/checkpoint bermasalah | Batasi rename hanya saat VM Off dan uji di host; dokumentasikan bila tidak didukung untuk VM dengan checkpoint |
| Resize disk tidak dikenali guest | Jelaskan bahwa partisi di dalam guest perlu diperluas manual |
| Perubahan firmware Gen 2 gagal atau tidak berlaku | Wajibkan VM Off sesuai aturan Hyper-V; validasi Gen 2 di Node + PowerShell; tolak field firmware untuk Gen 1; uji di host nyata |
| Pengguna salah pilih template Secure Boot (Windows vs Linux) | Beri label jelas di UI (Windows / Linux UEFI CA / Secure Boot off) dan catat nilai sebelum-sesudah di audit |
| Race dengan pengguna lain | Gunakan lock per-VM yang sudah ada |
| Mode demo tidak mendukung | Implementasikan perubahan di `DemoService` agar bisa diuji |

## Kriteria Penerimaan

- Admin dapat mengubah CPU, memori (statis/dinamis), notes, automation, checkpoint type, switch NIC, attach/detach ISO, firmware/boot Gen 2 (Secure Boot, template, boot order), dan rename sesuai batasan state.
- Saat membuat VM Gen 2, admin dapat memilih Secure Boot/template (termasuk opsi Linux `MicrosoftUEFICertificateAuthority` atau Secure Boot off) dari dialog Buat VM.
- Perubahan firmware/boot ditolak (400/409) untuk VM Gen 1 atau saat VM tidak Off.
- Perubahan ditolak dengan 409 bila VM tidak dalam state yang diizinkan, dan dengan 400 untuk input tidak valid.
- Semua perubahan memakai lock dan tercatat di audit dengan detail field yang berubah.
- Viewer tidak melihat tombol edit dan endpoint menolak viewer (403).
- Detail VM di UI diperbarui setelah perubahan.
- Mode demo mendukung perubahan yang sama untuk pengujian.
