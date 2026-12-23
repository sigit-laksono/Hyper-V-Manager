# DESIGN.md - HyperV Web Manager

Arah desain resmi UI HyperV Web Manager. Setiap keputusan visual di bawah ini punya alasan satu baris; bila sebuah komponen menyimpang, perbarui dokumen ini lebih dulu.

## Design Read

Reading this as: console operasi untuk sysadmin Windows yang mengelola host Hyper-V dari browser, dengan karakter **rack telemetry** - presisi, tenang, instrument-grade.

- **Arah**: ruang server malam. Baja rak biru-slate, LED status, angka telemetry monospace, layar LCD instrumen.
- **Prinsip**: chrome tenang, satu aksen, satu momen visual besar per layar. Warna dan bobot dipakai untuk state, bukan daya tarik.
- **Signature**: LED status kotak kecil (varian semantik) di samping label state, dipakai konsisten di TopBar, kartu VM, drawer, dan status jaringan. Statis, tanpa pulse atau glow.

## Identitas

- **Produk**: panel kendali Hyper-V berbahasa Inggris (UI, toast, pesan server, CLI), multi-pengguna, real-time.
- **Momen**: grafik telemetri host 15 menit (CPU + memori) sebagai fokus dashboard; kartu VM sebagai modul rak dengan LED dan bar utilisasi tipis; daftar volume penyimpanan bertingkat.
- **Focal point per layar**: daftar VM di halaman Daftar VM, grafik tren host di Dashboard, tabel pengguna di halaman Pengguna.
- **Label**: seluruh UI berbahasa Inggris. Status VM dan filter: `All`, `Running`, `Paused`, `Saved`, `Off`, termasuk varian transisi seperti `Starting…`. Tanggal/waktu memakai locale `en-GB` 24 jam (`22 Dec 2026, 22:54`), uptime `22h 19m`. Nama aksi Hyper-V tetap memakai istilah teknis yang dikenal (`Start`, `Shutdown`, `Turn Off`, `Restart`, `Reset`, `Pause`, `Resume`, `Save`) dan dipakai konsisten di kartu, drawer, dialog konfirmasi, serta toast.
- **Logo**: wordmark teks "HyperV Web Manager" tanpa glyph. Favicon adalah monogram netral `H` satu warna (`#eef0f5` di atas `#0b0d14`), placeholder sampai logo resmi tersedia. Jangan memakai ikon pustaka sebagai logo.

## Tema

- **Mode terang dan gelap.** Default mengikuti preferensi sistem operasi bila pengguna belum memilih; pilihan disimpan di `localStorage` (`hv-theme-mode`) dan berlaku di seluruh aplikasi. Toggle ada di TopBar dan halaman login (ikon matahari/bulan, label `Gunakan mode terang` / `Gunakan mode gelap`).
- `<html data-theme>` diset sebelum render pertama lewat `/theme-init.js` (CSP `script-src 'self'`), dan `meta[name="theme-color"]` mengikuti mode (`#f5f7fa` terang, `#0b0d14` gelap). `color-scheme` diatur oleh `data-theme` bawaan Astryx.
- Tema Astryx lokal: `web/src/theme/rackTheme.ts` (extends `neutralTheme`) dengan pasangan token `[terang, gelap]`. Setelah mengubah tema, jalankan `npx astryx theme build web/src/theme/rackTheme.ts` dan commit `rack.css` / `rack.js` beserta sumbernya. Palet, font, radius, gerak, dan style komponen diubah di tema, bukan di `:root`.

## Palet (ramp ink)

- **Surface terang**: sidebar `#e9eef5`, body `#f5f7fa`, card `#ffffff`, raised `#ffffff`, popover `#ffffff`.
- **Surface gelap**: sidebar `#07080d`, body `#0b0d14`, card `#11141c`, raised `#1a1e28`, popover `#151a24`.
- **Teks terang**: primary `#111827`, secondary `#475569`, muted/secondary icon `#475569`, disabled `#94a3b8`.
- **Teks gelap**: primary `#eef0f5`, secondary `#a3a9b8`, muted/secondary icon `#a3a9b8`, disabled `#5b6577`.
- **Hairline**: 8% warna teks primary di tiap mode (`#0b1a2a14` terang, `#eef0f514` gelap); border emphasized `#cbd5e1` / `#2b3342`; border control `#7b8798` / `#5b6b82`.
- **Aksen**: tombol primary `#111827` (terang) atau off-white `#eef0f5` (gelap); cobalt `#1d5fc4` (terang) / `#6cb2ff` (gelap) hanya untuk garis chart CPU, item navigasi terpilih, focus ring, dan link/state info.
- **Status semantik saja**: hijau `#15803d` / `#4cc38a` (Running/berhasil), kuning `#b45309` / `#d9a441` (Paused/warning), merah `#dc2626` / `#e5484d` (error/destructive, volume ≥90%), abu `#334155` / `#9aa3b4` (Off/netral).
- **Dilarang**: gradient hue, gradient text, glow, colored shadow, blob, neon border, atau warna dekoratif pada ikon/tile tanpa state.

## Tipografi

- **IBM Plex Sans** (400/500, 600 langka) untuk seluruh UI; **IBM Plex Mono** (400/500) untuk angka, ID, path, MAC, timestamp, label sumbu chart, dan nilai metrik. Dimuat lokal lewat `@fontsource` di `web/src/main.jsx`.
- Bobot: body 400, label/heading 500, emphasis langka 600. Hirarki lewat ukuran dan warna, bukan bobot berat.
- Figur memakai `font-variant-numeric: tabular-nums`. Tidak ada heading monospace, tidak ada label uppercase dengan tracking lebar, tidak ada italic.

## Layout & Spacing

- Grid 4px. Padding halaman 24px desktop, 16px mobile; maks lebar konten 1560px. Card 20px, panel 16-24px.
- **Dashboard**: judul + waktu "Updated" di kanan (tanpa subjudul), 3 kartu statistik (VM berjalan/total, CPU host + bar, memori host + bar; teks pendukung satu frasa), panel grafik lebar penuh, panel Penyimpanan satu baris per volume (nama | bar | ruang bebas | persen), panel Aktivitas di kanan (pindah ke bawah <70rem, tidak sticky); di ponsel kartu VM selebar penuh lalu CPU dan memori berdampingan.
- **Virtual Machine (daftar)**: judul "Virtual Machine" + "Updated" dan tombol Create VM di kanan (tanpa subjudul); toolbar satu baris (cari | filter status | urutkan + arah + Pilih), di ponsel cari selebar penuh lalu filter dan urutkan sebaris; grid kartu VM maks 3 kolom.
- **Pengguna**: dua kolom - daftar pengguna di kiri, formulir tambah pengguna 21rem di kanan; mobile menumpuk.
- **Login**: satu kartu terpusat (maks 24rem) berisi wordmark kecil, judul "Sign in", banner satu baris untuk info/error, username, password dengan tombol lihat di dalam kotak input, tombol Sign in; di bawah kartu satu baris host + peringatan bila HTTP non-lokal + versi. Tanpa penanda "Wajib" (validasi kosong ditangani pesan error).
- **Dialog Create VM**: lebar 600px; Name, lalu grid 2 kolom Generation | vCPU | Memory (MB) | Disk (GB), Network, Installer ISO; bagian "Advanced" tertutup secara default dengan ringkasan satu baris (lokasi, dynamic memory, Secure Boot) dan otomatis terbuka bila ada error di dalamnya; footer: checkbox "Start after creation" di kiri, Cancel + Create VM di kanan. Error ditampilkan sebagai banner satu baris.
- **Dialog Configuration / Create checkpoint / Resize disk**: judul pendek + nama VM sebagai subtitle; Configuration 640px dengan bagian General, Hardware, Network & media, Firmware (Gen 2), Automation dipisah Divider (tanpa kartu bersarang), banner peringatan satu baris bila VM tidak Off, pemilih adapter hanya muncul bila adapter >1; Create checkpoint 440px berisi satu kalimat + field Name; Resize disk 480px menampilkan nama file, controller, ukuran saat ini, lalu field New size. Semua error banner satu baris, tombol Cancel + aksi utama di kanan.
- **Detail VM**: full page lebar maks 72rem; breadcrumb "Virtual Machine / nama"; header nama + satu baris status (LED, vCPU, memori, Gen, CPU saat berjalan) dan aksi di kanan: maks 2 aksi utama sesuai state, Configuration, lalu menu ikon "More actions" (aksi sekunder, Create checkpoint, Delete VM saat Off; Turn Off/Reset/Delete berwarna destruktif). Isi dibagi tab: Overview (grafik CPU 15 menit + metadata 3 kolom tanpa mengulang data header), Storage (tabel: nama file + folder | controller | tipe | ukuran + terpakai | ikon resize), Network (tabel: adaptor | switch | IP | MAC), Checkpoints (baris status otomatis + tombol Create, daftar nama + waktu dengan ikon Apply/Delete).
- Radius: kontrol 8, badge/tag 6, card 12, panel/dialog 16. Nested radius mengikuti outer minus padding, minimal 4.
- Shadow hanya untuk popover/dialog di tema gelap (permukaan + hairline jadi sumber kedalaman utama).

## Komponen & Ikon

- **Ikon**: Lucide, 16px untuk semua ikon fungsional (24-28 hanya untuk empty/error state), stroke `1.5` global, warna mengikuti text role (secondary/muted). Ikon aksi tidak diberi warna hijau/kuning/merah; state dibawa oleh LED status dan label.
- **Kartu VM**: LED + label state di kanan atas, nama dan konfigurasi di kiri; metrik CPU dengan bar tipis, memori sebagai angka; satu baris meta (IP pertama mono + jumlah sisanya, uptime) dengan ikon netral; footer hairline atas berisi maks 2 ikon aksi utama + menu "Aksi lainnya" di kiri dan tombol "Detail" di kanan.
- **Badge/pill**: hanya untuk state/metadata yang benar-benar perlu; bukan untuk IP, tanggal, atau jumlah. IP dan angka meta memakai teks mono.
- **Chart**: SVG ringan, grid netral, label sumbu mono, 5 tick 0-100%, 4 label waktu; satu seri memakai aksen cobalt, seri pembanding memakai netral. Tanpa gradient/glow.
- **Progress bar**: tinggi 6px, track `#202737`, fill off-white; merah hanya untuk volume ≥90%.
- **Activity feed**: ikon polos 16px (merah hanya untuk error), teks 14px tanpa sufiks peran, waktu mono kecil, tanpa tile berwarna; filter SegmentedControl (All/VM/Login/Error), unduh CSV/JSON lewat satu menu ikon, 12 entri pertama lalu "Show more".
- **TopBar**: status koneksi berupa LED + label `Terhubung` / `Menyambung` / `Terputus` (di ponsel sempit status dan avatar disembunyikan agar judul tidak terpotong); toggle mode terang/gelap berupa ikon ghost; daftar pengguna online berupa teks ghost, bukan pill.
- **Tidak ada glassmorphism**; topbar dan sidebar solid dengan hairline.

## Gerak

- Satu kurva `cubic-bezier(0.22, 1, 0.36, 1)`, durasi 140ms (hover/press) dan 280ms (masuk/keluar).
- Hanya transisi warna, background, border, opacity, transform. Tanpa loop dekoratif, pulse, bounce, parallax, atau `transition-all`.
- Spinner hanya untuk aksi yang sedang berjalan dan menghormati `prefers-reduced-motion`.

## Aksesibilitas

- Kontras teks minimal WCAG AA (4.5:1 normal, 3:1 besar). Status selalu disertai label teks, bukan warna saja.
- Fokus terlihat di semua kontrol (`:focus-visible` cobalt 2px, offset 2px), tanpa `outline: none`.
- Aksi memakai `<button>`, navigasi memakai `<a href>`. Struktur dokumen: `lang="id"`, `title` unik, `header`, `main`, `footer`, satu `h1` per layar, heading tanpa lompatan level.
- State kosong, loading, error selalu ada dan menyebut sebab serta langkah berikutnya. Target sentuh mobile minimal 44px.

## Copy

- Kalimat perintah/aksi memakai sentence case, tanpa exclamation mark, dan tanpa titik di akhir label/judul pendek. Placeholder singkat (`Search VMs`). Pesan error kalimat lengkap dengan titik; kegagalan memakai pola "Couldn't …".
- Istilah teknis Hyper-V dipertahankan; semua label UI berbahasa Inggris.

## Performa

- Font dilayani lokal dari bundle (woff2 `@fontsource`), tanpa script pihak ketiga pemblokir render.
- Dialog/drawer dimuat malas (dynamic import) agar bundle awal tetap kecil.
- Tidak ada media berukuran tetap di halaman; angka performa hanya dilaporkan bila diukur di browser nyata.

