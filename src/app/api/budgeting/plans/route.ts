import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeRemainingBudget,
  evaluateBudgetUsageWithAdhoc,
  getScopedAdhocAllocationsByPriority,
  hasPendingDeactivationForCostCenter,
  isAdhocBudgetName,
  normalizeKeySegment,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  getBudgetUid,
  mutateStore,
  queueEmailOutbox,
} from "@/lib/store";

export { computeRemainingBudget };

const createPlanSchema = z.object({
  costCenterId: z.string().min(1, "Cost Center wajib dipilih."),
  budgetType: z.enum(["CAPEX", "OPEX"]),
  budgetAllocationId: z.string().min(1).optional(),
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

    // Cari Unit induk teratas dari CC terpilih agar Sub-unit & Sub sub-unit dapat memakai Ad-hoc milik Unit-nya
    const rootUnitCc =
      cc.levelType === "UNIT"
        ? cc
        : data.costCenters.find(
            (u) =>
              u.levelType === "UNIT" &&
              u.approvalStatus === "ACTIVE" &&
              normalizeKeySegment(u.unitName) === normalizeKeySegment(cc.unitName),
          );

    const ccAllocs = data.budgetAllocations.filter(
      (a) =>
        a.costCenterId === cc.id &&
        a.fiscalYear === resolvedYear &&
        a.budgetType === input.budgetType,
    );

    // Prioritas Ad-hoc: 1) Ad-hoc milik CC sendiri dulu -> 2) Induk Sub-unit -> 3) Induk Unit (1 lingkup)
    const scopedAdhoc = getScopedAdhocAllocationsByPriority({
      costCenters: data.costCenters,
      budgetAllocations: data.budgetAllocations,
      targetCc: cc,
      fiscalYear: resolvedYear,
    });
    const regularAllocs = ccAllocs.filter((a) => !isAdhocBudgetName(a.budgetName));
    const orderedAdhocAllocs = scopedAdhoc.allOrdered;
    const adhocAlloc = orderedAdhocAllocs.find((a) => computeRemainingBudget(a) > 0) ?? orderedAdhocAllocs[0];
    const adhocRemaining = scopedAdhoc.totalRemaining;

    // Ad-hoc hanya pelengkap: tidak boleh dipilih langsung sebagai sumber pengajuan.
    if (input.budgetAllocationId === "ADHOC_ONLY") {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: "Anggaran Ad-hoc tidak dapat dipilih langsung. Pilih pos CapEx/OpEx; Ad-hoc hanya menutup kekurangan secara otomatis.",
        },
      };
    }
    const isAdhocOnly = false as boolean;
    const selectedRegularAlloc = isAdhocOnly
      ? undefined
      : input.budgetAllocationId
        ? regularAllocs.find((a) => a.id === input.budgetAllocationId)
        : regularAllocs[0];

    if (isAdhocOnly) {
      if (!adhocAlloc) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `HARD BLOCK: Anggaran Ad-hoc ${input.budgetType} tahun ${resolvedYear} untuk ${cc.code} belum tersedia.`,
          },
        };
      }
    } else if (!selectedRegularAlloc) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `HARD BLOCK: Pos Nama Anggaran ${input.budgetType} tahun ${resolvedYear} untuk ${cc.code} tidak ditemukan atau belum diaktifkan oleh Finance Head.`,
        },
      };
    }

    const regularRemaining = selectedRegularAlloc
      ? Math.max(0, computeRemainingBudget(selectedRegularAlloc))
      : 0;

    const evaluation = evaluateBudgetUsageWithAdhoc({
      estimatedAmount: input.estimatedAmount,
      mode: isAdhocOnly ? "ADHOC_ONLY" : "REGULAR",
      regularRemaining,
      adhocRemaining,
    });

    if (!evaluation.allowed) {
      const detailMsg = isAdhocOnly
        ? `Estimasi nominal (${formatIDR(input.estimatedAmount)}) melebihi Sisa Ad-hoc (${formatIDR(adhocRemaining)}).`
        : adhocRemaining > 0
          ? `Estimasi nominal (${formatIDR(input.estimatedAmount)}) melebihi gabungan Sisa Mata Anggaran "${selectedRegularAlloc?.budgetName}" (${formatIDR(regularRemaining)}) + Sisa Ad-hoc (${formatIDR(adhocRemaining)}). Kekurangan: ${formatIDR(evaluation.shortfall)}.`
          : `Estimasi nominal (${formatIDR(input.estimatedAmount)}) melebihi Sisa Mata Anggaran "${selectedRegularAlloc?.budgetName}" (${formatIDR(regularRemaining)}) dan belum ada Sisa Ad-hoc.`;
      return {
        status: 400 as const,
        body: {
          ok: false,
          code: "BUDGET_EXCEEDED",
          error: `HARD BLOCK: ${detailMsg} Pengajuan tidak disimpan.`,
        },
      };
    }

    const now = new Date().toISOString();
    const planCode = `BPL-${resolvedYear}-${String(data.budgetPlans.length + 1).padStart(4, "0")}`;
    const planId = crypto.randomUUID();
    const chosenBudgetName = isAdhocOnly
      ? adhocAlloc?.budgetName ?? `Ad-hoc ${input.budgetType}`
      : selectedRegularAlloc!.budgetName;

    let primaryBalanceAfter = 0;
    if (selectedRegularAlloc && evaluation.regularHoldAmount > 0) {
      selectedRegularAlloc.heldAmount += evaluation.regularHoldAmount;
      selectedRegularAlloc.updatedAt = now;
      primaryBalanceAfter = computeRemainingBudget(selectedRegularAlloc);
      data.budgetLedgerHistories.unshift({
        id: crypto.randomUUID(),
        budgetAllocationId: selectedRegularAlloc.id,
        budgetPlanId: planId,
        costCenterCode: cc.code,
        budgetType: input.budgetType,
        movementType: "HOLD",
        amountDelta: -evaluation.regularHoldAmount,
        balanceAfter: primaryBalanceAfter,
        notes: `Budget Hold [${planCode} · ${selectedRegularAlloc.budgetName}]: ${input.title}`,
        actorUsername: session.username,
        createdAt: now,
      });
    }

    let primaryAdhocIdUsed: string | null = null;
    const adhocHoldBreakdown: { allocationId: string; amount: number }[] = [];
    if (evaluation.adhocHoldAmount > 0) {
      let remainingAdhocToHold = evaluation.adhocHoldAmount;
      for (const candidateAdhoc of orderedAdhocAllocs) {
        if (remainingAdhocToHold <= 0) break;
        const avail = Math.max(0, computeRemainingBudget(candidateAdhoc));
        if (avail <= 0) continue;
        const take = Math.min(avail, remainingAdhocToHold);
        candidateAdhoc.heldAmount += take;
        candidateAdhoc.updatedAt = now;
        if (!primaryAdhocIdUsed) primaryAdhocIdUsed = candidateAdhoc.id;
        adhocHoldBreakdown.push({ allocationId: candidateAdhoc.id, amount: take });
        const adhocBalanceAfter = computeRemainingBudget(candidateAdhoc);
        if (isAdhocOnly || evaluation.regularHoldAmount === 0) {
          primaryBalanceAfter = adhocBalanceAfter;
        }
        const sourceOwnerCc = data.costCenters.find((c) => c.id === candidateAdhoc.costCenterId);
        const adhocScopeLabel =
          candidateAdhoc.costCenterId === cc.id
            ? "Ad-hoc Sendiri"
            : `Ad-hoc 1 Lingkup (${sourceOwnerCc?.code ?? "-"})`;
        data.budgetLedgerHistories.unshift({
          id: crypto.randomUUID(),
          budgetAllocationId: candidateAdhoc.id,
          budgetPlanId: planId,
          costCenterCode: sourceOwnerCc?.code ?? cc.code,
          budgetType: "ADHOC",
          movementType: "HOLD",
          amountDelta: -take,
          balanceAfter: adhocBalanceAfter,
          notes: `Budget Hold ${adhocScopeLabel} [${planCode} · Approval di PR]: ${input.title}`,
          actorUsername: session.username,
          createdAt: now,
        });
        remainingAdhocToHold -= take;
      }
    }

    const plan = {
      id: planId,
      planCode,
      budgetAllocationId: isAdhocOnly ? adhocAlloc!.id : selectedRegularAlloc!.id,
      budgetName: chosenBudgetName,
      costCenterId: cc.id,
      budgetType: input.budgetType,
      title: input.title,
      estimatedAmount: input.estimatedAmount,
      initialHoldAmount: input.estimatedAmount,
      regularHoldAmount: evaluation.regularHoldAmount,
      adhocAllocationId: evaluation.adhocHoldAmount > 0 ? (primaryAdhocIdUsed ?? adhocAlloc?.id ?? null) : null,
      adhocHoldAmount: evaluation.adhocHoldAmount,
      adhocHoldBreakdown,
      usesAdhoc: evaluation.usesAdhoc,
      adhocApprovalStage: evaluation.requiresPrAdhocApproval ? ("PR" as const) : null,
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

    const adhocSummaryText = evaluation.usesAdhoc
      ? ` (termasuk penggunaan Ad-hoc ${formatIDR(evaluation.adhocHoldAmount)} — approval Ad-hoc diproses di tahap PR)`
      : "";

    queueEmailOutbox(data, {
      to: session.email,
      subject: `[E-Procurement Calpadia] Pengajuan Penggunaan Budget ${planCode} (Budget Hold)`,
      bodyText: `Pengajuan rencana belanja "${input.title}" pada pos "${chosenBudgetName}" (${cc.code} / ${input.budgetType}) sebesar ${formatIDR(input.estimatedAmount)}${adhocSummaryText} berhasil disimpan dengan status Dalam Pengajuan Budget (Budget Hold).`,
      actionUrl: "/budgeting",
      meta: { planCode },
    });

    const primaryUid = getBudgetUid(isAdhocOnly ? adhocAlloc : selectedRegularAlloc);
    const adhocUidsUsed = adhocHoldBreakdown
      .map((b) => {
        const a = data.budgetAllocations.find((x) => x.id === b.allocationId);
        return `UID ${getBudgetUid(a)} (${formatIDR(b.amount)})`;
      })
      .join(", ");
    const actorLabel = `${session.fullName} (@${session.username})`;

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "CREATE_BUDGET_HOLD",
      entityType: "BUDGET_PLAN",
      entityId: plan.id,
      newValues: {
        planCode,
        primaryUid,
        budgetName: chosenBudgetName,
        estimatedAmount: input.estimatedAmount,
        regularHoldAmount: evaluation.regularHoldAmount,
        adhocHoldAmount: evaluation.adhocHoldAmount,
        usesAdhoc: evaluation.usesAdhoc,
        balanceAfter: primaryBalanceAfter,
      },
      notes: `${actorLabel} mengajukan Budget Hold ${planCode} sebesar ${formatIDR(input.estimatedAmount)} dari UID ${primaryUid} (${cc.code} · "${chosenBudgetName}")${adhocUidsUsed ? ` + Ad-hoc ${adhocUidsUsed}` : ""}; sisa saldo saat ini ${formatIDR(primaryBalanceAfter)}.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        data: plan,
        message: evaluation.usesAdhoc
          ? `Budget Hold ${planCode} berhasil (${formatIDR(input.estimatedAmount)}, termasuk Ad-hoc ${formatIDR(evaluation.adhocHoldAmount)} · Approval di PR).`
          : `Budget Hold ${planCode} berhasil pada pos "${chosenBudgetName}". Sisa pos: ${formatIDR(primaryBalanceAfter)}.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
