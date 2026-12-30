# HyperV Web Manager

Web UI lokal untuk mengendalikan **Microsoft Hyper-V** langsung dari browser: multi-pengguna secara bersamaan (real-time), dengan login, peran admin/viewer, kunci aksi per-VM, log aktivitas, dan antarmuka berbahasa Indonesia.

Frontend memakai **React 19 + Astryx design system (v0.7.26) + Vite** dan sudah di-build ke folder `dist/`. Menjalankan server tetap tanpa install apa pun (cukup Node.js + Windows PowerShell 5.1 yang sudah ada di Windows) — `npm` hanya dibutuhkan saat mengubah kode frontend.

---

## Fitur

- **Dashboard real-time** — status host, jumlah VM berjalan, beban CPU/RAM host, pemakaian storage, daftar VM prioritas, dan feed aktivitas ringkas (diperbarui otomatis lewat Server-Sent Events/SSE).
- **Tren metrik & storage host** — grafik tren CPU per VM di halaman detail dari riwayat in-memory (ring buffer, maksimal 1 jam, tanpa database), plus ringkasan disk C: di tile Dashboard dan daftar pemakaian tiap volume fixed di kartu Storage volumes.
- **Multi-host Hyper-V** - kelola beberapa host (lokal atau remote via WinRM) dari satu panel; pemilih host di TopBar, state/lock/audit terisolasi per host, dan endpoint `/api/hosts/:hostId/...` dengan alias lama tetap kompatibel.
- **Multi-pengguna berbarengan** - beberapa orang bisa membuka UI di waktu yang sama; perubahan status, kunci aksi, daftar pengguna online, dan feed aktivitas tersinkron ke semua layar.
- **Kunci per-VM (concurrency lock)** — bila satu pengguna sedang menjalankan aksi pada sebuah VM, pengguna lain melihat indikator "sedang diproses oleh …" dan permintaan kedua ditolak dengan pesan jelas (HTTP 409), bukan saling menimpa.
- **Kontrol VM lengkap** — Start, Shutdown (graceful), Turn Off (paksa), Restart (shutdown rapi lalu nyala lagi), Reset, Pause, Resume, Save.
- **Checkpoint / snapshot** — buat (nama bebas atau otomatis), terapkan (restore), dan hapus checkpoint.
- **Resize disk virtual** — perbesar VHDX/VHD milik VM (saat VM Off) dari panel detail; partisi/filesystem di dalam guest tetap perlu diperluas manual.
- **Manajemen virtual switch** — halaman **Jaringan** untuk melihat, membuat (External/Internal/Private), mengubah (rename, adapter fisik, AllowManagementOS, catatan), dan menghapus virtual switch host, lengkap dengan pilihan network adapter fisik. Daftar switch menampilkan tipe, adapter fisik (plus status host sharing untuk External), alamat **Host IP** adapter `vEthernet (<switch>)`, status **DHCP** dan **NAT** bawaan, dan jumlah VM yang terhubung ke tiap switch; konfirmasi hapus menyebut VM yang masih terhubung.
- **Jaringan Internal ala VMware Workstation (Host IP + DHCP + NAT + DNS forwarder)** — untuk switch **Internal** (kecuali switch sistem `Default Switch` dan `WSL (Hyper-V firewall)`), menu **Host network** mengatur IP/prefix adapter host `vEthernet (<switch>)` tanpa mengubah gateway/DNS host, menjalankan server DHCPv4 bawaan di proses Node (tanpa dependensi tambahan), lalu memasang NAT host Windows (`New-NetNat`, rule `HVWM-<12 hex>` milik aplikasi) dan DNS forwarder UDP 53 bawaan di alamat host switch sehingga VM bisa mengakses internet. Saat NAT aktif, DHCP otomatis membagikan gateway = IP host switch; bila DNS forwarder aktif, DNS untuk VM juga = IP host switch dan query diteruskan ke DNS host atau upstream kustom (maks 3 IPv4; fallback `1.1.1.1`/`8.8.8.8`). Pool dapat diatur (range, gateway/DNS untuk VM saat NAT nonaktif atau DNS forwarder nonaktif, lease time) dan daftar lease aktif tampil di dialog. Konfigurasi (versi 2) dan lease disimpan di `data/switch-network.json`; DHCP dan DNS forwarder ikut start/stop bersama server, sedangkan rule NetNat tetap tersimpan di Windows sampai dinonaktifkan atau switch dihapus. Semua fitur ini hanya untuk host lokal; host WinRM melaporkan `nat.supported=false` dan menolak perubahan NAT. Tidak termasuk: port forwarding LAN fisik ke VM dan NAT IPv6.
- **Buat & hapus VM** — wizard pembuatan VM (generasi 1/2, CPU, memori statis/dinamis, ukuran disk, hingga 8 adapter jaringan dengan virtual switch masing-masing, ISO installer, langsung nyalakan atau tidak) serta hapus VM (opsional sekaligus file disk virtualnya). Lokasi VM/VHDX mengikuti default Hyper-V yang diatur admin, tanpa input path di wizard. **Deploy VM berjalan di latar belakang**: UI meminta `POST /api/vms/jobs` yang langsung dibalas `202` dengan objek job, lalu status job (`running`/`done`/`error`) disiarkan lewat SSE (`jobs` saat terhubung, `job` saat berubah). Form langsung tertutup dan kembali ke halaman sebelumnya, status tampil di panel job di atas halaman, dan semua pengguna menerima notifikasi saat selesai; proses PowerShell di server tetap berjalan walau halaman ditutup.
- **Image library (admin)** — halaman **Images** membaca file `.vhdx` di subfolder `Images`. Pilih image saat membuat VM; aplikasi menyalinnya menjadi disk baru sehingga image master tetap utuh.
- **Pengaturan storage (admin)** — halaman **Settings** untuk menetapkan satu folder root; aplikasi membuat subfolder `VMs`, `Virtual Hard Disks`, dan `Images`, lalu menerapkan dua folder pertama sebagai default host Hyper-V. VM existing tidak dipindahkan.
- **Panel detail VM** — info lengkap, daftar checkpoint, hard disk & drive DVD/ISO, adapter jaringan + alamat IP (dari KVP guest, dengan cadangan tabel ARP host untuk switch eksternal).
- **Peran pengguna** — `admin` (kendali penuh) dan `viewer` (hanya melihat; semua tombol kendali disembunyikan dan ditolak server dengan HTTP 403).
- **Audit log & feed aktivitas** — setiap login, aksi VM, checkpoint, pembuatan/penghapusan VM, serta perubahan pengguna lewat CLI dicatat ke `data/audit.log` (JSON Lines, berotasi otomatis) dan tampil live di panel **Aktivitas**.
- **Pencarian & filter** — cari nama VM, filter berdasarkan status (Berjalan / Dijeda / Tersimpan / Mati).
- **Halaman terpisah dengan sidebar** — navigasi **Dashboard**, **Daftar VM**, **Jaringan**, **Images** (khusus admin), **Pengguna** (khusus admin), dan **Settings** (khusus admin); sidebar dapat diciutkan dan otomatis menjadi menu geser di layar sempit.
- **Tampilan responsif** — nyaman di desktop maupun ponsel/tablet.

---

## Prasyarat

1. **Windows 10/11 Pro/Enterprise atau Windows Server** dengan fitur Hyper-V aktif (role/modul `Hyper-V` dan layanan `vmms` berjalan).
2. **Node.js `^20.19.0` atau `>=22.12.0`** (diuji di Node.js 26) — <https://nodejs.org>. Node 21 dan 22.0–22.11 tidak didukung karena kebutuhan Vite 8.
3. **Windows PowerShell 5.1** (bawaan Windows) — server memanggil `powershell.exe` untuk modul Hyper-V.
4. **Hak Administrator** di komputer Hyper-V saat menjalankan mode nyata (server harus elevated agar `Get-VM`, `Start-VM`, dsb. diizinkan; dapat juga menambahkan akun ke grup _Hyper-V Administrators_).

Tidak perlu `npm install` untuk menjalankan server — bundle frontend hasil build sudah tersedia di `dist/`.

---

## Cara Menjalankan (Mode Nyata)

1. Buka PowerShell di folder proyek ini.
2. Jalankan:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\start.ps1
   ```

   Atau klik kanan `start.ps1` → **Run with PowerShell**.

3. Setujui dialog **UAC** (elevasi Administrator). Skrip akan:
   - meminta elevasi otomatis bila belum Administrator,
   - membuat aturan firewall masuk **HyperV Web Manager (TCP 8787)** untuk profil jaringan **Private** dan **Domain**,
   - menjalankan server Node.js di jendela tersebut.

4. Buka browser ke salah satu alamat yang tercetak di konsol, misalnya:
   - dari komputer server: `http://localhost:8787`
   - dari komputer/HP lain di LAN: `http://192.168.10.112:8787` (sesuaikan dengan IP LAN server Anda)

5. **Login pertama kali**: jika belum ada pengguna, server otomatis membuat akun `admin` dengan password acak 14 karakter dan menampilkannya di jendela konsol:

   ```text
   ┌──────────────────────────────────────────────────────────────┐
   │  AKUN ADMIN PERTAMA KALI DIBUAT                              │
   │  Username : admin                                            │
   │  Password : xxxxxxxxxxxxxx                                   │
   └──────────────────────────────────────────────────────────────┘
   ```

   Catat password tersebut. Segera ganti dengan password pilihan Anda (minimal 8 karakter, tidak boleh sama dengan username):

   ```powershell
   node cli.js user passwd admin
   # ketik password baru saat diminta (tersembunyi)
   ```

### Opsi `start.ps1`

| Opsi | Keterangan |
| --- | --- |
| `-Port <angka>` | Port HTTP (default: nilai `config.json`, atau `8787`). |
| `-BindAddress <alamat>` | Alamat bind. Default `0.0.0.0` (bisa diakses dari LAN). Pakai `127.0.0.1` bila hanya untuk lokal / di belakang reverse proxy. |
| `-NoFirewall` | Jangan membuat aturan firewall otomatis. |

Contoh:

```powershell
.\start.ps1 -Port 9000
.\start.ps1 -BindAddress 127.0.0.1
```

### Menjalankan manual (sudah di PowerShell Administrator)

```powershell
node server.js                 # default 0.0.0.0:8787 (bisa diakses LAN)
node server.js --port 9000
node server.js --host 127.0.0.1
node server.js --help
```

> Jika dijalankan tanpa hak Administrator, server tetap hidup dan UI bisa dibuka, tetapi akan menampilkan banner error **"Hyper-V tidak dapat diakses"** dengan pesan izin dari Hyper-V. Jalankan lewat `start.ps1` atau PowerShell "Run as administrator".
>
> **Alternatif tanpa UAC setiap saat:** tambahkan akun Anda ke grup **Hyper-V Administrators** sekali saja (PowerShell Administrator: `Add-LocalGroupMember -Group 'Hyper-V Administrators' -Member "$env:COMPUTERNAME\$env:USERNAME"`), lalu login ulang Windows. Setelah itu `node server.js` bisa dijalankan dari PowerShell biasa; aturan firewall tetap cukup dibuat sekali oleh `start.ps1`.

---

## Peran Pengguna & Manajemen Akun

| Peran | Kemampuan |
| --- | --- |
| `admin` | Melihat semua data, menjalankan semua aksi VM, checkpoint, buat VM, hapus VM. |
| `viewer` | Hanya melihat dashboard, detail VM, dan aktivitas. Semua aksi yang mengubah state ditolak server (403). |

Akun disimpan di `data/users.json` dengan password di-hash **scrypt** (tidak pernah disimpan sebagai teks biasa). Admin dapat mengelola pengguna langsung dari halaman **Pengguna** di sidebar (daftar, tambah, ubah peran, reset password, hapus), dan setiap pengguna dapat mengganti password sendiri lewat menu **Ganti Password**. Pengguna juga tetap bisa dikelola lewat CLI berikut (boleh dijalankan saat server hidup — perubahan pengguna & peran langsung berlaku di server tanpa restart; muat ulang halaman agar tampilan peran di browser ikut diperbarui):

```powershell
node cli.js user list
node cli.js user add <username> --role admin|viewer [--password <password> | --generate]
node cli.js user passwd <username> [--password <password> | --generate]
node cli.js user role <username> <admin|viewer>
node cli.js user remove <username>
```

Catatan:

- Jika `--password` tidak diberikan, CLI meminta password secara interaktif tanpa menampilkan isinya (mask), atau membacanya dari variabel lingkungan `HV_PASSWORD` untuk otomasi. Untuk membuat password acak 14 karakter yang dicetak sekali, gunakan `--generate`.
- Memakai `--password` tetap didukung, tetapi CLI mencetak peringatan ke stderr karena password terlihat di daftar proses dan riwayat shell. Hindari menyimpannya di skrip/riwayat.
- Jika tidak menyebut `--role`, peran default `add` adalah `admin` — **sebutkan `--role viewer`** bila akun hanya untuk memantau.
- Username: 2–32 karakter, hanya huruf, angka, titik, garis bawah, atau tanda hubung. Password 8–200 karakter dan tidak boleh sama dengan username (akun lama dengan hash password lama tetap bisa login).
- Admin terakhir tidak bisa diturunkan perannya atau dihapus.
- Mengganti password lewat `user passwd` langsung memutus semua sesi aktif pengguna tersebut di server yang sedang berjalan; browser akan diarahkan kembali ke layar login (SSE mengirim event `expired`).
- Setiap perubahan pengguna via CLI (`add`, `passwd`, `role`, `remove`) berhasil maupun gagal dicatat ke `data/audit.log` (`user.add`, `user.passwd`, `user.role`, `user.remove`) tanpa password atau hash.
- Sesi login disimpan di memori server (sengaja untuk alat LAN ini, default berlaku 12 jam absolut) — setelah server di-restart semua pengguna perlu login ulang.

Contoh menambah operator dan penonton:

```powershell
node cli.js user add budi --role admin
# masukkan password saat diminta (tersembunyi)
$env:HV_PASSWORD = 'LihatSaja123'; node cli.js user add siti --role viewer; Remove-Item Env:HV_PASSWORD
node cli.js user add acak --role viewer --generate
```

---

## Cara Pakai UI

- **Login** — masukkan username & password. Percobaan gagal dibatasi 8 kali per 10 menit per IP dan 10 kali per 15 menit per username. Ganti password sendiri mempertahankan sesi saat ini dan memutus sesi lain; reset password oleh admin atau perubahan via CLI memutus semua sesi pengguna tersebut.
- **Sidebar** — navigasi antarhalaman: **Dashboard**, **Daftar VM**, **Jaringan**, **Images**, **Pengguna**, dan **Settings** (tiga terakhir hanya admin). Sidebar transparan menyatu dengan latar aplikasi, sementara konten tampil dalam kanvas kartu membulat yang mengambang; pil oranye menandai halaman aktif. Sidebar dapat diciutkan lewat tombol di bagian bawah; di layar sempit menjadi menu geser yang dibuka lewat tombol menu di Topbar. Alamat halaman memakai hash (`#dashboard`, `#vms`, `#network`, `#images`, `#users`, `#settings`) sehingga bisa di-bookmark dan tombol Back browser bekerja.
- **Topbar** — judul aplikasi + nama host, indikator koneksi **Live / Menyambung… / Terputus**, jumlah pengguna online (arahkan kursor untuk melihat daftar nama & peran), nama & peran Anda, serta menu pengguna (**Ganti Password** dan **Keluar**).
- **Dashboard** — status host + OS/uptime, empat tile ringkasan (Running VMs, Host CPU, Host memory, **Storage C:** dengan `free of total` drive C:), kartu **Storage volumes** berisi pemakaian tiap volume fixed (persen, bar, `free of total`, merah bila ≥90%, diurutkan dari pemakaian tertinggi), daftar VM prioritas (VM yang tidak Running di atas, maks. 5, tombol **Create VM** untuk admin), dan **Recent activity** (4 entri terakhir; unduh CSV/JSON, Show more).
- **Daftar VM** — pencarian nama/IP/switch/catatan, filter status, pengurutan, mode pilih untuk aksi massal (admin), tombol **Buat VM** (admin), dan kartu VM.
- **Kartu VM** - ilustrasi monitor berwarna sesuai status (Running, Paused, Saved, Off, atau transisi), ikon OS tamu (Windows/Linux) bila terdeteksi lewat KVP Exchange, status, pemakaian CPU, **Memori terpasang** (`memoryAssigned` dari Hyper-V, `-` bila belum terpasang), switch + IP, uptime, serta tombol aksi kontekstual sesuai status VM. OS tamu hanya tersedia saat guest hidup dengan Integration Services aktif; VM Off atau tanpa KVP tetap tampil dengan ikon status. Klik tombol Details untuk membuka panel detail.
- **Panel detail (drawer)** — tombol aksi lengkap berlabel, informasi VM (memori startup, Dynamic Memory, memori terpasang, Secure Boot & boot pertama untuk Gen 2), grafik tren CPU VM 15 menit, checkpoint (terapkan/hapus/buat), disk & DVD, adapter jaringan + IP. Selalu tersinkron dengan perubahan dari pengguna lain.
- **Edit Konfigurasi (admin)** - tombol **Edit Konfigurasi** di drawer membuka formulir untuk mengubah nama VM (rename), CPU, memori statis/dinamis, catatan, aksi start/stop otomatis, checkpoint otomatis, daftar adapter jaringan (pindah switch, tambah, hapus; maksimal 8 adapter), attach/detach ISO, serta khusus VM Gen 2: Secure Boot, template sertifikat, dan perangkat boot pertama. Perubahan CPU, memori, nama, firmware/boot, serta tambah/hapus adapter jaringan wajib VM **Off**; pindah switch adapter existing dan field lain bisa diubah saat VM berjalan.
- **Pengguna (admin)** — halaman untuk menambah pengguna, mengubah peran admin/viewer, reset password, dan menghapus pengguna. Akun viewer tidak melihat menu ini dan diarahkan ke Dashboard bila membuka `#users`.
- **Images (admin)** — menampilkan image `.vhdx` yang tersedia di subfolder `Images` milik storage root, dengan root folder ditampilkan sekali di atas daftar; tiap baris berisi nama image, ukuran dan waktu modifikasi, plus tombol **Deploy** yang membuka halaman Create VM dengan image terpilih. Aplikasi menyalin image menjadi disk baru dan tidak mengubah file master. Penyalinan image besar (mis. 9 GB) bisa memakan beberapa menit; job tetap berjalan di latar belakang dengan batas waktu 30 menit.
- **Settings (admin)** — mengatur satu storage root Hyper-V. Aplikasi menampilkan preview lalu membuat subfolder `VMs`, `Virtual Hard Disks`, dan `Images`, memvalidasi volume lokal tetap, dan menerapkan dua folder pertama sebagai default host. Viewer tidak dapat membuka `#settings`; perubahan default hanya berlaku untuk VM baru.
- **Buat VM** — tombol **Buat VM** membuka halaman penuh Create VM (breadcrumb kembali ke halaman asal, kartu seksi tersusun vertikal satu kolom penuh, footer berisi checkbox start dan tombol Cancel/Create/Deploy; Escape menutup form). Pilih **Blank disk** (default) untuk instalasi manual, atau pilih image untuk menyalin disk yang sudah disiapkan. Lokasi konfigurasi VM dan VHDX mengikuti default Hyper-V dari halaman Settings; form tidak meminta path. Untuk VM Generasi 2 tersedia kartu **Firmware** berisi opsi **Secure Boot** dan template: `Microsoft Windows` (default), `Microsoft UEFI Certificate Authority` untuk Linux, atau matikan Secure Boot. ISO installer Gen 2 harus mendukung boot UEFI; Gen 1 memakai ISO BIOS biasa.
- **Konfirmasi** — aksi berisiko (Shutdown, Turn Off, Restart, Reset, Hapus VM, Terapkan/Hapus Checkpoint) selalu meminta konfirmasi. `Reset` = hard reset (setara tombol reset fisik, `Restart-VM -Type Reset`); `Restart` = shutdown rapi melalui integration services lalu dinyalakan kembali; `Shutdown` = kirim perintah shutdown ke guest OS; `Turn Off` = matikan paksa.

### Aksi yang tersedia per status VM

| Aksi | Status VM yang diizinkan | Catatan |
| --- | --- | --- |
| Start | Off, Saved | |
| Shutdown | Running | Perintah shutdown ke guest OS (butuh integration services aktif). |
| Turn Off | Running, Paused, Saved | Paksa; data guest belum tersimpan bisa hilang. |
| Restart | Running | Shutdown rapi (tunggu Off) lalu Start; timeout 120 detik. |
| Reset | Running, Paused | Hard reset. |
| Pause | Running | |
| Resume | Paused | |
| Save | Running, Paused | Simpan state VM ke disk. |
| Checkpoint | Berbagai status | VM berjalan dijeda sesaat saat membuat checkpoint. |
| Hapus VM | Off | Opsional hapus file VHDX/VHD milik VM. Penghapusan dibatalkan bila disk masih direferensikan VM/snapshot lain. |
| Terapkan Checkpoint | Berbagai status | Jika VM berjalan, Hyper-V me-restart VM ke kondisi checkpoint. |

Status transisi Hyper-V (`Starting`, `Stopping`, `Pausing`, `Resuming`, `Saving`, `PausedCritical`, `SavedCritical`) ditampilkan apa adanya dan tombol aksi disembunyikan sampai status stabil.

### Batas validasi input

Nilai batas berikut didefinisikan di `src/limits.js` dan dipakai juga oleh validasi PowerShell (`scripts/ops.ps1`):

| Field | Batas |
| --- | --- |
| Nama VM | 1–100 karakter; tidak boleh mengandung `\ / : * ? " < > \|` dan tidak boleh hanya berisi titik |
| Generasi VM | 1 atau 2 |
| Jumlah CPU virtual | bilangan bulat 1–240 (dan tidak melebihi jumlah prosesor logis host) |
| Memori startup | bilangan bulat 32–4.194.304 MB |
| Memori dinamis (minimum/maksimum) | minimum minimal 32 MB, maksimum maksimal 4.194.304 MB, maksimum ≥ minimum, startup di antara keduanya |
| Ukuran disk | bilangan bulat 1–65.536 GB |
| Lokasi penyimpanan | maksimal 500 karakter |
| Storage root | maksimal 400 karakter; path absolut pada volume lokal tetap, mis. `D:\Hyper-V` |
| ID image | maksimal 160 karakter; dipilih dari katalog Images, bukan path bebas |
| Nama virtual switch | maksimal 100 karakter |
| Nama adapter jaringan | maksimal 100 karakter |
| Jumlah adapter jaringan | 1–8 adapter per VM |
| Lokasi ISO | maksimal 500 karakter |
| Catatan VM | maksimal 1.000 karakter |
| Template Secure Boot | `MicrosoftWindows`, `MicrosoftUEFICertificateAuthority`, atau `OpenSourceShieldedVM` (Gen 2) |
| Urutan boot | 1–4 perangkat unik dari `HardDrive`, `DvdDrive`, `Network` (Gen 2) |
| Nama checkpoint | maksimal 100 karakter |
| ID checkpoint | maksimal 80 karakter |
| Nama virtual switch | 1–100 karakter; tanpa `\ / : * ? " < > |`, tidak diawali/diakhiri spasi |
| Tipe virtual switch | `External`, `Internal`, atau `Private` |
| Network adapter switch | nama adapter fisik host maksimal 100 karakter (wajib untuk `External`) |
| Host IP switch Internal | IPv4 valid dan bukan alamat network/broadcast untuk prefix-nya |
| Prefix length host | bilangan bulat 8–30 |
| Range DHCP | wajib berada di subnet host, hanya alamat usable, start ≤ end, tidak memuat IP host, maksimal 1024 alamat |
| Lease time DHCP | bilangan bulat 300–2.592.000 detik (default 86.400) |
| DNS server untuk VM | maksimal 3 alamat IPv4; saat NAT + DNS forwarder aktif dipaksa `[IP host]` |
| NAT switch Internal | hanya switch Internal non-reserved di host lokal; `nat.enabled` boolean; `nat.dnsForwarder` boolean (default `true` bila NAT aktif); `nat.dnsUpstreams` maksimal 3 IPv4 unik dan bukan IP host switch |
| Gateway VM saat NAT aktif | dipaksa sama dengan IP host switch |
| Resize disk | angka bulat 1–65.536 GB dan harus lebih besar dari ukuran saat ini |

### Kode error terstruktur

Respons error dari PowerShell (`scripts/agent.ps1` dan `scripts/ops.ps1`) menyertakan field `code` di samping `error`. Node memetakan kode tersebut ke status HTTP secara konsisten:

| Kode | HTTP | Arti |
| --- | --- | --- |
| `INVALID_INPUT` | 400 | Validasi input gagal |
| `NOT_FOUND` | 404 | VM, checkpoint, switch, folder, atau ISO tidak ditemukan |
| `CONFLICT` | 409 | VM sudah ada, state tidak mengizinkan, atau aksi sedang berjalan |
| `PERMISSION` | 403 | Akses ditolak / server kurang hak Hyper-V |
| `TIMEOUT` | 504 | Operasi melewati batas waktu |
| `INTERNAL` | 500 | Kegagalan lain yang tidak terklasifikasi |

---

## Multi-Pengguna, Konkurensi & Keamanan

### Konkurensi

- Setiap VM punya **kunci aksi** di server. Saat pengguna A menjalankan aksi, pengguna B melihat indikator *"… oleh A sedang berjalan…"* di kartu & panel detail, dan tombol B dinonaktifkan.
- Bila B tetap mengirim permintaan (mis. dari tab lama), server menolak dengan **HTTP 409** berisi nama pengguna dan aksi yang sedang berjalan.
- Pembuatan VM dengan nama yang sama secara bersamaan juga dicegah (409), termasuk saat pembuatan berjalan di latar belakang.
- Deploy VM memakai job latar belakang per host: `POST /api/vms/jobs` (admin, 202 `{ job }`), `GET /api/vms/jobs` (daftar job host tersebut), dan event SSE `jobs` / `job`. Endpoint lama `POST /api/vms` tetap sinkron (`201`) untuk kompatibilitas.
- Status divisi ke semua klien lewat SSE: event `state`, `presence`, `activity`, `vm-event`, `jobs`/`job`, dan `expired` bila sesi berakhir.

### Keamanan

- Password di-hash **scrypt** dengan salt acak; verifikasi memakai perbandingan timing-safe. Kebijakan password baru minimal 8 karakter, maksimal 200, dan tidak boleh sama dengan username; hash lama tetap diterima saat login.
- Sesi memakai token acak 256-bit di cookie **HttpOnly, SameSite=Lax** (opsional `Secure` untuk HTTPS). Sesi disimpan di memori (keputusan sadar untuk alat LAN): TTL absolut dari `sessionTtlHours` (default 12 jam), hilang saat restart.
- Invalidasi sesi: sesi menyimpan stamp kredensial; di setiap request dan heartbeat SSE, stamp dibandingkan dengan `passwordHash`/`passwordChangedAt` pengguna terbaru. Ganti password lewat CLI, perubahan manual `users.json`, atau penghapusan pengguna langsung memutus sesi tersebut dan mengirim event `expired` (HTTP 401 pada request berikutnya). Peran tetap dibaca fresh dari `users.json`.
- Semua request pengubah data (`POST`/`PATCH`/`PUT`/`DELETE`) wajib menyertakan header `X-Requested-With: hyperv-web` dan dicek Origin-nya (mitigasi CSRF).
- Header keamanan: CSP ketat (`script-src 'self'`), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. Semua data dinamis di-escape sebelum masuk HTML.
- Rate limit login: 8 kegagalan per 10 menit per IP **dan** 10 kegagalan per 15 menit per username valid (tanpa membedakan huruf besar/kecil), dengan pesan 429 generik. Username yang tidak memenuhi format 2–32 karakter tetap dihitung pada limiter IP tetapi tidak membuat key pada Map username. Map penghitung dibersihkan berkala di heartbeat dan dibatasi maksimum 1000 entri per jenis agar banyak IP/username palsu tidak menumbuhkan memori tanpa batas.
- `trustProxy`: hanya aktifkan di belakang reverse proxy tepercaya. Bila `trustedProxies` diisi (daftar IP atau CIDR IPv4, mis. `["127.0.0.1", "10.0.0.0/24"]`), `X-Forwarded-For` hanya dipercaya bila koneksi datang dari proxy tersebut dan rantai dibaca dari kanan melewati hop tepercaya. Jika `trustProxy: true` tanpa `trustedProxies`, seluruh header `X-Forwarded-For` dipercaya — jangan pakai konfigurasi itu di luar proxy tepercaya.
- Path static file dinormalisasi dan dibatasi di dalam folder `dist/`.
- Peran dicek di server pada setiap endpoint (viewer tidak bisa sekadar menyembunyikan tombol).
- Audit log di `data/audit.log` (format JSON Lines) dan file pengguna `data/users.json` bersifat sensitif — batasi izin folder `data/`.
- Audit log berotasi otomatis berdasarkan ukuran (`auditMaxBytes`, default 5 MB) dan jumlah file (`auditMaxFiles`, default 3 = log aktif + backup `.1`, `.2`). Saat startup hanya ekor file aktif yang dibaca, penulisan memakai antrean async agar tidak memblokir event loop, dan shutdown mem-flush antrean. CLI hanya append ke log aktif (rotasi dimiliki server); aksi `user add/passwd/role/remove` dicatat sebagai `user.*` dengan peran `system` tanpa pernah menyertakan password atau hash.

### Mengakses dari internet? Jangan buka port HTTP mentah-mentah

UI ini dirancang untuk **jaringan lokal/terpercaya** dan berjalan di HTTP biasa. Untuk akses dari internet, gunakan salah satu:

1. **VPN / Tailscale / WireGuard** (paling disarankan) lalu akses seperti biasa lewat IP privat.
2. **Reverse proxy HTTPS** (Caddy, Nginx, IIS ARR) di depan aplikasi:
   - bind server ke `--host 127.0.0.1` (atau `-BindAddress 127.0.0.1`),
   - proxy ke `http://127.0.0.1:8787` dan terminasi TLS di proxy,
   - set `"cookieSecure": true` dan `"trustProxy": true` di `config.json`, plus `"trustedProxies": ["127.0.0.1"]` (atau subnet proxy Anda) agar hanya proxy tersebut yang boleh mengisi `X-Forwarded-For`,
   - pastikan dukungan SSE (`proxy_buffering off;` di Nginx, atau header `X-Accel-Buffering: no` sudah dikirim aplikasi).
3. Jangan melakukan port-forward router langsung ke port 8787 tanpa TLS dan pembatasan akses.

---

## Konfigurasi (`config.json`)

File `config.json` dibuat otomatis saat pertama kali server dijalankan (contoh ada di `config.example.json`). Edit lalu restart server.

| Kunci | Default | Keterangan |
| --- | --- | --- |
| `host` | `"0.0.0.0"` | Alamat bind. `0.0.0.0` = semua antarmuka (bisa diakses LAN); `127.0.0.1` = lokal saja. |
| `port` | `8787` | Port HTTP. |
| `pollIntervalMs` | `3000` | Interval polling status Hyper-V (1000–60000 ms). |
| `metricsIntervalMs` | `15000` | Jarak antar sampel riwayat metrik CPU/memori (5000–300000 ms). 240 sampel × 15 dtk = 1 jam riwayat. |
| `sessionTtlHours` | `12` | Umur sesi login (jam). |
| `cookieSecure` | `false` | Set `true` bila diakses lewat HTTPS. |
| `trustProxy` | `false` | Percayai header `X-Forwarded-For` dari reverse proxy (untuk IP di audit log & rate limit). Hanya aktifkan di belakang proxy tepercaya. |
| `trustedProxies` | `[]` | Daftar IP/CIDR IPv4 proxy tepercaya, mis. `["127.0.0.1", "10.0.0.0/24"]`. Bila diisi, `X-Forwarded-For` hanya dipakai bila koneksi berasal dari proxy dalam daftar. |
| `auditMaxBytes` | `5242880` | Ukuran maksimum satu file audit log sebelum rotasi (5 MB; clamp 64 KB-100 MB). |
| `auditMaxFiles` | `3` | Jumlah total file audit yang dipertahankan termasuk file aktif (`audit.log`, `.1`, `.2`; clamp 1-20). |
| `hosts` | `[]` (fallback satu host `local`) | Daftar host Hyper-V. Setiap host berisi `id` (huruf/angka/`_`/`-`, maks. 32), `name`, `type` (`local` / `winrm`), dan opsi khusus tipe. |
| `defaultHostId` | host pertama | Host default untuk alias endpoint lama (`/api/state`, `/api/vms/...`, dll.). |

Argumen CLI `--port` / `--host` menimpa nilai di `config.json`.

### Multi-Host

Jika `config.json` lama tidak memiliki `hosts`, aplikasi otomatis membuat satu host `local` dan berperilaku sama seperti versi single-host. Untuk beberapa host:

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

- **`local`** - agent PowerShell lokal (perilaku lama).
- **`winrm`** - server menjalankan `Invoke-Command -ComputerName <computerName>` ke host target memakai modul Hyper-V di host tersebut (lihat `scripts/winrm.ps1`). `computerName` wajib; `useSsl`, `port`, `username`, `password` atau `passwordEnv`, dan `authentication` opsional. Kredensial tidak pernah dikirim ke frontend/API/audit/log; `/api/hosts` hanya mengembalikan metadata dan status kesehatan.

Prasyarat WinRM di host target: aktifkan `Enable-PSRemoting -Force`, gunakan akun dengan hak **Hyper-V Administrators**/Administrator yang diizinkan lewat WinRM, atur listener SSL bila `useSsl: true`, dan untuk host non-domain atur `TrustedHosts` di server. Batasi izin baca `config.json` atau gunakan `passwordEnv` agar password tidak tersimpan di file. Detail keputusan desain dan trade-off ada di `Docs/15.Dukungan Multi-Host/keputusan.md`.

API multi-host: `GET /api/hosts`, `GET /api/hosts/:hostId/state`, `/api/hosts/:hostId/vms/...`, `/api/hosts/:hostId/metrics`, `/api/hosts/:hostId/activity`, `/api/hosts/:hostId/events` (SSE terfilter), dan `GET /api/activity?host=<id>`. Endpoint lama tetap mengarah ke host default. Event SSE `/api/events` memuat envelope `hostId`; lock memakai key `hostId:vmName`; entri audit aksi VM mencatat field `host`.

API virtual switch: `GET /api/switches` (alias `/api/hosts/:hostId/switches`) mengembalikan `{ switches, hostNetworkSuggestion? }`; tiap switch tetap memuat field lama dan ditambah `hostAdapter`, `dhcp` (status, alasan, konfigurasi, lease aktif), serta `nat` (`supported`, `enabled`, `running`, `status`, `reason`, `error`, `ruleName`, `network`, `config`, `dnsForwarder`). `POST /api/switches` menerima field opsional `hostNetwork` `{ ipAddress, prefixLength, nat, dhcp }` untuk switch Internal, dan `PUT /api/switches/:name/host-network` mengatur ulang IP adapter host + NAT + pool DHCP. Bentuk `nat`: `{ enabled, dnsForwarder, dnsUpstreams }`; `PUT` bersifat replace sehingga tanpa `nat` berarti NAT dinonaktifkan (rule NetNat lama milik switch dihapus). `hostNetworkSuggestion` menyertakan default `nat: { enabled: false, dnsForwarder: true, dnsUpstreams: [] }`. Endpoint switch hanya untuk admin pada request pengubah data.

> Jika `host` diisi `0.0.0.0` atau `::` sementara `cookieSecure` masih `false`, server mencetak peringatan di konsol karena trafik HTTP tidak terenkripsi.

Folder `data/` berisi:

- `users.json` — akun pengguna & hash password (dibuat saat pertama run / lewat CLI).
- `audit.log` — catatan audit JSON Lines aktif (login, logout, aksi VM, checkpoint, error, aksi pengguna CLI).
- `audit.log.1`, `audit.log.2`, … — file audit hasil rotasi (maksimal `auditMaxFiles` total file). Salin folder `data/` bila perlu backup sebelum file lama terbuang oleh rotasi.

Batasi izin folder `data/` agar hanya akun yang menjalankan server dan administrator yang bisa membacanya. Contoh di PowerShell (jalankan sekali; `S-1-5-18` = SYSTEM, `S-1-5-32-544` = Administrators):

```powershell
icacls data /inheritance:r /grant:r "$env:USERNAME:(OI)(CI)F" /grant:r "*S-1-5-18:(OI)(CI)F" /grant:r "*S-1-5-32-544:(OI)(CI)F"
```

---

## Troubleshooting

| Gejala | Penyebab & solusi |
| --- | --- |
| Banner **"You do not have the required permission…"** / "Hyper-V tidak dapat diakses" | Server tidak berjalan sebagai Administrator atau akun tidak berwenang atas Hyper-V. Jalankan `.\start.ps1` dan setujui UAC, atau tambahkan akun ke grup **Hyper-V Administrators**. |
| **"Modul Hyper-V gagal dimuat"** di konsol | Role Hyper-V belum terpasang/aktif. Cek di PowerShell Administrator: `Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All` (Windows client) atau `Get-WindowsFeature Hyper-V` (Server), lalu aktifkan dan restart. |
| Komputer lain tidak bisa membuka `http://IP:8787` | (1) Pastikan satu jaringan & IP benar (`ipconfig`). (2) Firewall: aturan dibuat hanya untuk profil **Private/Domain**; jika jaringan Windows berstatus **Public**, ubah ke Private atau buat aturan inbound TCP 8787 manual. Cek aturan: `Get-NetFirewallRule -DisplayName 'HyperV Web Manager*'`. (3) Coba `curl http://localhost:8787` dari server. |
| **Port sudah dipakai** | Jalankan dengan port lain: `.\start.ps1 -Port 9000` atau ubah `config.json`. |
| Script `start.ps1` diblokir execution policy | Jalankan `powershell -ExecutionPolicy Bypass -File .\start.ps1`. |
| Lupa password admin / tidak bisa login | Saat server berhenti: `node cli.js user passwd admin` lalu ketik password baru saat diminta (tersembunyi), atau pakai `HV_PASSWORD`. Jika file pengguna rusak/hilang, hapus `data/users.json` saat server berhenti lalu jalankan lagi untuk membuat admin acak baru. |
| Pesan **"Frontend belum di-build"** / `dist/index.html` tidak ditemukan | Jalankan `npm install` lalu `npm run build` (atau `.\start.ps1` yang menawarkan build otomatis), kemudian jalankan server lagi. |
| Node.js terlalu lama/tidak didukung | `start.ps1` dan `server.js` hanya menerima Node.js `^20.19.0` atau `>=22.12.0`. Upgrade dari <https://nodejs.org>. |
| **"Terlalu banyak percobaan login yang gagal"** (HTTP 429) | Batas 8 kegagalan/10 menit per IP atau 10 kegagalan/15 menit per username. Tunggu jendela waktu berakhir, atau restart server untuk mereset penghitung di memori (map juga dipangkas otomatis dan dibatasi 1000 entri). |
| Semua pengguna logout sendiri setelah server di-restart | Normal: sesi disimpan di memori server. Login kembali. |
| **Shutdown** tidak mematikan VM | Guest OS tidak merespons perintah shutdown (integration services belum aktif / OS belum siap). Gunakan **Turn Off** bila terpaksa, atau instal/aktifkan Integration Services di guest. |
| Kartu/detail VM menampilkan **"Tidak ada IP"** padahal VM berjalan | Hyper-V hanya menerima IP dari guest lewat integration service **Key-Value Pair Exchange (KVP)**; aplikasi menambahkan cadangan dari tabel ARP/neighbor host untuk switch eksternal. Jika tetap kosong, pastikan KVP aktif dan berjalan di guest: Windows → service **Hyper-V Data Exchange Service** (`vmickvpexchange`); Linux → `hv_kvp_daemon` (paket `linux-tools-virtual` / `linux-cloud-tools-virtual`). Pada switch internal tanpa gateway/IP host, ARP juga tidak tersedia. |
| VM di switch Internal tidak mendapat IP dari DHCP bawaan | (1) Pastikan server berjalan sebagai Administrator agar bisa mengatur IP adapter host dan aturan firewall UDP 67/53; (2) cek kolom **DHCP** di halaman Jaringan: status harus **Running** (bila **Blocked**, hentikan DHCP server lain yang memakai alamat host tersebut; bila **Error**, baca pesan alasannya); (3) pastikan adapter VM terhubung ke switch yang benar dan guest memakai DHCP; (4) firewall Windows harus mengizinkan UDP 67 (dibuat otomatis oleh `start.ps1` / saat menyimpan host network ber-DHCP); (5) host WinRM tidak mendukung DHCP bawaan. |
| VM di switch Internal bisa ping host tetapi tidak bisa internet / DNS gagal | (1) Pastikan server berjalan sebagai Administrator (butuh `New-NetNat`/`Remove-NetNat`); (2) cek kolom **NAT** di halaman Jaringan: harus **Running** — bila **Error** dan menyebut rule tidak aktif, buka **Host network** lalu simpan ulang untuk membuat ulang rule; bila ada konflik prefix dengan NetNat lain, pesan menyebut nama rule tersebut; (3) firewall Windows harus mengizinkan UDP 53 (`HyperV Web Manager DNS`, dibuat otomatis oleh `start.ps1` atau saat menyimpan Host network dengan NAT + DNS forwarder); (4) di host jalankan `Get-NetNat`, `Get-NetFirewallRule -DisplayName 'HyperV Web Manager DNS'`, dan `Get-NetUDPEndpoint -LocalPort 53`; listener DNS harus ada di IP host switch; (5) di guest perbarui lease (`dhclient -r; dhclient` atau restart network) agar route default dan DNS = IP host switch; (6) cek `Get-DnsClientServerAddress` host masih berisi DNS asli — aplikasi tidak pernah mengubah gateway/DNS host; (7) NAT hanya IPv4, tidak ada port forwarding masuk dari LAN, dan host WinRM tidak mendukung NAT. |
| Konfigurasi host network/lease tidak tersimpan setelah restart | Konfigurasi host network dan lease disimpan di `data/switch-network.json` (atau folder `HV_DATA_DIR`). Pastikan folder dapat ditulis oleh akun yang menjalankan server. |
| Deploy dari image gagal **timeout** saat menyalin disk | Penyalinan file VHDX image berjalan di latar belakang (batas 30 menit). Jika proses terpaksa dihentikan, periksa apakah VM sempat dibuat; file `<nama>.vhdx` parsial di folder VHD dan folder `CloudInit\<nama>` bisa tertinggal dan harus dihapus manual sebelum mencoba lagi dengan nama yang sama. |
| **Restart** gagal / timeout | Guest tidak selesai shutdown dalam 120 detik. Periksa guest, atau gunakan Reset/Turn Off lalu Start. |
| Aksi ditolak **409** padahal Anda merasa tidak ada yang menjalankan | Ada pengguna lain yang sedang memproses VM tersebut (lihat indikator di kartu/panel detail). Tunggu sampai selesai. |
| Host WinRM menampilkan **offline** / `PERMISSION` | Periksa `Enable-PSRemoting`, akun ada di **Hyper-V Administrators** dan diizinkan WinRM, `TrustedHosts` (non-domain) atau sertifikat/`useSsl`, dan `passwordEnv` sudah terisi di proses server. Pesan error per host tampil di banner saat host dipilih dan di `GET /api/hosts`. |
| Aplikasi terasa lambat memperbarui status | Status di-poll tiap 3 detik; ubah `pollIntervalMs` di `config.json` (minimal 1000). Polling tiap host independen sehingga host lambat tidak menahan host lain. |

---

## Struktur Proyek

```text
hyperv-manager/
├─ server.js            # Entry point HTTP server + CLI (--port, --host)
├─ cli.js               # Manajemen pengguna (add/list/passwd/role/remove)
├─ start.ps1            # Helper Windows: cek Node/build, elevasi UAC, firewall, jalankan server
├─ config.example.json  # Contoh konfigurasi
├─ DESIGN.md            # Arah desain & alasan keputusan visual
├─ eslint.config.js     # Konfigurasi ESLint backend + frontend
├─ .github/workflows/ci.yml # CI: lint, test, build + cek sinkronisasi dist
├─ Docs/                # Roadmap milestone (ard.md + task.md) dan Docs/audit/
├─ scripts/
│  ├─ agent.ps1         # Agent PowerShell persisten (JSON-line) + one-shot WinRM: snapshot, details, switches (+hostAdapter), adaptermap, natrules, aksi cepat
│  ├─ ops.ps1           # Operasi panjang/atomik: restart graceful, checkpoint, create/delete VM, storage settings, switch host network/NAT
│  ├─ winrm.ps1         # Runner WinRM Invoke-Command untuk host remote
├─ src/
│  ├─ app.js            # Routing HTTP, SSE, autentikasi/CSRF/CSP, static files
│  ├─ manager.js        # Pola pikir state, lock per-VM (hostId:vmName), validasi, audit
│  ├─ hosts.js          # HostRegistry, factory createService, MultiHostManager
│  ├─ dhcp.js           # Parser/pembentuk paket DHCPv4 + DhcpServer bawaan
│  ├─ dns.js            # DNS forwarder UDP 53 bawaan (DnsForwarder) untuk switch Internal ber-NAT
│  ├─ switch-network.js # Penyimpanan konfigurasi IP host/NAT/DHCP per switch, lease, dan status
│  ├─ metrics.js        # Ring buffer riwayat metrik host/VM + parser rentang
│  ├─ hyperv.js         # Jembatan Node -> PowerShell (agent lokal + WinrmService)
│  ├─ auth.js           # Hash scrypt, UserStore, SessionStore
│  ├─ audit.js          # Audit log JSONL berotasi + ring buffer & antrean tulis async
│  ├─ limits.js         # Batas validasi input yang dipakai Node & PowerShell
│  └─ config.js         # Path, versi dari package.json, dan pemuatan konfigurasi
├─ test/                # Unit + integration test (node:test), memakai data sementara
├─ web/                 # Sumber frontend React + Astryx (Vite)
│  ├─ index.html
│  ├─ public/favicon.svg
│  └─ src/
│     ├─ main.jsx        # Entry: tema Astryx (netral, gelap) + CSS
│     ├─ App.jsx         # Layar boot, login, atau aplikasi
│     ├─ store.js        # State store: sesi, navigasi halaman, SSE, aksi VM, modal
│     ├─ navigation.js   # Daftar halaman, parser hash, guard akses peran
│     ├─ api.js          # fetch wrapper + header CSRF
│     ├─ constants.js    # Metadata status, filter, label aksi
│     ├─ format.js       # Format byte, waktu, uptime, persen
│     ├─ metricChart.js    # Geometri grafik tren (path SVG, ringkasan)
│     ├─ reconcile.js    # Rekonsiliasi daftar VM agar referensi stabil
│     ├─ styles/app.css  # Penyesuaian layout di atas token tema Astryx
│     ├─ components/     # TopBar, SideBar, StatsCards, VmGrid/VmCard, VmDrawer, Modals, dll.
│     ├─ pages/          # DashboardPage, VmsPage, UsersPage, SettingsPage
│     └─ storagePaths.js # Penurunan path VM/VHD dari storage root
├─ dist/                 # Hasil build Vite (di-commit; disajikan server)
├─ vite.config.js        # Build ke ../dist, dev server + proxy /api
└─ data/                 # Dibuat saat runtime: users.json, audit.log (jangan di-commit)
```

---

## Pengujian

Project memakai test runner bawaan Node (`node:test`), ESLint flat config, serta Pester untuk fungsi PowerShell. Test Node memakai layanan Hyper-V pengganti dan direktori sementara `mkdtemp`; test PowerShell hanya menjalankan parser dan mock cmdlet, sehingga tidak memerlukan VM nyata dan tidak menyentuh folder `data/`.

```powershell
npm test               # test unit + integration HTTP
npm run test:watch     # test mode watch saat mengembangkan
npm run test:powershell # Windows: sintaks agent/ops/winrm/start + Pester
npm run lint           # cek lint backend + frontend
npm run lint:fix       # perbaiki error lint yang bisa otomatis
npm run build          # build ulang frontend ke dist/
npm run build:check    # build + gagal bila dist/ berubah/untracked
```

Test mencakup autentikasi/sesi, konfigurasi, audit log + rotasi, manajemen VM (validasi, lock 409, audit), storage settings (penurunan path, validasi root, API admin), normalisasi/parsing agent, ring buffer & endpoint riwayat metrik, geometri grafik tren, handler HTTP (login, CSRF, role, SSE, rate limit termasuk username tidak valid, header statis), aset statis, store/EventSource/navigasi URL, build check, versi Node, serta multi-host (HostRegistry, dua service uji in-memory, isolasi state/lock/error/audit, endpoint `/api/hosts/:hostId/...`, alias lama, dan SSE envelope `hostId`).

CI di `.github/workflows/ci.yml` menjalankan lint, test, dan build check pada Node `20.19.0`, `22.12.0`, dan `24`. Job Windows menjalankan test Node/mock PowerShell serta parser sintaks dan Pester tanpa operasi VM destruktif. Operasi Hyper-V nyata hanya diuji manual di host uji sesuai [prosedur verifikasi manual](Docs/18.Hardening%20dan%20Verifikasi%20Pra-Fitur/manual-verification.md).

Untuk mengarahkan data atau config ke lokasi lain (mis. saat pengujian manual), gunakan variabel lingkungan `HV_DATA_DIR` dan `HV_CONFIG_FILE`.

---

## Pengembangan Frontend

Dependensi sudah di-pin ke versi eksak (`@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@astryxdesign/cli` di `0.7.26`; React 19; Vite 8).

```powershell
npm install                 # sekali saja
npm run dev                 # Vite di http://localhost:5173 (proxy /api -> 127.0.0.1:8787)
npm run build               # build produksi ke dist/
npx astryx doctor --built dist
```

- Jalankan backend terpisah saat development: `node server.js` (port 8787), lalu buka `http://localhost:5173`.
- Kebijakan `dist/`: folder ini **tetap di-commit** agar deployment tanpa npm tetap jalan. Setelah mengubah kode di `web/`, jalankan `npm run build` dan commit `dist/`. Untuk memastikan build tidak tertinggal, `npm run build:check` membangun ulang lalu menjalankan `scripts/check-dist.mjs`; pemeriksaan memakai `git status --porcelain -- dist` sehingga perubahan tracked maupun aset untracked sama-sama menggagalkan build. CI menjalankan langkah yang sama.
- Arah desain dan alasan keputusan visual ada di `DESIGN.md`; laporan audit desain lama ada di `Docs/audit/`.
- Ikuti panduan Astryx di `AGENTS.md` (komponen Astryx, token tema, tanpa `<div>` mentah / warna hex). Ikon memakai `lucide-react`.

---

## Batasan Saat Ini

- **Tidak ada konsol VM tertanam** (VMConnect/noVNC) — untuk melihat layar/console VM gunakan Hyper-V Manager/VMConnect, RDP, atau SSH ke guest.
- Konfigurasi VM umum sudah bisa diubah lewat UI (CPU, memori, notes, automation, checkpoint, NIC/switch termasuk tambah/hapus adapter jaringan hingga 8 adapter, ISO, rename, serta Secure Boot/template/urutan boot Gen 2). Disk virtual bisa diperbesar saat VM Off, dan virtual switch host dikelola di halaman **Jaringan**. Menambah/menghapus adapter jaringan wajib VM Off; memindahkan switch adapter existing bisa saat VM berjalan. Belum ada: shrink disk, menambah/menghapus disk atau controller, mengubah tipe switch yang sudah ada, live migration, serta export/import VM.
- Multi-host mendukung host lokal dan remote via WinRM. Belum ada live migration/export-import VM antar-host, RBAC per host, atau manajemen kredensial host di UI (atur lewat `config.json`). Tiap request host WinRM membuka koneksi baru sehingga lebih lambat dibanding host lokal; host yang lambat/error terisolasi dan tidak memblokir host lain.
- Built-in DHCP server, NAT, dan DNS forwarder hanya berjalan untuk host lokal dan hanya mengelola pool/rule miliknya (`HVWM-<12 hex>`); host WinRM melaporkan ketiganya tidak didukung. Host adapter hanya diatur IP/prefix-nya; gateway/DNS host sendiri tidak pernah diubah. NAT hanya IPv4 dan tanpa port forwarding LAN fisik ke VM, NAT64/IPv6, atau cache DNS persisten; rule NetNat tetap ada di Windows saat server berhenti dan hanya dihapus saat NAT dimatikan atau switch dihapus. Switch sistem `Default Switch` dan `WSL (Hyper-V firewall)` tidak dapat dikonfigurasi dari aplikasi.
- Pembuatan VM: satu hard disk dinamis (VHDX), 1–8 adapter jaringan (masing-masing bisa dihubungkan ke virtual switch berbeda atau dibiarkan tidak terhubung), ISO opsional. Untuk Generasi 2 gunakan ISO yang mendukung UEFI.
- Semua operasi berjalan di bawah akun Windows yang menjalankan server (Administrator), bukan impersonasi per pengguna aplikasi.
- Sesi login hilang saat server di-restart — sesi memang sengaja disimpan di memori untuk alat LAN ini. Mengganti password atau menghapus pengguna langsung memutus sesi pengguna tersebut tanpa restart.

---

## Ringkasan Perintah

```powershell
# Mode nyata (UAC + firewall otomatis)
powershell -ExecutionPolicy Bypass -File .\start.ps1

# Frontend (hanya saat mengubah UI)
npm run dev                 # dev server Vite + proxy /api
npm run build               # build ulang dist/
npm run build:check         # build + pastikan dist/ sinkron dengan source

# Pengujian & kualitas kode
npm test
npm run lint

# Kelola pengguna
node cli.js user list
node cli.js user add <username> --role admin|viewer [--password <pw> | --generate]
node cli.js user passwd <username> [--password <pw> | --generate]
node cli.js user role <username> <admin|viewer>
node cli.js user remove <username>
```
