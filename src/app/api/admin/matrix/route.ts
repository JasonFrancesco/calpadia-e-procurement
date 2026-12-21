import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

const createMatrixSchema = z.object({
  name: z.string().trim().min(3, "Nama aturan wajib diisi.").max(120),
  entityType: z.enum(["PR_MATRIX", "HPS"]),
  minAmount: z.coerce.number().min(0).nullable().optional(),
  maxAmount: z.coerce.number().positive().nullable().optional(),
  levelsCount: z.coerce.number().int().min(1).max(4),
});

const patchMatrixSchema = z.object({
  id: z.string().min(1),
  isActive: z.boolean().optional(),
  name: z.string().trim().min(3).max(120).optional(),
  minAmount: z.coerce.number().min(0).nullable().optional(),
  maxAmount: z.coerce.number().positive().nullable().optional(),
  levelsCount: z.coerce.number().int().min(1).max(4).optional(),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = createMatrixSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Data Approval Matrix tidak valid.", fieldErrors: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { name, entityType, minAmount, maxAmount, levelsCount } = parsed.data;
  if (
    entityType === "PR_MATRIX" &&
    minAmount !== null &&
    minAmount !== undefined &&
    maxAmount !== null &&
    maxAmount !== undefined &&
    maxAmount <= minAmount
  ) {
    return NextResponse.json(
      { ok: false, error: "Nominal maksimum harus lebih besar dari nominal minimum." },
      { status: 400 },
    );
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const jobHierarchy = ["MANAGER", "HEAD", "VP", "DIRECTOR"];

  const record = await mutateStore((data) => {
    const levels = Array.from({ length: levelsCount }, (_, idx) => ({
      levelOrder: idx + 1,
      approverRoleCode: "APPROVER" as const,
      requiredJobLevel: jobHierarchy[idx] ?? `LEVEL_${idx + 1}`,
    }));

    const item = {
      id: crypto.randomUUID(),
      name,
      entityType,
      matrixMode: entityType === "PR_MATRIX" ? ("DYNAMIC" as const) : ("FIXED" as const),
      orgUnitId: null,
      minAmount: entityType === "PR_MATRIX" ? (minAmount ?? 0) : null,
      maxAmount: entityType === "PR_MATRIX" ? (maxAmount ?? null) : null,
      levels,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    data.approvalMatrixRules.push(item);

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_MATRIX",
      action: "CREATE_APPROVAL_MATRIX",
      entityType: "APPROVAL_MATRIX_RULE",
      entityId: item.id,
      newValues: item,
      notes: `Menambahkan aturan Approval Matrix: ${item.name}.`,
    });

    return item;
  });

  return NextResponse.json({ ok: true, data: record }, { status: 201 });
}

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = patchMatrixSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Permintaan tidak valid." }, { status: 400 });
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const jobHierarchy = ["MANAGER", "HEAD", "VP", "DIRECTOR"];
  const found = await mutateStore((data) => {
    const rule = data.approvalMatrixRules.find((r) => r.id === parsed.data.id);
    if (!rule) return false;
    const oldVal = { ...rule };
    if (parsed.data.isActive !== undefined) rule.isActive = parsed.data.isActive;
    if (parsed.data.name !== undefined) rule.name = parsed.data.name;
    if (rule.entityType === "PR_MATRIX") {
      if (parsed.data.minAmount !== undefined) rule.minAmount = parsed.data.minAmount;
      if (parsed.data.maxAmount !== undefined) rule.maxAmount = parsed.data.maxAmount;
    }
    if (parsed.data.levelsCount !== undefined) {
      rule.levels = Array.from({ length: parsed.data.levelsCount }, (_, idx) => ({
        levelOrder: idx + 1,
        approverRoleCode: "APPROVER" as const,
        requiredJobLevel: jobHierarchy[idx] ?? `LEVEL_${idx + 1}`,
      }));
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_MATRIX",
      action: "UPDATE_APPROVAL_MATRIX",
      entityType: "APPROVAL_MATRIX_RULE",
      entityId: rule.id,
      oldValues: oldVal,
      newValues: { ...rule },
      notes: `Memperbarui aturan matrix ${rule.name}.`,
    });
    return true;
  });

  if (!found) {
    return NextResponse.json({ ok: false, error: "Aturan matrix tidak ditemukan." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, message: "Aturan Approval Matrix berhasil diperbarui." });
}

export async function DELETE(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = z
    .object({ id: z.string().min(1) })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "ID aturan matrix tidak valid." }, { status: 400 });
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const result = await mutateStore((data) => {
    const idx = data.approvalMatrixRules.findIndex((r) => r.id === parsed.data.id);
    if (idx === -1) {
      return { status: 404 as const, body: { ok: false, error: "Aturan matrix tidak ditemukan." } };
    }
    const [removed] = data.approvalMatrixRules.splice(idx, 1);
    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_MATRIX",
      action: "DELETE_APPROVAL_MATRIX",
      entityType: "APPROVAL_MATRIX_RULE",
      entityId: removed.id,
      oldValues: removed,
      notes: `Menghapus aturan Approval Matrix: ${removed.name}.`,
    });
    return {
      status: 200 as const,
      body: { ok: true, message: `Aturan matrix "${removed.name}" berhasil dihapus.` },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
