# Product Requirements Document (PRD) - Versi 1.5
# Sinkronisasi Spesifikasi Field FSD (Vendor, Budgeting, Katalog & PR) + UI/UX Refinement

| Atribut | Keterangan |
|---|---|
| **Versi Dokumen** | **1.5** (Versi Aktif Terbaru) |
| **Tanggal** | 21 Desember 2026 |
| **Versi Sebelumnya** | [PRD_v1.4_Budgeting_Import_Refinement.md](./PRD_v1.4_Budgeting_Import_Refinement.md) |
| **Riwayat Lengkap** | [CHANGELOG.md](./CHANGELOG.md) |
| **Modul Terdampak** | `FR-02` Registrasi Vendor, `FR-04` Budgeting, `FR-05` Katalog, `FR-06` PR & UR, Branding |

---

## Ringkasan Perubahan dari v1.4 ke v1.5

### 1. Penyelarasan Field Registrasi Vendor (`FR-02`)
- **Bentuk Badan Usaha:** Dropdown 7 opsi standar (`PT`, `CV`, `Koperasi`, `Perseorangan`, `BUMN`, `BUMD`, `Fa`).
- **Kategori Usaha (KBLI):** Checklist multi-pilihan.
- **Wilayah Berjenjang (Dropdown):** `Provinsi` -> `Kota/Kabupaten` -> `Kode Pos`.
- **Field Opsional Baru:** `Website Perusahaan` (`N`) dan `Nama Notaris` (`N`).
- **Upload Dokumen:** `Dokumen NIB`, `Dokumen NPWP`, `Dokumen Akta Pendirian` (PDF, maks. 5 MB), dan `Dokumen Kualifikasi Lainnya` (PDF, maks. 5 MB per file, mendukung **multi-file**).
- Pemberitahuan status registrasi tetap dilakukan melalui email terdaftar (tanpa halaman publik Cek Status).

### 2. Penyelarasan Pengajuan Penggunaan Budget & Template Import (`FR-04`)
- **Template Import Data Anggaran:** Kolom ke-4 diperjelas menjadi **`Nama Anggaran`** (`Kode CC`, `Nama Unit`, `Tipe Anggaran`, `Nama Anggaran`, `Nominal`) dengan auto-generate `Kode CC` & `Nama Unit` untuk seluruh Cost Center Aktif.
- **Pengajuan Penggunaan Budget:** Menggunakan input tanggal **`Periode Rencana Mulai`** (`Y`) dan **`Periode Rencana Selesai`** (`Y`).
- **UI Header:** Tombol duplikat `Import Cost Center` dan `Tambah Cost Center` di bawah judul halaman dihapus agar hanya tampil di panel Daftar Master Cost Center.

### 3. Penyelarasan Repository Katalog (`FR-05`)
- **Kode Item Otomatis:** `Kode Item` digenerate otomatis dan unik oleh sistem (`CAT-0001`, `CAT-0002`, dst.).
- **Kategori & Satuan (UoM):** Berbentuk dropdown standar.
- **Batas Upload Lampiran Analisa Harga Pasar:** Ditingkatkan khusus menjadi **maksimal `10 MB`** (baik pada Tambah Item maupun Ubah Harga Item), sementara batas file modul lain tetap `5 MB`.
- **Alasan Perubahan Harga:** Bersifat opsional (`N`) pada form Ubah Harga Item.

### 4. Penyelarasan Purchase Requisition & User Requirement (`FR-06`)
- **Pemilihan Item Katalog pada UR:** Tombol **`+ Item Katalog`** membuka **pop-up modal dengan search bar & filter (Jenis & Kategori)** dari item aktif Repository Katalog; item katalog yang dipilih hanya dapat diedit kolom **`Qty`** (Nama, Satuan, dan Harga Satuan *read-only*).
- **Field UR:** Menambahkan **`Tanggal Dibutuhkan`** (`Y`) dan **`Periode Pelaksanaan (Mulai - Selesai)`** (`N`, opsional untuk pengadaan jasa).
- **Lampiran Pendukung PR:** Mendukung upload **lebih dari satu file** (`N`, maks. 5 MB per file).
- **Review Paket UR & PR oleh Tim E-Proc:**
  - **Metode Pengadaan:** `Penunjukan Langsung`, `RFQ`, `E-Bidding`, atau `Reverse Auction` (wajib saat hasil `Sesuai`).
  - **Catatan Review:** Wajib jika hasil `Tidak Sesuai` (`Minta Revisi`), opsional jika `Sesuai`.

### 5. Branding UI
- **Logo Calpadia Transparan:** Menggunakan aset PNG transparan (tanpa kotak putih) dengan 2 varian otomatis (teks navy untuk light mode dan teks putih untuk dark mode / sidebar gelap).
