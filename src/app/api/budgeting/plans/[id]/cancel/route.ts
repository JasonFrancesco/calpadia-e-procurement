import { NextResponse } from "next/server";
import { z } from "zod";
import { releaseBudgetHold } from "@/lib/domain/budget-settlement";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  getBudgetUid,
  mutateStore,
  queueEmailOutbox,
} from "@/lib/store";

const cancelPlanSchema = z.object({
  cancelReason: z.string().trim().min(10, "Alasan pembatalan wajib diisi minimal 10 karakter.").max(1000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["REQUESTOR", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Requestor atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = cancelPlanSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Alasan pembatalan wajib diisi." },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const plan = data.budgetPlans.find((p) => p.id === id);
    if (!plan) {
      return { status: 404 as const, body: { ok: false, error: "Pengajuan budget tidak ditemukan." } };
    }
    if (plan.status !== "HOLD_BUDGET_SUBMITTED") {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: "Hanya rencana belanja berstatus Dalam Pembuatan Rencana Belanja (Budget Hold) yang dapat dibatalkan.",
        },
      };
    }

    const alloc = data.budgetAllocations.find((a) => a.id === plan.budgetAllocationId);
    const adhocAlloc = plan.adhocAllocationId
      ? data.budgetAllocations.find((a) => a.id === plan.adhocAllocationId)
      : undefined;
    const cc = data.costCenters.find((c) => c.id === plan.costCenterId);
    if ((!alloc && !adhocAlloc) || !cc) {
      return { status: 404 as const, body: { ok: false, error: "Alokasi anggaran terkait tidak ditemukan." } };
    }

    const now = new Date().toISOString();
    const { balanceAfter } = releaseBudgetHold({
      data,
      plan,
      movementType: "RELEASE_CANCEL",
      nextStatus: "CANCELLED",
      reasonNote: `Release Budget Hold [${plan.planCode}]: ${parsed.data.cancelReason}`,
      actorUsername: session.username,
      now,
    });
    plan.cancelReason = parsed.data.cancelReason;

    queueEmailOutbox(data, {
      to: session.email,
      subject: `[E-Procurement Calpadia] Pembatalan Budget Hold ${plan.planCode}`,
      bodyText: `Pengajuan ${plan.planCode} ("${plan.title}") telah dibatalkan. Budget Hold sebesar ${formatIDR(plan.estimatedAmount)} telah dilepaskan ke Sisa Anggaran (${formatIDR(balanceAfter)}). Alasan: ${parsed.data.cancelReason}`,
      actionUrl: "/budgeting",
      meta: { planCode: plan.planCode, status: "CANCELLED" },
    });

    const actorLabel = `${session.fullName} (@${session.username})`;
    const releasedUid = getBudgetUid(alloc ?? adhocAlloc);
    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "CANCEL_BUDGET_HOLD",
      entityType: "BUDGET_PLAN",
      entityId: plan.id,
      oldValues: { status: "HOLD_BUDGET_SUBMITTED", uid: releasedUid },
      newValues: { status: "CANCELLED", uid: releasedUid, balanceAfter },
      notes: `${actorLabel} membatalkan Budget Hold ${plan.planCode} dan melepas ${formatIDR(plan.estimatedAmount)} kembali ke UID ${releasedUid} (${cc.code}; sisa saldo ${formatIDR(balanceAfter)}). Alasan: ${parsed.data.cancelReason}`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: `Budget Hold ${plan.planCode} dilepaskan. Sisa Anggaran saat ini: ${formatIDR(balanceAfter)}.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
