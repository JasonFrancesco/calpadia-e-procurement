# Spesifikasi Layar & Field-by-Field (Screen Specification)
# Sistem Web E-Procurement Internal — Fase 1 (Cakupan FSD)

---

## 1. Standar Umum UI, Format Data & Validasi (Desktop-First)

| Aspek | Standar Aplikasi |
|---|---|
| **Cakupan Dokumen** | Selaras dengan **PRD v1.1 (Fase 1 — Cakupan 6 Modul FSD + Administrasi & List Approval)**. Layar Modul Pengadaan/Tender akan ditambahkan pada Fase 2 setelah FSD Pengadaan tersedia. |
| **Resolusi Target** | Optimal desktop `1280×720` – `1920×1080`, fungsional minimal `1024px`. |
| **Format Mata Uang** | Rupiah (`IDR`), tampilan `Rp 1.250.000`, disimpan sebagai `NUMERIC(18,2)`. |
| **Format Tanggal & Waktu** | Tampilan UI `DD MMM YYYY HH:mm WIB` (atau `DD/MM/YYYY`), penyimpanan & Audit Trail memakai `ISO-8601`. |
| **Alasan Wajib** | Setiap aksi `Reject`, `Minta Revisi`, `Tolak`, `Nonaktifkan`, dan `Batalkan Pengajuan` **wajib** menyertakan kolom `Catatan / Alasan` (minimal 10 karakter). |
| **Ketahanan Isian Form** | Ketika validasi gagal, **seluruh isian pengguna tetap dipertahankan** dan pesan error tampil *inline* per field. |
| **Format & Ukuran File** | Default parameter sistem: Dokumen (`PDF`), Spreadsheet (`XLSX`, `CSV`), Gambar (`JPG`, `PNG`); batas **maksimal `5 MB` per file** (dikonfigurasi di `SCR-11`). |
| **Aksi Hapus Data** | Tidak ada *hard delete* pada User, Cost Center, Katalog, PR, maupun HPS (hanya nonaktif/batal demi integritas audit trail). |

---

## 2. Indeks Daftar Layar Fase 1 (`SCR-01` s/d `SCR-26`)

| Kode | Nama Layar | Modul | Role Utama |
|---|---|---|---|
| `SCR-01` | Halaman Login | FR-01 | Publik (Internal & Vendor) |
| `SCR-02` | Halaman Lupa Password | FR-01 | Publik (Internal & Vendor) |
| `SCR-03` | Halaman Atur Password & Aktivasi Akun | FR-01 | Publik (via Link Email) |
| `SCR-04` | Form Registrasi Vendor Publik | FR-02 | Calon Vendor |
| `SCR-05` | Daftar & Detail Validasi Registrasi Vendor | FR-02 | Tim E-Proc |
| `SCR-06` | Login Link Revisi & Form Perbaikan Data Vendor | FR-02 | Calon Vendor (via Link Email) |
| `SCR-07` | Profil & Legalitas Vendor / Database Vendor Aktif | FR-02 | Vendor, Tim E-Proc |
| `SCR-08` | Master Struktur Organisasi (`Unit / Sub-Unit / Sub-Sub Unit`) | FR-03 | Super Admin |
| `SCR-09` | Manajemen User Internal & Role (RBAC) | FR-03 | Super Admin |
| `SCR-10` | Konfigurasi Approval Matrix (PR Dynamic & HPS Fixed) | FR-03 | Super Admin |
| `SCR-11` | Konfigurasi Parameter Sistem | FR-03 | Super Admin |
| `SCR-12` | Master Cost Center & Import Cost Center (CSV/Excel) | FR-04 | Tim Finance |
| `SCR-13` | Form Edit Master Cost Center | FR-04 | Tim Finance |
| `SCR-14` | Import Data Anggaran Tahunan | FR-04 | Tim Finance |
| `SCR-15` | Monitoring Budget Divisi & Form Ajukan Penggunaan Budget | FR-04 | User Requestor |
| `SCR-16` | Daftar Pengajuan Budget Hold & Pembatalan | FR-04 | User Requestor |
| `SCR-17` | Daftar Item Repository Katalog | FR-05 | Tim E-Proc, Requestor, QS |
| `SCR-18` | Form Tambah Item Katalog Baru | FR-05 | Tim E-Proc |
| `SCR-19` | Detail Item Katalog, Ubah Harga & Aktif/Nonaktif | FR-05 | Tim E-Proc |
| `SCR-20` | Daftar Purchase Requisition & Pilih Rencana Belanja | FR-06 | User Requestor |
| `SCR-21` | Wizard Penyusunan User Requirement (UR) & Form PR | FR-06 | User Requestor |
| `SCR-22` | Review Paket UR & PR oleh Tim E-Proc | FR-06 | Tim E-Proc |
| `SCR-23` | Daftar Repository HPS (Pengadaan & Template) & Penugasan QS | FR-07 | Tim E-Proc, QS |
| `SCR-24` | Form Penyusunan HPS & Tampilan HPS Terkunci (Approval Stamp) | FR-07 | Penyusun HPS (QS), Internal |
| `SCR-25` | List Approval Terpusat & Detail Review Approval (Fase 1) | FR-08 | Finance Head, Approver |
| `SCR-26` | Dashboard per Role, Pusat Notifikasi & Audit Trail Global | FR-08 | Seluruh Role Internal |

---

## 3. Spesifikasi Detail Field-by-Field per Layar

---

### Modul 1: Autentikasi & Manajemen Password (`FR-01`)

#### `SCR-01` — Halaman Login
- **Role Akses:** Publik (User Internal & Vendor)

| Nama Field | Tipe Input | Wajib | Sumber / Default | Validasi & Perilaku |
|---|---|:---:|---|---|
| `Username` | Text Input | Ya | Input manual | Trim spasi; max 100 karakter; tetap dipertahankan jika Captcha salah. |
| `Password` | Password Input | Ya | Input manual | Dilengkapi ikon *Show/Hide Password*; max 128 karakter. |
| `Captcha` | Image + Text Input | Ya | Generated server | Dilengkapi tombol `Muat Ulang`; validasi *case-insensitive*; auto-refresh saat gagal. |

- **Tombol & Aksi:** `Login` (validasi Captcha → kredensial → lockout jika gagal `≥ parameter` → catat Audit Trail Login → redirect `User Internal` ke `SCR-26 Dashboard` / `Vendor` ke `SCR-07 Profil`) | `Lupa Password` (`SCR-02`) | `Registrasi Vendor` (`SCR-04`).

#### `SCR-02` — Halaman Lupa Password
- **Role Akses:** Publik

| Nama Field | Tipe Input | Wajib | Sumber / Default | Validasi & Perilaku |
|---|---|:---:|---|---|
| `Username atau Email Terdaftar` | Text Input | Ya | Input manual | Cocokkan dengan akun berstatus `Aktif`. |
| `Captcha` | Image + Text Input | Ya | Generated server | Validasi sebelum memproses pengiriman email. |

- **Tombol & Aksi:** `Kirim` (kirim link atur password sekali pakai ke email terdaftar bila cocok & aktif; pesan konfirmasi netral) | `Kembali ke Login` (`SCR-01`).

#### `SCR-03` — Halaman Atur Password & Aktivasi Akun Vendor
- **Role Akses:** Publik melalui token link email (Lupa Password & Aktivasi Akun Vendor baru)

| Nama Field | Tipe Input | Wajib | Sumber / Default | Validasi & Perilaku |
|---|---|:---:|---|---|
| `Username / Email` | Read-only Text | - | Dari token link | Konteks akun yang sedang diatur. |
| `Password Baru` | Password Input | Ya | Input manual | Min 8 karakter, wajib huruf besar, huruf kecil, angka, dan simbol; *strength meter*. |
| `Konfirmasi Password` | Password Input | Ya | Input manual | Harus identik dengan `Password Baru`. |

- **Tombol & Aksi:** `Simpan Password` (validasi token masih berlaku & belum dipakai → simpan hash password, nonaktifkan link permanen, ubah status akun `Menunggu Aktivasi` → `Aktif` → redirect `SCR-01`).

---

### Modul 2: Registrasi, Verifikasi & Revisi Vendor (`FR-02`)

#### `SCR-04` — Form Registrasi Vendor Publik
- **Role Akses:** Calon Vendor (tanpa login)

| Bagian | Nama Field | Tipe Input | Wajib | Sumber / Default | Validasi & Perilaku |
|---|---|---|:---:|---|---|
| **Data Perusahaan** | `Nama Perusahaan` | Text Input | Ya | Manual | Max 200 karakter. |
| | `Bentuk Badan Usaha` | Dropdown | Ya | Master (`PT`, `CV`, `Firma`, `Koperasi`, `Perorangan`, `Lainnya`) | Wajib pilih salah satu. |
| | `Kategori / Bidang Usaha` | Multi-Select | Ya | Master Kategori Usaha | Minimal pilih 1 bidang usaha. |
| | `Alamat Perusahaan` | Textarea | Ya | Manual | Max 500 karakter. |
| | `Kota & Provinsi` | Dropdown Berjenjang | Ya | Master Wilayah | Wajib dipilih. |
| | `Telepon Perusahaan` | Text Input | Ya | Manual | Format angka/`+`, 8–20 digit. |
| **Kontak PIC** | `Nama PIC` | Text Input | Ya | Manual | Max 150 karakter. |
| | `Jabatan PIC` | Text Input | Ya | Manual | Max 100 karakter. |
| | `Email Perusahaan / PIC` | Email Input | Ya | Manual | Format email valid; **unik** (registrasi berstatus `Ditolak` tidak dihitung). |
| | `No. HP PIC` | Text Input | Ya | Manual | Format nomor telepon valid. |
| **Legalitas** | `Nomor NIB` | Text Input | Ya | Manual | Format 13 digit numerik; **unik** (kecuali status `Ditolak`). |
| | `Nomor NPWP` | Text Input | Ya | Manual | Format 15/16 digit NPWP valid; **unik** (kecuali status `Ditolak`). |
| | `Nomor Akta Pendirian / Perubahan` | Text Input | Ya | Manual | Max 100 karakter. |
| | `Tanggal Akta` | Date Picker | Ya | Manual | `≤ Hari Ini`. |
| **Dokumen Kualifikasi** | `File NIB` | File Upload | Ya | PDF/JPG/PNG | Max ukuran parameter sistem. |
| | `File NPWP` | File Upload | Ya | PDF/JPG/PNG | Max ukuran parameter sistem. |
| | `File Akta Perusahaan` | File Upload | Ya | PDF | Max ukuran parameter sistem. |
| | `Dokumen Kualifikasi Tambahan` | Multi-File Upload | Opsional | PDF/JPG/PNG | Maks 5 file (SIUP/SBU/ISO/Company Profile). |

- **Tombol & Aksi:** `Submit Registrasi` → Simpan status `Menunggu Verifikasi`, catat audit trail, kirim email konfirmasi ke vendor & notifikasi ke Tim E-Proc, tampilkan layar konfirmasi bahwa info status selanjutnya dikirim melalui email.

#### `SCR-05` — Daftar & Detail Validasi Registrasi Vendor (`Tim E-Proc`)
- **Role Akses:** Tim E-Proc
- **Daftar Tabel:** Filter `Status` (`Menunggu Verifikasi`, `Perlu Revisi`, `Disetujui`, `Ditolak`), Pencarian (`Nama Perusahaan`, `NIB`, `NPWP`, `Email`), Rentang Tanggal. Kolom: `Tanggal Submit`, `Nama Perusahaan`, `Bidang Usaha`, `NIB`, `NPWP`, `Email`, `Status`, `Aksi (Review)`.
- **Detail & Modal Keputusan:**
  - Preview seluruh data `SCR-04` (*read-only*) + viewer/unduh dokumen kualifikasi + riwayat revisi.
  - **Modal `Minta Revisi`:** `Bagian/Field yang Perlu Direvisi` (Checkbox Group, wajib ≥ 1) + `Penjelasan / Catatan Revisi` (Textarea, wajib min 10 karakter) → generate link revisi + kredensial sementara (berlaku 1 minggu) & kirim email ke vendor.
  - **Modal `Tolak`:** `Alasan Penolakan` (Textarea, wajib min 10 karakter) → status `Ditolak` & kirim email ke vendor.
  - **Konfirmasi `Setujui`:** Buat akun vendor otomatis (`username` unik + `password sementara` berlaku 1 minggu), status akun `Menunggu Aktivasi`, kirim email ke vendor.

#### `SCR-06` — Login Link Revisi & Form Perbaikan Data Vendor via Email
- **Role Akses:** Calon Vendor melalui link khusus email (berstatus `Perlu Revisi`)
- **Tahap 1 — Gerbang Autentikasi Revisi:** `Username Sementara` (Text Input, wajib) + `Password Sementara` (Password Input, wajib) → validasi token link masih dalam masa berlaku 1 minggu.
- **Tahap 2 — Form Perbaikan Data:**
  - Banner menampilkan **Catatan Revisi Tim E-Proc**.
  - Field sama dengan `SCR-04` terisi data sebelumnya dengan **highlight khusus pada field/dokumen yang perlu direvisi**.
  - Field `Email Perusahaan / PIC` berstatus **`Read-Only` (terkunci)**.
  - Tombol `Submit Ulang` → Validasi (cek duplikasi mengecualikan registrasi milik sendiri) → Status kembali `Menunggu Verifikasi`, nonaktifkan kredensial sementara, kirim notifikasi ke Tim E-Proc.

#### `SCR-07` — Profil & Legalitas Vendor (`Vendor`) & Database Vendor Aktif (`Tim E-Proc`)
- **Role Akses:** Vendor (halaman utama pasca-login), Tim E-Proc (read-only + manajemen status aktif/suspend)
- **Tab:**
  1. `Informasi Perusahaan & PIC` (field `SCR-04`; `Email`, `NIB`, `NPWP` *read-only*).
  2. `Dokumen Legalitas` (daftar file legalitas & tombol unduh).

---

### Modul 3: Administrasi Sistem (`FR-03` — `Super Admin`)

#### `SCR-08` — Master Struktur Organisasi (`Unit / Sub-Unit / Sub-Sub Unit`)
- **Role Akses:** Super Admin
- **Tabel / Tree View:** `Kode`, `Nama`, `Level` (`Unit`, `Sub-Unit`, `Sub-Sub Unit`), `Induk (Parent)`, `Status`.

| Nama Field | Tipe Input | Wajib | Validasi & Perilaku |
|---|---|:---:|---|
| `Level Organisasi` | Dropdown | Ya | `Unit`, `Sub-Unit`, `Sub-Sub Unit`. |
| `Induk Organisasi (Parent)` | Dropdown | Kondisional | Wajib jika `Sub-Unit` (pilih `Unit`) atau `Sub-Sub Unit` (pilih `Sub-Unit`). |
| `Kode Organisasi` | Text Input | Ya | Unik, max 30 karakter. |
| `Nama Organisasi` | Text Input | Ya | Max 150 karakter. |
| `Status` | Toggle | Ya | `Aktif` / `Nonaktif` (default `Aktif`). |

#### `SCR-09` — Manajemen User Internal & Role (RBAC)
- **Role Akses:** Super Admin
- **Tabel:** `Username`, `Nama Lengkap`, `Email`, `Role`, `Unit / Sub-Unit / Sub-Sub Unit`, `Jabatan`, `Status`, `Aksi (Edit / Unlock / Reset Password)`.

| Nama Field | Tipe Input | Wajib | Validasi & Perilaku |
|---|---|:---:|---|
| `Username` | Text Input | Ya | Unik, *read-only* saat edit. |
| `Nama Lengkap` | Text Input | Ya | Max 150 karakter. |
| `Email Kantor` | Email Input | Ya | Unik, format email valid. |
| `Role` | Multi-Select / Dropdown | Ya | `Super Admin`, `Tim Finance`, `Finance Head`, `User (Requestor)`, `User (Approver)`, `Tim E-Proc`, `Penyusun HPS (QS)`. |
| `Unit / Sub-Unit / Sub-Sub Unit` | Cascading Dropdown | Ya | Referensi `SCR-08`. |
| `Jabatan / Level Hierarki` | Dropdown | Ya | Penentu urutan pada *Dynamic Approval Matrix*. |
| `Akses Cost Center` | Multi-Select | Kondisional | Wajib bagi `Requestor` & `Approver`. |
| `Status Akun` | Dropdown | Ya | `Aktif` / `Nonaktif` (+ tombol `Buka Kunci Akun` bila `Terkunci`). |

#### `SCR-10` — Konfigurasi Approval Matrix (PR Dynamic & HPS Fixed)
- **Role Akses:** Super Admin
- **Tab 1 — Dynamic Approval Matrix (Purchase Requisition):**
  - Field: `Nama Aturan`, `Lingkup Unit / Cost Center`, `Nominal Minimum (Rp)`, `Nominal Maksimum (Rp)`, `Daftar Jenjang Approver (Level 1..N: Jabatan/Role/User)`, `Status`. Validasi: rentang nominal tidak *overlap*.
- **Tab 2 — Fixed Approval Matrix (Repository HPS):**
  - Field: `Daftar Jenjang Approver HPS Tetap (Level 1..N)` (tidak bergantung nominal HPS), `Status`.

#### `SCR-11` — Konfigurasi Parameter Sistem
- **Role Akses:** Super Admin

| Kategori | Nama Parameter | Tipe Input | Default | Validasi |
|---|---|---|:---:|---|
| **Keamanan** | `Batas Gagal Login (Lockout)` | Integer | `5` | `3 – 20`. |
| | `Masa Berlaku Link Lupa Password (Jam)` | Integer | `24` | `≥ 1`. |
| **Vendor** | `Masa Berlaku Link & Kredensial Sementara (Hari)` | Integer | `7` | `≥ 1` (aktivasi & revisi vendor). |
| **Upload File** | `Maks. Ukuran File Lampiran (MB)` | Integer | `5` | `1 – 5 MB` (maksimal `5 MB`). |
| | `Ekstensi File Diizinkan` | Tag Input | `pdf,xlsx,csv,jpg,png` | Ekstensi valid. |
| **Email SMTP** | `SMTP Host, Port, Sender Email, TLS` | Text/Number/Toggle | - | Dilengkapi tombol `Test Kirim Email`. |

---

### Modul 4: Repository Budgeting (`FR-04`)

#### `SCR-12` — Daftar Master Cost Center & Modal Import Cost Center
- **Role Akses:** Tim Finance (Full), Finance Head & Super Admin (Read)
- **Tabel Daftar Master Cost Center:**
  - Filter: Pencarian (`Kode`, `Nama`), Filter `Unit / Sub-Unit / Sub-Sub Unit`, Filter `Status` (`Aktif`, `Nonaktif`, `Menunggu Approval Edit`).
  - Kolom Tabel: **`Kode`**, **`Nama`**, **`Mapping Unit / Sub-Unit / Sub-Sub Unit`**, **`Status`**, `Aksi` (`Edit`, `Import Data Anggaran`).
- **Modal Import Cost Center (CSV/Excel — Tanpa Approval):**
  - `Unduh Template Import` (`.xlsx`/`.csv`: `kode_cost_center`, `nama_cost_center`, `kode_unit`, `kode_sub_unit`, `kode_sub_sub_unit`, `status`).
  - `File Import Cost Center` (File Upload, wajib) → validasi format, ukuran, kolom wajib, dan `Unit / Sub-Unit / Sub-Sub Unit` terdaftar.
  - Jika gagal: tampilkan **Laporan Error per Baris** (`No. Baris`, `Kolom`, `Nilai`, `Pesan Error`; file tidak diproses).
  - Jika valid: tampilkan **Tabel Preview Data Import** (belum tersimpan) → klik `Simpan Import` → catat audit trail & tampilkan ringkasan hasil.

#### `SCR-13` — Form Edit Master Cost Center (`Tim Finance` → Approval `Finance Head`)
- **Role Akses:** Tim Finance

| Nama Field | Tipe Input | Wajib | Sumber / Default | Validasi & Perilaku |
|---|---|:---:|---|---|
| `Kode Cost Center` | Text Input | Ya | Nilai eksisting | Unik (mengecualikan record sendiri), max 50 karakter. |
| `Nama Cost Center` | Text Input | Ya | Nilai eksisting | Max 200 karakter. |
| `Unit` | Dropdown | Ya | Master Organisasi (`SCR-08`) | Terdaftar & aktif. |
| `Sub-Unit` | Dropdown | Ya | Terfilter oleh `Unit` | Terdaftar & aktif. |
| `Sub-Sub Unit` | Dropdown | Ya | Terfilter oleh `Sub-Unit` | Terdaftar & aktif. |
| `Status Aktif` | Dropdown / Toggle | Ya | `Aktif` / `Nonaktif` | - |
| `Catatan Perubahan` | Textarea | Opsional | Manual | Membantu review `Finance Head`. |

- **Tombol:** `Simpan (Ajukan Approval)` → Status `Menunggu Approval` → masuk `List Approval Finance Head` (`SCR-25`).

#### `SCR-14` — Import Data Anggaran Tahunan (`Tim Finance` → Approval `Finance Head`)
- **Role Akses:** Tim Finance
- **Field:** `Cost Center Terpilih` (Read-only/Dropdown), `Tahun Anggaran` (Year Dropdown, wajib), `Unduh Template Anggaran` (`.xlsx`/`.csv`: `kode_cost_center`, `jenis_anggaran (CapEx/OpEx)`, `anggaran_tahunan`, `alokasi_anggaran`), `File Import Anggaran` (File Upload, wajib).
- **Validasi:** Format & ukuran, kolom wajib, Cost Center terdaftar, nominal numerik `≥ 0`, **tidak ada baris duplikat**.
- **Preview & Aksi:** Tampilkan laporan error per baris bila gagal; tampilkan preview data (belum aktif) bila valid → klik `Submit untuk Approval` → status `Menunggu Approval` ke `Finance Head` (`SCR-25`).

#### `SCR-15` — Monitoring Budget Divisi & Form Ajukan Penggunaan Budget (`Requestor`)
- **Role Akses:** User Requestor
- **Ringkasan KPI:** `Anggaran Tahunan`, `Alokasi`, `Realisasi`, `Budget Hold Aktif`, **`Sisa Anggaran`** + Tabel `Histori Penggunaan Anggaran Divisi`.
- **Form Ajukan Penggunaan Budget (Tanpa Approval — Langsung Budget Hold):**

| Nama Field | Tipe Input | Wajib | Sumber / Default | Validasi & Perilaku |
|---|---|:---:|---|---|
| `Cost Center` | Dropdown | Ya | Sesuai hak akses user | Menampilkan `Sisa Anggaran` real-time. |
| `Jenis Anggaran` | Radio / Dropdown | Ya | `CapEx`, `OpEx` | Memperbarui `Sisa Anggaran` sesuai jenis. |
| `Judul Rencana Belanja` | Text Input | Ya | Manual | Max 200 karakter. |
| `Estimasi Nominal (Rp)` | Currency Input | Ya | Manual | `> 0`; **Hard Block Real-Time** bila `> Sisa Anggaran`. |
| `Periode Rencana — Kuartal` | Dropdown | Ya | `Q1`, `Q2`, `Q3`, `Q4` | - |
| `Periode Rencana — Tahun` | Year Dropdown | Ya | Tahun anggaran aktif | - |

- **Tombol:** `Submit` → Validasi *row-level lock* → Simpan + langsung **Budget Hold** status `Dalam Pengajuan Budget`.

#### `SCR-16` — Daftar Pengajuan Budget Hold & Modal Pembatalan (`Requestor`)
- **Role Akses:** User Requestor
- **Tabel:** `Kode Rencana`, `Judul`, `Cost Center`, `Jenis (CapEx/OpEx)`, `Periode`, `Nominal Hold`, `Status`, `Aksi`.
- **Modal `Batalkan Pengajuan`** (aktif hanya pada status `Dalam Pengajuan Budget`): Ringkasan pengajuan (*read-only*) + `Alasan Pembatalan` (Textarea wajib, min 10 karakter) → klik `Konfirmasi` → Lepas Budget Hold (kembali ke Sisa Anggaran), status `Dibatalkan`.

---

### Modul 5: Repository Katalog (`FR-05`)

#### `SCR-17` — Daftar Item Repository Katalog
- **Role Akses:** Tim E-Proc (Kelola), Requestor & QS (Read/Picker item aktif saja)
- **Filter:** Search (`Kode`/`Nama`), `Jenis (Barang/Jasa)`, `Kategori`, `Status (Aktif/Nonaktif)`.
- **Tabel (Berpaginasi):** `Kode Item`, `Nama Item`, `Jenis`, `Kategori`, `UoM`, `Harga Satuan Aktif`, `Versi Harga`, `Status`, `Aksi (Detail)`. *(Tidak ada fungsi hapus; pesan `"Item tidak ditemukan"` bila kosong).*

#### `SCR-18` — Form Tambah Item Katalog Baru (`Tim E-Proc`)
- **Role Akses:** Tim E-Proc

| Nama Field | Tipe Input | Wajib | Validasi & Perilaku |
|---|---|:---:|---|
| `Kode Item` | Text Input | Ya | Unik, max 50 karakter. |
| `Nama Item` | Text Input | Ya | Max 200 karakter; cek anti-duplikat `Nama + Spesifikasi`. |
| `Jenis` | Radio / Dropdown | Ya | `Barang` / `Jasa`. |
| `Kategori` | Dropdown | Ya | Master Kategori. |
| `UoM (Satuan)` | Dropdown | Ya | `Unit`, `Pcs`, `Set`, `Paket`, `Ls`, `Kg`, `Meter`, dll. |
| `Spesifikasi` | Textarea | Ya | Max 2000 karakter. |
| `Material / Jasa / Margin / Pajak (Rp)` | 4 Currency Inputs | Ya | Masing-masing `≥ 0`, default `0`. |
| `Harga Satuan (Auto)` | Read-only Currency | - | Auto = `Material + Jasa + Margin + Pajak`; wajib `> 0`. |
| `Lampiran Analisa Harga Pasar` | File Upload | Ya | PDF/XLSX/JPG/PNG sesuai batas ukuran. |

- **Tombol:** `Simpan` → Simpan status `Aktif` (`Versi Harga = 1`) → redirect `SCR-19`.

#### `SCR-19` — Detail Item Katalog, Modal Ubah Harga & Modal Aktif/Nonaktif (`Tim E-Proc`)
- **Panel Detail:** Data item, komponen biaya aktif, link unduh analisa harga pasar, **Tabel Riwayat Perubahan Harga** (`Versi`, `Harga Lama`, `Harga Baru`, `Selisih %`, `Tanggal`, `Alasan`, `User`, `Lampiran`), dan **Riwayat Perubahan Status**.
- **Modal `Ubah Harga`** (hanya bila item `Aktif`): Info harga berlaku (*read-only*), 4 input komponen biaya baru (`≥ 0`), preview `Harga Baru (> 0 & berbeda dari harga lama)` & `Selisih (%)`, `Alasan Perubahan` (Textarea wajib), `Lampiran Analisa Harga Pasar Baru` (File Upload wajib).
- **Modal `Nonaktifkan / Aktifkan`:** Data item & peringatan dampak (*read-only*) + `Alasan Perubahan Status` (Textarea wajib).

---

### Modul 6: Purchase Requisition & User Requirement (`FR-06`)

#### `SCR-20` — Daftar Purchase Requisition & Modal Pilih Rencana Belanja
- **Role Akses:** User Requestor (milik sendiri/divisi), Tim E-Proc & Approver (sesuai scope)
- **Tabel PR:** Filter `Status`, Search (`No. PR`, `Judul`). Kolom: `No. PR`, `Versi`, `Judul`, `Cost Center`, `Tipe (CapEx/OpEx)`, `Estimasi Nilai`, `Status`, `Aksi`.
- **Modal `Pilih Rencana Belanja` (klik `Buat PR`):** Daftar Rencana Belanja divisi berstatus `Dalam Pengajuan Budget` yang belum terpakai PR lain (`1 Rencana Belanja = 1 PR`).

#### `SCR-21` — Wizard Penyusunan User Requirement (UR) & Form PR (`Requestor`)
- **Header Read-Only:** Ringkasan Rencana Belanja (`Kode`, `Cost Center`, `CapEx/OpEx`, `Nominal Budget Hold`, `Sisa Anggaran`) + Banner Catatan Revisi (bila mode revisi).
- **Step 1 — Form User Requirement (UR):**

| Nama Field | Tipe Input | Wajib | Validasi & Perilaku |
|---|---|:---:|---|
| `Spesifikasi Umum / Teknis` | Textarea / Rich Text | Ya | Max 5000 karakter. |
| `Volume & Satuan` | Text / Number + UoM | Ya | Menjelaskan volume kebutuhan. |
| `Jadwal Kebutuhan` | Date Range Picker | Ya | Mulai `≥ Hari Ini`, Selesai `≥ Mulai`. |
| `Justifikasi Bisnis` | Textarea | Ya | Min 20 karakter. |
| `Item dari Repository Katalog` | Picker + Table | Opsional | Hanya item `Aktif`; tarik harga referensi snapshot & input `Kuantitas`. |
| `Item Non-Katalog` | Repeater Table | Opsional | Input `Nama Item`, `Spesifikasi`, `Volume`, `UoM`, `Jadwal`. |

- **Step 2 — Form Purchase Requisition (PR):**

| Nama Field | Tipe Input | Wajib | Validasi & Perilaku |
|---|---|:---:|---|
| `Unit / Sub-Unit / Sub-Sub Unit` | Pop-up Selector | Ya | Dari Master Organisasi (`SCR-08`). |
| `Cost Center` | Read-only Text | - | Mengikuti Rencana Belanja terpilih. |
| `Judul PR` | Text Input | Ya | Default dari Judul Rencana Belanja. |
| `Estimasi Nilai PR (Rp)` | Currency Input | Ya | `> 0`; Save Draft = *warning* bila melebihi Budget Hold; Submit = **Hard Block** bila melebihi Budget Hold. |
| `Dokumen Draft KAK` | File Upload | Ya (saat Submit) | PDF/DOCX sesuai batas ukuran. |
| `Lampiran Justifikasi / Pendukung` | Multi-File Upload | Opsional | Format & ukuran sesuai parameter. |

- **Tombol:** `Simpan Draft` | `Submit UR & PR` (atau `Re-submit Revisi`: `No. PR` tetap, versi naik).

#### `SCR-22` — Review Paket UR & PR oleh Tim E-Proc
- **Role Akses:** Tim E-Proc (status `Menunggu Review E-Proc`, pasca Approval Internal)
- **Tampilan Read-Only:** Paket lengkap UR, Form PR, dokumen KAK/lampiran, serta riwayat Approval Internal.

| Nama Field | Tipe Input | Wajib | Validasi & Perilaku |
|---|---|:---:|---|
| `Checklist Review` | Checkbox Group | Ya | Kelengkapan PR & Lampiran, Kesesuaian Regulasi, Spesifikasi Netral, Kelayakan Volume & Jadwal, Draft KAK. |
| `Catatan Review Tim E-Proc` | Textarea | Ya | Wajib diisi (diteruskan ke Approver Matrix / Requestor). |
| `Keputusan Review` | Radio | Ya | `Sesuai (Lanjut Approval Matrix)` / `Minta Revisi`. |
| `Metode / Jenis Pengadaan` | Radio / Dropdown | Kondisional | **Wajib** jika `Sesuai`: `Pengadaan Terbuka` atau `Pengadaan Tertutup`. |

- **Tombol:** `Simpan Hasil Review`.

---

### Modul 7: Repository HPS (`FR-07`)

#### `SCR-23` — Daftar Repository HPS & Modal Penugasan Penyusun HPS
- **Role Akses:** Tim E-Proc (Tab Pengadaan & Penugasan), Penyusun HPS / QS (Daftar Tugas & Tab Template)
- **Tab 1 — Pengadaan:** `No. PR`, `Nama Paket`, `Cost Center`, `Tipe (CapEx/OpEx)`, `Estimasi PR`, `Budget Hold`, `Penyusun HPS (QS)`, `Due Date`, `Status HPS` (`Belum Ditugaskan`, `Ditugaskan`, `Draft`, `Menunggu Approval`, `Revisi`, `Disetujui – Terkunci`), `Aksi`.
- **Tab 2 — Template HPS:** Daftar seluruh HPS `Disetujui – Terkunci` (`Nomor HPS`, `Nama Paket Referensi`, `Jumlah Item`, `Tanggal Pengesahan`, `Aksi: Lihat Item`). *(Harga tidak disalin).*
- **Modal `Tugaskan Penyusun HPS` (`Tim E-Proc`):** Ringkasan Pengadaan (*read-only*), Dropdown `Penyusun HPS (QS)` (user aktif ber-role QS, wajib), `Due Date` (`≥ Hari Ini`, wajib), `Catatan Penugasan` (opsional) → tombol `Tugaskan`.

#### `SCR-24` — Form Penyusunan HPS (`Penyusun HPS / QS`) & Tampilan Terkunci
- **Header Read-Only:** `No. PR`, `Nama Paket`, `Cost Center`, `CapEx/OpEx`, `Estimasi PR (Budget Hold)`, `Due Date`, `Versi HPS`, dan Banner Catatan Reject (bila `Revisi`).
- **Pilihan Mulai (Draft baru):** `HPS Kosong` atau `Gunakan Template HPS` (salin item & kuantitas, tarik harga katalog terkini, tandai item Nonaktif agar wajib dihapus sebelum submit).
- **Tabel Item HPS (`Wajib dari Repository Katalog Aktif`):**

| Kolom / Field | Tipe Input | Wajib | Validasi & Perilaku |
|---|---|:---:|---|
| `Cari & Pilih Item Katalog` | Searchable Picker Modal | Ya | **Hanya item `Aktif`**; tanpa input manual. |
| `Kode, Nama Item & Versi Katalog` | Read-only | - | Snapshot versi katalog. |
| `Komponen Biaya & Lampiran Analisa` | Read-only Expand/Link | - | Material, Jasa, Margin, Pajak + dokumen analisa pasar katalog. |
| `Harga Satuan (Rp)` | Read-only Currency | - | **Tidak dapat diubah manual.** |
| `Kuantitas` | Decimal/Number Input | Ya | Wajib `> 0`. |
| `Subtotal (Rp)` | Read-only Currency | - | Auto = `Harga Satuan × Kuantitas`. |

- **Sticky Footer Real-Time:** `Total HPS (Rp)` vs `Estimasi PR / Budget Hold (Rp)` + `Selisih (Rp & %)`.
- **Tombol:** `Simpan Draft` (tanpa blokir budget) | `Submit HPS` (validasi ≥ 1 item, qty `> 0`, nol item nonaktif, **`Total HPS ≤ Estimasi PR` Hard Block** → status `Menunggu Approval`).
- **Tampilan Pasca-Pengesahan (`Disetujui – Terkunci`):** Permanen *read-only* dengan **System-Generated Approval Stamp** (`Nomor HPS Unik`, `Nama Approver`, `Timestamp ISO-8601`).

---

### Modul 8: List Approval Terpusat, Dashboard, Notifikasi & Audit Trail (`FR-08`)

#### `SCR-25` — List Approval Terpusat & Detail Review (Fase 1)
- **Role Akses:** Finance Head, User Approver (Berjenjang)
- **Tabel Inbox Approval:** Filter `Jenis Dokumen`, `Status` (`Menunggu`, `Disetujui`, `Ditolak/Revisi`), Pencarian (`No. Referensi / Judul`). Kolom: `Jenis Dokumen`, `No. Referensi`, `Judul`, `Pengaju`, `Nominal`, `Tanggal Masuk`, `Level Approval`, `Status`, `Aksi (Review)`.
- **Panel Keputusan Detail Review per Jenis Dokumen (5 Jenis Fase 1):**

| Jenis Dokumen | Tampilan Khusus pada Layar Detail | Pilihan Aksi & Field Wajib |
|---|---|---|
| **1. Edit Master Cost Center** | Tabel perbandingan *Before vs After* (`Kode`, `Nama`, `Mapping Unit/Sub-Unit/Sub-Sub Unit`, `Status`) | `Approve` / `Reject` (`Alasan` wajib bila Reject). |
| **2. Import Data Anggaran** | Rekap data anggaran per Cost Center & total nominal | `Approve` / `Reject` (`Alasan` wajib bila Reject). |
| **3. Approval Internal Rancangan PR** | Ringkasan Budget Hold, Form PR, UR, Lampiran | `Setujui` / `Minta Revisi` / `Tolak` (`Catatan` wajib bila Revisi/Tolak). |
| **4. Approval PR & UR Matrix (Level 1–3+)** | Paket UR & PR + catatan Tim E-Proc + catatan Approver level sebelumnya | `Setujui` / `Minta Revisi` / `Tolak` (`Catatan` wajib bila Revisi/Tolak). |
| **5. Review & Approval HPS** | Rincian item, harga & lampiran katalog (*read-only*), perbandingan Total HPS vs Budget Hold, riwayat versi | `Approve` / `Reject` (`Catatan` wajib bila Reject; submit ulang reset ke jenjang 1). |

#### `SCR-26` — Dashboard per Role, Pusat Notifikasi & Audit Trail Global
- **Dashboard:** Widget KPI & tabel pintasan tugas sesuai role yang login (Requestor, Approver, Tim Finance, Finance Head, Tim E-Proc, QS, Super Admin).
- **Pusat Notifikasi:** Daftar notifikasi *in-app* (`Dibaca / Belum Dibaca`, `Timestamp`, `Judul`, `Ringkasan`, `Tautan Langsung`) + `Tandai Semua Dibaca`.
- **Audit Trail Global (`Super Admin` Full; Role lain sesuai scope):** Filter (`Rentang Timestamp ISO-8601`, `User`, `Role`, `Modul`, `Aksi`, `Entitas ID`, `IP Address`), Tabel *Read-Only* + `Export CSV/Excel`.
