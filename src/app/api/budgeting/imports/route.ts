import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { parseSpreadsheetRows } from "@/lib/excel";
import { formatIDR } from "@/lib/format";
import { validateBudgetItemsAgainstPagu } from "@/lib/domain/budgeting-rules";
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
  "kode_cc",
  "nama_unit",
  "tipe_anggaran",
  "nama_anggaran",
  "kuartal_implementasi",
  "nominal",
];

const VALID_QUARTERS = new Set(["Q1", "Q2", "Q3", "Q4"]);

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

  const hasKodeCc =
    parsedSheet.headers.includes("kode_cost_center") || parsedSheet.headers.includes("kode_cc");
  const hasNamaPath =
    parsedSheet.headers.includes("nama_path") || parsedSheet.headers.includes("nama_unit");
  const hasNamaAnggaran =
    parsedSheet.headers.includes("nama_anggaran") || parsedSheet.headers.includes("anggaran");
  const missingCols = REQUIRED_COLUMNS.filter((c) =>
    c === "kode_cc"
      ? !hasKodeCc
      : c === "nama_unit"
        ? !hasNamaPath
        : c === "nama_anggaran"
          ? !hasNamaAnggaran
          : !parsedSheet.headers.includes(c),
  );
  if (missingCols.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `Kolom wajib tidak ditemukan: ${missingCols.join(", ")}. Gunakan template resmi dari Master Cost Center (Kode Cost Center, Nama Path, Tipe Anggaran, Nama Anggaran, Nominal, Ad-hoc, Kuartal Implementasi).`,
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
    const ccCode = (row.values.kode_cost_center ?? row.values.kode_cc ?? "").trim().toUpperCase();
    const tipeRaw = (row.values.tipe_anggaran ?? "").trim().toUpperCase();
    const itemName = (row.values.nama_anggaran ?? row.values.anggaran ?? "").trim();
    const quarterRaw = (row.values.kuartal_implementasi ?? "").trim().toUpperCase();
    const nominalRaw = (row.values.nominal ?? "").replace(/[.,\s]/g, "").trim();
    const adhocRaw = (
      row.values.ad_hoc ??
      row.values.adhoc ??
      row.values.mata_anggaran ??
      row.values.anggaran_adhoc ??
      ""
    )
      .replace(/[.,\s]/g, "")
      .trim();

    // Lewati baris template pre-generated yang belum diisi anggarannya oleh Tim Finance
    if (!tipeRaw && !itemName && !quarterRaw && !nominalRaw && !adhocRaw) {
      continue;
    }

    const cc = snapshot.costCenters.find(
      (c) => c.code.toUpperCase() === ccCode && c.approvalStatus === "ACTIVE" && c.isActive,
    );
    if (!cc) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Kode CC",
        value: ccCode,
        message: "Kode CC tidak terdaftar, masih Menunggu Approval, atau berstatus Nonaktif.",
      });
    }

    if (tipeRaw !== "CAPEX" && tipeRaw !== "OPEX") {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Tipe Anggaran",
        value: row.values.tipe_anggaran ?? "",
        message: "Tipe Anggaran wajib Capex atau Opex.",
      });
    }

    if (!itemName) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Nama Anggaran",
        value: itemName,
        message: "Nama Anggaran wajib diisi (contoh: Mobil, Server, Lisensi).",
      });
    }

    if (!VALID_QUARTERS.has(quarterRaw)) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Kuartal Implementasi",
        value: row.values.kuartal_implementasi ?? "",
        message: "Kuartal Implementasi wajib Q1, Q2, Q3, atau Q4.",
      });
    }

    // 1 Sub sub-unit boleh memiliki banyak Nama Anggaran; duplikat hanya jika kombinasi identik
    const dupKey = `${ccCode}::${itemName.toLowerCase()}::${tipeRaw}::${quarterRaw}`;
    if (ccCode && itemName && (tipeRaw === "CAPEX" || tipeRaw === "OPEX") && VALID_QUARTERS.has(quarterRaw)) {
      if (seenKeys.has(dupKey)) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "Nama Anggaran",
          value: `${ccCode} / ${itemName} (${tipeRaw} ${quarterRaw})`,
          message: "Baris duplikat untuk kombinasi Kode CC, Nama Anggaran, Tipe Anggaran, dan Kuartal yang sama.",
        });
      }
      seenKeys.add(dupKey);
    }

    const isDigitsOnly = /^\d+$/.test(nominalRaw);
    const nominalNum = Number(nominalRaw);
    if (!nominalRaw || !isDigitsOnly || !Number.isFinite(nominalNum) || nominalNum <= 0) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Nominal",
        value: row.values.nominal ?? "",
        message: "Nominal wajib berupa angka numerik lebih dari 0.",
      });
    }

    const adhocValid = !adhocRaw || (/^\d+$/.test(adhocRaw) && Number.isFinite(Number(adhocRaw)) && Number(adhocRaw) >= 0);
    const adhocNum = adhocRaw && adhocValid ? Number(adhocRaw) : 0;
    if (!adhocValid) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Ad-hoc",
        value: row.values.ad_hoc ?? row.values.adhoc ?? "",
        message: "Ad-hoc wajib berupa angka numerik >= 0 (atau kosongkan jika 0).",
      });
    }

    if (
      cc &&
      (tipeRaw === "CAPEX" || tipeRaw === "OPEX") &&
      itemName.length > 0 &&
      VALID_QUARTERS.has(quarterRaw) &&
      isDigitsOnly &&
      Number.isFinite(nominalNum) &&
      nominalNum > 0 &&
      adhocValid
    ) {
      items.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        budgetName: itemName,
        budgetType: tipeRaw,
        implementationQuarter: quarterRaw as "Q1" | "Q2" | "Q3" | "Q4",
        itemName,
        annualBudget: nominalNum,
        allocatedBudget: nominalNum,
        adhocAmount: adhocNum,
      });
    }
  }

  if (rowErrors.length === 0 && items.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "Belum ada baris anggaran yang diisi (kolom Tipe Anggaran, Nama Anggaran, dan Nominal masih kosong semua).",
      },
      { status: 400 },
    );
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

  const totalAnnualAmount = items.reduce((s, i) => s + i.annualBudget + (i.adhocAmount ?? 0), 0);
  const totalAllocatedAmount = items.reduce((s, i) => s + i.allocatedBudget + (i.adhocAmount ?? 0), 0);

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
