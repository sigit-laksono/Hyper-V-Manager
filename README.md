# HyperV Web Manager

Web UI lokal untuk mengendalikan **Microsoft Hyper-V** langsung dari browser: multi-pengguna secara bersamaan (real-time), dengan login, peran admin/viewer, kunci aksi per-VM, log aktivitas, dan antarmuka berbahasa Indonesia.

Frontend memakai **React 19 + Astryx design system (v0.7.26) + Vite** dan sudah di-build ke folder `dist/`. Menjalankan server tetap tanpa install apa pun (cukup Node.js + Windows PowerShell 5.1 yang sudah ada di Windows) — `npm` hanya dibutuhkan saat mengubah kode frontend.

---

## Fitur

- **Dashboard real-time** — status seluruh VM, beban CPU/RAM host, serta metrik CPU, memori, dan uptime tiap VM (diperbarui otomatis lewat Server-Sent Events/SSE).
- **Multi-pengguna berbarengan** — beberapa orang bisa membuka UI di waktu yang sama; perubahan status, kunci aksi, daftar pengguna online, dan feed aktivitas tersinkron ke semua layar.
- **Kunci per-VM (concurrency lock)** — bila satu pengguna sedang menjalankan aksi pada sebuah VM, pengguna lain melihat indikator "sedang diproses oleh …" dan permintaan kedua ditolak dengan pesan jelas (HTTP 409), bukan saling menimpa.
- **Kontrol VM lengkap** — Start, Shutdown (graceful), Turn Off (paksa), Restart (shutdown rapi lalu nyala lagi), Reset, Pause, Resume, Save.
- **Checkpoint / snapshot** — buat (nama bebas atau otomatis), terapkan (restore), dan hapus checkpoint.
- **Buat & hapus VM** — wizard pembuatan VM (generasi 1/2, CPU, memori statis/dinamis, ukuran disk, lokasi penyimpanan, virtual switch, ISO installer, langsung nyalakan atau tidak) serta hapus VM (opsional sekaligus file disk virtualnya).
- **Panel detail VM** — info lengkap, daftar checkpoint, hard disk & drive DVD/ISO, adapter jaringan + alamat IP.
- **Peran pengguna** — `admin` (kendali penuh) dan `viewer` (hanya melihat; semua tombol kendali disembunyikan dan ditolak server dengan HTTP 403).
- **Audit log & feed aktivitas** — setiap login, aksi VM, checkpoint, pembuatan/penghapusan VM, serta perubahan pengguna lewat CLI dicatat ke `data/audit.log` (JSON Lines, berotasi otomatis) dan tampil live di panel **Aktivitas**.
- **Pencarian & filter** — cari nama VM, filter berdasarkan status (Berjalan / Dijeda / Tersimpan / Mati).
- **Tampilan responsif** — nyaman di desktop maupun ponsel/tablet.
- **Mode demo** — data VM tiruan untuk mencoba UI tanpa hak Administrator dan tanpa menyentuh Hyper-V.

---

## Prasyarat

1. **Windows 10/11 Pro/Enterprise atau Windows Server** dengan fitur Hyper-V aktif (role/modul `Hyper-V` dan layanan `vmms` berjalan).
2. **Node.js 20 atau lebih baru** (diuji di Node.js 26) — <https://nodejs.org>.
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
| `-Demo` | Jalankan mode demo: tanpa elevasi UAC, tanpa firewall, data VM palsu. |
| `-NoFirewall` | Jangan membuat aturan firewall otomatis. |

Contoh:

```powershell
.\start.ps1 -Port 9000
.\start.ps1 -BindAddress 127.0.0.1
.\start.ps1 -Demo
```

### Menjalankan manual (sudah di PowerShell Administrator)

```powershell
node server.js                 # default 0.0.0.0:8787 (bisa diakses LAN)
node server.js --port 9000
node server.js --host 127.0.0.1
node server.js --help
```

> Jika dijalankan tanpa hak Administrator, server tetap hidup dan UI bisa dibuka, tetapi akan menampilkan banner error **"Hyper-V tidak dapat diakses"** dengan pesan izin dari Hyper-V. Jalankan lewat `start.ps1` atau PowerShell "Run as administrator".

---

## Mode Demo (tanpa Hyper-V / tanpa admin)

Ingin mencoba tampilan dan alur UI dulu?

```powershell
node server.js --demo
# atau
npm run demo
# atau
.\start.ps1 -Demo
```

Mode demo membuat 7 VM tiruan lengkap dengan checkpoint, disk, jaringan, dan simulasi delay aksi. Tidak ada perintah Hyper-V yang dijalankan. Akun dan data tetap memakai folder `data/` yang sama.

---

## Peran Pengguna & Manajemen Akun

| Peran | Kemampuan |
| --- | --- |
| `admin` | Melihat semua data, menjalankan semua aksi VM, checkpoint, buat VM, hapus VM. |
| `viewer` | Hanya melihat dashboard, detail VM, dan aktivitas. Semua aksi yang mengubah state ditolak server (403). |

Akun disimpan di `data/users.json` dengan password di-hash **scrypt** (tidak pernah disimpan sebagai teks biasa). Kelola pengguna lewat CLI berikut (boleh dijalankan saat server hidup — perubahan pengguna & peran langsung berlaku di server tanpa restart; muat ulang halaman agar tampilan peran di browser ikut diperbarui):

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

- **Login** — masukkan username & password. Percobaan gagal dibatasi 8 kali per 10 menit per IP dan 10 kali per 15 menit per username. Mengganti password memutus sesi aktif pengguna tersebut dan mengembalikan browser ke layar login.
- **Topbar** — indikator koneksi **Live / Menyambung… / Terputus**, jumlah pengguna online (arahkan kursor untuk melihat daftar nama & peran), label **Mode Demo** bila aktif, nama & peran Anda, serta tombol keluar.
- **Kartu ringkasan** — Total VM, VM Berjalan, Beban CPU Host, Memori Host Terpakai.
- **Pencarian & filter** — ketik nama VM di kotak cari; klik chip status untuk memfilter.
- **Kartu VM** — status, metrik CPU & memori, switch + IP, uptime, serta tombol aksi kontekstual sesuai status VM. Klik nama VM atau ikon panah untuk membuka panel detail.
- **Panel detail (drawer)** — tombol aksi lengkap berlabel, informasi VM, checkpoint (terapkan/hapus/buat), disk & DVD, adapter jaringan + IP. Selalu tersinkron dengan perubahan dari pengguna lain.
- **Aktivitas** — feed live semua aksi pengguna (termasuk yang gagal beserta alasannya).
- **Buat VM** — tombol **Buat VM** membuka formulir. Catatan: untuk VM Generasi 2, ISO installer harus mendukung boot UEFI; untuk Generasi 1, ISO BIOS biasa.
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
| Hapus VM | Off | Opsional hapus file VHDX/VHD milik VM. |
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
| Nama virtual switch | maksimal 100 karakter |
| Lokasi ISO | maksimal 500 karakter |
| Nama checkpoint | maksimal 100 karakter |
| ID checkpoint | maksimal 80 karakter |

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
- Pembuatan VM dengan nama yang sama secara bersamaan juga dicegah (409).
- Status divisi ke semua klien lewat SSE: event `state`, `presence`, `activity`, `vm-event`, dan `expired` bila sesi berakhir.

### Keamanan

- Password di-hash **scrypt** dengan salt acak; verifikasi memakai perbandingan timing-safe. Kebijakan password baru minimal 8 karakter, maksimal 200, dan tidak boleh sama dengan username; hash lama tetap diterima saat login.
- Sesi memakai token acak 256-bit di cookie **HttpOnly, SameSite=Lax** (opsional `Secure` untuk HTTPS). Sesi disimpan di memori (keputusan sadar untuk alat LAN): TTL absolut dari `sessionTtlHours` (default 12 jam), hilang saat restart.
- Invalidasi sesi: sesi menyimpan stamp kredensial; di setiap request dan heartbeat SSE, stamp dibandingkan dengan `passwordHash`/`passwordChangedAt` pengguna terbaru. Ganti password lewat CLI, perubahan manual `users.json`, atau penghapusan pengguna langsung memutus sesi tersebut dan mengirim event `expired` (HTTP 401 pada request berikutnya). Peran tetap dibaca fresh dari `users.json`.
- Semua request pengubah data (`POST`/`DELETE`) wajib menyertakan header `X-Requested-With: hyperv-web` dan dicek Origin-nya (mitigasi CSRF).
- Header keamanan: CSP ketat (`script-src 'self'`), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. Semua data dinamis di-escape sebelum masuk HTML.
- Rate limit login: 8 kegagalan per 10 menit per IP **dan** 10 kegagalan per 15 menit per username (tanpa membedakan huruf besar/kecil), dengan pesan 429 generik. Map penghitung dibersihkan berkala di heartbeat dan dibatasi maksimum 1000 entri per jenis agar banyak IP/username palsu tidak menumbuhkan memori tanpa batas.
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
| `sessionTtlHours` | `12` | Umur sesi login (jam). |
| `cookieSecure` | `false` | Set `true` bila diakses lewat HTTPS. |
| `trustProxy` | `false` | Percayai header `X-Forwarded-For` dari reverse proxy (untuk IP di audit log & rate limit). Hanya aktifkan di belakang proxy tepercaya. |
| `trustedProxies` | `[]` | Daftar IP/CIDR IPv4 proxy tepercaya, mis. `["127.0.0.1", "10.0.0.0/24"]`. Bila diisi, `X-Forwarded-For` hanya dipakai bila koneksi berasal dari proxy dalam daftar. |
| `auditMaxBytes` | `5242880` | Ukuran maksimum satu file audit log sebelum rotasi (5 MB; clamp 64 KB–100 MB). |
| `auditMaxFiles` | `3` | Jumlah total file audit yang dipertahankan termasuk file aktif (`audit.log`, `.1`, `.2`; clamp 1–20). |

Argumen CLI `--port` / `--host` menimpa nilai di `config.json`.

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
| Node.js terlalu lama | `start.ps1` dan `server.js` menolak Node.js di bawah versi 20. Upgrade dari <https://nodejs.org>. |
| **"Terlalu banyak percobaan login yang gagal"** (HTTP 429) | Batas 8 kegagalan/10 menit per IP atau 10 kegagalan/15 menit per username. Tunggu jendela waktu berakhir, atau restart server untuk mereset penghitung di memori (map juga dipangkas otomatis dan dibatasi 1000 entri). |
| Semua pengguna logout sendiri setelah server di-restart | Normal: sesi disimpan di memori server. Login kembali. |
| **Shutdown** tidak mematikan VM | Guest OS tidak merespons perintah shutdown (integration services belum aktif / OS belum siap). Gunakan **Turn Off** bila terpaksa, atau instal/aktifkan Integration Services di guest. |
| **Restart** gagal / timeout | Guest tidak selesai shutdown dalam 120 detik. Periksa guest, atau gunakan Reset/Turn Off lalu Start. |
| Aksi ditolak **409** padahal Anda merasa tidak ada yang menjalankan | Ada pengguna lain yang sedang memproses VM tersebut (lihat indikator di kartu/panel detail). Tunggu sampai selesai. |
| Aplikasi terasa lambat memperbarui status | Status di-poll tiap 3 detik; ubah `pollIntervalMs` di `config.json` (minimal 1000). |

---

## Struktur Proyek

```text
hyperv-manager/
├─ server.js            # Entry point HTTP server + CLI (--demo, --port, --host)
├─ cli.js               # Manajemen pengguna (add/list/passwd/role/remove)
├─ start.ps1            # Helper Windows: cek Node/build, elevasi UAC, firewall, jalankan server
├─ config.example.json  # Contoh konfigurasi
├─ DESIGN.md            # Arah desain & alasan keputusan visual
├─ eslint.config.js     # Konfigurasi ESLint backend + frontend
├─ .github/workflows/ci.yml # CI: lint, test, build + cek sinkronisasi dist
├─ Docs/                # Roadmap milestone (ard.md + task.md) dan Docs/audit/
├─ scripts/
│  ├─ agent.ps1         # Agent PowerShell persisten (JSON-line): snapshot, details, switches, aksi cepat
│  └─ ops.ps1           # Operasi panjang/atomik: restart graceful, checkpoint, create/delete VM
├─ src/
│  ├─ app.js            # Routing HTTP, SSE, autentikasi/CSRF/CSP, static files
│  ├─ manager.js        # Pola pikir state, lock per-VM, validasi, audit
│  ├─ hyperv.js         # Jembatan Node ↔ PowerShell (agent + ops)
│  ├─ demo.js           # Layanan tiruan untuk mode demo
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
│     ├─ store.js        # State store: sesi, SSE, aksi VM, modal
│     ├─ api.js          # fetch wrapper + header CSRF
│     ├─ constants.js    # Metadata status, filter, label aksi
│     ├─ format.js       # Format byte, waktu, uptime, persen
│     ├─ reconcile.js    # Rekonsiliasi daftar VM agar referensi stabil
│     ├─ styles/app.css  # Penyesuaian layout di atas token tema Astryx
│     └─ components/     # TopBar, StatsCards, VmGrid/VmCard, VmDrawer, Modals, ErrorBoundary, dll.
├─ dist/                 # Hasil build Vite (di-commit; disajikan server)
├─ vite.config.js        # Build ke ../dist, dev server + proxy /api
└─ data/                 # Dibuat saat runtime: users.json, audit.log (jangan di-commit)
```

---

## Pengujian

Project memakai test runner bawaan Node (`node:test`) dan ESLint flat config, tanpa perlu Hyper-V atau PowerShell untuk test unit/integration (memakai `DemoService` dan direktori sementara `mkdtemp`, jadi folder `data/` tidak tersentuh).

```powershell
npm test            # jalankan semua test unit + integration HTTP
npm run test:watch  # test mode watch saat mengembangkan
npm run lint        # cek lint backend + frontend
npm run lint:fix    # perbaiki error lint yang bisa otomatis
npm run build       # build ulang frontend ke dist/
npm run build:check # build lalu gagal bila dist/ berbeda dari source
```

Test mencakup autentikasi/sesi, konfigurasi, audit log + rotasi, manajemen VM (validasi, lock 409, audit), normalisasi/parsing agent, handler HTTP (login, CSRF, role, SSE, rate limit, header statis), dan aset statis. CI di `.github/workflows/ci.yml` menjalankan `npm ci`, `npm run lint`, `npm test`, dan `npm run build:check` pada Node 22 dan 24 untuk setiap push/PR.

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

- Jalankan backend terpisah saat development: `node server.js --demo` (port 8787), lalu buka `http://localhost:5173`.
- Kebijakan `dist/`: folder ini **tetap di-commit** agar deployment tanpa npm tetap jalan. Setelah mengubah kode di `web/`, jalankan `npm run build` dan commit `dist/`. Untuk memastikan build tidak tertinggal, `npm run build:check` membangun ulang lalu gagal bila ada perbedaan di `dist/`; CI menjalankan langkah yang sama.
- Arah desain dan alasan keputusan visual ada di `DESIGN.md`; laporan audit desain lama ada di `Docs/audit/`.
- Ikuti panduan Astryx di `AGENTS.md` (komponen Astryx, token tema, tanpa `<div>` mentah / warna hex). Ikon memakai `lucide-react`.

---

## Batasan Saat Ini

- **Tidak ada konsol VM tertanam** (VMConnect/noVNC) — untuk melihat layar/console VM gunakan Hyper-V Manager/VMConnect, RDP, atau SSH ke guest.
- Fokus pada siklus hidup VM, checkpoint, dan pembuatan VM dasar. Belum ada: ubah CPU/RAM/disk setelah VM dibuat, kelola virtual switch/hardware tambahan, live migration, export/import, rename VM, atau pengaturan checkpoint otomatis.
- Mengelola Hyper-V di **satu host lokal** (tempat server berjalan); belum multi-host.
- Manajemen pengguna (tambah, ubah peran, hapus, ganti password) hanya lewat CLI `node cli.js`; belum ada halaman admin pengguna di UI.
- Pembuatan VM: satu hard disk dinamis (VHDX), satu adapter jaringan pada virtual switch yang dipilih, ISO opsional. Untuk Generasi 2 gunakan ISO yang mendukung UEFI.
- Semua operasi berjalan di bawah akun Windows yang menjalankan server (Administrator), bukan impersonasi per pengguna aplikasi.
- Sesi login hilang saat server di-restart — sesi memang sengaja disimpan di memori untuk alat LAN ini. Mengganti password atau menghapus pengguna langsung memutus sesi pengguna tersebut tanpa restart.

---

## Ringkasan Perintah

```powershell
# Mode nyata (UAC + firewall otomatis)
powershell -ExecutionPolicy Bypass -File .\start.ps1

# Mode demo (tanpa admin)
node server.js --demo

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
