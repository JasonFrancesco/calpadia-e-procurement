import crypto from "node:crypto";
import argon2 from "argon2";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";
import { passwordPolicySchema } from "@/app/api/auth/reset-password/route";

const roleEnum = z.enum([
  "SUPER_ADMIN",
  "FINANCE_TEAM",
  "FINANCE_HEAD",
  "REQUESTOR",
  "APPROVER",
  "EPROC_TEAM",
  "PROCUREMENT_OFFICER",
  "HPS_QS",
]);

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter.")
    .max(100)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username hanya boleh huruf, angka, titik, garis bawah, atau strip."),
  fullName: z.string().trim().min(2, "Nama lengkap wajib diisi.").max(150),
  email: z.string().trim().email("Format email kantor tidak valid."),
  password: passwordPolicySchema,
  roles: z.array(roleEnum).min(1, "Pilih minimal 1 role."),
  orgUnitId: z.string().min(1, "Unit organisasi wajib dipilih."),
  jobLevel: z.string().trim().min(1, "Level jabatan wajib diisi.").max(50),
});

const patchUserSchema = z.object({
  id: z.string().min(1),
  action: z.enum(["UNLOCK", "TOGGLE_STATUS", "UPDATE_ROLES", "UPDATE_PROFILE"]),
  roles: z.array(roleEnum).min(1).optional(),
  fullName: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().optional(),
  orgUnitId: z.string().nullable().optional(),
  jobLevel: z.string().trim().min(1).max(50).optional(),
  password: passwordPolicySchema.optional(),
});

const deleteUserSchema = z.object({
  id: z.string().min(1),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = createUserSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Periksa kembali data user baru.", fieldErrors: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore(async (data) => {
    if (data.users.some((u) => u.username.toLowerCase() === input.username.toLowerCase())) {
      return { status: 409 as const, body: { ok: false, error: "Username sudah digunakan." } };
    }
    if (data.users.some((u) => u.email.toLowerCase() === input.email.toLowerCase())) {
      return { status: 409 as const, body: { ok: false, error: "Email sudah terdaftar." } };
    }

    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const record = {
      id: crypto.randomUUID(),
      username: input.username,
      email: input.email.toLowerCase(),
      passwordHash,
      fullName: input.fullName,
      accountType: "INTERNAL" as const,
      roles: input.roles,
      orgUnitId: input.orgUnitId,
      jobLevel: input.jobLevel.toUpperCase(),
      status: "ACTIVE" as const,
      failedLoginCount: 0,
      lockedAt: null,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };

    data.users.push(record);
    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_USER",
      action: "CREATE_USER",
      entityType: "USER",
      entityId: record.id,
      newValues: { username: record.username, email: record.email, roles: record.roles },
      notes: `Menambahkan user internal ${record.username}.`,
    });

    return { status: 201 as const, body: { ok: true, data: { id: record.id, username: record.username } } };
  });

  return NextResponse.json(result.body, { status: result.status });
}

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = patchUserSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Permintaan tidak valid." }, { status: 400 });
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const result = await mutateStore(async (data) => {
    const target = data.users.find((u) => u.id === parsed.data.id);
    if (!target) {
      return { status: 404 as const, body: { ok: false, error: "User tidak ditemukan." } };
    }

    const oldSnapshot = {
      fullName: target.fullName,
      email: target.email,
      jobLevel: target.jobLevel,
      orgUnitId: target.orgUnitId,
      status: target.status,
      roles: target.roles,
      failedLoginCount: target.failedLoginCount,
    };
    let actionLabel = "";

    if (parsed.data.action === "UNLOCK") {
      target.status = "ACTIVE";
      target.failedLoginCount = 0;
      target.lockedAt = null;
      actionLabel = "UNLOCK_USER";
    } else if (parsed.data.action === "TOGGLE_STATUS") {
      if (target.id === session.id) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Anda tidak dapat menonaktifkan akun sendiri." },
        };
      }
      target.status = target.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
      actionLabel = target.status === "ACTIVE" ? "ACTIVATE_USER" : "DEACTIVATE_USER";
    } else if (parsed.data.action === "UPDATE_ROLES" && parsed.data.roles) {
      target.roles = parsed.data.roles;
      actionLabel = "UPDATE_USER_ROLES";
    } else if (parsed.data.action === "UPDATE_PROFILE") {
      if (parsed.data.email) {
        const lowerEmail = parsed.data.email.toLowerCase();
        const dupEmail = data.users.some(
          (u) => u.id !== target.id && u.email.toLowerCase() === lowerEmail,
        );
        if (dupEmail) {
          return { status: 409 as const, body: { ok: false, error: "Email sudah digunakan user lain." } };
        }
        target.email = lowerEmail;
      }
      if (parsed.data.fullName) target.fullName = parsed.data.fullName;
      if (parsed.data.orgUnitId !== undefined) target.orgUnitId = parsed.data.orgUnitId;
      if (parsed.data.jobLevel) target.jobLevel = parsed.data.jobLevel.toUpperCase();
      if (parsed.data.roles && parsed.data.roles.length > 0) target.roles = parsed.data.roles;
      if (parsed.data.password) {
        target.passwordHash = await argon2.hash(parsed.data.password, { type: argon2.argon2id });
      }
      actionLabel = "UPDATE_USER_PROFILE";
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_USER",
      action: actionLabel,
      entityType: "USER",
      entityId: target.id,
      oldValues: oldSnapshot,
      newValues: {
        fullName: target.fullName,
        email: target.email,
        jobLevel: target.jobLevel,
        status: target.status,
        roles: target.roles,
      },
      notes: `${actionLabel} pada user ${target.username}.`,
    });

    return { status: 200 as const, body: { ok: true, message: `Data user ${target.username} berhasil diperbarui.` } };
  });

  return NextResponse.json(result.body, { status: result.status });
}

export async function DELETE(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = deleteUserSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "ID user tidak valid." }, { status: 400 });
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const result = await mutateStore((data) => {
    const targetIdx = data.users.findIndex((u) => u.id === parsed.data.id);
    if (targetIdx === -1) {
      return { status: 404 as const, body: { ok: false, error: "User tidak ditemukan." } };
    }

    const target = data.users[targetIdx];
    if (target.id === session.id || target.username === "superadmin") {
      return {
        status: 400 as const,
        body: { ok: false, error: "Akun Super Admin utama atau akun yang sedang login tidak dapat dihapus." },
      };
    }

    data.users.splice(targetIdx, 1);
    data.passwordTokens = data.passwordTokens.filter((t) => t.userId !== target.id);

    // Jika akun yang dihapus adalah VENDOR, bersihkan juga data vendor & registrasinya agar email/NIB/NPWP bisa dipakai ulang
    if (target.accountType === "VENDOR") {
      const linkedVendors = data.vendors.filter((v) => v.userId === target.id);
      const regIds = new Set(linkedVendors.map((v) => v.registrationId));
      data.vendors = data.vendors.filter((v) => v.userId !== target.id);
      data.vendorRegistrations = data.vendorRegistrations.filter(
        (r) => !regIds.has(r.id) && r.email.toLowerCase() !== target.email.toLowerCase(),
      );
      data.vendorRevisionCredentials = data.vendorRevisionCredentials.filter(
        (c) => !regIds.has(c.registrationId),
      );
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_USER",
      action: "DELETE_USER",
      entityType: "USER",
      entityId: target.id,
      oldValues: {
        username: target.username,
        email: target.email,
        accountType: target.accountType,
        roles: target.roles,
      },
      notes: `Menghapus user ${target.username} (${target.accountType}).`,
    });

    return {
      status: 200 as const,
      body: { ok: true, message: `User ${target.username} berhasil dihapus.` },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
