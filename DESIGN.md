# DESIGN.md - HyperV Web Manager

Arah desain resmi UI HyperV Web Manager. Setiap keputusan visual di bawah ini punya alasan satu baris; bila sebuah komponen menyimpang, perbarui dokumen ini lebih dulu.

## Design Read

Reading this as: console operasi untuk sysadmin Windows yang mengelola host Hyper-V dari browser, dengan karakter **rack signal** - gelap-jelas berkontras tinggi, aksen oranye, tile status berwarna untuk empat angka utama, dan tipografi tegas.

- **Arah**: ruang rak pribadi. Latar arang di mode gelap, kertas tulang di mode terang, sidebar menyatu dengan latar body, kanvas konten terangkat sebagai kartu membulat, oranye sebagai sinyal aktif, dan angka besar sebagai fokus.
- **Prinsip**: satu tile oranye untuk status utama, satu aksen oranye untuk aksi/terpilih, warna lain hanya untuk kategori tile atau status semantik.
- **Dial**: ENERGY 2 / RHYTHM 2 / MOTION 1. Heading besar dan tile berwarna memberi energi; susunan kartu mengikuti referensi panel; gerak hanya transisi state.
- **Signature**: tile angka besar dengan sudut 20px, kartu arang/putih berbatas hairline, sidebar transparan menyatu dengan body dengan pil navigasi oranye, kanvas konten kartu membulat, dan StatusDot bulat.

## Identitas

- **Produk**: panel kendali Hyper-V berbahasa Inggris (UI, toast, pesan server, CLI), multi-pengguna, real-time.
- **Momen**: hero "Your host is up." dengan chip OS dan uptime; empat tile angka (Running VMs oranye, Host CPU arang, Host memory lilac, Storage biru langit); daftar VM prioritas dan feed aktivitas ringkas.
- **Focal point per layar**: hero + tile angka di Dashboard, daftar VM di halaman Virtual machines, tabel pengguna di halaman Users, kartu login terbelah di halaman Sign in.
- **Label**: seluruh UI berbahasa Inggris. Status VM dan filter: `All`, `Running`, `Paused`, `Saved`, `Off`, termasuk varian transisi seperti `Starting…`. Tanggal/waktu memakai locale `en-GB` 24 jam (`22 Dec 2026, 22:54`), uptime `22h 19m`. Nama aksi Hyper-V tetap memakai istilah teknis yang dikenal (`Start`, `Shutdown`, `Turn Off`, `Restart`, `Reset`, `Pause`, `Resume`, `Save`) dan dipakai konsisten di kartu, halaman detail, dialog konfirmasi, serta toast.
- **Logo**: mark resmi dari pemilik produk, tumpukan tiga server dengan slot dan dua lampu per unit plus awan bergaris sorot di depan kanan bawah; seluruh glyph putih (`--color-brand-glyph`) di atas tile oranye membulat (`--color-tile-orange`), dengan celah oranye di sekitar awan saat menimpa server. Dipasangkan dengan wordmark dua baris `HyperV` / `Web Manager`. Favicon memakai mark yang sama (`web/public/favicon.svg`).

## Tema

- **Mode terang dan gelap.** Default mengikuti preferensi sistem operasi bila pengguna belum memilih; pilihan disimpan di `localStorage` (`hv-theme-mode`) dan berlaku di seluruh aplikasi. Toggle mode ada di halaman login (kanan atas) dan di footer sidebar (`Light mode` / `Dark mode`).
- `<html data-theme>` diset sebelum render pertama lewat `/theme-init.js` (CSP `script-src 'self'`), dan `meta[name="theme-color"]` mengikuti mode (`#f1f2ec` terang, `#080907` gelap). `color-scheme` diatur oleh `data-theme` bawaan Astryx.
- Tema Astryx lokal: `web/src/theme/rackTheme.ts` (extends `neutralTheme`) dengan pasangan token `[terang, gelap]`; token lokal sidebar/tile didefinisikan di `localTokens`. Setelah mengubah tema, jalankan `npx astryx theme build web/src/theme/rackTheme.ts` dan commit `rack.css` / `rack.js` beserta sumbernya. Palet, font, radius, gerak, dan style komponen diubah di tema, bukan di `:root`.
- Panel merek login sengaja tetap gelap di kedua mode, sedangkan sidebar aplikasi mengikuti warna body (terang/gelap) tanpa garis pemisah. Tile sinyal (oranye, lilac, biru langit, oranye persik) dan tile arang CPU memakai warna yang sama di kedua mode dengan teks gelap/terang yang kontras.

## Palet

- **Surface terang**: body `#f1f2ec`, panel utama/kartu `#ffffff`, muted `#eef0e6`, raised `#ffffff`, popover `#ffffff`.
- **Surface gelap**: body `#080907`, panel utama `#11120f`, kartu `#181a16`, muted `#1d1f1a`, popover `#1f221c`, raised `#20231c`.
- **Sidebar aplikasi**: latar transparan mengikuti body (`#f1f2ec` terang / `#080907` gelap), teks mengikuti teks utama, teks redup mengikuti teks sekunder, hover memakai background muted, pil aktif `#f78630` dengan teks `#0b0f06`. Token `--color-sidebar-*` gelap kini hanya dipakai panel merek login.
- **Teks terang**: primary `#12150d`, secondary `#59604f`, disabled `#909786`.
- **Teks gelap**: primary `#f4f5ef`, secondary `#a4aa9a`, disabled `#5f6558`.
- **Hairline**: `#12150d1a` terang, `#f4f5ef14` gelap; border emphasized `#cdd3c2` / `#2e3229`; border control `#7a826e` / `#6c7364`.
- **Aksen sinyal**: oranye `#f78630` (kedua mode) dengan teks di atasnya `#0b0f06`, untuk tombol primary, pil navigasi aktif, fokus, dan isi progress bar pada tile arang. Untuk teks aksen di atas panel terang dipakai oranye tua `#c2410c`; di mode gelap oranye `#f78630`. Accent muted `#ffe4cc` (terang) / `#3a2414` (gelap).
- **Tile dashboard**: oranye `#f78630` (kedua mode), lilac `#cfbcff`/`#b9a4ff`, biru langit `#b9e4ff`/`#93d5ff`, oranye persik `#ffb28c`/`#ff9d78`, arang `#171a13`/`#1e211a` (teks `#f4f5ef`). Semua tile memakai tinta `#0b0e08` kecuali tile arang.
- **Status semantik saja**: hijau `#15803d` / `#4cc38a` (Running/berhasil), kuning `#b45309` / `#d9a441` (Paused/warning), merah `#dc2626` / `#e5484d` (error/destructive, volume ≥90%), abu `#3f4638` / `#c6cbbd` (Off/netral). Volume ≥90% tetap memakai merah pada bar dan persentase.
- **Dilarang**: gradient hue, gradient text, glow, colored shadow, blob, neon border, glassmorphism, pola grid/dot dekoratif, atau warna dekoratif baru tanpa alasan state/identitas.

## Tipografi

- **IBM Plex Sans** (400/500/600/700) untuk seluruh UI; hero dan angka tile memakai bobot 700 dengan tracking rapat. **IBM Plex Mono** (400/500) untuk ID, path, MAC, timestamp, label sumbu chart, meta kecil, dan nilai sekunder berformat. Dimuat lokal lewat `@fontsource` di `web/src/main.jsx`.
- Bobot: body 400, label/heading 500-600, hero/angka tile/quick action 700. Tidak ada heading monospace, tidak ada italic.
- Label eyebrow kecil (judul seksi sidebar, kicker kartu, label tile) boleh uppercase dengan letter-spacing sedang (0.06-0.08em); jangan pakai uppercase tracking lebar pada heading atau isi.
- Figur memakai `font-variant-numeric: tabular-nums`.

## Layout & Spacing

- Grid 4px. Panel utama berupa kartu surface dengan radius 24px, border hairline, margin atas 8px dan bawah 16px, padding 24px desktop; maks lebar konten 1560px. Di ponsel padding 16px, radius 20px, margin 8px.
- **Sidebar**: transparan menyatu dengan latar body, tanpa border kanan; header wordmark + logo mark; seksi `Platform` (Dashboard, Virtual machines, Network) dan `Manage` (Images, Users, Settings, khusus admin) dengan judul uppercase kecil; item tinggi 42px radius 12px, item terpilih berlatar oranye; footer berisi tombol mode terang/gelap dan versi. Dapat diciutkan menjadi rail 48px ikon saja; tombol ciutkan bawaan berada di baris footer. Kanvas halaman (`.page-container`) berupa kartu surface membulat yang mengambang dengan jarak dari tepi body dan sidebar.
- **TopBar**: latar body, ringkas. Desktop tanpa label halaman di kiri (judul halaman sudah ada di kanvas); kanan berisi pil host (StatusDot + nama host, atau Selector bila multi-host), pengguna online, status koneksi, pil pengguna (nama, avatar, menu Change password/Sign out). Di mobile heading memakai logo mark + nama host, pil host disembunyikan pada layar sangat sempit, toggle menu bawaan AppShell tetap ada.
- **Dashboard**:
  - Hero: heading besar dinamis `Your host is up.` / `Connecting to your host.` / `Your host is offline.` dengan kata terakhir berwarna aksen (merah bila offline). Kanan: chip OS host dan uptime saja.
  - Empat tile grid 4 kolom (2 kolom <70rem, 1 kolom <34rem): Running VMs (oranye, `running / total`, sub hanya state yang belum Running), Host CPU (arang, persen + bar), Host memory (lilac, angka besar + unit + bar + persen dari total), Storage C: (biru langit, persen + bar + `free of total` khusus drive C:, mis. `24.8 GB free of 499.2 GB`). Selalu ada keadaan menunggu (`Waiting for host data`) bila data belum ada.
  - Kartu Storage volumes lebar penuh tepat di bawah tile: grid volume `auto-fit` min 11rem, satu item per volume fixed berisi nama drive + label, persen terpakai mono (merah bila ≥90%), bar dengan variant error bila ≥90%, dan baris `free of total` volume tersebut; diurutkan dari pemakaian tertinggi. Partisi kecil tetap ditampilkan.
  - Grid bawah 2 kolom sama lebar (1 kolom <56rem): kartu Virtual machines (5 VM teratas, yang tidak Running diurutkan lebih dulu, StatusDot + nama + state, tombol Create VM untuk admin dan View all) dan kartu Recent activity (4 entri pertama, unduh CSV/JSON lewat menu ikon, Show more).
  - Sengaja tanpa grafik tren host dan aksi cepat: jawabannya sudah ada di tile atau halaman masing-masing.
- **Virtual machines**: judul "Virtual machines" + tombol Create VM (tanpa timestamp Updated); toolbar satu baris (cari | filter status | urutkan + arah + Pilih); grid kartu maks 3 kolom dengan tinggi seragam per baris. Setiap kartu diawali ilustrasi monitor 56px yang warnanya mengkodekan state dan layar atasnya menampilkan artwork OS tamu (logo Windows atau Tux Linux) bila terdeteksi.
- **Network**: judul "Network" + ikon Reload dan tombol Create switch (admin). Satu tabel switch (density balanced) berisi Name (+ notes sebagai baris pendukung), Type dengan ikon netral 16px (External globe, Internal network, Private lock), Physical adapter (+ baris `Shared`/`Not shared` khusus External), **Host IP** (alamat `vEthernet (<switch>)` dalam mono + baris status APIPA/nama adapter, khusus Internal), **DHCP** (Badge status berwarna hanya untuk Running/Stopped/Error/Blocked, status netral sebagai teks pendukung + range/lease/reason), **NAT** (Badge Running/Error, status netral "Off", hint network prefix + DNS forwarder/DNS off, khusus Internal non-reserved), jumlah `VMs` yang adaptornya terhubung ke switch tersebut (dihitung dari state VM live, `—` bila tidak ada), dan menu aksi admin. Nilai kosong memakai `—` muted, termasuk untuk sel Host IP/DHCP pada switch bukan Internal. Dialog Create/Edit switch 480px (560px saat Internal): Name, Type (hanya saat Create), Physical adapter + checkbox `Allow host access` untuk External, checkbox `Configure host adapter and DHCP` untuk Internal (membuka Host IP, Prefix length, toggle DHCP + range, checkbox `Enable NAT (internet access for VMs)` default aktif, checkbox `Run DNS forwarder on the host`, dan input Upstream DNS servers opsional), Notes; saat Edit tipe ditampilkan di subtitle. Menu aksi baris Internal (yang bukan reserved dan adapter-nya ditemukan) punya item **Host network** yang membuka dialog 620px berisi banner status DHCP/NAT/DNS forwarder, info adapter saat ini, Host IP address, Prefix length, section NAT (checkbox Enable NAT, info Gateway for VMs, checkbox Run DNS forwarder, Upstream DNS servers), checkbox `Run built-in DHCP server`, Range start/end, Default gateway untuk VM dan DNS servers untuk VM (otomatis terisi IP host dan dinonaktifkan saat NAT/DNS forwarder aktif), Lease time, dan daftar lease aktif. Konfirmasi Delete menyebut jumlah VM yang masih terhubung bila ada. Loading berupa skeleton baris; error berupa banner + Retry.
- **Images**: judul "Images" dengan ikon Reload dan tombol Create VM (sm); kartu "Image library" (`padding={5}`) menampilkan root folder image sekali di atas daftar (mono), atau teks fallback + tombol Open Settings bila root belum diatur. Tiap baris List: ikon HardDrive 16px netral, nama image, deskripsi `ukuran · Modified tanggal` tanpa mengulang path, dan tombol Deploy. Loading berupa skeleton baris; empty state tetap ada.
- **Users**: judul "Users" + ikon Reload dan tombol Add user. Satu tabel pengguna (density balanced) berisi Avatar inisial kecil + Username (penanda `(you)` untuk akun sendiri), Role berupa Selector inline `Administrator`/`Viewer` (180px; admin terakhir tidak bisa diturunkan), dan menu aksi (`Reset password`, `Delete`; delete admin terakhir dinonaktifkan). Kolom `Created` sengaja tidak ditampilkan. Loading berupa skeleton baris (avatar + nama + role); empty state dan banner error tetap ada. Dialog Add user 480px: Username (2–32 karakter), Role, Password opsional (kosong = generate otomatis, lalu tampil dialog Temporary password sekali lihat dengan Copy/Done); mobile dapat scroll horizontal di dalam kartu.
- **Settings**: judul "Settings" + ikon Reload; satu kartu Storage (`padding={5}`, max 760px). Deskripsi singkat di bawah judul (subfolder otomatis, hanya berlaku untuk VM baru, VM lama tidak dipindahkan) tanpa banner info besar. Bagian "Active host defaults" menampilkan 3 path (VC/VM, Virtual Hard Disks, Images) dengan wrap penuh tanpa truncation, plus baris `Volume C: · free of total`. Form Storage root dengan helper contoh path; blok "New default paths" hanya muncul bila input berbeda dari root tersimpan. Banner peringatan path terpisah dan error tetap ada. Loading berupa skeleton 3 baris.
- **Login**: satu kartu terbelah maks 68rem, radius 20px, overflow clip. Panel kiri gelap berisi logo mark + wordmark dan headline besar dua warna (`Your Hyper-V host, under control.`), tanpa paragraf atau daftar fitur. Panel kanan surface berisi judul "Sign in", banner error/info hanya saat ada pesan, username, password dengan tombol lihat di dalam input, tombol oranye Sign in, dan footer satu baris: ikon kunci + alamat host, plus `Unencrypted HTTP` berwarna warning bila HTTP non-lokal (versi tidak ditampilkan). Di bawah 52rem menjadi satu kolom: panel kiri menyusut menjadi strip merek (headline disembunyikan), form di bawahnya. Toggle tema di kanan atas layar.
- **Create VM**: halaman penuh lebar maks 72rem seperti Detail VM; breadcrumb "halaman asal / Create VM", judul "Create VM" + satu baris deskripsi bahwa deploy berjalan di latar belakang; seluruh kartu seksi disusun vertikal satu kolom penuh mengikuti urutan: Identity (Name, Hostname untuk image), Source (default Blank disk; Image; Installer ISO hanya untuk blank disk), Resources (vCPU, Memory, Disk dalam satu baris; Generation hanya untuk blank disk; Dynamic memory aktif secara default; saat aktif Minimum read-only 1024 MB dan Maximum read-only mengikuti nilai Memory, sementara Memory minimal 1024; saat nonaktif Min/Max disembunyikan dan Memory boleh lebih kecil), Network (Virtual switch, tambah/hapus adaptor), Linux access untuk image (Username, Password atau SSH key), Firmware untuk Gen 2 (Secure Boot dan template; otomatis terkunci untuk image Linux). Helper text dibatasi pada konsekuensi/constraint penting (salinan disk, format hostname, panjang password), dan catatan cloud-init berupa satu baris teks pendukung, bukan banner. Password cukup satu field dengan Generate/Show (tanpa Confirm password). Footer di akhir halaman: checkbox "Start after creation" / "Start and provision after creation" di kiri, Cancel + Create/Deploy VM di kanan. Escape, Cancel, atau breadcrumb menutup form tanpa menyimpan. Error ditampilkan sebagai banner satu baris di atas kartu.
- **Dialog Configuration / Create checkpoint / Resize disk**: judul pendek + nama VM sebagai subtitle; Configuration 640px dengan bagian General, Hardware, Network & media, Firmware (Gen 2), Automation dipisah Divider (tanpa kartu bersarang), banner peringatan satu baris bila VM tidak Off, pemilih adapter hanya muncul bila adapter >1; Create checkpoint 440px berisi satu kalimat + field Name; Resize disk 480px menampilkan nama file, controller, ukuran saat ini, lalu field New size. Semua error banner satu baris, tombol Cancel + aksi utama di kanan.
- **Detail VM**: full page lebar maks 72rem; breadcrumb "Virtual machines / nama"; header nama + satu baris status (LED, vCPU, memori, Gen, CPU saat berjalan) dan aksi di kanan: maks 2 aksi utama sesuai state, Configuration, lalu menu ikon "More actions" (aksi sekunder, Create checkpoint, Delete VM saat Off; Turn Off/Reset/Delete berwarna destruktif). Isi dibagi tab: Overview (grafik CPU 15 menit + metadata 3 kolom tanpa mengulang data header), Storage (tabel: nama file + folder | controller | tipe | ukuran + terpakai | ikon resize), Network (tabel: adaptor | switch | IP | MAC), Checkpoints (baris status otomatis + tombol Create, daftar nama + waktu dengan ikon Apply/Delete).
- Radius: kontrol 10, badge/tag 6, card 20, panel/dialog 20, panel utama 24. Nested radius mengikuti outer minus padding, minimal 5.
- Shadow hanya untuk dialog/popover dan kartu login (`elevation="low"`); permukaan + hairline jadi sumber kedalaman utama.

## Komponen & Ikon

- **Ikon**: Lucide, 16px untuk semua ikon fungsional (14 untuk chip/tanda kecil, 22 untuk panah aksi cepat, 24-28 hanya untuk empty/error state), stroke `1.5` global, warna mengikuti text role. Ikon di dalam tile mengikuti tinta tile.
- **Kartu VM**: ilustrasi monitor 56px di kiri header (SVG, `aria-hidden`): latar tile oranye untuk Running/transisi masuk, oranye persik untuk Paused/Pausing, lilac untuk Saved/Saving, netral untuk Off/Stopped/transisi keluar. Bingkai monitor bergaris bezel dengan titik kamera di bawah layar dan kaki trapezoid; layar menampilkan artwork OS tamu (logo Windows empat panel perspektif atau Tux Linux) bila `guestOsType` diketahui; bila tidak, glyph state (play, pause, bookmark, power) atau spinner berputar (menghormati `prefers-reduced-motion`) di layar yang sama saat transisi. Di kanan ilustrasi: nama + konfigurasi, dan StatusDot + label state di kanan atas; blok metrik (CPU dengan bar tipis dan persen, memori assigned; bila berbeda dari startup ditulis `assigned / startup`) hanya muncul saat VM Running, VM non-running tidak menampilkan blok metrik; satu baris meta (OS tamu bila ada, IP pertama mono + jumlah sisanya, uptime) dengan ikon netral dan wrap; footer hairline atas berisi maks 2 ikon aksi utama + menu "More actions" di kiri dan tombol Details di kanan. Data `guestOs`/`guestOsType` (`windows`/`linux`/`other`/kosong) berasal dari KVP Exchange agent dan hanya ada saat guest hidup; VM Off atau tanpa Integration Services tetap menampilkan glyph state tanpa mengarang OS.
- **Badge/pill**: hanya untuk state/metadata yang benar-benar perlu; bukan untuk IP, tanggal, atau jumlah. IP dan angka meta memakai teks mono. Pil host dan pil pengguna di topbar adalah wadah kontrol nyata, bukan badge dekoratif.
- **Chart**: SVG ringan, grid netral, label sumbu mono, 5 tick 0-100%, 4 label waktu; satu seri memakai aksen info (oranye tua terang / oranye gelap, disetel lewat nama token `info`), seri pembanding memakai netral. Tanpa gradient/glow. Chart hanya ada di halaman detail VM.
- **Progress bar**: tinggi 6px, track track-token atau transparan gelap di tile, fill tinta gelap pada tile berwarna dan oranye pada tile arang; merah hanya untuk pemakaian kritis (≥90%).
- **Activity feed**: ikon polos 16px (merah hanya untuk error), teks 14px, waktu mono kecil, tanpa tile berwarna; 4 entri pertama di Dashboard, unduh CSV/JSON lewat satu menu ikon, lalu "Show more".
- **Tile sinyal**: 4 tile dashboard adalah satu-satunya blok berwarna penuh; warnanya mengkodekan jenis metrik (VM=oranye, CPU=arang, memori=lilac, storage=biru langit), bukan dekorasi bebas.
- **TopBar**: status koneksi berupa StatusDot + label `Connected` / `Connecting` / `Disconnected` (di ponsel sempit disembunyikan); daftar pengguna online berupa tombol ghost; toggle mode ada di sidebar/login.
- **Tidak ada glassmorphism**; topbar dan sidebar solid mengikuti latar body, kanvas konten dan panel solid dengan hairline.

## Gerak

- Satu kurva `cubic-bezier(0.22, 1, 0.36, 1)`, durasi 140ms (hover/press) dan 280ms (masuk/keluar).
- Hanya transisi warna, background, border, opacity, transform. Tanpa loop dekoratif, pulse, bounce, parallax, atau `transition-all`.
- Spinner hanya untuk aksi yang sedang berjalan dan menghormati `prefers-reduced-motion`.

## Aksesibilitas

- Kontras teks minimal WCAG AA (4.5:1 normal, 3:1 besar). Status selalu disertai label teks, bukan warna saja.
- Fokus terlihat di semua kontrol (`:focus-visible` 2px, offset 2px), tanpa `outline: none`.
- Aksi memakai `<button>`, navigasi memakai `<a href>`. Struktur dokumen: `lang="en"`, `title` unik, `header`, `main`, `footer`, satu `h1` per layar, heading tanpa lompatan level.
- State kosong, loading, error selalu ada dan menyebut sebab serta langkah berikutnya. Target sentuh mobile minimal 44px.

## Copy

- Kalimat perintah/aksi memakai sentence case, tanpa exclamation mark, dan tanpa titik di akhir label/judul pendek. Placeholder singkat (`Search VMs`). Pesan error kalimat lengkap dengan titik; kegagalan memakai pola "Couldn't …".
- Istilah teknis Hyper-V dipertahankan; semua label UI berbahasa Inggris.

## Performa

- Font dilayani lokal dari bundle (woff2 `@fontsource`), tanpa script pihak ketiga pemblokir render.
- Dialog/drawer dimuat malas (dynamic import) agar bundle awal tetap kecil.
- Tidak ada media berukuran tetap di halaman; angka performa hanya dilaporkan bila diukur di browser nyata.
