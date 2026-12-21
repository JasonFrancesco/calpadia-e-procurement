# Changelog & Riwayat Versioning PRD
# Sistem Web E-Procurement Internal Calpadia (Fase 1)

Folder `docs/prd/` menyimpan seluruh arsip versi Product Requirements Document (PRD) dari baseline awal hingga versi terbaru agar setiap perubahan ruang lingkup, FSD, dan aturan bisnis tercatat dengan rapi.

| Versi | Tanggal | Dokumen | Ringkasan Perubahan Utama |
|---|---|---|---|
| **v1.0** | 16 Des 2026 | [PRD_v1.0_Initial_Baseline.md](./PRD_v1.0_Initial_Baseline.md) | Baseline awal PRD Fase 1 (cakupan FSD `FR-01` s/d `FR-08`, arsitektur standalone, batas file 5 MB, desktop-first). |
| **v1.1** | 18 Des 2026 | [PRD_v1.1_Vendor_Email_Revision.md](./PRD_v1.1_Vendor_Email_Revision.md) | Penyesuaian alur Vendor & Autentikasi: email SMTP nyata (Gmail), kirim password sementara langsung saat vendor disetujui (link khusus hanya untuk revisi), checklist field spesifik oleh Tim E-Proc saat minta revisi, email notifikasi penolakan vendor, hapus user oleh Super Admin, dan tab quick-login per role. |
| **v1.2** | 19 Des 2026 | [PRD_v1.2_Budgeting_RBAC_Notifications.md](./PRD_v1.2_Budgeting_RBAC_Notifications.md) | Sinkronisasi FSD `RepoBudgetingNew`: struktur Master Cost Center berjenjang (`Unit -> Sub-unit -> Sub sub-unit`) tampilan Folder-Tree Accordion, kode CC otomatis, approval Finance Head per batch, notifikasi In-App di web untuk seluruh role (mendampingi email), dan pengetatan RBAC penuh di seluruh halaman & API. |
| **v1.3** | 20 Des 2026 | [PRD_v1.3_PR_Katalog_HPS_FSD_Sync.md](./PRD_v1.3_PR_Katalog_HPS_FSD_Sync.md) | Sinkronisasi penuh FSD `RepoKatalog`, `PR`, dan `RepoHPS`: penghapusan tombol Hapus & Edit Info di Katalog, alur PR terkonfirmasi (`Submit UR & PR -> Approval Internal -> Review E-Proc -> Dynamic Approval Matrix`), lampiran PR opsional, Fixed Matrix HPS Level 2 Director, 2 kartu pilihan mulai HPS (`HPS Kosong` vs `Template HPS`), dan validasi error per baris HPS. |
| **v1.4** | 21 Des 2026 | [PRD_v1.4_Budgeting_Import_Refinement.md](./PRD_v1.4_Budgeting_Import_Refinement.md) | Penyempurnaan Repository Budgeting & Deployment Cloud: penghapusan tab `Monitoring Saldo Anggaran`, penyembunyian Cost Center `Rejected` dari daftar Master & Import (hanya di Audit Trail), penghapusan teks preview CC turunan di Edit Cost Center, serta Import Data Anggaran terpusat 1x untuk seluruh unit di ujung kanan sejajar tab dengan template auto-generate 5 kolom (`Kode CC`, `Nama Unit`, `Tipe Anggaran`, `Anggaran`, `Nominal`), validasi `Capex`/`Opex`, dan dukungan multi-baris. |

> Dokumen aktif terbaru juga selalu disinkronkan ke [docs/PRD_E_Procurement.md](../PRD_E_Procurement.md).
