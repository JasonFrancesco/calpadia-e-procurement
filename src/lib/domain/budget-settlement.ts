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

  // Jika plan masih mode deferred-hold (belum aktif hold-nya), aktifkan hold dulu sesuai nominal PR
  if (plan.holdActivated === false) {
    const activated = applyOrUpdateBudgetHoldOnPrSubmit({
      data,
      plan,
      prEstimatedAmount: pr.estimatedAmount,
      prNumber: pr.prNumber ?? plan.planCode,
      actorUsername,
      now,
    });
    if (!activated.ok) {
      return activated;
    }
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

  // Realisasi mengikuti nominal PR: utamakan Mata Anggaran reguler (CapEx/OpEx) terlebih dahulu,
  // Ad-hoc hanya dipakai untuk kekurangan di atas sisa Reguler (jika masih muat di Reguler, Ad-hoc tetap utuh).
  const realizedRegular = Math.min(heldRegular, finalPrAmount);
  const realizedAdhocTarget = Math.max(0, finalPrAmount - realizedRegular);
  const surplusRegular = Math.max(0, heldRegular - realizedRegular);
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
 * Mengaktifkan atau memperbarui Budget Hold secara real-time saat Requestor melakukan Submit / Re-submit PR.
 * - Jika plan sebelumnya sudah memiliki hold aktif (resubmit setelah revisi atau data legacy),
 *   hold lama dilepas terlebih dahulu lalu diganti tepat sebesar `prEstimatedAmount`.
 * - Prioritas pemotongan: Mata Anggaran reguler terlebih dahulu, lalu kekurangannya dari Ad-hoc
 *   (maksimal sebesar `plannedAdhocAmount` bila ditentukan pada form Ajukan Penggunaan Budget).
 * - Mengembalikan error hard-block bila melebihi plafon modal BPL atau Sisa Anggaran real-time saat ini.
 */
export function applyOrUpdateBudgetHoldOnPrSubmit(params: {
  data: EprocStoreData;
  plan: BudgetPlanRecord;
  prEstimatedAmount: number;
  prNumber: string;
  actorUsername: string;
  now: string;
}):
  | {
      ok: true;
      heldRegular: number;
      heldAdhoc: number;
      adhocBreakdown: { allocationId: string; amount: number }[];
    }
  | {
      ok: false;
      status: 400 | 409;
      error: string;
      insufficientBudget?: boolean;
    } {
  const { data, plan, prEstimatedAmount, prNumber, actorUsername, now } = params;

  if (plan.status === "CANCELLED" || plan.status === "RELEASED") {
    return {
      ok: false,
      status: 409,
      error:
        "Rencana Belanja terkait PR ini sudah dibatalkan atau dilepaskan. Ajukan budget baru terlebih dahulu.",
    };
  }

  const targetAmount = Math.max(0, Math.round(prEstimatedAmount));
  const planModal = plan.initialHoldAmount ?? plan.estimatedAmount;
  if (targetAmount > planModal) {
    return {
      ok: false,
      status: 400,
      error: `HARD BLOCK ANGGARAN: Total estimasi PR (${formatIDR(targetAmount)}) melebihi modal Rencana Belanja (${formatIDR(planModal)}).`,
    };
  }

  const hadActiveHold = plan.holdActivated !== false;
  const prevBreakdown = hadActiveHold ? resolvePlanHeldBreakdown(data, plan) : null;
  const prevHeldRegular = prevBreakdown ? prevBreakdown.heldRegular : 0;
  const prevHeldAdhocById = new Map<string, number>();
  if (prevBreakdown) {
    for (const b of prevBreakdown.adhocBuckets) {
      prevHeldAdhocById.set(
        b.alloc.id,
        (prevHeldAdhocById.get(b.alloc.id) ?? 0) + b.amount,
      );
    }
  }

  const primaryAlloc =
    data.budgetAllocations.find((a) => a.id === plan.budgetAllocationId) ?? null;
  const regularAlloc =
    primaryAlloc && !isAdhocAllocation(primaryAlloc) ? primaryAlloc : null;
  const planCc = data.costCenters.find((c) => c.id === plan.costCenterId);

  const orderedAdhocAllocs = planCc
    ? getScopedAdhocAllocationsByPriority({
        costCenters: data.costCenters,
        budgetAllocations: data.budgetAllocations,
        targetCc: planCc,
        fiscalYear: plan.plannedYear,
      }).allOrdered
    : [];

  // Hitung ketersediaan real-time (dengan memperhitungkan hold lama milik plan ini yang akan dilepas)
  const effectiveRegularAvail = regularAlloc
    ? Math.max(0, computeRemainingBudget(regularAlloc) + prevHeldRegular)
    : 0;
  const effectiveAdhocAvailById = new Map<string, number>();
  let totalEffectiveAdhocAvail = 0;
  for (const a of orderedAdhocAllocs) {
    const avail = Math.max(
      0,
      computeRemainingBudget(a) + (prevHeldAdhocById.get(a.id) ?? 0),
    );
    effectiveAdhocAvailById.set(a.id, avail);
    totalEffectiveAdhocAvail += avail;
  }

  const adhocCap =
    typeof plan.plannedAdhocAmount === "number"
      ? Math.max(0, plan.plannedAdhocAmount)
      : plan.holdActivated === false
        ? 0
        : totalEffectiveAdhocAvail;
  const usableAdhoc = Math.min(adhocCap, totalEffectiveAdhocAvail);
  const maxRealTimeAllowed = effectiveRegularAvail + usableAdhoc;

  if (targetAmount > maxRealTimeAllowed) {
    const adhocNote =
      adhocCap > 0
        ? ` (Sisa Mata Anggaran ${formatIDR(effectiveRegularAvail)} + Nominal Ad-hoc tersedia ${formatIDR(usableAdhoc)})`
        : ` (Sisa Mata Anggaran ${formatIDR(effectiveRegularAvail)})`;
    return {
      ok: false,
      status: 400,
      insufficientBudget: true,
      error: `HARD BLOCK ANGGARAN: Total estimasi PR (${formatIDR(targetAmount)}) melebihi Sisa Anggaran real-time yang tersedia saat ini sebesar ${formatIDR(maxRealTimeAllowed)}${adhocNote}.`,
    };
  }

  // 1) Lepas hold lama milik plan ini terlebih dahulu (jika ada) agar tidak terjadi double-hold
  if (prevBreakdown) {
    if (prevBreakdown.regularAlloc && prevBreakdown.heldRegular > 0) {
      const releaseAmt = Math.min(
        prevBreakdown.regularAlloc.heldAmount,
        prevBreakdown.heldRegular,
      );
      prevBreakdown.regularAlloc.heldAmount = Math.max(
        0,
        prevBreakdown.regularAlloc.heldAmount - releaseAmt,
      );
      prevBreakdown.regularAlloc.updatedAt = now;
    }
    for (const b of prevBreakdown.adhocBuckets) {
      if (b.amount <= 0) continue;
      const releaseAmt = Math.min(b.alloc.heldAmount, b.amount);
      b.alloc.heldAmount = Math.max(0, b.alloc.heldAmount - releaseAmt);
      b.alloc.updatedAt = now;
    }
  }

  // 2) Kunci hold baru tepat sebesar targetAmount.
  // Prioritas pemakaian: habiskan Mata Anggaran reguler (CapEx/OpEx) lebih dulu,
  // BARU kekurangannya mengambil dari Ad-hoc secara real-time (maksimal sebesar Nominal Ad-hoc yang diajukan).
  // Jika nilai PR lebih kecil dari hold awal saat Simpan, selisihnya otomatis dikembalikan ke pos masing-masing.
  const needRegular = Math.min(effectiveRegularAvail, targetAmount);
  const needAdhoc = Math.max(0, targetAmount - needRegular);

  if (regularAlloc && (needRegular > 0 || prevHeldRegular > 0)) {
    regularAlloc.heldAmount += needRegular;
    regularAlloc.updatedAt = now;
    const netRegDelta = prevHeldRegular - needRegular;
    const regNotes = hadActiveHold
      ? netRegDelta > 0
        ? `Penyesuaian Submit PR ${prNumber} pada UID ${getBudgetUid(regularAlloc)} (${regularAlloc.budgetName}): terpakai ${formatIDR(needRegular)}, selisih hold ${formatIDR(netRegDelta)} dikembalikan ke Sisa Anggaran`
        : netRegDelta < 0
          ? `Penambahan Hold Submit PR ${prNumber} pada UID ${getBudgetUid(regularAlloc)} (${regularAlloc.budgetName}): total hold ${formatIDR(needRegular)}`
          : `Konfirmasi Hold Submit PR ${prNumber} pada UID ${getBudgetUid(regularAlloc)} (${regularAlloc.budgetName}): ${formatIDR(needRegular)}`
      : `Budget Hold Submit PR ${prNumber} pada UID ${getBudgetUid(regularAlloc)} (${regularAlloc.budgetName}): ${formatIDR(needRegular)}`;

    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: regularAlloc.id,
      budgetPlanId: plan.id,
      costCenterCode: planCc?.code ?? "-",
      budgetType: regularAlloc.budgetType,
      movementType: "HOLD",
      amountDelta: hadActiveHold ? netRegDelta : -needRegular,
      balanceAfter: computeRemainingBudget(regularAlloc),
      notes: regNotes,
      actorUsername,
      createdAt: now,
    });
  }

  const newAdhocBreakdown: { allocationId: string; amount: number }[] = [];
  const newHeldAdhocById = new Map<string, number>();
  let remAdhoc = needAdhoc;
  for (const cand of orderedAdhocAllocs) {
    if (remAdhoc <= 0) break;
    const avail = Math.max(0, computeRemainingBudget(cand));
    if (avail <= 0) continue;
    const take = Math.min(avail, remAdhoc);
    cand.heldAmount += take;
    cand.updatedAt = now;
    newAdhocBreakdown.push({ allocationId: cand.id, amount: take });
    newHeldAdhocById.set(cand.id, take);
    remAdhoc -= take;
  }

  // Catat mutasi ledger untuk setiap kantong Ad-hoc yang berubah (terpakai atau dikembalikan)
  const touchedAdhocIds = new Set<string>([
    ...prevHeldAdhocById.keys(),
    ...newHeldAdhocById.keys(),
  ]);
  for (const allocId of touchedAdhocIds) {
    const cand = data.budgetAllocations.find((a) => a.id === allocId);
    if (!cand) continue;
    const prevAmt = prevHeldAdhocById.get(allocId) ?? 0;
    const newAmt = newHeldAdhocById.get(allocId) ?? 0;
    const netDelta = prevAmt - newAmt;
    if (hadActiveHold && netDelta === 0 && newAmt === 0) continue;
    const ownerCc = data.costCenters.find((c) => c.id === cand.costCenterId);
    const adhocNotes = hadActiveHold
      ? netDelta > 0
        ? `Penyesuaian Ad-hoc Submit PR ${prNumber} pada UID ${getBudgetUid(cand)} (${ownerCc?.code ?? "-"}): terpakai ${formatIDR(newAmt)}, selisih hold ${formatIDR(netDelta)} dikembalikan ke Sisa Ad-hoc`
        : netDelta < 0
          ? `Penambahan Hold Ad-hoc Submit PR ${prNumber} pada UID ${getBudgetUid(cand)} (${ownerCc?.code ?? "-"}): total hold ${formatIDR(newAmt)}`
          : `Konfirmasi Hold Ad-hoc Submit PR ${prNumber} pada UID ${getBudgetUid(cand)} (${ownerCc?.code ?? "-"}): ${formatIDR(newAmt)}`
      : `Budget Hold Ad-hoc Submit PR ${prNumber} pada UID ${getBudgetUid(cand)} (${ownerCc?.code ?? "-"}): ${formatIDR(newAmt)}`;

    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: cand.id,
      budgetPlanId: plan.id,
      costCenterCode: ownerCc?.code ?? planCc?.code ?? "-",
      budgetType: "ADHOC",
      movementType: "HOLD",
      amountDelta: hadActiveHold ? netDelta : -newAmt,
      balanceAfter: computeRemainingBudget(cand),
      notes: adhocNotes,
      actorUsername,
      createdAt: now,
    });
  }

  if (typeof plan.initialHoldAmount !== "number") {
    plan.initialHoldAmount = plan.estimatedAmount;
  }
  plan.holdActivated = true;
  plan.regularHoldAmount = needRegular;
  plan.adhocHoldAmount = needAdhoc;
  plan.adhocHoldBreakdown = newAdhocBreakdown;
  plan.adhocAllocationId = newAdhocBreakdown[0]?.allocationId ?? null;
  plan.usesAdhoc = needAdhoc > 0;
  plan.adhocApprovalStage = needAdhoc > 0 ? "PR" : null;
  plan.status = "USED_IN_PR";
  plan.updatedAt = now;

  return {
    ok: true,
    heldRegular: needRegular,
    heldAdhoc: needAdhoc,
    adhocBreakdown: newAdhocBreakdown,
  };
}

/**
 * Melepaskan seluruh Budget Hold (Reguler + seluruh kantong Ad-hoc 1 lingkup)
 * saat pengajuan dibatalkan (CANCEL) atau PR ditolak permanen (REJECT).
 * Dana kembali ke masing-masing pos (Reguler -> Reguler, Ad-hoc -> Ad-hoc asalnya).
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

  // Jika plan belum pernah mengaktifkan hold (belum pernah Submit PR), cukup ubah status tanpa mengurangi heldAmount
  if (plan.holdActivated === false) {
    const primaryAlloc = data.budgetAllocations.find((a) => a.id === plan.budgetAllocationId);
    plan.status = nextStatus;
    plan.regularHoldAmount = 0;
    plan.adhocHoldAmount = 0;
    plan.adhocHoldBreakdown = [];
    plan.updatedAt = now;
    return {
      releasedTotal: 0,
      balanceAfter: primaryAlloc ? computeRemainingBudget(primaryAlloc) : 0,
    };
  }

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
      notes: `${reasonNote} — dikembalikan ke UID ${getBudgetUid(regularAlloc)} (${regularAlloc.budgetName})`,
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
      notes: `${reasonNote} — dikembalikan ke Ad-hoc UID ${getBudgetUid(bucket.alloc)} (${ownerCc?.code ?? "-"})`,
      actorUsername,
      createdAt: now,
    });
  }

  plan.status = nextStatus;
  plan.holdActivated = false;
  plan.regularHoldAmount = 0;
  plan.adhocHoldAmount = 0;
  plan.adhocHoldBreakdown = [];
  plan.updatedAt = now;

  return { releasedTotal, balanceAfter };
}
