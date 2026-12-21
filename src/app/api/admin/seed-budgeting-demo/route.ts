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

    // 1. Bersihkan seluruh data dummy budgeting lama
    data.costCenters = [];
    data.costCenterBatches = [];
    data.costCenterChangeRequests = [];
    data.budgetImportBatches = [];
    data.budgetAllocations = [];
    data.budgetPlans = [];
    data.budgetLedgerHistories = [];

    // Helper buat Cost Center aktif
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

    // 2. Struktur Cost Center baru (2 Unit -> Sub-unit -> Sub sub-unit)
    // Unit 1: Divisi IT (Total Bottom-Up = Rp 5.000.000.000)
    const uIt = mkCc("CC-01", "Divisi IT", "UNIT", null, "Divisi IT");
    const suInf = mkCc("CC-01-INF", "Infrastruktur", "SUB_UNIT", uIt.id, "Divisi IT", "Infrastruktur");
    const ssNet = mkCc("CC-01-INF-NET", "Network", "SUB_SUB_UNIT", suInf.id, "Divisi IT", "Infrastruktur", "Network");
    const ssCld = mkCc("CC-01-INF-CLD", "Cloud", "SUB_SUB_UNIT", suInf.id, "Divisi IT", "Infrastruktur", "Cloud");
    const ssSec = mkCc("CC-01-INF-SEC", "Security", "SUB_SUB_UNIT", suInf.id, "Divisi IT", "Infrastruktur", "Security");
    const ssEnd = mkCc("CC-01-INF-END", "End User Device", "SUB_SUB_UNIT", suInf.id, "Divisi IT", "Infrastruktur", "End User Device");

    // Unit 2: Divisi Operasional (Total Bottom-Up = Rp 3.000.000.000)
    const uOps = mkCc("CC-02", "Divisi Operasional", "UNIT", null, "Divisi Operasional");
    const suLog = mkCc("CC-02-LOG", "Logistik & Umum", "SUB_UNIT", uOps.id, "Divisi Operasional", "Logistik & Umum");
    const ssArm = mkCc("CC-02-LOG-ARM", "Armada", "SUB_SUB_UNIT", suLog.id, "Divisi Operasional", "Logistik & Umum", "Armada");
    const ssGdg = mkCc("CC-02-LOG-GDG", "Gudang", "SUB_SUB_UNIT", suLog.id, "Divisi Operasional", "Logistik & Umum", "Gudang");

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
      decisionNotes: "Inisialisasi struktur Cost Center demo untuk UAT",
      createdAt: now,
      decidedAt: now,
    });

    // 3. Data Anggaran baru dengan Nama Anggaran, CapEx/OpEx, dan Kuartal Implementasi (Q1-Q4)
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

    // Divisi IT = Rp 5.000.000.000 (4 Sub sub-unit @ 1M = 4M + Sub-unit 0,5M = 4,5M + Unit 0,5M = 5M)
    addBudget(ssNet, "Pengadaan Switch & Router Core", "CAPEX", "Q1", 600_000_000);
    addBudget(ssNet, "Sewa Bandwidth & Firewall", "OPEX", "Q2", 400_000_000);
    addBudget(ssCld, "Langganan Cloud Server Produksi", "OPEX", "Q1", 700_000_000);
    addBudget(ssCld, "Backup & Disaster Recovery", "OPEX", "Q3", 300_000_000);
    addBudget(ssSec, "Lisensi SIEM & Endpoint Protection", "CAPEX", "Q2", 1_000_000_000);
    addBudget(ssEnd, "Pengadaan Laptop & Workstation", "CAPEX", "Q4", 1_000_000_000);
    addBudget(suInf, "Pemeliharaan Data Center", "OPEX", "Q2", 500_000_000);
    addBudget(uIt, "Cadangan Strategis Divisi IT", "OPEX", "Q1", 500_000_000);

    // Divisi Operasional = Rp 3.000.000.000 (Armada 1,8M + Gudang 1,2M = 3M)
    addBudget(ssArm, "Pengadaan Kendaraan Operasional", "CAPEX", "Q1", 1_200_000_000);
    addBudget(ssArm, "Perawatan & BBM Armada", "OPEX", "Q2", 600_000_000);
    addBudget(ssGdg, "Renovasi Rak & Sistem Gudang", "CAPEX", "Q3", 800_000_000);
    addBudget(ssGdg, "ATK & Perlengkapan Gudang", "OPEX", "Q1", 400_000_000);

    const totalAllocated = importItems.reduce((s, i) => s + i.allocatedBudget, 0);
    data.budgetImportBatches.push({
      id: budgetBatchId,
      fiscalYear,
      fileName: `seed-anggaran-demo-${fiscalYear}.xlsx`,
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
      notes: `Super Admin mereset data dummy budgeting lama dan memuat ${data.costCenters.length} Cost Center serta ${data.budgetAllocations.length} pos anggaran baru (Total Perusahaan: Rp ${totalAllocated.toLocaleString("id-ID")}).`,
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
    message: `Data dummy budgeting lama berhasil dihapus dan diganti dengan ${summary.costCenterCount} Cost Center serta ${summary.allocationCount} pos anggaran baru (Total Perusahaan: Rp ${(summary.totalCompanyBudget / 1_000_000_000).toFixed(1)} Miliar).`,
  });
}
