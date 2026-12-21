# Product Requirements Document (PRD) - Versi 1.4
# Penyempurnaan Repository Budgeting (Import Anggaran Terpusat Multi-Unit) & Deployment Cloud

| Atribut | Keterangan |
|---|---|
| **Versi Dokumen** | **1.4** (Versi Aktif Terbaru) |
| **Tanggal** | 21 Desember 2026 |
| **Versi Sebelumnya** | [PRD_v1.3_PR_Katalog_HPS_FSD_Sync.md](./PRD_v1.3_PR_Katalog_HPS_FSD_Sync.md) |
| **Riwayat Lengkap** | [CHANGELOG.md](./CHANGELOG.md) |
| **Modul Terdampak** | `FR-04` Repository Budgeting, `FR-08` List Approval, Arsitektur Deployment |

---

## Ringkasan Perubahan dari v1.3 ke v1.4

### 1. Penghapusan Tab Monitoring Saldo Anggaran (`FR-04`)
- Tab `Monitoring Saldo Anggaran` pada menu **Repository Budgeting** dihilangkan karena tidak diperlukan bagi Tim Finance maupun Finance Head.
- Untuk role `Requestor`, tab pengajuan tetap tersedia dengan label ringkas **`Ajukan Budget`** guna melakukan pengajuan penggunaan anggaran (*Budget Hold*) yang menjadi prasyarat pembuatan PR.

### 2. Penanganan Cost Center Berstatus Rejected (`FR-04`)
- Cost Center yang **ditolak (`Rejected`)** oleh Finance Head tidak lagi ditampilkan pada **Daftar Master Cost Center** maupun pada tab **Import Data Anggaran** (tidak masuk kategori `Belum Aktif`, melainkan dikeluarkan/dibuang dari tampilan daftar operasional).
- Seluruh riwayat penolakan Cost Center tetap tersimpan secara permanen dan dapat ditelusuri melalui **Audit Trail Global**.

### 3. Penyederhanaan Form Edit Cost Center (`FR-04`)
- Teks dan blok preview *"CC Turunan yang Akan Ikut Berubah"* pada modal **Edit Cost Center** dihilangkan agar tampilan form edit lebih bersih dan ringkas.

### 4. Import Data Anggaran Terpusat 1x untuk Seluruh Unit (`FR-04` & `FR-08`)
- **Penghapusan Kolom Aksi per Baris:** Kolom `Aksi` pada tabel Cost Center di tab `Import Data Anggaran` dihilangkan. Tim Finance kini cukup melakukan **1x import anggaran** yang merangkap seluruh unit / Cost Center berstatus `Aktif`.
- **Posisi Tombol Import:** Tombol **`Import Data Anggaran`** dipindahkan ke bagian atas, sejajar dengan strip tab (`Master Cost Center` / `Import Data Anggaran`) di **ujung kanan**.
- **Format Template Excel (`.xlsx`) & CSV (`.csv`) Auto-Generated:**
  - Kolom resmi: `Kode CC`, `Nama Unit`, `Tipe Anggaran`, `Nama Anggaran`, `Nominal`.
  - Saat Tim Finance mengunduh template, sistem secara otomatis mengisi (**auto-generate**) kolom `Kode CC` dan `Nama Unit` untuk seluruh Cost Center berstatus `Aktif`, sedangkan kolom `Tipe Anggaran`, `Nama Anggaran`, dan `Nominal` dibiarkan kosong untuk diisi.
  - Contoh baris valid: `CC-01, IT, Capex, Mobil, 1000000`.
- **Validasi Upload & Dukungan Multi-Baris:**
  - Tim Finance dapat **menambah baris baru** untuk Cost Center yang sama (misal beberapa item CapEx/OpEx pada satu unit).
  - Baris template pre-generated yang tidak diisi anggarannya (`Tipe Anggaran`, `Anggaran`, dan `Nominal` kosong semua) otomatis dilewati sistem.
  - Validasi ketat per baris: `Kode CC` wajib terdaftar & `Aktif`, `Tipe Anggaran` wajib `Capex` atau `Opex` (*case-insensitive*), `Anggaran` (nama pos anggaran) wajib diisi, dan `Nominal` wajib angka numerik `> 0`.
  - Saat Finance Head menyetujui batch import di `List Approval`, sistem otomatis mengagregasi total nominal multi-baris per kombinasi `(Cost Center, Tipe Anggaran)` ke saldo alokasi tahunan.

### 5. Arsitektur Deployment Online (Vercel + Supabase PostgreSQL)
- Aplikasi mendukung mode persistensi ganda:
  - **Produksi (Vercel):** Terhubung ke **Supabase PostgreSQL** (via IPv4 Supavisor Pooler) untuk penyimpanan state transaksi (`eproc_app_state` JSONB) dan berkas lampiran (`eproc_stored_files` BYTEA, maks. 5 MB) secara persisten, dengan auto-deploy via GitHub.
  - **Pengembangan Lokal:** Otomatis fallback ke penyimpanan lokal bila `DATABASE_URL` tidak disetel.
