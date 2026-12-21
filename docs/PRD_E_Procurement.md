# Product Requirements Document (PRD)
# Sistem Web E-Procurement Internal — Fase 1 (Cakupan FSD)

---

## 1. Informasi Dokumen & Ringkasan Eksekutif

### 1.1 Metadata Dokumen
| Atribut | Keterangan |
|---|---|
| **Nama Produk** | Sistem Web E-Procurement Internal |
| **Versi Dokumen** | **1.5** (Sinkronisasi Field FSD 7 Halaman, Pop-up Katalog PR, Katalog 10 MB & Logo Transparan) |
| **Tanggal** | 21 Desember 2026 |
| **Status** | Aktif (Live di Vercel + Supabase) |
| **Arsip Versioning** | Seluruh riwayat versi (`v1.0` s/d `v1.5`) tersimpan di [docs/prd/CHANGELOG.md](./prd/CHANGELOG.md) |
| **Target Platform** | Web Application — Desktop-First (optimal `≥ 1280px`, minimal `1024px`) |
| **Model Arsitektur** | Standalone (tanpa integrasi API ERP/SSO eksternal; dukungan Import/Export Excel/CSV dan notifikasi SMTP Email) |
| **Acuan Utama** | **Konteks Alur Besar:** Global Flow (`BSN Global Flow (6)–(9)`)<br>**Spesifikasi Detail Fase 1:** 6 Modul FSD (`Login`, `Registrasi Vendor`, `Repository Budgeting`, `Repository Katalog`, `Purchase Requisition`, `Repository HPS`) |

### 1.2 Latar Belakang & Tujuan Produk
Proses pengadaan barang dan jasa internal perusahaan membutuhkan tata kelola yang transparan, akuntabel, terkontrol secara anggaran, dan memiliki jejak audit (*audit trail*) yang kuat.

Meskipun secara bisnis besar (*Global Flow*) siklus E-Procurement berjalan hingga penetapan pemenang (*awardee*), **PRD versi 1.1 ini difokuskan pada Fase 1 yang mencakup seluruh fitur yang FSD-nya sudah tersedia**, yaitu mulai dari autentikasi, onboarding vendor, pengelolaan anggaran & katalog, pengajuan Purchase Requisition (PR & UR), hingga penyusunan serta penguncian Harga Perkiraan Sendiri (HPS). Modul pelaksanaan **Pengadaan / Tender** akan dilengkapi pada dokumen/fase berikutnya setelah FSD Pengadaan selesai disusun.

Tujuan utama Fase 1:
1. **Mengontrol anggaran secara *real-time*** melalui validasi sisa anggaran, *hard block*, dan *Budget Hold* sejak pengajuan rencana belanja.
2. **Membangun basis data vendor terverifikasi** melalui registrasi publik, review Tim E-Proc, dan mekanisme revisi aman via email.
3. **Menstandarkan referensi harga dan penyusunan HPS** melalui *Repository Katalog* berversi (*immutable price history*) serta penguncian HPS permanen dengan *System-Generated Approval Stamp*.
4. **Menyediakan *audit trail* menyeluruh** (mencatat `User ID`, `timestamp ISO-8601`, `IP Address`, dan riwayat versi dokumen) di setiap aksi kritis.

### 1.3 Ruang Lingkup (Scope)

#### Dalam Ruang Lingkup (In-Scope — Fase 1 / Cakupan FSD)
1. **Autentikasi & Manajemen Password (`FR-01` — FSD Login):** Login Portal Internal & Vendor dengan Captcha, *account lockout*, audit trail login, Lupa Password, Atur Password, dan Aktivasi Akun Vendor.
2. **Registrasi, Verifikasi & Revisi Vendor (`FR-02` — FSD Registrasi Vendor):** Form registrasi publik, validasi duplikasi NIB/NPWP/Email, verifikasi Tim E-Proc (Setujui / Minta Revisi / Tolak), perbaikan data via link khusus & kredensial sementara 1 minggu melalui email, serta halaman Profil Vendor pasca-login.
3. **Administrasi Sistem & RBAC (`FR-03` — Role Super Admin):** Master Struktur Organisasi (`Unit / Sub-Unit / Sub-Sub Unit`), manajemen User Internal & Role (RBAC), konfigurasi *Dynamic Approval Matrix* (PR) & *Fixed Approval Matrix* (HPS), serta Parameter Sistem.
4. **Repository Budgeting (`FR-04` — FSD Repository Budgeting):** Import Master Cost Center (CSV/Excel, tanpa approval), Edit Master Cost Center (dengan approval Finance Head), Import Data Anggaran (dengan approval Finance Head), Pengajuan Penggunaan Budget (validasi real-time, *hard block*, langsung *Budget Hold*), dan Pembatalan Pengajuan Budget & *Release Budget Hold*.
5. **Repository Katalog (`FR-05` — FSD Repository Katalog):** Daftar, pencarian, filter & detail item, nonaktifkan/aktifkan tanpa hapus + alasan wajib, Tambah Item Baru (komponen biaya material/jasa/margin/pajak + analisa harga pasar wajib), serta Ubah Harga Item dengan *immutable versioning* & riwayat selisih (%).
6. **Purchase Requisition & User Requirement (`FR-06` — FSD PR + Urutan Approval Global Flow):** Pemilihan Rencana Belanja (`1 Rencana Belanja = 1 PR`), penyusunan UR & Form PR, *Save Draft* (warning budget) vs *Submit* (validasi otomatis & *hard block*), Approval Internal Rancangan PR → Review Tim E-Proc & penentuan metode (`Terbuka`/`Tertutup`) → Routing Approval Dinamis berjenjang (melewati approver yang sudah menyetujui) → cek ulang budget di approver terakhir → status *Budget Hold* menjadi `PR Disetujui` dan PR masuk antrean penyusunan HPS.
7. **Repository HPS (`FR-07` — FSD Repository HPS):** Tab Pengadaan & Tab Template HPS, penugasan Penyusun HPS (QS) oleh Tim E-Proc, penyusunan HPS dari kosong atau *Template HPS* (seluruh harga wajib dari *Repository Katalog* aktif, snapshot versi, *hard block* `Total HPS ≤ Estimasi PR`), Review & Approval HPS jenjang tetap (reject reset ke jenjang 1), *System-Generated Approval Stamp*, penguncian permanen *read-only*, dan penyimpanan otomatis sebagai *Template HPS*.
8. **List Approval Terpusat, Dashboard, Notifikasi & Audit Trail (`FR-08`):** Inbox approval untuk seluruh alur Fase 1 (Edit Cost Center, Import Anggaran, Approval PR Internal & Matrix, Approval HPS), Dashboard per Role, Notifikasi In-App & SMTP Email, serta Audit Trail Global.

#### Di Luar Ruang Lingkup Sementara (Out-of-Scope — Ditunda ke Fase Berikutnya)
- **Fase 2 — Modul Pengadaan / Tender (mengacu Global Flow, menunggu FSD Pengadaan):**
  - Seleksi Vendor & Prakualifikasi (RFI untuk Pengadaan Terbuka).
  - Penyusunan Formulasi Penilaian Teknis, RKS & KAK lanjutan serta Finalisasi Dokumen Persiapan Pengadaan.
  - Undangan Vendor, RFP/RFQ, Distribusi Dokumen, Q&A Board / Aanwijzing Online & Onsite, dan Berita Acara Aanwijzing.
  - Upload Penawaran Terenkripsi (*Sealed Bid*), Pembukaan Amplop & Evaluasi Awal (Admin + Klarifikasi, Teknis, Harga) hingga *Shortlist*.
  - Pemilihan Lanjutan: Presentasi Teknis, Sesi Negosiasi Harga, Matriks Komparasi *Side-by-Side*, E-Auction Real-Time, Usulan Pemenang, Pengumuman Pemenang, Masa Sanggah & Keputusan Sanggahan, hingga Penetapan Awardee (Konektor `C`).
  - Revisi Dokumen Persiapan Pengadaan & Pengadaan Ulang (Konektor `D` → `E`) serta Pembatalan Pengadaan pasca-tender.
- **Fase 3 — Pasca Penetapan Awardee (Pasca-Konektor `C`):**
  - Pembuatan Kontrak / SPK / Purchase Order (PO), Penerimaan Barang / Jasa (BAST), Invoicing & Payment, Evaluasi Kinerja Vendor, serta opsi integrasi API eksternal (ERP/SSO/WhatsApp).

---

## 2. Aktor, Role & Matriks Hak Akses (RBAC)

### 2.1 Definisi Role (Cakupan Fase 1)
| No | Role | Tipe Akun | Tanggung Jawab Utama di Fase 1 |
|---|---|---|---|
| 1 | **Super Admin** | Internal | Mengelola master organisasi (`Unit / Sub-Unit / Sub-Sub Unit`), manajemen user internal & role (RBAC), konfigurasi *Approval Matrix* (PR & HPS), konfigurasi parameter sistem, unlock akun terkunci, dan melihat Audit Trail global. |
| 2 | **Tim Finance** | Internal | Mengelola Master Cost Center (Import CSV/Excel tanpa approval & Edit dengan approval Finance Head) dan meng-import Data Anggaran tahunan per Cost Center. |
| 3 | **Finance Head** | Internal | Melakukan review & approval terhadap perubahan (Edit) Master Cost Center dan hasil Import Data Anggaran di *List Approval*. |
| 4 | **User (Requestor)** | Internal | Melihat ringkasan & sisa anggaran divisi, mengajukan & membatalkan penggunaan budget (*Budget Hold*), serta menyusun, menyimpan draft, submit, dan merevisi User Requirement (UR) & Purchase Requisition (PR). |
| 5 | **User (Approver)** | Internal (Berjenjang) | Melakukan approval berjenjang via *List Approval* untuk: Approval Internal Rancangan PR, Approval PR & UR (Dynamic Matrix Level 1–3+), serta Review & Approval HPS (jenjang tetap). |
| 6 | **Tim E-Proc** | Internal | Memverifikasi registrasi vendor (Setujui / Minta Revisi / Tolak), mengelola *Repository Katalog* (tambah, ubah harga, aktif/nonaktif), melakukan 1x review paket UR & PR serta menentukan metode pengadaan (`Terbuka`/`Tertutup`), dan menugaskan Penyusun HPS (QS). |
| 7 | **Penyusun HPS (QS)** | Internal | Menerima penugasan dari Tim E-Proc dan menyusun dokumen HPS berdasarkan *Repository Katalog* aktif atau *Template HPS* hingga submit untuk approval. |
| 8 | **Penyedia (Vendor)** | Eksternal | Melakukan registrasi publik, memperbaiki data registrasi via link & kredensial sementara email, mengaktifkan akun & mengatur password, serta mengakses halaman Profil & Legalitas pasca-login. |

### 2.2 Matriks Hak Akses (RBAC Summary — Fase 1)
*Keterangan: `C`=Create, `R`=Read, `U`=Update, `A`=Approve/Verify, `X`=Execute/Action, `-`=Tidak ada akses.*

| Modul / Fitur | Super Admin | Tim Finance | Finance Head | Requestor | Approver | Tim E-Proc | Penyusun HPS (QS) | Vendor |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| User, RBAC, Matrix & Parameter Sistem | C,R,U | - | - | - | - | - | - | - |
| Registrasi & Profil Vendor | R | - | - | - | - | R,A | - | C,R,U |
| Master Cost Center (Import & Edit) | R | C,R,U | R,A | - | - | - | - | - |
| Import Data Anggaran | R | C,R | R,A | - | - | - | - | - |
| Pengajuan & Pembatalan Budget Hold | R | R | R | C,R,X | R | R | - | - |
| Repository Katalog | R | - | - | R (aktif) | R | C,R,U | R (aktif) | - |
| Purchase Requisition (UR & PR) | R | - | - | C,R,U | R,A | R,A | R (ref) | - |
| Repository HPS | R | - | - | R | R,A | R,X (assign) | C,R,U | - |
| List Approval Terpusat (Fase 1) | R | - | R,A | - | R,A | - | - | - |
| Audit Trail Global | R | R (budget) | R (budget) | R (own) | R (own) | R (proc) | R (hps) | - |

---

## 3. Peta Alur Fase 1 dalam Konteks Global Flow & Navigasi

### 3.1 Posisi Modul Fase 1 (Cakupan FSD) terhadap Global Flow

```mermaid
flowchart TD
    subgraph F1["FASE 1 — IN-SCOPE (CAKUPAN FSD SAAT INI)"]
        subgraph M_AUTH["Autentikasi & Vendor (FR-01 & FR-02)"]
            V1["Vendor: Registrasi Publik"] --> V2["Tim E-Proc: Verifikasi Registrasi\n(Setujui / Revisi via Email 1 Minggu / Tolak)"]
            V2 -->|Disetujui| V3["Aktivasi Akun & Login\n-> Halaman Profil Vendor"]
        end

        subgraph M_REPO["Master & Repositories (FR-03, FR-04, FR-05)"]
            B1["Tim Finance: Import Cost Center\n& Edit Cost Center (Appr. Finance Head)"] --> B2["Tim Finance: Import Data Anggaran\n(Appr. Finance Head)"]
            K1["Tim E-Proc: Repository Katalog\n(Tambah Item, Ubah Harga Berversi, Aktif/Nonaktif)"]
        end

        subgraph M_PR["Perencanaan Budget & PR (FR-04 & FR-06)"]
            B2 --> B3["Requestor: Ajukan Penggunaan Budget\n(Validasi Real-Time -> Langsung Budget Hold)"]
            B3 --> PR1["Requestor: Susun UR & Form PR\n(1 Rencana Belanja = 1 PR, Katalog Opsional)"]
            PR1 --> PR2["System: Validasi PR Otomatis\n& Hard Block Budget"]
            PR2 --> PR3["Approver: Approval Internal Rancangan PR"]
            PR3 -->|Disetujui| PR4["Tim E-Proc: 1x Review Paket UR & PR\n(Tentukan Pengadaan Terbuka/Tertutup)"]
            PR4 -->|Sesuai| PR5["System: Routing Approval Dinamis\n(Skip approver yang sudah menyetujui)"]
            PR5 --> PR6["Approver 1..3: Approval PR Berjenjang\n& Cek Ulang Budget di Approver Terakhir"]
            PR6 -->|Disetujui| PR7["Budget Hold -> Status: PR Disetujui\nSiap Masuk Tahap HPS"]
        end

        subgraph M_HPS["Penyusunan & Penguncian HPS (FR-07)"]
            PR7 --> H1["Tim E-Proc: Tugaskan Penyusun HPS (QS)"]
            K1 -.->|Sumber Harga Wajib| H2
            H1 --> H2["QS: Susun HPS (Kosong / Template HPS)\nHarga Snapshot Katalog Aktif, Hard Block <= PR"]
            H2 --> H3["Approver: Approval HPS Jenjang Tetap\n(Reject -> Revisi QS & Reset ke Jenjang 1)"]
            H3 -->|Disetujui Final| H4["System: Approval Stamp + Kunci Permanen\n& Simpan sbg Template HPS (Tanpa Harga)"]
        end
    end

    subgraph F2["FASE 2 — NEXT PHASE (MENUNGGU FSD PENGADAAN)"]
        H4 -.->|"Handoff Paket PR Disetujui & HPS Terkunci"| P_NEXT["Modul Pengadaan (Global Flow):\nPrakualifikasi -> Persiapan & Aanwijzing -> Penawaran Terenkripsi\n-> Evaluasi, Negosiasi, E-Auction -> Sanggah -> Awardee"]
    end
```

### 3.2 Struktur Menu Navigasi Utama (Fase 1)
- **Portal Internal (Desktop Sidebar):**
  1. `Dashboard` (ringkasan KPI & tugas sesuai role)
  2. `List Approval` (inbox persetujuan terpusat Fase 1 dengan badge jumlah pending)
  3. `Repository Budgeting` (Master Cost Center, Import Anggaran, Monitoring & Pengajuan/Pembatalan Budget Hold)
  4. `Repository Katalog` (Daftar Item, Tambah Item, Detail, Riwayat & Ubah Harga)
  5. `Purchase Requisition` (Daftar PR, Buat PR/UR, Review Tim E-Proc, Revisi PR)
  6. `Repository HPS` (Tab Pengadaan & Tab Template HPS, Penugasan & Tugas Penyusunan HPS)
  7. `Vendor Management` (Validasi Registrasi Vendor, Database Vendor Aktif)
  8. `Administrasi & Pengaturan` (*khusus Super Admin*: Master Organisasi, User & Role, Approval Matrix, Parameter Sistem, Audit Trail Global)
- **Portal Vendor (Eksternal — Fase 1):**
  1. `Profil & Legalitas` (Halaman utama pasca-login: data perusahaan, kontak PIC, dokumen legalitas)
  2. `Notifikasi` (Riwayat pemberitahuan akun)

---

## 4. Spesifikasi Kebutuhan Fungsional (Cakupan FSD Fase 1)

---

### FR-01: Autentikasi, Keamanan Akun & Manajemen Password
**Acuan:** FSD `LOGIN` (Bagian A & B)

#### 4.1.1 Login Pengguna (User Internal & Vendor)
- **Halaman Login** menampilkan:
  - Input `Username`
  - Input `Password` dengan opsi tampilkan (*show/hide*)
  - `Captcha` dengan opsi muat ulang (*refresh*)
  - Tombol `Login`, tombol `Registrasi Vendor`, dan link `Lupa Password`
- **Alur Validasi & Keamanan:**
  1. Validasi Captcha terlebih dahulu. Jika salah: tampilkan pesan kode salah, muat kode baru, **isian lain tetap dipertahankan**.
  2. Validasi `Username`, `Password`, dan status akun (`Aktif`, `Menunggu Aktivasi`, `Terkunci`, `Nonaktif`).
  3. Jika kredensial salah: catat percobaan gagal login di Audit Trail, tampilkan pesan kredensial salah (generik). Jika gagal berturut-turut melebihi batas parameter sistem (default: 5x), sistem **mengunci akun**.
  4. Jika login berhasil: catat **Audit Trail Login** (`User ID`, `timestamp ISO-8601`, `IP Address`), buat sesi terautentikasi, dan arahkan sesuai tipe akun:
     - `User Internal` → `Dashboard` sesuai hak akses role.
     - `Vendor` → halaman utama vendor (`Profil`).

#### 4.1.2 Lupa Password, Atur Password & Aktivasi Akun Vendor
- **Lupa Password:**
  1. Pengguna mengklik `Lupa Password`, mengisi `Username / Email terdaftar` dan `Captcha`, lalu klik `Kirim`.
  2. Sistem mencocokkan data; bila sesuai dan akun berstatus `Aktif`, kirim **link atur password (sekali pakai, memiliki masa berlaku parameter)** ke email terdaftar.
- **Atur Password (digunakan juga untuk aktivasi akun vendor):**
  1. Buka link dari email → sistem validasi apakah link masih berlaku dan belum dipakai. Jika tidak valid/kadaluarsa: tampilkan pesan link tidak berlaku (arahkan untuk menggunakan Lupa Password kembali).
  2. Jika valid: tampilkan form `Password Baru` dan `Konfirmasi Password`.
  3. Validasi ketentuan password (min 8 karakter, huruf besar, huruf kecil, angka, simbol) dan kesamaan konfirmasi. Bila belum sesuai: tampilkan pesan ketentuan password (isian tetap).
  4. Bila valid: simpan hash password baru, **nonaktifkan link**, ubah status akun `Menunggu Aktivasi` → `Aktif` (bila alur aktivasi), catat audit trail, tampilkan konfirmasi, dan arahkan ke halaman Login.

#### 4.1.3 Acceptance Criteria (FR-01)
- [ ] Login gagal pada captcha me-refresh captcha tanpa menghapus isian username.
- [ ] Akun terkunci otomatis saat melebihi batas gagal login dan tercatat di Audit Trail Login.
- [ ] Link atur password/aktivasi hanya berlaku sekali pakai dan menolak akses setelah kadaluarsa.
- [ ] Redirect pasca-login membedakan `Dashboard` (User Internal) dan `Profil` (Vendor).

---

### FR-02: Registrasi, Verifikasi & Revisi Vendor
**Acuan:** FSD `REGISTRASI VENDOR` (Bagian A–E + **Keputusan Final mengikuti Catatan Merah**: cek status & revisi dilakukan via email tanpa halaman Cek Status publik)

#### 4.2.1 Registrasi Publik oleh Calon Vendor
1. Calon vendor mengklik `Registrasi Vendor` di halaman Login.
2. Form menampilkan:
   - **Data Perusahaan & Kontak:** Nama perusahaan, badan usaha, kategori/bidang usaha, alamat, kota/provinsi, telepon, PIC, dan **Email (wajib & unik)**.
   - **Legalitas:** `NIB`, `NPWP`, `Nomor & Tanggal Akta`.
   - **Upload Dokumen Kualifikasi:** Salinan NIB, NPWP, Akta, dan dokumen kualifikasi pendukung.
3. Saat klik `Submit Registrasi`, sistem memvalidasi:
   - Field wajib terisi, format `NIB`, `NPWP`, `Email`, tipe & ukuran dokumen.
   - **Cek duplikasi** `NIB`, `NPWP`, dan `Email` (**registrasi berstatus `Ditolak` tidak dihitung** sehingga vendor yang pernah ditolak dapat mendaftar ulang).
4. Jika tidak valid: tampilkan pesan error per field (isian tetap tersimpan).
5. Jika valid: simpan registrasi berstatus `Menunggu Verifikasi`, catat riwayat & audit trail, tampilkan layar konfirmasi bahwa info status selanjutnya dikirim via email, kirim **email konfirmasi** ke vendor dan **notifikasi** ke Tim E-Proc.

#### 4.2.2 Verifikasi Tim E-Proc & Pembuatan Akun
1. Tim E-Proc membuka menu `Vendor Management > Validasi Registrasi` dan memilih registrasi berstatus `Menunggu Verifikasi`.
2. Sistem menampilkan detail registrasi (data perusahaan, kontak, legalitas, dan preview/unduh dokumen kualifikasi).
3. Tim E-Proc melakukan review dan memilih 1 dari 3 keputusan:
   - **Minta Revisi:** Tim E-Proc **wajib mengisi form penjelasan bagian apa saja yang perlu direvisi**. Sistem mengubah status menjadi `Perlu Revisi`, menyimpan catatan & bagian revisi, men-generate **link khusus revisi + username & password sementara** dengan masa berlaku **1 minggu** (parameter sistem), dan mengirimkannya ke email terdaftar vendor.
   - **Tolak:** Tim E-Proc **wajib mengisi form alasan penolakan**. Sistem mengubah status menjadi `Ditolak`, menutup registrasi, mencatat audit trail, dan mengirim email notifikasi penolakan beserta alasannya ke vendor.
   - **Setujui:** Sistem mengubah status menjadi `Disetujui`, **membuat akun vendor otomatis** (`username` unik digenerate sistem + `password sementara`), menetapkan status akun `Menunggu Aktivasi`, mencatat audit trail, dan mengirim email berisi `username` & `password sementara` / link aktivasi (sekali pakai, masa berlaku **1 minggu** parameter). Vendor login dan wajib mengatur password baru mengikuti validasi `FR-01` agar akun berstatus `Aktif`.

#### 4.2.3 Perbaikan Data (Revisi) oleh Vendor via Email
1. Vendor membuka **link khusus revisi** dari email (validasi masa berlaku 1 minggu).
2. Vendor login menggunakan **username & password sementara** dari email tersebut.
3. Sistem membuka form registrasi terisi data sebelumnya **serta menandai/highlight bagian yang perlu direvisi sesuai catatan Tim E-Proc**; field `Email` dikunci (*read-only*).
4. Vendor memperbaiki data/dokumen dan klik `Submit Ulang`.
5. Validasi sama seperti pendaftaran awal (cek duplikasi mengecualikan registrasi milik vendor itu sendiri).
6. Bila valid: simpan perubahan, kembalikan status menjadi `Menunggu Verifikasi`, nonaktifkan kredensial revisi sementara, catat riwayat & audit trail, kirim notifikasi ke Tim E-Proc, dan tampilkan konfirmasi ke vendor.

#### 4.2.4 Acceptance Criteria (FR-02)
- [ ] Duplikasi NIB/NPWP/Email ditolak kecuali untuk registrasi terdahulu yang berstatus `Ditolak`.
- [ ] Tidak tersedia halaman publik Cek Status Registrasi; seluruh pemberitahuan status, alasan penolakan, dan link revisi dikirim melalui email terdaftar.
- [ ] Keputusan `Minta Revisi` dan `Tolak` wajib disertai form penjelasan dari Tim E-Proc.
- [ ] Link & kredensial sementara (revisi maupun aktivasi) otomatis kadaluarsa setelah melewati parameter durasi (default 7 hari).

---

### FR-03: Manajemen Master Data, User, RBAC, Approval Matrix & Parameter Sistem (`Super Admin`)
**Acuan:** Role tambahan `Super Admin` & kebutuhan konfigurasi modul FSD

#### 4.3.1 Fitur Utama
1. **Master Struktur Organisasi:** CRUD Master `Unit`, `Sub-Unit`, dan `Sub-Sub Unit` (menjadi referensi validasi pemetaan Cost Center dan PR).
2. **Manajemen User Internal & Role (RBAC):**
   - Tambah, edit, dan nonaktifkan akun user internal (tanpa hard delete).
   - Penetapan role (`Super Admin`, `Tim Finance`, `Finance Head`, `Requestor`, `Approver`, `Tim E-Proc`, `Penyusun HPS (QS)`), penempatan organisasi (`Unit / Sub-Unit / Sub-Sub Unit`), level jabatan, dan hak akses Cost Center.
   - Fitur *Unlock Akun Terkunci* dan *Reset Password*.
3. **Konfigurasi Approval Matrix (Fase 1):**
   - **Dynamic Approval Matrix (PR):** Aturan jenjang approver (`Approver 1`, `Approver 2`, `Approver 3`, dst.) berdasarkan **hierarki jabatan/unit** dan **threshold nominal PR**.
   - **Fixed Approval Matrix (HPS):** Aturan jenjang approver tetap untuk persetujuan HPS (tidak bergantung nilai HPS).
4. **Konfigurasi Parameter Sistem:**
   - Batas percobaan gagal login (*lockout*).
   - Masa berlaku link & kredensial sementara aktivasi/revisi vendor (default `7 hari`).
   - Masa berlaku link Lupa Password (default `24 jam`).
   - Format & batas ukuran maksimum file upload (**maksimal `5 MB` per file** untuk dokumen legalitas, analisa harga pasar, import budgeting, dan lampiran PR).
   - Konfigurasi SMTP Email server.

#### 4.3.2 Acceptance Criteria (FR-03)
- [ ] Perubahan Approval Matrix hanya berdampak pada PR/HPS yang disubmit setelah perubahan disimpan (transaksi berjalan tetap menggunakan *snapshot* matrix saat submit).
- [ ] Setiap perubahan user, role, matrix, dan parameter tercatat pada Audit Trail Global.

---

### FR-04: Repository Budgeting
**Acuan:** FSD `REPOSITORY BUDGETING` (Bagian A–E) + **Keputusan Final** (Mapping `Unit / Sub-Unit / Sub-Sub Unit`; Budget langsung di-hold saat Pengajuan Budget; Edit Cost Center melalui approval Finance Head)

#### 4.4.1 Master Cost Center — Import CSV/Excel & Form (`Tim Finance`, Approval `Finance Head`)
1. Tim Finance membuka `Repository Budgeting` -> sistem menampilkan daftar Master Cost Center dalam tampilan **Folder-Tree Accordion** (`Unit -> Sub-unit -> Sub sub-unit`, kode otomatis oleh sistem). Cost Center berstatus `Rejected` tidak ditampilkan di daftar (hanya tersimpan di Audit Trail).
2. Penambahan Cost Center dapat dilakukan via `Import Cost Center` (CSV/Excel, kolom `unit`, `sub_unit`, `sub_sub_unit`) maupun `Tambah Cost Center` via Form; 1 kali submit = 1 batch approval `Finance Head`.
3. Validasi per baris untuk import (menampilkan preview sebelum submit); setelah disetujui Finance Head, Cost Center berstatus `Aktif`.

#### 4.4.2 Master Cost Center — Edit (`Tim Finance`, Approval `Finance Head`)
1. Tim Finance klik `Edit` pada Cost Center `Aktif` -> tampilkan form (`Kode CC` & `Level Induk` read-only, `Nama`, `Status Aktif`, opsional penambahan turunan, `Catatan Perubahan`).
2. Pengajuan edit masuk sebagai batch berstatus `Menunggu Approval` ke `Finance Head` di `List Approval`.
3. `Finance Head` mereview di `List Approval`:
   - **Approve:** Terapkan perubahan ke Master Cost Center, catat audit trail, kirim notifikasi ke Tim Finance.
   - **Reject:** Wajib isi alasan reject -> status `Rejected` (data master tidak berubah), catat audit trail, kirim notifikasi ke Tim Finance.

#### 4.4.3 Import Data Anggaran Terpusat (`Tim Finance`, Approval `Finance Head`)
1. Tab `Monitoring Saldo Anggaran` dihilangkan; tombol **`Import Data Anggaran`** berada di bagian atas sejajar strip tab di **ujung kanan** untuk melakukan **1x import anggaran merangkap seluruh unit / Cost Center Aktif** (tanpa kolom `Aksi` per baris pada tabel daftar Cost Center; Cost Center `Rejected` tidak ditampilkan).
2. Klik `Import Data Anggaran` -> sistem menampilkan modal import & link unduh template Excel (`.xlsx`) / CSV (`.csv`).
3. **Auto-Generated Template (5 Kolom):** `Kode CC`, `Nama Unit`, `Tipe Anggaran`, `Nama Anggaran`, `Nominal`. Sistem otomatis mengisi `Kode CC` dan `Nama Unit` untuk seluruh Cost Center berstatus `Aktif`. Tim Finance mengisi `Tipe Anggaran` (`Capex` / `Opex`), `Nama Anggaran` (nama pos, contoh: `Mobil`), dan `Nominal` (contoh: `1000000`), serta **dapat menambah baris baru** untuk unit/CC yang sama.
4. Validasi saat `Upload`: format & ukuran (maks. 5 MB), kolom wajib lengkap, `Kode CC` terdaftar & `Aktif`, `Tipe Anggaran` wajib `Capex` atau `Opex`, `Anggaran` terisi, dan `Nominal` numerik `> 0`. Baris pre-generated yang tidak diisi anggarannya otomatis dilewati.
5. Bila tidak valid: tampilkan laporan error per baris (file tidak diproses).
6. Bila valid: tampilkan preview data import (5 kolom, belum aktif). Tim Finance mereview dan klik `Submit untuk Approval` -> status `Menunggu Approval`, kirim notifikasi In-App & email ke `Finance Head`.
7. `Finance Head` mereview di `List Approval`:
   - **Approve:** Sistem mengagregasi nominal multi-baris per `(Cost Center, Tipe Anggaran)` dan mengaktifkan alokasi ke `Repository Budgeting`, catat history & audit trail, kirim notifikasi ke Tim Finance.
   - **Reject:** Wajib isi alasan reject -> status `Rejected`, data tidak diaktifkan, catat audit trail, kirim notifikasi ke Tim Finance.

#### 4.4.4 Pengajuan Penggunaan Budget & Budget Hold (`User Requestor`, Tanpa Approval)
1. Requestor membuka `Repository Budgeting` → sistem menampilkan ringkasan budget divisi: `Anggaran Tahunan`, `Alokasi`, `Realisasi`, `Budget Hold`, **`Sisa Anggaran`**, dan histori penggunaan.
   $$\text{Sisa Anggaran} = \text{Alokasi Anggaran} - \text{Realisasi} - \text{Total Budget Hold Aktif}$$
2. Klik `Ajukan Penggunaan Budget` → tampilkan form (Cost Center sesuai hak akses user).
3. Pilih **Jenis Anggaran** (`CapEx` / `OpEx`), lalu isi rencana belanja: `Judul`, `Estimasi Nominal`, dan `Periode Rencana (Kuartal + Tahun)`, lalu klik `Submit`.
4. **Validasi Real-Time (*atomic row-level lock*):** cek `Estimasi Nominal ≤ Sisa Anggaran`.
   - Jika melebihi: **HARD BLOCK** — tampilkan pesan nominal melebihi Sisa Anggaran, pengajuan tidak disimpan.
   - Jika mencukupi: simpan pengajuan, **langsung terapkan Budget Hold** (status `Dalam Pengajuan Budget`), tahan nominal pada Sisa Anggaran, catat history & audit trail, dan kirim notifikasi ke Requestor.

#### 4.4.5 Pembatalan Pengajuan Budget & Release Budget Hold (`User Requestor`, Tanpa Approval)
1. Requestor membuka daftar pengajuan budget, memilih pengajuan berstatus `Dalam Pengajuan Budget` (belum disetujui di PR), dan klik `Batalkan Pengajuan`.
2. Wajib mengisi `Alasan Pembatalan` & klik `Konfirmasi`.
3. Sistem **melepas Budget Hold** (nominal kembali ke `Sisa Anggaran`), ubah status `Dibatalkan`, simpan alasan pembatalan, catat history & audit trail, dan kirim notifikasi ke Requestor.

#### 4.4.6 Acceptance Criteria (FR-04)
- [ ] Daftar, Import, dan Edit Master Cost Center konsisten memakai `Kode, Nama, Mapping Unit / Sub-Unit / Sub-Sub Unit, Status`.
- [ ] Import Cost Center & Import Anggaran selalu menampilkan laporan error per baris bila gagal dan preview sebelum simpan/submit.
- [ ] Data anggaran hasil import baru aktif setelah disetujui Finance Head.
- [ ] Pengajuan budget melebihi Sisa Anggaran terkena *Hard Block*; pembatalan pengajuan langsung mengembalikan saldo.

---

### FR-05: Repository Katalog
**Acuan:** FSD `REPOSITORY KATALOG` (Bagian A, B, C)

#### 4.5.1 Daftar, Pencarian, Detail & Aktif/Nonaktif Item (`Tim E-Proc`, Tanpa Approval)
1. **Daftar Item:** Menampilkan `Kode`, `Nama`, `Jenis (Barang/Jasa)`, `Kategori`, `UoM`, `Harga Satuan Aktif`, `Versi Harga`, `Status (Aktif/Nonaktif)`, dan tombol `Tambah Item`. **Tidak ada fungsi hapus**; item hanya dapat dinonaktifkan.
2. **Pencarian & Filter:** Cari berdasarkan kode/nama dan filter berdasarkan jenis, kategori, serta status dengan paginasi (pesan `"Item tidak ditemukan"` jika nihil).
3. **Detail Item:** Menampilkan data item, komponen biaya (`Material`, `Jasa`, `Margin`, `Pajak`), lampiran analisa harga pasar versi berlaku, riwayat perubahan harga item (`Versi`, `Harga Lama`, `Harga Baru`, `Selisih %`, `Tanggal`, `Alasan`, `User`, `Lampiran`), serta tombol `Ubah Harga` dan `Aktifkan / Nonaktifkan`.
4. **Ubah Status (Aktif/Nonaktif):**
   - Form konfirmasi menampilkan data item (*read-only*), status saat ini, status tujuan, **Alasan Perubahan (wajib)**, dan peringatan dampak (*item Nonaktif tidak muncul di pencarian PR & HPS baru; PR/HPS lama tidak berubah; Template HPS yang memuat item Nonaktif akan ditandai*).
   - Validasi alasan wajib & status tujuan berbeda → ubah status, catat riwayat status & audit trail (`User ID`, `ISO-8601`, `IP Address`).

#### 4.5.2 Tambah Item Baru (`Tim E-Proc`, Tanpa Approval)
1. Form input: `Kode Item (unik)`, `Nama`, `Jenis (Barang/Jasa)`, `Kategori`, `UoM`, `Spesifikasi`, `Komponen Biaya (Material, Jasa, Margin, Pajak)`, dan `Lampiran Analisa Harga Pasar (PDF/Excel/Gambar — wajib)`.
2. `Harga Satuan` dihitung otomatis dari komponen biaya (`Material + Jasa + Margin + Pajak`).
3. Validasi: field wajib terisi, kode item unik, **tidak ada duplikat kombinasi `Nama + Spesifikasi`**, komponen biaya `≥ 0`, `Harga Satuan > 0`, lampiran wajib sesuai format & ukuran.
4. Bila valid: simpan berstatus `Aktif`, catat harga awal sebagai **Versi Harga 1**, catat audit trail, dan item langsung dapat dipilih di PR & HPS.

#### 4.5.3 Ubah Harga Item (`Tim E-Proc`, Tanpa Approval — Immutable Versioning)
1. Tersedia pada detail item berstatus `Aktif` → form menampilkan data item (*read-only*), harga & komponen biaya berlaku, input komponen biaya baru, `Alasan Perubahan (wajib)`, dan `Lampiran Analisa Harga Pasar Baru (wajib)`.
2. Validasi: item `Aktif`, komponen biaya `≥ 0`, `Harga Baru > 0` dan **berbeda dari harga berlaku**, alasan & lampiran wajib terisi.
3. Bila valid: simpan sebagai **versi harga baru (`v+1`)** yang langsung berlaku; versi sebelumnya tetap tersimpan secara **immutable** (tidak dapat diubah/dihapus). Catat riwayat lengkap dengan **selisih (%)**, alasan, lampiran, user, `ISO-8601`, dan `IP Address`.
4. **Aturan Snapshot:** PR/HPS lama tetap memakai versi harga snapshot saat dibuat; `Template HPS` menarik harga katalog terkini saat digunakan.

#### 4.5.4 Acceptance Criteria (FR-05)
- [ ] Tidak tersedia aksi hapus item katalog; hanya nonaktif/aktif dengan alasan wajib.
- [ ] Setiap perubahan harga menciptakan versi baru tanpa menimpa riwayat harga lama serta menghitung selisih (%) otomatis.
- [ ] PR/HPS yang sudah dibuat tidak terpengaruh oleh perubahan harga atau penonaktifan item di kemudian hari.

---

### FR-06: Purchase Requisition (PR) & User Requirement (UR)
**Acuan:** FSD `PURCHASE REQUISITION` (Bagian PR-1 s/d PR-4) + **Keputusan Final Urutan Review mengikuti Global Flow** (`Submit PR → Approval Internal Rancangan PR → Review Tim E-Proc → Dynamic Approval Matrix Berjenjang`) & **Budget Hold aktif sejak Pengajuan Budget**

#### 4.6.1 Penyusunan User Requirement & Form PR (`User Requestor`)
1. Menu `Purchase Requisition` menampilkan daftar PR milik Requestor (`No. PR`, `Judul`, `Tipe CapEx/OpEx`, `Estimasi Nilai`, `Status`), filter status, dan tombol `Buat PR`.
2. Klik `Buat PR` → pilih **1 Rencana Belanja** berstatus `Dalam Pengajuan Budget` milik divisi Requestor (**`1 Rencana Belanja = 1 PR`**).
3. **Step 1 — User Requirement (UR):** Tampilkan ringkasan Rencana Belanja (*read-only*: Cost Center, nominal, sisa anggaran); isi `Spesifikasi`, `Volume`, `Jadwal Kebutuhan`, `Justifikasi Bisnis`, pilih item dari `Repository Katalog` (opsional, hanya item aktif) dan/atau item non-katalog. Klik `Lanjut ke Form PR`.
4. **Step 2 — Form PR:** Simpan isian UR sementara; isi `Unit / Sub-Unit / Sub-Sub Unit` (via pop-up), `Cost Center` (*read-only* mengikuti Rencana Belanja), `Judul PR`, `Estimasi Nilai`, dan `Lampiran` (draft KAK & justifikasi wajib saat submit, lampiran pendukung opsional). UR & PR masih dapat diedit bergantian.
5. Pilihan aksi:
   - **Simpan Draft:** Simpan UR & PR berstatus `Draft`; cek budget real-time — bila melebihi nominal rencana belanja/sisa anggaran, tampilkan **peringatan saja** (draft tetap tersimpan).
   - **Submit UR & PR:** Validasi otomatis: field wajib terisi, format & ukuran lampiran sesuai, dokumen wajib (KAK, justifikasi) lengkap, `Estimasi Nilai > 0`, dan **Hard Block Budget** (`Estimasi Nilai PR ≤ Nominal Rencana Belanja / Budget Hold`). Bila valid: generate `No. PR` (re-submit: `No. PR` tetap, versi revisi naik), tandai Rencana Belanja `Terpakai`, simpan UR & PR sebagai satu paket, tentukan Approver Internal dari Cost Center & hierarki, ubah status menjadi `Menunggu Approval Internal`, dan catat audit trail.

#### 4.6.2 Tahap 1 — Approval Internal Rancangan PR (`User Approver` Internal)
1. Approver Internal membuka rancangan PR di `List Approval` (review Rencana Budget, PR, UR, dan lampiran).
2. Keputusan:
   - **Setujui:** Catat approval internal ke audit trail, ubah status PR menjadi `Menunggu Review E-Proc`, kirim notifikasi ke Tim E-Proc.
   - **Minta Revisi:** Wajib isi catatan → status PR menjadi `Perlu Revisi` (Rencana Belanja tetap terpakai), kirim notifikasi ke Requestor.
   - **Tolak (Reject):** Wajib isi alasan → status PR menjadi `Rejected`, **otomatis lepas Budget Hold** (nominal kembali ke Sisa Anggaran), kirim notifikasi ke Requestor (`END`).

#### 4.6.3 Tahap 2 — Review Paket UR & PR oleh Tim E-Proc (`Tim E-Proc`, 1x Review)
1. Tim E-Proc mereview 1x: kelengkapan PR & lampiran, kesesuaian regulasi, spesifikasi netral, volume, kelayakan jadwal, draft KAK, serta mengisi catatan.
2. Keputusan:
   - **Minta Revisi:** Wajib isi catatan → status PR menjadi `Perlu Revisi`, notifikasi ke Requestor.
   - **Sesuai:** Tim E-Proc **menentukan jenis pengadaan (`Terbuka` atau `Tertutup`)**. Sistem menyimpan hasil review & metode, ubah status menjadi `Menunggu Approval Matrix`, catat audit trail, dan jalankan **Routing Approval Dinamis**.

#### 4.6.4 Tahap 3 — Routing Approval Dinamis & Approval PR Berjenjang (`Approver 1–3+`)
1. Sistem mengklasifikasikan jenjang approver berdasarkan **Dynamic Approval Matrix** (hierarki jabatan RBAC & threshold nominal PR) dan **otomatis melewati (*skip*) approver yang sudah menyetujui pada Approval Internal**.
2. Setiap level approver (`Approver 1` → `Approver 2` → `Approver 3` opsional looping) mereview paket UR & PR beserta catatan Tim E-Proc & approver sebelumnya:
   - **Setujui:** Catat audit trail level tersebut; bila ada level berikutnya teruskan notifikasi ke level selanjutnya.
   - **Minta Revisi:** Wajib catatan → status PR `Perlu Revisi`, notifikasi ke Requestor.
   - **Tolak (Reject):** Wajib alasan → status PR `Rejected`, **lepas Budget Hold**, notifikasi ke Requestor (`END`).
3. **Pada Approver Terakhir:** Sistem melakukan **cek ulang budget real-time**.
   - Jika tidak mencukupi: blokir approval akhir, tampilkan `"Sisa anggaran tidak mencukupi"`, kembalikan PR ke status `Perlu Revisi`.
   - Jika mencukupi: perbarui status Budget Hold menjadi **`PR Disetujui`**, ubah status PR menjadi **`Disetujui (Siap ke Tahap HPS)`**, munculkan otomatis pada Tab Pengadaan di `Repository HPS`, catat audit trail, dan kirim notifikasi ke Requestor & Tim E-Proc.

#### 4.6.5 Alur Revisi & Re-Submit PR
Requestor membuka PR berstatus `Perlu Revisi`, membaca catatan, memperbaiki UR & PR, lalu klik `Re-submit` (`No. PR` tetap, versi revisi naik, alur approval berjalan ulang agar konsisten).

#### 4.6.6 Acceptance Criteria (FR-06)
- [ ] Relasi `1 Rencana Belanja = 1 PR` tervalidasi ketat oleh sistem.
- [ ] Estimasi PR melebihi Budget Hold hanya memberi warning saat *Save Draft* dan terkena *Hard Block* saat *Submit*.
- [ ] Routing dinamis secara otomatis melewatkan approver yang sudah menyetujui pada tahap Approval Internal.
- [ ] Penolakan (Reject) di level mana pun selalu melepaskan Budget Hold.

---

### FR-07: Repository HPS
**Acuan:** FSD `REPOSITORY HPS` (Bagian B1–B4)

#### 4.7.1 Daftar Repository HPS & Penugasan Penyusun HPS (`Tim E-Proc`)
1. Menu `Repository HPS` menampilkan 2 tab:
   - **Tab Pengadaan:** Daftar PR disetujui yang belum/sedang disusun HPS (`No. PR`, `Nama Paket`, `Cost Center`, `Tipe CapEx/OpEx`, `Estimasi PR`, `Budget Hold`, `Status`).
   - **Tab Template HPS:** Daftar HPS terkunci sebelumnya sebagai referensi template.
2. Tim E-Proc memilih pengadaan yang belum memiliki HPS dan klik `Tugaskan Penyusun HPS`.
3. Form penugasan menampilkan ringkasan Pengadaan (*read-only*), pilihan `Penyusun HPS` (user aktif ber-role `QS/Tim Penyusun HPS`), `Due Date`, dan `Catatan Penugasan`.
4. Validasi saat klik `Tugaskan`: field wajib terisi, QS aktif & ber-role sesuai, `Due Date ≥ Hari Ini`, paket belum memiliki HPS aktif.
5. Bila valid: simpan penugasan, ubah status menjadi `Ditugaskan`, kirim notifikasi ke Penyusun HPS, dan catat audit trail (`User ID`, `ISO-8601`, `IP Address`).

#### 4.7.2 Penyusunan HPS (`Penyusun HPS / QS`)
1. QS membuka tugas dari daftar tugas → tampil form HPS berstatus `Draft` dengan header PR *read-only* (`No. PR`, `Cost Center`, `CapEx/OpEx`, `Estimasi PR`, `Budget Hold`) dan pilihan cara memulai:
   - **HPS Kosong:** Tabel item kosong.
   - **Template HPS:** Salin item dan kuantitas dari HPS terkunci sebelumnya; **harga ditarik ulang dari katalog terkini**; item katalog yang sudah `Nonaktif` ditandai dan **wajib dihapus sebelum submit**.
2. **Aturan Sumber Harga Ketat:** QS mencari & memilih item **hanya dari Repository Katalog berstatus Aktif**. **Tidak ada input item manual dan harga satuan tidak dapat diubah secara manual.** QS hanya mengisi/menyesuaikan kuantitas.
3. Sistem menarik **snapshot versi katalog**: harga satuan, komponen biaya (`material`, `jasa`, `margin`, `pajak`), dan lampiran analisa harga pasar (*read-only*). Sistem menghitung subtotal, `Total HPS`, dan menampilkan perbandingan real-time terhadap `Estimasi PR (Budget Hold)`.
4. Aksi:
   - **Simpan Draft:** Simpan tanpa blokir budget.
   - **Submit HPS:** Validasi wajib minimal 1 item, kuantitas `> 0`, seluruh item katalog masih `Aktif`, dan **`Total HPS ≤ Estimasi PR` (HARD BLOCK)**. Bila gagal: tampilkan error per baris (submit diblokir, draft tetap tersimpan). Bila valid: simpan sebagai versi baru, status `Menunggu Approval`, masukkan ke `List Approval`, kirim notifikasi, dan catat audit trail.

#### 4.7.3 Review & Approval HPS (`User Approver` — Jenjang Tetap)
1. Approver (jenjang approval **tetap**, tidak bergantung nilai HPS) membuka HPS di `List Approval`, mereview rincian item, harga & lampiran katalog (*read-only*), perbandingan Total HPS vs Budget Hold, serta riwayat versi.
2. Klik `Approve` atau `Reject` (**catatan wajib diisi bila Reject**) → validasi catatan, simpan keputusan, catat audit trail (`User ID`, `ISO-8601`, `IP Address`).
3. Percabangan keputusan:
   - **Reject:** Status berubah menjadi `Revisi`, simpan catatan reject, kirim notifikasi ke Penyusun HPS (QS). **Setelah submit ulang, approval HPS dimulai lagi dari jenjang pertama.**
   - **Approve & masih ada jenjang berikutnya:** Teruskan ke approver jenjang berikutnya, kirim notifikasi (status tetap `Menunggu Approval`).
   - **Approve pada jenjang terakhir:** Masuk tahap Pengesahan & Penguncian Otomatis.

#### 4.7.4 Pengesahan, Penguncian Permanen & Simpan sebagai Template (`System`)
1. Bubuhkan **System-Generated Approval Stamp** (`Nomor HPS Unik`, `Nama Approver`, `Timestamp ISO-8601`).
2. Ubah status menjadi **`Disetujui – Terkunci`** (**permanen *read-only*, tidak ada jalur revisi**), simpan versi final & riwayat perubahan, catat audit trail.
3. Simpan otomatis ke `Repository HPS` sebagai **`Template HPS`** referensi (menyalin item & kuantitas saja; **harga tidak disalin**).
4. Kirim notifikasi `"HPS Disetujui dan Terkunci"` ke Requestor, Penyusun HPS (QS), dan Tim E-Proc. *(Titik akhir Fase 1 — paket PR & HPS terkunci siap diserahkan ke Modul Pengadaan pada Fase 2).*

#### 4.7.5 Acceptance Criteria (FR-07)
- [ ] QS tidak dapat menambah item manual maupun mengubah harga satuan dari Repository Katalog.
- [ ] Submit HPS selalu terkena *Hard Block* jika `Total HPS > Estimasi PR` atau masih memuat item katalog Nonaktif.
- [ ] Reject HPS di jenjang mana pun mereset approval ke jenjang pertama setelah submit ulang.
- [ ] HPS berstatus `Disetujui – Terkunci` tidak dapat diubah oleh role apa pun dan otomatis masuk ke Tab Template HPS tanpa menyalin harga.

---

### FR-08: List Approval Terpusat, Dashboard, Notifikasi & Audit Trail Global

#### 4.8.1 List Approval Terpusat (Cakupan Fase 1)
Menyatukan seluruh antrean persetujuan Fase 1 dengan filter jenis dokumen, status (`Menunggu`, `Disetujui`, `Ditolak/Revisi`), dan urutan tanggal/due date:
1. **Edit Master Cost Center** (`Finance Head` — tampilan perbandingan *Before vs After*)
2. **Import Data Anggaran** (`Finance Head`)
3. **Approval Internal Rancangan PR** (`User Approver` Internal)
4. **Approval PR & UR Matrix Berjenjang** (`Approver 1–3+`)
5. **Review & Approval HPS** (`User Approver` HPS Jenjang Tetap)

#### 4.8.2 Dashboard per Role (Fase 1)
- **Requestor:** Ringkasan Sisa Anggaran divisi, daftar Budget Hold aktif, dan status PR berjalan.
- **Approver / Finance Head:** Jumlah pending approval per kategori & antrean tugas prioritas.
- **Tim Finance:** Ringkasan total anggaran vs realisasi vs budget hold per Cost Center & status batch import.
- **Tim E-Proc:** Antrean validasi registrasi vendor, PR menunggu review, dan paket PR disetujui yang belum ditugaskan penyusun HPS.
- **Penyusun HPS (QS):** Daftar tugas penyusunan HPS beserta *due date* dan status draft/revisi.
- **Super Admin:** Statistik user aktif, akun terkunci, dan pintasan Audit Trail Global.

#### 4.8.3 Notifikasi (In-App & SMTP Email) & Audit Trail Global (Immutable)
- **Notifikasi:** Kanal *in-app* + **SMTP Email** (*background queue* dengan mekanisme retry) untuk seluruh event Fase 1 (registrasi, revisi/aktivasi vendor, lupa password, approval budgeting, PR, penugasan & pengesahan HPS).
- **Audit Trail Global:** Bersifat *append-only* (tanpa ubah/hapus), mencatat `Event ID`, `Timestamp (ISO-8601)`, `User ID & Role`, `IP Address`, `Modul`, `Aksi`, `Entitas ID`, `Nilai Lama vs Nilai Baru`, dan `Catatan/Alasan`.

---

## 5. Siklus Hidup Status Entitas Utama (Fase 1)

| Entitas | Urutan Status Utama | Status Cabang / Terminal |
|---|---|---|
| **Registrasi Vendor** | `Menunggu Verifikasi` → `Disetujui` | `Perlu Revisi` (kembali ke `Menunggu Verifikasi`), `Ditolak` (Terminal) |
| **Akun Vendor** | `Menunggu Aktivasi` → `Aktif` | `Terkunci`, `Nonaktif` |
| **Budget Hold / Rencana Belanja** | `Dalam Pengajuan Budget` → `Terpakai (Di PR)` → `PR Disetujui` | `Dibatalkan` (Release Hold), `Dilepas (PR Rejected)` |
| **Purchase Requisition (PR)** | `Draft` → `Menunggu Approval Internal` → `Menunggu Review E-Proc` → `Menunggu Approval Matrix` → `Disetujui (Siap Tahap HPS)` | `Perlu Revisi` (re-submit versi naik), `Rejected` (Terminal + Release Hold) |
| **HPS** | `Belum Ditugaskan` → `Ditugaskan` → `Draft` → `Menunggu Approval` → `Disetujui – Terkunci` | `Revisi` (kembali ke QS; re-submit reset ke approval jenjang 1) |

---

## 6. Kebutuhan Non-Fungsional (NFR)

| Kategori | Spesifikasi Kebutuhan |
|---|---|
| **Keamanan** | - Hashing password kuat (`Argon2id` / `bcrypt`), proteksi OWASP Top 10 (CSRF, XSS, SQLi, IDOR ownership Cost Center/Vendor), HTTPS/TLS, dan *rate limiting* pada halaman Login & Lupa Password. |
| **Konkurensi Budget Hold** | - Validasi & pemotongan `Sisa Anggaran` wajib menggunakan transaksi atomik + *row-level locking* agar saldo anggaran tidak pernah negatif saat terjadi submit bersamaan. |
| **Auditabilitas** | - Seluruh timestamp disimpan dengan standar `ISO-8601`; tabel audit trail dan versi harga katalog bersifat *append-only* (*immutable*). |
| **Kinerja & Usability Desktop** | - Waktu muat halaman/tabel `< 2 detik`; optimal pada desktop `1280×720` – `1920×1080` (minimal `1024px`); isian form selalu dipertahankan saat validasi gagal (*no data loss on error*). |
| **File & SMTP Email** | - Validasi ekstensi, *MIME-type*, dan ukuran file (**maksimal `5 MB` per file**) di sisi server sesuai parameter; pengiriman email via SMTP menggunakan *background job queue* + retry otomatis. |

---

## 7. Kriteria Keberhasilan & Rencana Implementasi Bertahap

### 7.1 Kriteria Keberhasilan Fase 1
- **100% Pengajuan Budget, PR & HPS** tervalidasi real-time terhadap sisa anggaran (*zero budget overrun*).
- **100% Penyusunan HPS** bersumber dari *Repository Katalog* aktif dan memiliki *System-Generated Approval Stamp* permanen.
- **100% Proses Login, Verifikasi Vendor, Budgeting, Katalog, PR, dan HPS** tercatat lengkap di Audit Trail (`User ID`, `ISO-8601`, `IP Address`).

### 7.2 Roadmap Delivery
| Fase | Fokus & Deliverable |
|---|---|
| **Fase 1A — Foundation & Vendor** | `FR-01` Autentikasi/Password, `FR-03` Administrasi Sistem (Organisasi, User, RBAC, Approval Matrix, Parameter), Audit Trail & SMTP Queue, `FR-02` Registrasi & Verifikasi Vendor. |
| **Fase 1B — Repositories** | `FR-04` Repository Budgeting (Cost Center Import/Edit, Import Anggaran, Budget Hold & Pembatalan) dan `FR-05` Repository Katalog (Immutable Price Versioning & Status). |
| **Fase 1C — PR & HPS** | `FR-06` Purchase Requisition & User Requirement, `FR-07` Repository HPS (Penugasan QS, Penyusunan, Approval Stamp, Kunci Permanen, Template HPS), serta `FR-08` List Approval Terpusat & Dashboard. |
| **Fase 2 — Modul Pengadaan *(Menunggu FSD)*** | Seleksi Vendor/Prakualifikasi, Formulasi Teknis & Persiapan Dokumen, Undangan & Aanwijzing, Penawaran Terenkripsi, Evaluasi, Negosiasi, E-Auction, Usulan Pemenang, Masa Sanggah, Penetapan Awardee, dan Kaji Ulang/Pengadaan Ulang. |
| **Fase 3 — Pasca Awardee** | Kontrak/SPK, Purchase Order (PO), BAST, Invoicing/Payment, dan Evaluasi Kinerja Vendor. |
