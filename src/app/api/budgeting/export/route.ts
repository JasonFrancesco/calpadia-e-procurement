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
  const format = (url.searchParams.get("format") ?? "xlsx").toLowerCase();
  const yearParam = Number(url.searchParams.get("year"));
  const fiscalYear =
    Number.isInteger(yearParam) && yearParam >= 2020 && yearParam <= 2100
      ? yearParam
      : new Date().getFullYear();

  const escapeCsv = (val: string | number) => {
    const s = String(val ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const store = await readStore();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Calpadia E-Procurement";
  wb.created = new Date();

  const yearAllocsAll = store.budgetAllocations.filter((a) => a.fiscalYear === fiscalYear);
  const summaryTotalCapex = yearAllocsAll
    .filter((a) => a.budgetType === "CAPEX")
    .reduce((s, a) => s + a.allocatedAmount, 0);
  const summaryTotalOpex = yearAllocsAll
    .filter((a) => a.budgetType === "OPEX")
    .reduce((s, a) => s + a.allocatedAmount, 0);
  const summaryTotalPaguFromCcs = store.costCenters
    .filter((c) => c.approvalStatus === "ACTIVE")
    .reduce((s, c) => s + Math.max(0, Number(c.paguAmount ?? 0)), 0);
  const summaryTotalMataAnggaran = yearAllocsAll.reduce((s, a) => s + a.allocatedAmount, 0);
  const summaryTotalPagu =
    summaryTotalPaguFromCcs > 0 ? summaryTotalPaguFromCcs : summaryTotalMataAnggaran;
  const summaryTotalSisaPagu =
    summaryTotalPaguFromCcs > 0
      ? Math.max(0, summaryTotalPaguFromCcs - summaryTotalMataAnggaran)
      : yearAllocsAll.reduce((s, a) => s + Math.max(0, computeRemainingBudget(a)), 0);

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

    const sortedCcs = [...store.costCenters].sort((a, b) => a.code.localeCompare(b.code));
    const ccExportRows = sortedCcs.map((cc) => {
      const node = nodeById.get(cc.id);
      const adhocRem = computeCostCenterAdhocRemaining(store.budgetAllocations, cc.id, fiscalYear);
      return {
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
        ownAllocated: summaryTotalPaguFromCcs > 0 ? (node?.ownPagu ?? 0) : (node?.ownAllocated ?? 0),
        adhocRemaining: adhocRem,
        childrenAllocated:
          summaryTotalPaguFromCcs > 0 ? (node?.childrenPagu ?? 0) : (node?.childrenAllocated ?? 0),
        rollupAllocated:
          summaryTotalPaguFromCcs > 0 ? (node?.rollupPagu ?? 0) : (node?.rollupAllocated ?? 0),
        rollupRemaining:
          summaryTotalPaguFromCcs > 0 ? (node?.rollupPaguRemaining ?? 0) : (node?.rollupRemaining ?? 0),
        status:
          cc.approvalStatus === "PENDING_APPROVAL"
            ? "Menunggu Approval"
            : cc.approvalStatus === "REJECTED"
              ? "Ditolak"
              : cc.isActive
                ? "Aktif"
                : "Nonaktif",
      };
    });

    if (format === "csv") {
      const summaryLines = [
        `RINGKASAN MASTER COST CENTER TAHUN ${fiscalYear}`,
        `Total CapEx,${summaryTotalCapex},Total OpEx,${summaryTotalOpex}`,
        `Total Pagu Anggaran,${summaryTotalPagu},Total Sisa Pagu Anggaran,${summaryTotalSisaPagu}`,
        "",
      ];
      const header =
        "Kode CC,Level,Unit,Sub-unit,Sub sub-unit,Nama Path,Pagu,Sisa Ad-hoc,Total dari Bawahan,Total Anggaran,Sisa Tersedia,Status";
      const lines = ccExportRows.map((r) =>
        [
          r.code,
          r.level,
          r.unit,
          r.subUnit,
          r.subSubUnit,
          r.name,
          r.ownAllocated,
          r.adhocRemaining,
          r.childrenAllocated,
          r.rollupAllocated,
          r.rollupRemaining,
          r.status,
        ]
          .map(escapeCsv)
          .join(","),
      );
      const csv = "\uFEFF" + [...summaryLines, header, ...lines].join("\r\n") + "\r\n";
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="export-master-cost-center-${fiscalYear}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const ws = wb.addWorksheet("Master_Cost_Center");
    ws.columns = [
      { key: "code", width: 18 },
      { key: "level", width: 14 },
      { key: "unit", width: 26 },
      { key: "subUnit", width: 24 },
      { key: "subSubUnit", width: 24 },
      { key: "name", width: 42 },
      { key: "ownAllocated", width: 20 },
      { key: "adhocRemaining", width: 18 },
      { key: "childrenAllocated", width: 20 },
      { key: "rollupAllocated", width: 20 },
      { key: "rollupRemaining", width: 20 },
      { key: "status", width: 16 },
    ];

    const CC_DATA_START = 6;
    const ccDataEnd = Math.max(CC_DATA_START, CC_DATA_START + ccExportRows.length - 1);

    ws.mergeCells("A1:L1");
    ws.getCell("A1").value = `RINGKASAN MASTER COST CENTER TAHUN ${fiscalYear}`;
    ws.getCell("A1").font = { bold: true, size: 11, color: { argb: "FF0F172A" } };
    ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } };

    ws.getCell("A2").value = "Total CapEx";
    ws.getCell("A2").font = { bold: true };
    ws.getCell("B2").value = summaryTotalCapex;
    ws.getCell("B2").numFmt = "#,##0";
    ws.getCell("B2").font = { bold: true, color: { argb: "FF1D4ED8" } };

    ws.getCell("C2").value = "Total OpEx";
    ws.getCell("C2").font = { bold: true };
    ws.getCell("D2").value = summaryTotalOpex;
    ws.getCell("D2").numFmt = "#,##0";
    ws.getCell("D2").font = { bold: true, color: { argb: "FF1D4ED8" } };

    ws.getCell("A3").value = "Total Pagu Anggaran";
    ws.getCell("A3").font = { bold: true };
    ws.getCell("B3").value = {
      formula: `SUM($G$${CC_DATA_START}:$G$${ccDataEnd})`,
      result: summaryTotalPagu,
    };
    ws.getCell("B3").numFmt = "#,##0";
    ws.getCell("B3").font = { bold: true, size: 11, color: { argb: "FF047857" } };

    ws.getCell("C3").value = "Total Sisa Pagu Anggaran";
    ws.getCell("C3").font = { bold: true };
    ws.getCell("D3").value = {
      formula: `SUMIF($B$${CC_DATA_START}:$B$${ccDataEnd},"Unit",$K$${CC_DATA_START}:$K$${ccDataEnd})`,
      result: summaryTotalSisaPagu,
    };
    ws.getCell("D3").numFmt = "#,##0";
    ws.getCell("D3").font = { bold: true, size: 11, color: { argb: "FF1D4ED8" } };

    const ccHeaders = [
      "Kode CC",
      "Level",
      "Unit",
      "Sub-unit",
      "Sub sub-unit",
      "Nama Path",
      "Pagu",
      "Sisa Ad-hoc",
      "Total dari Bawahan",
      "Total Anggaran",
      "Sisa Tersedia",
      "Status",
    ];
    const ccHeaderRow = ws.getRow(5);
    ccHeaders.forEach((label, idx) => {
      const c = ccHeaderRow.getCell(idx + 1);
      c.value = label;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    });

    for (const colIdx of [7, 8, 9, 10, 11]) {
      ws.getColumn(colIdx).numFmt = "#,##0";
    }

    ccExportRows.forEach((row, idx) => {
      const r = ws.getRow(CC_DATA_START + idx);
      r.getCell(1).value = row.code;
      r.getCell(2).value = row.level;
      r.getCell(3).value = row.unit;
      r.getCell(4).value = row.subUnit;
      r.getCell(5).value = row.subSubUnit;
      r.getCell(6).value = row.name;
      r.getCell(7).value = row.ownAllocated;
      r.getCell(8).value = row.adhocRemaining;
      r.getCell(9).value = row.childrenAllocated;
      r.getCell(10).value = row.rollupAllocated;
      r.getCell(11).value = row.rollupRemaining;
      r.getCell(12).value = row.status;
    });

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

  const budgetExportRows = yearAllocs.map((alloc) => {
    const cc = ccById.get(alloc.costCenterId);
    const isAdhoc = isAdhocAllocation(alloc);
    return {
      code: cc?.code ?? "-",
      name: cc?.name ?? "-",
      type: isAdhoc ? "AD-HOC" : alloc.budgetType,
      budgetName: isAdhoc ? "-" : alloc.budgetName,
      quarter: isAdhoc ? "-" : (alloc.implementationQuarter ?? "Q1"),
      allocated: alloc.allocatedAmount,
      realized: alloc.realizedAmount,
      held: alloc.heldAmount,
      remaining: Math.max(0, computeRemainingBudget(alloc)),
    };
  });

  if (format === "csv") {
    const summaryLines = [
      `RINGKASAN DATA ANGGARAN AKTIF TAHUN ${fiscalYear}`,
      `Total CapEx,${summaryTotalCapex},Total OpEx,${summaryTotalOpex}`,
      `Total Pagu Anggaran,${summaryTotalPagu},Total Sisa Pagu Anggaran,${summaryTotalSisaPagu}`,
      "",
    ];
    const header =
      "Kode Cost Center,Nama Path,Tipe Anggaran,Nama Anggaran,Kuartal Implementasi,Total Alokasi,Realisasi (PR),Sedang Di-hold,Sisa Tersedia";
    const lines = budgetExportRows.map((r) =>
      [
        r.code,
        r.name,
        r.type,
        r.budgetName,
        r.quarter,
        r.allocated,
        r.realized,
        r.held,
        r.remaining,
      ]
        .map(escapeCsv)
        .join(","),
    );
    const csv = "\uFEFF" + [...summaryLines, header, ...lines].join("\r\n") + "\r\n";
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="export-data-anggaran-${fiscalYear}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const ws = wb.addWorksheet("Data_Anggaran_Aktif");
  ws.columns = [
    { key: "code", width: 20 },
    { key: "name", width: 40 },
    { key: "type", width: 16 },
    { key: "budgetName", width: 30 },
    { key: "quarter", width: 20 },
    { key: "allocated", width: 20 },
    { key: "realized", width: 20 },
    { key: "held", width: 20 },
    { key: "remaining", width: 20 },
  ];

  const EXPORT_DATA_START = 6;
  const exportDataEnd = Math.max(EXPORT_DATA_START, EXPORT_DATA_START + budgetExportRows.length - 1);

  ws.mergeCells("A1:I1");
  ws.getCell("A1").value = `RINGKASAN DATA ANGGARAN AKTIF TAHUN ${fiscalYear} (OTOMATIS TERHITUNG)`;
  ws.getCell("A1").font = { bold: true, size: 11, color: { argb: "FF0F172A" } };
  ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } };

  const totalCapexVal = budgetExportRows
    .filter((r) => r.type === "CAPEX")
    .reduce((s, r) => s + r.allocated, 0);
  const totalOpexVal = budgetExportRows
    .filter((r) => r.type === "OPEX")
    .reduce((s, r) => s + r.allocated, 0);
  const totalAdhocVal = budgetExportRows
    .filter((r) => r.type === "AD-HOC")
    .reduce((s, r) => s + r.allocated, 0);
  const totalRemVal = budgetExportRows.reduce((s, r) => s + r.remaining, 0);

  ws.getCell("A2").value = "Total CapEx";
  ws.getCell("A2").font = { bold: true };
  ws.getCell("B2").value = {
    formula: `SUMIF($C$${EXPORT_DATA_START}:$C$${exportDataEnd},"CAPEX",$F$${EXPORT_DATA_START}:$F$${exportDataEnd})`,
    result: totalCapexVal,
  };
  ws.getCell("B2").numFmt = "#,##0";
  ws.getCell("B2").font = { bold: true, color: { argb: "FF1D4ED8" } };

  ws.getCell("C2").value = "Total OpEx";
  ws.getCell("C2").font = { bold: true };
  ws.getCell("D2").value = {
    formula: `SUMIF($C$${EXPORT_DATA_START}:$C$${exportDataEnd},"OPEX",$F$${EXPORT_DATA_START}:$F$${exportDataEnd})`,
    result: totalOpexVal,
  };
  ws.getCell("D2").numFmt = "#,##0";
  ws.getCell("D2").font = { bold: true, color: { argb: "FF1D4ED8" } };

  ws.getCell("E2").value = "Total Ad-hoc";
  ws.getCell("E2").font = { bold: true };
  ws.getCell("F2").value = {
    formula: `SUMIF($C$${EXPORT_DATA_START}:$C$${exportDataEnd},"AD-HOC",$F$${EXPORT_DATA_START}:$F$${exportDataEnd})`,
    result: totalAdhocVal,
  };
  ws.getCell("F2").numFmt = "#,##0";
  ws.getCell("F2").font = { bold: true, color: { argb: "FFB45309" } };

  ws.getCell("A3").value = "Total Pagu Anggaran";
  ws.getCell("A3").font = { bold: true };
  ws.getCell("B3").value = {
    formula: `SUM($F$${EXPORT_DATA_START}:$F$${exportDataEnd})`,
    result: summaryTotalPagu,
  };
  ws.getCell("B3").numFmt = "#,##0";
  ws.getCell("B3").font = { bold: true, size: 11, color: { argb: "FF047857" } };

  ws.getCell("C3").value = "Total Sisa Pagu Anggaran";
  ws.getCell("C3").font = { bold: true };
  ws.getCell("D3").value = {
    formula: `SUM($I$${EXPORT_DATA_START}:$I$${exportDataEnd})`,
    result: totalRemVal,
  };
  ws.getCell("D3").numFmt = "#,##0";
  ws.getCell("D3").font = { bold: true, size: 11, color: { argb: "FF1D4ED8" } };

  const exportHeaders = [
    "Kode Cost Center",
    "Nama Path",
    "Tipe Anggaran",
    "Nama Anggaran",
    "Kuartal Implementasi",
    "Total Alokasi",
    "Realisasi (PR)",
    "Sedang Di-hold",
    "Sisa Tersedia",
  ];
  const exportHeaderRow = ws.getRow(5);
  exportHeaders.forEach((label, idx) => {
    const c = exportHeaderRow.getCell(idx + 1);
    c.value = label;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  });

  for (const colIdx of [6, 7, 8, 9]) {
    ws.getColumn(colIdx).numFmt = "#,##0";
  }

  budgetExportRows.forEach((row, idx) => {
    const r = ws.getRow(EXPORT_DATA_START + idx);
    r.getCell(1).value = row.code;
    r.getCell(2).value = row.name;
    r.getCell(3).value = row.type;
    r.getCell(4).value = row.budgetName;
    r.getCell(5).value = row.quarter;
    r.getCell(6).value = row.allocated;
    r.getCell(7).value = row.realized;
    r.getCell(8).value = row.held;
    r.getCell(9).value = row.remaining;
  });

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
