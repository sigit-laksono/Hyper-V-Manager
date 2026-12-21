# DESIGN.md - HyperV Web Manager

Arah desain resmi UI HyperV Web Manager. Setiap keputusan visual di bawah ini punya alasan satu baris; bila sebuah komponen menyimpang, perbarui dokumen ini lebih dulu.

## Design Read

Reading this as: console operasi untuk sysadmin Windows yang mengelola host Hyper-V dari browser, dengan bahasa visual utilitarian/instrument-panel, dial ENERGY 1 / RHYTHM 1 / MOTION 1.

- **ENERGY 1**: alat kerja yang tenang. Warna dan bobot dipakai untuk state, bukan daya tarik.
- **RHYTHM 1**: satu layar, satu susunan tetap yang disengaja: strip ringkasan, lalu area kerja daftar VM, panel aktivitas di sisi kanan. Konsisten di semua kunjungan karena pengguna berpindah cepat antara melihat dan bertindak.
- **MOTION 1**: hanya hover/focus, transisi status, dan spinner untuk aksi yang benar-benar berjalan. Tidak ada animasi dekoratif, tidak ada pulse tanpa akhir.

## Identitas

- **Produk**: panel kendali Hyper-V berbahasa Indonesia, multi-pengguna, real-time.
- **Motif**: angka dan state teknis yang padat, label Indonesia yang jelas, satu aksen di titik keputusan.
- **Label**: status VM dan filter ditulis dalam Bahasa Indonesia (`Berjalan`, `Dijeda`, `Tersimpan`, `Mati`, termasuk varian transisi seperti `Memulai…`). Nama aksi Hyper-V tetap memakai istilah teknis yang dikenal (`Start`, `Shutdown`, `Turn Off`, `Restart`, `Reset`, `Pause`, `Resume`, `Save`) dan dipakai konsisten di kartu, drawer, dialog konfirmasi, serta toast.
- **Focal point per layar**: daftar VM (area kerja utama). Strip ringkasan host adalah informasi pendukung, panel aktivitas adalah konteks samping. Tidak ada blok lain yang boleh bersaing bobotnya dengan daftar VM.
- **Logo**: wordmark teks "HyperV Web Manager" (tanpa glyph). Favicon adalah monogram netral `H` satu warna (`#f1f1f1` di atas `#1b1b1b`), **placeholder sementara** sampai logo resmi tersedia. Jangan memakai ikon pustaka (Lucide `Server` dan sejenisnya) sebagai logo.

## Tema

- **Dark tetap, tanpa toggle.** Alasan: alat infrastruktur yang dipakai di ruang server, remote desktop, dan sesi panjang berdampingan dengan Hyper-V Manager/Windows Admin Center. Tidak ada permintaan mode terang, jadi tidak ada toggle yang harus dirawat.
- `color-scheme: dark`, `<meta name="theme-color" content="#1b1b1b">`.

## Palet

Basis netral tema Astryx (`#1b1b1b` body, `#262626` surface, teks `#ffffff` / secondary `#9e9e9e`) ditambah:

- **1 aksen**: biru info (`--color-text-info` / `--color-background-blue`), hanya untuk tombol primary, focus ring, tautan, dan penanda informasi auth.
- **Warna status (semantik saja)**: hijau = Running/berhasil, kuning = Paused/warning, merah = error/destructive, abu = Off/tersimpan/netral.
- **Dilarang**: hue dekoratif (cyan, ungu) untuk tile, ikon, atau badge tanpa state; gradient; glow.
- Aturan batas: netral + 1 aksen + 4 warna status. Tidak ada warna lain.

## Tipografi

- **Figtree** (dari tema netral Astryx) untuk seluruh UI. Alasan: x-height tinggi, angka tabular jelas, dan sudah dimuat lokal sebagai woff2 oleh tema, cocok untuk label metrik dan status padat.
- **Monospace** (`--font-family-code`) hanya untuk data teknis yang disalin/dibaca persis: path disk, ID VM, MAC address, host.
- Tidak ada heading monospace, tidak ada label uppercase dengan tracking lebar. Badge memakai kapitalisasi normal.

## Layout & Spacing

- Satu kolom utama di dalam `main` (maks 1680px): strip ringkasan host, toolbar (cari + filter + aksi utama), grid kartu VM; panel aktivitas di sisi kanan pada layar lebar, pindah ke bawah pada layar ≤70rem.
- Whitespace memisahkan blok fungsional; jarak memakai token `--spacing-*`, tidak ada nilai px mentah.
- Radius dari token: `--radius-element` untuk kontrol/tile, `--radius-container` untuk kartu, `--radius-full` hanya untuk pill status.
- Shadow hanya dari `Card` tema sebagai penanda elevasi standar; tidak ada shadow tambahan di elemen dekoratif.

## Komponen & Ikon

- **Kartu**: `Card` Astryx. Kartu VM seragam karena itemnya data yang setara; alasannya hierarki data, bukan template.
- **Statistik**: satu `Card` ringkas berisi empat metrik inline, bukan empat kartu terpisah. Alasan: statistik adalah pendukung, bukan focal point. Tile stat netral, tanpa ikon berwarna.
- **Ikon**: Lucide (`lucide-react`) untuk ikon fungsional. Alasan: sudah menjadi dependensi, gaya stroke tipisnya konsisten dengan tema netral Astryx, dan ikonnya semantik (Play, Pause, Cpu, MemoryStick, Power, Camera, Trash2). Ikon hanya diberi warna saat mewakili state aksi (hijau mulai, kuning jeda, merah hapus) atau status auth.
- **Badge/pill**: hanya untuk state atau label nyata (status VM, IP, mode demo, jumlah pengguna online). Tidak ada pill di atas judul, tidak ada pill uppercase + dot + pulse.
- **Indikator live**: satu `StatusDot` di TopBar untuk status koneksi. Tidak ada dot live kedua di panel aktivitas, tidak ada pulse tanpa akhir.
- **Tidak ada glassmorphism**: topbar solid `--color-background-surface` dengan border bawah.

## Gerak

- Hanya spinner loading untuk aksi yang sedang berjalan (indikator esensial, loop 1 detik).
- Tidak ada fade-up, float, bounce, parallax, atau pulse dekoratif.
- Transisi Astryx (hover/focus/state) sudah menghormati `prefers-reduced-motion`.

## Aksesibilitas

- Kontras teks minimal WCAG AA (4.5:1 normal, 3:1 besar). Semua pasangan token netral/tema sudah dihitung lulus; opacity pada teks dilarang karena menurunkan kontras.
- Fokus terlihat di semua kontrol (`:focus-visible`), tanpa `outline: none`.
- Aksi memakai `<button>`, navigasi memakai `<a href>`. Struktur dokumen: `lang="id"`, `title` unik, `header`, `main`, `footer`, satu `h1` (nama produk di TopBar, atau judul layar login), heading tanpa lompatan level (`h2` untuk kartu VM dan judul drawer).
- State kosong, loading, error selalu ada dan menyebut sebab serta langkah berikutnya.

## Performa

- Font dilayani lokal (woff2 tema Astryx), tanpa script pihak ketiga pemblokir render.
- Dialog/drawer dimuat malas (dynamic import) agar bundle awal tetap kecil.
- Tidak ada media berukuran tetap di halaman; angka performa hanya dilaporkan bila diukur di browser nyata.
