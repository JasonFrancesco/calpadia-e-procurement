# DESIGN.md: Arah Desain & Sistem UI
# Aplikasi Web E-Procurement Internal (Fase 1)

> **Design Read:** Reading this as an internal desktop-first enterprise E-Procurement workspace (Budgeting, Katalog, Purchase Requisition, HPS, Vendor Onboarding) for Finance, Requestors, Approvers, Tim E-Proc, QS, and Vendors, in a disciplined ledger-and-dossier visual language, dial **ENERGY 1 / RHYTHM 2 / MOTION 1**.

---

## 1. Identitas Brand & Logo Resmi Calpadia (R-23, R-37)

| Atribut | Ketentuan Terkunci |
|---|---|
| **Nama Aplikasi Sementara** | `E-Procurement` (Calpadia Sistem Integrasi) |
| **File Logo Resmi** | `docs/assets/calpadia-logo.png` (`233x86 px`, akan ditempatkan di `public/brand/calpadia-logo.png` saat inisialisasi Next.js). |
| **Perlakuan Logo di Dark Mode** | Karena wordmark `CALPADIA` berwarna navy gelap (`#262B41`) di latar terang, di **Dark Mode** logo ditempatkan di atas plakat terang (`#F8F9FA`, radius `6px`, padding `4px 10px`) agar kontras wordmark tetap tajam dan tidak melanggar brand guideline (`R-34`). |
| **Palet Warna Resmi (Diekstrak dari Logo)** | Navy Wordmark `#262B41`, Biru Pita `#3195DE` (Light AA `#0E6BB0`, Dark AA `#4EA8E8`), Oranye-Emas `#FB9C0E` (Light AA `#A85700`, Dark AA `#FB9C0E`), Merah Titik `#E00404` (dipakai fungsional untuk Hard Block / Ditolak: Light AA `#C90808`, Dark AA `#FF6B6B`). |
| **Mode Tema (R-21, R-34)** | **Light + Dark Mode Toggle Penuh.** Kedua mode fungsional, konsisten, dan terverifikasi lolos kontras WCAG AA (`>= 5.2:1`) pada seluruh layar (`SCR-01` s/d `SCR-26`). |

---

## 2. Three Dials & Five Levers (Antislop Part 3)

### 2.1 Deklarasi Three Dials
| Dial | Nilai | Alasan Operasional |
|---|---|---|
| **ENERGY** | **1 (Calm)** | Pengguna bekerja harian dengan nominal anggaran, validasi dokumen legalitas, dan persetujuan berjenjang. Tampilan tenang menjaga ketelitian dan mengurangi kelelahan mata. |
| **RHYTHM** | **2 (Balanced)** | Halaman daftar data memakai struktur konsisten agar cepat dipindai, sementara halaman keputusan kritis (`List Approval Detail`, `Form HPS`, `Login`) menggunakan komposisi *split-pane* (referensi di kiri, aksi di kanan) agar tidak monoton. |
| **MOTION** | **1 (Minimal Functional)** | Transisi cepat (120ms sampai 160ms) hanya pada respon hover, buka/tutup modal, collapse sidebar, dan munculnya pesan validasi. Tidak ada animasi masuk melompat, tidak ada *pulse* atau *glow* berulang. Wajib mematuhi `prefers-reduced-motion: reduce`. |

### 2.2 Five Levers (Identitas Visual Non-Generik)
1. **One focal point per screen:** Setiap layar dibangun dari satu keputusan utama pengguna, bukan kumpulan kartu setara. Contoh: `SCR-25 List Approval` memusatkan perhatian pada panel keputusan dan tabel perbandingan *Before vs After*; `SCR-24 Form HPS` memusatkan perhatian pada bar perbandingan real-time `Total HPS vs Estimasi PR`.
2. **Hierarchical contrast:** Pembedaan judul halaman, angka nominal (`tabular-nums`), label field, dan metadata audit dilakukan melalui ukuran, bobot huruf, dan kontras teks, bukan menumpuk kotak berbatas (*nested boxes*).
3. **Whitespace as structure:** Seksi form panjang (Registrasi Vendor, UR & PR) dipisahkan oleh ruang vertikal berjenjang (`24px` antar grup field, `40px` antar seksi) dan garis horizontal tipis (`1px`), bukan kartu di dalam kartu.
4. **One deliberate accent:** Warna aksen brand (dari logo perusahaan) hanya dipakai pada CTA utama halaman, penanda menu aktif, dan indikator fokus keyboard. Tidak disebar ke semua ikon, border, atau latar belakang.
5. **Identity motif ("Ledger & Approval Stamp"):**
   - Baris ringkasan finansial (`Anggaran Tahunan`, `Alokasi`, `Budget Hold`, `Sisa Anggaran`, `Total HPS`) memakai garis batas atas-bawah bergaya buku besar (*ledger rule*) dengan perataan angka rata kanan.
   - Dokumen HPS yang telah disahkan (`Disetujui - Terkunci`) menampilkan stempel persegi berbingkai tegas (*crisp approval stamp*) berisi `Nomor HPS`, `Nama Approver`, dan `Timestamp ISO-8601`.

---

## 3. Tipografi & Sistem Ikon (R-04, R-06, R-31)

### 3.1 Tipografi (Menghindari AI Default Roster)
- **Font Utama (UI & Heading):** `IBM Plex Sans` (`400`, `500`, `600`, `700`).
  - *Alasan (R-06, R-31):* Dirancang untuk antarmuka industrial dan finansial dengan karakter huruf terbuka, keterbacaan tinggi di tabel padat, serta menghindari kesan generik dari default AI (`Inter`, `Geist`, `Space Grotesk`).
- **Font Teknis (Data & Kode):** `IBM Plex Mono` (`400`, `500`).
  - *Alasan (R-06, R-31):* Dipakai **hanya untuk data terstruktur** (Kode Cost Center, Kode Item Katalog, No. PR, Nomor HPS, nominal Rupiah dengan `font-variant-numeric: tabular-nums`, timestamp `ISO-8601`, dan `IP Address` di Audit Trail). **Dilarang** dipakai sebagai heading besar dekoratif atau label uppercase ber-tracking lebar.

| Peran Teks | Ukuran | Bobot | Line Height | Penggunaan |
|---|---|---|---|---|
| `Page Title (H1)` | `24px` (`1.5rem`) | `600` | `1.25` | Satu per halaman, judul operasional layar |
| `Section Title (H2)` | `16px` (`1rem`) | `600` | `1.35` | Pemisah grup form atau panel detail |
| `Body / Table Cell` | `14px` (`0.875rem`) | `400` | `1.5` | Teks utama, nilai input, isi tabel |
| `Field Label / Table Head` | `12px` (`0.75rem`) | `600` | `1.4` | Label form dan header kolom (Sentence case, tanpa extreme tracking) |
| `Financial Figure` | `14px` / `20px` | `600` | `1.2` | Nominal Rupiah (`tabular-nums`, rata kanan di tabel) |
| `Audit / Code Token` | `12px` (`0.75rem`) | `400` | `1.4` | `IBM Plex Mono` untuk No. PR, HPS, ISO-8601, IP |

### 3.2 Sistem Ikon (R-04)
- **Library Ikon:** **`Phosphor Icons`** (`@phosphor-icons/react`), menggunakan bobot `regular` (1.5px stroke geometris) untuk aksi normal dan `fill` atau `bold` untuk status navigasi aktif.
- *Alasan (R-04, R-31):* Memberikan siluet ikon yang konsisten dengan karakter presisi `IBM Plex` dan membedakan aplikasi dari tampilan standar `Lucide` yang umum pada hasil generate AI.
- **Aturan Ketat:** Dilarang menggunakan emoji dekoratif di judul, tombol, badge, atau pesan UI. Ikon hanya dipakai jika memperjelas fungsi; setiap tombol khusus ikon wajib memiliki `aria-label` dan ikon diberi `aria-hidden="true"` (`R-39`).

---

## 4. Sistem Warna Dual-Theme & Token Tailwind CSS v4 (R-01, R-21, R-25, R-29, R-34)

Batasan palet sesuai `R-29`: **2 warna inti netral + 1 warna brand utama + 1 warna aksen brand** (ditambah 3 warna semantik khusus status operasional: Sukses/Aktif, Peringatan/Revisi, Bahaya/Hard Block). Seluruh pasangan teks dan latar belakang wajib memenuhi kontras minimum **WCAG AA (`>= 4.5:1` teks normal, `>= 3:1` teks besar)**.

Blok CSS di bawah menggunakan mekanisme resmi **Tailwind CSS v4 (`@theme inline`)** dengan seluruh warna diekstrak langsung dari logo resmi **Calpadia** (`docs/assets/calpadia-logo.png`) dan seluruh pasangan teks/latar terverifikasi lulus kontras WCAG AA (`>= 5.2:1`):

```css
@import "tailwindcss";

:root {
  /* Neutral Ledger Surface (Light Mode, selaras dengan navy #262B41 Calpadia) */
  --surface-canvas: #F5F6F8;
  --surface-panel: #FFFFFF;
  --surface-subtle: #ECEFF4;
  --border-default: #D8DDE6;
  --border-strong: #B8C1D1;

  /* Typography (Navy Wordmark Calpadia) */
  --text-primary: #262B41;        /* Kontras 13.96:1 pada #FFFFFF */
  --text-secondary: #4B536B;      /* Kontras 7.5:1 pada #FFFFFF */
  --text-muted: #5F6780;          /* Kontras 5.4:1 pada #FFFFFF */

  /* Calpadia Brand Colors (Verified WCAG AA Light Mode) */
  --brand-primary: #0E6BB0;       /* Turunan Calpadia Blue #3195DE, kontras 5.60:1 */
  --brand-primary-fg: #FFFFFF;
  --brand-accent: #A85700;        /* Turunan Calpadia Gold #FB9C0E, kontras 5.21:1 */

  /* Semantic Status (Fungsional murni untuk status FSD) */
  --status-success: #156B3D;      /* Kontras 6.56:1 */
  --status-success-bg: #EAF6EF;
  --status-warning: #A85700;      /* Selaras Calpadia Gold, kontras 5.21:1 */
  --status-warning-bg: #FEF4E6;
  --status-danger: #C90808;       /* Selaras Calpadia Red #E00404, kontras 5.96:1 */
  --status-danger-bg: #FDECEC;
}

[data-theme="dark"] {
  /* Neutral Slate-Navy Surface (Dark Mode, turunan gelap dari #262B41 Calpadia) */
  --surface-canvas: #12161F;
  --surface-panel: #1A1F2B;
  --surface-subtle: #232A3A;
  --border-default: #2F384D;
  --border-strong: #46526E;

  /* Typography */
  --text-primary: #F2F4F8;        /* Kontras 14.96:1 pada #1A1F2B */
  --text-secondary: #B8C2D4;      /* Kontras 8.9:1 pada #1A1F2B */
  --text-muted: #8E9BB3;          /* Kontras 5.7:1 pada #1A1F2B */

  /* Calpadia Brand Colors (Verified WCAG AA Dark Mode) */
  --brand-primary: #4EA8E8;       /* Selaras Calpadia Blue, kontras 6.35:1 */
  --brand-primary-fg: #12161F;    /* Kontras 6.97:1 pada #4EA8E8 */
  --brand-accent: #FB9C0E;        /* Calpadia Gold eksak, kontras 7.74:1 */

  /* Semantic Status (Dark Mode WCAG AA) */
  --status-success: #4CD489;      /* Kontras 8.70:1 */
  --status-success-bg: #143324;
  --status-warning: #FB9C0E;      /* Kontras 7.74:1 */
  --status-warning-bg: #36260C;
  --status-danger: #FF6B6B;       /* Kontras 5.94:1 */
  --status-danger-bg: #3A181C;
}

@theme inline {
  --font-sans: "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, monospace;

  --color-canvas: var(--surface-canvas);
  --color-panel: var(--surface-panel);
  --color-subtle: var(--surface-subtle);
  --color-border: var(--border-default);
  --color-border-strong: var(--border-strong);
  --color-ink: var(--text-primary);
  --color-ink-secondary: var(--text-secondary);
  --color-ink-muted: var(--text-muted);
  --color-brand: var(--brand-primary);
  --color-brand-fg: var(--brand-primary-fg);
  --color-accent: var(--brand-accent);
  --color-success: var(--status-success);
  --color-success-bg: var(--status-success-bg);
  --color-warning: var(--status-warning);
  --color-warning-bg: var(--status-warning-bg);
  --color-danger: var(--status-danger);
  --color-danger-bg: var(--status-danger-bg);

  --radius-control: 4px;
  --radius-panel: 6px;
  --radius-modal: 8px;
}
```

---

## 5. Arsitektur Layout & Komponen Anti-Slop (R-05, R-10 s/d R-14, R-24, R-26, R-27, R-32, R-39)

### 5.1 Designed Navigation Shell (Menghindari Scaffold Sidebar)
- **Grup Navigasi Jelas (hanya menampilkan menu sesuai role aktif, nol dead link `R-24`):**
  - Grup 1 `Utama`: `Dashboard`, `List Approval` (badge angka real hanya muncul jika pending > 0).
  - Grup 2 `Perencanaan`: `Repository Budgeting`, `Repository Katalog`, `Purchase Requisition`, `Repository HPS`.
  - Grup 3 `Pengelolaan`: `Vendor Management`, `Administrasi & Pengaturan` (khusus Super Admin).
- **Penanda Aktif Tahan Collapse:** Item aktif ditandai dengan kombinasi warna latar lembut + bobot teks `600` + ikon `fill` + indikator tepi kiri vertikal (`3px` warna brand) yang tetap terlihat saat sidebar diciutkan ke mode ikon (`64px`).
- **Kontrol Nyata:** Tombol collapse sidebar memakai `<button aria-expanded="...">` dengan label aksesibel; tombol toggle tema (`Light / Dark`) terpasang di top bar dan bekerja instan di semua layar; pada viewport sempit/mobile (`< 1024px`), sidebar berubah menjadi *slide-over drawer* yang bisa ditutup dengan `Escape` (`R-03`, `R-32`).

### 5.2 Komposisi Layar Berbasis Keputusan (Menghindari Default 4-Stat-Card Dashboard)
- **Dashboard (`SCR-26`) tidak memakai 4 kartu statistik seragam + grafik hiasan.** Isi halaman langsung menampilkan daftar pekerjaan yang perlu diputuskan user saat itu:
  - `Approver` / `Finance Head`: langsung dibuka pada tabel ringkas `Menunggu Persetujuan Anda` (urut due date terdekat) dengan tombol `Review`.
  - `Requestor`: langsung dibuka pada *ledger strip* `Sisa Anggaran Divisi` + daftar PR yang berstatus `Draft` atau `Perlu Revisi`.
  - `Tim E-Proc`: antrean terpisah untuk `Registrasi Vendor Menunggu Verifikasi`, `PR Menunggu Review`, dan `PR Disetujui Belum Ada Penyusun HPS`.
  - `Penyusun HPS (QS)`: daftar tugas HPS aktif lengkap dengan *due date* dan sisa hari.
- **Layar Split-Pane untuk Keputusan Kritis:**
  - `SCR-05` (Validasi Vendor), `SCR-22` (Review PR E-Proc), `SCR-24` (Penyusunan HPS), dan `SCR-25` (Detail Approval) menggunakan layout 2 kolom asimetris (`65%` dokumen/data utama + `35%` panel keputusan & riwayat audit *sticky*) agar reviewer bisa membaca data sekaligus mengisi catatan tanpa menggulung bolak-balik.
- **Sticky Comparison Bar pada Form Budgeting & HPS:**
  - Saat mengisi nominal di `SCR-15`, `SCR-21`, dan `SCR-24`, panel bawah menampilkan perbandingan langsung `Nominal Diajukan vs Batas Anggaran` dan menandai status *Hard Block* secara tegas sebelum tombol submit ditekan.

### 5.3 Disiplin Radius, Shadow, Badge & Aksesibilitas
- **Radius (`R-11`):** Input, badge status, dan checkbox memakai `4px`; tombol dan panel memakai `6px`; modal memakai `8px`. Tidak ada bentuk *pill* seragam di seluruh halaman.
- **Shadow & Glass (`R-10`, `R-12`, `R-13`):** Panel tabel dan form duduk datar (`flat`) dengan border `1px` agar permukaan tidak terasa melayang. Shadow halus hanya dipakai pada elemen yang benar-benar melayang di atas halaman: modal, dropdown popover, dan sticky action bar. Nol glassmorphism, nol glow.
- **Status Badge (`R-09`):** Hanya dipakai untuk status nyata dari State Machine FSD (`Menunggu Verifikasi`, `Perlu Revisi`, `Budget Hold`, `Disetujui - Terkunci`, `Rejected`). Bentuk persegi tumpul `4px`, latar semantik lembut + teks kontras AA, tanpa titik berkedip (*no pulsing dot*).
- **3 State Wajib di Setiap Tampilan Data (`R-27`):**
  - *Empty State:* Menyebutkan penyebab spesifik dan satu tombol aksi nyata (contoh: *"Belum ada pengajuan PR di divisi Anda. Mulai dengan mengajukan penggunaan budget atau pilih rencana belanja yang sudah aktif."* + tombol `Buat PR`).
  - *Loading State:* Menyebutkan data apa yang sedang dimuat (*"Memuat daftar item katalog..."*) dengan skeleton proporsional yang sesuai kolom tabel asli.
  - *Error State:* Menyebutkan kegagalan secara jujur beserta tombol `Coba Muat Ulang`.
- **Keyboard & Semantik (`R-32`, `R-39`):**
  - `cursor: pointer` pada seluruh elemen interaktif aktif dan `cursor: not-allowed` pada elemen nonaktif di base CSS layer.
  - Semua aksi memakai `<button>`, navigasi memakai `<a href>`, seluruh modal dapat ditutup dengan `Escape`, dan `focus-visible` memakai ring `2px` warna aksen dengan offset `2px`.

### 5.4 Pedoman Copywriting UI Bahasa Indonesia (R-02, R-15, R-16, R-23, R-38)
- **Dilarang memakai karakter em dash** pada seluruh teks antarmuka; gunakan koma, titik, titik dua, atau tanda hubung biasa (`-`) seperlunya.
- **CTA Spesifik (bukan generik):** Gunakan `Ajukan Penggunaan Budget`, `Simpan Import`, `Submit UR & PR`, `Tugaskan Penyusun HPS`, `Submit HPS`, `Approve`, `Minta Revisi`, `Tolak`.
- **Placeholder Jujur:** Gunakan label deskriptif seperti `Contoh: CC-IT-001`, `nama@perusahaan.co.id`, `Masukkan 13 digit NIB`. Dilarang mengisi placeholder dengan nama/email fiktif (`John Doe`, `Budi Santoso`, angka dummy tak bertanda).

---

## 6. Matriks Alasan Satu Baris (Kunci Kepatuhan R-31)

| Keputusan Desain | Alasan Satu Baris |
|---|---|
| **Palet netral batu/arang + slot warna logo** | Menjaga netralitas angka finansial dan memastikan warna utama nanti 100% mengikuti identitas logo perusahaan tanpa melanggar brand guideline. |
| **Dual-theme Light + Dark penuh** | Memenuhi kebutuhan pilihan pengguna internal untuk kerja harian lama di layar desktop dengan kontras WCAG AA terverifikasi di kedua mode. |
| **Font `IBM Plex Sans` + `IBM Plex Mono`** | Memberikan keterbacaan presisi dan angka tabular yang rapi di tabel anggaran/HPS sekaligus menghindari tipografi default AI. |
| **Ikon `Phosphor Icons`** | Menghindari kesan generik default Lucide dan selaras dengan garis geometris tipografi `IBM Plex`. |
| **Layout split-pane pada layar review & approval** | Memungkinkan Approver dan Tim E-Proc membaca data/dokumen sekaligus menulis catatan keputusan tanpa kehilangan konteks. |
| **Motif Ledger Rule & Approval Stamp** | Memberi karakter khas sistem keuangan dan pengadaan internal yang relevan dengan fungsi penguncian HPS dan kontrol anggaran. |
| **Tanpa nested boxes, tanpa glow, tanpa glass** | Memaksimalkan ruang informasi pada tabel desktop padat dan menjaga fokus mata pada angka dan tombol keputusan. |
