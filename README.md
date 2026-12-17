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
- **Audit log & feed aktivitas** — setiap login, aksi VM, checkpoint, pembuatan/penghapusan VM dicatat ke `data/audit.log` dan tampil live di panel **Aktivitas**.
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

   Catat password tersebut. Segera ganti dengan password pilihan Anda:

   ```powershell
   node cli.js user passwd admin --password "PasswordAndaYangKuat"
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
node cli.js user add <username> --role admin|viewer [--password <password>]
node cli.js user passwd <username> [--password <password>]
node cli.js user role <username> <admin|viewer>
node cli.js user remove <username>
```

Catatan:

- Jika `--password` tidak diberikan, CLI membuat password acak 14 karakter dan menampilkannya sekali. Jika tidak menyebut `--role`, peran default `add` adalah `admin` — **sebutkan `--role viewer`** bila akun hanya untuk memantau.
- Username: 2–32 karakter, hanya huruf, angka, titik, garis bawah, atau tanda hubung. Password minimal 6 karakter.
- Admin terakhir tidak bisa diturunkan perannya atau dihapus.
- Mengganti password tidak memutus sesi yang sedang aktif; restart server (sesi disimpan di memori) atau logout untuk memutus sesi.
- Sesi login disimpan di memori server (default berlaku 12 jam) — setelah server di-restart semua pengguna perlu login ulang.

Contoh menambah operator dan penonton:

```powershell
node cli.js user add budi --role admin
node cli.js user add siti --role viewer --password "LihatSaja123"
```

---

## Cara Pakai UI

- **Login** — masukkan username & password. Percobaan gagal dibatasi 8 kali per 10 menit per IP.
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

---

## Multi-Pengguna, Konkurensi & Keamanan

### Konkurensi

- Setiap VM punya **kunci aksi** di server. Saat pengguna A menjalankan aksi, pengguna B melihat indikator *"… oleh A sedang berjalan…"* di kartu & panel detail, dan tombol B dinonaktifkan.
- Bila B tetap mengirim permintaan (mis. dari tab lama), server menolak dengan **HTTP 409** berisi nama pengguna dan aksi yang sedang berjalan.
- Pembuatan VM dengan nama yang sama secara bersamaan juga dicegah (409).
- Status divisi ke semua klien lewat SSE: event `state`, `presence`, `activity`, `vm-event`, dan `expired` bila sesi berakhir.

### Keamanan

- Password di-hash **scrypt** dengan salt acak; verifikasi memakai perbandingan timing-safe.
- Sesi memakai token acak 256-bit di cookie **HttpOnly, SameSite=Lax** (opsional `Secure` untuk HTTPS).
- Semua request pengubah data (`POST`/`DELETE`) wajib menyertakan header `X-Requested-With: hyperv-web` dan dicek Origin-nya (mitigasi CSRF).
- Header keamanan: CSP ketat (`script-src 'self'`), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. Semua data dinamis di-escape sebelum masuk HTML.
- Rate limit login: 8 kegagalan per 10 menit per IP.
- Path static file dinormalisasi dan dibatasi di dalam folder `dist/`.
- Peran dicek di server pada setiap endpoint (viewer tidak bisa sekadar menyembunyikan tombol).
- Audit log di `data/audit.log` (format JSON Lines) dan file pengguna `data/users.json` bersifat sensitif — batasi izin folder `data/`.

### Mengakses dari internet? Jangan buka port HTTP mentah-mentah

UI ini dirancang untuk **jaringan lokal/terpercaya** dan berjalan di HTTP biasa. Untuk akses dari internet, gunakan salah satu:

1. **VPN / Tailscale / WireGuard** (paling disarankan) lalu akses seperti biasa lewat IP privat.
2. **Reverse proxy HTTPS** (Caddy, Nginx, IIS ARR) di depan aplikasi:
   - bind server ke `--host 127.0.0.1` (atau `-BindAddress 127.0.0.1`),
   - proxy ke `http://127.0.0.1:8787` dan terminasi TLS di proxy,
   - set `"cookieSecure": true` dan `"trustProxy": true` di `config.json` (hanya aktifkan `trustProxy` bila benar-benar di belakang proxy tepercaya),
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
| `trustProxy` | `false` | Percayai header `X-Forwarded-For` dari reverse proxy (untuk IP di audit log & rate limit). |

Argumen CLI `--port` / `--host` menimpa nilai di `config.json`.

Folder `data/` berisi:

- `users.json` — akun pengguna & hash password (dibuat saat pertama run / lewat CLI).
- `audit.log` — catatan audit JSON Lines (login, logout, aksi VM, checkpoint, error).

---

## Troubleshooting

| Gejala | Penyebab & solusi |
| --- | --- |
| Banner **"You do not have the required permission…"** / "Hyper-V tidak dapat diakses" | Server tidak berjalan sebagai Administrator atau akun tidak berwenang atas Hyper-V. Jalankan `.\start.ps1` dan setujui UAC, atau tambahkan akun ke grup **Hyper-V Administrators**. |
| **"Modul Hyper-V gagal dimuat"** di konsol | Role Hyper-V belum terpasang/aktif. Cek di PowerShell Administrator: `Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All` (Windows client) atau `Get-WindowsFeature Hyper-V` (Server), lalu aktifkan dan restart. |
| Komputer lain tidak bisa membuka `http://IP:8787` | (1) Pastikan satu jaringan & IP benar (`ipconfig`). (2) Firewall: aturan dibuat hanya untuk profil **Private/Domain**; jika jaringan Windows berstatus **Public**, ubah ke Private atau buat aturan inbound TCP 8787 manual. Cek aturan: `Get-NetFirewallRule -DisplayName 'HyperV Web Manager*'`. (3) Coba `curl http://localhost:8787` dari server. |
| **Port sudah dipakai** | Jalankan dengan port lain: `.\start.ps1 -Port 9000` atau ubah `config.json`. |
| Script `start.ps1` diblokir execution policy | Jalankan `powershell -ExecutionPolicy Bypass -File .\start.ps1`. |
| Lupa password admin / tidak bisa login | Saat server berhenti: `node cli.js user passwd admin --password "PasswordBaru123"`. Jika file pengguna rusak/hilang, hapus `data/users.json` saat server berhenti lalu jalankan lagi untuk membuat admin acak baru. |
| **"Terlalu banyak percobaan login yang gagal"** (HTTP 429) | Tunggu 10 menit, atau restart server untuk mereset penghitung di memori. |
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
├─ start.ps1            # Helper Windows: elevasi UAC, firewall, jalankan server
├─ config.example.json  # Contoh konfigurasi
├─ scripts/
│  ├─ agent.ps1         # Agent PowerShell persisten (JSON-line): snapshot, details, switches, aksi cepat
│  └─ ops.ps1           # Operasi panjang/atomik: restart graceful, checkpoint, create/delete VM
├─ src/
│  ├─ app.js            # Routing HTTP, SSE, autentikasi/CSRF/CSP, static files
│  ├─ manager.js        # Pola pikir state, lock per-VM, validasi, audit
│  ├─ hyperv.js         # Jembatan Node ↔ PowerShell (agent + ops)
│  ├─ demo.js           # Layanan tiruan untuk mode demo
│  ├─ auth.js           # Hash scrypt, UserStore, SessionStore
│  ├─ audit.js          # Audit log JSONL + ring buffer untuk feed aktivitas
│  └─ config.js         # Path & pemuatan konfigurasi
├─ web/                  # Sumber frontend React + Astryx (Vite)
│  ├─ index.html
│  ├─ public/favicon.svg
│  └─ src/
│     ├─ main.jsx        # Entry: tema Astryx (netral, gelap) + CSS
│     ├─ App.jsx         # Layar boot, login, atau aplikasi
│     ├─ store.js        # State store: sesi, SSE, aksi VM, modal
│     ├─ api.js          # fetch wrapper + header CSRF
│     ├─ constants.js    # Metadata status, filter, label aksi
│     ├─ format.js       # Format byte, waktu, uptime, persen
│     ├─ styles/app.css  # Penyesuaian layout di atas token tema Astryx
│     └─ components/     # TopBar, StatsCards, VmGrid/VmCard, VmDrawer, Modals, dll.
├─ dist/                 # Hasil build Vite (di-commit; disajikan server)
├─ vite.config.js        # Build ke ../dist, dev server + proxy /api
└─ data/                 # Dibuat saat runtime: users.json, audit.log (jangan di-commit)
```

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
- Setelah mengubah kode di `web/`, jalankan `npm run build` dan **commit folder `dist/`** agar deployment tanpa npm tetap jalan.
- Ikuti panduan Astryx di `AGENTS.md` (komponen Astryx, token tema, tanpa `<div>` mentah / warna hex). Ikon memakai `lucide-react`.

---

## Batasan Saat Ini

- **Tidak ada konsol VM tertanam** (VMConnect/noVNC) — untuk melihat layar/console VM gunakan Hyper-V Manager/VMConnect, RDP, atau SSH ke guest.
- Fokus pada siklus hidup VM, checkpoint, dan pembuatan VM dasar. Belum ada: ubah CPU/RAM/disk setelah VM dibuat, kelola virtual switch/hardware tambahan, live migration, export/import, rename VM, atau pengaturan checkpoint otomatis.
- Mengelola Hyper-V di **satu host lokal** (tempat server berjalan); belum multi-host.
- Pembuatan VM: satu hard disk dinamis (VHDX), satu adapter jaringan pada virtual switch yang dipilih, ISO opsional. Untuk Generasi 2 gunakan ISO yang mendukung UEFI.
- Semua operasi berjalan di bawah akun Windows yang menjalankan server (Administrator), bukan impersonasi per pengguna aplikasi.
- Sesi login hilang saat server di-restart (disimpan di memori).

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

# Kelola pengguna
node cli.js user list
node cli.js user add <username> --role admin|viewer [--password <pw>]
node cli.js user passwd <username> [--password <pw>]
node cli.js user role <username> <admin|viewer>
node cli.js user remove <username>
```
