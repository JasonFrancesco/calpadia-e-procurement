# Product Requirements Document (PRD) - Versi 1.3
# Sinkronisasi Penuh FSD Repository Katalog, Purchase Requisition & Repository HPS

| Atribut | Keterangan |
|---|---|
| **Versi Dokumen** | **1.3** (Delta & Pembaruan dari `v1.2`) |
| **Tanggal** | 20 Desember 2026 |
| **Versi Sebelumnya** | [PRD_v1.2_Budgeting_RBAC_Notifications.md](./PRD_v1.2_Budgeting_RBAC_Notifications.md) |
| **Modul Terdampak** | `FR-05` Repository Katalog, `FR-06` Purchase Requisition, `FR-07` Repository HPS |

---

## Ringkasan Perubahan dari v1.2 ke v1.3

### 1. Sinkronisasi FSD `RepoKatalog.drawio` (`FR-05`)
- **Tanpa Hapus & Tanpa Edit Info:** Tombol `Hapus` dan `Edit Info` dihilangkan sepenuhnya dari Repository Katalog sesuai FSD; perubahan hanya melalui `Ubah Harga` (versi harga baru *immutable*) dan `Aktifkan / Nonaktifkan` (wajib alasan).
- **Kolom Daftar & Detail Item:** Menampilkan kolom eksplisit (`Kode`, `Nama`, `Jenis`, `Kategori`, `UoM`, `Harga Satuan Aktif`, `Versi`, `Status`, `Aksi`) beserta modal detail lengkap komponen biaya dan kotak lampiran Analisa Harga Pasar yang berlaku.

### 2. Sinkronisasi FSD `PR.drawio` & Urutan Approval Terkonfirmasi (`FR-06`)
- **Urutan Alur Final:** `Submit UR & PR -> Approval Internal (WAIT_INTERNAL_APPR) -> Review Tim E-Proc (WAIT_EPROC_REV) -> Dynamic Approval Matrix (WAIT_MATRIX_APPR) -> APPROVED`.
- **Dynamic Approval Matrix:** Otomatis melewati (*skip*) approver yang sudah menyetujui pada tahap Approval Internal (Tier 1 `<= Rp 50.000.000`: Manager; Tier 2 `> Rp 50.000.000`: Manager -> Director).
- **Lampiran PR Opsional:** Lampiran pendukung termasuk Draft KAK bersifat opsional saat submit PR.
- **Step 1 (UR) & Step 2 (Form PR):** Penyelarasan field sesuai FSD serta daftar PR khusus milik Requestor dengan kolom `No. PR`, `Judul`, `Tipe CapEx/OpEx`, `Estimasi Nilai`, `Status`, dan `Aksi`.

### 3. Sinkronisasi FSD `RepoHPS.drawio` (`FR-07`)
- **Fixed Approval Matrix HPS:** Jenjang tetap Level 1 (`MANAGER`) -> Level 2 (`DIRECTOR`), dengan validasi ketat per level dan pencegahan *double-approve* oleh approver yang sama.
- **Rincian Harga Read-Only di Approval:** Approver HPS melihat rincian komponen biaya & riwayat versi secara *read-only*.
- **Penandaan Item Katalog Nonaktif di Template HPS:** Item katalog yang telah dinonaktifkan ditandai jelas pada Tab Template HPS dan wajib dihapus sebelum submit.
- **Alur Penyusun HPS (QS):** Daftar tugas khusus QS, header PR *read-only*, **2 kartu pilihan cara memulai HPS** (`OPSI 1: Mulai dengan HPS Kosong` dengan tabel kosong vs `OPSI 2: Gunakan Template HPS`), serta validasi error per baris (`rowErrors`) saat submit tanpa menghapus draft.
