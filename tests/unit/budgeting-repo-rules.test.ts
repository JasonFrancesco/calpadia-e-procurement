import { describe, expect, it } from "vitest";
import {
  applyCostCenterEditCascade,
  buildCostCenterPath,
  canEditCostCenter,
  computeBudgetRollupSummary,
  deriveCostCenterAbbr,
  evaluateBudgetUsageWithAdhoc,
  expandCostCenterImportRows,
  generateHierarchicalCostCenterCode,
  generateNextCostCenterCode,
  hasActiveBudgetHoldInSubtree,
  hasPendingDeactivationForCostCenter,
  isAdhocBudgetName,
  isCostCenterUsableForBudget,
  isNameUniqueUnderParent,
  previewEditImpact,
  validateBudgetItemsAgainstPagu,
} from "@/lib/domain/budgeting-rules";
import {
  applyOrUpdateBudgetHoldOnPrSubmit,
  releaseBudgetHold,
  settleBudgetHoldOnPrApproved,
} from "@/lib/domain/budget-settlement";
import type {
  BudgetAllocationRecord,
  BudgetPlanRecord,
  CostCenterBatchRecord,
  CostCenterRecord,
  PurchaseRequisitionRecord,
  EprocStoreData,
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
        budgetName: "Operasional Network",
        budgetType: "OPEX",
        implementationQuarter: "Q1",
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

  it("menghitung akumulasi anggaran bottom-up (4 Sub sub-unit -> Sub-unit -> Unit -> Total Perusahaan)", () => {
    const now = "2026-12-21T00:00:00.000Z";
    const mkCc = (
      id: string,
      code: string,
      ownName: string,
      levelType: CostCenterRecord["levelType"],
      parentCostCenterId: string | null,
      unitName: string,
      subUnitName: string | null = null,
      subSubUnitName: string | null = null,
    ): CostCenterRecord => ({
      id,
      code,
      name: buildCostCenterPath(unitName, subUnitName, subSubUnitName),
      ownName,
      levelType,
      parentCostCenterId,
      unitName,
      subUnitName,
      subSubUnitName,
      unitId: null,
      subUnitId: null,
      subSubUnitId: null,
      approvalStatus: "ACTIVE",
      isActive: true,
      batchId: "b-rollup",
      createdAt: now,
      updatedAt: now,
    });

    const ccs: CostCenterRecord[] = [
      mkCc("u1", "CC-01", "Divisi IT", "UNIT", null, "Divisi IT"),
      mkCc("su1", "CC-01-INF", "Infra", "SUB_UNIT", "u1", "Divisi IT", "Infra"),
      mkCc("ss1", "CC-01-INF-S1", "Tim 1", "SUB_SUB_UNIT", "su1", "Divisi IT", "Infra", "Tim 1"),
      mkCc("ss2", "CC-01-INF-S2", "Tim 2", "SUB_SUB_UNIT", "su1", "Divisi IT", "Infra", "Tim 2"),
      mkCc("ss3", "CC-01-INF-S3", "Tim 3", "SUB_SUB_UNIT", "su1", "Divisi IT", "Infra", "Tim 3"),
      mkCc("ss4", "CC-01-INF-S4", "Tim 4", "SUB_SUB_UNIT", "su1", "Divisi IT", "Infra", "Tim 4"),
      mkCc("u2", "CC-02", "Divisi Finance", "UNIT", null, "Divisi Finance"),
    ];

    const mkAlloc = (
      id: string,
      costCenterId: string,
      budgetName: string,
      budgetType: "CAPEX" | "OPEX",
      q: "Q1" | "Q2" | "Q3" | "Q4",
      amt: number,
    ): BudgetAllocationRecord => ({
      id,
      costCenterId,
      fiscalYear: 2026,
      budgetName,
      budgetType,
      implementationQuarter: q,
      annualAmount: amt,
      allocatedAmount: amt,
      realizedAmount: 0,
      heldAmount: 0,
      updatedAt: now,
    });

    // Skenario bisnis: 4 sub sub-unit @ 1M (Tim 1 punya 2 Nama Anggaran: 600jt + 400jt = 1M),
    // Sub-unit punya 500jt langsung -> 4.5M, Unit punya 500jt langsung -> 5M,
    // Divisi Finance punya 3M -> Total Perusahaan = 8M
    const allocs: BudgetAllocationRecord[] = [
      mkAlloc("a1", "ss1", "Server", "CAPEX", "Q1", 600_000_000),
      mkAlloc("a2", "ss1", "Lisensi Cloud", "OPEX", "Q2", 400_000_000),
      mkAlloc("a3", "ss2", "Jaringan", "CAPEX", "Q1", 1_000_000_000),
      mkAlloc("a4", "ss3", "Keamanan", "OPEX", "Q3", 1_000_000_000),
      mkAlloc("a5", "ss4", "Perangkat", "CAPEX", "Q4", 1_000_000_000),
      mkAlloc("a6", "su1", "Cadangan Sub-unit", "OPEX", "Q2", 500_000_000),
      mkAlloc("a7", "u1", "Cadangan Unit", "OPEX", "Q1", 500_000_000),
      mkAlloc("a8", "u2", "Operasional Finance", "OPEX", "Q1", 3_000_000_000),
    ];

    const summary = computeBudgetRollupSummary({
      costCenters: ccs,
      budgetAllocations: allocs,
      fiscalYear: 2026,
    });

    expect(summary.unitCount).toBe(2);
    expect(summary.companyAllocated).toBe(8_000_000_000);
    const unitIt = summary.units.find((u) => u.costCenterId === "u1")!;
    expect(unitIt.ownAllocated).toBe(500_000_000);
    expect(unitIt.childrenAllocated).toBe(4_500_000_000);
    expect(unitIt.rollupAllocated).toBe(5_000_000_000);
    expect(unitIt.children[0].rollupAllocated).toBe(4_500_000_000);
    expect(unitIt.children[0].children[0].rollupAllocated).toBe(1_000_000_000);
    expect(unitIt.children[0].children[0].directItemCount).toBe(2);
  });

  it("mendeteksi pos Ad-hoc dan mengevaluasi pengajuan reguler, over-budget nyomot Ad-hoc, Ad-hoc only, dan Hard Block", () => {
    expect(isAdhocBudgetName("Adhoc")).toBe(true);
    expect(isAdhocBudgetName("Ad-hoc CapEx Network")).toBe(true);
    expect(isAdhocBudgetName("Anggaran Ad Hoc OpEx")).toBe(true);
    expect(isAdhocBudgetName("Pengadaan Switch & Router Core")).toBe(false);

    // 1. Dalam batas pos Excel (600jt) -> normal, tanpa Ad-hoc
    const normal = evaluateBudgetUsageWithAdhoc({
      estimatedAmount: 500_000_000,
      mode: "REGULAR",
      regularRemaining: 600_000_000,
      adhocRemaining: 200_000_000,
    });
    expect(normal.allowed).toBe(true);
    expect(normal.usesAdhoc).toBe(false);
    expect(normal.regularHoldAmount).toBe(500_000_000);
    expect(normal.adhocHoldAmount).toBe(0);

    // 2. Melebihi pos Excel (700jt > 600jt) tapi selisih 100jt <= Ad-hoc (200jt) -> lolos + approval di PR
    const overflow = evaluateBudgetUsageWithAdhoc({
      estimatedAmount: 700_000_000,
      mode: "REGULAR",
      regularRemaining: 600_000_000,
      adhocRemaining: 200_000_000,
    });
    expect(overflow.allowed).toBe(true);
    expect(overflow.usesAdhoc).toBe(true);
    expect(overflow.requiresPrAdhocApproval).toBe(true);
    expect(overflow.regularHoldAmount).toBe(600_000_000);
    expect(overflow.adhocHoldAmount).toBe(100_000_000);

    // 3. Melebihi gabungan pos Excel (600jt) + Ad-hoc (200jt) = 850jt -> HARD BLOCK
    const blocked = evaluateBudgetUsageWithAdhoc({
      estimatedAmount: 850_000_000,
      mode: "REGULAR",
      regularRemaining: 600_000_000,
      adhocRemaining: 200_000_000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.hardBlocked).toBe(true);
    expect(blocked.shortfall).toBe(50_000_000);

    // 4. Belanja Ad-hoc di luar Excel (150jt <= 200jt) -> lolos + approval di PR
    const adhocOnlyOk = evaluateBudgetUsageWithAdhoc({
      estimatedAmount: 150_000_000,
      mode: "ADHOC_ONLY",
      regularRemaining: 0,
      adhocRemaining: 200_000_000,
    });
    expect(adhocOnlyOk.allowed).toBe(true);
    expect(adhocOnlyOk.usesAdhoc).toBe(true);
    expect(adhocOnlyOk.regularHoldAmount).toBe(0);
    expect(adhocOnlyOk.adhocHoldAmount).toBe(150_000_000);

    // 5. Belanja Ad-hoc di luar Excel melebihi sisa Ad-hoc (250jt > 200jt) -> HARD BLOCK
    const adhocOnlyBlocked = evaluateBudgetUsageWithAdhoc({
      estimatedAmount: 250_000_000,
      mode: "ADHOC_ONLY",
      regularRemaining: 0,
      adhocRemaining: 200_000_000,
    });
    expect(adhocOnlyBlocked.allowed).toBe(false);
    expect(adhocOnlyBlocked.hardBlocked).toBe(true);
    expect(adhocOnlyBlocked.shortfall).toBe(50_000_000);
  });

  it("otomatis memisahkan Unit, Sub-unit, dan Sub sub-unit dari baris datar Excel/CSV", () => {
    const res = expandCostCenterImportRows({
      rows: [
        {
          rowNo: 2,
          unit: "School of Computer Science",
          subUnit: "Computer Science",
          subSubUnit: "Software Engineer",
        },
        {
          rowNo: 3,
          unit: "School of Computer Science",
          subUnit: "Computer Science",
          subSubUnit: "Artificial Intelligence",
        },
      ],
      existingCostCenters: [],
    });

    expect(res.rowErrors).toHaveLength(0);
    expect(res.skippedExistingCount).toBe(0);
    expect(res.items.map((i) => [i.levelType, i.ownName, i.parentKey])).toEqual([
      ["UNIT", "School of Computer Science", null],
      ["SUB_UNIT", "Computer Science", "school of computer science::::"],
      [
        "SUB_SUB_UNIT",
        "Software Engineer",
        "school of computer science::computer science::",
      ],
      [
        "SUB_SUB_UNIT",
        "Artificial Intelligence",
        "school of computer science::computer science::",
      ],
    ]);

    // Verifikasi generate kode berjenjang menghasilkan CC-01, CC-01-CS, CC-01-CS-SE, CC-01-CS-AI
    const used = new Set<string>();
    const codeByKey = new Map<string, string>();
    const codes = res.items.map((item) => {
      const parentCode = item.parentKey ? codeByKey.get(item.parentKey) ?? null : null;
      const code = generateHierarchicalCostCenterCode({
        existingCodes: used,
        levelType: item.levelType,
        ownName: item.ownName,
        parentCode,
      });
      used.add(code);
      codeByKey.set(item.hierarchyKey, code);
      return code;
    });
    expect(codes).toEqual(["CC-01", "CC-01-CS", "CC-01-CS-SE", "CC-01-CS-AI"]);
  });

  it("mendeduplikasi baris induk eksplisit/terbalik, mengelompokkan multi-unit (DFS), dan mendukung Smart Sync + fill-down", () => {
    // 1. Baris induk eksplisit muncul setelah anak & format campuran -> tidak duplikat palsu
    const mixed = expandCostCenterImportRows({
      rows: [
        { rowNo: 2, unit: "IT", subUnit: "Infra", subSubUnit: "Network" },
        { rowNo: 3, unit: "Finance", subUnit: "Accounting", subSubUnit: null },
        { rowNo: 4, unit: "IT", subUnit: "Infra", subSubUnit: "Security" },
        { rowNo: 5, unit: "IT", subUnit: null, subSubUnit: null },
      ],
      existingCostCenters: [],
    });
    expect(mixed.rowErrors).toHaveLength(0);
    expect(mixed.items.map((i) => i.fullName)).toEqual([
      "IT",
      "IT > Infra",
      "IT > Infra > Network",
      "IT > Infra > Security",
      "Finance",
      "Finance > Accounting",
    ]);

    // 2. Duplikat baris daun persis tetap menghasilkan error validasi
    const dupLeaf = expandCostCenterImportRows({
      rows: [
        { rowNo: 2, unit: "IT", subUnit: "Infra", subSubUnit: "Network" },
        { rowNo: 3, unit: "it", subUnit: "infra", subSubUnit: "network" },
      ],
      existingCostCenters: [],
    });
    expect(dupLeaf.rowErrors).toHaveLength(1);
    expect(dupLeaf.rowErrors[0].rowNo).toBe(3);

    // 3. Smart Sync & canonicalization terhadap induk ACTIVE yang sudah ada
    const existing = makeHierarchy(); // IT (CC-0001), IT > Infra (CC-0002), IT > Infra > Network (CC-0003)
    const smart = expandCostCenterImportRows({
      rows: [
        { rowNo: 2, unit: "it", subUnit: "infra", subSubUnit: "network" }, // sudah ada -> skip
        { rowNo: 3, unit: "it", subUnit: "Cloud", subSubUnit: "DevOps" }, // tambah Sub-unit + Sub sub-unit baru di bawah IT
      ],
      existingCostCenters: existing,
    });
    expect(smart.rowErrors).toHaveLength(0);
    expect(smart.skippedExistingCount).toBe(1);
    expect(smart.items.map((i) => [i.levelType, i.unitName, i.ownName])).toEqual([
      ["SUB_UNIT", "IT", "Cloud"],
      ["SUB_SUB_UNIT", "IT", "DevOps"],
    ]);

    // 4. Fill-down ketika kolom induk dikosongkan di baris lanjutan, dan tolak jika Unit diisi tapi Sub Unit dilewati
    const fillDown = expandCostCenterImportRows({
      rows: [
        {
          rowNo: 2,
          unit: "School of Computer Science",
          subUnit: "Computer Science",
          subSubUnit: "Software Engineer",
        },
        { rowNo: 3, unit: "", subUnit: "", subSubUnit: "Artificial Intelligence" },
      ],
      existingCostCenters: [],
    });
    expect(fillDown.rowErrors).toHaveLength(0);
    expect(fillDown.items).toHaveLength(4);

    const skippedSub = expandCostCenterImportRows({
      rows: [{ rowNo: 2, unit: "IT", subUnit: "", subSubUnit: "Network" }],
      existingCostCenters: [],
    });
    expect(skippedSub.rowErrors).toHaveLength(1);
    expect(skippedSub.rowErrors[0].column).toBe("sub_unit");

    // 5. Tolak menambah anak jika induk masih PENDING_APPROVAL dari batch sebelumnya
    const pendingParent = expandCostCenterImportRows({
      rows: [{ rowNo: 2, unit: "HR", subUnit: "Recruitment", subSubUnit: null }],
      existingCostCenters: [
        {
          id: "cc-pending",
          code: "CC-09",
          ownName: "HR",
          unitName: "HR",
          subUnitName: null,
          subSubUnitName: null,
          approvalStatus: "PENDING_APPROVAL",
        },
      ],
    });
    expect(pendingParent.rowErrors).toHaveLength(1);
    expect(pendingParent.rowErrors[0].message).toMatch(/Menunggu Approval/);
  });

  it("menghitung Total Pagu, Total Anggaran Sisa (Pagu - Mata Anggaran), import Pagu CC, dan Hard Block Pagu", () => {
    // 1. Import CC dengan kolom Pagu opsional (hanya leaf yang mendapat pagu dari baris itu)
    const imp = expandCostCenterImportRows({
      rows: [
        {
          rowNo: 2,
          unit: "IT",
          subUnit: "Infra",
          subSubUnit: "Network",
          pagu: "300.000.000",
        },
        {
          rowNo: 3,
          unit: "IT",
          subUnit: "Infra",
          subSubUnit: null,
          pagu: "200.000.000",
        },
      ],
      existingCostCenters: [],
    });
    expect(imp.rowErrors).toHaveLength(0);
    expect(imp.items.map((i) => [i.levelType, i.ownName, i.paguAmount])).toEqual([
      ["UNIT", "IT", 0],
      ["SUB_UNIT", "Infra", 200_000_000],
      ["SUB_SUB_UNIT", "Network", 300_000_000],
    ]);

    const invalidPagu = expandCostCenterImportRows({
      rows: [{ rowNo: 2, unit: "IT", subUnit: null, subSubUnit: null, pagu: "-100" }],
      existingCostCenters: [],
    });
    expect(invalidPagu.rowErrors).toHaveLength(1);
    expect(invalidPagu.rowErrors[0].column).toBe("pagu");

    // 2. Rollup Pagu & Sisa Pagu (500jt Pagu - 200jt Mata Anggaran = 300jt Sisa)
    const now = "2026-12-28T00:00:00.000Z";
    const ccs = makeHierarchy();
    ccs[0].paguAmount = 0; // IT (Unit)
    ccs[1].paguAmount = 200_000_000; // Infra (Sub-unit)
    ccs[2].paguAmount = 300_000_000; // Network (Sub sub-unit)

    const allocs: BudgetAllocationRecord[] = [
      {
        id: "al-net",
        costCenterId: "cc-subsub",
        fiscalYear: 2026,
        budgetName: "Router Core",
        budgetType: "CAPEX",
        implementationQuarter: "Q1",
        annualAmount: 200_000_000,
        allocatedAmount: 200_000_000,
        realizedAmount: 0,
        heldAmount: 0,
        updatedAt: now,
      },
    ];

    const summary = computeBudgetRollupSummary({
      costCenters: ccs,
      budgetAllocations: allocs,
      fiscalYear: 2026,
    });
    expect(summary.companyPagu).toBe(500_000_000);
    expect(summary.companyMataAnggaran).toBe(200_000_000);
    expect(summary.companyPaguRemaining).toBe(300_000_000);
    expect(summary.units[0].childrenPagu).toBe(500_000_000);
    expect(summary.units[0].rollupPagu).toBe(500_000_000);
    expect(summary.units[0].rollupPaguRemaining).toBe(300_000_000);

    // 3. Hard block jika total Mata Anggaran melebihi Pagu CC (> 0), lolos jika Pagu CC === 0
    const blocked = validateBudgetItemsAgainstPagu({
      fiscalYear: 2026,
      costCenters: ccs,
      existingAllocations: allocs,
      incomingItems: [
        {
          costCenterId: "cc-subsub",
          budgetType: "OPEX",
          budgetName: "Bandwidth",
          implementationQuarter: "Q2",
          allocatedBudget: 150_000_000, // 200jt + 150jt = 350jt > 300jt Pagu
        },
      ],
    });
    expect(blocked).toHaveLength(1);
    expect(blocked[0].excessAmount).toBe(50_000_000);

    const allowedWhenUnset = validateBudgetItemsAgainstPagu({
      fiscalYear: 2026,
      costCenters: ccs,
      existingAllocations: allocs,
      incomingItems: [
        {
          costCenterId: "cc-unit", // paguAmount === 0 -> skip hard block
          budgetType: "OPEX",
          budgetName: "Operasional Unit",
          implementationQuarter: "Q1",
          allocatedBudget: 100_000_000,
        },
      ],
    });
    expect(allowedWhenUnset).toHaveLength(0);

    // 4. Total Anggaran Sisa (companyEffectiveRemaining) = akumulasi Sisa Tersedia setelah hold & realisasi PR
    allocs[0].heldAmount = 50_000_000;
    allocs[0].realizedAmount = 75_000_000;
    const afterUsage = computeBudgetRollupSummary({
      costCenters: ccs,
      budgetAllocations: allocs,
      fiscalYear: 2026,
    });
    // Pagu efektif: Infra 200jt + Network 300jt = 500jt; terpakai/hold = 125jt -> Sisa = 375jt, Terpakai (realized) = 75jt
    expect(afterUsage.companyEffectivePagu).toBe(500_000_000);
    expect(afterUsage.companyEffectiveRemaining).toBe(375_000_000);
    expect(afterUsage.companyRealized).toBe(75_000_000);
  });

  it("menyelaraskan Budget Hold : PR Disetujui mengikuti nominal PR final dan mengembalikan selisih hold ke Sisa Anggaran (Reguler & Ad-hoc)", () => {
    const now = "2026-12-28T10:00:00.000Z";
    const ccs = makeHierarchy();

    // Skenario 1: Hold Reguler 500jt, PR disetujui hanya 300jt -> realized 300jt, held 0, sisa +200jt kembali
    const regularAlloc: BudgetAllocationRecord = {
      id: "alloc-reg",
      costCenterId: "cc-unit",
      fiscalYear: 2026,
      budgetName: "Lisensi Enterprise",
      budgetType: "OPEX",
      implementationQuarter: "Q1",
      annualAmount: 1_500_000_000,
      allocatedAmount: 1_500_000_000,
      realizedAmount: 0,
      heldAmount: 500_000_000,
      updatedAt: now,
    };
    const plan1: BudgetPlanRecord = {
      id: "plan-1",
      planCode: "BPL-2026-0001",
      budgetAllocationId: "alloc-reg",
      budgetName: "Lisensi Enterprise",
      costCenterId: "cc-unit",
      budgetType: "OPEX",
      title: "Pengadaan Lisensi",
      estimatedAmount: 500_000_000,
      initialHoldAmount: 500_000_000,
      regularHoldAmount: 500_000_000,
      adhocHoldAmount: 0,
      usesAdhoc: false,
      plannedQuarter: "Q1",
      plannedYear: 2026,
      status: "USED_IN_PR",
      cancelReason: null,
      createdBy: "u1",
      createdByName: "Req",
      createdAt: now,
      updatedAt: now,
    };
    const pr1 = {
      id: "pr-1",
      prNumber: "PR-2026-0001",
      budgetPlanId: "plan-1",
      costCenterId: "cc-unit",
      budgetType: "OPEX",
      estimatedAmount: 300_000_000,
    } as PurchaseRequisitionRecord;

    const fakeStore = {
      costCenters: ccs,
      budgetAllocations: [regularAlloc],
      budgetPlans: [plan1],
      budgetLedgerHistories: [],
    } as unknown as EprocStoreData;

    const res1 = settleBudgetHoldOnPrApproved({
      data: fakeStore,
      plan: plan1,
      pr: pr1,
      actorUsername: "approver.dir",
      now,
    });
    expect(res1.ok).toBe(true);
    if (res1.ok) {
      expect(res1.finalPrAmount).toBe(300_000_000);
      expect(res1.realizedRegular).toBe(300_000_000);
      expect(res1.releasedSurplus).toBe(200_000_000);
    }
    expect(regularAlloc.heldAmount).toBe(0);
    expect(regularAlloc.realizedAmount).toBe(300_000_000);
    expect(regularAlloc.allocatedAmount - regularAlloc.realizedAmount - regularAlloc.heldAmount).toBe(
      1_200_000_000,
    );
    expect(plan1.status).toBe("PR_APPROVED");
    expect(plan1.estimatedAmount).toBe(300_000_000);
    expect(plan1.initialHoldAmount).toBe(500_000_000);

    // Skenario 2: Hold Reguler 400jt + Ad-hoc 100jt = 500jt, PR disetujui 350jt -> Ad-hoc 100jt kembali utuh, Reguler realized 350jt + 50jt kembali
    const reg2: BudgetAllocationRecord = {
      id: "alloc-reg-2",
      costCenterId: "cc-subsub",
      fiscalYear: 2026,
      budgetName: "Switch",
      budgetType: "CAPEX",
      implementationQuarter: "Q1",
      annualAmount: 400_000_000,
      allocatedAmount: 400_000_000,
      realizedAmount: 0,
      heldAmount: 400_000_000,
      updatedAt: now,
    };
    const adhoc2: BudgetAllocationRecord = {
      id: "alloc-adhoc-2",
      costCenterId: "cc-unit",
      fiscalYear: 2026,
      budgetName: "",
      budgetType: "ADHOC",
      implementationQuarter: null,
      annualAmount: 200_000_000,
      allocatedAmount: 200_000_000,
      realizedAmount: 0,
      heldAmount: 100_000_000,
      updatedAt: now,
    };
    const plan2: BudgetPlanRecord = {
      id: "plan-2",
      planCode: "BPL-2026-0002",
      budgetAllocationId: "alloc-reg-2",
      budgetName: "Switch",
      costCenterId: "cc-subsub",
      budgetType: "CAPEX",
      title: "Switch Network",
      estimatedAmount: 500_000_000,
      initialHoldAmount: 500_000_000,
      regularHoldAmount: 400_000_000,
      adhocAllocationId: "alloc-adhoc-2",
      adhocHoldAmount: 100_000_000,
      adhocHoldBreakdown: [{ allocationId: "alloc-adhoc-2", amount: 100_000_000 }],
      usesAdhoc: true,
      plannedQuarter: "Q1",
      plannedYear: 2026,
      status: "USED_IN_PR",
      cancelReason: null,
      createdBy: "u1",
      createdByName: "Req",
      createdAt: now,
      updatedAt: now,
    };
    const pr2 = {
      id: "pr-2",
      prNumber: "PR-2026-0002",
      budgetPlanId: "plan-2",
      costCenterId: "cc-subsub",
      budgetType: "CAPEX",
      estimatedAmount: 350_000_000,
    } as PurchaseRequisitionRecord;

    const fakeStore2 = {
      costCenters: ccs,
      budgetAllocations: [reg2, adhoc2],
      budgetPlans: [plan2],
      budgetLedgerHistories: [],
    } as unknown as EprocStoreData;

    const res2 = settleBudgetHoldOnPrApproved({
      data: fakeStore2,
      plan: plan2,
      pr: pr2,
      actorUsername: "eproc.officer",
      now,
    });
    expect(res2.ok).toBe(true);
    expect(reg2.heldAmount).toBe(0);
    expect(reg2.realizedAmount).toBe(350_000_000);
    expect(adhoc2.heldAmount).toBe(0);
    expect(adhoc2.realizedAmount).toBe(0);
    expect(plan2.estimatedAmount).toBe(350_000_000);
    expect(plan2.adhocHoldAmount).toBe(0);
    expect(plan2.usesAdhoc).toBe(false);

    // Skenario 3: Reject PR dengan multi-Ad-hoc tidak memotong hold milik plan lain di pos reguler dan melepas semua kantong Ad-hoc
    const reg3: BudgetAllocationRecord = {
      ...reg2,
      id: "alloc-reg-3",
      heldAmount: 100_000_000, // 60jt Plan 3 + 40jt Plan lain
      realizedAmount: 0,
    };
    const adhocOwn: BudgetAllocationRecord = {
      ...adhoc2,
      id: "alloc-adhoc-own",
      costCenterId: "cc-subsub",
      heldAmount: 30_000_000,
    };
    const adhocParent: BudgetAllocationRecord = {
      ...adhoc2,
      id: "alloc-adhoc-parent",
      costCenterId: "cc-unit",
      heldAmount: 20_000_000,
    };
    const plan3: BudgetPlanRecord = {
      ...plan2,
      id: "plan-3",
      budgetAllocationId: "alloc-reg-3",
      estimatedAmount: 110_000_000,
      regularHoldAmount: 60_000_000,
      adhocAllocationId: "alloc-adhoc-own",
      adhocHoldAmount: 50_000_000,
      adhocHoldBreakdown: [
        { allocationId: "alloc-adhoc-own", amount: 30_000_000 },
        { allocationId: "alloc-adhoc-parent", amount: 20_000_000 },
      ],
      status: "USED_IN_PR",
    };
    const fakeStore3 = {
      costCenters: ccs,
      budgetAllocations: [reg3, adhocOwn, adhocParent],
      budgetPlans: [plan3],
      budgetLedgerHistories: [],
    } as unknown as EprocStoreData;

    releaseBudgetHold({
      data: fakeStore3,
      plan: plan3,
      movementType: "RELEASE_REJECT",
      nextStatus: "RELEASED",
      reasonNote: "PR ditolak",
      actorUsername: "approver.mgr",
      now,
    });
    expect(reg3.heldAmount).toBe(40_000_000); // hold 40jt milik plan lain tetap utuh!
    expect(adhocOwn.heldAmount).toBe(0);
    expect(adhocParent.heldAmount).toBe(0);
    expect(plan3.status).toBe("RELEASED");

    // Skenario 4: PR dengan Budget Plan yang sudah CANCELLED ditolak saat approval final
    const blockedCancelled = settleBudgetHoldOnPrApproved({
      data: fakeStore3,
      plan: plan3,
      pr: { ...pr2, budgetPlanId: "plan-3", estimatedAmount: 50_000_000 } as PurchaseRequisitionRecord,
      actorUsername: "approver.dir",
      now,
    });
    expect(blockedCancelled.ok).toBe(false);
  });

  it("menjaga Zero-Sum Pagu saat Realokasi Anggaran antar CC, memindahkan dana Delete ke Ad-hoc, dan memblokir edit induk saat turunan pending", () => {
    const now = "2026-12-28T12:00:00.000Z";
    const ccs = makeHierarchy();
    // Semua paguAmount = 0 agar ownEffectivePagu dinamis mengikuti total alokasi per tahun
    ccs.forEach((c) => {
      c.paguAmount = 0;
    });

    const allocs: BudgetAllocationRecord[] = [
      {
        id: "al-unit-opex",
        costCenterId: "cc-unit",
        fiscalYear: 2026,
        budgetName: "Lisensi",
        budgetType: "OPEX",
        implementationQuarter: "Q1",
        annualAmount: 300_000_000,
        allocatedAmount: 300_000_000,
        realizedAmount: 0,
        heldAmount: 0,
        updatedAt: now,
      },
      {
        id: "al-sub-capex",
        costCenterId: "cc-sub",
        fiscalYear: 2026,
        budgetName: "Server",
        budgetType: "CAPEX",
        implementationQuarter: "Q1",
        annualAmount: 200_000_000,
        allocatedAmount: 200_000_000,
        realizedAmount: 0,
        heldAmount: 0,
        updatedAt: now,
      },
      {
        id: "al-sub-adhoc",
        costCenterId: "cc-sub",
        fiscalYear: 2026,
        budgetName: "Ad-hoc",
        budgetType: "ADHOC",
        implementationQuarter: null,
        annualAmount: 50_000_000,
        allocatedAmount: 50_000_000,
        realizedAmount: 0,
        heldAmount: 0,
        updatedAt: now,
      },
    ];

    const before = computeBudgetRollupSummary({
      costCenters: ccs,
      budgetAllocations: allocs,
      fiscalYear: 2026,
    });
    expect(before.companyEffectivePagu).toBe(550_000_000);
    expect(before.units[0].ownEffectivePagu).toBe(300_000_000);
    expect(before.units[0].children[0].ownEffectivePagu).toBe(250_000_000);

    // 1. Realokasi Anggaran 100jt dari Unit IT -> Sub-unit Infra (paguAmount tetap 0)
    allocs[0].allocatedAmount -= 100_000_000;
    allocs[0].annualAmount -= 100_000_000;
    allocs[1].allocatedAmount += 100_000_000;
    allocs[1].annualAmount += 100_000_000;

    const afterRealloc = computeBudgetRollupSummary({
      costCenters: ccs,
      budgetAllocations: allocs,
      fiscalYear: 2026,
    });
    expect(afterRealloc.units[0].ownEffectivePagu).toBe(200_000_000); // Turun 100jt
    expect(afterRealloc.units[0].children[0].ownEffectivePagu).toBe(350_000_000); // Naik 100jt
    expect(afterRealloc.units[0].rollupEffectivePagu).toBe(550_000_000); // Rollup Unit tetap
    expect(afterRealloc.companyEffectivePagu).toBe(550_000_000); // Total Perusahaan tetap Zero-Sum

    // 2. Delete Mata Anggaran "Server" (300jt) -> dana masuk ke Ad-hoc Sub-unit Infra
    const removed = allocs.splice(1, 1)[0];
    const adhocSub = allocs.find(
      (a) => a.costCenterId === removed.costCenterId && a.budgetType === "ADHOC",
    )!;
    adhocSub.allocatedAmount += removed.allocatedAmount;
    adhocSub.annualAmount += removed.allocatedAmount;

    const afterDelete = computeBudgetRollupSummary({
      costCenters: ccs,
      budgetAllocations: allocs,
      fiscalYear: 2026,
    });
    expect(adhocSub.allocatedAmount).toBe(350_000_000);
    expect(afterDelete.units[0].children[0].ownEffectivePagu).toBe(350_000_000);
    expect(afterDelete.companyEffectivePagu).toBe(550_000_000);

    // 3. canEditCostCenter memblokir edit induk saat turunan punya pending edit batch
    const childPendingBatch: CostCenterBatchRecord[] = [
      {
        id: "batch-child-edit",
        batchCode: "CCB-2026-0099",
        batchType: "EDIT_BATCH",
        sourceFileName: null,
        createdCostCenterIds: [],
        editProposal: {
          targetCostCenterId: "cc-subsub",
          previousOwnName: "Network",
          previousFullName: "IT > Infra > Network",
          previousIsActive: true,
          proposedOwnName: "NetOps",
          proposedFullName: "IT > Infra > NetOps",
          proposedIsActive: true,
          changeNotes: "Rename",
          impactedDescendants: [],
        },
        status: "PENDING_APPROVAL",
        submittedBy: "u-1",
        submittedByName: "Staf Finance",
        decidedBy: null,
        decidedByName: null,
        decisionNotes: null,
        createdAt: now,
        decidedAt: null,
      },
    ];
    expect(canEditCostCenter({ costCenters: ccs, costCenterBatches: childPendingBatch }, ccs[0])).toBe(
      false,
    );
    expect(canEditCostCenter({ costCenters: ccs, costCenterBatches: childPendingBatch }, ccs[1])).toBe(
      false,
    );
  });

  it("Deferred Hold: saldo baru berkurang saat Submit PR (reguler dulu lalu Ad-hoc), dan cancel/reject mengembalikan dana ke pos masing-masing", () => {
    const now = "2026-12-30T03:00:00.000Z";
    const ccs = makeHierarchy();
    const regularAlloc: BudgetAllocationRecord = {
      id: "alloc-reg-1",
      uid: "MA-2026-0001",
      costCenterId: "cc-unit",
      fiscalYear: 2026,
      budgetName: "Server Core",
      budgetType: "CAPEX",
      implementationQuarter: "Q1",
      annualAmount: 1_000_000,
      allocatedAmount: 1_000_000,
      realizedAmount: 0,
      heldAmount: 0,
      updatedAt: now,
    };
    const adhocAlloc: BudgetAllocationRecord = {
      id: "alloc-adhoc-1",
      uid: "MA-2026-0002",
      costCenterId: "cc-unit",
      fiscalYear: 2026,
      budgetName: "Ad-hoc",
      budgetType: "ADHOC",
      implementationQuarter: null,
      annualAmount: 500_000,
      allocatedAmount: 500_000,
      realizedAmount: 0,
      heldAmount: 0,
      updatedAt: now,
    };
    // Plan disimpan dengan Sisa Anggaran Rp 1.000.000 + Nominal Ad-hoc Rp 300.000 (holdActivated: false)
    const plan: BudgetPlanRecord = {
      id: "plan-def-1",
      planCode: "BPL-2026-0100",
      budgetAllocationId: regularAlloc.id,
      budgetName: regularAlloc.budgetName,
      costCenterId: "cc-unit",
      budgetType: "CAPEX",
      title: "Pengadaan Server",
      estimatedAmount: 1_300_000,
      initialHoldAmount: 1_300_000,
      plannedAdhocAmount: 300_000,
      holdActivated: false,
      regularHoldAmount: 0,
      adhocAllocationId: adhocAlloc.id,
      adhocHoldAmount: 0,
      adhocHoldBreakdown: [],
      usesAdhoc: true,
      adhocApprovalStage: "PR",
      plannedQuarter: "Q1",
      plannedYear: 2026,
      status: "HOLD_BUDGET_SUBMITTED",
      cancelReason: null,
      createdBy: "u-req",
      createdByName: "Requestor",
      createdAt: now,
      updatedAt: now,
    };
    const store = {
      costCenters: ccs,
      budgetAllocations: [regularAlloc, adhocAlloc],
      budgetPlans: [plan],
      budgetLedgerHistories: [],
    } as unknown as EprocStoreData;

    // 1. Sebelum PR di-submit, saldo belum berkurang sama sekali
    expect(regularAlloc.heldAmount).toBe(0);
    expect(adhocAlloc.heldAmount).toBe(0);

    // 2. Requestor Submit PR sebesar Rp 450.000 (masih muat di Reguler Rp 1.000.000) ->
    // Utamakan Mata Anggaran reguler dulu (Rp 450.000), Ad-hoc tidak terpakai (Rp 0) meski plafon Ad-hoc Rp 300.000 diajukan
    const submitFitRes = applyOrUpdateBudgetHoldOnPrSubmit({
      data: store,
      plan,
      prEstimatedAmount: 450_000,
      prNumber: "PR-2026-0100",
      actorUsername: "requestor.it",
      now,
    });
    expect(submitFitRes.ok).toBe(true);
    expect(regularAlloc.heldAmount).toBe(450_000);
    expect(adhocAlloc.heldAmount).toBe(0);
    expect(plan.regularHoldAmount).toBe(450_000);
    expect(plan.adhocHoldAmount).toBe(0);
    expect(plan.holdActivated).toBe(true);

    // 3. Re-submit PR naik menjadi Rp 1.150.000 (melebihi Reguler Rp 1.000.000) ->
    // Reguler habis Rp 1.000.000 dulu, BARU kekurangannya Rp 150.000 dipotong real-time dari Ad-hoc
    const submitOverflowRes = applyOrUpdateBudgetHoldOnPrSubmit({
      data: store,
      plan,
      prEstimatedAmount: 1_150_000,
      prNumber: "PR-2026-0100",
      actorUsername: "requestor.it",
      now,
    });
    expect(submitOverflowRes.ok).toBe(true);
    expect(regularAlloc.heldAmount).toBe(1_000_000);
    expect(adhocAlloc.heldAmount).toBe(150_000);
    expect(plan.regularHoldAmount).toBe(1_000_000);
    expect(plan.adhocHoldAmount).toBe(150_000);

    // 4. Jika PR dibatalkan / ditolak -> reguler kembali ke reguler (Rp 1.000.000), Ad-hoc kembali ke Ad-hoc (Rp 150.000)
    const rel = releaseBudgetHold({
      data: store,
      plan,
      movementType: "RELEASE_REJECT",
      nextStatus: "RELEASED",
      reasonNote: "PR ditolak",
      actorUsername: "approver.mgr",
      now,
    });
    expect(rel.releasedTotal).toBe(1_150_000);
    expect(regularAlloc.heldAmount).toBe(0);
    expect(adhocAlloc.heldAmount).toBe(0);
    expect(plan.regularHoldAmount).toBe(0);
    expect(plan.adhocHoldAmount).toBe(0);
  });

  it("Immediate Hold on Save: saat Simpan langsung hold pos reguler & Ad-hoc bersama, lalu Submit PR mengembalikan selisih tak terpakai", () => {
    const now = "2026-12-30T08:20:00.000Z";
    const ccs = makeHierarchy();
    const opexPosA: BudgetAllocationRecord = {
      id: "alloc-opex-a",
      uid: "MA-2026-0010",
      costCenterId: "cc-unit",
      fiscalYear: 2026,
      budgetName: "Lisensi Enterprise",
      budgetType: "OPEX",
      implementationQuarter: "Q2",
      annualAmount: 1_000_000_000,
      allocatedAmount: 1_000_000_000,
      realizedAmount: 0,
      heldAmount: 0,
      updatedAt: now,
    };
    const opexPosB: BudgetAllocationRecord = {
      id: "alloc-opex-b",
      uid: "MA-2026-0011",
      costCenterId: "cc-unit",
      fiscalYear: 2026,
      budgetName: "Konsultan TI",
      budgetType: "OPEX",
      implementationQuarter: "Q4",
      annualAmount: 900_000_000,
      allocatedAmount: 900_000_000,
      realizedAmount: 0,
      heldAmount: 900_000_000, // Langsung di-hold saat Simpan
      updatedAt: now,
    };
    const sharedAdhoc: BudgetAllocationRecord = {
      id: "alloc-adhoc-shared",
      uid: "MA-2026-0012",
      costCenterId: "cc-unit",
      fiscalYear: 2026,
      budgetName: "Ad-hoc",
      budgetType: "ADHOC",
      implementationQuarter: null,
      annualAmount: 200_000_000,
      allocatedAmount: 200_000_000,
      realizedAmount: 0,
      heldAmount: 100_000_000, // Langsung di-hold Rp 100 jt saat Simpan -> sisa Rp 100 jt untuk OPEX & CAPEX
      updatedAt: now,
    };
    const plan: BudgetPlanRecord = {
      id: "plan-imm-1",
      planCode: "BPL-2026-0200",
      budgetAllocationId: opexPosB.id,
      budgetName: opexPosB.budgetName,
      costCenterId: "cc-unit",
      budgetType: "OPEX",
      title: "Konsultan TI 2026",
      estimatedAmount: 1_000_000_000,
      initialHoldAmount: 1_000_000_000,
      plannedAdhocAmount: 100_000_000,
      holdActivated: true,
      regularHoldAmount: 900_000_000,
      adhocAllocationId: sharedAdhoc.id,
      adhocHoldAmount: 100_000_000,
      adhocHoldBreakdown: [{ allocationId: sharedAdhoc.id, amount: 100_000_000 }],
      usesAdhoc: true,
      adhocApprovalStage: "PR",
      plannedQuarter: "Q4",
      plannedYear: 2026,
      status: "HOLD_BUDGET_SUBMITTED",
      cancelReason: null,
      createdBy: "u-req",
      createdByName: "Requestor",
      createdAt: now,
      updatedAt: now,
    };
    const store = {
      costCenters: ccs,
      budgetAllocations: [opexPosA, opexPosB, sharedAdhoc],
      budgetPlans: [plan],
      budgetLedgerHistories: [],
    } as unknown as EprocStoreData;

    // 1. Setelah Simpan: OPEX tersisa 1M (pos A 1M + pos B 0), Ad-hoc bersama tersisa 100 jt
    expect(opexPosA.allocatedAmount - opexPosA.heldAmount + (opexPosB.allocatedAmount - opexPosB.heldAmount)).toBe(
      1_000_000_000,
    );
    expect(sharedAdhoc.allocatedAmount - sharedAdhoc.heldAmount).toBe(100_000_000);

    // 2. Submit PR Rp 600 jt -> Reguler terpakai Rp 600 jt (sisa Rp 300 jt balik), Ad-hoc balik penuh Rp 100 jt -> sisa Rp 200 jt
    const res1 = applyOrUpdateBudgetHoldOnPrSubmit({
      data: store,
      plan,
      prEstimatedAmount: 600_000_000,
      prNumber: "PR-2026-0200",
      actorUsername: "requestor.it",
      now,
    });
    expect(res1.ok).toBe(true);
    expect(opexPosB.heldAmount).toBe(600_000_000);
    expect(sharedAdhoc.heldAmount).toBe(0);
    expect(sharedAdhoc.allocatedAmount - sharedAdhoc.heldAmount).toBe(200_000_000);

    // 3. Jika PR direvisi naik jadi Rp 950 jt -> Reguler Rp 900 jt + Ad-hoc Rp 50 jt -> sisa Ad-hoc Rp 150 jt
    const res2 = applyOrUpdateBudgetHoldOnPrSubmit({
      data: store,
      plan,
      prEstimatedAmount: 950_000_000,
      prNumber: "PR-2026-0200",
      actorUsername: "requestor.it",
      now,
    });
    expect(res2.ok).toBe(true);
    expect(opexPosB.heldAmount).toBe(900_000_000);
    expect(sharedAdhoc.heldAmount).toBe(50_000_000);
    expect(sharedAdhoc.allocatedAmount - sharedAdhoc.heldAmount).toBe(150_000_000);
  });
});
