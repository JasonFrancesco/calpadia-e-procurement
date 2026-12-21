import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeRemainingBudget,
  hasPendingDeactivationForCostCenter,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore, queueEmailOutbox } from "@/lib/store";

export { computeRemainingBudget };

const createPlanSchema = z.object({
  costCenterId: z.string().min(1, "Cost Center wajib dipilih."),
  budgetType: z.enum(["CAPEX", "OPEX"]),
  title: z.string().trim().min(3, "Judul rencana belanja minimal 3 karakter.").max(200),
  estimatedAmount: z.coerce.number().positive("Estimasi nominal harus lebih dari 0."),
  plannedStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Periode Rencana Mulai wajib diisi.").optional(),
  plannedEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Periode Rencana Selesai wajib diisi.").optional(),
  plannedQuarter: z.enum(["Q1", "Q2", "Q3", "Q4"]).optional(),
  plannedYear: z.coerce.number().int().min(2020).max(2100).optional(),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["REQUESTOR", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus User (Requestor) atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = createPlanSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Isian pengajuan budget belum valid.", fieldErrors: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const input = parsed.data;
  if (input.plannedStartDate && input.plannedEndDate && input.plannedEndDate < input.plannedStartDate) {
    return NextResponse.json(
      { ok: false, error: "Periode Rencana Selesai tidak boleh sebelum Periode Rencana Mulai." },
      { status: 400 },
    );
  }
  const derivedDate = input.plannedStartDate ? new Date(input.plannedStartDate) : new Date();
  const derivedMonth = derivedDate.getMonth() + 1;
  const resolvedQuarter: "Q1" | "Q2" | "Q3" | "Q4" =
    input.plannedQuarter ??
    (derivedMonth <= 3 ? "Q1" : derivedMonth <= 6 ? "Q2" : derivedMonth <= 9 ? "Q3" : "Q4");
  const resolvedYear = input.plannedYear ?? derivedDate.getFullYear();

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const cc = data.costCenters.find(
      (c) => c.id === input.costCenterId && c.approvalStatus === "ACTIVE" && c.isActive,
    );
    if (!cc) {
      return {
        status: 404 as const,
        body: { ok: false, error: "Cost Center tidak ditemukan, belum Aktif, atau berstatus Nonaktif." },
      };
    }

    if (
      hasPendingDeactivationForCostCenter(
        { costCenters: data.costCenters, costCenterBatches: data.costCenterBatches },
        cc.id,
      )
    ) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          code: "PENDING_DEACTIVATION",
          error: `Cost Center ${cc.code} (${cc.name}) sedang memiliki usulan penonaktifan yang menunggu approval Finance Head sehingga diblokir untuk pengajuan budget baru.`,
        },
      };
    }

    const alloc = data.budgetAllocations.find(
      (a) =>
        a.costCenterId === cc.id &&
        a.fiscalYear === resolvedYear &&
        a.budgetType === input.budgetType,
    );

    if (!alloc) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `HARD BLOCK: Anggaran ${input.budgetType} tahun ${resolvedYear} untuk ${cc.code} belum diaktifkan oleh Finance Head.`,
        },
      };
    }

    const remaining = computeRemainingBudget(alloc);
    if (input.estimatedAmount > remaining) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          code: "BUDGET_EXCEEDED",
          error: `HARD BLOCK: Estimasi nominal (${formatIDR(input.estimatedAmount)}) melebihi Sisa Anggaran (${formatIDR(remaining)}). Pengajuan tidak disimpan.`,
        },
      };
    }

    const now = new Date().toISOString();
    alloc.heldAmount += input.estimatedAmount;
    alloc.updatedAt = now;
    const balanceAfter = computeRemainingBudget(alloc);

    const planCode = `BPL-${resolvedYear}-${String(data.budgetPlans.length + 1).padStart(4, "0")}`;
    const plan = {
      id: crypto.randomUUID(),
      planCode,
      budgetAllocationId: alloc.id,
      costCenterId: cc.id,
      budgetType: input.budgetType,
      title: input.title,
      estimatedAmount: input.estimatedAmount,
      plannedQuarter: resolvedQuarter,
      plannedYear: resolvedYear,
      plannedStartDate: input.plannedStartDate,
      plannedEndDate: input.plannedEndDate,
      status: "HOLD_BUDGET_SUBMITTED" as const,
      cancelReason: null,
      createdBy: session.id,
      createdByName: session.fullName,
      createdAt: now,
      updatedAt: now,
    };
    data.budgetPlans.unshift(plan);

    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: alloc.id,
      budgetPlanId: plan.id,
      costCenterCode: cc.code,
      budgetType: input.budgetType,
      movementType: "HOLD",
      amountDelta: -input.estimatedAmount,
      balanceAfter,
      notes: `Budget Hold [${planCode}]: ${input.title}`,
      actorUsername: session.username,
      createdAt: now,
    });

    queueEmailOutbox(data, {
      to: session.email,
      subject: `[E-Procurement Calpadia] Pengajuan Penggunaan Budget ${planCode} (Budget Hold)`,
      bodyText: `Pengajuan rencana belanja "${input.title}" (${cc.code} / ${input.budgetType}) sebesar ${formatIDR(input.estimatedAmount)} berhasil disimpan dengan status Dalam Pengajuan Budget (Budget Hold). Sisa Anggaran saat ini: ${formatIDR(balanceAfter)}.`,
      actionUrl: "/budgeting",
      meta: { planCode },
    });

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "CREATE_BUDGET_HOLD",
      entityType: "BUDGET_PLAN",
      entityId: plan.id,
      newValues: { planCode, estimatedAmount: input.estimatedAmount, balanceAfter },
      notes: `Mengajukan Budget Hold ${planCode} sebesar ${formatIDR(input.estimatedAmount)}.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        data: plan,
        message: `Budget Hold ${planCode} berhasil diterapkan. Sisa Anggaran tersisa: ${formatIDR(balanceAfter)}.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
