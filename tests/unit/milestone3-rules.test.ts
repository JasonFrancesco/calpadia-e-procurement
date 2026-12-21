import { describe, expect, it } from "vitest";
import {
  buildDynamicPrMatrixSteps,
  buildFixedHpsApprovalSteps,
  buildHpsItemSnapshotFromCatalog,
  buildHpsTemplateWithoutPrices,
  evaluatePrBudgetAgainstHold,
} from "@/lib/domain/pr-hps-rules";
import type {
  ApprovalMatrixRuleRecord,
  CatalogItemRecord,
  UserRecord,
} from "@/lib/store";

const sampleRules: ApprovalMatrixRuleRecord[] = [
  {
    id: "rule-tier-1",
    name: "PR Tier 1 (<= 50jt)",
    entityType: "PR_MATRIX",
    matrixMode: "DYNAMIC",
    orgUnitId: null,
    minAmount: 0,
    maxAmount: 50_000_000,
    levels: [{ levelOrder: 1, approverRoleCode: "APPROVER", requiredJobLevel: "MANAGER" }],
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "rule-tier-2",
    name: "PR Tier 2 (> 50jt)",
    entityType: "PR_MATRIX",
    matrixMode: "DYNAMIC",
    orgUnitId: null,
    minAmount: 50_000_001,
    maxAmount: null,
    levels: [
      { levelOrder: 1, approverRoleCode: "APPROVER", requiredJobLevel: "MANAGER" },
      { levelOrder: 2, approverRoleCode: "APPROVER", requiredJobLevel: "DIRECTOR" },
    ],
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "rule-hps-fixed",
    name: "HPS Fixed Matrix",
    entityType: "HPS",
    matrixMode: "FIXED",
    orgUnitId: null,
    minAmount: null,
    maxAmount: null,
    levels: [
      { levelOrder: 1, approverRoleCode: "APPROVER", requiredJobLevel: "MANAGER" },
      { levelOrder: 2, approverRoleCode: "APPROVER", requiredJobLevel: "HEAD" },
    ],
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

const sampleUsers: UserRecord[] = [
  {
    id: "u-mgr",
    username: "mgr.ops",
    email: "mgr@calpadia.local",
    passwordHash: "hash",
    fullName: "Manager Operasional",
    accountType: "INTERNAL",
    roles: ["APPROVER"],
    orgUnitId: "org-1",
    jobLevel: "MANAGER",
    status: "ACTIVE",
    failedLoginCount: 0,
    lockedAt: null,
    lastLoginAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "u-dir",
    username: "dir.ops",
    email: "dir@calpadia.local",
    passwordHash: "hash",
    fullName: "Direktur Operasional",
    accountType: "INTERNAL",
    roles: ["APPROVER"],
    orgUnitId: "org-1",
    jobLevel: "DIRECTOR",
    status: "ACTIVE",
    failedLoginCount: 0,
    lockedAt: null,
    lastLoginAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

const makeCatalogItem = (isActive: boolean): CatalogItemRecord => ({
  id: isActive ? "cat-active-1" : "cat-inactive-1",
  itemCode: isActive ? "CAT-NB-01" : "CAT-OLD-02",
  name: isActive ? "Laptop Workstation 32GB" : "Printer Dot Matrix Legacy",
  itemKind: "GOODS",
  category: "IT Hardware",
  uom: "Unit",
  specification: "Standar operasional Calpadia",
  currentPriceVersion: 2,
  currentUnitPrice: 22_000_000,
  isActive,
  priceVersions: [
    {
      id: "pv-2",
      versionNo: 2,
      materialCost: 18_000_000,
      serviceCost: 1_000_000,
      marginCost: 1_000_000,
      taxCost: 2_000_000,
      unitPrice: 22_000_000,
      previousUnitPrice: 20_000_000,
      diffPercentage: 10,
      changeReason: "Penyesuaian kurs Q4",
      analysisFile: {
        id: "file-ana-2",
        originalName: "analisa-pasar-v2.pdf",
        storedFileName: "file-ana-2.pdf",
        mimeType: "application/pdf",
        sizeBytes: 120_000,
      },
      createdBy: "u-admin",
      createdByUsername: "superadmin",
      ipAddress: "127.0.0.1",
      createdAt: "2026-06-01T00:00:00.000Z",
    },
  ],
  statusHistories: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
});

describe("Milestone 3 Rules (FR-06 PR & FR-07 HPS)", () => {
  it("mengevaluasi Budget Hold PR: peringatan saat melebihi hold dan aman saat <= hold", () => {
    const over = evaluatePrBudgetAgainstHold(75_000_000, 60_000_000);
    expect(over.exceedsHold).toBe(true);
    expect(over.difference).toBe(15_000_000);
    expect(over.warningMessage).toContain("Submit akan diblokir");

    const ok = evaluatePrBudgetAgainstHold(55_000_000, 60_000_000);
    expect(ok.exceedsHold).toBe(false);
    expect(ok.warningMessage).toBeNull();
  });

  it("melewati otomatis approver pada Dynamic PR Matrix jika sudah menyetujui Approval Internal", () => {
    const steps = buildDynamicPrMatrixSteps({
      rules: sampleRules,
      users: sampleUsers,
      estimatedAmount: 80_000_000,
      orgUnitId: "org-1",
      internalApprovedByUserId: "u-mgr",
    });

    expect(steps).toHaveLength(2);
    expect(steps[0].requiredJobLevel).toBe("MANAGER");
    expect(steps[0].isSkippedDuplicate).toBe(true);
    expect(steps[0].decision).toBe("SKIPPED");

    expect(steps[1].requiredJobLevel).toBe("DIRECTOR");
    expect(steps[1].isSkippedDuplicate).toBe(false);
    expect(steps[1].decision).toBe("PENDING");
  });

  it("membangun Fixed HPS Approval Matrix selalu mulai dari Level 1 (reset setelah reject)", () => {
    const steps = buildFixedHpsApprovalSteps(sampleRules);
    expect(steps).toHaveLength(2);
    expect(steps[0].levelOrder).toBe(1);
    expect(steps[0].decision).toBe("PENDING");
    expect(steps[1].levelOrder).toBe(2);
    expect(steps[1].decision).toBe("PENDING");
  });

  it("menarik snapshot harga HPS dari katalog dan memberi flag merah pada item nonaktif", () => {
    const activeSnap = buildHpsItemSnapshotFromCatalog(makeCatalogItem(true), 3);
    expect(activeSnap.snapshotUnitPrice).toBe(22_000_000);
    expect(activeSnap.subtotalAmount).toBe(66_000_000);
    expect(activeSnap.catalogPriceVersion).toBe(2);
    expect(activeSnap.flaggedInactive).toBe(false);

    const inactiveSnap = buildHpsItemSnapshotFromCatalog(makeCatalogItem(false), 2);
    expect(inactiveSnap.flaggedInactive).toBe(true);
  });

  it("membentuk Template HPS tanpa menyalin harga sedikit pun (FR-07)", () => {
    const snap = buildHpsItemSnapshotFromCatalog(makeCatalogItem(true), 4);
    const tpl = buildHpsTemplateWithoutPrices({
      sourceHpsId: "hps-1",
      sourceHpsNumber: "HPS-2026-0001",
      templateName: "Template Laptop Operasional",
      items: [snap],
    });

    expect(tpl.sourceHpsNumber).toBe("HPS-2026-0001");
    expect(tpl.items).toHaveLength(1);
    expect(tpl.items[0].catalogItemId).toBe("cat-active-1");
    expect(tpl.items[0].defaultQuantity).toBe(4);
    expect("snapshotUnitPrice" in tpl.items[0]).toBe(false);
    expect("unitPrice" in tpl.items[0]).toBe(false);
  });
});
