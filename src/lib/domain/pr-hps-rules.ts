import crypto from "node:crypto";
import type {
  ApprovalMatrixRuleRecord,
  CatalogItemRecord,
  HpsApprovalStepRecord,
  HpsItemRecord,
  HpsTemplateRecord,
  PrApprovalStepRecord,
  UserRecord,
} from "@/lib/store";

export interface PrBudgetCheckResult {
  exceedsHold: boolean;
  holdAmount: number;
  estimatedAmount: number;
  difference: number;
  warningMessage: string | null;
}

/**
 * Mengevaluasi estimasi PR terhadap dana Budget Hold pada Rencana Belanja.
 * Pada Save Draft hanya menghasilkan warning; pada Submit harus memblokir (Hard Block).
 */
export function evaluatePrBudgetAgainstHold(
  estimatedAmount: number,
  holdAmount: number,
): PrBudgetCheckResult {
  const difference = estimatedAmount - holdAmount;
  const exceedsHold = estimatedAmount > holdAmount;
  return {
    exceedsHold,
    holdAmount,
    estimatedAmount,
    difference,
    warningMessage: exceedsHold
      ? `Estimasi PR melebihi Budget Hold sebesar Rp ${difference.toLocaleString("id-ID")}. Anda tetap dapat menyimpan Draft, namun Submit akan diblokir.`
      : null,
  };
}

/**
 * Memilih aturan Dynamic Approval Matrix PR berdasarkan nominal dan unit kerja,
 * lalu menandai jenjang yang approver-nya sama dengan Approval Internal sebagai SKIPPED.
 */
export function buildDynamicPrMatrixSteps(params: {
  rules: ApprovalMatrixRuleRecord[];
  users: UserRecord[];
  estimatedAmount: number;
  orgUnitId: string;
  internalApprovedByUserId: string | null;
}): PrApprovalStepRecord[] {
  const { rules, users, estimatedAmount, orgUnitId, internalApprovedByUserId } = params;

  const activePrRules = rules.filter(
    (r) => r.entityType === "PR_MATRIX" && r.isActive,
  );

  // Prioritaskan rule spesifik orgUnitId jika ada, lalu fallback ke global (orgUnitId === null)
  const matchesAmount = (rule: ApprovalMatrixRuleRecord) => {
    const minOk = rule.minAmount === null || estimatedAmount >= rule.minAmount;
    const maxOk = rule.maxAmount === null || estimatedAmount <= rule.maxAmount;
    return minOk && maxOk;
  };

  const matchedRule =
    activePrRules.find((r) => r.orgUnitId === orgUnitId && matchesAmount(r)) ??
    activePrRules.find((r) => r.orgUnitId === null && matchesAmount(r)) ??
    activePrRules[0];

  const levels = matchedRule?.levels?.length
    ? [...matchedRule.levels].sort((a, b) => a.levelOrder - b.levelOrder)
    : [{ levelOrder: 1, approverRoleCode: "APPROVER" as const, requiredJobLevel: "MANAGER" }];

  const internalApprover = internalApprovedByUserId
    ? users.find((u) => u.id === internalApprovedByUserId) ?? null
    : null;

  const steps: PrApprovalStepRecord[] = levels.map((lvl) => {
    // Cari kandidat approver aktif yang cocok dengan role & jobLevel (atau internalApprover jika jobLevel cocok)
    const exactMatch = users.find(
      (u) =>
        u.status === "ACTIVE" &&
        u.roles.includes(lvl.approverRoleCode) &&
        u.jobLevel.toUpperCase() === lvl.requiredJobLevel.toUpperCase(),
    );

    const isSameAsInternal =
      internalApprover !== null &&
      ((exactMatch !== undefined && exactMatch.id === internalApprover.id) ||
        internalApprover.jobLevel.toUpperCase() === lvl.requiredJobLevel.toUpperCase());

    const resolvedApprover = isSameAsInternal ? internalApprover : exactMatch ?? null;

    if (isSameAsInternal) {
      return {
        id: crypto.randomUUID(),
        levelOrder: lvl.levelOrder,
        requiredJobLevel: lvl.requiredJobLevel,
        approverRoleCode: lvl.approverRoleCode,
        approverUserId: internalApprover.id,
        approverName: internalApprover.fullName,
        isSkippedDuplicate: true,
        decision: "SKIPPED" as const,
        notes: "Dilewati otomatis karena sudah menyetujui pada tahap Approval Internal PR.",
        decidedAt: new Date().toISOString(),
      };
    }

    return {
      id: crypto.randomUUID(),
      levelOrder: lvl.levelOrder,
      requiredJobLevel: lvl.requiredJobLevel,
      approverRoleCode: lvl.approverRoleCode,
      approverUserId: resolvedApprover?.id ?? null,
      approverName: resolvedApprover?.fullName ?? null,
      isSkippedDuplicate: false,
      decision: "PENDING" as const,
      notes: null,
      decidedAt: null,
    };
  });

  return steps;
}

/**
 * Membangun jenjang tetap Approval HPS mulai dari Level 1 (selalu reset dari awal saat resubmit).
 */
export function buildFixedHpsApprovalSteps(
  rules: ApprovalMatrixRuleRecord[],
): HpsApprovalStepRecord[] {
  const rule = rules.find((r) => r.entityType === "HPS" && r.isActive);
  const levels = rule?.levels?.length
    ? [...rule.levels].sort((a, b) => a.levelOrder - b.levelOrder)
    : [
        { levelOrder: 1, approverRoleCode: "APPROVER" as const, requiredJobLevel: "MANAGER" },
        { levelOrder: 2, approverRoleCode: "APPROVER" as const, requiredJobLevel: "DIRECTOR" },
      ];

  return levels.map((lvl) => ({
    id: crypto.randomUUID(),
    levelOrder: lvl.levelOrder,
    requiredJobLevel: lvl.requiredJobLevel,
    approverRoleCode: lvl.approverRoleCode,
    decision: "PENDING" as const,
    decidedBy: null,
    decidedByName: null,
    notes: null,
    decidedAt: null,
  }));
}

/**
 * Membentuk baris HPS secara ketat dari Repository Katalog (snapshot harga & dokumen analisa terbaru).
 * Mengembalikan flag `flaggedInactive` jika item sudah nonaktif (mis. dimuat dari Template HPS).
 */
export function buildHpsItemSnapshotFromCatalog(
  catalogItem: CatalogItemRecord,
  quantity: number,
): HpsItemRecord {
  const latestVersion =
    catalogItem.priceVersions[0] ?? {
      versionNo: catalogItem.currentPriceVersion,
      materialCost: catalogItem.currentUnitPrice,
      serviceCost: 0,
      marginCost: 0,
      taxCost: 0,
      unitPrice: catalogItem.currentUnitPrice,
      analysisFile: { id: "", originalName: "-" },
    };

  const unitPrice = latestVersion.unitPrice;
  const subtotalAmount = Math.round(unitPrice * quantity);

  return {
    id: crypto.randomUUID(),
    catalogItemId: catalogItem.id,
    catalogItemCode: catalogItem.itemCode,
    catalogItemName: catalogItem.name,
    uom: catalogItem.uom,
    catalogPriceVersion: latestVersion.versionNo,
    quantity,
    snapshotMaterialCost: latestVersion.materialCost,
    snapshotServiceCost: latestVersion.serviceCost,
    snapshotMarginCost: latestVersion.marginCost,
    snapshotTaxCost: latestVersion.taxCost,
    snapshotUnitPrice: unitPrice,
    subtotalAmount,
    snapshotAnalysisFileId: latestVersion.analysisFile.id,
    snapshotAnalysisFileName: latestVersion.analysisFile.originalName,
    flaggedInactive: !catalogItem.isActive,
  };
}

/**
 * Membangun Template HPS dari dokumen HPS yang sudah terkunci.
 * Aturan FR-07: HANYA menyalin referensi item katalog & default kuantitas (TANPA menyalin harga).
 */
export function buildHpsTemplateWithoutPrices(params: {
  sourceHpsId: string;
  sourceHpsNumber: string;
  templateName: string;
  items: HpsItemRecord[];
}): HpsTemplateRecord {
  return {
    id: crypto.randomUUID(),
    sourceHpsId: params.sourceHpsId,
    sourceHpsNumber: params.sourceHpsNumber,
    templateName: params.templateName,
    items: params.items.map((it) => ({
      catalogItemId: it.catalogItemId,
      itemCode: it.catalogItemCode,
      itemName: it.catalogItemName,
      uom: it.uom,
      defaultQuantity: it.quantity,
    })),
    createdAt: new Date().toISOString(),
  };
}
