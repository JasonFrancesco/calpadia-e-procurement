import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { computeRemainingBudget } from "@/app/api/budgeting/plans/route";
import { computePriceDiffPercentage } from "@/app/api/catalog/[id]/price/route";
import { calculateUnitPrice, createCatalogItemSchema } from "@/app/api/catalog/route";
import {
  generateBudgetTemplateBuffer,
  generateCostCenterTemplateBuffer,
  parseNominalRupiah,
  parseSpreadsheetRows,
} from "@/lib/excel";

describe("Milestone 2 Business Rules (FR-04 Budgeting & FR-05 Katalog)", () => {
  it("menghasilkan dan mem-parse template Excel Cost Center dan Anggaran secara round-trip", async () => {
    const ccBuf = await generateCostCenterTemplateBuffer();
    const ccWb = new ExcelJS.Workbook();
    await ccWb.xlsx.load(ccBuf as unknown as ArrayBuffer);
    const ccWs = ccWb.worksheets[0];
    expect([
      ccWs?.getRow(1).getCell(1).value,
      ccWs?.getRow(1).getCell(2).value,
      ccWs?.getRow(1).getCell(3).value,
    ]).toEqual(["Unit", "Sub Unit", "Sub Sub Unit"]);
    expect(ccWs?.rowCount).toBe(1);

    const bgBuf = await generateBudgetTemplateBuffer(
      [
        { code: "CC-01", name: "IT" },
        { code: "CC-01-INF", name: "IT > Infra" },
      ],
      500_000_000,
    );
    const bgWb = new ExcelJS.Workbook();
    await bgWb.xlsx.load(bgBuf as unknown as ArrayBuffer);
    const bgWs = bgWb.worksheets[0];
    // Verifikasi blok Ringkasan Otomatis di baris 2-3 (Total CapEx, Total OpEx, Total Adhoc, Total Pagu Anggaran, Total Sisa Pagu Anggaran)
    expect(bgWs?.getCell("A2").value).toBe("Total CapEx");
    expect(bgWs?.getCell("C2").value).toBe("Total OpEx");
    expect(bgWs?.getCell("E2").value).toBe("Total Adhoc");
    expect(bgWs?.getCell("A3").value).toBe("Total Pagu Anggaran");
    expect(bgWs?.getCell("B3").value).toBe(500_000_000);
    expect(bgWs?.getCell("C3").value).toBe("Total Sisa Pagu Anggaran");
    expect(bgWs?.getCell("D3").value).toEqual({
      formula: "B3-SUM($C$6:$C$500)",
      result: 500_000_000,
    });

    // Verifikasi header tabel pada baris 5 (6 kolom resmi)
    expect([
      bgWs?.getRow(5).getCell(1).value,
      bgWs?.getRow(5).getCell(2).value,
      bgWs?.getRow(5).getCell(3).value,
      bgWs?.getRow(5).getCell(4).value,
      bgWs?.getRow(5).getCell(5).value,
      bgWs?.getRow(5).getCell(6).value,
    ]).toEqual([
      "Kode Unit",
      "Nama Unit",
      "Nilai Mata Anggaran",
      "Nama Anggaran",
      "Tipe Anggaran",
      "Kuartal",
    ]);
    // Baris 6 kosong siap diisi lewat dropdown & autofill VLOOKUP
    expect(bgWs?.getRow(6).getCell(2).value).toEqual({
      formula: 'IF(A6="","",IFERROR(VLOOKUP(A6,Master_Cost_Center!$A$2:$B$3,2,FALSE),""))',
    });
    // Verifikasi sheet Master_Cost_Center & dropdown Kode Unit, Tipe Anggaran (CapEx/OpEx/Adhoc), Kuartal (Q1-Q4)
    expect(bgWb.getWorksheet("Master_Cost_Center")).toBeDefined();
    expect(bgWs?.getCell("A6").dataValidation?.type).toBe("list");
    expect(bgWs?.getCell("A6").dataValidation?.formulae?.[0]).toBe("=Master_Cost_Center!$A$2:$A$3");
    expect(bgWs?.getCell("E6").dataValidation?.formulae?.[0]).toBe('"CapEx,OpEx,Adhoc"');
    expect(bgWs?.getCell("F6").dataValidation?.formulae?.[0]).toBe('"Q1,Q2,Q3,Q4"');
    expect(bgWs?.getCell("F6").dataValidation?.allowBlank).toBe(true);

    // Verifikasi parsing Excel (.xlsx) dengan baris Adhoc opsional (Mata Anggaran = 0, Nama Anggaran & Kuartal kosong)
    const adhocWb = new ExcelJS.Workbook();
    const adhocWs = adhocWb.addWorksheet("Anggaran_Tahunan");
    adhocWs.addRow([
      "Kode Unit",
      "Nama Unit",
      "Mata Anggaran",
      "Nama Anggaran",
      "Tipe Anggaran",
      "Kuartal",
    ]);
    adhocWs.addRow(["CC-01", "IT", 50000000, "Server Core", "CapEx", "Q1"]);
    adhocWs.addRow(["CC-01", "IT", 0, "", "Adhoc", ""]);
    const adhocBuf = Buffer.from(await adhocWb.xlsx.writeBuffer());
    const adhocFile = new File([adhocBuf], "anggaran-adhoc.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const parsedXlsx = await parseSpreadsheetRows(adhocFile);
    expect(parsedXlsx.headers).toEqual([
      "kode_unit",
      "nama_unit",
      "mata_anggaran",
      "nama_anggaran",
      "tipe_anggaran",
      "kuartal",
    ]);
    expect(parsedXlsx.rows).toHaveLength(2);
    expect(parsedXlsx.rows[1].values).toEqual({
      kode_unit: "CC-01",
      nama_unit: "IT",
      mata_anggaran: "0",
      nama_anggaran: "",
      tipe_anggaran: "Adhoc",
      kuartal: "",
    });

    // Verifikasi parsing Excel (.xlsx) hasil Ekspor Data Anggaran untuk Update Data Anggaran (dengan baris ringkasan atas)
    const expWb = new ExcelJS.Workbook();
    const expWs = expWb.addWorksheet("Data_Anggaran_Aktif");
    expWs.getCell("A1").value = "RINGKASAN DATA ANGGARAN AKTIF TAHUN 2026";
    expWs.getCell("A2").value = "Total CapEx";
    expWs.getCell("B2").value = 50000000;
    expWs.getRow(5).values = [
      "Kode Cost Center",
      "Nama Path",
      "Tipe Anggaran",
      "Nama Anggaran",
      "Kuartal Implementasi",
      "Mata Anggaran",
      "Realisasi (PR)",
      "Sedang Di-hold",
      "Sisa Tersedia",
    ];
    expWs.getRow(6).values = ["CC-01", "IT", "CAPEX", "Server Core", "Q1", 75000000, 0, 0, 75000000];
    const expBuf = Buffer.from(await expWb.xlsx.writeBuffer());
    const exportedFile = new File([expBuf], "export-data-anggaran-2026.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const parsedExport = await parseSpreadsheetRows(exportedFile);
    expect(parsedExport.headers).toContain("kode_cost_center");
    expect(parsedExport.headers).toContain("mata_anggaran");
    expect(parsedExport.rows).toHaveLength(1);
    expect(parsedExport.rows[0].values.mata_anggaran).toBe("75000000");

    // Verifikasi file non-.xlsx (mis. .csv) ditolak
    const csvFile = new File(["Unit,Sub Unit,Sub Sub Unit\r\nIT,,\r\n"], "test.csv", {
      type: "text/csv",
    });
    await expect(parseSpreadsheetRows(csvFile)).rejects.toThrow(/Excel \(\.xlsx\)/);
  });

  it("menolak file spreadsheet import yang melebihi batas 5 MB", async () => {
    const bigBuf = new Uint8Array(5 * 1024 * 1024 + 10);
    const bigFile = new File([bigBuf], "oversized.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    await expect(parseSpreadsheetRows(bigFile, 5 * 1024 * 1024)).rejects.toThrow(/5 MB/);
  });

  it("menghitung Sisa Anggaran dengan tepat dan memvalidasi formula komponen biaya & selisih % katalog", () => {
    const remaining = computeRemainingBudget({
      allocatedAmount: 400_000_000,
      realizedAmount: 50_000_000,
      heldAmount: 100_000_000,
    });
    expect(remaining).toBe(250_000_000);
    expect(300_000_000 > remaining).toBe(true); // Hard block trigger condition

    const unitPrice = calculateUnitPrice({
      materialCost: 10_000_000,
      serviceCost: 1_000_000,
      marginCost: 500_000,
      taxCost: 1_265_000,
    });
    expect(unitPrice).toBe(12_765_000);

    expect(computePriceDiffPercentage(10_000_000, 11_500_000)).toBe(15);
    expect(computePriceDiffPercentage(10_000_000, 9_000_000)).toBe(-10);

    expect(
      createCatalogItemSchema.safeParse({
        itemCode: "IT-001",
        name: "Laptop Kerja",
        itemKind: "GOODS",
        category: "IT",
        uom: "Unit",
        specification: "16GB RAM 512GB SSD",
        materialCost: -1,
        serviceCost: 0,
        marginCost: 0,
        taxCost: 0,
      }).success,
    ).toBe(false);
  });

  it("mengurai nominal Rupiah berdesimal (,00 / .00) tanpa mengalikan 100x dan menangani formula Excel tanpa cached result", async () => {
    expect(parseNominalRupiah("100.000.000,00")).toBe(100_000_000);
    expect(parseNominalRupiah("100,000,000.00")).toBe(100_000_000);
    expect(parseNominalRupiah("Rp 50.000.000")).toBe(50_000_000);
    expect(parseNominalRupiah("Rp. 75.500.000,00")).toBe(75_500_000);
    expect(parseNominalRupiah("250000000.00")).toBe(250_000_000);
    expect(parseNominalRupiah("0")).toBe(0);
    expect(Number.isNaN(parseNominalRupiah(""))).toBe(true);
    expect(Number.isNaN(parseNominalRupiah("abc"))).toBe(true);

    // Sel formula tanpa result (mis. VLOOKUP belum dievaluasi) tidak boleh menghasilkan "[object Object]"
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Anggaran_Tahunan");
    ws.addRow(["Kode Unit", "Nama Unit", "Mata Anggaran", "Nama Anggaran", "Tipe Anggaran", "Kuartal"]);
    const r = ws.addRow(["CC-01", "", 100_000_000, "Server", "CapEx", "Q1"]);
    r.getCell(2).value = { formula: 'VLOOKUP(A2,Master_Cost_Center!$A$2:$B$3,2,FALSE)' };
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const file = new File([buf], "formula-no-cache.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const parsed = await parseSpreadsheetRows(file);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].values.nama_unit).toBe("");
    expect(parsed.rows[0].values.nama_unit).not.toContain("[object Object]");
  });
});
