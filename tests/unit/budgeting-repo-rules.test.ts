import { describe, expect, it } from "vitest";
import {
  applyCostCenterEditCascade,
  buildCostCenterPath,
  canEditCostCenter,
  deriveCostCenterAbbr,
  generateHierarchicalCostCenterCode,
  generateNextCostCenterCode,
  hasActiveBudgetHoldInSubtree,
  hasPendingDeactivationForCostCenter,
  isCostCenterUsableForBudget,
  isNameUniqueUnderParent,
  previewEditImpact,
} from "@/lib/domain/budgeting-rules";
import type {
  BudgetAllocationRecord,
  BudgetPlanRecord,
  CostCenterBatchRecord,
  CostCenterRecord,
} from "@/lib/store";

function makeHierarchy(): CostCenterRecord[] {
  const now = "2026-12-18T00:00:00.000Z";
  return [
    {
      id: "cc-unit",
      code: "CC-0001",
      name: "IT",
      ownName: "IT",
      levelType: "UNIT",
      parentCostCenterId: null,
      unitName: "IT",
      subUnitName: null,
      subSubUnitName: null,
      unitId: null,
      subUnitId: null,
      subSubUnitId: null,
      approvalStatus: "ACTIVE",
      isActive: true,
      batchId: "b-1",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "cc-sub",
      code: "CC-0002",
      name: "IT > Infra",
      ownName: "Infra",
      levelType: "SUB_UNIT",
      parentCostCenterId: "cc-unit",
      unitName: "IT",
      subUnitName: "Infra",
      subSubUnitName: null,
      unitId: null,
      subUnitId: null,
      subSubUnitId: null,
      approvalStatus: "ACTIVE",
      isActive: true,
      batchId: "b-1",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "cc-subsub",
      code: "CC-0003",
      name: "IT > Infra > Network",
      ownName: "Network",
      levelType: "SUB_SUB_UNIT",
      parentCostCenterId: "cc-sub",
      unitName: "IT",
      subUnitName: "Infra",
      subSubUnitName: "Network",
      unitId: null,
      subUnitId: null,
      subSubUnitId: null,
      approvalStatus: "ACTIVE",
      isActive: true,
      batchId: "b-1",
      createdAt: now,
      updatedAt: now,
    },
  ];
}

describe("Repository Budgeting Updated Rules (RepoBudget.drawio.png)", () => {
  it("membuat kode Cost Center otomatis hierarkis (CC-01, CC-01-INF, CC-01-INF-NET) dan path penuh 3 level", () => {
    expect(generateNextCostCenterCode([])).toBe("CC-01");
    expect(generateNextCostCenterCode(["CC-01", "CC-01-INF", "CC-05"])).toBe("CC-06");
    expect(deriveCostCenterAbbr("IT")).toBe("IT");
    expect(deriveCostCenterAbbr("Infra")).toBe("INF");
    expect(deriveCostCenterAbbr("Computer Science")).toBe("CS");
    expect(deriveCostCenterAbbr("Software Engineering")).toBe("SE");

    const used = new Set<string>();
    const unitCode = generateHierarchicalCostCenterCode({
      existingCodes: used,
      levelType: "UNIT",
      ownName: "IT",
    });
    used.add(unitCode);
    expect(unitCode).toBe("CC-01");

    const subCode = generateHierarchicalCostCenterCode({
      existingCodes: used,
      levelType: "SUB_UNIT",
      ownName: "Infra",
      parentCode: unitCode,
    });
    used.add(subCode);
    expect(subCode).toBe("CC-01-INF");

    const subSubCode = generateHierarchicalCostCenterCode({
      existingCodes: used,
      levelType: "SUB_SUB_UNIT",
      ownName: "Network",
      parentCode: subCode,
    });
    used.add(subSubCode);
    expect(subSubCode).toBe("CC-01-INF-NET");

    // Collision-safe suffix jika singkatan sama pada induk sama
    const subCodeDupAbbr = generateHierarchicalCostCenterCode({
      existingCodes: used,
      levelType: "SUB_UNIT",
      ownName: "Information",
      parentCode: unitCode,
    });
    expect(subCodeDupAbbr).toBe("CC-01-INF2");

    expect(buildCostCenterPath("IT")).toBe("IT");
    expect(buildCostCenterPath("IT", "Infra")).toBe("IT > Infra");
    expect(buildCostCenterPath("IT", "Infra", "Network")).toBe("IT > Infra > Network");
  });

  it("memvalidasi keunikan nama pada induk yang sama (case-insensitive)", () => {
    const ccs = makeHierarchy();
    expect(isNameUniqueUnderParent(ccs, null, "UNIT", "it")).toBe(false);
    expect(isNameUniqueUnderParent(ccs, null, "UNIT", "Finance")).toBe(true);
    expect(isNameUniqueUnderParent(ccs, "cc-unit", "SUB_UNIT", "infra")).toBe(false);
    expect(isNameUniqueUnderParent(ccs, "cc-unit", "SUB_UNIT", "Security")).toBe(true);
    expect(isNameUniqueUnderParent(ccs, "cc-unit", "SUB_UNIT", "Infra", "cc-sub")).toBe(true);
  });

  it("meneruskan perubahan nama dan penonaktifan induk ke seluruh CC turunan", () => {
    const ccs = makeHierarchy();
    const unit = ccs[0];

    const impact = previewEditImpact(ccs, unit, "Digital", false);
    expect(impact.proposedFullName).toBe("Digital");
    expect(impact.impactedDescendants).toHaveLength(2);
    expect(impact.impactedDescendants[0].proposedFullName).toBe("Digital > Infra");
    expect(impact.impactedDescendants[1].proposedFullName).toBe("Digital > Infra > Network");
    expect(impact.impactedDescendants.every((d) => d.proposedIsActive === false)).toBe(true);

    applyCostCenterEditCascade(ccs, unit, "Digital", false, "2026-12-18T01:00:00.000Z");
    expect(ccs[0].name).toBe("Digital");
    expect(ccs[1].name).toBe("Digital > Infra");
    expect(ccs[2].name).toBe("Digital > Infra > Network");
    expect(ccs.every((c) => c.isActive === false)).toBe(true);

    // Mengaktifkan kembali Unit juga ikut mengaktifkan kembali seluruh CC turunan
    applyCostCenterEditCascade(ccs, unit, "Digital", true, "2026-12-18T02:00:00.000Z");
    expect(ccs.every((c) => c.isActive === true)).toBe(true);

    // Edit Sub-unit (nama & status) meneruskan perubahan ke Sub sub-unit
    applyCostCenterEditCascade(ccs, ccs[1], "Cloud Infra", false, "2026-12-18T03:00:00.000Z");
    expect(ccs[1].name).toBe("Digital > Cloud Infra");
    expect(ccs[2].name).toBe("Digital > Cloud Infra > Network");
    expect(ccs[1].isActive).toBe(false);
    expect(ccs[2].isActive).toBe(false);
  });

  it("menolak penonaktifan induk bila masih ada Budget Hold pada CC turunan", () => {
    const ccs = makeHierarchy();
    const allocs: BudgetAllocationRecord[] = [
      {
        id: "al-1",
        costCenterId: "cc-subsub",
        fiscalYear: 2026,
        budgetType: "OPEX",
        annualAmount: 100_000_000,
        allocatedAmount: 100_000_000,
        realizedAmount: 0,
        heldAmount: 25_000_000,
        updatedAt: "2026-12-18T00:00:00.000Z",
      },
    ];
    const plans: BudgetPlanRecord[] = [];

    const check = hasActiveBudgetHoldInSubtree(
      { costCenters: ccs, budgetAllocations: allocs, budgetPlans: plans },
      "cc-unit",
    );
    expect(check.hasHold).toBe(true);
    expect(check.blockingCostCenterCodes).toContain("CC-0003");
  });

  it("memblokir pengajuan budget baru & tombol Edit ketika ada usulan penonaktifan / edit menunggu approval", () => {
    const ccs = makeHierarchy();
    const batches: CostCenterBatchRecord[] = [
      {
        id: "batch-edit-1",
        batchCode: "CCB-2026-0002",
        batchType: "EDIT_BATCH",
        sourceFileName: null,
        createdCostCenterIds: [],
        editProposal: {
          targetCostCenterId: "cc-unit",
          previousOwnName: "IT",
          previousFullName: "IT",
          previousIsActive: true,
          proposedOwnName: "IT",
          proposedFullName: "IT",
          proposedIsActive: false,
          changeNotes: "Restrukturisasi",
          impactedDescendants: [],
        },
        status: "PENDING_APPROVAL",
        submittedBy: "u-1",
        submittedByName: "Staf Finance",
        decidedBy: null,
        decidedByName: null,
        decisionNotes: null,
        createdAt: "2026-12-18T00:00:00.000Z",
        decidedAt: null,
      },
    ];

    expect(canEditCostCenter({ costCenterBatches: batches }, ccs[0])).toBe(false);
    expect(
      hasPendingDeactivationForCostCenter({ costCenters: ccs, costCenterBatches: batches }, "cc-subsub"),
    ).toBe(true);
    expect(
      isCostCenterUsableForBudget({ costCenters: ccs, costCenterBatches: batches }, ccs[2]),
    ).toBe(false);
  });
});
