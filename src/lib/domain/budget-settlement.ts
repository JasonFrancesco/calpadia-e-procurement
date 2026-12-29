import crypto from "node:crypto";
import {
  computeRemainingBudget,
  getScopedAdhocAllocationsByPriority,
  isAdhocAllocation,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import {
  getBudgetUid,
  type BudgetAllocationRecord,
  type BudgetPlanRecord,
  type PurchaseRequisitionRecord,
  type EprocStoreData,
} from "@/lib/store";

interface ResolvedHoldBreakdown {
  regularAlloc: BudgetAllocationRecord | null;
  heldRegular: number;
  adhocBuckets: { alloc: BudgetAllocationRecord; amount: number }[];
  heldAdhocTotal: number;
}

/**
 * Mengurai komposisi Budget Hold milik sebuah BudgetPlanRecord secara presisi
 * (pos reguler + rincian kantong Ad-hoc 1 lingkup), kompatibel dengan data lama.
 */
export function resolvePlanHeldBreakdown(
  data: EprocStoreData,
  plan: BudgetPlanRecord,
): ResolvedHoldBreakdown {
  const primaryAlloc =
    data.budgetAllocations.find((a) => a.id === plan.budgetAllocationId) ?? null;
  const heldAdhocTotal = Math.max(0, plan.adhocHoldAmount ?? 0);
  const isAdhocOnly = Boolean(
    primaryAlloc &&
      isAdhocAllocation(primaryAlloc) &&
      plan.adhocAllocationId === primaryAlloc.id,
  );
  const heldRegular =
    typeof plan.regularHoldAmount === "number"
      ? Math.max(0, plan.regularHoldAmount)
      : isAdhocOnly
        ? 0
        : Math.max(0, plan.estimatedAmount - heldAdhocTotal);
  const regularAlloc = isAdhocOnly ? null : primaryAlloc;

  const adhocBuckets: { alloc: BudgetAllocationRecord; amount: number }[] = [];
  if (plan.adhocHoldBreakdown && plan.adhocHoldBreakdown.length > 0) {
    for (const item of plan.adhocHoldBreakdown) {
      if (item.amount <= 0) continue;
      const alloc = data.budgetAllocations.find((a) => a.id === item.allocationId);
      if (alloc) {
        adhocBuckets.push({ alloc, amount: item.amount });
      }
    }
  } else if (heldAdhocTotal > 0) {
    const planCc = data.costCenters.find((c) => c.id === plan.costCenterId);
    const primaryAdhoc = plan.adhocAllocationId
      ? data.budgetAllocations.find((a) => a.id === plan.adhocAllocationId)
      : undefined;
    const scopedOthers = planCc
      ? getScopedAdhocAllocationsByPriority({
          costCenters: data.costCenters,
          budgetAllocations: data.budgetAllocations,
          targetCc: planCc,
          fiscalYear: plan.plannedYear,
        }).allOrdered.filter((a) => a.id !== primaryAdhoc?.id && a.heldAmount > 0)
      : [];

    const orderedCandidates = [
      ...(primaryAdhoc ? [primaryAdhoc] : []),
      ...scopedOthers,
    ];

    let rem = heldAdhocTotal;
    for (const cand of orderedCandidates) {
      if (rem <= 0) break;
      const take = Math.min(Math.max(0, cand.heldAmount), rem);
      if (take > 0) {
        adhocBuckets.push({ alloc: cand, amount: take });
        rem -= take;
      }
    }
    // Fallback jika primaryAdhoc ada namun heldAmount sudah 0 (menjaga konsistensi data lama)
    if (rem > 0 && primaryAdhoc) {
      const existing = adhocBuckets.find((b) => b.alloc.id === primaryAdhoc.id);
      if (existing) existing.amount += rem;
      else adhocBuckets.push({ alloc: primaryAdhoc, amount: rem });
    }
  }

  return {
    regularAlloc,
    heldRegular,
    adhocBuckets,
    heldAdhocTotal,
  };
}

/**
 * Menyelesaikan Budget Hold ketika PR disetujui final (PR_APPROVED) — baik lewat
 * E-Proc auto-finalization maupun Matrix Approval terakhir.
 *
 * Aturan:
 * 1. Seluruh hold awal (`heldRegular + heldAdhocTotal`) dilepas dari `heldAmount`.
 * 2. `realizedAmount` ("Budget Hold : PR Disetujui") diisi tepat mengikuti `pr.estimatedAmount`.
 *    Pemakaian memprioritaskan pos Reguler lebih dulu; Ad-hoc hanya dipakai untuk sisanya.
 * 3. Jika `pr.estimatedAmount < hold awal`, selisihnya otomatis kembali ke Sisa Anggaran Real-Time.
 * 4. `plan.estimatedAmount`, `regularHoldAmount`, `adhocHoldAmount`, dan `adhocHoldBreakdown`
 *    ikut diperbarui mengikuti nominal final PR (sementara `initialHoldAmount` menyimpan hold awal).
 */
export function settleBudgetHoldOnPrApproved(params: {
  data: EprocStoreData;
  plan: BudgetPlanRecord;
  pr: PurchaseRequisitionRecord;
  actorUsername: string;
  now: string;
}):
  | {
      ok: true;
      finalPrAmount: number;
      realizedRegular: number;
      realizedAdhoc: number;
      releasedSurplus: number;
    }
  | {
      ok: false;
      status: 400 | 409;
      error: string;
      insufficientBudget?: boolean;
    } {
  const { data, plan, pr, actorUsername, now } = params;

  if (plan.status === "CANCELLED" || plan.status === "RELEASED") {
    return {
      ok: false,
      status: 409,
      error:
        "Budget Hold terkait PR ini sudah dibatalkan atau dilepaskan sehingga PR tidak dapat disetujui.",
    };
  }

  const breakdown = resolvePlanHeldBreakdown(data, plan);
  const { regularAlloc, heldRegular, adhocBuckets, heldAdhocTotal } = breakdown;

  if (!regularAlloc && adhocBuckets.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "Alokasi anggaran terkait PR tidak ditemukan saat validasi final.",
    };
  }

  const finalPrAmount = Math.max(0, Math.round(pr.estimatedAmount));
  const totalHeldForPlan = heldRegular + heldAdhocTotal;

  if (finalPrAmount > totalHeldForPlan) {
    return {
      ok: false,
      status: 409,
      error: `Nominal PR (${formatIDR(finalPrAmount)}) melebihi Budget Hold yang dikunci (${formatIDR(totalHeldForPlan)}). PR dikembalikan untuk revisi.`,
      insufficientBudget: true,
    };
  }

  const regAvailableWithHold = regularAlloc
    ? computeRemainingBudget(regularAlloc) + heldRegular
    : 0;
  const adhocAvailableWithHold = adhocBuckets.reduce(
    (sum, b) => sum + computeRemainingBudget(b.alloc) + b.amount,
    0,
  );
  if (finalPrAmount > regAvailableWithHold + adhocAvailableWithHold) {
    return {
      ok: false,
      status: 409,
      error: "Sisa anggaran tidak mencukupi saat validasi final. PR dikembalikan untuk revisi.",
      insufficientBudget: true,
    };
  }

  // Realisasi mengikuti nominal PR: prioritaskan Reguler dulu, baru Ad-hoc untuk kekurangannya
  const realizedRegular = Math.min(heldRegular, finalPrAmount);
  const surplusRegular = Math.max(0, heldRegular - realizedRegular);
  const realizedAdhocTarget = Math.max(0, finalPrAmount - realizedRegular);
  const surplusAdhocTotal = Math.max(0, heldAdhocTotal - realizedAdhocTarget);
  const releasedSurplus = surplusRegular + surplusAdhocTotal;

  const planCc = data.costCenters.find((c) => c.id === plan.costCenterId);

  if (regularAlloc && heldRegular > 0) {
    const releaseFromHeld = Math.min(regularAlloc.heldAmount, heldRegular);
    regularAlloc.heldAmount = Math.max(0, regularAlloc.heldAmount - releaseFromHeld);
    regularAlloc.realizedAmount += realizedRegular;
    regularAlloc.updatedAt = now;

    const surplusNote =
      surplusRegular > 0
        ? `, selisih hold ${formatIDR(surplusRegular)} dikembalikan ke Sisa Anggaran`
        : "";
    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: regularAlloc.id,
      budgetPlanId: plan.id,
      costCenterCode: planCc?.code ?? "-",
      budgetType: regularAlloc.budgetType,
      movementType: "UPGRADE_HOLD",
      amountDelta: surplusRegular,
      balanceAfter: computeRemainingBudget(regularAlloc),
      notes: `Upgrade status Budget Hold UID ${getBudgetUid(regularAlloc)} ke PR Disetujui (${pr.prNumber}): realisasi ${formatIDR(realizedRegular)}${surplusNote}`,
      actorUsername,
      createdAt: now,
    });
  }

  let remainingAdhocToRealize = realizedAdhocTarget;
  const realizedAdhocBreakdown: { allocationId: string; amount: number }[] = [];

  for (const bucket of adhocBuckets) {
    const releaseFromHeld = Math.min(bucket.alloc.heldAmount, bucket.amount);
    const realizeThis = Math.min(bucket.amount, remainingAdhocToRealize);
    const surplusThis = Math.max(0, bucket.amount - realizeThis);

    bucket.alloc.heldAmount = Math.max(0, bucket.alloc.heldAmount - releaseFromHeld);
    bucket.alloc.realizedAmount += realizeThis;
    bucket.alloc.updatedAt = now;
    remainingAdhocToRealize -= realizeThis;

    if (realizeThis > 0) {
      realizedAdhocBreakdown.push({
        allocationId: bucket.alloc.id,
        amount: realizeThis,
      });
    }

    const ownerCc = data.costCenters.find((c) => c.id === bucket.alloc.costCenterId);
    const surplusNote =
      surplusThis > 0
        ? `, selisih hold Ad-hoc ${formatIDR(surplusThis)} dikembalikan ke Sisa Ad-hoc`
        : "";
    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: bucket.alloc.id,
      budgetPlanId: plan.id,
      costCenterCode: ownerCc?.code ?? planCc?.code ?? "-",
      budgetType: "ADHOC",
      movementType: "UPGRADE_HOLD",
      amountDelta: surplusThis,
      balanceAfter: computeRemainingBudget(bucket.alloc),
      notes: `Upgrade Budget Hold Ad-hoc UID ${getBudgetUid(bucket.alloc)} ke PR Disetujui (${pr.prNumber}): realisasi ${formatIDR(realizeThis)}${surplusNote}`,
      actorUsername,
      createdAt: now,
    });
  }

  if (typeof plan.initialHoldAmount !== "number") {
    plan.initialHoldAmount = plan.estimatedAmount;
  }
  plan.estimatedAmount = finalPrAmount;
  plan.regularHoldAmount = realizedRegular;
  plan.adhocHoldAmount = realizedAdhocTarget;
  plan.adhocHoldBreakdown = realizedAdhocBreakdown;
  plan.usesAdhoc = realizedAdhocTarget > 0;
  if (realizedAdhocTarget === 0) {
    plan.adhocAllocationId = null;
  }
  plan.status = "PR_APPROVED";
  plan.updatedAt = now;

  return {
    ok: true,
    finalPrAmount,
    realizedRegular,
    realizedAdhoc: realizedAdhocTarget,
    releasedSurplus,
  };
}

/**
 * Melepaskan seluruh Budget Hold (Reguler + seluruh kantong Ad-hoc 1 lingkup)
 * saat pengajuan dibatalkan (CANCEL) atau PR ditolak permanen (REJECT).
 */
export function releaseBudgetHold(params: {
  data: EprocStoreData;
  plan: BudgetPlanRecord;
  movementType: "RELEASE_CANCEL" | "RELEASE_REJECT";
  nextStatus: "CANCELLED" | "RELEASED";
  reasonNote: string;
  actorUsername: string;
  now: string;
}): { releasedTotal: number; balanceAfter: number } {
  const { data, plan, movementType, nextStatus, reasonNote, actorUsername, now } = params;
  const { regularAlloc, heldRegular, adhocBuckets } = resolvePlanHeldBreakdown(data, plan);
  const planCc = data.costCenters.find((c) => c.id === plan.costCenterId);

  let balanceAfter = 0;
  let releasedTotal = 0;

  if (regularAlloc && heldRegular > 0) {
    const releaseAmt = Math.min(regularAlloc.heldAmount, heldRegular);
    regularAlloc.heldAmount = Math.max(0, regularAlloc.heldAmount - releaseAmt);
    regularAlloc.updatedAt = now;
    balanceAfter = computeRemainingBudget(regularAlloc);
    releasedTotal += heldRegular;

    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: regularAlloc.id,
      budgetPlanId: plan.id,
      costCenterCode: planCc?.code ?? "-",
      budgetType: regularAlloc.budgetType,
      movementType,
      amountDelta: heldRegular,
      balanceAfter,
      notes: reasonNote,
      actorUsername,
      createdAt: now,
    });
  }

  for (const bucket of adhocBuckets) {
    if (bucket.amount <= 0) continue;
    const releaseAmt = Math.min(bucket.alloc.heldAmount, bucket.amount);
    bucket.alloc.heldAmount = Math.max(0, bucket.alloc.heldAmount - releaseAmt);
    bucket.alloc.updatedAt = now;
    const adhocBalanceAfter = computeRemainingBudget(bucket.alloc);
    if (heldRegular === 0) balanceAfter = adhocBalanceAfter;
    releasedTotal += bucket.amount;

    const ownerCc = data.costCenters.find((c) => c.id === bucket.alloc.costCenterId);
    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: bucket.alloc.id,
      budgetPlanId: plan.id,
      costCenterCode: ownerCc?.code ?? planCc?.code ?? "-",
      budgetType: "ADHOC",
      movementType,
      amountDelta: bucket.amount,
      balanceAfter: adhocBalanceAfter,
      notes: `${reasonNote} (Ad-hoc)`,
      actorUsername,
      createdAt: now,
    });
  }

  plan.status = nextStatus;
  plan.updatedAt = now;

  return { releasedTotal, balanceAfter };
}
