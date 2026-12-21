import crypto from "node:crypto";
import argon2 from "argon2";
import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/config/env";
import { formatRevisionFieldLabel } from "@/config/vendor-revision-fields";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  getParamInt,
  hashToken,
  mutateStore,
  queueEmailOutbox,
} from "@/lib/store";

const reviewSchema = z.object({
  decision: z.enum(["APPROVED", "NEED_REVISION", "REJECTED"]),
  notes: z.string().trim().max(2000).optional(),
  highlightedFields: z.array(z.string()).optional(),
});

function generateReadablePassword(): string {
  const random = crypto.randomBytes(6).toString("base64url").slice(0, 8);
  return `Vnd@${random}9`;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Data keputusan verifikasi tidak valid." }, { status: 400 });
  }

  const { decision, notes = "", highlightedFields = [] } = parsed.data;
  if (decision === "NEED_REVISION") {
    if (highlightedFields.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Pilih minimal 1 bagian/field yang perlu direvisi vendor." },
        { status: 400 },
      );
    }
    if (notes.length < 10) {
      return NextResponse.json(
        { ok: false, error: "Penjelasan revisi wajib diisi minimal 10 karakter." },
        { status: 400 },
      );
    }
  }
  if (decision === "REJECTED" && notes.length < 10) {
    return NextResponse.json(
      { ok: false, error: "Alasan penolakan wajib diisi minimal 10 karakter." },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore(async (data) => {
    const reg = data.vendorRegistrations.find((r) => r.id === id);
    if (!reg) {
      return { status: 404 as const, body: { ok: false, error: "Data registrasi vendor tidak ditemukan." } };
    }
    if (reg.status !== "WAITING_VERIFICATION") {
      return {
        status: 409 as const,
        body: { ok: false, error: "Hanya registrasi berstatus Menunggu Verifikasi yang dapat direview." },
      };
    }

    const now = new Date().toISOString();
    const tempDays = getParamInt(data, "vendor_temp_cred_days", 7);
    const expiresAt = new Date(Date.now() + tempDays * 24 * 3600 * 1000).toISOString();

    reg.reviews.unshift({
      id: crypto.randomUUID(),
      reviewerUserId: session.id,
      reviewerName: session.fullName,
      decision,
      highlightedFields,
      notes: notes || "Registrasi memenuhi kelengkapan dan keabsahan dokumen.",
      reviewedAt: now,
    });
    reg.status = decision;
    reg.updatedAt = now;

    if (decision === "NEED_REVISION") {
      const rawToken = crypto.randomBytes(24).toString("base64url");
      const tempUsername = `rev.${reg.nib.slice(-6)}.${crypto.randomBytes(2).toString("hex")}`;
      const tempPassword = generateReadablePassword();
      const tempPasswordHash = await argon2.hash(tempPassword, { type: argon2.argon2id });

      data.vendorRevisionCredentials.push({
        id: crypto.randomUUID(),
        registrationId: reg.id,
        linkTokenHash: hashToken(rawToken),
        tempUsername,
        tempPasswordHash,
        expiresAt,
        usedAt: null,
        createdAt: now,
      });

      const revPath = `/vendor-revision/${encodeURIComponent(rawToken)}`;
      const readableFields = highlightedFields.map(formatRevisionFieldLabel);
      queueEmailOutbox(data, {
        to: reg.email,
        subject: "[E-Procurement Calpadia] Permintaan Revisi Registrasi Vendor",
        bodyText:
          `Halo ${reg.picName} (${reg.companyName}),\n\n` +
          `Tim E-Proc meminta perbaikan data pada field berikut: ${readableFields.join(", ")}.\n` +
          `Catatan Tim E-Proc: ${notes}\n\n` +
          `Silakan buka link revisi khusus (berlaku ${tempDays} hari): ${env.APP_URL}${revPath}\n` +
          `Username Sementara: ${tempUsername}\n` +
          `Password Sementara: ${tempPassword}`,
        actionUrl: revPath,
        meta: { tempUsername, tempPassword, expiresAt },
      });

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "VENDOR_VERIF",
        action: "REQUEST_VENDOR_REVISION",
        entityType: "VENDOR_REGISTRATION",
        entityId: reg.id,
        newValues: { highlightedFields, notes, expiresAt },
        notes: `Meminta revisi registrasi ${reg.companyName} (link berlaku ${tempDays} hari).`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Permintaan revisi terkirim ke email ${reg.email} (masa berlaku ${tempDays} hari).`,
        },
      };
    }

    if (decision === "REJECTED") {
      queueEmailOutbox(data, {
        to: reg.email,
        subject: "[E-Procurement Calpadia] Pemberitahuan Status Registrasi Vendor: Ditolak",
        bodyText:
          `Halo ${reg.picName} (${reg.companyName}),\n\n` +
          `Registrasi vendor Anda tidak dapat kami setujui (Status: Ditolak).\n` +
          `Alasan Penolakan: ${notes}\n\n` +
          `Registrasi ini telah ditutup. Anda dapat mengajukan registrasi baru apabila seluruh persyaratan telah terpenuhi.`,
        meta: { status: "REJECTED" },
      });

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "VENDOR_VERIF",
        action: "REJECT_VENDOR_REGISTRATION",
        entityType: "VENDOR_REGISTRATION",
        entityId: reg.id,
        newValues: { status: "REJECTED", notes },
        notes: `Menolak registrasi vendor ${reg.companyName}.`,
      });

      return {
        status: 200 as const,
        body: { ok: true, message: `Registrasi ${reg.companyName} ditolak dan email pemberitahuan dikirim.` },
      };
    }

    // APPROVED: buat akun vendor otomatis (username unik + password sementara 1 minggu)
    const slug = reg.companyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 10);
    const username = `vnd.${slug || "partner"}.${crypto.randomBytes(2).toString("hex")}`;
    const tempPassword = generateReadablePassword();
    const passwordHash = await argon2.hash(tempPassword, { type: argon2.argon2id });
    const userId = crypto.randomUUID();
    const vendorCode = `VND-${new Date().getFullYear()}-${String(data.vendors.length + 1).padStart(4, "0")}`;

    data.users.push({
      id: userId,
      username,
      email: reg.email,
      passwordHash,
      fullName: reg.companyName,
      accountType: "VENDOR",
      roles: ["VENDOR"],
      orgUnitId: null,
      jobLevel: "VENDOR",
      status: "PENDING_ACTIVATION",
      failedLoginCount: 0,
      lockedAt: null,
      lastLoginAt: null,
      createdAt: now,
    });

    const activationToken = crypto.randomBytes(24).toString("base64url");
    data.passwordTokens.push({
      id: crypto.randomUUID(),
      userId,
      tokenHash: hashToken(activationToken),
      purpose: "VENDOR_ACTIVATION",
      expiresAt,
      usedAt: null,
      createdAt: now,
    });

    data.vendors.unshift({
      id: crypto.randomUUID(),
      registrationId: reg.id,
      userId,
      vendorCode,
      companyName: reg.companyName,
      businessEntityType: reg.businessEntityType,
      categories: reg.categories,
      address: reg.address,
      city: reg.city,
      province: reg.province,
      phone: reg.phone,
      picName: reg.picName,
      picTitle: reg.picTitle,
      picPhone: reg.picPhone,
      email: reg.email,
      nib: reg.nib,
      npwp: reg.npwp,
      deedNumber: reg.deedNumber,
      deedDate: reg.deedDate,
      documents: reg.documents,
      status: "ACTIVE",
      createdAt: now,
    });

    queueEmailOutbox(data, {
      to: reg.email,
      subject: "[E-Procurement Calpadia] Registrasi Disetujui & Kredensial Login Sementara",
      bodyText:
        `Selamat ${reg.picName} (${reg.companyName}),\n\n` +
        `Registrasi vendor Anda telah DISETUJUI dengan Kode Vendor: ${vendorCode}.\n` +
        `Silakan login menggunakan username dan password sementara berikut (berlaku ${tempDays} hari). Pada saat login pertama, sistem akan meminta Anda mengatur password permanen:\n\n` +
        `Username: ${username}\n` +
        `Password Sementara: ${tempPassword}\n` +
        `Halaman Login: ${env.APP_URL}/login`,
      actionUrl: "/login",
      meta: { vendorCode, username, tempPassword, expiresAt },
    });

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "VENDOR_VERIF",
      action: "APPROVE_VENDOR_REGISTRATION",
      entityType: "VENDOR_REGISTRATION",
      entityId: reg.id,
      newValues: { vendorCode, username, status: "PENDING_ACTIVATION" },
      notes: `Menyetujui vendor ${reg.companyName} (${vendorCode}), akun dibuat otomatis.`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: `Vendor ${reg.companyName} disetujui (${vendorCode}). Username & password sementara terkirim ke ${reg.email}.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
