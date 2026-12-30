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
  estimatedAmount: z.coerce.number().min(0).optional(),
  requestedAdhocAmount: z.coerce.number().min(0, "Nominal Ad-hoc tidak boleh negatif.").optional().default(0),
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

    // Kunci antrean 1-per-1: jika Mata Anggaran ini sedang punya pengajuan tersimpan yang menunggu Submit PR,
    // blokir pengajuan baru sampai Requestor sebelumnya melakukan Submit PR atau membatalkan pengajuan tersebut.
    const blockingPendingPlan = selectedRegularAlloc
      ? data.budgetPlans.find(
          (p) =>
            p.budgetAllocationId === selectedRegularAlloc.id &&
            p.status === "HOLD_BUDGET_SUBMITTED",
        )
      : undefined;

    if (blockingPendingPlan) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          code: "BUDGET_ON_HOLD_LOCKED",
          error: `BUDGET ON HOLD: Mata Anggaran "${selectedRegularAlloc?.budgetName ?? "-"}" sedang dipakai oleh ${blockingPendingPlan.createdByName} (${blockingPendingPlan.planCode} — ${blockingPendingPlan.title}) dan menunggu Submit PR. Pengajuan baru dikunci sementara hingga PR tersebut di-submit atau dibatalkan.`,
        },
      };
    }

    const regularRemaining = selectedRegularAlloc
      ? Math.max(0, computeRemainingBudget(selectedRegularAlloc))
      : 0;
    const requestedAdhoc = Math.max(0, Math.round(Number(input.requestedAdhocAmount ?? 0)));

    if (requestedAdhoc > adhocRemaining) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          code: "BUDGET_EXCEEDED",
          error: `HARD BLOCK: Nominal Ad-hoc (${formatIDR(requestedAdhoc)}) melebihi Sisa Ad-hoc tersedia (${formatIDR(adhocRemaining)}).`,
        },
      };
    }

    const totalModalAmount = regularRemaining + requestedAdhoc;
    if (totalModalAmount <= 0) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          code: "BUDGET_EXCEEDED",
          error: `HARD BLOCK: Sisa Anggaran pada pos "${selectedRegularAlloc?.budgetName ?? "-"}" adalah Rp 0 dan Nominal Ad-hoc Rp 0. Pengajuan tidak dapat disimpan.`,
        },
      };
    }

    const now = new Date().toISOString();
    const planCode = `BPL-${resolvedYear}-${String(data.budgetPlans.length + 1).padStart(4, "0")}`;
    const planId = crypto.randomUUID();
    const chosenBudgetName = isAdhocOnly
      ? adhocAlloc?.budgetName ?? `Ad-hoc ${input.budgetType}`
      : selectedRegularAlloc!.budgetName;

    // Deferred Hold: saat Simpan Pengajuan Budget, saldo real-time BELUM dipotong.
    // Pengurangan & Budget Hold real-time baru terjadi ketika Requestor Submit PR.
    const plan = {
      id: planId,
      planCode,
      budgetAllocationId: isAdhocOnly ? adhocAlloc!.id : selectedRegularAlloc!.id,
      budgetName: chosenBudgetName,
      costCenterId: cc.id,
      budgetType: input.budgetType,
      title: input.title,
      estimatedAmount: totalModalAmount,
      initialHoldAmount: totalModalAmount,
      plannedAdhocAmount: requestedAdhoc,
      holdActivated: false,
      regularHoldAmount: 0,
      adhocAllocationId: requestedAdhoc > 0 ? (adhocAlloc?.id ?? null) : null,
      adhocHoldAmount: 0,
      adhocHoldBreakdown: [] as { allocationId: string; amount: number }[],
      usesAdhoc: requestedAdhoc > 0,
      adhocApprovalStage: requestedAdhoc > 0 ? ("PR" as const) : null,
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

    const adhocSummaryText =
      requestedAdhoc > 0
        ? ` + Nominal Ad-hoc ${formatIDR(requestedAdhoc)} (total plafon ${formatIDR(totalModalAmount)})`
        : "";

    queueEmailOutbox(data, {
      to: session.email,
      subject: `[E-Procurement Calpadia] Rencana Penggunaan Budget ${planCode} Tersimpan`,
      bodyText: `Rencana belanja "${input.title}" pada pos "${chosenBudgetName}" (${cc.code} / ${input.budgetType}) dengan Sisa Anggaran ${formatIDR(regularRemaining)}${adhocSummaryText} berhasil disimpan. Saldo akan dipotong secara real-time saat PR di-submit.`,
      actionUrl: "/pr",
      meta: { planCode },
    });

    const primaryUid = getBudgetUid(isAdhocOnly ? adhocAlloc : selectedRegularAlloc);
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
        modalAmount: totalModalAmount,
        regularRemainingSnapshot: regularRemaining,
        plannedAdhocAmount: requestedAdhoc,
        holdActivated: false,
      },
      notes: `${actorLabel} menyimpan rencana penggunaan budget ${planCode} pada UID ${primaryUid} (${cc.code} · "${chosenBudgetName}") dengan Sisa Anggaran ${formatIDR(regularRemaining)}${adhocSummaryText}; saldo real-time akan berkurang saat PR di-submit.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        data: plan,
        message: `Rencana penggunaan budget ${planCode} berhasil disimpan (Sisa Anggaran ${formatIDR(regularRemaining)}${adhocSummaryText}). Saldo real-time akan berkurang saat PR di-submit.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
