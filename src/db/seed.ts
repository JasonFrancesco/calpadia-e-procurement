import argon2 from "argon2";
import { db, pool } from "./index";
import {
  organizationUnits,
  roles,
  systemParameters,
  userRoles,
  users,
} from "./schema";

const INITIAL_ROLES = [
  { code: "SUPER_ADMIN", name: "Super Admin", description: "Pengelola master organisasi, user, RBAC, matrix, parameter, dan audit trail." },
  { code: "FINANCE_TEAM", name: "Tim Finance", description: "Import & edit Master Cost Center serta import data anggaran tahunan." },
  { code: "FINANCE_HEAD", name: "Finance Head", description: "Approver perubahan Master Cost Center dan data anggaran tahunan." },
  { code: "REQUESTOR", name: "User (Requestor)", description: "Pengajuan budget hold serta penyusunan UR dan Purchase Requisition." },
  { code: "APPROVER", name: "User (Approver)", description: "Approval berjenjang PR Internal, PR Matrix, dan HPS." },
  { code: "EPROC_TEAM", name: "Tim E-Proc", description: "Verifikasi registrasi vendor, Repository Katalog, review PR, dan penugasan HPS." },
  { code: "HPS_QS", name: "Penyusun HPS (QS)", description: "Penyusunan dokumen HPS berbasis Repository Katalog aktif." },
  { code: "VENDOR", name: "Penyedia (Vendor)", description: "Akses Portal Vendor untuk profil dan legalitas." },
] as const;

const DEFAULT_SYSTEM_PARAMETERS = [
  { paramKey: "failed_login_limit", paramValue: "5", dataType: "INT", description: "Batas percobaan gagal login berturut-turut sebelum akun dikunci." },
  { paramKey: "forgot_password_hours", paramValue: "24", dataType: "INT", description: "Masa berlaku link lupa password dalam jam." },
  { paramKey: "vendor_temp_cred_days", paramValue: "7", dataType: "INT", description: "Masa berlaku link dan kredensial sementara aktivasi/revisi vendor (hari)." },
  { paramKey: "max_upload_mb", paramValue: "5", dataType: "INT", description: "Batas maksimal ukuran file lampiran dalam MB (maksimal 5 MB)." },
  { paramKey: "allowed_upload_extensions", paramValue: "pdf,xlsx,csv,jpg,png", dataType: "LIST", description: "Ekstensi file lampiran yang diizinkan." },
] as const;

async function main() {
  console.log("Menjalankan seed awal E-Procurement Calpadia...");

  for (const r of INITIAL_ROLES) {
    await db
      .insert(roles)
      .values(r)
      .onConflictDoNothing({ target: roles.code });
  }

  for (const param of DEFAULT_SYSTEM_PARAMETERS) {
    await db
      .insert(systemParameters)
      .values(param)
      .onConflictDoNothing({ target: systemParameters.paramKey });
  }

  const [rootUnit] = await db
    .insert(organizationUnits)
    .values({
      code: "UNIT-HQ",
      name: "Calpadia Head Office",
      levelType: "UNIT",
      isActive: true,
    })
    .onConflictDoNothing({ target: organizationUnits.code })
    .returning();

  const existingRoles = await db.select().from(roles);
  const superAdminRole = existingRoles.find((r) => r.code === "SUPER_ADMIN");

  if (superAdminRole) {
    const defaultPasswordHash = await argon2.hash("CalpadiaAdmin#2026", {
      type: argon2.argon2id,
    });

    const [adminUser] = await db
      .insert(users)
      .values({
        username: "superadmin",
        email: "superadmin@calpadia.local",
        passwordHash: defaultPasswordHash,
        fullName: "Super Admin Calpadia",
        accountType: "INTERNAL",
        orgUnitId: rootUnit?.id,
        jobLevel: "ADMIN",
        status: "ACTIVE",
      })
      .onConflictDoNothing({ target: users.username })
      .returning();

    if (adminUser) {
      await db
        .insert(userRoles)
        .values({ userId: adminUser.id, roleId: superAdminRole.id })
        .onConflictDoNothing();
    }
  }

  console.log("Seed selesai. Akun default: superadmin / CalpadiaAdmin#2026 (segera ganti saat produksi).");
}

main()
  .catch((err) => {
    console.error("Seed gagal:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
