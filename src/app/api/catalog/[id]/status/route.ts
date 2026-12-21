import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

const toggleStatusSchema = z.object({
  targetIsActive: z.boolean(),
  reason: z.string().trim().min(3, "Alasan perubahan status wajib diisi.").max(1000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["EPROC_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim E-Proc atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = toggleStatusSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Alasan perubahan status wajib diisi." },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const item = data.catalogItems.find((i) => i.id === id);
    if (!item) {
      return { status: 404 as const, body: { ok: false, error: "Item katalog tidak ditemukan." } };
    }
    if (item.isActive === parsed.data.targetIsActive) {
      return {
        status: 400 as const,
        body: { ok: false, error: "Status tujuan harus berbeda dari status item saat ini." },
      };
    }

    const oldIsActive = item.isActive;
    const now = new Date().toISOString();
    item.isActive = parsed.data.targetIsActive;
    item.updatedAt = now;
    item.statusHistories.unshift({
      id: crypto.randomUUID(),
      oldIsActive,
      newIsActive: item.isActive,
      reason: parsed.data.reason,
      changedByUsername: session.username,
      ipAddress,
      changedAt: now,
    });

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "CATALOG",
      action: item.isActive ? "ACTIVATE_CATALOG_ITEM" : "DEACTIVATE_CATALOG_ITEM",
      entityType: "CATALOG_ITEM",
      entityId: item.id,
      oldValues: { isActive: oldIsActive },
      newValues: { isActive: item.isActive, reason: parsed.data.reason },
      notes: `${item.isActive ? "Mengaktifkan" : "Menonaktifkan"} item ${item.itemCode}: ${parsed.data.reason}`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        data: item,
        message: `Status item ${item.itemCode} berhasil diubah menjadi ${item.isActive ? "Aktif" : "Nonaktif"}.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
