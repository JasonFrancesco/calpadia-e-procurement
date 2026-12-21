import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore, queueEmailOutbox } from "@/lib/store";
import { computeRemainingBudget } from "@/app/api/budgeting/plans/route";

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
          error: "Hanya pengajuan berstatus Dalam Pengajuan Budget (Budget Hold) yang dapat dibatalkan.",
        },
      };
    }

    const alloc = data.budgetAllocations.find((a) => a.id === plan.budgetAllocationId);
    const cc = data.costCenters.find((c) => c.id === plan.costCenterId);
    if (!alloc || !cc) {
      return { status: 404 as const, body: { ok: false, error: "Alokasi anggaran terkait tidak ditemukan." } };
    }

    const now = new Date().toISOString();
    alloc.heldAmount = Math.max(0, alloc.heldAmount - plan.estimatedAmount);
    alloc.updatedAt = now;
    const balanceAfter = computeRemainingBudget(alloc);

    plan.status = "CANCELLED";
    plan.cancelReason = parsed.data.cancelReason;
    plan.updatedAt = now;

    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: alloc.id,
      budgetPlanId: plan.id,
      costCenterCode: cc.code,
      budgetType: plan.budgetType,
      movementType: "RELEASE_CANCEL",
      amountDelta: plan.estimatedAmount,
      balanceAfter,
      notes: `Release Budget Hold [${plan.planCode}]: ${parsed.data.cancelReason}`,
      actorUsername: session.username,
      createdAt: now,
    });

    queueEmailOutbox(data, {
      to: session.email,
      subject: `[E-Procurement Calpadia] Pembatalan Budget Hold ${plan.planCode}`,
      bodyText: `Pengajuan ${plan.planCode} ("${plan.title}") telah dibatalkan. Budget Hold sebesar ${formatIDR(plan.estimatedAmount)} telah dilepaskan ke Sisa Anggaran (${formatIDR(balanceAfter)}). Alasan: ${parsed.data.cancelReason}`,
      actionUrl: "/budgeting",
      meta: { planCode: plan.planCode, status: "CANCELLED" },
    });

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "CANCEL_BUDGET_HOLD",
      entityType: "BUDGET_PLAN",
      entityId: plan.id,
      oldValues: { status: "HOLD_BUDGET_SUBMITTED" },
      newValues: { status: "CANCELLED", balanceAfter },
      notes: `Membatalkan ${plan.planCode} dan melepas Budget Hold ${formatIDR(plan.estimatedAmount)}.`,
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
