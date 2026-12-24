import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { computeRemainingBudget } from "@/app/api/budgeting/plans/route";
import { computePriceDiffPercentage } from "@/app/api/catalog/[id]/price/route";
import { calculateUnitPrice, createCatalogItemSchema } from "@/app/api/catalog/route";
import {
  generateBudgetTemplateBuffer,
  generateCostCenterTemplateBuffer,
  parseSpreadsheetRows,
} from "@/lib/excel";

describe("Milestone 2 Business Rules (FR-04 Budgeting & FR-05 Katalog)", () => {
  it("menghasilkan dan mem-parse template Excel Cost Center dan Anggaran secara round-trip", async () => {
    const ccBuf = await generateCostCenterTemplateBuffer();
    const ccFile = new File([new Uint8Array(ccBuf)], "template-cost-center.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const ccParsed = await parseSpreadsheetRows(ccFile);
    expect(ccParsed.headers).toEqual(["unit", "sub_unit", "sub_sub_unit"]);
    expect(ccParsed.headers).not.toContain("kode_cost_center");
    expect(ccParsed.headers).not.toContain("nama_cost_center");
    expect(ccParsed.rows.length).toBe(3);
    expect(ccParsed.rows[0].values.unit).toBe("IT");
    expect(ccParsed.rows[2].values.sub_sub_unit).toBe("Network");

    const bgBuf = await generateBudgetTemplateBuffer([
      { code: "CC-01", name: "IT" },
      { code: "CC-01-INF", name: "IT > Infra" },
    ]);
    const bgWb = new ExcelJS.Workbook();
    await bgWb.xlsx.load(bgBuf as unknown as ArrayBuffer);
    const bgWs = bgWb.worksheets[0];
    expect([
      bgWs?.getRow(1).getCell(1).value,
      bgWs?.getRow(1).getCell(2).value,
      bgWs?.getRow(1).getCell(3).value,
      bgWs?.getRow(1).getCell(4).value,
      bgWs?.getRow(1).getCell(5).value,
      bgWs?.getRow(1).getCell(6).value,
      bgWs?.getRow(1).getCell(7).value,
    ]).toEqual([
      "Kode Cost Center",
      "Nama Path",
      "Tipe Anggaran",
      "Nama Anggaran",
      "Nominal",
      "Ad-hoc",
      "Kuartal Implementasi",
    ]);
    expect(bgWs?.getRow(2).getCell(1).value).toBe("CC-01");
    expect(bgWs?.getRow(2).getCell(2).value).toEqual({
      formula: 'IF(A2="","",IFERROR(VLOOKUP(A2,Master_Cost_Center!$A$2:$B$3,2,FALSE),""))',
      result: "IT",
    });
    expect(bgWs?.getRow(3).getCell(1).value).toBe("CC-01-INF");
    // Verifikasi dropdown Excel dari Master_Cost_Center & Kuartal Implementasi
    expect(bgWb.getWorksheet("Master_Cost_Center")).toBeDefined();
    expect(bgWs?.getCell("A2").dataValidation?.type).toBe("list");
    expect(bgWs?.getCell("A2").dataValidation?.formulae?.[0]).toBe("=Master_Cost_Center!$A$2:$A$3");
    expect(bgWs?.getCell("G2").dataValidation?.formulae?.[0]).toBe('"Q1,Q2,Q3,Q4"');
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
});
