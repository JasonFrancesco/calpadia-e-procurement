# Product Requirements Document (PRD) - Versi 1.2
# Sinkronisasi FSD RepoBudgetingNew, Notifikasi In-App & Pengetatan RBAC

| Atribut | Keterangan |
|---|---|
| **Versi Dokumen** | **1.2** (Delta & Pembaruan dari `v1.1`) |
| **Tanggal** | 19 Desember 2026 |
| **Versi Sebelumnya** | [PRD_v1.1_Vendor_Email_Revision.md](./PRD_v1.1_Vendor_Email_Revision.md) |
| **Modul Terdampak** | `FR-03` RBAC, `FR-04` Repository Budgeting, `FR-08` Notifikasi & List Approval |

---

## Ringkasan Perubahan dari v1.1 ke v1.2

### 1. Pembaruan Repository Budgeting Mengikuti `RepoBudgetingNew.drawio` (`FR-04`)
- **Struktur Hierarki Cost Center 3 Level:** `Unit -> Sub-unit -> Sub sub-unit`, dengan **kode Cost Center digenerate otomatis oleh sistem** (misal `CC-01`, `CC-01-INF`, `CC-01-INF-NET`).
- **Tampilan Folder-Tree Accordion:** Tab `Master Cost Center` didesain menyerupai struktur folder (collapsed secara default, dapat diklik untuk membuka sub-unit/sub sub-unit, dilengkapi tombol `Buka Semua / Tutup Semua`).
- **Approval Finance Head per Batch:** Seluruh penambahan Cost Center (Import CSV/Excel maupun Form manual) dan Edit Cost Center masuk sebagai 1 batch approval ke `List Approval` Finance Head.
- **Template Import Anggaran (versi v1.2):** Disediakan dalam format `.xlsx` dan `.csv` tanpa baris contoh dummy agar diisi langsung oleh Tim Finance.

### 2. Notifikasi In-App di Web untuk Seluruh Role (`FR-08`)
- Setiap event FSD yang mengirim notifikasi email kini **otomatis membuat notifikasi In-App** di web untuk penerima yang sesuai (Internal maupun Portal Vendor).
- Dilengkapi ikon lonceng notifikasi (*Notification Bell*) dengan badge jumlah belum dibaca, panel daftar notifikasi, tautan langsung ke dokumen terkait, serta tombol tandai dibaca / tandai semua dibaca.

### 3. Pengetatan Role-Based Access Control / RBAC (`FR-03` & Seluruh Modul)
- Penegakan hak akses ketat di level navigasi, proteksi halaman (*page-level role guard*), komponen tab/tombol, dan endpoint API sesuai matriks RBAC FSD:
  - Setiap role hanya melihat menu, tab, dan tombol aksi yang menjadi kewenangannya.
  - Akses langsung melalui URL ke modul di luar hak akses ditolak secara konsisten.
