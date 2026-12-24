import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import {
  computeBudgetRollupSummary,
  computeCostCenterAdhocRemaining,
  computeRemainingBudget,
  isAdhocAllocation,
} from "@/lib/domain/budgeting-rules";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "FINANCE_HEAD", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance, Finance Head, atau Super Admin." },
      { status: 403 },
    );
  }

  const url = new URL(request.url);
  const exportType = (url.searchParams.get("type") ?? "budgets").toLowerCase();
  const yearParam = Number(url.searchParams.get("year"));
  const fiscalYear =
    Number.isInteger(yearParam) && yearParam >= 2020 && yearParam <= 2100
      ? yearParam
      : new Date().getFullYear();

  const store = await readStore();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Calpadia E-Procurement";
  wb.created = new Date();

  if (exportType === "cost-centers") {
    const rollup = computeBudgetRollupSummary({
      costCenters: store.costCenters,
      budgetAllocations: store.budgetAllocations,
      fiscalYear,
    });

    const nodeById = new Map<string, ReturnType<typeof computeBudgetRollupSummary>["units"][number]>();
    const indexNodes = (nodes: typeof rollup.units) => {
      for (const n of nodes) {
        nodeById.set(n.costCenterId, n);
        indexNodes(n.children);
      }
    };
    indexNodes(rollup.units);

    const ws = wb.addWorksheet("Master_Cost_Center");
    ws.columns = [
      { header: "Kode CC", key: "code", width: 18 },
      { header: "Level", key: "level", width: 14 },
      { header: "Unit", key: "unit", width: 26 },
      { header: "Sub-unit", key: "subUnit", width: 24 },
      { header: "Sub sub-unit", key: "subSubUnit", width: 24 },
      { header: "Nama Path", key: "name", width: 42 },
      { header: "Anggaran Sendiri", key: "ownAllocated", width: 20 },
      { header: "Sisa Ad-hoc", key: "adhocRemaining", width: 18 },
      { header: "Total dari Bawahan", key: "childrenAllocated", width: 20 },
      { header: "Total Anggaran", key: "rollupAllocated", width: 20 },
      { header: "Sisa Tersedia", key: "rollupRemaining", width: 20 },
      { header: "Status", key: "status", width: 16 },
    ];
    ws.getRow(1).font = { bold: true };
    for (const colIdx of [7, 8, 9, 10, 11]) {
      ws.getColumn(colIdx).numFmt = "#,##0";
    }

    const sortedCcs = [...store.costCenters].sort((a, b) => a.code.localeCompare(b.code));
    for (const cc of sortedCcs) {
      const node = nodeById.get(cc.id);
      const adhocRem = computeCostCenterAdhocRemaining(store.budgetAllocations, cc.id, fiscalYear);
      ws.addRow({
        code: cc.code,
        level:
          cc.levelType === "UNIT"
            ? "Unit"
            : cc.levelType === "SUB_UNIT"
              ? "Sub-unit"
              : "Sub sub-unit",
        unit: cc.unitName,
        subUnit: cc.subUnitName ?? "",
        subSubUnit: cc.subSubUnitName ?? "",
        name: cc.name,
        ownAllocated: node?.ownAllocated ?? 0,
        adhocRemaining: adhocRem,
        childrenAllocated: node?.childrenAllocated ?? 0,
        rollupAllocated: node?.rollupAllocated ?? 0,
        rollupRemaining: node?.rollupRemaining ?? 0,
        status:
          cc.approvalStatus === "PENDING_APPROVAL"
            ? "Menunggu Approval"
            : cc.approvalStatus === "REJECTED"
              ? "Ditolak"
              : cc.isActive
                ? "Aktif"
                : "Nonaktif",
      });
    }

    const paguReallocs = (store.budgetReallocations ?? []).filter(
      (r) => (r.reallocationType ?? "PAGU") === "PAGU" && r.fiscalYear === fiscalYear,
    );
    const wsRealloc = wb.addWorksheet("Riwayat_Realokasi_Pagu");
    wsRealloc.columns = [
      { header: "Kode", key: "code", width: 18 },
      { header: "Tahun", key: "year", width: 10 },
      { header: "Cost Center Sumber", key: "sources", width: 46 },
      { header: "Cost Center Tujuan", key: "target", width: 38 },
      { header: "Nominal Transfer", key: "amount", width: 20 },
      { header: "Status", key: "status", width: 18 },
      { header: "Catatan", key: "notes", width: 32 },
    ];
    wsRealloc.getRow(1).font = { bold: true };
    wsRealloc.getColumn(5).numFmt = "#,##0";
    for (const r of paguReallocs) {
      wsRealloc.addRow({
        code: r.reallocationCode,
        year: r.fiscalYear,
        sources: r.sources
          .map((s) => `${s.sourceCostCenterCode} (-${s.amount.toLocaleString("id-ID")})`)
          .join("; "),
        target: `${r.targetCostCenterCode} — ${r.targetCostCenterName}`,
        amount: r.totalAmount,
        status:
          r.status === "APPROVED"
            ? "Disetujui"
            : r.status === "REJECTED"
              ? "Ditolak"
              : "Menunggu Approval",
        notes: r.notes ?? "",
      });
    }

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="export-master-cost-center-${fiscalYear}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Default: export Data Anggaran Aktif terbaru + Riwayat Realokasi Anggaran
  const ccById = new Map(store.costCenters.map((c) => [c.id, c]));
  const yearAllocs = store.budgetAllocations
    .filter((a) => a.fiscalYear === fiscalYear)
    .sort((a, b) => {
      const codeA = ccById.get(a.costCenterId)?.code ?? "";
      const codeB = ccById.get(b.costCenterId)?.code ?? "";
      return codeA.localeCompare(codeB);
    });

  const ws = wb.addWorksheet("Data_Anggaran_Aktif");
  ws.columns = [
    { header: "Kode Cost Center", key: "code", width: 20 },
    { header: "Nama Path", key: "name", width: 40 },
    { header: "Tipe Anggaran", key: "type", width: 16 },
    { header: "Nama Anggaran", key: "budgetName", width: 30 },
    { header: "Kuartal Implementasi", key: "quarter", width: 20 },
    { header: "Total Alokasi", key: "allocated", width: 20 },
    { header: "Realisasi (PR)", key: "realized", width: 20 },
    { header: "Sedang Di-hold", key: "held", width: 20 },
    { header: "Sisa Tersedia", key: "remaining", width: 20 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const colIdx of [6, 7, 8, 9]) {
    ws.getColumn(colIdx).numFmt = "#,##0";
  }

  for (const alloc of yearAllocs) {
    const cc = ccById.get(alloc.costCenterId);
    const isAdhoc = isAdhocAllocation(alloc);
    ws.addRow({
      code: cc?.code ?? "-",
      name: cc?.name ?? "-",
      type: isAdhoc ? "AD-HOC" : alloc.budgetType,
      budgetName: isAdhoc ? "-" : alloc.budgetName,
      quarter: isAdhoc ? "-" : (alloc.implementationQuarter ?? "Q1"),
      allocated: alloc.allocatedAmount,
      realized: alloc.realizedAmount,
      held: alloc.heldAmount,
      remaining: Math.max(0, computeRemainingBudget(alloc)),
    });
  }

  const budgetReallocs = (store.budgetReallocations ?? []).filter(
    (r) => r.reallocationType === "BUDGET" && r.fiscalYear === fiscalYear,
  );
  const wsRealloc = wb.addWorksheet("Riwayat_Realokasi_Anggaran");
  wsRealloc.columns = [
    { header: "Kode", key: "code", width: 20 },
    { header: "Tahun", key: "year", width: 10 },
    { header: "Pos Anggaran Sumber", key: "sources", width: 52 },
    { header: "Pos Anggaran Tujuan", key: "target", width: 46 },
    { header: "Nominal Transfer", key: "amount", width: 20 },
    { header: "Status", key: "status", width: 18 },
    { header: "Catatan", key: "notes", width: 32 },
  ];
  wsRealloc.getRow(1).font = { bold: true };
  wsRealloc.getColumn(5).numFmt = "#,##0";
  for (const r of budgetReallocs) {
    wsRealloc.addRow({
      code: r.reallocationCode,
      year: r.fiscalYear,
      sources: r.sources
        .map(
          (s) =>
            `${s.sourceCostCenterCode} · ${s.sourceBudgetType} (${s.sourceBudgetName}: -${s.amount.toLocaleString("id-ID")})`,
        )
        .join("; "),
      target: `${r.targetCostCenterCode} · ${r.targetBudgetType} ${r.targetQuarter} (${r.targetBudgetName})`,
      amount: r.totalAmount,
      status:
        r.status === "APPROVED"
          ? "Disetujui"
          : r.status === "REJECTED"
            ? "Ditolak"
            : "Menunggu Approval",
      notes: r.notes ?? "",
    });
  }

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="export-data-anggaran-${fiscalYear}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
