# Spesifikasi Tech Stack & Arsitektur Teknis
# Sistem Web E-Procurement Internal (Standalone, Desktop-First)

---

## 1. Prinsip Pemilihan Tech Stack
Seluruh pilihan teknologi di bawah ini disusun berdasarkan riset dokumentasi terbaru melalui **Context7** dan disesuaikan langsung dengan karakteristik proyek pada [PRD_E_Procurement.md](file:///d:/BINUS%20SEMESTER%207/Calpadia%20Sistem%20Integrasi/E_Proc_New/docs/PRD_E_Procurement.md):
1. **Standalone Deployment:** Meminimalkan dependensi infrastruktur eksternal (cukup **Node.js + PostgreSQL**, tanpa wajib Redis, tanpa integrasi ERP/SSO).
2. **Integritas Data Finansial & Audit:** Mendukung transaksi atomik, *row-level locking* (`SELECT ... FOR UPDATE`) untuk *Budget Hold*, *partial unique index*, serta trigger *immutable* untuk riwayat harga katalog, HPS terkunci, dan audit trail.
3. **Desktop-First Data Heavy:** Optimal untuk form panjang, wizard multi-step, preview import Excel/CSV per baris, dan tabel data lebar dengan filter/paginasi.
4. **Siap Ekspansi Fase 2:** Mudah diperluas untuk enkripsi *sealed bid* dan *E-Auction real-time* (SSE/WebSocket) pada Modul Pengadaan di Fase 2.

---

## 2. Ringkasan Stack Utama (Context7-Verified)

| Lapisan | Teknologi Utama | Versi / Pola Terbaru (Context7) | Alasan Pemilihan |
|---|---|---|---|
| **Runtime & Bahasa** | **Node.js LTS + TypeScript** | Node.js `>= 20.9`, TypeScript `>= 5.1` | Type safety penuh dari skema database, validasi API, hingga form frontend. |
| **Full-Stack Web Framework** | **Next.js (App Router)** | `next@latest` + `react@latest` (React 19 built-in), **Turbopack**, `proxy.ts` | Satu codebase full-stack (SSR, Server Actions, Route Handlers) yang mudah di-deploy internal secara standalone (`next start` / Docker). |
| **Styling Engine** | **Tailwind CSS v4** | `tailwindcss` v4 + `@tailwindcss/postcss`, konfigurasi CSS-first (`@import "tailwindcss"`, `@theme`, `@theme inline` + OKLCH) | Token desain dikelola langsung lewat CSS variables (`:root` / `DESIGN.md`), ringan dan tanpa file `tailwind.config.js` legacy. |
| **UI Primitives** | **shadcn/ui (Base UI)** | `npx shadcn@latest init --preset base-nova` (Base UI default sejak Juli 2026; Radix opsional `-b radix`) | Kode komponen dimiliki penuh di repo (*copy-owned*), aksesibilitas keyboard (`Tab`/`Escape`/`ARIA`) kuat, dan 100% bebas dikustomisasi sesuai `DESIGN.md` & filter `antislop`. |
| **Data Table Enterprise** | **TanStack Table** | `@tanstack/react-table` (`useTable` + `createColumnHelper`, integrasi resmi shadcn/ui v4) | Standar industri untuk tabel filter, sorting, paginasi server-side, dan seleksi baris (Katalog, Budgeting, PR, HPS, List Approval, Audit Trail). |
| **Form & Validasi** | **React Hook Form + Zod v4** | `zod@latest` (`4.6+`) dengan API bawaan `z.file().max(5_242_880).mime([...])` | Skema validasi tunggal dipakai bersama di client & server; `z.file()` langsung menangani batas **maksimal 5 MB** dan *MIME-type* secara deklaratif. |
| **Database** | **PostgreSQL** | PostgreSQL 16+ | Kuat untuk `NUMERIC(18,2)`, `TIMESTAMPTZ` (ISO-8601), `JSONB`, *partial unique index*, trigger *immutable*, dan *row-level locking*. |
| **ORM & Migrasi** | **Drizzle ORM** *(Alternatif: Prisma ORM 8)* | `drizzle-orm` + `drizzle-kit` (PostgreSQL `db.transaction` dengan `isolationLevel`) | *SQL-first* sehingga *row-level locking* (`FOR UPDATE`), *partial index*, dan query agregasi anggaran sangat presisi tanpa overhead runtime. *(Lihat Bagian 3 untuk perbandingan dengan Prisma ORM 8).* |
| **Autentikasi & Sesi** | **Better Auth** | `better-auth` (`toNextJsHandler`, plugin `username()`, `nextCookies()`) + `argon2` | Mendukung login berbasis `username` + password, cookie sesi HTTP-only di Next.js App Router, dan mudah dipadukan dengan validasi Captcha, lockout, serta kredensial sementara vendor. |
| **Background Queue & Email** | **pg-boss v12 + Nodemailer** | `pg-boss` v12 (`createQueue`, `retryLimit`, `retryDelay`, `retryBackoff: true`, `deadLetter`) | Queue pengiriman SMTP email & retry berjalan langsung di atas PostgreSQL tanpa perlu server Redis terpisah. |
| **Excel / CSV Processing** | **ExcelJS** | `exceljs` | Pembuatan template import `.xlsx`/`.csv`, parsing + validasi error per baris (`SCR-12`, `SCR-14`), dan export Audit Trail (`SCR-26`). |
| **File Storage (Max 5 MB)** | **Local Volume / MinIO (S3-Compatible)** | `@aws-sdk/client-s3` atau adapter filesystem terisolasi | Menyimpan dokumen legalitas vendor, analisa harga pasar katalog, dan lampiran PR di luar `public/` dengan kontrol otorisasi per download. |
| **Testing & QA** | **Vitest + Playwright** | `vitest` + `@playwright/test` | Unit test aturan bisnis kritis (*Budget Hold*, *Hard Block*, *Approval Matrix*) dan E2E click-through desktop & keyboard accessibility. |

---

## 3. Catatan Arsitektur Kunci & Keputusan Teknis

### 3.1 Drizzle ORM vs Prisma ORM 8
Berdasarkan riset Context7, kedua ORM sudah sangat matang di ekosistem TypeScript modern:
- **Rekomendasi Utama: Drizzle ORM** karena skema PostgreSQL proyek ini banyak memakai fitur SQL spesifik (`SELECT ... FOR UPDATE` pada `budget_allocations`, *partial unique index* `WHERE status <> 'REJECTED'` pada `vendor_registrations`, trigger *immutable* untuk `catalog_price_versions` dan `hps_documents`). Drizzle memberi kontrol penuh atas SQL dan migrasi.
- **Alternatif Resmi: Prisma ORM 8** (API terbaru memakai `db.transaction(async (tx) => { tx.orm.public... })` dan `IsolationLevel.Serializable` / `RepeatableRead`, menggantikan `prisma.$transaction` di Prisma 7). Cocok dipilih jika tim pengembang lebih nyaman dengan workflow *contract-first* Prisma.

### 3.2 Implementasi Batas File Maksimal 5 MB (Zod v4)
Validasi ukuran dan tipe file di client maupun server menggunakan API bawaan `z.file()` di Zod v4 (`5 MB = 5 * 1024 * 1024` bytes):

```ts
import { z } from "zod";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB (sesuai parameter sistem)

export const documentUploadSchema = z
  .file()
  .min(1, "File tidak boleh kosong")
  .max(MAX_UPLOAD_BYTES, "Ukuran file maksimal 5 MB")
  .mime([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
  ]);
```

Selain pengecekan `MIME-type` header, server wajib memverifikasi *magic bytes* file sebelum menulis ke storage dan menyimpan nama file acak (`UUID`) untuk mencegah *path traversal*.

### 3.3 Route Guard dengan Next.js `proxy.ts`
Mengikuti pola terbaru Next.js App Router dari Context7, proteksi rute portal internal (`/dashboard`, `/budgeting`, `/katalog`, `/pr`, `/hps`, `/approvals`, `/admin`) dan portal vendor (`/vendor/*`) ditempatkan pada `src/proxy.ts` (menggantikan konvensi `middleware.ts` lama), sedangkan otorisasi RBAC detail & pengecekan kepemilikan Cost Center tetap ditegakkan di setiap Server Action / Route Handler.

### 3.4 Antrean SMTP Email Tanpa Redis (`pg-boss` v12)
Pengiriman email (konfirmasi registrasi, link revisi & kredensial sementara 1 minggu, aktivasi akun, lupa password, notifikasi approval) dimasukkan ke antrean PostgreSQL menggunakan `pg-boss` v12:
- Queue utama: `email-notification` dengan `retryLimit: 5`, `retryDelay: 60`, `retryBackoff: true`.
- *Dead Letter Queue*: `email-notification-dlq` agar Super Admin dapat memantau dan mengirim ulang email yang gagal permanen tanpa menghambat transaksi utama.

### 3.5 Struktur Direktori Proyek (Feature-Modular + Clean Layering)

```text
E_Proc_New/
├── DESIGN.md                              # Arah desain, palet Calpadia & aturan antislop
├── docs/                                  # PRD, Screen Spec, ERD, Tech Stack & aset logo
│   └── assets/calpadia-logo.png
├── public/
│   └── brand/
│       └── calpadia-logo.png              # Logo resmi Calpadia (dipakai di shell & login)
├── storage/
│   └── uploads/                           # File lampiran max 5 MB (DI LUAR public/, akses via API terotorisasi)
├── drizzle.config.ts                      # Konfigurasi Drizzle Kit (migrations & schema)
├── next.config.ts                         # Konfigurasi Next.js (batas body/upload, security headers)
├── postcss.config.mjs                     # Plugin @tailwindcss/postcss (Tailwind CSS v4)
├── components.json                        # Konfigurasi shadcn/ui (preset base-nova)
├── vitest.config.ts                       # Konfigurasi unit test aturan bisnis
├── playwright.config.ts                   # Konfigurasi E2E click-through & keyboard test
├── .env.example                           # Template env (DATABASE_URL, SMTP_*, AUTH_SECRET, STORAGE_DIR)
│
├── src/
│   ├── proxy.ts                           # Route guard Next.js terbaru (redirect Internal vs Vendor)
│   ├── styles/
│   │   └── globals.css                    # Tailwind CSS v4 (@import "tailwindcss", @theme inline Calpadia)
│   │
│   ├── app/                               # Next.js App Router (Halaman & API, mapping SCR-01..26)
│   │   ├── layout.tsx                     # Root layout (IBM Plex Sans/Mono, ThemeProvider Light/Dark)
│   │   ├── (auth)/                        # Layout autentikasi publik
│   │   │   ├── login/page.tsx             # SCR-01: Login + Captcha + Lockout
│   │   │   ├── forgot-password/page.tsx   # SCR-02: Lupa Password
│   │   │   └── reset-password/page.tsx    # SCR-03: Atur Password & Aktivasi Akun Vendor
│   │   │
│   │   ├── (vendor-public)/               # Layout registrasi & revisi vendor via email
│   │   │   ├── vendor-register/page.tsx   # SCR-04: Form Registrasi Vendor Publik
│   │   │   └── vendor-revision/[token]/page.tsx  # SCR-06: Login Kredensial Sementara + Revisi
│   │   │
│   │   ├── (vendor-portal)/               # Layout khusus Portal Vendor pasca-login
│   │   │   ├── layout.tsx                 # Vendor Navigation Shell (Profil & Notifikasi)
│   │   │   └── vendor/
│   │   │       ├── profile/page.tsx       # SCR-07: Profil & Legalitas Vendor
│   │   │       └── notifications/page.tsx # Riwayat Notifikasi Vendor
│   │   │
│   │   ├── (internal)/                    # Layout Portal Internal (Designed Navigation Shell)
│   │   │   ├── layout.tsx                 # Sidebar terkelompok per role + Topbar + Theme Toggle
│   │   │   ├── dashboard/page.tsx         # SCR-26: Decision-Driven Dashboard per Role
│   │   │   ├── notifications/page.tsx     # SCR-26: Pusat Notifikasi In-App
│   │   │   ├── approvals/
│   │   │   │   ├── page.tsx               # SCR-25: List Approval Terpusat (5 jenis Fase 1)
│   │   │   │   └── [id]/page.tsx          # SCR-25: Detail Review Split-Pane & Diff Before/After
│   │   │   ├── budgeting/
│   │   │   │   ├── page.tsx               # SCR-15: Monitoring Budget Divisi & Ajukan Budget Hold
│   │   │   │   ├── cost-centers/page.tsx  # SCR-12 & SCR-13: Master Cost Center (Import & Edit)
│   │   │   │   ├── imports/page.tsx       # SCR-14: Import Data Anggaran Tahunan
│   │   │   │   └── holds/page.tsx         # SCR-16: Daftar Budget Hold & Pembatalan
│   │   │   ├── catalog/
│   │   │   │   ├── page.tsx               # SCR-17: Daftar & Filter Item Katalog
│   │   │   │   ├── new/page.tsx           # SCR-18: Tambah Item Katalog Baru
│   │   │   │   └── [id]/page.tsx          # SCR-19: Detail Item, Ubah Harga & Aktif/Nonaktif
│   │   │   ├── pr/
│   │   │   │   ├── page.tsx               # SCR-20: Daftar PR & Pilih Rencana Belanja
│   │   │   │   ├── new/page.tsx           # SCR-21: Wizard UR & Form PR
│   │   │   │   └── [id]/
│   │   │   │       ├── page.tsx           # Detail / Edit / Revisi PR
│   │   │   │       └── review/page.tsx    # SCR-22: Review Paket UR & PR (Tim E-Proc)
│   │   │   ├── hps/
│   │   │   │   ├── page.tsx               # SCR-23: Tab Pengadaan & Tab Template HPS + Penugasan QS
│   │   │   │   └── [id]/page.tsx          # SCR-24: Form Penyusunan HPS / Tampilan Terkunci (Stamp)
│   │   │   ├── vendors/
│   │   │   │   ├── page.tsx               # SCR-07: Database Vendor Aktif
│   │   │   │   └── registrations/
│   │   │   │       ├── page.tsx           # SCR-05: Daftar Validasi Registrasi Vendor
│   │   │   │       └── [id]/page.tsx      # SCR-05: Detail & Keputusan Verifikasi Split-Pane
│   │   │   └── admin/                     # Khusus Super Admin (FR-03 & Audit Trail)
│   │   │       ├── organization/page.tsx  # SCR-08: Master Unit / Sub-Unit / Sub-Sub Unit
│   │   │       ├── users/page.tsx         # SCR-09: Manajemen User Internal & Role (RBAC)
│   │   │       ├── approval-matrix/page.tsx # SCR-10: PR Dynamic Matrix & HPS Fixed Matrix
│   │   │       ├── parameters/page.tsx    # SCR-11: Parameter Sistem (Lockout, 7 Hari, Max 5 MB, SMTP)
│   │   │       └── audit-logs/page.tsx    # SCR-26: Audit Trail Global & Export CSV/Excel
│   │   │
│   │   └── api/
│   │       ├── auth/[...all]/route.ts     # Better Auth handler (toNextJsHandler)
│   │       ├── captcha/route.ts           # Generate & verifikasi SVG Captcha
│   │       ├── files/upload/route.ts      # Validasi Zod z.file() <= 5 MB + magic bytes check
│   │       ├── files/[id]/route.ts        # Download file terotorisasi sesuai role/ownership
│   │       └── templates/[type]/route.ts  # Unduh template Excel/CSV (Cost Center & Anggaran)
│   │
│   ├── modules/                           # Logika bisnis per domain (service, actions, schemas, UI modul)
│   │   ├── auth/                          # Lockout policy, temp credentials, password rules
│   │   ├── vendor/                        # Duplikasi NIB/NPWP/Email (kec. REJECTED), link revisi 7 hari
│   │   ├── admin/                         # Master Organisasi, RBAC guard, Matrix & Parameter service
│   │   ├── budgeting/                     # Import Excel/CSV, Budget Hold (SELECT FOR UPDATE), Release Hold
│   │   ├── catalog/                       # Auto-calc komponen biaya, immutable price version, soft disable
│   │   ├── pr/                            # 1 Plan = 1 PR, Validasi Otomatis, Dynamic Routing skip duplicate
│   │   ├── hps/                           # Snapshot Katalog Aktif, Hard Block <= PR, Stamp & Lock, Template
│   │   └── approval/                      # Unified List Approval dispatcher & Diff Comparison helper
│   │   # (Fase 2 nanti cukup tambah folder: procurement/ tanpa mengubah modul Fase 1)
│   │
│   ├── components/                        # Komponen UI lintas modul (mematuhi DESIGN.md & antislop)
│   │   ├── ui/                            # shadcn/ui (Base UI) primitives (Button, Dialog, Input, Tabs, dll.)
│   │   ├── shell/                         # Sidebar terkelompok, Topbar, ThemeToggle, BrandLogo Calpadia
│   │   ├── data-table/                    # Reusable TanStack Table + Empty/Loading/Error states (R-27)
│   │   ├── forms/                         # CurrencyInput (IDR), FileUpload (max 5 MB), StatusBadge (4px)
│   │   └── feedback/                      # StickyComparisonBar (Budget/HPS), ApprovalStampBadge
│   │
│   ├── db/                                # Lapisan Database PostgreSQL & Drizzle ORM
│   │   ├── index.ts                       # Connection pool & Drizzle db client
│   │   ├── seed.ts                        # Seed awal: Roles, Permissions, Super Admin, Default Params (5 MB)
│   │   ├── schema/
│   │   │   ├── index.ts                   # Barrel export semua schema
│   │   │   ├── auth-org.ts                # Domain 1: organization_units, users, roles, matrix, audit_logs
│   │   │   ├── vendor.ts                  # Domain 2: vendor_registrations, reviews, temp_creds, vendors
│   │   │   ├── budgeting.ts               # Domain 3A: cost_centers, change_requests, allocations, plans
│   │   │   ├── catalog.ts                 # Domain 3B: catalog_categories, items, price_versions, status_log
│   │   │   └── pr-hps.ts                  # Domain 4: purchase_requisitions, UR, hps_documents, templates
│   │   └── migrations/                    # SQL migrations Drizzle + custom partial index & immutable trigger
│   │
│   ├── lib/                               # Utilitas & infrastruktur inti bersama
│   │   ├── auth.ts                        # Konfigurasi Better Auth (username, nextCookies, argon2)
│   │   ├── rbac.ts                        # Helper enforcePermission() & ownership Cost Center/Vendor
│   │   ├── audit.ts                       # Append-only writeAuditLog() (User ID, ISO-8601, IP, JSONB diff)
│   │   ├── queue.ts                       # pg-boss v12 client & queue definitions (retry + DLQ)
│   │   ├── mailer.ts                      # Nodemailer SMTP transport & email templates
│   │   ├── storage.ts                     # Adapter file storage terisolasi (local / S3 MinIO)
│   │   ├── excel.ts                       # Helper ExcelJS (parse, row-by-row error report, export)
│   │   └── format.ts                      # Formatter IDR, ISO-8601 WIB, selisih %
│   │
│   └── workers/
│       └── email-worker.ts                # Worker pg-boss untuk mengirim antrean email SMTP
│
└── tests/
    ├── unit/                              # Vitest: Budget Hold lock, PR matrix skip, HPS hard block
    └── e2e/                               # Playwright: click-through layar, Light/Dark mode, keyboard nav
```

---

## 4. Kesiapan untuk Fase 2 (Modul Pengadaan)
Tanpa mengganti tech stack Fase 1, arsitektur ini siap mendukung kebutuhan Fase 2 saat FSD Pengadaan tersedia:
- **Enkripsi Penawaran (*Sealed Bid*):** Node.js built-in `node:crypto` (`AES-256-GCM` envelope encryption) dengan kunci terproteksi hingga `NOW() >= open_*_at`.
- **E-Auction Real-Time:** Server-Sent Events (SSE) atau WebSocket server dengan jam server otoritatif dan PostgreSQL `LISTEN/NOTIFY`.
