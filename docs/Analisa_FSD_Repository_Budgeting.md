# Analisa FSD Repository Budgeting (`repobudgeting.drawio` vs Web `E_Proc_New`)

Dokumen ini merangkum struktur & gaya desain FSD awal (`repobudgeting.drawio`) serta hasil analisa kesesuaiannya dengan implementasi aktual modul **Repository Budgeting** pada aplikasi web `E_Proc_New`.

---

## 1. Struktur & Design Style FSD (`repobudgeting.drawio`)

Agar FSD baru tetap seragam dengan standar tim, berikut pola yang digunakan pada `repobudgeting.drawio`:

- **Judul Utama**: `REPOSITORY BUDGETING` (`fontStyle=1`, `fontSize=28`, `align=center`, lebar `1480px`).
- **Header Bagian (Section Banner)**:
  - Kotak abu-abu (`fillColor=#E8E8E8`, `strokeColor=#000000`, `fontStyle=1`, `fontSize=12`, rata kiri `spacingLeft=10`, tinggi `28px`, lebar `1480px`).
  - Format judul: `BAGIAN <X> | <NAMA PROSES> (<Aktor>, <menu>, <keterangan approval>)`.
- **Pemetaan Swimlane (4 Kolom Konsisten di Setiap Bagian)**:
  1. `User (Requestor)` — lebar `260px`
  2. `Finance Head` — lebar `260px`
  3. `Tim Finance` — lebar `260px`
  4. `System` — lebar `700px` (terbagi 2 jalur internal: jalur utama di sisi kiri `x=25` lebar `300px`, dan jalur error/cabang kanan di `x=410` lebar `280px`)
- **Bentuk & Warna (Monokrom Hitam-Putih)**:
  - **START / END**: `ellipse`, isi putih (`#FFFFFF`), garis hitam (`#000000`), `fontSize=12`, tinggi `66px`.
  - **Proses / Aksi**: `rounded=1;arcSize=14`, isi putih, garis hitam, `fontSize=12`, teks rata tengah.
  - **Decision**: `rhombus`, isi putih, garis hitam, `fontSize=12`, ukuran `240x100`.
  - **Connector Normal**: `edgeStyle=orthogonalEdgeStyle;rounded=0`, hitam (`#000000`), panah klasik, label `Ya` / `Tidak` atau `Ya (Approve)` / `Tidak (Reject)`.
  - **Connector Loop Error**: merah (`#CC0000`), mengarah balik dari kotak error ke langkah input/upload sebelumnya.
- **Penomoran & Penulisan**:
  - Penomoran langkah **berurutan kontinyu lintas bagian** (`1, 2, 3, ..., 39`).
  - Cabang error / validasi gagal memakai **sufiks huruf `a`** (contoh: `4a`, `11a`, `17a`, `22a`, `34a`).
  - Bahasa Indonesia ringkas & aktif, menyebut label tombol dengan tanda kutip (`“Import Cost Center”`, `“Submit untuk Approval”`), reaksi UI singkat memakai tanda panah `→`, serta rincian validasi, perubahan status, audit trail, dan notifikasi dicantumkan di swimlane `System`.

---

## 2. Analisa Perbandingan: Relevan vs Berubah vs Kurang

### A. Yang Masih Relevan

| Bagian di FSD Lama | Status | Catatan Kesesuaian dengan `E_Proc_New` |
|---|---|---|
| **Bagian A — Tambah Cost Center via Import CSV/Excel** | Relevan | Upload template resmi tanpa kolom kode & nama (`unit`, `sub_unit`, `sub_sub_unit`), validasi format/ukuran/kolom wajib/hierarki/duplikat, preview sebelum submit, generate kode CC otomatis hierarkis (`CC-01`, `CC-01-IT`, dst.), status `Menunggu Approval`, catat audit trail & kirim notifikasi ke Finance Head. |
| **Bagian A2 — Tambah Cost Center via Form** | Relevan | Input nama `Unit` (wajib) + tombol opsional `+ Sub-unit` / `+ Sub sub-unit` (bisa diulang), validasi nama unik pada induk yang sama, generate kode CC otomatis per batch, status `Menunggu Approval`. |
| **Bagian B — Edit Cost Center & Tambah Sub-unit / Sub sub-unit** | Relevan *(perlu penyesuaian kecil)* | Edit nama & status aktif + tambah turunan dalam 1 batch, penonaktifan ditolak bila masih ada Budget Hold (termasuk di CC turunan), data lama tetap berlaku sampai disetujui. **Penyesuaian kecil:** CC juga tidak bisa diedit jika CC induknya sedang memiliki usulan edit pending, dan tidak boleh menambah turunan baru bersamaan dengan penonaktifan CC induk. |
| **Bagian E — Pembatalan Pengajuan Budget & Release Budget Hold** | Relevan *(perlu penyesuaian kecil)* | Requestor memilih pengajuan berstatus `Dalam Pengajuan Budget`, mengisi alasan pembatalan (wajib min. 10 karakter), lalu sistem melepas Budget Hold kembali ke Sisa Anggaran dan mengubah status menjadi `Dibatalkan`. **Penyesuaian kecil:** pelepasan mencakup porsi **Pos Reguler** dan porsi **Ad-hoc** (bila pengajuan sebelumnya menggunakan kantong Ad-hoc). |

---

### B. Yang Berubah / Perlu Diperbarui

#### 1. Bagian C — Import Data Anggaran
- **Di FSD Lama**: Tim Finance klik `Import Data Anggaran` *pada satu Cost Center berstatus Aktif*; kolom template hanya menyinggung `CapEx/OpEx`.
- **Di Web `E_Proc_New`**:
  - Import anggaran sudah **terpusat 1x untuk seluruh Cost Center Aktif** (tombol `Import Data Anggaran` berada di kanan atas tab `Import Data Anggaran`).
  - Template Excel (`.xlsx`) / CSV (`.csv`) **auto-generated**: sistem otomatis mengisi `Kode CC` dan `Nama Unit` seluruh CC aktif.
  - 6 kolom wajib: `Kode CC`, `Nama Unit`, `Tipe Anggaran` (`Capex`/`Opex`), `Nama Anggaran`, `Kuartal Implementasi` (`Q1`–`Q4`), dan `Nominal` (`> 0`).
  - Baris template pre-generated yang tidak diisi anggarannya otomatis dilewati.
  - 1 Cost Center boleh memiliki banyak pos `Nama Anggaran`; duplikat dicek per kombinasi `(Kode CC, Nama Anggaran, Tipe Anggaran, Kuartal)`.

#### 2. Bagian Approval — Proses Approval Finance Head
- **Di FSD Lama**: Hanya menangani Bagian `A`, `A2`, `B`, dan `C`.
- **Di Web `E_Proc_New`**:
  - Mencakup seluruh pengajuan budgeting: `A` (Import CC), `A2` (Form CC), `B` (Edit CC), `C` (Import Anggaran), **`C2` (Input Anggaran Manual)**, dan **`C3` (Realokasi Anggaran)**.
  - **Alasan Reject**: wajib diisi minimal 10 karakter.
  - **Saat Reject CC Baru**: Cost Center berstatus `Rejected` tidak lagi ditampilkan pada daftar Master Cost Center maupun Import Data Anggaran (riwayat tetap tersimpan di Audit Trail Global).
  - **Saat Approve Import / Input Manual Anggaran**: Sistem memvalidasi agar alokasi baru tidak lebih kecil dari dana yang sudah terealisasi/di-hold, lalu mengaktifkan anggaran per pos `(CC, Tahun, Nama Anggaran, Tipe, Kuartal)`.
  - **Saat Approve Realokasi Anggaran**: Sistem me-revalidasi Sisa Tersedia pada setiap pos sumber, lalu mengurangi pos sumber (`REALLOCATE_OUT`) dan menambah/membuat pos tujuan (`REALLOCATE_IN`) dengan prinsip **Zero-Sum (Total Anggaran Perusahaan tetap)**.

#### 3. Bagian D — Pengajuan Penggunaan Budget (Requestor)
- **Di FSD Lama**: Requestor hanya memilih `CapEx`/`OpEx`, mengisi periode rencana `(kuartal + tahun)`, dan langsung kena Hard Block bila estimasi nominal melebihi Sisa Anggaran.
- **Di Web `E_Proc_New`**:
  - Requestor memilih **Cost Center aktif** (tanpa usulan penonaktifan), **Jenis Anggaran** (`CapEx`/`OpEx`), dan **Pos Nama Anggaran** (Pos Reguler dari Excel/Manual **atau** mode **Ad-hoc Only** untuk belanja di luar daftar).
  - Periode rencana menggunakan input tanggal **`Periode Rencana Mulai`** dan **`Periode Rencana Selesai`** (kuartal & tahun diturunkan otomatis dari tanggal mulai).
  - **Evaluasi Saldo dengan Kantong Ad-hoc**:
    1. **Mode Reguler & nominal ≤ sisa pos reguler**: Budget Hold penuh dari pos reguler.
    2. **Mode Reguler & nominal > sisa pos reguler, tetapi selisih ≤ sisa Ad-hoc**: Hold seluruh sisa pos reguler + hold selisihnya dari **Ad-hoc** (ditandai memerlukan **approval Ad-hoc di tahap PR**).
    3. **Mode Ad-hoc Only & nominal ≤ sisa Ad-hoc**: Hold penuh dari **Ad-hoc** (ditandai memerlukan **approval Ad-hoc di tahap PR**).
    4. **Tidak mencukupi**: **Hard Block**, pengajuan tidak disimpan.

---

### C. Yang Kurang / Belum Ada di `repobudgeting.drawio` (Fitur Baru di `E_Proc_New`)

1. **Bagian C2 — Input Anggaran Manual via Form** *(Tim Finance, perlu approval Finance Head)*
   - Alternatif input anggaran tanpa upload file Excel/CSV.
   - Tim Finance memilih `Tahun Anggaran`, lalu menambahkan 1 atau banyak baris (`Cost Center Aktif`, `Tipe CapEx/OpEx`, `Nama Anggaran`, `Kuartal Q1–Q4`, `Nominal > 0`).
   - Sistem memvalidasi setiap baris dan menyimpan batch berstatus `Menunggu Approval` untuk diproses Finance Head di `List Approval`.

2. **Bagian C3 — Realokasi / Transfer Anggaran (Zero-Sum)** *(Tim Finance, perlu approval Finance Head)*
   - Memindahkan sisa anggaran tersedia dari **1 atau lebih pos sumber** ke **1 pos tujuan** (bisa lintas Cost Center, lintas CapEx/OpEx, pos baru maupun existing) tanpa mengubah **Total Anggaran Perusahaan**.
   - Validasi: pos sumber tidak boleh duplikat, nominal pemotongan tidak boleh melebihi Sisa Tersedia (dana yang sedang di-hold atau terealisasi tidak dapat dipindahkan), dan Cost Center tujuan harus aktif (tanpa usulan penonaktifan).
   - Pengajuan disimpan dengan kode `REAL-YYYY-XXXX` (status `Menunggu Approval`) dan dikirim ke Finance Head.

---

## 3. Usulan Struktur FSD Baru (`RepoBudgeting_EProcNew.drawio`)

Urutan bagian yang disarankan untuk FSD versi terbaru:

1. **BAGIAN A** | Tambah Cost Center via Import CSV/Excel *(Tim Finance → Approval Finance Head)*
2. **BAGIAN A2** | Tambah Cost Center via Form *(Tim Finance → Approval Finance Head)*
3. **BAGIAN B** | Edit Cost Center & Tambah Sub-unit / Sub sub-unit *(Tim Finance → Approval Finance Head)*
4. **BAGIAN C** | Import Data Anggaran Terpusat *(Tim Finance → Approval Finance Head)*
5. **BAGIAN C2** | Input Anggaran Manual via Form *(Tim Finance → Approval Finance Head)*
6. **BAGIAN C3** | Realokasi / Transfer Anggaran — Zero-Sum *(Tim Finance → Approval Finance Head)*
7. **BAGIAN APPROVAL** | Proses Approval Finance Head *(Mencakup A, A2, B, C, C2, dan C3)*
8. **BAGIAN D** | Pengajuan Penggunaan Budget & Mekanisme Ad-hoc *(User Requestor, tanpa approval di tahap ini)*
9. **BAGIAN E** | Pembatalan Pengajuan Budget & Release Budget Hold *(User Requestor, tanpa approval)*

---

## 4. Poin Konfirmasi Sebelum Pembuatan `.drawio`

1. Apakah seluruh 9 bagian di atas disetujui untuk dimasukkan ke dalam FSD baru?
2. Apakah perlu ditambahkan **kotak Keterangan** di bagian bawah diagram (misalnya aturan level edit Cost Center, mekanisme Ad-hoc, dan aturan Zero-Sum)?
3. Nama file output `.drawio` yang diinginkan (default: `RepoBudgeting_EProcNew.drawio` di root project).
