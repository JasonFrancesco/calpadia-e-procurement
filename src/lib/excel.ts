import ExcelJS from "exceljs";
import { MAX_FILE_SIZE_BYTES } from "@/lib/validators/file";

export interface ParsedSpreadsheetRow {
  rowNo: number;
  values: Record<string, string>;
}

export interface ParsedSpreadsheetResult {
  headers: string[];
  rows: ParsedSpreadsheetRow[];
}

export async function generateCostCenterTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Cost_Centers");

  // Template sesuai alur Repo Budgeting Bagian A: tanpa kolom kode & nama (kode otomatis oleh sistem)
  ws.columns = [
    { header: "unit", key: "unit", width: 26 },
    { header: "sub_unit", key: "sub_unit", width: 26 },
    { header: "sub_sub_unit", key: "sub_sub_unit", width: 28 },
    { header: "pagu_anggaran", key: "pagu_anggaran", width: 22 },
    { header: "adhoc", key: "adhoc", width: 22 },
  ];

  ws.addRow({ unit: "IT", sub_unit: "", sub_sub_unit: "", pagu_anggaran: 1000000000, adhoc: 200000000 });
  ws.addRow({ unit: "IT", sub_unit: "Infra", sub_sub_unit: "", pagu_anggaran: 500000000, adhoc: "" });
  ws.addRow({ unit: "IT", sub_unit: "Infra", sub_sub_unit: "Network", pagu_anggaran: 250000000, adhoc: "" });

  ws.getRow(1).font = { bold: true };
  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export interface BudgetTemplateCostCenterRow {
  code: string;
  name: string;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function generateBudgetTemplateCsv(
  activeCostCenters: BudgetTemplateCostCenterRow[] = [],
): string {
  const header = "Kode CC,Nama Unit,Tipe Anggaran,Nama Anggaran,Kuartal Implementasi,Nominal";
  const rows = activeCostCenters.map(
    (cc) => `${escapeCsvCell(cc.code)},${escapeCsvCell(cc.name)},,,,`,
  );
  return [header, ...rows].join("\r\n") + "\r\n";
}

export async function generateBudgetTemplateBuffer(
  activeCostCenters: BudgetTemplateCostCenterRow[] = [],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Anggaran_Tahunan");

  ws.columns = [
    { header: "Kode CC", key: "kode_cc", width: 20 },
    { header: "Nama Unit", key: "nama_unit", width: 34 },
    { header: "Tipe Anggaran", key: "tipe_anggaran", width: 16 },
    { header: "Nama Anggaran", key: "nama_anggaran", width: 28 },
    { header: "Kuartal Implementasi", key: "kuartal_implementasi", width: 22 },
    { header: "Nominal", key: "nominal", width: 20 },
  ];

  for (const cc of activeCostCenters) {
    ws.addRow({
      kode_cc: cc.code,
      nama_unit: cc.name,
      tipe_anggaran: "",
      nama_anggaran: "",
      kuartal_implementasi: "",
      nominal: "",
    });
  }

  ws.getRow(1).font = { bold: true };

  // Sheet referensi Master Data Cost Center untuk Dropdown Excel (Data Validation)
  const refList =
    activeCostCenters.length > 0
      ? activeCostCenters
      : [{ code: "CC-01", name: "Contoh Cost Center Aktif" }];
  const refWs = wb.addWorksheet("Master_Cost_Center");
  refWs.columns = [
    { header: "Kode CC", key: "code", width: 22 },
    { header: "Nama Unit", key: "name", width: 42 },
  ];
  refWs.getRow(1).font = { bold: true };
  for (const cc of refList) {
    refWs.addRow({ code: cc.code, name: cc.name });
  }

  const lastRefRow = refList.length + 1;
  const ccFormula = `=Master_Cost_Center!$A$2:$A$${lastRefRow}`;
  const prefilledEndRow = activeCostCenters.length + 1;
  const maxValidationRow = Math.max(200, prefilledEndRow + 100);

  for (let r = 2; r <= maxValidationRow; r++) {
    ws.getCell(`A${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [ccFormula],
      showErrorMessage: true,
      errorTitle: "Kode CC Tidak Valid",
      error: "Pilih Kode CC dari dropdown Master Data Cost Center.",
    };
    ws.getCell(`C${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"CapEx,OpEx"'],
      showErrorMessage: true,
      errorTitle: "Tipe Anggaran Tidak Valid",
      error: "Pilih CapEx atau OpEx.",
    };
    ws.getCell(`E${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"Q1,Q2,Q3,Q4"'],
      showErrorMessage: true,
      errorTitle: "Kuartal Tidak Valid",
      error: "Pilih Q1, Q2, Q3, atau Q4.",
    };
    const vlookupFormula = `IF(A${r}="","",IFERROR(VLOOKUP(A${r},Master_Cost_Center!$A$2:$B$${lastRefRow},2,FALSE),""))`;
    if (r <= prefilledEndRow) {
      const prefilledCc = activeCostCenters[r - 2];
      ws.getCell(`B${r}`).value = {
        formula: vlookupFormula,
        result: prefilledCc?.name ?? "",
      };
    } else {
      ws.getCell(`B${r}`).value = {
        formula: vlookupFormula,
      };
    }
  }

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvText(rawText: string): ParsedSpreadsheetResult {
  const cleanText = rawText.replace(/^\uFEFF/, "");
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error("File CSV tidak memiliki baris header atau data.");
  }

  const firstLine = lines[0];
  const delimiter =
    firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";

  const headers = parseCsvLine(firstLine, delimiter).map((h) =>
    h.toLowerCase().replace(/\s+/g, "_"),
  );

  const rows: ParsedSpreadsheetRow[] = [];
  for (let idx = 1; idx < lines.length; idx++) {
    const cells = parseCsvLine(lines[idx], delimiter);
    const values: Record<string, string> = {};
    let hasAnyValue = false;
    headers.forEach((h, colIdx) => {
      const val = (cells[colIdx] ?? "").trim();
      if (val) hasAnyValue = true;
      values[h] = val;
    });
    if (hasAnyValue) {
      rows.push({ rowNo: idx + 1, values });
    }
  }

  return { headers, rows };
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "object") {
    if ("result" in val && val.result !== undefined) return String(val.result).trim();
    if ("text" in val && typeof val.text === "string") return val.text.trim();
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join("").trim();
    }
    if (val instanceof Date) return val.toISOString().slice(0, 10);
  }
  return String(val).trim();
}

export async function parseSpreadsheetRows(
  file: File,
  maxBytes = MAX_FILE_SIZE_BYTES,
): Promise<ParsedSpreadsheetResult> {
  if (file.size <= 0) {
    throw new Error("File tidak boleh kosong.");
  }
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`Ukuran file ${file.name} melebihi batas maksimal ${maxMb} MB.`);
  }

  const lowerName = file.name.toLowerCase();
  const isCsv = lowerName.endsWith(".csv") || file.type === "text/csv";
  const isXlsx =
    lowerName.endsWith(".xlsx") ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  if (!isCsv && !isXlsx) {
    throw new Error("Format file import harus Excel (.xlsx) atau CSV (.csv).");
  }

  const buf = Buffer.from(await file.arrayBuffer());
  if (isCsv) {
    return parseCsvText(buf.toString("utf8"));
  }

  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error("File Excel (.xlsx) tidak valid atau rusak.");
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws || ws.rowCount < 2) {
    throw new Error("Worksheet Excel kosong atau tidak memiliki baris data.");
  }

  const headerRow = ws.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNum) => {
    headers[colNum - 1] = cellToString(cell.value)
      .toLowerCase()
      .replace(/\s+/g, "_");
  });

  const rows: ParsedSpreadsheetRow[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const values: Record<string, string> = {};
    let hasAnyValue = false;
    headers.forEach((h, colIdx) => {
      if (!h) return;
      const val = cellToString(row.getCell(colIdx + 1).value);
      if (val) hasAnyValue = true;
      values[h] = val;
    });
    if (hasAnyValue) {
      rows.push({ rowNo: r, values });
    }
  }

  return { headers: headers.filter(Boolean), rows };
}
