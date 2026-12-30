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

  // Template sesuai alur Repo Budgeting Bagian A: hanya header Unit, Sub Unit, Sub Sub Unit tanpa data contoh
  ws.columns = [
    { header: "Unit", key: "unit", width: 26 },
    { header: "Sub Unit", key: "sub_unit", width: 26 },
    { header: "Sub Sub Unit", key: "sub_sub_unit", width: 28 },
  ];

  ws.getRow(1).font = { bold: true };
  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export async function generateRksTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Template_RKS");
  ws.columns = [
    { header: "Bagian", key: "bagian", width: 26 },
    { header: "Uraian / Ketentuan RKS", key: "uraian", width: 62 },
    { header: "Keterangan", key: "ket", width: 32 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.addRows([
    { bagian: "1. Pendahuluan & Lingkup", uraian: "Isi latar belakang, ruang lingkup pekerjaan, dan lokasi pelaksanaan.", ket: "Wajib diisi" },
    { bagian: "2. Persyaratan Administrasi", uraian: "Daftar dokumen legalitas & administrasi peserta pengadaan.", ket: "Wajib diisi" },
    { bagian: "3. Persyaratan Teknis", uraian: "Spesifikasi teknis, SLA, garansi, dan jadwal pengiriman/pelaksanaan.", ket: "Wajib diisi" },
    { bagian: "4. Tata Cara Evaluasi", uraian: "Metode evaluasi administrasi, teknis, dan harga penawaran.", ket: "Wajib diisi" },
    { bagian: "5. Syarat Kontrak & Pembayaran", uraian: "Termin pembayaran, denda keterlambatan, dan jaminan pelaksanaan.", ket: "Wajib diisi" },
  ]);
  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export async function generateKakTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Template_KAK");
  ws.columns = [
    { header: "Komponen KAK", key: "komponen", width: 28 },
    { header: "Rincian Kebutuhan", key: "rincian", width: 62 },
    { header: "Target / Standar", key: "target", width: 30 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.addRows([
    { komponen: "1. Latar Belakang & Tujuan", rincian: "Jelaskan tujuan bisnis dan alasan kebutuhan pengadaan.", target: "Sesuai UR / PR" },
    { komponen: "2. Ruang Lingkup Pekerjaan", rincian: "Rincian deliverable barang/jasa yang harus dipenuhi penyedia.", target: "Terukur" },
    { komponen: "3. Spesifikasi Teknis", rincian: "Detail teknis, merek setara (jika ada), kapasitas, dan standar mutu.", target: "Wajib dipenuhi" },
    { komponen: "4. Jadwal & Durasi", rincian: "Rencana mulai, milestone, dan batas akhir penyerahan.", target: "Sesuai jadwal PR" },
    { komponen: "5. Kriteria Penerimaan (UAT/BAST)", rincian: "Syarat serah terima pekerjaan/barang dan dokumentasi pendukung.", target: "Wajib disepakati" },
  ]);
  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export async function generateRfpRfqTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Template_RFP_RFQ");
  ws.columns = [
    { header: "Bagian Dokumen RFP / RFQ", key: "bagian", width: 30 },
    { header: "Uraian / Instruksi untuk Vendor", key: "uraian", width: 64 },
    { header: "Keterangan", key: "ket", width: 28 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.addRows([
    { bagian: "1. Informasi Paket Pengadaan", uraian: "Nomor paket, judul pengadaan, metode pengadaan, dan ringkasan kebutuhan.", ket: "Wajib diisi" },
    { bagian: "2. Jadwal Pengadaan", uraian: "Batas konfirmasi minat, jadwal Q&A/Aanwijzing, batas submit penawaran, dan jadwal pembukaan dokumen.", ket: "Wajib diisi" },
    { bagian: "3. Instruksi Dokumen Administrasi", uraian: "Daftar dokumen administrasi yang harus diunggah pada sampul/file Administrasi.", ket: "Wajib diisi" },
    { bagian: "4. Instruksi Proposal Teknis", uraian: "Format proposal teknis, spesifikasi, metodologi, SLA, dan jadwal kerja.", ket: "Wajib diisi" },
    { bagian: "5. Format Penawaran Harga (BoQ)", uraian: "Rincian komponen harga, pajak (PPN), masa berlaku penawaran, dan syarat pembayaran.", ket: "Wajib diisi" },
  ]);
  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export interface BudgetTemplateCostCenterRow {
  code: string;
  name: string;
}

export async function generateBudgetTemplateBuffer(
  activeCostCenters: BudgetTemplateCostCenterRow[] = [],
  totalCompanyPagu = 0,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Anggaran_Tahunan");

  // Atur lebar kolom (baris 1-3: Ringkasan Otomatis, baris 5: Header, baris 6+: Inputan Tim Finance)
  ws.columns = [
    { key: "kode_unit", width: 22 },
    { key: "nama_unit", width: 40 },
    { key: "mata_anggaran", width: 22 },
    { key: "nama_anggaran", width: 30 },
    { key: "tipe_anggaran", width: 18 },
    { key: "kuartal", width: 16 },
  ];

  // Baris 1-3: Ringkasan Otomatis Live Formula (otomatis terhitung saat Tim Finance mengisi baris 6+)
  const DATA_START_ROW = 6;
  const maxDataRow = Math.max(500, activeCostCenters.length + 200);

  ws.mergeCells("A1:F1");
  const titleCell = ws.getCell("A1");
  titleCell.value = "RINGKASAN ANGGARAN TAHUNAN (OTOMATIS TERHITUNG DARI INPUTAN DI BAWAH)";
  titleCell.font = { bold: true, size: 11, color: { argb: "FF0F172A" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } };

  // Baris 2: Total CapEx | Total OpEx | Total Adhoc
  ws.getCell("A2").value = "Total CapEx";
  ws.getCell("A2").font = { bold: true };
  ws.getCell("B2").value = {
    formula: `SUMIF($E$${DATA_START_ROW}:$E$${maxDataRow},"CapEx",$C$${DATA_START_ROW}:$C$${maxDataRow})`,
    result: 0,
  };
  ws.getCell("B2").numFmt = "#,##0";
  ws.getCell("B2").font = { bold: true, color: { argb: "FF1D4ED8" } };

  ws.getCell("C2").value = "Total OpEx";
  ws.getCell("C2").font = { bold: true };
  ws.getCell("D2").value = {
    formula: `SUMIF($E$${DATA_START_ROW}:$E$${maxDataRow},"OpEx",$C$${DATA_START_ROW}:$C$${maxDataRow})`,
    result: 0,
  };
  ws.getCell("D2").numFmt = "#,##0";
  ws.getCell("D2").font = { bold: true, color: { argb: "FF1D4ED8" } };

  ws.getCell("E2").value = "Total Adhoc";
  ws.getCell("E2").font = { bold: true };
  ws.getCell("F2").value = {
    formula: `SUMIF($E$${DATA_START_ROW}:$E$${maxDataRow},"Adhoc",$C$${DATA_START_ROW}:$C$${maxDataRow})`,
    result: 0,
  };
  ws.getCell("F2").numFmt = "#,##0";
  ws.getCell("F2").font = { bold: true, color: { argb: "FFB45309" } };

  // Baris 3: Total Pagu Anggaran | Total Sisa Pagu Anggaran
  ws.getCell("A3").value = "Total Pagu Anggaran";
  ws.getCell("A3").font = { bold: true };
  ws.getCell("B3").value =
    totalCompanyPagu > 0
      ? totalCompanyPagu
      : {
          formula: `SUM($C$${DATA_START_ROW}:$C$${maxDataRow})`,
          result: 0,
        };
  ws.getCell("B3").numFmt = "#,##0";
  ws.getCell("B3").font = { bold: true, size: 11, color: { argb: "FF047857" } };

  ws.getCell("C3").value = "Total Sisa Pagu Anggaran";
  ws.getCell("C3").font = { bold: true };
  ws.getCell("D3").value =
    totalCompanyPagu > 0
      ? {
          formula: `B3-SUM($C$${DATA_START_ROW}:$C$${maxDataRow})`,
          result: totalCompanyPagu,
        }
      : {
          formula: `SUM($C$${DATA_START_ROW}:$C$${maxDataRow})`,
          result: 0,
        };
  ws.getCell("D3").numFmt = "#,##0";
  ws.getCell("D3").font = { bold: true, size: 11, color: { argb: "FF1D4ED8" } };

  // Baris 5: Header Tabel Data Anggaran (6 kolom resmi)
  const HEADER_ROW = 5;
  const headerValues = [
    "Kode Unit",
    "Nama Unit",
    "Nilai Mata Anggaran",
    "Nama Anggaran",
    "Tipe Anggaran",
    "Kuartal",
  ];
  const headerRow = ws.getRow(HEADER_ROW);
  headerValues.forEach((label, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = label;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    // Kolom Nama Unit (otomatis VLOOKUP / read-only) dibedakan warnanya (slate abu-abu)
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: idx === 1 ? "FF475569" : "FF1E3A8A" },
    };
  });

  ws.getColumn(3).numFmt = "#,##0";

  // Sheet referensi Master Data Cost Center untuk Dropdown Kode Unit & Auto-fill Nama Unit (VLOOKUP)
  const refList =
    activeCostCenters.length > 0
      ? activeCostCenters
      : [{ code: "CC-01", name: "Contoh Cost Center Aktif" }];
  const refWs = wb.addWorksheet("Master_Cost_Center");
  refWs.columns = [
    { header: "Kode Unit", key: "code", width: 22 },
    { header: "Nama Unit", key: "name", width: 44 },
  ];
  refWs.getRow(1).font = { bold: true };
  for (const cc of refList) {
    refWs.addRow({ code: cc.code, name: cc.name });
  }

  const lastRefRow = refList.length + 1;
  const ccFormula = `=Master_Cost_Center!$A$2:$A$${lastRefRow}`;
  const maxValidationRow = Math.max(250, activeCostCenters.length + 150);

  for (let r = DATA_START_ROW; r <= maxValidationRow; r++) {
    ws.getCell(`A${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [ccFormula],
      showErrorMessage: true,
      errorTitle: "Kode Unit Tidak Valid",
      error: "Pilih Kode Unit dari dropdown Master Cost Center.",
    };
    ws.getCell(`B${r}`).value = {
      formula: `IF(A${r}="","",IFERROR(VLOOKUP(A${r},Master_Cost_Center!$A$2:$B$${lastRefRow},2,FALSE),""))`,
    };
    ws.getCell(`B${r}`).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF1F5F9" },
    };
    ws.getCell(`B${r}`).font = { color: { argb: "FF475569" } };
    ws.getCell(`E${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"CapEx,OpEx,Adhoc"'],
      showErrorMessage: true,
      errorTitle: "Tipe Anggaran Tidak Valid",
      error: "Pilih CapEx, OpEx, atau Adhoc.",
    };
    ws.getCell(`F${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"Q1,Q2,Q3,Q4"'],
      showErrorMessage: true,
      errorTitle: "Kuartal Tidak Valid",
      error: "Pilih Q1, Q2, Q3, atau Q4 (kosongkan jika Tipe Anggaran = Adhoc).",
    };
  }

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "object") {
    if ("formula" in val || "sharedFormula" in val) {
      if ("result" in val && val.result !== undefined && val.result !== null) {
        if (typeof val.result === "object") {
          if ("error" in val.result) return "";
          if (val.result instanceof Date) return val.result.toISOString().slice(0, 10);
          return "";
        }
        return String(val.result).trim();
      }
      return "";
    }
    if ("result" in val && val.result !== undefined && val.result !== null) {
      if (typeof val.result === "object") return "";
      return String(val.result).trim();
    }
    if ("text" in val && typeof val.text === "string") return val.text.trim();
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join("").trim();
    }
    if (val instanceof Date) return val.toISOString().slice(0, 10);
    if ("error" in val) return "";
    return "";
  }
  return String(val).trim();
}

/**
 * Mengurai string nominal Rupiah dari Excel secara aman tanpa mengalikan desimal 100x.
 * Contoh:
 * - "100.000.000,00" -> 100000000
 * - "100,000,000.00" -> 100000000
 * - "Rp 50.000.000"  -> 50000000
 * - "50000000.5"     -> 50000001
 * - "" / "-"         -> NaN
 */
export function parseNominalRupiah(raw: string): number {
  const cleaned = raw
    .trim()
    .replace(/^rp\.?\s*/i, "")
    .replace(/\s+/g, "");
  if (!cleaned) return Number.NaN;

  // Format Indonesia: ribuan '.', desimal ',' (mis. "100.000.000,00" atau "500000,50")
  if (/^-?\d{1,3}(\.\d{3})*(,\d{1,2})?$/.test(cleaned) || /^-?\d+(,\d{1,2})$/.test(cleaned)) {
    const normalized = cleaned.replace(/\./g, "").replace(",", ".");
    const num = Number(normalized);
    return Number.isFinite(num) ? Math.round(num) : Number.NaN;
  }

  // Format internasional / Excel number string: ribuan ',', desimal '.' (mis. "100,000,000.00" atau "100000000.00")
  if (/^-?\d{1,3}(,\d{3})*(\.\d{1,2})?$/.test(cleaned) || /^-?\d+(\.\d{1,2})$/.test(cleaned)) {
    const normalized = cleaned.replace(/,/g, "");
    const num = Number(normalized);
    return Number.isFinite(num) ? Math.round(num) : Number.NaN;
  }

  // Fallback angka bulat dengan pemisah ribuan '.' atau ',' (tanpa desimal 1-2 digit)
  const digitsOnly = cleaned.replace(/[.,]/g, "");
  if (!/^-?\d+$/.test(digitsOnly)) return Number.NaN;
  const num = Number(digitsOnly);
  return Number.isFinite(num) ? num : Number.NaN;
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
  const isXlsx =
    lowerName.endsWith(".xlsx") ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  if (!isXlsx) {
    throw new Error("Format file import harus Excel (.xlsx).");
  }

  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error("File Excel (.xlsx) tidak valid atau rusak.");
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws || ws.rowCount < 2) {
    throw new Error("Worksheet Excel kosong atau tidak memiliki baris data.");
  }

  // Auto-detect baris header (mendukung header di baris 1 maupun template dengan blok Ringkasan di baris 1-4)
  const KNOWN_HEADER_MARKERS = new Set([
    "unit",
    "sub_unit",
    "kode_unit",
    "kode_cost_center",
    "kode_cc",
    "mata_anggaran",
    "tipe_anggaran",
    "nama_anggaran",
  ]);
  let headerRowNumber = 1;
  const maxScanRow = Math.min(ws.rowCount, 15);
  for (let r = 1; r <= maxScanRow; r++) {
    const candidateRow = ws.getRow(r);
    const normalizedCells: string[] = [];
    candidateRow.eachCell({ includeEmpty: false }, (cell) => {
      normalizedCells.push(
        cellToString(cell.value)
          .toLowerCase()
          .replace(/[\s-]+/g, "_"),
      );
    });
    if (normalizedCells.some((h) => KNOWN_HEADER_MARKERS.has(h))) {
      headerRowNumber = r;
      break;
    }
  }

  const headerRow = ws.getRow(headerRowNumber);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNum) => {
    headers[colNum - 1] = cellToString(cell.value)
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
  });

  const rows: ParsedSpreadsheetRow[] = [];
  for (let r = headerRowNumber + 1; r <= ws.rowCount; r++) {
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
