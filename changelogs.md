# Changelog

Semua perubahan dan riwayat pembaruan penting pada proyek **Blexsy** didokumentasikan di berkas ini.

Format berkas mengikuti prinsip [Keep a Changelog](https://keepachangelog.com/id/1.0.0/) dan mematuhi aturan [Semantic Versioning](https://semver.org/lang/id/).

---

## [1.0.9] - 2026-12-09

### Added

- **Share Lirik Gambar & Video Android**: Menambahkan pilihan PNG atau MP4 berupa kartu lirik animasi dengan potongan audio sesuai timestamp baris yang dipilih, durasi cuplikan, dan preview audio. Kata aktif disorot dengan transisi opacity mengikuti posisi audio, baik saat preview maupun pada video hasil ekspor, dengan pembesaran halus 1% pada baris aktif dengan easing ukuran 400ms terpisah dari timing kata. Lirik nonaktif tetap terbaca. Cuplikan menyertakan jeda 1 detik sebelum/sesudah lirik dan fade audio 400 ms. Menambahkan progress ekspor, pembatalan, serta rasio Original, Story 9:16, dan Post 1:1 tanpa memotong isi kartu. Tab Gambar/Video dan tombol aspek berada di header; aspek berganti langsung tiap ketuk tanpa dropdown. Warna/Gambar memakai satu grup pilihan background yang saling eksklusif tanpa padding lapisan atau gap internal; font, lirik, dan unduh menjadi tombol ikon terpisah setinggi 60dp tanpa wadah navbar. Tab header tetap utuh dan terpusat, otomatis pindah ke baris berikutnya bila ruang sempit; tombol aspek dan tab memiliki tinggi 48dp yang selaras. Sumber gambar berganti langsung tiap ketuk tombol Gambar tanpa tab tambahan, dengan nama sumber aktif pada tooltip; grup tombol bawah tetap dipusatkan; tombol tool hanya menampilkan ikon dalam lingkaran 60dp dengan jarak 8dp, tetap memiliki label aksesibilitas. Deretan tool dapat digeser pada layar sempit, dan preview mengikuti ruang tersedia tanpa menutupi kontrol. Background gambar memenuhi seluruh rasio pada preview, PNG, dan MP4; hanya lirik yang diperkecil bila perlu; logo, artwork, judul, dan artis tetap berada di bawah pada semua rasio. Mode video dinonaktifkan bila waktu cuplikan tidak dapat ditentukan; kegagalan ekspor tidak meninggalkan file galeri parsial. Pilihan aspek, font, warna, dan sumber background tersimpan saat halaman dibuka ulang. Pilihan font kini mencakup Klasik, Lebar, Ramping, Miring, dan Tebal; preset Serif, Mono, dan Poster dihapus. Tebal memakai SF Pro Display Heavy dengan lebar alami pada preview, PNG, dan MP4. Pergantian gaya font tanpa toast; nama gaya tetap tersedia pada tooltip. Pilihan lama yang sudah dihapus kembali ke Klasik. SF Pro tetap default; terjemahan dan footer tetap memakai SF Pro. Tombol ikon menampilkan tooltip saat ditekan lama; tombol utama unduh menyimpan PNG/MP4 langsung ke galeri tanpa chooser share atau tombol simpan duplikat. Lirik tetap terpusat pada area di atas footer pada semua rasio, termasuk preview dan video. Preview cuplikan berupa ikon 48dp sejajar tab header, tanpa rentang waktu atau durasi; slotnya tetap disediakan di mode Gambar agar layout kedua mode sama. Preview menyorot baris pertama saat diam, lalu mengikuti posisi audio sebenarnya dengan pembaruan per frame. Highlight preview/MP4 memakai fade opacity per kata seperti desktop dan pembesaran halus 1% pada baris aktif dengan easing ukuran 400ms terpisah dari timing kata; timestamp kata asli diprioritaskan, sedangkan lirik bertimestamp baris memakai estimasi durasi per kata berbobot panjang teks. Highlight aktif meningkat per kata dari opacity nonaktif 0.65 ke 1.0, tidak lagi lebih gelap daripada kata/baris nonaktif. Baris aktif/nonaktif tetap tajam tanpa blur pada preview dan MP4; pembeda memakai opacity per kata serta pembesaran halus 1% pada baris aktif dengan easing ukuran 400ms terpisah dari timing kata. Fade batas baris tetap halus; PNG tetap statis dan tajam. Surface, accent aktif, dan tombol utama mengikuti tema aplikasi termasuk AMOLED; tombol sekunder tetap solid #282828.
- **Kontrol Pemutaran Remote Desktop & Android**: Tombol putar/jeda dan berikutnya di bar pemutar kini mengontrol perangkat yang sedang memutar musik, bukan perangkat yang menampilkan bar. Perangkat remote juga menampilkan progres yang berjalan secara real-time, sehingga status kedua perangkat serupa Spotify Connect.
- **Pemilihan Lagu Tanpa Memindahkan Perangkat**: Memilih lagu dari pencarian, antrean, radio, maupun daftar musik lainnya (beranda, album, playlist, artis, riwayat, dan favorit) saat desktop menjadi perangkat aktif akan memutarnya di desktop meskipun dipilih dari HP, dan sebaliknya. Suara hanya berpindah lewat **Hubungkan ke perangkat** atau **Putar di sini**.
- **Antrean & Radio Remote**: Menambahkan `PUT /v1/me/player/remote` untuk mengganti antrean berikutnya dan memulai radio dari perangkat remote tanpa memindahkan audio. Antrean dan mode radio tetap sama saat pemutaran dipindahkan antarperangkat.

### Fixed & Improved

- **Radio dari Pencarian Desktop**: Memutar lagu dari hasil pencarian, termasuk lewat **Putar Sekarang**, kini membentuk antrean radio dari lagu pilihan, bukan memasukkan seluruh hasil pencarian. Memakai alur radio lokal/remote yang sama tanpa memindahkan perangkat aktif.
- **Sumber Lirik Android & Desktop**: Lirik kini hanya diminta dari `GET /v1/track/{id}/lyrics` pada backend spotifree-rs. Prioritas upload admin dan fallback provider mengikuti backend; parser LRC/TTML serta timing per kata tetap dipakai. Menghapus fetch provider langsung dan melewati cache lirik lokal lama agar revisi admin terbaca pada permintaan berikutnya. Respons lirik kosong/instrumental ditangani tanpa fallback client; kegagalan HTTP tetap dilaporkan.
- **Ikon Internal Desktop**: Menyamakan logo di dalam aplikasi, kartu profil, dan favicon dengan ikon desktop baru. Ikon title bar native Windows kini disetel langsung saat startup dari aset baru yang juga dipakai tray; proses desktop perlu dibangun ulang dan dimulai ulang penuh agar ikon native berganti.
- **Hierarki Tipografi**: Heading umum memakai Bold; Heavy dibatasi pada judul besar. Statistik profil/artis memakai SF Pro, sementara timestamp/timer/equalizer tetap memakai font mono. Preset Ramping share lirik kini memakai SF Pro Display Semibold pada preview dan ekspor. Label tab serta total putaran diberi ellipsis agar teks panjang tidak meluber; verifikasi visual font sistem besar tetap memerlukan perangkat.
- **Font Heading Android & Desktop**: Mengganti Deezer dengan SF Pro Display untuk heading aplikasi; preset Lebar pada share lirik juga memakai SF Pro Display Heavy. Menghapus aset font Deezer yang tidak lagi digunakan; font body tetap SF Pro Text.
- **Header Profil Android**: Avatar Sunny diperbesar menjadi 88dp, nama lebih dominan, dan email dipindahkan ke Edit profil. Statistik atas kini hanya Favorit/Playlist agar total putaran tidak berulang dengan kapsul dengar di bawah. Tombol Bagikan yang belum berfungsi dihapus; Edit profil tetap memakai tombol sekunder solid. Skeleton mengikuti ukuran avatar dan dua penghitung baru; kapsul Total putaran/Artis teratas tetap.
- **Background Full Now Playing Android**: Background artwork kini mengikuti progres swipe carousel dengan crossfade dan blur tambahan, tanpa ikut bergeser. Artwork tetap dapat digeser seperti sebelumnya; pergantian lewat berikutnya/sebelumnya maupun remote juga memakai fade lembut. Grain dan lapisan gelap tetap agar teks terbaca, tanpa mengubah aturan pemutaran atau perpindahan perangkat.
- **Halaman Artis Android**: Hero full-bleed kini menempatkan nama besar, verified, dan statistik di kiri bawah pada HP maupun tablet. Aksi Ikuti memakai tombol sekunder solid, terpisah di kiri; acak lagu populer dan putar/jeda berada di kanan dengan tombol putar berwarna accent. Lagu populer menampilkan lima lagu awal, mempertahankan penanda lagu aktif serta Lihat semua, dan memindahkan favorit ke menu lagu agar judul lebih lega. Skeleton mengikuti susunan baru; diskografi dan bio tetap.
- **Putar di Sini Android**: Tombol **Putar di sini** kini meminta transfer perangkat sebelum melanjutkan lagu, sehingga desktop benar-benar berhenti dan audio tidak tetap berada di perangkat lama.
- **Sinkronisasi Radio & Handoff**: Perangkat yang mengambil alih pemutaran meneruskan mode radio dan seed yang sama, lalu hanya perangkat aktif yang memilih lagu radio berikutnya.
- **Bar pemutar Desktop & Android**: Saat lagu berganti di perangkat lain pada akun yang sama, judul, sampul, dan progres di bar pemutar ikut diperbarui tanpa membuka pemilih perangkat. Bar juga muncul meski belum ada lagu lokal, tanpa memindahkan audio dari perangkat yang sedang memutar.
- **Pemulihan pemutaran Desktop & Android**: Setelah membuka aplikasi atau masuk kembali ke akun, bar memprioritaskan sesi akun beserta posisi dan antreannya. Jika tidak ada sesi akun, bar menampilkan lagu terakhir dari **Baru saja didengar** dalam keadaan dijeda di `0:00`. Pemulihan tidak memulai audio atau mengambil alih perangkat lain.
- **Remote Play/Pause Antarperangkat**: Status putar/jeda kini hanya ditentukan oleh perangkat yang benar-benar menghasilkan audio. Aksi jeda internal tidak lagi membaca status cermin perangkat remote, sehingga perangkat yang baru dilanjutkan dari HP tidak langsung terhenti lagi; hal yang sama berlaku sebaliknya.
- **Mode tamu**: Tanpa login, pemutar tetap memulihkan sesi yang tersimpan di perangkat. Jika tidak ada sesi lokal, bar tidak mengambil lagu dari riwayat lokal.
- **Antrean Desktop di Windows**: Memperbaiki drag-and-drop di panel **Antrean** agar lagu dapat diurutkan kembali dengan menyeretnya.
- **Kontrol bar Desktop**: Saat bar menampilkan lagu dari perangkat lain, tombol suka dan unduh berlaku untuk lagu yang ditampilkan, bukan lagu lokal sebelumnya. Tombol putar/jeda dan berikutnya kini mengontrol perangkat aktif (termasuk dari tray dan shortcut media), sedangkan tombol sebelumnya dan geser posisi dinonaktifkan agar tidak mengubah pemutaran lokal.
- **Panel Antrean & Sedang Diputar Desktop**: Panel kanan tetap dapat dibuka untuk melihat lagu dan antrean perangkat aktif serta memutar langsung lagu dari antrean tersebut secara remote.
- **Perangkat Offline Dilepas Otomatis**: Server kini melepas kepemilikan pemutaran jika perangkat aktif tidak lagi mengirim heartbeat selama 60 detik (aplikasi ditutup, sleep, atau koneksi putus). Perangkat lain berhenti menampilkan status "sedang diputar di PC" yang basi dan bisa langsung memutar lagu tanpa menunggu perangkat lama kembali. Jika lagu atau tombol berikutnya ditekan tepat saat perangkat lama hilang, pemutaran otomatis jatuh ke perangkat lokal, bukan gagal diam-diam. Desktop juga mengirim status jeda saat keluar aplikasi.
- **Notifikasi Media Android**: Layanan media selalu dijalankan ulang saat aplikasi dibuka dan notifikasi status bar disegarkan saat pemutaran dialihkan kembali ke HP, sehingga tombol media tidak lagi hilang setelah handoff dari PC.
- **Perpindahan Perangkat Lebih Cepat**: Perangkat yang sedang menampilkan lagu dari perangkat lain kini menyiapkan URL stream lagu tersebut lebih dulu (hanya metadata, tanpa memutar audio), sehingga **Putar di sini** dan transfer antarperangkat langsung berbunyi tanpa menunggu pencarian stream. Android juga menyimpan URL stream selama 5 menit dan memulai lagu langsung pada posisi hasil sinkronisasi, bukan dari `0:00` lalu melompat.
- **Klaim Perangkat Tanpa Pemilik**: Setelah perangkat aktif dilepas karena offline, HP yang mulai memutar lagu kini langsung mengambil alih kepemilikan, bukan diam saja menunggu status perangkat diperbarui. Memutar lagu dari daftar mana pun setelah PC hilang tetap berbunyi.
- **Tidak Lagi Berhenti Sendiri**: Pemutaran di HP tidak lagi tiba-tiba berhenti hanya karena akun masih mencatat perangkat lain sebagai pemilik yang sedang dijeda atau sudah mati. Perangkat sekarang hanya mengalah (berhenti) bila perangkat lain benar-benar sedang memutar audio (`playing`), bukan sekadar tercatat sebagai pemilik.

---

## [1.0.8] - 2026-12-01

### Added

- **Catatan Perubahan di Pengaturan — Desktop & Android**: Menambahkan dialog riwayat pembaruan yang membaca `changelogs.md` yang sama; catatan dibundel bersama aplikasi agar tetap tersedia tanpa koneksi internet.
- **Sinkronisasi Artis Favorit**: Menambahkan sinkronisasi artis melalui `/v1/me/artists`, termasuk pembaruan koleksi antarperangkat melalui SSE.
- **Halaman Riwayat Android**: Memisahkan riwayat mendengarkan ke halaman tersendiri agar halaman Profil lebih fokus pada statistik dan pengelolaan akun.

### Changed & Removed

- **Satu Pemilik Pemutaran per Akun**: Desktop dan Android memeriksa ownership sebelum memulai audio dan melakukan transfer melalui `/v1/me/player/device` bila diperlukan. Membuka aplikasi atau berpindah tab tidak otomatis mengambil alih pemutaran. Pemeriksaan saat mulai audio membutuhkan koneksi server untuk pengguna yang masuk akun; koneksi terputus belum memaksa audio yang sudah berjalan berhenti.
- **Penghapusan Remote Commands Lama**: Menghapus integrasi `/v1/me/player/commands` yang sudah dipensiunkan backend, sambil mempertahankan perpindahan perangkat dan sinkronisasi status pemutaran.
- **Profil & MiniPlayer Android Lebih Ringkas**: Memindahkan edit profil dan keamanan akun ke sheet dari Profil, menempatkan Hapus Akun di bagian paling bawah, serta menghapus halaman akun dan kartu sinkronisasi yang duplikat. Bar MiniPlayer hanya menampilkan tombol play/pause dan perangkat terhubung; kontrol pemutar penuh dan gestur tetap tersedia.

### Fixed & Improved

- **Ownership, Konflik & SSE**: Audio lokal dijeda ketika ownership berpindah ke perangkat lain, termasuk pembatalan start yang masih tertunda. Pembaruan state tidak lagi mencoba merebut ownership lewat retry konflik; snapshot yang lebih lama diabaikan. Jalur mulai audio Android juga mencakup kontrol media sistem.
- **Status & Pengelolaan Perangkat**: Menambahkan keterangan Diputar di perangkat lain, memperbaiki identitas Perangkat saat ini agar mengacu ke perangkat lokal, serta merapikan daftar perangkat Android dengan ikon, ukuran kartu selaras, menu ubah nama/hapus, konfirmasi penghapusan, dan daftar yang dapat digulir. Tombol play MiniPlayer Android membuka pemilih perangkat ketika pemutaran dimiliki perangkat lain.
- **Sinkronisasi Koleksi Lebih Konsisten**: Snapshot cloud menjadi acuan koleksi yang dapat disinkronkan, tetap mempertahankan item khusus lokal dan data lokal ketika pengambilan koleksi gagal, serta menyebarkan perubahan koleksi melalui SSE.
- **Beranda & Koleksi Android**: Menyamakan ID Disukai menjadi `liked-songs`, memperbaiki navigasi dan pembaruan detailnya, membuat Koleksi tidak bergantung pada loading Beranda, serta membersihkan parameter, skeleton, dan bagian UI yang tidak terpakai.
- **Pengujian Regresi & Cleanup**: Menambah pemeriksaan keputusan ownership, jalur mulai audio, klasifikasi ikon perangkat, serta navigasi Beranda/Koleksi; membersihkan state dan callback yang sudah tidak digunakan pada kedua client.

---

## [1.0.7] - 2026-11-30

### Fixed & Improved

- **Desktop Audio Proxy Upstream Error Handling & Auto-Refresh**: Memperbaiki proxy audio lokal (`start_audio_proxy` di `src-tauri/src/innertube.rs`) agar tidak lagi mengubah status error upstream (`403`, `404`, `410`, dll.) menjadi `200 OK`, menambahkan `Cache-Control: no-store`, serta melakukan *re-resolve* URL stream otomatis satu kali apabila URL CDN `googlevideo.com` kedaluwarsa atau ditolak.
- **Desktop Multi-Client InnerTube Stream Fallback**: Memperluas `resolve_direct_stream` di `src-tauri/src/innertube.rs` agar mencoba beberapa client InnerTube secara berurutan (`VISIONOS`, `IOS`, dan `ANDROID_VR` dengan `gl: "ID"`) beserta penyimpanan `User-Agent` per stream (`CachedStreamEntry`), serta menunggu singkat kesiapan `proxy_port` saat startup agar pemutaran awal tidak jatuh ke `direct_url` dan terblokir CORS.
- **Desktop Playback Race Condition Guard & Auto-Retry**: Menambahkan `playbackRequestIdRef` di `loadAndPlayQueueIndex` (`src/App.tsx`) untuk membatalkan hasil resolve/play dari request yang sudah tertinggal saat user berpindah lagu dengan cepat dan mengabaikan `AbortError`, serta menambahkan handler `onError` pada `<audio>` dan `invalidatePrefetchCache` di `src/hooks/use-audio-engine.ts` untuk otomatis me-resolve ulang satu kali jika stream gagal dimuat.

---

## [1.0.6] - 2026-11-29

### Added

- **Blexsy Cloud Account & Full `spotifree-rs` Sync — Desktop & Android**: Integrasi penuh endpoint akun lokal (`POST /v1/auth/register`, `POST /v1/auth/login`, `POST /v1/auth/logout`, `GET /v1/me`, `PATCH /v1/me`, `POST /v1/me/password`, `DELETE /v1/me`) di Desktop (`src-tauri/src/account.rs`, halaman **Profil**) dan Android (`BlexsyAccountManager.kt`, `BlexsyAccountScreen.kt`, kartu akun di `ProfileScreen.kt`), termasuk sesi persisten (`account_session.json` / `SharedPreferences`), nama tampilan Unicode (`name`), ganti password, hapus akun permanen, serta manajemen perangkat (ubah nama & cabut sesi perangkat lain).
- **Custom Profile Avatar & Listening Stats**: Unggah/hapus foto profil (`/v1/me/avatar`) atau ganti seed avatar DiceBear pada Desktop & Android, serta statistik mendengarkan cloud (`/v1/me/stats` — total putar, lagu teratas, artis teratas).
- **Full Library Sync (Playlists, Liked Tracks, Saved Albums & History)**: Sinkronisasi otomatis playlist (termasuk edit nama/deskripsi/sampul dan ubah urutan lagu `/v1/me/playlists/{id}/tracks/reorder`), lagu disukai (`/v1/me/tracks`), album tersimpan (`/v1/me/albums`), dan riwayat putar (`/v1/me/history`) antar Desktop & Android.
- **Spotify Connect-Style Device Switcher & Real-Time Remote Control**: Ikon pindah perangkat (`MonitorSpeaker`) di navbar atas & bar pemutar bawah Desktop (`DeviceConnectPopover`) serta TopBar & MiniPlayer Android (`DeviceConnectBottomSheet`), terhubung secara real-time melalui SSE (`/v1/me/events`) untuk perpindahan perangkat 1 klik/tap (`/v1/me/player/device`), jeda otomatis saat perangkat lain mengambil alih, dan kendali remote (`play`, `pause`, `previous`, `next`, `seek`, `volume`, `repeat`) melalui `/v1/me/player/commands`.
- **GitHub Releases Update Checker — Desktop & Android**: Pengecekan versi otomatis saat aplikasi dibuka (dengan tombol **"Unduh"** langsung di toast pembaruan Desktop) dan pengecekan manual dari Pengaturan berbasis tag rilis `https://github.com/ariblekk/blexsy-music/releases`, lengkap dengan catatan rilis dan tautan unduh tervalidasi ke installer Windows (`.exe`/`.msi`) maupun APK Android (`.apk`).
- **Desktop 10-Band Web Audio Equalizer & Presets**: Equalizer real-time 10-band (`31 Hz–16 kHz`) berbasis Web Audio `BiquadFilterNode` dengan 6 preset bawaan (*Flat*, *Bass Boost*, *Vocal*, *Pop*, *Rock*, *Acoustic*) dan slider manual per-band di Pengaturan yang tersimpan secara persisten di `DesktopSettings`.
- **Desktop Always-on-Top Mini-Player**: Mode jendela kompak always-on-top yang berbagi elemen `<audio>` yang sama tanpa jeda pemutaran, menampilkan artwork, kontrol transport, progress slider, pratinjau 1 baris lirik aktif, serta tombol kembali ke jendela penuh (`Esc`) yang memulihkan ukuran jendela semula.
- **Desktop Drag-and-Drop Queue & Playlist Reorder**: Pengurutan antrean di Right Dock (menjaga indeks lagu aktif tetap akurat) dan pengurutan lagu pada playlist pengguna secara native HTML5 drag-and-drop dengan sinkronisasi cloud otomatis.
- **Desktop Keyboard Shortcuts, Live Tray Tooltip & Next-Track Stream Preload**: Pintasan keyboard baru (`M`/`Ctrl+M` mute, `ArrowLeft`/`ArrowRight` seek ±5 detik, `ArrowUp`/`ArrowDown` volume ±5%, `L` toggle Full Lyrics), tooltip System Tray dinamis (`Blexsy — Judul • Artis`), serta preload URL stream lagu berikutnya ~15 detik sebelum lagu selesai untuk transisi instan.

### Changed & Removed

- **Android Spotify Login Removal**: Menghapus alur login OAuth Spotify dan penyimpanan sesi akun Spotify di Android karena seluruh sinkronisasi pengguna kini menggunakan **Akun Blexsy**, sambil tetap mempertahankan browsing katalog Spotify publik (`SpotifyMetadata`/`SpotifyCatalog`) dan impor playlist Spotify publik via URL anonim.
- **Desktop Profile Modal & Cleanup**: Memindahkan aksi **Edit Profil** ke ikon di sebelah badge paket dan menjadikannya dialog modal (`.fluent-dialog`), menghapus blok handoff pemutaran tersimpan di atas Statistik Global, mengekstrak engine Web Audio & prefetch ke `src/hooks/use-audio-engine.ts`, serta membersihkan kelas CSS profil yang sudah tidak terpakai.

### Fixed & Improved

- **Android-to-Desktop Remote Commands**: Memperbaiki format payload `POST /v1/me/player/commands` di Android (`BlexsyAccountRules.buildPlayerCommandBody`) agar field `type` dan `value` berada di top-level sesuai spesifikasi `spotifree-rs`, serta memperbaiki kondisi _race_ saat fade-out 180ms di Desktop (`!audioFadeRef.current.isPausing`).
- **Desktop Device Switcher Popover Stability**: Memutus _infinite refresh loop_ pada `applyRemotePlayerSnapshot` di `src/App.tsx` dengan `accountDevicesRef` & `loadAndPlayQueueIndexRef`, memperbaiki styling tombol aksi di popover (`src/styles.css`), dan menaikkan `z-index` bar bawah saat popover aktif.
- **Android Update Dialog Footer Alignment**: Menyelaraskan tombol **Rilis**, **Nanti**, dan **Unduh Update** dalam satu baris terpusat secara vertikal di `AppUpdateAvailableDialog`.
- **Documentation**: Menambahkan `README.md` di root dan panduan build APK Android per-ABI (`-PsplitAbi`) di `README.md` serta `blexsy/README.md`.

---

## [1.0.5] - 2026-11-28

### Added

- **Blexsy Desktop (Windows — Tauri 2 + React + Rust)**: Rilis aplikasi desktop Windows dengan tata letak 3 kolom (Sidebar Koleksi yang dapat diperkecil menjadi rail ikon 72px, Stage Utama, dan Right Dock _Sedang Diputar_ / _Antrean_), pencarian katalog Spotify, halaman Home, Search, Library, Downloads, Artist, Album, Playlist, Genre, serta Full Lyrics.
- **Highest Native Audio Quality Streaming & Offline Downloads**: Selektor kualitas audio tertinggi (`select_best_audio_format`) tanpa transcoding WAV yang memilih format asli stereo terbaik (Opus/AAC bitrate efektif tertinggi, bebas DRC/dubbed) dengan unduhan bertahap (_chunked download_) dan akses langsung ke Explorer.
- **Full-Bleed Profile Page**: Halaman profil layar penuh dengan banner artwork blur, avatar DiceBear `notionists`, badge `Ultra Pro Max`, edit nama tampilan inline, serta statistik real-time (_Diputar_, _Disukai_, _Playlist_).
- **Synchronized Lyrics, Translation & Keep Awake**: Dukungan lirik tersinkronisasi (LRC & TTML per kata/baris), terjemahan otomatis ke Bahasa Indonesia, kontrol _Keep Screen Awake_, tombol _Resume autoscroll_, serta pratinjau lirik pada Right Dock.
- **Discord Rich Presence**: Integrasi status _Listening to Blexsy_ resmi dengan Application ID bawaan (`1576252210634039306`), dukungan timestamp progres lagu, artwork HTTPS, reconnect otomatis, serta opsi override Application ID di Pengaturan.
- **Smooth Audio Fade & Vertical Volume Popover**: Efek _cosine fade-in/fade-out_ halus saat play/pause, mute/unmute, sleep timer, hingga saat keluar aplikasi dari System Tray atau tombol tutup jendela, dilengkapi slider volume vertikal saat hover di bar pemutar bawah.
- **Safe HTML Artist Biography (`BioHtml`)**: Dukungan render format HTML aman (`b/strong`, `i/em`, `u`, `p`, `br`, dan tautan in-app `spotify:artist:` / `spotify:album:`) pada kartu Tentang Artis, Right Dock, dan modal biografi.
- **Unified `#8BC34A` Accent Theme**: Penyeragaman warna aksen utama Blexsy Green (`#8BC34A`) pada Desktop dan Android (termasuk migrasi otomatis dari warna bawaan lama di Android).

### Fixed & Improved

- **Playback Snapshot & Recent History Persistence**: Memastikan antrean terakhir, posisi detik pemutaran, dan riwayat _Diputar_ tersimpan konsisten saat perpindahan lagu, interval berkala, maupun saat keluar dari tray.
- **Right Dock & Lyrics UX Polish**: Menghilangkan lompatan scroll pada pratinjau lirik Right Dock (`overflow-anchor: none` dan tinggi kontainer tetap), memindahkan tombol _"Tampilkan lebih banyak"_ ke bawah baris lirik, serta menonaktifkan scaling/pertumbuhan tinggi slider saat hover.
- **Desktop Window & Packaging Hygiene**: Menambahkan batas ukuran jendela minimum (`800 × 600`), regenerasi ikon aplikasi & installer NSIS dari `public/icon.png`, serta pembaruan `.gitignore` untuk mengabaikan artefak build Node/Vite/Tauri/Rust dan untracking keystore lokal.
- **Android Queue Policy & Player Reliability**: Penyempurnaan aturan antrean (`QueuePolicy`) dan stabilitas pemutar audio (`AndroidBlexsyAudioPlayer`) beserta penambahan pengujian unit di `BlexsyLogicTest`.

---

## [1.0.4] - 2026-11-24

### Added

- **Hybrid Spotify Metadata Backend + Direct InnerTube Audio Architecture**: Seluruh pencarian katalog lagu (`/v1/search`), tangga lagu (`/v1/charts`), kategori genre (`/v1/browse`, `/v1/genre`), detail album (`/v1/album`), detail artis (`/v1/artist`), detail playlist (`/v1/playlist`), dan kredit lagu diambil dari backend metadata Spotify (`SpotifyMetadata` / `spotifree-rs` di `blexsy.blek.my.id`), sementara resolusi stream audio dan rekomendasi radio dijalankan langsung dari client ke YouTube Music InnerTube (`VISIONOS` & `WEB_REMIX`) serta lirik tersinkronisasi melalui `lrc.red` / `LRCLIB`.
- **Spotify Charts, Trending & Popular Feeds**: Integrasi tangga lagu harian/mingguan Spotify, daftar lagu trending, album populer, dan artis populer dengan dukungan _disk cache_ lokal (`ApiCache`) untuk pemuatan instan saat _cold-start_.
- **Direct VISIONOS Audio Stream Engine**: Resolusi stream audio langsung via client YouTube InnerTube `VISIONOS` dengan header `Referer: https://www.youtube.com/`, menjamin bebas error 403 chunk URL tanpa backend redirect audio dan tanpa decipher JS cipher.
- **Pure Studio Audio Stream Matching (`MUSIC_VIDEO_TYPE_ATV`)**: Saat memutar lagu dari katalog Spotify maupun mengambil rekomendasi radio, mesin pencocok `InnerTubeService` otomatis memprioritaskan rekaman studio resmi (`MUSIC_VIDEO_TYPE_ATV`) dan memfilter video klip (OMV), Shorts, live concert, maupun cover amatir (UGC) agar audio bebas dari dialog intro video klip.
- **Mochy Parametric Equalizer**: Porting lengkap DSP equalizer biquad RBJ dari Mochy (`Biquad`, `PeakLimiter`, dan `CustomEqualizerAudioProcessor`) terintegrasi langsung ke audio sink ExoPlayer via Media3 `DefaultRenderersFactory`.
- **10-Band Interactive EQ & Presets**: Menyediakan 14 profil preset bawaan (Flat, Bass Booster, Bass Reducer, Acoustic, Rock, Pop, Hip-Hop, Classical, Electronic, Jazz, Vocal Booster, dsb), kontrol Preamp (-12 dB s/d +12 dB), dan visualizer canvas interaktif (sweep-to-draw gesture dengan Catmull-Rom curve) yang tersimpan secara persisten pada SharedPreferences.
- **Mochy-Style InnerTube Automix Queue & Infinite Radio**: Pengambilan rekomendasi radio dan infinite autoplay langsung menggunakan InnerTube YouTube Music `/youtubei/v1/next` (`RDAMVM...` automix playlist dan token continuation) dengan aturan `QueuePolicy`, mendukung `playNext`, `addToQueue`, reorder drag-and-drop, dan penghapusan item antrean.
- **Physical Audio Quality Selector**: Kontrol kualitas audio (Data Saver 48-64kbps Opus/AAC, Balanced 128kbps AAC/Opus, Crisp 160kbps Opus itag 251/140) aktif secara fisik dengan direct stream itags.
- **Custom Lyrics Share Card**: Tekan dan tahan (_long-press_) baris lirik pada halaman Synced Lyrics untuk membuat kartu lirik (ekspor PNG full-card) dengan seleksi hingga 5 baris berurutan, 9 palet warna latar, opsi latar gambar dari Artwork Lagu / Banner Artis / Foto Profil Artis, serta 4 pilihan gaya font (_Klasik_, _Lebar_, _Ramping_, _Miring_) dan dukungan terjemahan.
- **SoundCloud-Style Waveform Progress Bar**: Scrubber di Full Player kini menampilkan visualisasi _dual-layer waveform_ interaktif (bar utama + pantulan bawah) dengan efek _magnification_ dan respons _haptic_ saat digeser.
- **Crossfade & Gapless Playback**: Pengaturan transisi antar lagu (`Off`, `3s`, `5s`, `8s`, `12s`) dengan _fade-out / fade-in_ halus yang terintegrasi penuh bersama fitur _Lewati Bagian Hening (Skip Dead Air)_ tanpa memicu _double-skip_.
- **Interactive Swipe MiniPlayer & Ambient Artwork Tint**: Geser ke kiri atau kanan langsung pada bar MiniPlayer untuk berpindah lagu dengan animasi _spring_ mulus beserta sampul lagunya, dilengkapi aksen gradasi warna halus (_ambient glow_) dari sampul lagu aktif pada MiniPlayer dan Bottom Navbar.
- **Lucide Vector Icon System**: Mengganti seluruh set ikon aplikasi ke _Lucide Icons_ berbasis Android Vector Drawable XML.
- **Spotify-Style Save System (`+` / `✓`)**: Mengganti ikon hati dengan tombol `+` dan centang hijau `✓` yang terhubung langsung ke _Liked Bangers_ serta pengelolaan multi-playlist dalam satu bottom sheet.
- **Real-Time Two-Way Spotify Sync**: Sinkronisasi otomatis (_auto-sync_) saat aplikasi dibuka untuk _Liked Songs_, _Playlists_, _Saved Albums_, dan _Followed Artists_, serta sinkronisasi dua arah langsung saat menambah/menghapus lagu playlist dan _follow/unfollow_ artis.
- **Standardized Aligned Track Numbers (`TrackTile`)**: Penyelarasan tampilan nomor urut lagu di semua daftar lagu (Playlist, Album, Artis, dan Koleksi) dengan slot nomor lebar tetap (28 dp) dan visualisasi status lagu aktif berwarna aksen hijau.
- **Curated Home Feed Rails**: Halaman Home menampilkan rail _Made For You_, _Top 50 Chart_, _Trending Songs_, _Popular Artists_, _Your Favorite Artists_ (khusus artis yang diikuti), dan _Playlist Collection_.
- **Unified Left-Aligned Segmented Tabs (`BlexsyTabs`)**: Segmented pill tabs pada halaman Equalizer dan Rilis Diskografi Artis (`All`, `Albums`, `Singles & EPs`) distandarisasi rata kiri (_align-left_) dan membungkus lebar konten (_wrap-width_).
- **Standardized Aligned Track Numbers (`TrackTile`)**: Penyelarasan tampilan nomor urut lagu di semua daftar lagu (Playlist, Album, Artis, dan Koleksi) dengan slot nomor lebar tetap (26 dp) dan visualisasi status lagu aktif berwarna aksen hijau.
- **New Releases Carousel & "Show all" Action**: Pembatasan carousel rilis baru di Home Feed maksimal 10 album, dilengkapi aksi _"Show all"_ menuju tampilan daftar rilis lengkap (`PlaylistDetail`).
- **Unified Left-Aligned Segmented Tabs (`BlexsyTabs`)**: Segmented pill tabs pada halaman Profile, Equalizer, dan Artist distandarisasi rata kiri (_align-left_) dan membungkus lebar konten (_wrap-width_).
- **Per-ABI Release APK Splits**: Dukungan pembuatan APK rilis terpisah per arsitektur (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`, dan `universal`) melalui opsi Gradle `-PsplitAbi`.

### Fixed & Improved

- **Artist Discography & Detail Page Cleanup**: Menambahkan tab `"All"` pada bagian rilis diskografi artis (gabungan Album dan Singles & EPs terurut berdasarkan tahun), menyeragamkan warna latar halaman Artis, Playlist, dan Album ke warna tema gelap bawaan, serta menghapus teks label _kicker_ berlebih di atas judul halaman.
- **Streamlined Profile Page**: Menyederhanakan tampilan profil menjadi header akun, 3 statistik utama, dan daftar _Riwayat Diputar (Listening History)_ secara langsung.
- **Spotify Mosaic & Image URI Normalization**: Memperbaiki pembacaan URL cover playlist Spotify (`spotify:mosaic:...` dan `spotify:image:...`) agar sampul playlist selalu tampil.
- **Unplayable / Taken-Down Track Filtering**: Lagu yang terkena _takedown_ atau tidak tersedia (`isPlayable = false`) kini otomatis diredupkan, dinonaktifkan dari klik, dan dilewati otomatis dari antrean pemutaran.
- **Hardware Bitmap Palette Extraction Fix**: Memperbaiki ekstraksi warna dominan sampul album pada Coil 3 (`allowHardware(false)`) agar warna aksen MiniPlayer, Navbar, dan Player selalu terdeteksi akurat.
- **Dock Spacing Refinement**: Mengurangi celah vertikal antara floating `MiniPlayer` dan `BottomNav` menjadi lebih rapat dan terpadu (4 dp).
- **Prevented YouTube Video Audio Leaks**: Mengganti sumber tangga lagu Home dari carousel video `FEmusic_explore` ke kurasi Top Hits studio murni, menghilangkan suara percakapan intro video, tepuk tangan live concert, dan rekaman cover amatir.
- **Cleaned Video Tag Titles**: Pembersihan otomatis tag judul video (`(Official Music Video)`, `[Official Video]`, `(Live Session)`, dsb) pada UI pemutar dan daftar lagu.
- **Restored Standard Playback Behavior on Tap**: Mengetuk lagu pada hasil pencarian atau daftar kini memutar antrean lagu konteks aslinya secara natural layaknya Spotify/Apple Music, bukan otomatis memaksa masuk ke mode radio.
- **Full Queue State Recovery**: Memulihkan hingga 100 lagu lengkap beserta jenis antrean (`QueueSource.CONTEXT` atau `RADIO`) dan data seed aslinya saat aplikasi dibuka kembali.
- **Player & ExoPlayer Desynchronization Fix**: Memperbaiki kondisi desync ketika memulai radio pada lagu yang sedang aktif serta penanganan otomatis penyelarasan _media items_ saat manipulasi antrean.

---

## [1.0.3] - 2026-10-26

### ✨ Added

- **Synchronized Lyrics with `lrc.red`**: Integrasi lirik tersinkronisasi dengan parser LRC multi-timestamp, penyorotan baris aktif secara real-time, dan fitur tap-to-seek langsung ke posisi waktu baris lirik.
- # **Interactive Lyrics Controls**: Seekbar interaktif dengan scrubber responsif dan tombol play/pause di bagian bawah layar lirik untuk kontrol pemutaran langsung.
- **Dynamic Auto-Hiding Lyrics Controls**: Seekbar dan kontrol player kini otomatis tersembunyi saat pengguna menggulir ke bawah untuk membaca lirik, dan otomatis muncul kembali saat menggulir ke atas, berada di sekitar lirik aktif, mengetuk baris lirik, atau saat kembali ke auto-scroll aktif.
- **Keep Screen Awake on Lyrics**: Layar lirik secara otomatis menjaga layar perangkat tetap menyala (_keep screen awake_) selama lagu diputar melalui Android native platform channel.
- **Smooth Lyrics Transitions**: Transisi cross-fade lembut (`AnimatedSwitcher`) antar-lagu di layar lirik dan auto-scroll presisi berbasis kurva kubik (`easeInOutCubic`) bebas jitter tipografi.
- **Provider Credits & Attribution**: Atribusi teks untuk penyedia lirik sesuai pedoman lrc.red serta pembaruan section Credits di dialog About Settings (lrc.red, Spotify, YouTube Music).

### ⚡ Performance & Optimization

- **Optimized Artwork Resolution**: Menurunkan resolusi cover Spotify ke ukuran medium (200px–450px) dan membatasi ukuran decoding memori (`cacheWidth`) di Flutter untuk mempercepat pemuatan halaman dan efisiensi kuota.

### 🐛 Fixed & Improved

- **LRC Timestamp Sanitization**: Pembersihan menyeluruh kebocoran format waktu `[mm:ss.xx]`, `[mm:ss:xx]`, tag metadata `[ar:...]`, dan tag word-level `<...>` dari teks baris yang ditampilkan ke pengguna.
- **Dynamic Track Change Synchronization**: Memperbaiki bug di mana layar lirik terkunci di lagu sebelumnya saat antrean berpindah lagu secara otomatis maupun manual.
- **Player Modal Cleanup**: Menghilangkan kartu foto dan nama artis berulang di bawah card cuplikan lirik pada modal pemutar utama.

---

## [1.0.2] - 2026-10-25

### ✨ Added

- **Queue Rebuild Action**: Tombol aksi `REBUILD` di samping tombol clear pada header antrean pemutaran untuk membuat ulang antrean rekomendasi lagu secara dinamis dari lagu yang sedang diputar.
- **Clear Queue Confirmation Dialog**: Dialog konfirmasi peringatan (`AppAlertDialog`) sebelum mengosongkan antrean lagu untuk mencegah aksi hapus yang tidak disengaja.

### 🐛 Fixed & Improved

- **Queue & Audio Player Synchronization**: Mengatasi desinkronisasi `ConcatenatingAudioSource` dengan antrean saat `clearQueue()`, penghapusan lagu aktif pada `removeFromQueue()`, serta penanganan `addToQueue()` saat player belum aktif (_reported by Ridwan Saidi_).
- **Seamless Queue Item Seeking**: Mengetuk lagu di bottom sheet antrean kini langsung melompat (_seek_) ke indeks lagu tanpa menghancurkan dan memuat ulang seluruh playlist audio source dari awal.
- **Batch Refill & Shuffle Prefetch**: Pengisian ulang antrean rekomendasi radio kini menggunakan operasi batch `addAll`, dan penentuan prefetch lagu berikutnya kini mengikuti indeks pemutar saat mode shuffle aktif.

---

## [1.0.1] - 2026-10-25

### ✨ Added

- **Chart Rank Movements**: Indikator pergerakan peringkat pada Top 50 (naik `▲`, turun `▼`, tetap `➖`, dan lagu baru `NEW`) yang dikalkulasi otomatis tiap pergantian hari di database.
- **Smart "For You" Recommendation Engine**: Sistem rekomendasi mandiri berjenjang berdasarkan aktivitas riil pendengar (`recent` → `favorites` → `search` → `top chart`) tanpa terhapus saat riwayat pencarian dibersihkan.
- **Granular Search History Removal**: Fitur hapus satu per satu kata kunci pencarian pada tab Explore via tombol close pada chip riwayat.
- **Persistent Song Credits Caching**: Penyimpanan lokal untuk song credits di memori & penyimpanan perangkat, menghilangkan kebutuhan scraping berulang kali.
- **Dynamic Home Quotes**: Koleksi teks jenaka dan jokes musik acak pada halaman Home yang otomatis berganti saat ditarik (_pull-to-refresh_).
- **In-App Update Checker & About Dialog**: Pengecekan otomatis rilis terbaru via GitHub Releases API serta peluncuran browser eksternal via native Android Intent.
- **In-App Contributors Viewer**: Integrasi tampilan kontributor komunitas langsung dari berkas markdown GitHub via native Material widget.
- **Persistent Playback State Recovery**: Pemulihan antrean lagu (_queue_), lagu terakhir, dan detik posisi pemutaran saat aplikasi dibuka kembali.

### 🐛 Fixed & Improved

- **Guest Mode Authentication**: Refactoring middleware otentikasi server agar mode tamu dapat mencari katalog lagu, melihat tangga lagu, dan streaming audio tanpa hambatan HTTP 401 (_reported by Romy Jatmiko_).
- **Task Removal Lifecycle**: Terminasi pemutar audio, notifikasi media, dan Android Foreground Service seketika aplikasi ditutup dari Recent Apps (_suggested by Ridwan Saidi_).
- **Daily Midnight Chart Cache**: Kebijakan refresh cache Top 50 di database PostgreSQL diubah menjadi harian tepat pukul 00:00 waktu server dengan proteksi fallback data lokal.
- **Optimized Home History**: Rail riwayat putar (_Recently played_) di halaman Home dibatasi 10 lagu terbaru untuk performa render yang lebih ringan dan konsisten dengan rail Top 10 Chart.

---

## [1.0.0] - 2026-10-25

### 🚀 Initial Release

- Integrasi katalog dan metadata musik Spotify.
- Resolusi dan streaming audio native dari YouTube Music.
- Pemutar audio latar belakang (_background audio_) dengan notifikasi kontrol media dan lockscreen.
- Fitur pencarian lagu, artis, album, dan genre.
- Pengelolaan pustaka musik pribadi, daftar putar (_playlist_), dan lagu yang disukai (_favorites_).
- Otentikasi sesi berbasis email dan kode verifikasi (OTP).
