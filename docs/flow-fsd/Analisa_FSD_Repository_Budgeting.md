# Analisa & Dokumentasi FSD Repository Budgeting (`RepoBudgeting_EProcNew.drawio`)

Dokumen ini merangkum struktur, gaya desain monokrom FSD, serta pembaruan menyeluruh alur **Repository Budgeting** pada file [RepoBudgeting_EProcNew.drawio](file:///d:/BINUS%20SEMESTER%207/Calpadia%20Sistem%20Integrasi/E_Proc_New/docs/flow-fsd/RepoBudgeting_EProcNew.drawio) agar **100% sinkron dengan implementasi live web `E_Proc_New`**.

---

## 1. Standar Gaya Desain FSD (`RepoBudgeting_EProcNew.drawio`)

- **Judul Utama**: `REPOSITORY BUDGETING` (`fontStyle=1`, `fontSize=28`, `align=center`, lebar `1480px`).
- **Header Bagian (Section Banner)**:
  - Kotak abu-abu (`#E8E8E8`), garis hitam (`#000000`), tebal `12pt`, rata kiri, tinggi `28px`, lebar `1480px`.
- **4 Swimlane Konsisten di Setiap Bagian (`1480px`)**:
  1. `User (Requestor)` — `260px`
  2. `Finance Head` — `260px`
  3. `Tim Finance` — `260px`
  4. `System` — `700px` (jalur utama kiri `x=25 w=300`, jalur error/cabang kanan `x=410 w=280`)
- **Konvensi Visual**:
  - Monokrom hitam-putih (`#FFFFFF` / `#000000`), panah error loop merah (`#CC0000`), penomoran langkah berurutan kontinyu (`1..49`) dengan sufiks `a` untuk cabang error (`4a`, `11a`, `17a`, `22a`, `28a`, `33a`, `43a`).

---

## 2. Daftar Bagian Flow Terbaru (Sesuai Live Web `E_Proc_New`)

| Bagian | Judul Proses | Aktor & Approval | Nomor Langkah |
|---|---|---|---|
| **BAGIAN A** | Tambah Cost Center via Import Excel (`.xlsx`) & Ekspor Struktur | Tim Finance → Approval Finance Head | `1 – 6` |
| **BAGIAN A2** | Tambah Cost Center via Form | Tim Finance → Approval Finance Head | `7 – 12` |
| **BAGIAN B** | Edit Cost Center & Tambah Sub-unit / Sub sub-unit | Tim Finance → Approval Finance Head | `13 – 18` |
| **BAGIAN C** | Import Data Anggaran & Update Data Anggaran Terpusat (`.xlsx`) | Tim Finance → Approval Finance Head | `19 – 24` |
| **BAGIAN C2** | Tambah Anggaran Baru — Zero-Sum | Tim Finance → Approval Finance Head | `25 – 29` |
| **BAGIAN C3** | Realokasi Anggaran — Zero-Sum & Kelola Mata Anggaran (`⋮`) | Tim Finance → Approval Finance Head | `30 – 34` |
| **BAGIAN APPROVAL** | Proses Approval Finance Head *(Mencakup A, A2, B, C, C2, dan C3)* | Finance Head (`List Approval`) | `35 – 39` |
| **BAGIAN D** | Buat Rencana Belanja & Real-Time Budget On Hold | User (Requestor) *(tanpa approval di tahap ini)* | `40 – 45` |
| **BAGIAN E** | Pembatalan Rencana Belanja & Release Budget Hold | User (Requestor) *(tanpa approval)* | `46 – 49` |
| **KETERANGAN** | Keterangan & 6 Aturan Bisnis Inti Repository Budgeting | Referensi Sistem | — |

---

## 3. Ringkasan Pembaruan Utama dari Versi Lama ke Versi Live Web Sekarang

1. **Master Cost Center (Bagian A, A2, B)**:
   - **Set Pagu Anggaran Perusahaan** dan input manual `pagu_anggaran` / `adhoc` di Master CC **dihapus**. Master CC fokus pada struktur hierarki (`Unit`, `Sub Unit`, `Sub-sub Unit`) dengan format **`.xlsx`**.
   - Ditambahkan tombol **`Ekspor Struktur (.xlsx)`** (hanya mengekspor struktur hierarki) dan mekanisme **Smart Sync** saat import (melewati CC yang sudah terdaftar agar data lama aman, otomatis expand induk bila belum ada).
   - Validasi Edit CC memblokir bila ada usulan edit pending pada **CC ini, induknya, maupun turunannya**, serta memblokir penonaktifan bila ada **Budget Hold aktif** di CC ini atau seluruh turunannya.
2. **Import & Update Data Anggaran `.xlsx` Terpusat (Bagian C)**:
   - Dibagi menjadi 2 alur tombol: **`Import Data Anggaran`** (`Download Template (.xlsx)` dengan kolom `Kode Unit` & `Nama Unit` berwarna khusus / read-only) dan **`Update Data Anggaran`** (`Ekspor Data (.xlsx)` mencakup data aktif + unit nonaktif sebagai referensi tim finance).
   - 6 kolom wajib: `Kode Unit`, `Nama Unit`, `Nilai Mata Anggaran`, `Nama Anggaran`, `Tipe Anggaran` (`CapEx` / `OpEx` / `Adhoc`), `Kuartal` (`Q1`–`Q4`, `-` untuk Adhoc).
   - **Ad-hoc digabung menjadi 1 pool per Cost Center** (tidak lagi dipisah Ad-hoc CapEx & Ad-hoc OpEx), dipakai bersama lintas OPEX & CAPEX.
   - **Unique ID (`UID`, mis. `MA-2026-0001`)** dibuat otomatis oleh sistem (tidak perlu di Excel) dan tercatat di Audit Trail setiap ada operasi CRUD/mutasi.
   - **HARD BLOCK** apabila pemotongan di Excel membuat `Nilai Mata Anggaran < (Anggaran Terpakai + Budget On Hold)`.
   - **Lock Tahun Fiskal**: selama ada batch Import/Update berstatus `Menunggu Approval`, aksi Edit/Delete/Tambah/Realokasi mata anggaran pada tahun fiskal tersebut dikunci sementara.
3. **Tabel Ringkas & Kelola Mata Anggaran (`⋮`) + Zero-Sum (Bagian C2 & C3)**:
   - Tabel Data Anggaran diringkas menjadi 7 kolom (`Kode CC`, `Nama Unit`, `Pagu Sendiri`, `Total dari Bawahan`, `Total Pagu`, `Sisa Tersedia`, `Detail`) dengan perhitungan **bottom-up**.
   - Menu **`⋮`** di dalam modal Detail CC menyediakan: `Lihat Detail` (UID, Budget On Hold + keterangan PR & pengaju, Anggaran Terpakai, Sisa Real-Time, tab `Penggunaan PR` & `Riwayat Import & Mutasi`), `Edit` (hanya Nama/Kuartal; Nominal & Ad-hoc read-only), dan `Delete` (khusus CapEx/OpEx tanpa Hold/PR aktif → **dananya otomatis dipindahkan ke Ad-hoc CC tersebut**; Ad-hoc tidak dapat dihapus).
   - **Bagian C2 (`Tambah Anggaran Baru`)** menggantikan "Input Anggaran Manual": pos baru selalu dimulai dari `Rp 0` dan didanai dari pemotongan sisa pos dalam 1 lingkup Unit (**prioritas #1 Ad-hoc milik CC sendiri dulu**).
   - **Bagian C3 (`Realokasi Anggaran`)** menggantikan "Realokasi Pagu": memindahkan Sisa Tersedia dari 1 atau lebih sumber dalam 1 lingkup (prioritas #1 Ad-hoc sendiri/sumber dulu) ke pos CapEx/OpEx eksisting maupun **Ad-hoc tujuan**. `Pagu Sendiri` ikut ter-update otomatis, sementara **Total Pagu 1 Perusahaan tetap (Zero-Sum)**.
4. **Proses Approval Finance Head (Bagian Approval)**:
   - Mencakup `A`, `A2`, `B`, `C`, `C2`, dan `C3` dengan tampilan tabel preview scrollable + pencarian cepat + bar sticky `Catatan Keputusan` & `Reject`/`Approve` (alasan Reject wajib min. 10 karakter).
5. **Buat Rencana Belanja & Real-Time Budget On Hold (Bagian D & E)**:
   - Tab diubah menjadi **`Buat Rencana Belanja`** dengan tombol **`Simpan`** dan dropdown Nama Anggaran searchable (Ad-hoc tidak dapat dipilih langsung sebagai pos utama).
   - Field **`Sisa Anggaran`** terisi otomatis penuh (`read-only`), ditambah field opsional **`Nominal Ad-hoc (Rp)`** (maks. Sisa Ad-hoc 1 lingkup: Ad-hoc CC sendiri → induk Sub-unit → induk Unit).
   - **Penguncian Mata Anggaran Sementara & Immediate Real-Time Hold**: begitu klik `Simpan`, seluruh Sisa Mata Anggaran + Nominal Ad-hoc langsung masuk **`Budget On Hold`** secara real-time (saldo OPEX/CAPEX & Ad-hoc langsung berkurang) dan Mata Anggaran dikunci sementara (tidak dapat digunakan pengajuan lain) hingga PR disubmit atau dibatalkan.
   - **Settlement saat Submit & Approval PR**: pemakaian memprioritaskan Mata Anggaran reguler terlebih dahulu baru Ad-hoc; selisih hold yang tidak terpakai **otomatis dikembalikan ke pos masing-masing** (reguler → reguler, Ad-hoc → Ad-hoc) dan penguncian Mata Anggaran dilepaskan; saat PR disetujui final status menjadi **`Anggaran Terpakai`**.
   - **Pembatalan (Bagian E)**: melepas porsi Reguler & Ad-hoc kembali ke pos masing-masing sesuai breakdown dan melepaskan penguncian Mata Anggaran.
