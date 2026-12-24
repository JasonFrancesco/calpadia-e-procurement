import { NextResponse } from "next/server";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const outcome = await mutateStore((data) => {
    const list = data.budgetReallocations ?? [];
    const idx = list.findIndex((r) => r.id === id);
    if (idx === -1) {
      return {
        status: 404 as const,
        body: { ok: false, error: "Riwayat realokasi pagu tidak ditemukan." },
      };
    }

    const [removed] = list.splice(idx, 1);
    data.budgetReallocations = list;

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "DELETE_BUDGET_REALLOCATION_HISTORY",
      entityType: "BUDGET_REALLOCATION",
      entityId: removed.id,
      oldValues: {
        reallocationCode: removed.reallocationCode,
        targetCostCenterCode: removed.targetCostCenterCode,
        totalAmount: removed.totalAmount,
        status: removed.status,
      },
      notes: `Menghapus riwayat realokasi pagu ${removed.reallocationCode} (${removed.targetCostCenterCode}).`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: `Riwayat realokasi pagu ${removed.reallocationCode} berhasil dihapus.`,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
