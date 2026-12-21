# Entity Relationship Diagram (ERD) & Spesifikasi Skema Database
# Sistem Web E-Procurement Internal — Fase 1 (Cakupan FSD)

---

## 1. Konvensi Desain Database

| Aspek | Standar |
|---|---|
| **Cakupan Skema** | Selaras dengan **PRD v1.1 (Fase 1 — 6 Modul FSD + Administrasi & List Approval)**. Skema sudah menyediakan titik ekstensi (*handoff*) yang rapi pada `purchase_requisitions` & `hps_documents` untuk Modul Pengadaan di Fase 2 tanpa mengubah tabel inti Fase 1. |
| **Target RDBMS** | PostgreSQL 16+ (kompatibel dengan RDBMS relasional standar lainnya) |
| **Primary Key** | `UUID` (`gen_random_uuid()`) untuk seluruh entitas bisnis utama |
| **Nominal / Mata Uang** | `NUMERIC(18,2)` (presisi eksak untuk seluruh nominal budget, katalog, PR, dan HPS) |
| **Timestamp** | `TIMESTAMPTZ` (disimpan UTC, diformat `ISO-8601` pada API & Audit Trail) |
| **Immutability & Soft-Disable** | Tidak ada `DELETE` pada tabel transaksional, user, cost center, katalog, PR, HPS, dan audit log. Perubahan harga katalog & revisi PR memakai tabel versi terpisah (*append-only*). |
| **Konkurensi Budget Hold** | Validasi & pengurangan `Sisa Anggaran` menggunakan transaksi atomik + `SELECT ... FOR UPDATE` pada baris `budget_allocations` agar saldo tidak pernah negatif. |

---

## 2. Diagram ERD per Domain (Fase 1)

### 2.1 Domain 1 — Organisasi (`Unit/Sub-Unit/Sub-Sub Unit`), Autentikasi, RBAC, Approval Engine & Audit Trail

```mermaid
erDiagram
    organization_units ||--o{ organization_units : "parent_id"
    organization_units ||--o{ users : "belongs_to"
    users ||--o{ user_roles : "has"
    roles ||--o{ user_roles : "assigned_to"
    roles ||--o{ role_permissions : "grants"
    permissions ||--o{ role_permissions : "mapped_in"
    users ||--o{ password_tokens : "requests"
    users ||--o{ notifications : "receives"
    users ||--o{ audit_logs : "performs"
    approval_matrix_rules ||--o{ approval_matrix_levels : "defines"
    approval_instances ||--o{ approval_steps : "contains"
    users ||--o{ approval_steps : "approves"

    organization_units {
        uuid id PK
        uuid parent_id FK
        varchar code UK
        varchar name
        varchar level_type "UNIT|SUB_UNIT|SUB_SUB_UNIT"
        boolean is_active
        timestamptz created_at
    }

    users {
        uuid id PK
        varchar username UK
        varchar email UK
        varchar password_hash
        varchar full_name
        varchar account_type "INTERNAL|VENDOR"
        uuid org_unit_id FK
        varchar job_level
        varchar status "PENDING_ACTIVATION|ACTIVE|LOCKED|INACTIVE"
        int failed_login_count
        timestamptz locked_at
        timestamptz last_login_at
        timestamptz created_at
    }

    roles {
        uuid id PK
        varchar code UK
        varchar name
        varchar description
    }

    permissions {
        uuid id PK
        varchar code UK
        varchar module
        varchar action
    }

    user_roles {
        uuid user_id PK,FK
        uuid role_id PK,FK
    }

    role_permissions {
        uuid role_id PK,FK
        uuid permission_id PK,FK
    }

    password_tokens {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        varchar purpose "FORGOT_PASSWORD|VENDOR_ACTIVATION"
        timestamptz expires_at
        timestamptz used_at
        timestamptz created_at
    }

    approval_matrix_rules {
        uuid id PK
        varchar entity_type "PR_MATRIX|HPS"
        varchar matrix_mode "DYNAMIC|FIXED"
        uuid org_unit_id FK
        numeric min_amount
        numeric max_amount
        boolean is_active
    }

    approval_matrix_levels {
        uuid id PK
        uuid rule_id FK
        int level_order
        varchar approver_role_code
        varchar required_job_level
        uuid specific_user_id FK
    }

    approval_instances {
        uuid id PK
        varchar entity_type "COST_CENTER_EDIT|BUDGET_IMPORT|PR_INTERNAL|PR_MATRIX|HPS"
        uuid entity_id
        int entity_version
        varchar status "PENDING|APPROVED|REVISION|REJECTED"
        jsonb matrix_snapshot
        timestamptz created_at
        timestamptz completed_at
    }

    approval_steps {
        uuid id PK
        uuid instance_id FK
        int level_order
        uuid approver_user_id FK
        boolean is_skipped_duplicate
        varchar decision "PENDING|APPROVED|REVISION|REJECTED|SKIPPED"
        text notes
        inet ip_address
        timestamptz decided_at
    }

    system_parameters {
        varchar param_key PK
        varchar param_value
        varchar data_type
        varchar description
        uuid updated_by FK
        timestamptz updated_at
    }

    notifications {
        uuid id PK
        uuid user_id FK
        varchar channel "IN_APP|EMAIL"
        varchar title
        text body
        varchar reference_type
        uuid reference_id
        boolean is_read
        varchar email_status "QUEUED|SENT|FAILED"
        int retry_count
        timestamptz created_at
    }

    audit_logs {
        uuid id PK
        timestamptz event_timestamp "ISO-8601"
        uuid actor_user_id FK
        varchar actor_role
        inet ip_address
        varchar module
        varchar action
        varchar entity_type
        uuid entity_id
        jsonb old_values
        jsonb new_values
        text notes
    }
```

---

### 2.2 Domain 2 — Registrasi, Verifikasi, Revisi via Email & Profil Vendor (`FR-02`)

```mermaid
erDiagram
    vendor_registrations ||--o{ vendor_registration_documents : "has_files"
    vendor_registrations ||--o{ vendor_registration_reviews : "reviewed_in"
    vendor_registrations ||--o{ vendor_revision_credentials : "issues_temp_link"
    vendor_registrations |o--o| vendors : "approved_into"
    vendors ||--|| users : "linked_account"
    vendors ||--o{ vendor_documents : "stores_legal_docs"
    vendors ||--o{ vendor_categories : "operates_in"

    vendor_registrations {
        uuid id PK
        varchar company_name
        varchar business_entity_type
        text address
        varchar city
        varchar province
        varchar phone
        varchar pic_name
        varchar pic_title
        varchar pic_phone
        varchar email
        varchar nib
        varchar npwp
        varchar deed_number
        date deed_date
        varchar status "WAITING_VERIFICATION|NEED_REVISION|APPROVED|REJECTED"
        int submission_count
        timestamptz created_at
        timestamptz updated_at
    }

    vendor_registration_documents {
        uuid id PK
        uuid registration_id FK
        varchar doc_type "NIB|NPWP|DEED|QUALIFICATION"
        varchar file_name
        varchar file_path
        varchar mime_type
        bigint file_size_bytes
        int revision_no
        timestamptz uploaded_at
    }

    vendor_registration_reviews {
        uuid id PK
        uuid registration_id FK
        uuid reviewer_user_id FK
        varchar decision "APPROVED|NEED_REVISION|REJECTED"
        jsonb highlighted_fields
        text notes
        timestamptz reviewed_at
    }

    vendor_revision_credentials {
        uuid id PK
        uuid registration_id FK
        varchar link_token_hash UK
        varchar temp_username UK
        varchar temp_password_hash
        timestamptz expires_at "default +7 days"
        timestamptz used_at
        timestamptz created_at
    }

    vendors {
        uuid id PK
        uuid registration_id FK,UK
        uuid user_id FK,UK
        varchar vendor_code UK
        varchar company_name
        varchar business_entity_type
        varchar email UK
        varchar nib UK
        varchar npwp UK
        varchar status "ACTIVE|SUSPENDED|BLACKLISTED"
        timestamptz created_at
    }

    vendor_documents {
        uuid id PK
        uuid vendor_id FK
        varchar doc_type
        varchar file_name
        varchar file_path
        date valid_until
        timestamptz uploaded_at
    }

    vendor_categories {
        uuid vendor_id PK,FK
        uuid category_id PK,FK
    }
```

---

### 2.3 Domain 3 — Repository Budgeting (`FR-04`) & Repository Katalog (`FR-05`)

```mermaid
erDiagram
    organization_units ||--o{ cost_centers : "unit_sub_subsub"
    cost_centers ||--o{ cost_center_change_requests : "edit_requests"
    cost_centers ||--o{ user_cost_center_access : "accessible_by"
    cost_centers ||--o{ budget_allocations : "allocated_yearly"
    budget_import_batches ||--o{ budget_import_items : "contains_rows"
    budget_allocations ||--o{ budget_plans : "holds_budget"
    budget_allocations ||--o{ budget_ledger_histories : "tracks_mutations"
    budget_plans ||--o{ budget_ledger_histories : "references"

    catalog_categories ||--o{ catalog_items : "groups"
    catalog_items ||--o{ catalog_price_versions : "immutable_prices"
    catalog_items ||--o{ catalog_status_histories : "active_inactive_log"

    cost_centers {
        uuid id PK
        varchar code UK
        varchar name
        uuid unit_id FK
        uuid sub_unit_id FK
        uuid sub_sub_unit_id FK
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    cost_center_change_requests {
        uuid id PK
        uuid cost_center_id FK
        varchar proposed_code
        varchar proposed_name
        uuid proposed_unit_id FK
        uuid proposed_sub_unit_id FK
        uuid proposed_sub_sub_unit_id FK
        boolean proposed_is_active
        varchar status "PENDING_APPROVAL|APPROVED|REJECTED"
        uuid requested_by FK
        uuid decided_by FK
        text decision_notes
        timestamptz created_at
        timestamptz decided_at
    }

    user_cost_center_access {
        uuid user_id PK,FK
        uuid cost_center_id PK,FK
    }

    budget_import_batches {
        uuid id PK
        int fiscal_year
        varchar file_name
        varchar file_path
        int total_rows
        varchar status "PREVIEW|PENDING_APPROVAL|APPROVED|REJECTED"
        uuid uploaded_by FK
        uuid approved_by FK
        text reject_reason
        timestamptz created_at
        timestamptz decided_at
    }

    budget_import_items {
        uuid id PK
        uuid batch_id FK
        uuid cost_center_id FK
        varchar budget_type "CAPEX|OPEX"
        numeric annual_budget
        numeric allocated_budget
    }

    budget_allocations {
        uuid id PK
        uuid cost_center_id FK
        int fiscal_year
        varchar budget_type "CAPEX|OPEX"
        numeric annual_amount
        numeric allocated_amount
        numeric realized_amount
        numeric held_amount
        timestamptz updated_at
    }

    budget_plans {
        uuid id PK
        varchar plan_code UK
        uuid budget_allocation_id FK
        uuid cost_center_id FK
        varchar budget_type "CAPEX|OPEX"
        varchar title
        numeric estimated_amount
        varchar planned_quarter "Q1|Q2|Q3|Q4"
        int planned_year
        varchar status "HOLD_BUDGET_SUBMITTED|USED_IN_PR|PR_APPROVED|CANCELLED|RELEASED"
        text cancel_reason
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    budget_ledger_histories {
        uuid id PK
        uuid budget_allocation_id FK
        uuid budget_plan_id FK
        varchar movement_type "ALLOCATE|HOLD|UPGRADE_HOLD|RELEASE_CANCEL|RELEASE_REJECT"
        numeric amount_delta
        numeric balance_after
        text notes
        uuid actor_user_id FK
        timestamptz created_at
    }

    catalog_categories {
        uuid id PK
        varchar code UK
        varchar name
        varchar item_kind "GOODS|SERVICE"
    }

    catalog_items {
        uuid id PK
        varchar item_code UK
        varchar name
        varchar item_kind "GOODS|SERVICE"
        uuid category_id FK
        varchar uom
        text specification
        int current_price_version
        uuid current_price_version_id FK
        boolean is_active
        timestamptz created_at
    }

    catalog_price_versions {
        uuid id PK
        uuid catalog_item_id FK
        int version_no
        numeric material_cost
        numeric service_cost
        numeric margin_cost
        numeric tax_cost
        numeric unit_price
        numeric previous_unit_price
        numeric diff_percentage
        text change_reason
        varchar market_analysis_file_path
        uuid created_by FK
        inet ip_address
        timestamptz created_at
    }

    catalog_status_histories {
        uuid id PK
        uuid catalog_item_id FK
        boolean old_is_active
        boolean new_is_active
        text reason
        uuid changed_by FK
        inet ip_address
        timestamptz changed_at
    }
```

---

### 2.4 Domain 4 — Purchase Requisition (`FR-06`) & Repository HPS (`FR-07`)

```mermaid
erDiagram
    budget_plans ||--o| purchase_requisitions : "1_plan_to_1_PR"
    purchase_requisitions ||--|| user_requirements : "has_UR"
    purchase_requisitions ||--o{ pr_items : "contains_items"
    purchase_requisitions ||--o{ pr_attachments : "has_files"
    purchase_requisitions ||--o{ pr_revisions : "version_history"
    catalog_price_versions |o--o{ pr_items : "optional_snapshot"

    purchase_requisitions ||--o| hps_documents : "1_approved_PR_to_1_HPS"
    hps_documents ||--o{ hps_items : "composed_of"
    hps_documents ||--o{ hps_versions : "revision_history"
    catalog_price_versions ||--o{ hps_items : "mandatory_snapshot"
    hps_documents |o--o| hps_templates : "saved_as_template_on_lock"
    hps_templates ||--o{ hps_template_items : "stores_item_qty_only"
    catalog_items ||--o{ hps_template_items : "references_item"

    purchase_requisitions {
        uuid id PK
        varchar pr_number UK
        uuid budget_plan_id FK,UK
        uuid cost_center_id FK
        uuid org_unit_id FK
        varchar title
        varchar budget_type "CAPEX|OPEX"
        numeric estimated_amount
        varchar procurement_method "OPEN|CLOSED"
        int current_version
        varchar status "DRAFT|WAIT_INTERNAL_APPR|WAIT_EPROC_REV|WAIT_MATRIX_APPR|NEED_REVISION|APPROVED|REJECTED"
        uuid internal_approved_by FK
        uuid eproc_reviewed_by FK
        text eproc_review_notes
        uuid created_by FK
        timestamptz submitted_at
        timestamptz approved_at
    }

    user_requirements {
        uuid id PK
        uuid pr_id FK,UK
        text specification
        varchar volume_description
        date need_start_date
        date need_end_date
        text business_justification
    }

    pr_items {
        uuid id PK
        uuid pr_id FK
        boolean is_catalog_item
        uuid catalog_item_id FK
        uuid catalog_price_version_id FK
        varchar item_name
        text item_specification
        varchar uom
        numeric quantity
        numeric snapshot_unit_price
    }

    pr_attachments {
        uuid id PK
        uuid pr_id FK
        varchar doc_type "KAK_DRAFT|JUSTIFICATION|SUPPORTING"
        varchar file_name
        varchar file_path
        int pr_version
        timestamptz uploaded_at
    }

    pr_revisions {
        uuid id PK
        uuid pr_id FK
        int version_no
        jsonb snapshot_payload
        text revision_notes
        uuid requested_by FK
        timestamptz created_at
    }

    hps_documents {
        uuid id PK
        uuid pr_id FK,UK
        varchar hps_number UK
        uuid assigned_qs_user_id FK
        uuid assigned_by_eproc_id FK
        date due_date
        text assignment_notes
        uuid source_template_id FK
        int current_version
        numeric total_hps_amount
        varchar status "ASSIGNED|DRAFT|WAIT_APPROVAL|REVISION|APPROVED_LOCKED"
        varchar stamp_approver_name
        timestamptz stamp_approved_at
        boolean is_permanently_locked
        timestamptz created_at
    }

    hps_items {
        uuid id PK
        uuid hps_id FK
        uuid catalog_item_id FK
        uuid catalog_price_version_id FK
        numeric quantity
        numeric snapshot_material_cost
        numeric snapshot_service_cost
        numeric snapshot_margin_cost
        numeric snapshot_tax_cost
        numeric snapshot_unit_price
        numeric subtotal_amount
        varchar snapshot_analysis_file_path
    }

    hps_versions {
        uuid id PK
        uuid hps_id FK
        int version_no
        numeric total_hps_amount
        jsonb items_snapshot_json
        text reject_notes
        uuid submitted_by FK
        timestamptz created_at
    }

    hps_templates {
        uuid id PK
        uuid source_hps_id FK,UK
        varchar template_name
        timestamptz created_at
    }

    hps_template_items {
        uuid id PK
        uuid template_id FK
        uuid catalog_item_id FK
        numeric default_quantity
    }
```

> **Catatan Ekstensi Fase 2 (Modul Pengadaan):** Saat FSD Pengadaan selesai, tabel baru `procurement_packages` cukup memiliki Foreign Key `pr_id UNIQUE` dan `hps_id UNIQUE` yang mengacu pada `purchase_requisitions` (`APPROVED`) dan `hps_documents` (`APPROVED_LOCKED`) tanpa perlu migrasi destruktif pada tabel Fase 1.

---

## 3. Kamus Constraint & Aturan Integritas Kritis Database (Fase 1)

| No | Tabel | Aturan / Constraint SQL | Tujuan Bisnis |
|---|---|---|---|
| 1 | `vendor_registrations` | **Partial Unique Index** pada `email`, `nib`, dan `npwp` dengan kondisi `WHERE status <> 'REJECTED'` | Mencegah duplikasi registrasi aktif namun mengizinkan vendor berstatus `REJECTED` mendaftar ulang (`FR-02`). |
| 2 | `cost_centers` | `UNIQUE(code)` + FK wajib ke `organization_units` (`unit_id`, `sub_unit_id`, `sub_sub_unit_id`) | Memastikan pemetaan `Unit / Sub-Unit / Sub-Sub Unit` valid dan terdaftar (`FR-04`). |
| 3 | `budget_allocations` | `UNIQUE(cost_center_id, fiscal_year, budget_type)` + `CHECK (allocated_amount - realized_amount - held_amount >= 0)` | Jaring pengaman level DB agar saldo `Sisa Anggaran` tidak pernah minus saat submit paralel (`FR-04`). |
| 4 | `catalog_items` | `UNIQUE(item_code)` + `UNIQUE(LOWER(name), LOWER(specification))` | Menegakkan keunikan kode item & mencegah duplikat kombinasi `Nama + Spesifikasi` (`FR-05`). |
| 5 | `catalog_price_versions` | `UNIQUE(catalog_item_id, version_no)` + Trigger DB menolak `UPDATE` & `DELETE` | Menjamin riwayat versi harga katalog bersifat **immutable** (`FR-05`). |
| 6 | `purchase_requisitions` | `UNIQUE(budget_plan_id)` | Menegakkan aturan **`1 Rencana Belanja = 1 PR`** secara ketat di level skema (`FR-06`). |
| 7 | `hps_documents` | `UNIQUE(pr_id)` + Trigger DB menolak `UPDATE`/`DELETE` jika `is_permanently_locked = TRUE` | Menjamin HPS `Disetujui – Terkunci` bersifat **permanen read-only** tanpa jalur revisi (`FR-07`). |
| 8 | `hps_items` | `catalog_price_version_id NOT NULL` + `CHECK (quantity > 0)` | Menjamin seluruh item HPS 100% berasal dari snapshot versi `Repository Katalog` aktif (`FR-07`). |
| 9 | `audit_logs` | Privilege DB role aplikasi hanya `INSERT` dan `SELECT` (tanpa `UPDATE`/`DELETE`) | Memastikan jejak audit (`User ID`, `ISO-8601`, `IP Address`) bersifat *append-only* (`FR-08`). |

---

## 4. Ringkasan Indeks Performa Utama (Fase 1)

- `idx_audit_logs_module_time`: `(module, event_timestamp DESC)` dan `(actor_user_id, event_timestamp DESC)`
- `idx_approval_steps_inbox`: `(approver_user_id, decision)` — mempercepat muat `List Approval Terpusat` (`SCR-25`)
- `idx_catalog_items_search`: `(is_active, item_kind, category_id)` + *GIN trigram index* pada `(item_code, name)` untuk pencarian cepat di PR & HPS Picker
- `idx_budget_plans_cc_status`: `(cost_center_id, status, planned_year)`
- `idx_pr_status_creator`: `(created_by, status, submitted_at DESC)`
- `idx_hps_status_qs`: `(status, assigned_qs_user_id, due_date)`
- `idx_notifications_unread`: `(user_id, is_read, created_at DESC)`
