import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import {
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
    // Ekspor murni struktur Master Cost Center (tanpa kolom anggaran/pagu/nominal)
    const sortedCcs = store.costCenters
      .filter((c) => c.approvalStatus !== "REJECTED")
      .sort((a, b) => a.code.localeCompare(b.code));

    const ws = wb.addWorksheet("Struktur_Cost_Center");
    ws.columns = [
      { header: "Kode CC", key: "code", width: 20 },
      { header: "Unit", key: "unit", width: 32 },
      { header: "Sub Unit", key: "subUnit", width: 38 },
      { header: "Sub Sub Unit", key: "subSubUnit", width: 32 },
    ];

    const headerRow = ws.getRow(1);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    });

    for (const cc of sortedCcs) {
      ws.addRow({
        code: cc.code,
        unit: cc.unitName,
        subUnit: cc.subUnitName ?? "",
        subSubUnit: cc.subSubUnitName ?? "",
      });
    }

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="export-struktur-cost-center.xlsx"',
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
      allocationId: alloc.id,
      code: cc?.code ?? "-",
      name: cc?.name ?? "-",
      type: isAdhoc ? "Adhoc" : alloc.budgetType === "CAPEX" ? "CapEx" : "OpEx",
      budgetName: isAdhoc ? "Ad-hoc" : alloc.budgetName,
      quarter: isAdhoc ? "-" : (alloc.implementationQuarter ?? "Q1"),
      allocated: alloc.allocatedAmount,
      realized: alloc.realizedAmount,
      held: alloc.heldAmount,
      remaining: Math.max(0, computeRemainingBudget(alloc)),
    };
  });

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
    { key: "allocationId", width: 38, hidden: true },
  ];

  const EXPORT_DATA_START = 6;
  const exportDataEnd = Math.max(EXPORT_DATA_START, EXPORT_DATA_START + budgetExportRows.length - 1);

  ws.mergeCells("A1:I1");
  ws.getCell("A1").value = `RINGKASAN DATA ANGGARAN AKTIF TAHUN ${fiscalYear} (OTOMATIS TERHITUNG)`;
  ws.getCell("A1").font = { bold: true, size: 11, color: { argb: "FF0F172A" } };
  ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } };

  const totalCapexVal = budgetExportRows
    .filter((r) => r.type === "CapEx")
    .reduce((s, r) => s + r.allocated, 0);
  const totalOpexVal = budgetExportRows
    .filter((r) => r.type === "OpEx")
    .reduce((s, r) => s + r.allocated, 0);
  const totalAdhocVal = budgetExportRows
    .filter((r) => r.type === "Adhoc")
    .reduce((s, r) => s + r.allocated, 0);
  const totalRemVal = budgetExportRows.reduce((s, r) => s + r.remaining, 0);

  ws.getCell("A2").value = "Total CapEx";
  ws.getCell("A2").font = { bold: true };
  ws.getCell("B2").value = {
    formula: `SUMIF($C$${EXPORT_DATA_START}:$C$${exportDataEnd},"CapEx",$F$${EXPORT_DATA_START}:$F$${exportDataEnd})`,
    result: totalCapexVal,
  };
  ws.getCell("B2").numFmt = "#,##0";
  ws.getCell("B2").font = { bold: true, color: { argb: "FF1D4ED8" } };

  ws.getCell("C2").value = "Total OpEx";
  ws.getCell("C2").font = { bold: true };
  ws.getCell("D2").value = {
    formula: `SUMIF($C$${EXPORT_DATA_START}:$C$${exportDataEnd},"OpEx",$F$${EXPORT_DATA_START}:$F$${exportDataEnd})`,
    result: totalOpexVal,
  };
  ws.getCell("D2").numFmt = "#,##0";
  ws.getCell("D2").font = { bold: true, color: { argb: "FF1D4ED8" } };

  ws.getCell("E2").value = "Total Ad-hoc";
  ws.getCell("E2").font = { bold: true };
  ws.getCell("F2").value = {
    formula: `SUMIF($C$${EXPORT_DATA_START}:$C$${exportDataEnd},"Adhoc",$F$${EXPORT_DATA_START}:$F$${exportDataEnd})`,
    result: totalAdhocVal,
  };
  ws.getCell("F2").numFmt = "#,##0";
  ws.getCell("F2").font = { bold: true, color: { argb: "FFB45309" } };

  const totalExportAllocated = totalCapexVal + totalOpexVal + totalAdhocVal;

  ws.getCell("A3").value = "Total Pagu Anggaran";
  ws.getCell("A3").font = { bold: true };
  ws.getCell("B3").value = {
    formula: `SUM($F$${EXPORT_DATA_START}:$F$${exportDataEnd})`,
    result: totalExportAllocated,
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

  ws.mergeCells("A4:I4");
  ws.getCell("A4").value =
    "Keterangan Warna: Kolom Abu-abu = Data Sistem (Read-Only / Tidak Dapat Diubah) | Kolom Biru/Putih = Dapat Diedit Tim Finance";
  ws.getCell("A4").font = { italic: true, size: 10, color: { argb: "FF475569" } };
  ws.getCell("A4").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };

  const exportHeaders = [
    "Kode Cost Center",
    "Nama Path",
    "Tipe Anggaran",
    "Nama Anggaran",
    "Kuartal Implementasi",
    "Nilai Mata Anggaran",
    "Realisasi (PR)",
    "Sedang Di-hold",
    "Sisa Tersedia",
    "ID Anggaran",
  ];
  // Kolom read-only (tidak boleh diubah di Excel): Kode CC (1), Nama Path (2), Realisasi (7), Sedang Di-hold (8), Sisa Tersedia (9)
  const READONLY_COL_INDICES = new Set([1, 2, 7, 8, 9]);
  const exportHeaderRow = ws.getRow(5);
  exportHeaders.forEach((label, idx) => {
    const colNo = idx + 1;
    const isReadOnlyCol = READONLY_COL_INDICES.has(colNo);
    const c = exportHeaderRow.getCell(colNo);
    c.value = label;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: isReadOnlyCol ? "FF475569" : "FF1E3A8A" },
    };
  });

  for (const colIdx of [6, 7, 8, 9]) {
    ws.getColumn(colIdx).numFmt = "#,##0";
  }

  budgetExportRows.forEach((row, idx) => {
    const r = ws.getRow(EXPORT_DATA_START + idx);
    const isAdhocRow = row.type === "Adhoc";
    r.getCell(1).value = row.code;
    r.getCell(2).value = row.name;
    r.getCell(3).value = row.type;
    r.getCell(4).value = row.budgetName;
    r.getCell(5).value = row.quarter;
    r.getCell(6).value = row.allocated;
    r.getCell(7).value = row.realized;
    r.getCell(8).value = row.held;
    r.getCell(9).value = row.remaining;
    r.getCell(10).value = row.allocationId;

    for (let colNo = 1; colNo <= 9; colNo++) {
      const cell = r.getCell(colNo);
      const isCellReadOnly =
        READONLY_COL_INDICES.has(colNo) || (isAdhocRow && (colNo === 3 || colNo === 4 || colNo === 5));
      if (isCellReadOnly) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
        cell.font = { color: { argb: "FF475569" } };
        cell.protection = { locked: true };
      } else {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
        cell.font = { color: { argb: "FF0F172A" } };
        cell.protection = { locked: false };
      }
    }
  });

  // Baris kosong di bawah data dibiarkan unlocked pada kolom input agar Tim Finance tetap dapat menambah baris baru
  for (let rowNo = exportDataEnd + 1; rowNo <= exportDataEnd + 80; rowNo++) {
    const r = ws.getRow(rowNo);
    for (let colNo = 1; colNo <= 6; colNo++) {
      r.getCell(colNo).protection = { locked: false };
    }
    for (let colNo = 7; colNo <= 9; colNo++) {
      const cell = r.getCell(colNo);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      cell.protection = { locked: true };
    }
  }

  await ws.protect("", {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatCells: true,
    formatColumns: true,
    formatRows: true,
    insertRows: true,
    sort: true,
    autoFilter: true,
  });

  const budgetReallocs = (store.budgetReallocations ?? []).filter(
    (r) => r.reallocationType === "BUDGET" && r.fiscalYear === fiscalYear,
  );
  const wsRealloc = wb.addWorksheet("Riwayat_Realokasi_Anggaran");
  wsRealloc.columns = [
    { header: "Kode", key: "code", width: 20 },
    { header: "Tahun", key: "year", width: 10 },
    { header: "Mata Anggaran Sumber", key: "sources", width: 52 },
    { header: "Mata Anggaran Tujuan", key: "target", width: 46 },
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
