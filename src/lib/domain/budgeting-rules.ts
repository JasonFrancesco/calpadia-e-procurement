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

export function hasPendingDescendantEdit(
  params: {
    costCenters: CostCenterRecord[];
    costCenterBatches: CostCenterBatchRecord[];
  },
  ccId: string,
): boolean {
  const descendants = getDescendantCostCenters(params.costCenters, ccId);
  if (descendants.length === 0) return false;
  const descendantIds = new Set(descendants.map((d) => d.id));
  return params.costCenterBatches.some(
    (b) =>
      b.status === "PENDING_APPROVAL" &&
      b.batchType === "EDIT_BATCH" &&
      b.editProposal !== null &&
      descendantIds.has(b.editProposal.targetCostCenterId),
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
    (hasPendingAncestorEdit(
      { costCenters: params.costCenters, costCenterBatches: params.costCenterBatches },
      cc.id,
    ) ||
      hasPendingDescendantEdit(
        { costCenters: params.costCenters, costCenterBatches: params.costCenterBatches },
        cc.id,
      ))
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

/**
 * Menghitung Sisa Pagu Sendiri yang masih tersedia (belum dipakai untuk pos CapEx/OpEx/Ad-hoc)
 * pada satu Cost Center di tahun fiskal tertentu:
 * - Jika cc.paguAmount > 0: max(0, cc.paguAmount - total alokasi CapEx/OpEx/Ad-hoc di tahun tersebut).
 * - Fallback legacy (cc.paguAmount === 0): max(0, directAllocated - directRealized - directHeld).
 */
export function computeCostCenterAvailablePagu(params: {
  costCenter: Pick<CostCenterRecord, "id" | "paguAmount">;
  allocations: Pick<
    BudgetAllocationRecord,
    "costCenterId" | "fiscalYear" | "allocatedAmount" | "realizedAmount" | "heldAmount" | "budgetType" | "budgetName"
  >[];
  fiscalYear: number;
  excludeAdhoc?: boolean;
}): number {
  const directAllocs = params.allocations.filter(
    (a) =>
      a.costCenterId === params.costCenter.id &&
      a.fiscalYear === params.fiscalYear &&
      (!params.excludeAdhoc || !isAdhocAllocation(a)),
  );
  const directAllocated = directAllocs.reduce((s, a) => s + a.allocatedAmount, 0);
  const directRealized = directAllocs.reduce((s, a) => s + a.realizedAmount, 0);
  const directHeld = directAllocs.reduce((s, a) => s + a.heldAmount, 0);
  const basePagu = Math.max(0, Number(params.costCenter.paguAmount ?? 0));
  if (basePagu > 0) {
    return Math.max(0, basePagu - directAllocated);
  }
  return Math.max(0, directAllocated - directRealized - directHeld);
}

/**
 * Aturan sumber realokasi pagu berbasis prioritas Ad-hoc:
 * 1. Prioritas #1: Ad-hoc milik Cost Center tujuan itu sendiri (wajib dihabiskan dulu sebelum ambil dari CC lain).
 * 2. Prioritas #2: Ad-hoc milik Cost Center lain dalam 1 lingkup Unit yang sama
 *    (contoh: Network [Sub sub-unit] -> Infra [Sub-unit] maupun IT [Unit], atau saudara 1 lingkup IT).
 * 3. Untuk tujuan level UNIT, juga boleh mengambil dari UNIT lain (setingkat) jika diperlukan.
 */
export function isEligibleReallocationSource(
  sourceCc: Pick<CostCenterRecord, "id" | "levelType" | "unitName" | "parentCostCenterId">,
  targetCc: Pick<CostCenterRecord, "id" | "levelType" | "unitName" | "parentCostCenterId">,
): boolean {
  if (sourceCc.id === targetCc.id) return true;

  // Semua Cost Center dalam 1 lingkup Unit yang sama (Unit, Sub-unit, Sub sub-unit)
  if (
    sourceCc.unitName &&
    targetCc.unitName &&
    normalizeKeySegment(sourceCc.unitName) === normalizeKeySegment(targetCc.unitName)
  ) {
    return true;
  }

  // Untuk tujuan level UNIT, boleh juga dari UNIT lain (setingkat)
  if (targetCc.levelType === "UNIT" && sourceCc.levelType === "UNIT") {
    return true;
  }

  return false;
}

type AdhocAllocLike = Pick<
  BudgetAllocationRecord,
  "id" | "costCenterId" | "fiscalYear" | "budgetName" | "budgetType" | "allocatedAmount" | "realizedAmount" | "heldAmount"
>;

type ScopedCcLike = Pick<
  CostCenterRecord,
  "id" | "levelType" | "unitName" | "parentCostCenterId" | "approvalStatus" | "isActive"
>;

/**
 * Menghitung sisa dana Ad-hoc milik sebuah Cost Center pada tahun fiskal tertentu.
 */
export function computeCostCenterAdhocRemaining(
  budgetAllocations: AdhocAllocLike[],
  costCenterId: string,
  fiscalYear: number,
): number {
  return budgetAllocations
    .filter(
      (a) =>
        a.costCenterId === costCenterId &&
        a.fiscalYear === fiscalYear &&
        isAdhocAllocation(a),
    )
    .reduce((sum, a) => sum + Math.max(0, computeRemainingBudget(a)), 0);
}

/**
 * Mengumpulkan kantong Ad-hoc yang bisa dipakai oleh sebuah Cost Center pada tahun fiskal tertentu,
 * diurutkan sesuai prioritas:
 * 1. Ad-hoc milik Cost Center itu sendiri
 * 2. Ad-hoc milik induk langsung (misal Sub-unit untuk Sub sub-unit)
 * 3. Ad-hoc milik Unit induk (1 lingkup)
 */
export function getScopedAdhocAllocationsByPriority<
  TAlloc extends AdhocAllocLike,
  TCc extends ScopedCcLike,
>(params: {
  costCenters: TCc[];
  budgetAllocations: TAlloc[];
  targetCc: TCc;
  fiscalYear: number;
}): {
  ownAllocs: TAlloc[];
  scopeAllocs: TAlloc[];
  allOrdered: TAlloc[];
  ownRemaining: number;
  scopeRemaining: number;
  totalRemaining: number;
} {
  const { costCenters, budgetAllocations, targetCc, fiscalYear } = params;
  const activeAdhoc = budgetAllocations.filter(
    (a) => a.fiscalYear === fiscalYear && isAdhocAllocation(a),
  );

  const ownAllocs = activeAdhoc.filter((a) => a.costCenterId === targetCc.id);

  // Kumpulkan kandidat induk dalam 1 lingkup (direct parent -> root unit)
  const scopeParentIds: string[] = [];
  if (targetCc.parentCostCenterId && targetCc.parentCostCenterId !== targetCc.id) {
    scopeParentIds.push(targetCc.parentCostCenterId);
  }
  const rootUnit = costCenters.find(
    (c) =>
      c.levelType === "UNIT" &&
      c.approvalStatus === "ACTIVE" &&
      c.isActive &&
      normalizeKeySegment(c.unitName) === normalizeKeySegment(targetCc.unitName),
  );
  if (rootUnit && rootUnit.id !== targetCc.id && !scopeParentIds.includes(rootUnit.id)) {
    scopeParentIds.push(rootUnit.id);
  }

  const scopeAllocs: TAlloc[] = [];
  for (const pid of scopeParentIds) {
    for (const a of activeAdhoc) {
      if (a.costCenterId === pid) {
        scopeAllocs.push(a);
      }
    }
  }

  const ownRemaining = ownAllocs.reduce((s, a) => s + Math.max(0, computeRemainingBudget(a)), 0);
  const scopeRemaining = scopeAllocs.reduce((s, a) => s + Math.max(0, computeRemainingBudget(a)), 0);

  return {
    ownAllocs,
    scopeAllocs,
    allOrdered: [...ownAllocs, ...scopeAllocs],
    ownRemaining,
    scopeRemaining,
    totalRemaining: ownRemaining + scopeRemaining,
  };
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

export interface BudgetRollupNode {
  costCenterId: string;
  code: string;
  name: string;
  ownName: string;
  levelType: CostCenterLevelType;
  parentCostCenterId: string | null;
  ownAllocated: number;
  ownRealized: number;
  ownHeld: number;
  ownRemaining: number;
  childrenAllocated: number;
  rollupAllocated: number;
  rollupRealized: number;
  rollupHeld: number;
  rollupRemaining: number;
  ownPagu: number;
  ownMataAnggaran: number;
  childrenPagu: number;
  rollupPagu: number;
  rollupMataAnggaran: number;
  ownPaguRemaining: number;
  rollupPaguRemaining: number;
  ownEffectivePagu: number;
  childrenEffectivePagu: number;
  rollupEffectivePagu: number;
  rollupEffectiveRemaining: number;
  capexAllocated: number;
  opexAllocated: number;
  capexRemaining: number;
  opexRemaining: number;
  directItemCount: number;
  children: BudgetRollupNode[];
}

export interface CompanyBudgetRollupSummary {
  fiscalYear: number;
  companyAllocated: number;
  companyRealized: number;
  companyHeld: number;
  companyRemaining: number;
  companyPagu: number;
  companyMataAnggaran: number;
  companyPaguRemaining: number;
  companyEffectivePagu: number;
  companyEffectiveRemaining: number;
  companyCapexAllocated: number;
  companyOpexAllocated: number;
  companyCapexRemaining: number;
  companyOpexRemaining: number;
  unitCount: number;
  units: BudgetRollupNode[];
}

export function computeBudgetRollupSummary(params: {
  costCenters: CostCenterRecord[];
  budgetAllocations: BudgetAllocationRecord[];
  fiscalYear: number;
}): CompanyBudgetRollupSummary {
  const activeCcs = params.costCenters.filter((c) => c.approvalStatus === "ACTIVE");
  const ccById = new Map(activeCcs.map((c) => [c.id, c]));
  const childrenMap = new Map<string, CostCenterRecord[]>();

  for (const cc of activeCcs) {
    if (cc.parentCostCenterId && ccById.has(cc.parentCostCenterId)) {
      const list = childrenMap.get(cc.parentCostCenterId) ?? [];
      list.push(cc);
      childrenMap.set(cc.parentCostCenterId, list);
    }
  }

  const allocsByCc = new Map<string, BudgetAllocationRecord[]>();
  for (const a of params.budgetAllocations) {
    if (a.fiscalYear !== params.fiscalYear) continue;
    const list = allocsByCc.get(a.costCenterId) ?? [];
    list.push(a);
    allocsByCc.set(a.costCenterId, list);
  }

  const visited = new Set<string>();
  const buildNode = (cc: CostCenterRecord): BudgetRollupNode => {
    visited.add(cc.id);
    const directAllocs = allocsByCc.get(cc.id) ?? [];
    let directAllocated = 0;
    let ownRealized = 0;
    let ownHeld = 0;
    let ownCapexAlloc = 0;
    let ownOpexAlloc = 0;
    let ownCapexRem = 0;
    let ownOpexRem = 0;

    for (const a of directAllocs) {
      const rem = a.allocatedAmount - a.realizedAmount - a.heldAmount;
      directAllocated += a.allocatedAmount;
      ownRealized += a.realizedAmount;
      ownHeld += a.heldAmount;
      if (a.budgetType === "CAPEX") {
        ownCapexAlloc += a.allocatedAmount;
        ownCapexRem += rem;
      } else if (a.budgetType === "OPEX") {
        ownOpexAlloc += a.allocatedAmount;
        ownOpexRem += rem;
      }
    }

    const ownAllocated = directAllocated;
    const ownRemaining = Math.max(0, directAllocated - ownRealized - ownHeld);
    const ownPagu = Math.max(0, Number(cc.paguAmount ?? 0));
    const ownMataAnggaran = directAllocated;
    const ownEffectivePagu = ownPagu > 0 ? ownPagu : ownAllocated;

    const childRecords = (childrenMap.get(cc.id) ?? [])
      .filter((c) => !visited.has(c.id))
      .sort((a, b) => a.code.localeCompare(b.code));
    const childNodes = childRecords.map(buildNode);

    const childrenAllocated = childNodes.reduce((s, c) => s + c.rollupAllocated, 0);
    const childrenRealized = childNodes.reduce((s, c) => s + c.rollupRealized, 0);
    const childrenHeld = childNodes.reduce((s, c) => s + c.rollupHeld, 0);
    const childrenRemaining = childNodes.reduce((s, c) => s + c.rollupRemaining, 0);
    const childrenPagu = childNodes.reduce((s, c) => s + c.rollupPagu, 0);
    const childrenMataAnggaran = childNodes.reduce((s, c) => s + c.rollupMataAnggaran, 0);
    const childrenEffectivePagu = childNodes.reduce((s, c) => s + c.rollupEffectivePagu, 0);
    const childrenCapexAlloc = childNodes.reduce((s, c) => s + c.capexAllocated, 0);
    const childrenOpexAlloc = childNodes.reduce((s, c) => s + c.opexAllocated, 0);
    const childrenCapexRem = childNodes.reduce((s, c) => s + c.capexRemaining, 0);
    const childrenOpexRem = childNodes.reduce((s, c) => s + c.opexRemaining, 0);

    const rollupAllocated = ownAllocated + childrenAllocated;
    const rollupRealized = ownRealized + childrenRealized;
    const rollupHeld = ownHeld + childrenHeld;
    const rollupRemaining = ownRemaining + childrenRemaining;
    const rollupPagu = ownPagu + childrenPagu;
    const rollupMataAnggaran = ownMataAnggaran + childrenMataAnggaran;
    const ownPaguRemaining = ownPagu > 0 ? ownPagu - ownMataAnggaran : 0;
    const rollupPaguRemaining = rollupPagu > 0 ? rollupPagu - rollupMataAnggaran : 0;
    const rollupEffectivePagu = ownEffectivePagu + childrenEffectivePagu;
    const rollupEffectiveRemaining = Math.max(0, rollupEffectivePagu - rollupHeld - rollupRealized);

    return {
      costCenterId: cc.id,
      code: cc.code,
      name: cc.name,
      ownName: cc.ownName,
      levelType: cc.levelType,
      parentCostCenterId: cc.parentCostCenterId,
      ownAllocated,
      ownRealized,
      ownHeld,
      ownRemaining,
      childrenAllocated,
      rollupAllocated,
      rollupRealized,
      rollupHeld,
      rollupRemaining,
      ownPagu,
      ownMataAnggaran,
      childrenPagu,
      rollupPagu,
      rollupMataAnggaran,
      ownPaguRemaining,
      rollupPaguRemaining,
      ownEffectivePagu,
      childrenEffectivePagu,
      rollupEffectivePagu,
      rollupEffectiveRemaining,
      capexAllocated: ownCapexAlloc + childrenCapexAlloc,
      opexAllocated: ownOpexAlloc + childrenOpexAlloc,
      capexRemaining: ownCapexRem + childrenCapexRem,
      opexRemaining: ownOpexRem + childrenOpexRem,
      directItemCount: directAllocs.length,
      children: childNodes,
    };
  };

  // Root nodes = semua UNIT aktif (plus node tanpa parent aktif jika ada)
  const rootCcs = activeCcs
    .filter((c) => c.levelType === "UNIT" || !c.parentCostCenterId || !ccById.has(c.parentCostCenterId))
    .sort((a, b) => a.code.localeCompare(b.code));

  const units = rootCcs.map(buildNode);

  const companyAllocated = units.reduce((s, u) => s + u.rollupAllocated, 0);
  const companyRealized = units.reduce((s, u) => s + u.rollupRealized, 0);
  const companyHeld = units.reduce((s, u) => s + u.rollupHeld, 0);
  const companyRemaining = units.reduce((s, u) => s + u.rollupRemaining, 0);
  const companyPagu = units.reduce((s, u) => s + u.rollupPagu, 0);
  const companyMataAnggaran = units.reduce((s, u) => s + u.rollupMataAnggaran, 0);
  const companyPaguRemaining = companyPagu > 0 ? companyPagu - companyMataAnggaran : 0;
  const companyEffectivePagu = units.reduce((s, u) => s + u.rollupEffectivePagu, 0);
  const companyEffectiveRemaining = units.reduce((s, u) => s + u.rollupEffectiveRemaining, 0);

  return {
    fiscalYear: params.fiscalYear,
    companyAllocated,
    companyRealized,
    companyHeld,
    companyRemaining,
    companyPagu,
    companyMataAnggaran,
    companyPaguRemaining,
    companyEffectivePagu,
    companyEffectiveRemaining,
    companyCapexAllocated: units.reduce((s, u) => s + u.capexAllocated, 0),
    companyOpexAllocated: units.reduce((s, u) => s + u.opexAllocated, 0),
    companyCapexRemaining: units.reduce((s, u) => s + u.capexRemaining, 0),
    companyOpexRemaining: units.reduce((s, u) => s + u.opexRemaining, 0),
    unitCount: units.length,
    units,
  };
}

/**
 * Mengidentifikasi apakah sebuah pos anggaran merupakan kantong Ad-hoc
 * (misal Nama Anggaran: "Adhoc", "Ad-hoc", "Ad Hoc CapEx", "Anggaran Adhoc").
 */
export function isAdhocBudgetName(budgetName?: string | null): boolean {
  if (!budgetName) return false;
  return /\bad[\s-]*hoc\b/i.test(budgetName.trim());
}

export function isAdhocAllocation(alloc: {
  budgetType?: string | null;
  budgetName?: string | null;
}): boolean {
  return alloc.budgetType === "ADHOC" || isAdhocBudgetName(alloc.budgetName);
}

export interface PaguViolation {
  costCenterId: string;
  costCenterCode: string;
  costCenterName: string;
  paguAmount: number;
  existingAllocated: number;
  incomingAmount: number;
  projectedTotal: number;
  excessAmount: number;
}

/**
 * Validasi Hard Block terhadap Pagu Anggaran Cost Center untuk Import Excel/CSV & Input Manual:
 * Menghitung total proyeksi anggaran per Cost Center pada tahun fiskal terpilih (memperhitungkan
 * pos yang sudah aktif + pos baru/update dalam batch). Jika total proyeksi > Pagu Cost Center -> HARD BLOCK.
 */
export function validateBudgetItemsAgainstPagu(params: {
  fiscalYear: number;
  costCenters: Pick<CostCenterRecord, "id" | "code" | "name" | "paguAmount">[];
  existingAllocations: Pick<
    BudgetAllocationRecord,
    "costCenterId" | "fiscalYear" | "budgetType" | "budgetName" | "implementationQuarter" | "allocatedAmount"
  >[];
  incomingItems: {
    costCenterId: string;
    budgetType: "CAPEX" | "OPEX" | "ADHOC";
    budgetName: string;
    implementationQuarter: "Q1" | "Q2" | "Q3" | "Q4" | null;
    allocatedBudget: number;
  }[];
}): PaguViolation[] {
  const ccMap = new Map(params.costCenters.map((c) => [c.id, c]));
  const touchedCcIds = new Set(params.incomingItems.map((it) => it.costCenterId));
  const violations: PaguViolation[] = [];

  const makeKey = (
    budgetType: string,
    budgetName: string,
    quarter: string | null,
  ) =>
    budgetType === "ADHOC"
      ? "ADHOC"
      : `${budgetType}::${budgetName.trim().toLowerCase()}::${quarter ?? "Q1"}`;

  for (const ccId of touchedCcIds) {
    const cc = ccMap.get(ccId);
    if (!cc) continue;
    const paguAmount = Math.max(0, Number(cc.paguAmount ?? 0));
    if (paguAmount <= 0) continue;

    const existingForCc = params.existingAllocations.filter(
      (a) => a.costCenterId === ccId && a.fiscalYear === params.fiscalYear,
    );
    const existingAllocated = existingForCc.reduce((s, a) => s + a.allocatedAmount, 0);

    // Simulasikan state akhir per pos agar update pos yang sama menimpa (bukan double-count)
    const simulatedByKey = new Map<string, number>();
    for (const a of existingForCc) {
      const k = makeKey(a.budgetType, a.budgetName, a.implementationQuarter);
      simulatedByKey.set(k, (simulatedByKey.get(k) ?? 0) + a.allocatedAmount);
    }

    let incomingAmount = 0;
    for (const it of params.incomingItems) {
      if (it.costCenterId !== ccId) continue;
      incomingAmount += it.allocatedBudget;
      const k = makeKey(it.budgetType, it.budgetName, it.implementationQuarter);
      simulatedByKey.set(k, it.allocatedBudget);
    }

    let projectedTotal = 0;
    for (const v of simulatedByKey.values()) {
      projectedTotal += v;
    }

    if (projectedTotal > paguAmount) {
      violations.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        paguAmount,
        existingAllocated,
        incomingAmount,
        projectedTotal,
        excessAmount: projectedTotal - paguAmount,
      });
    }
  }

  return violations;
}

export interface AdhocUsageEvaluation {
  allowed: boolean;
  hardBlocked: boolean;
  regularHoldAmount: number;
  adhocHoldAmount: number;
  shortfall: number;
  usesAdhoc: boolean;
  requiresPrAdhocApproval: boolean;
}

/**
 * Evaluasi pengajuan penggunaan budget (Bagian D Poin 9 & 10):
 * - Mode REGULAR: jika <= sisa pos Excel -> normal; jika melebihi -> selisihnya boleh ambil dari sisa Ad-hoc; jika tetap kurang -> HARD BLOCK.
 * - Mode ADHOC_ONLY: belanja di luar daftar Excel, langsung memotong sisa Ad-hoc; jika > sisa Ad-hoc -> HARD BLOCK.
 * - Setiap penggunaan Ad-hoc ditandai memerlukan approval di tahap PR.
 */
export function evaluateBudgetUsageWithAdhoc(params: {
  estimatedAmount: number;
  mode: "REGULAR" | "ADHOC_ONLY";
  regularRemaining: number;
  adhocRemaining: number;
}): AdhocUsageEvaluation {
  const est = Math.max(0, Number(params.estimatedAmount) || 0);
  const regRem = Math.max(0, Number(params.regularRemaining) || 0);
  const adhocRem = Math.max(0, Number(params.adhocRemaining) || 0);

  if (est <= 0) {
    return {
      allowed: false,
      hardBlocked: true,
      regularHoldAmount: 0,
      adhocHoldAmount: 0,
      shortfall: 0,
      usesAdhoc: params.mode === "ADHOC_ONLY",
      requiresPrAdhocApproval: params.mode === "ADHOC_ONLY",
    };
  }

  if (params.mode === "ADHOC_ONLY") {
    if (est > adhocRem) {
      return {
        allowed: false,
        hardBlocked: true,
        regularHoldAmount: 0,
        adhocHoldAmount: adhocRem,
        shortfall: est - adhocRem,
        usesAdhoc: true,
        requiresPrAdhocApproval: true,
      };
    }
    return {
      allowed: true,
      hardBlocked: false,
      regularHoldAmount: 0,
      adhocHoldAmount: est,
      shortfall: 0,
      usesAdhoc: true,
      requiresPrAdhocApproval: true,
    };
  }

  // Mode REGULAR
  if (est <= regRem) {
    return {
      allowed: true,
      hardBlocked: false,
      regularHoldAmount: est,
      adhocHoldAmount: 0,
      shortfall: 0,
      usesAdhoc: false,
      requiresPrAdhocApproval: false,
    };
  }

  const overage = est - regRem;
  if (overage <= adhocRem) {
    return {
      allowed: true,
      hardBlocked: false,
      regularHoldAmount: regRem,
      adhocHoldAmount: overage,
      shortfall: 0,
      usesAdhoc: true,
      requiresPrAdhocApproval: true,
    };
  }

  return {
    allowed: false,
    hardBlocked: true,
    regularHoldAmount: regRem,
    adhocHoldAmount: adhocRem,
    shortfall: overage - adhocRem,
    usesAdhoc: true,
    requiresPrAdhocApproval: true,
  };
}

export interface RawCostCenterImportRow {
  rowNo: number;
  unit?: string | null;
  subUnit?: string | null;
  subSubUnit?: string | null;
  pagu?: string | number | null;
}

export interface ExpandedCostCenterImportItem {
  rowNo: number;
  unitName: string;
  subUnitName: string | null;
  subSubUnitName: string | null;
  levelType: CostCenterLevelType;
  ownName: string;
  fullName: string;
  hierarchyKey: string;
  parentKey: string | null;
  autoExpandedParent: boolean;
  paguAmount: number;
}

export interface CostCenterImportRowError {
  rowNo: number;
  column: string;
  value: string;
  message: string;
}

/**
 * Mengekstrak, mendeduplikasi, dan menyusun hierarki Unit -> Sub-unit -> Sub sub-unit
 * dari baris datar Excel/CSV (mis. `School of Computer Science | Computer Science | Software Engineer`).
 * Mendukung auto-expand induk yang belum ada, fill-down jika kolom induk dikosongkan pada baris berikutnya,
 * Smart Sync terhadap Cost Center yang sudah terdaftar, serta urutan DFS pre-order.
 */
export function expandCostCenterImportRows(params: {
  rows: RawCostCenterImportRow[];
  existingCostCenters: Pick<
    CostCenterRecord,
    | "id"
    | "code"
    | "ownName"
    | "unitName"
    | "subUnitName"
    | "subSubUnitName"
    | "approvalStatus"
  >[];
}): {
  items: ExpandedCostCenterImportItem[];
  rowErrors: CostCenterImportRowError[];
  skippedExistingCount: number;
} {
  const existingByKey = new Map<
    string,
    Pick<
      CostCenterRecord,
      | "id"
      | "code"
      | "ownName"
      | "unitName"
      | "subUnitName"
      | "subSubUnitName"
      | "approvalStatus"
    >
  >();
  for (const cc of params.existingCostCenters) {
    if (cc.approvalStatus === "REJECTED") continue;
    existingByKey.set(
      buildHierarchyKey(cc.unitName, cc.subUnitName, cc.subSubUnitName),
      cc,
    );
  }

  const rowErrors: CostCenterImportRowError[] = [];
  const explicitSeenKeys = new Map<string, number>();
  const batchByKey = new Map<string, ExpandedCostCenterImportItem>();
  let skippedExistingCount = 0;
  let lastUnit: string | null = null;
  let lastSubUnit: string | null = null;

  for (const row of params.rows) {
    const rawUnit = normalizeHierarchySegment(row.unit);
    const rawSubUnit = normalizeHierarchySegment(row.subUnit);
    const rawSubSubUnit = normalizeHierarchySegment(row.subSubUnit);

    let unitName = rawUnit;
    let subUnitName: string | null = rawSubUnit || null;
    const subSubUnitName: string | null = rawSubSubUnit || null;

    // Dukungan fill-down jika kolom induk dikosongkan di baris lanjutan tabel visual Excel
    if (!unitName && (subUnitName || subSubUnitName) && lastUnit) {
      unitName = lastUnit;
      if (!subUnitName && subSubUnitName && lastSubUnit) {
        subUnitName = lastSubUnit;
      }
    }

    if (!unitName) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "unit",
        value: "",
        message: "Kolom Unit wajib diisi.",
      });
      continue;
    }

    if (subSubUnitName && !subUnitName) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "sub_unit",
        value: "",
        message:
          "Hierarki tidak sesuai: Sub Unit wajib diisi jika Sub-sub Unit diisi.",
      });
      continue;
    }

    let paguNum = 0;
    const rawPaguStr =
      row.pagu === undefined || row.pagu === null ? "" : String(row.pagu).trim();
    if (rawPaguStr !== "") {
      const cleanedPagu = rawPaguStr.replace(/^rp\s*/i, "").replace(/[.,\s]/g, "").trim();
      if (!/^\d+$/.test(cleanedPagu) || !Number.isFinite(Number(cleanedPagu))) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "pagu",
          value: rawPaguStr,
          message: "Kolom Pagu wajib berupa angka numerik >= 0 (atau kosongkan jika 0).",
        });
        continue;
      }
      paguNum = Number(cleanedPagu);
    }

    const leafLevel: CostCenterLevelType = subSubUnitName
      ? "SUB_SUB_UNIT"
      : subUnitName
        ? "SUB_UNIT"
        : "UNIT";
    const leafKey = buildHierarchyKey(unitName, subUnitName, subSubUnitName);

    if (explicitSeenKeys.has(leafKey)) {
      const fullLeafPath = buildCostCenterPath(
        unitName,
        subUnitName,
        subSubUnitName,
      );
      const col =
        leafLevel === "SUB_SUB_UNIT"
          ? "sub_sub_unit"
          : leafLevel === "SUB_UNIT"
            ? "sub_unit"
            : "unit";
      rowErrors.push({
        rowNo: row.rowNo,
        column: col,
        value: fullLeafPath,
        message: `Kombinasi "${fullLeafPath}" duplikat di dalam file (sama dengan baris ${explicitSeenKeys.get(leafKey)}).`,
      });
      continue;
    }
    explicitSeenKeys.set(leafKey, row.rowNo);

    // Level 1: UNIT
    const unitKey = buildHierarchyKey(unitName, null, null);
    const existingUnit = existingByKey.get(unitKey);
    const batchUnit = batchByKey.get(unitKey);
    let canonicalUnitName: string;

    if (existingUnit) {
      if (subUnitName !== null && existingUnit.approvalStatus !== "ACTIVE") {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "unit",
          value: existingUnit.unitName,
          message: `Induk Unit "${existingUnit.unitName}" masih berstatus Menunggu Approval pada batch sebelumnya. Setujui batch tersebut terlebih dahulu.`,
        });
        continue;
      }
      canonicalUnitName = existingUnit.unitName;
    } else if (batchUnit) {
      canonicalUnitName = batchUnit.unitName;
      if (leafLevel === "UNIT") {
        batchUnit.autoExpandedParent = false;
        if (paguNum > 0) batchUnit.paguAmount = paguNum;
      }
    } else {
      canonicalUnitName = unitName;
      batchByKey.set(unitKey, {
        rowNo: row.rowNo,
        unitName: canonicalUnitName,
        subUnitName: null,
        subSubUnitName: null,
        levelType: "UNIT",
        ownName: canonicalUnitName,
        fullName: buildCostCenterPath(canonicalUnitName),
        hierarchyKey: unitKey,
        parentKey: null,
        autoExpandedParent: leafLevel !== "UNIT",
        paguAmount: leafLevel === "UNIT" ? paguNum : 0,
      });
    }

    if (leafLevel === "UNIT") {
      if (existingUnit) {
        skippedExistingCount += 1;
      }
      lastUnit = canonicalUnitName;
      lastSubUnit = null;
      continue;
    }

    // Level 2: SUB_UNIT (subUnitName !== null)
    const subUnitKey = buildHierarchyKey(canonicalUnitName, subUnitName, null);
    const existingSubUnit = existingByKey.get(subUnitKey);
    const batchSubUnit = batchByKey.get(subUnitKey);
    let canonicalSubUnitName: string;

    if (existingSubUnit) {
      if (
        subSubUnitName !== null &&
        existingSubUnit.approvalStatus !== "ACTIVE"
      ) {
        const subLabel = `${canonicalUnitName} > ${existingSubUnit.subUnitName ?? existingSubUnit.ownName}`;
        rowErrors.push({
          rowNo: row.rowNo,
          column: "sub_unit",
          value: subLabel,
          message: `Induk Sub-unit "${subLabel}" masih berstatus Menunggu Approval pada batch sebelumnya. Setujui batch tersebut terlebih dahulu.`,
        });
        continue;
      }
      canonicalSubUnitName =
        existingSubUnit.subUnitName ?? existingSubUnit.ownName;
    } else if (batchSubUnit) {
      canonicalSubUnitName =
        batchSubUnit.subUnitName ?? batchSubUnit.ownName;
      if (leafLevel === "SUB_UNIT") {
        batchSubUnit.autoExpandedParent = false;
        if (paguNum > 0) batchSubUnit.paguAmount = paguNum;
      }
    } else {
      canonicalSubUnitName = subUnitName!;
      batchByKey.set(subUnitKey, {
        rowNo: row.rowNo,
        unitName: canonicalUnitName,
        subUnitName: canonicalSubUnitName,
        subSubUnitName: null,
        levelType: "SUB_UNIT",
        ownName: canonicalSubUnitName,
        fullName: buildCostCenterPath(canonicalUnitName, canonicalSubUnitName),
        hierarchyKey: subUnitKey,
        parentKey: unitKey,
        autoExpandedParent: leafLevel !== "SUB_UNIT",
        paguAmount: leafLevel === "SUB_UNIT" ? paguNum : 0,
      });
    }

    if (leafLevel === "SUB_UNIT") {
      if (existingSubUnit) {
        skippedExistingCount += 1;
      }
      lastUnit = canonicalUnitName;
      lastSubUnit = canonicalSubUnitName;
      continue;
    }

    // Level 3: SUB_SUB_UNIT (subSubUnitName !== null)
    const subSubUnitKey = buildHierarchyKey(
      canonicalUnitName,
      canonicalSubUnitName,
      subSubUnitName,
    );
    lastUnit = canonicalUnitName;
    lastSubUnit = canonicalSubUnitName;

    if (existingByKey.has(subSubUnitKey)) {
      skippedExistingCount += 1;
      continue;
    }

    batchByKey.set(subSubUnitKey, {
      rowNo: row.rowNo,
      unitName: canonicalUnitName,
      subUnitName: canonicalSubUnitName,
      subSubUnitName,
      levelType: "SUB_SUB_UNIT",
      ownName: subSubUnitName!,
      fullName: buildCostCenterPath(
        canonicalUnitName,
        canonicalSubUnitName,
        subSubUnitName,
      ),
      hierarchyKey: subSubUnitKey,
      parentKey: subUnitKey,
      autoExpandedParent: false,
      paguAmount: paguNum,
    });
  }

  // Susun dalam urutan DFS pre-order agar induk selalu sebelum anak dan 1 Unit terkelompok rapi
  const levelOrder: Record<CostCenterLevelType, number> = {
    UNIT: 1,
    SUB_UNIT: 2,
    SUB_SUB_UNIT: 3,
  };
  const compareItems = (
    a: ExpandedCostCenterImportItem,
    b: ExpandedCostCenterImportItem,
  ) =>
    levelOrder[a.levelType] - levelOrder[b.levelType] ||
    a.rowNo - b.rowNo ||
    a.fullName.localeCompare(b.fullName);

  const allItems = Array.from(batchByKey.values());
  const roots: ExpandedCostCenterImportItem[] = [];
  const childrenByParentKey = new Map<string, ExpandedCostCenterImportItem[]>();

  for (const item of allItems) {
    if (!item.parentKey || !batchByKey.has(item.parentKey)) {
      roots.push(item);
    } else {
      const list = childrenByParentKey.get(item.parentKey) ?? [];
      list.push(item);
      childrenByParentKey.set(item.parentKey, list);
    }
  }

  roots.sort(compareItems);
  for (const list of childrenByParentKey.values()) {
    list.sort(compareItems);
  }

  const items: ExpandedCostCenterImportItem[] = [];
  const visited = new Set<string>();
  const walkDfs = (node: ExpandedCostCenterImportItem) => {
    if (visited.has(node.hierarchyKey)) return;
    visited.add(node.hierarchyKey);
    items.push(node);
    const kids = childrenByParentKey.get(node.hierarchyKey) ?? [];
    for (const kid of kids) {
      walkDfs(kid);
    }
  };
  for (const root of roots) {
    walkDfs(root);
  }

  rowErrors.sort((a, b) => a.rowNo - b.rowNo);

  return { items, rowErrors, skippedExistingCount };
}
