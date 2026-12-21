import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { parseSpreadsheetRows } from "@/lib/excel";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  getParamInt,
  mutateStore,
  queueEmailOutbox,
  readStore,
  type BudgetImportItemRecord,
} from "@/lib/store";
import type { ImportRowError } from "@/app/api/budgeting/cost-centers/import/route";

const REQUIRED_COLUMNS = [
  "cost_center",
  "anggaran",
  "nominal",
];

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Format form import anggaran tidak valid." }, { status: 400 });
  }

  const fiscalYear = Number(formData.get("fiscalYear"));
  const mode = String(formData.get("mode") ?? "preview");
  const file = formData.get("file");

  if (!Number.isInteger(fiscalYear) || fiscalYear < 2020 || fiscalYear > 2100) {
    return NextResponse.json({ ok: false, error: "Tahun Anggaran tidak valid (2020-2100)." }, { status: 400 });
  }
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ ok: false, error: "File import Data Anggaran wajib dipilih." }, { status: 400 });
  }

  const snapshot = await readStore();
  const maxBytes = getParamInt(snapshot, "max_upload_mb", 5) * 1024 * 1024;

  let parsedSheet;
  try {
    parsedSheet = await parseSpreadsheetRows(file, maxBytes);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal membaca file anggaran." },
      { status: 400 },
    );
  }

  const missingCols = REQUIRED_COLUMNS.filter((c) => !parsedSheet.headers.includes(c));
  if (missingCols.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `Kolom wajib tidak ditemukan: ${missingCols.join(", ")}. Gunakan template resmi dengan kolom: Cost Center, Anggaran, Nominal.`,
      },
      { status: 400 },
    );
  }
  if (parsedSheet.rows.length === 0) {
    return NextResponse.json({ ok: false, error: "File anggaran tidak memiliki baris data." }, { status: 400 });
  }

  const rowErrors: ImportRowError[] = [];
  const seenKeys = new Set<string>();
  const items: BudgetImportItemRecord[] = [];

  for (const row of parsedSheet.rows) {
    const ccCode = (row.values.cost_center ?? "").trim().toUpperCase();
    const jenisRaw = (row.values.anggaran ?? "").trim().toUpperCase();
    const nominalRaw = (row.values.nominal ?? "").replace(/[.,\s]/g, "").trim();

    const cc = snapshot.costCenters.find(
      (c) => c.code.toUpperCase() === ccCode && c.approvalStatus === "ACTIVE" && c.isActive,
    );
    if (!cc) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Cost Center",
        value: ccCode,
        message: "Cost Center tidak terdaftar, masih Menunggu Approval, atau berstatus Nonaktif.",
      });
    }

    if (jenisRaw !== "CAPEX" && jenisRaw !== "OPEX") {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Anggaran",
        value: jenisRaw,
        message: "Jenis Anggaran wajib CAPEX atau OPEX.",
      });
    }

    const dupKey = `${ccCode}::${jenisRaw}`;
    if (ccCode && (jenisRaw === "CAPEX" || jenisRaw === "OPEX")) {
      if (seenKeys.has(dupKey)) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "Cost Center",
          value: `${ccCode} (${jenisRaw})`,
          message: "Baris duplikat untuk kombinasi Cost Center dan Jenis Anggaran.",
        });
      }
      seenKeys.add(dupKey);
    }

    const isDigitsOnly = /^\d+$/.test(nominalRaw);
    const nominalNum = Number(nominalRaw);
    if (!nominalRaw || !isDigitsOnly || !Number.isFinite(nominalNum) || nominalNum < 0) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Nominal",
        value: row.values.nominal ?? "",
        message: "Nominal wajib berupa angka numerik >= 0.",
      });
    }

    if (
      cc &&
      (jenisRaw === "CAPEX" || jenisRaw === "OPEX") &&
      isDigitsOnly &&
      Number.isFinite(nominalNum) &&
      nominalNum >= 0
    ) {
      items.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        budgetType: jenisRaw,
        annualBudget: nominalNum,
        allocatedBudget: nominalNum,
      });
    }
  }

  if (rowErrors.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `Ditemukan ${rowErrors.length} kesalahan pada file import anggaran. File tidak diproses.`,
        rowErrors,
      },
      { status: 400 },
    );
  }

  const totalAnnualAmount = items.reduce((s, i) => s + i.annualBudget, 0);
  const totalAllocatedAmount = items.reduce((s, i) => s + i.allocatedBudget, 0);

  if (mode === "preview") {
    return NextResponse.json({
      ok: true,
      preview: {
        fiscalYear,
        fileName: file.name,
        totalRows: items.length,
        totalAnnualAmount,
        totalAllocatedAmount,
        items,
      },
    });
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const batch = await mutateStore((data) => {
    const record = {
      id: crypto.randomUUID(),
      fiscalYear,
      fileName: file.name,
      totalRows: items.length,
      totalAnnualAmount,
      totalAllocatedAmount,
      items,
      status: "PENDING_APPROVAL" as const,
      uploadedBy: session.id,
      uploadedByName: session.fullName,
      approvedBy: null,
      approvedByName: null,
      rejectReason: null,
      createdAt: new Date().toISOString(),
      decidedAt: null,
    };
    data.budgetImportBatches.unshift(record);

    const financeHeads = data.users.filter(
      (u) => u.status === "ACTIVE" && u.roles.includes("FINANCE_HEAD"),
    );
    for (const fh of financeHeads) {
      queueEmailOutbox(data, {
        to: fh.email,
        subject: `[E-Procurement Calpadia] Menunggu Approval Import Anggaran Tahun ${fiscalYear}`,
        bodyText: `${session.fullName} mengunggah data anggaran tahun ${fiscalYear} (${items.length} baris, total alokasi ${formatIDR(totalAllocatedAmount)}). Silakan review di List Approval.`,
        actionUrl: "/approvals",
        meta: { entityType: "BUDGET_IMPORT", batchId: record.id },
      });
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "SUBMIT_BUDGET_IMPORT",
      entityType: "BUDGET_IMPORT_BATCH",
      entityId: record.id,
      newValues: { fiscalYear, totalRows: items.length, totalAllocatedAmount },
      notes: `Mengajukan import anggaran tahun ${fiscalYear} (${items.length} baris) untuk approval Finance Head.`,
    });

    return record;
  });

  return NextResponse.json(
    {
      ok: true,
      data: batch,
      message: "Import Data Anggaran berhasil dikirim ke List Approval Finance Head (status belum aktif hingga disetujui).",
    },
    { status: 201 },
  );
}
