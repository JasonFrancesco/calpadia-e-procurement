import { NextResponse } from "next/server";
import { z } from "zod";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

const setPaguSchema = z.object({
  items: z
    .array(
      z.object({
        costCenterId: z.string().min(1, "ID Cost Center wajib diisi."),
        paguAmount: z.coerce.number().min(0, "Pagu tidak boleh negatif."),
      }),
    )
    .min(1, "Minimal 1 Cost Center wajib diisi.")
    .max(500),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = setPaguSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Payload Pagu Cost Center tidak valid.",
      },
      { status: 400 },
    );
  }

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const now = new Date().toISOString();
    const ccById = new Map(data.costCenters.map((c) => [c.id, c]));
    const changes: { code: string; from: number; to: number }[] = [];

    for (const item of parsed.data.items) {
      const cc = ccById.get(item.costCenterId);
      if (!cc || cc.approvalStatus !== "ACTIVE") {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Cost Center (${item.costCenterId}) tidak ditemukan atau belum berstatus Aktif.`,
          },
        };
      }
      const prev = Math.max(0, Number(cc.paguAmount ?? 0));
      const next = Math.max(0, Number(item.paguAmount ?? 0));
      if (prev !== next) {
        cc.paguAmount = next;
        cc.updatedAt = now;
        changes.push({ code: cc.code, from: prev, to: next });
      }
    }

    const totalPagu = data.costCenters
      .filter((c) => c.approvalStatus === "ACTIVE")
      .reduce((sum, c) => sum + Math.max(0, Number(c.paguAmount ?? 0)), 0);

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "SET_COST_CENTER_PAGU",
      entityType: "COST_CENTER",
      entityId: changes[0]?.code ?? "BATCH",
      newValues: { updatedCount: changes.length, totalPagu, changes },
      notes: `Memperbarui Pagu pada ${changes.length} Cost Center (Total Pagu Perusahaan: ${formatIDR(totalPagu)}).`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        updatedCount: changes.length,
        totalPagu,
        message:
          changes.length > 0
            ? `Pagu untuk ${changes.length} Cost Center berhasil diperbarui (Total Pagu: ${formatIDR(totalPagu)}).`
            : `Tidak ada perubahan nominal Pagu (Total Pagu: ${formatIDR(totalPagu)}).`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
