# Product Requirements Document (PRD) - Versi 1.1
# Perubahan Alur Vendor, Email SMTP Nyata, Checklist Revisi & Manajemen User

| Atribut | Keterangan |
|---|---|
| **Versi Dokumen** | **1.1** (Delta & Pembaruan dari `v1.0`) |
| **Tanggal** | 18 Desember 2026 |
| **Baseline Sebelumnya** | [PRD_v1.0_Initial_Baseline.md](./PRD_v1.0_Initial_Baseline.md) |
| **Modul Terdampak** | `FR-01` Login, `FR-02` Registrasi & Verifikasi Vendor, `FR-03` Administrasi User |

---

## Ringkasan Perubahan dari v1.0 ke v1.1

### 1. Pengiriman Email Nyata via SMTP (`FR-01` & `FR-02`)
- Integrasi SMTP nyata (Nodemailer + Gmail App Password) untuk seluruh event email vendor dan reset password, dengan fallback lokal hanya bila variabel `SMTP_*` tidak dikonfigurasi.
- Seluruh email (konfirmasi registrasi, persetujuan, permintaan revisi, dan **penolakan vendor**) dikirimkan langsung ke alamat email resmi yang didaftarkan calon vendor.

### 2. Pemisahan Alur Aktivasi vs Revisi Vendor (`FR-02`)
- **Saat Tim E-Proc Menyetujui (`Setujui`):**
  - Sistem langsung membuat akun vendor dan mengirimkan **Username & Password Sementara** ke email vendor (tidak lagi memerlukan link aktivasi terpisah).
  - Vendor login menggunakan kredensial sementara dan langsung diminta mengatur password baru permanen.
- **Saat Tim E-Proc Meminta Revisi (`Minta Revisi`):**
  - Tim E-Proc dapat **mencentang (checklist) field-field spesifik** yang wajib diperbaiki oleh vendor (misalnya: *Nama Perusahaan*, *NIB*, *NPWP*, *Dokumen Legalitas*, dll.) beserta catatan revisi.
  - Sistem mengirimkan **link khusus revisi** (berlaku 7 hari) ke email vendor.
  - Saat link dibuka, sistem menampilkan form Registrasi Vendor berisi data sebelumnya dengan **penandaan (highlight) pada field yang dicentang untuk direvisi**, menampilkan catatan Tim E-Proc, dan mengunci kolom `Email` sebagai *read-only*.
- **Saat Tim E-Proc Menolak (`Tolak`):**
  - Sistem wajib mengirimkan email notifikasi penolakan beserta alasan penolakan ke email calon vendor.

### 3. Manajemen User & Kemudahan Uji Lokal (`FR-01` & `FR-03`)
- **Super Admin dapat menghapus user** pada menu Administrasi & Pengaturan (tercatat di Audit Trail Global).
- **Tab Quick-Login per Role** pada halaman Login untuk mempercepat pengujian lintas role (Super Admin, Tim Finance, Finance Head, Requestor, Approver, Tim E-Proc, Penyusun HPS/QS).
