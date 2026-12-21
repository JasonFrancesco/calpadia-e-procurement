import type {
  BudgetAllocationRecord,
  BudgetPlanRecord,
  CostCenterBatchEditProposal,
  CostCenterBatchRecord,
  CostCenterLevelType,
  CostCenterRecord,
} from "@/lib/store";

export const ACTIVE_HOLD_PLAN_STATUSES = new Set<BudgetPlanRecord["status"]>([
  "HOLD_BUDGET_SUBMITTED",
  "USED_IN_PR",
  "PR_APPROVED",
]);

export function normalizeHierarchySegment(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/\s+/g, " ");
}

export function normalizeKeySegment(raw: string | null | undefined): string {
  return normalizeHierarchySegment(raw).toLowerCase();
}

export function buildCostCenterPath(
  unitName: string,
  subUnitName?: string | null,
  subSubUnitName?: string | null,
): string {
  const parts = [
    normalizeHierarchySegment(unitName),
    normalizeHierarchySegment(subUnitName),
    normalizeHierarchySegment(subSubUnitName),
  ].filter(Boolean);
  return parts.join(" > ");
}

export function buildHierarchyKey(
  unitName: string,
  subUnitName?: string | null,
  subSubUnitName?: string | null,
): string {
  return [
    normalizeKeySegment(unitName),
    normalizeKeySegment(subUnitName),
    normalizeKeySegment(subSubUnitName),
  ].join("::");
}

const ABBR_STOP_WORDS = new Set(["of", "and", "the", "dan", "di", "ke", "untuk", "for"]);

export function deriveCostCenterAbbr(name: string): string {
  const cleaned = normalizeHierarchySegment(name).replace(/[^a-zA-Z0-9\s]/g, " ");
  const rawWords = cleaned.split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return "XX";

  const meaningful = rawWords.filter((w) => !ABBR_STOP_WORDS.has(w.toLowerCase()));
  const words = meaningful.length > 0 ? meaningful : rawWords;

  if (words.length === 1) {
    const w = words[0].toUpperCase();
    return w.length <= 3 ? w : w.slice(0, 3);
  }

  // 2+ kata: ambil huruf awal tiap kata (maks 4 huruf)
  return words
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 4);
}

export function generateNextCostCenterCode(
  existingCodes: Iterable<string>,
): string {
  let maxNum = 0;
  const used = new Set<string>();
  for (const code of existingCodes) {
    const upper = code.trim().toUpperCase();
    used.add(upper);
    // Cocokkan prefix CC-01, CC-0001, CC-01-IT, dll.
    const match = /^CC-(\d+)(?:-|$)/.exec(upper);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  let next = maxNum + 1;
  let candidate = `CC-${String(next).padStart(2, "0")}`;
  while (used.has(candidate)) {
    next += 1;
    candidate = `CC-${String(next).padStart(2, "0")}`;
  }
  return candidate;
}

export function generateHierarchicalCostCenterCode(params: {
  existingCodes: Iterable<string>;
  levelType: CostCenterLevelType;
  ownName: string;
  parentCode?: string | null;
}): string {
  const used = new Set<string>();
  for (const code of params.existingCodes) {
    used.add(code.trim().toUpperCase());
  }

  if (params.levelType === "UNIT" || !params.parentCode) {
    return generateNextCostCenterCode(used);
  }

  const parentUpper = params.parentCode.trim().toUpperCase();
  const abbr = deriveCostCenterAbbr(params.ownName);
  const base = `${parentUpper}-${abbr}`;

  if (!used.has(base)) {
    return base;
  }

  let suffix = 2;
  let candidate = `${base}${suffix}`;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `${base}${suffix}`;
  }
  return candidate;
}

export function generateBatchCode(existingCount: number): string {
  const year = new Date().getFullYear();
  return `CCB-${year}-${String(existingCount + 1).padStart(4, "0")}`;
}

export function getDescendantCostCenters(
  costCenters: CostCenterRecord[],
  rootId: string,
): CostCenterRecord[] {
  const descendants: CostCenterRecord[] = [];
  const queue: string[] = [rootId];
  const visited = new Set<string>([rootId]);

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const cc of costCenters) {
      if (cc.parentCostCenterId === currentId && !visited.has(cc.id)) {
        visited.add(cc.id);
        descendants.push(cc);
        queue.push(cc.id);
      }
    }
  }
  return descendants;
}

export function getAncestorCostCenters(
  costCenters: CostCenterRecord[],
  ccId: string,
): CostCenterRecord[] {
  const byId = new Map(costCenters.map((c) => [c.id, c]));
  const ancestors: CostCenterRecord[] = [];
  const visited = new Set<string>([ccId]);
  let cursor = byId.get(ccId);

  while (cursor?.parentCostCenterId && !visited.has(cursor.parentCostCenterId)) {
    const parent = byId.get(cursor.parentCostCenterId);
    if (!parent) break;
    visited.add(parent.id);
    ancestors.push(parent);
    cursor = parent;
  }
  return ancestors;
}

export function hasActiveBudgetHoldInSubtree(
  params: {
    costCenters: CostCenterRecord[];
    budgetAllocations: BudgetAllocationRecord[];
    budgetPlans: BudgetPlanRecord[];
  },
  rootCcId: string,
): { hasHold: boolean; blockingCostCenterCodes: string[] } {
  const descendants = getDescendantCostCenters(params.costCenters, rootCcId);
  const subtreeIds = new Set<string>([rootCcId, ...descendants.map((d) => d.id)]);
  const ccMap = new Map(params.costCenters.map((c) => [c.id, c]));
  const blockingCodes = new Set<string>();

  for (const alloc of params.budgetAllocations) {
    if (subtreeIds.has(alloc.costCenterId) && alloc.heldAmount > 0) {
      blockingCodes.add(ccMap.get(alloc.costCenterId)?.code ?? alloc.costCenterId);
    }
  }

  for (const plan of params.budgetPlans) {
    if (subtreeIds.has(plan.costCenterId) && ACTIVE_HOLD_PLAN_STATUSES.has(plan.status)) {
      blockingCodes.add(ccMap.get(plan.costCenterId)?.code ?? plan.costCenterId);
    }
  }

  return {
    hasHold: blockingCodes.size > 0,
    blockingCostCenterCodes: [...blockingCodes],
  };
}

export function hasPendingDeactivationForCostCenter(
  params: {
    costCenters: CostCenterRecord[];
    costCenterBatches: CostCenterBatchRecord[];
  },
  ccId: string,
): boolean {
  const ancestors = getAncestorCostCenters(params.costCenters, ccId);
  const relevantIds = new Set<string>([ccId, ...ancestors.map((a) => a.id)]);

  return params.costCenterBatches.some(
    (b) =>
      b.status === "PENDING_APPROVAL" &&
      b.batchType === "EDIT_BATCH" &&
      b.editProposal !== null &&
      b.editProposal.proposedIsActive === false &&
      relevantIds.has(b.editProposal.targetCostCenterId),
  );
}

export function hasPendingEditBatch(
  costCenterBatches: CostCenterBatchRecord[],
  ccId: string,
): boolean {
  return costCenterBatches.some(
    (b) =>
      b.status === "PENDING_APPROVAL" &&
      b.batchType === "EDIT_BATCH" &&
      b.editProposal?.targetCostCenterId === ccId,
  );
}

export function hasPendingAncestorEdit(
  params: {
    costCenters: CostCenterRecord[];
    costCenterBatches: CostCenterBatchRecord[];
  },
  ccId: string,
): boolean {
  const ancestors = getAncestorCostCenters(params.costCenters, ccId);
  if (ancestors.length === 0) return false;
  const ancestorIds = new Set(ancestors.map((a) => a.id));
  return params.costCenterBatches.some(
    (b) =>
      b.status === "PENDING_APPROVAL" &&
      b.batchType === "EDIT_BATCH" &&
      b.editProposal !== null &&
      ancestorIds.has(b.editProposal.targetCostCenterId),
  );
}

export function canEditCostCenter(
  params: {
    costCenters?: CostCenterRecord[];
    costCenterBatches: CostCenterBatchRecord[];
  },
  cc: CostCenterRecord,
): boolean {
  if (cc.approvalStatus !== "ACTIVE") return false;
  if (hasPendingEditBatch(params.costCenterBatches, cc.id)) return false;
  if (
    params.costCenters &&
    hasPendingAncestorEdit(
      { costCenters: params.costCenters, costCenterBatches: params.costCenterBatches },
      cc.id,
    )
  ) {
    return false;
  }
  return true;
}

export function isCostCenterUsableForBudget(
  params: {
    costCenters: CostCenterRecord[];
    costCenterBatches: CostCenterBatchRecord[];
  },
  cc: CostCenterRecord,
): boolean {
  if (cc.approvalStatus !== "ACTIVE" || !cc.isActive) return false;
  if (hasPendingDeactivationForCostCenter(params, cc.id)) return false;
  return true;
}

export function isNameUniqueUnderParent(
  costCenters: CostCenterRecord[],
  parentCostCenterId: string | null,
  levelType: CostCenterLevelType,
  candidateOwnName: string,
  excludeCostCenterId?: string,
): boolean {
  const targetKey = normalizeKeySegment(candidateOwnName);
  return !costCenters.some(
    (cc) =>
      cc.id !== excludeCostCenterId &&
      cc.approvalStatus !== "REJECTED" &&
      cc.levelType === levelType &&
      cc.parentCostCenterId === parentCostCenterId &&
      normalizeKeySegment(cc.ownName) === targetKey,
  );
}

export function previewEditImpact(
  costCenters: CostCenterRecord[],
  targetCc: CostCenterRecord,
  proposedOwnName: string,
  proposedIsActive: boolean,
): {
  proposedFullName: string;
  impactedDescendants: CostCenterBatchEditProposal["impactedDescendants"];
} {
  const cleanOwnName = normalizeHierarchySegment(proposedOwnName);
  const newUnitName = targetCc.levelType === "UNIT" ? cleanOwnName : targetCc.unitName;
  const newSubUnitName =
    targetCc.levelType === "SUB_UNIT" ? cleanOwnName : targetCc.subUnitName;
  const newSubSubUnitName =
    targetCc.levelType === "SUB_SUB_UNIT" ? cleanOwnName : targetCc.subSubUnitName;

  const proposedFullName = buildCostCenterPath(
    newUnitName,
    targetCc.levelType === "UNIT" ? null : newSubUnitName,
    targetCc.levelType === "SUB_SUB_UNIT" ? newSubSubUnitName : null,
  );

  const descendants = getDescendantCostCenters(costCenters, targetCc.id).filter(
    (d) => d.approvalStatus === "ACTIVE",
  );

  const statusChanged = proposedIsActive !== targetCc.isActive;
  const impactedDescendants = descendants.map((d) => {
    const dUnit = targetCc.levelType === "UNIT" ? cleanOwnName : d.unitName;
    const dSub = targetCc.levelType === "SUB_UNIT" ? cleanOwnName : d.subUnitName;
    const dSubSub = d.subSubUnitName;
    const dProposedFullName = buildCostCenterPath(dUnit, dSub, dSubSub);
    const dProposedIsActive = statusChanged || !proposedIsActive ? proposedIsActive : d.isActive;

    return {
      id: d.id,
      code: d.code,
      currentFullName: d.name,
      proposedFullName: dProposedFullName,
      currentIsActive: d.isActive,
      proposedIsActive: dProposedIsActive,
    };
  });

  return { proposedFullName, impactedDescendants };
}

export function applyCostCenterEditCascade(
  costCenters: CostCenterRecord[],
  targetCc: CostCenterRecord,
  proposedOwnName: string,
  proposedIsActive: boolean,
  now: string,
): CostCenterRecord[] {
  const cleanOwnName = normalizeHierarchySegment(proposedOwnName);
  const statusChanged = proposedIsActive !== targetCc.isActive;

  targetCc.ownName = cleanOwnName;
  if (targetCc.levelType === "UNIT") {
    targetCc.unitName = cleanOwnName;
  } else if (targetCc.levelType === "SUB_UNIT") {
    targetCc.subUnitName = cleanOwnName;
  } else {
    targetCc.subSubUnitName = cleanOwnName;
  }
  targetCc.name = buildCostCenterPath(
    targetCc.unitName,
    targetCc.subUnitName,
    targetCc.subSubUnitName,
  );
  targetCc.isActive = proposedIsActive;
  targetCc.updatedAt = now;

  const descendants = getDescendantCostCenters(costCenters, targetCc.id);
  for (const d of descendants) {
    if (d.approvalStatus === "REJECTED") continue;
    if (targetCc.levelType === "UNIT") {
      d.unitName = cleanOwnName;
    } else if (targetCc.levelType === "SUB_UNIT") {
      d.subUnitName = cleanOwnName;
    }
    d.name = buildCostCenterPath(d.unitName, d.subUnitName, d.subSubUnitName);
    if (statusChanged || !proposedIsActive) {
      d.isActive = proposedIsActive;
    }
    d.updatedAt = now;
  }

  return descendants;
}

export function computeRemainingBudget(alloc: {
  allocatedAmount: number;
  realizedAmount: number;
  heldAmount: number;
}): number {
  return alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount;
}

export function getCostCenterDisplayStatus(
  cc: CostCenterRecord,
  hasPendingEdit: boolean,
): "MENUNGGU_APPROVAL" | "AKTIF" | "NONAKTIF" | "REJECTED" {
  if (cc.approvalStatus === "PENDING_APPROVAL") return "MENUNGGU_APPROVAL";
  if (cc.approvalStatus === "REJECTED") return "REJECTED";
  if (hasPendingEdit) return "MENUNGGU_APPROVAL";
  return cc.isActive ? "AKTIF" : "NONAKTIF";
}
