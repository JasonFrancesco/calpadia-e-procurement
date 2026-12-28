import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { buildCostCenterPath } from "@/lib/domain/budgeting-rules";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  mutateStore,
  type BudgetAllocationRecord,
  type BudgetImportItemRecord,
  type CostCenterLevelType,
  type CostCenterRecord,
} from "@/lib/store";

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Super Admin." },
      { status: 403 },
    );
  }

  const fiscalYear = new Date().getFullYear();
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const summary = await mutateStore((data) => {
    const now = new Date().toISOString();
    const ccBatchId = crypto.randomUUID();
    const budgetBatchId = crypto.randomUUID();

    // 1. Reset koleksi budgeting agar bersih tanpa duplikasi
    data.costCenters = [];
    data.costCenterBatches = [];
    data.costCenterChangeRequests = [];
    data.budgetImportBatches = [];
    data.budgetReallocations = [];
    data.companyBudgetCeilings = {};
    data.budgetAllocations = [];
    data.budgetPlans = [];
    data.budgetLedgerHistories = [];

    const mkCc = (
      code: string,
      ownName: string,
      levelType: CostCenterLevelType,
      parentCostCenterId: string | null,
      unitName: string,
      subUnitName: string | null = null,
      subSubUnitName: string | null = null,
    ): CostCenterRecord => {
      const rec: CostCenterRecord = {
        id: crypto.randomUUID(),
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
        batchId: ccBatchId,
        createdAt: now,
        updatedAt: now,
      };
      data.costCenters.push(rec);
      return rec;
    };

    // =========================================================================
    // A. DATA DUMMY SEBELUMNYA (DIKEMBALIKAN PERSIS)
    // =========================================================================
    // Unit CC-01: IT
    const uItOld = mkCc("CC-01", "IT", "UNIT", null, "IT");
    const suItInf = mkCc("CC-01-INF", "Infra", "SUB_UNIT", uItOld.id, "IT", "Infra");
    const suItDev = mkCc("CC-01-DEV", "DevSecOps", "SUB_UNIT", uItOld.id, "IT", "DevSecOps");
    const ssItSeciron = mkCc("CC-01-DEV-SEC", "Seciron", "SUB_SUB_UNIT", suItDev.id, "IT", "DevSecOps", "Seciron");
    const suItEcm = mkCc("CC-01-ECM", "ECM", "SUB_UNIT", uItOld.id, "IT", "ECM");
    const suItCus = mkCc("CC-01-CUS", "CustomApps", "SUB_UNIT", uItOld.id, "IT", "CustomApps");
    const ssItOt = mkCc("CC-01-ECM-OT", "Open Text", "SUB_SUB_UNIT", suItEcm.id, "IT", "ECM", "Open Text");
    const ssItMf = mkCc("CC-01-ECM-MF", "M Files", "SUB_SUB_UNIT", suItEcm.id, "IT", "ECM", "M Files");

    // Unit CC-03: Auditor
    const uAud = mkCc("CC-03", "Auditor", "UNIT", null, "Auditor");
    const suAudOpe = mkCc("CC-03-OPE", "Operasional", "SUB_UNIT", uAud.id, "Auditor", "Operasional");
    const ssAudCab = mkCc("CC-03-OPE-CAB", "Cabang", "SUB_SUB_UNIT", suAudOpe.id, "Auditor", "Operasional", "Cabang");

    // =========================================================================
    // B. TAMBAHAN DATA DUMMY BARU (FLOW TERBARU: BOTTOM-UP 5M + OPERASIONAL 3M)
    // =========================================================================
    // Unit CC-02: Divisi Operasional (Total Bottom-Up = Rp 3.000.000.000)
    const uOps = mkCc("CC-02", "Divisi Operasional", "UNIT", null, "Divisi Operasional");
    const suLog = mkCc("CC-02-LOG", "Logistik & Umum", "SUB_UNIT", uOps.id, "Divisi Operasional", "Logistik & Umum");
    const ssArm = mkCc("CC-02-LOG-ARM", "Armada", "SUB_SUB_UNIT", suLog.id, "Divisi Operasional", "Logistik & Umum", "Armada");
    const ssGdg = mkCc("CC-02-LOG-GDG", "Gudang", "SUB_SUB_UNIT", suLog.id, "Divisi Operasional", "Logistik & Umum", "Gudang");

    // Unit CC-04: Divisi Teknologi (Total Bottom-Up = Rp 5.000.000.000: 4 Sub sub-unit @ 1M -> Sub-unit 4,5M -> Unit 5M)
    const uTek = mkCc("CC-04", "Divisi Teknologi", "UNIT", null, "Divisi Teknologi");
    const suTekInf = mkCc("CC-04-INF", "Infrastruktur", "SUB_UNIT", uTek.id, "Divisi Teknologi", "Infrastruktur");
    const ssTekNet = mkCc("CC-04-INF-NET", "Network", "SUB_SUB_UNIT", suTekInf.id, "Divisi Teknologi", "Infrastruktur", "Network");
    const ssTekCld = mkCc("CC-04-INF-CLD", "Cloud", "SUB_SUB_UNIT", suTekInf.id, "Divisi Teknologi", "Infrastruktur", "Cloud");
    const ssTekSec = mkCc("CC-04-INF-SEC", "Security", "SUB_SUB_UNIT", suTekInf.id, "Divisi Teknologi", "Infrastruktur", "Security");
    const ssTekEnd = mkCc("CC-04-INF-END", "End User Device", "SUB_SUB_UNIT", suTekInf.id, "Divisi Teknologi", "Infrastruktur", "End User Device");

    data.costCenterBatches.push({
      id: ccBatchId,
      batchCode: `CCB-${fiscalYear}-0001`,
      batchType: "FORM_NEW",
      sourceFileName: null,
      createdCostCenterIds: data.costCenters.map((c) => c.id),
      editProposal: null,
      status: "APPROVED",
      submittedBy: session.id,
      submittedByName: session.fullName,
      decidedBy: session.id,
      decidedByName: "Kepala Divisi Finance",
      decisionNotes: "Struktur Cost Center lengkap (data sebelumnya + data demo baru)",
      createdAt: now,
      decidedAt: now,
    });

    // Helper tambah pos anggaran
    const importItems: BudgetImportItemRecord[] = [];
    const addBudget = (
      cc: CostCenterRecord,
      budgetName: string,
      budgetType: "CAPEX" | "OPEX",
      quarter: "Q1" | "Q2" | "Q3" | "Q4",
      amount: number,
    ) => {
      const alloc: BudgetAllocationRecord = {
        id: crypto.randomUUID(),
        costCenterId: cc.id,
        fiscalYear,
        budgetName,
        budgetType,
        implementationQuarter: quarter,
        annualAmount: amount,
        allocatedAmount: amount,
        realizedAmount: 0,
        heldAmount: 0,
        updatedAt: now,
      };
      data.budgetAllocations.push(alloc);
      importItems.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        budgetName,
        budgetType,
        implementationQuarter: quarter,
        itemName: budgetName,
        annualBudget: amount,
        allocatedBudget: amount,
      });
      data.budgetLedgerHistories.unshift({
        id: crypto.randomUUID(),
        budgetAllocationId: alloc.id,
        budgetPlanId: null,
        costCenterCode: cc.code,
        budgetType,
        movementType: "ALLOCATE",
        amountDelta: amount,
        balanceAfter: amount,
        notes: `Aktivasi Anggaran [${budgetName} · ${quarter} ${fiscalYear}] (seed-demo-${fiscalYear}.xlsx)`,
        actorUsername: session.username,
        createdAt: now,
      });
    };

    const addAdhoc = (cc: CostCenterRecord, amount: number) => {
      const alloc: BudgetAllocationRecord = {
        id: crypto.randomUUID(),
        costCenterId: cc.id,
        fiscalYear,
        budgetName: "Ad-hoc",
        budgetType: "ADHOC",
        implementationQuarter: null,
        annualAmount: amount,
        allocatedAmount: amount,
        realizedAmount: 0,
        heldAmount: 0,
        updatedAt: now,
      };
      data.budgetAllocations.push(alloc);
      importItems.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        budgetName: "Ad-hoc",
        budgetType: "ADHOC",
        implementationQuarter: null,
        itemName: "Ad-hoc",
        annualBudget: amount,
        allocatedBudget: amount,
      });
      data.budgetLedgerHistories.unshift({
        id: crypto.randomUUID(),
        budgetAllocationId: alloc.id,
        budgetPlanId: null,
        costCenterCode: cc.code,
        budgetType: "ADHOC",
        movementType: "ALLOCATE",
        amountDelta: amount,
        balanceAfter: amount,
        notes: `Aktivasi Anggaran Ad-hoc [${fiscalYear}] (seed-demo-${fiscalYear}.xlsx)`,
        actorUsername: session.username,
        createdAt: now,
      });
    };

    // Anggaran untuk data sebelumnya (CC-01 IT & CC-03 Auditor) + Ad-hoc tunggal per CC
    addBudget(suItInf, "Pemeliharaan Infrastruktur IT", "OPEX", "Q1", 500_000_000);
    addAdhoc(suItInf, 200_000_000);
    addBudget(ssItSeciron, "Lisensi Seciron & Vulnerability Scan", "CAPEX", "Q2", 750_000_000);
    addAdhoc(ssItSeciron, 150_000_000);
    addBudget(ssItOt, "Implementasi Open Text DMS", "CAPEX", "Q2", 600_000_000);
    addBudget(ssItMf, "Langganan M Files Enterprise", "OPEX", "Q3", 450_000_000);
    addBudget(suItCus, "Pengembangan Aplikasi Internal", "OPEX", "Q1", 700_000_000);
    addBudget(ssAudCab, "Audit Operasional Cabang", "OPEX", "Q1", 400_000_000);
    addBudget(ssAudCab, "Perangkat Audit Lapangan", "CAPEX", "Q2", 300_000_000);

    // Anggaran untuk data baru: Divisi Operasional = Rp 3.000.000.000 + Ad-hoc
    addBudget(ssArm, "Pengadaan Kendaraan Operasional", "CAPEX", "Q1", 1_200_000_000);
    addBudget(ssArm, "Perawatan & BBM Armada", "OPEX", "Q2", 600_000_000);
    addAdhoc(ssArm, 250_000_000);
    addBudget(ssGdg, "Renovasi Rak & Sistem Gudang", "CAPEX", "Q3", 800_000_000);
    addBudget(ssGdg, "ATK & Perlengkapan Gudang", "OPEX", "Q1", 400_000_000);

    // Anggaran untuk data baru: Divisi Teknologi = Rp 5.000.000.000 + Ad-hoc tunggal Network (350jt)
    addBudget(ssTekNet, "Pengadaan Switch & Router Core", "CAPEX", "Q1", 600_000_000);
    addBudget(ssTekNet, "Sewa Bandwidth & Firewall", "OPEX", "Q2", 400_000_000);
    addAdhoc(ssTekNet, 350_000_000);
    addBudget(ssTekCld, "Langganan Cloud Server Produksi", "OPEX", "Q1", 700_000_000);
    addBudget(ssTekCld, "Backup & Disaster Recovery", "OPEX", "Q3", 300_000_000);
    addBudget(ssTekSec, "Lisensi SIEM & Endpoint Protection", "CAPEX", "Q2", 1_000_000_000);
    addBudget(ssTekEnd, "Pengadaan Laptop & Workstation", "CAPEX", "Q4", 1_000_000_000);
    addBudget(suTekInf, "Pemeliharaan Data Center", "OPEX", "Q2", 500_000_000);
    addBudget(uTek, "Cadangan Strategis Divisi Teknologi", "OPEX", "Q1", 500_000_000);

    const totalAllocated = importItems.reduce((s, i) => s + i.allocatedBudget, 0);
    data.budgetImportBatches.push({
      id: budgetBatchId,
      fiscalYear,
      fileName: `seed-anggaran-lengkap-${fiscalYear}.xlsx`,
      totalRows: importItems.length,
      totalAnnualAmount: totalAllocated,
      totalAllocatedAmount: totalAllocated,
      items: importItems,
      status: "APPROVED",
      uploadedBy: session.id,
      uploadedByName: session.fullName,
      approvedBy: session.id,
      approvedByName: "Kepala Divisi Finance",
      rejectReason: null,
      createdAt: now,
      decidedAt: now,
    });

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_CRUD",
      action: "RESET_AND_SEED_BUDGETING_DEMO",
      entityType: "BUDGETING",
      entityId: budgetBatchId,
      newValues: {
        costCenterCount: data.costCenters.length,
        allocationCount: data.budgetAllocations.length,
        totalCompanyBudget: totalAllocated,
      },
      notes: `Super Admin memuat ulang data Cost Center sebelumnya + data demo baru (${data.costCenters.length} CC, ${data.budgetAllocations.length} pos anggaran, Total Perusahaan: Rp ${totalAllocated.toLocaleString("id-ID")}).`,
    });

    return {
      costCenterCount: data.costCenters.length,
      allocationCount: data.budgetAllocations.length,
      totalCompanyBudget: totalAllocated,
    };
  });

  return NextResponse.json({
    ok: true,
    summary,
    message: `Berhasil memuat ${summary.costCenterCount} Cost Center (data sebelumnya + data baru) dan ${summary.allocationCount} pos anggaran (Total Perusahaan: Rp ${(summary.totalCompanyBudget / 1_000_000_000).toFixed(1)} Miliar).`,
  });
}
