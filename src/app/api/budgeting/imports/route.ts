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

  const hasKodeUnit =
    parsedSheet.headers.includes("kode_unit") ||
    parsedSheet.headers.includes("kode_cost_center") ||
    parsedSheet.headers.includes("kode_cc");
  const hasNamaUnit =
    parsedSheet.headers.includes("nama_unit") || parsedSheet.headers.includes("nama_path");
  const hasMataAnggaran =
    parsedSheet.headers.includes("mata_anggaran") ||
    parsedSheet.headers.includes("nominal") ||
    parsedSheet.headers.includes("total_alokasi");
  const hasNamaAnggaran =
    parsedSheet.headers.includes("nama_anggaran") || parsedSheet.headers.includes("anggaran");
  const hasTipeAnggaran = parsedSheet.headers.includes("tipe_anggaran");
  const hasKuartal =
    parsedSheet.headers.includes("kuartal") || parsedSheet.headers.includes("kuartal_implementasi");

  const missingCols: string[] = [];
  if (!hasKodeUnit) missingCols.push("Kode Unit");
  if (!hasNamaUnit) missingCols.push("Nama Unit");
  if (!hasMataAnggaran) missingCols.push("Mata Anggaran");
  if (!hasNamaAnggaran) missingCols.push("Nama Anggaran");
  if (!hasTipeAnggaran) missingCols.push("Tipe Anggaran");
  if (!hasKuartal) missingCols.push("Kuartal");

  if (missingCols.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `Kolom wajib tidak ditemukan: ${missingCols.join(", ")}. Gunakan template resmi dari tab Import Data Anggaran (Kode Unit, Nama Unit, Mata Anggaran, Nama Anggaran, Tipe Anggaran, Kuartal).`,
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
  const isLegacySeparateAdhocCol =
    parsedSheet.headers.includes("nominal") &&
    (parsedSheet.headers.includes("ad_hoc") || parsedSheet.headers.includes("adhoc"));

  for (const row of parsedSheet.rows) {
    const ccCode = (
      row.values.kode_unit ??
      row.values.kode_cost_center ??
      row.values.kode_cc ??
      ""
    )
      .trim()
      .toUpperCase();
    const tipeNormalized = (row.values.tipe_anggaran ?? "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z]/g, "");
    const itemName = (row.values.nama_anggaran ?? row.values.anggaran ?? "").trim();
    const quarterRaw = (row.values.kuartal ?? row.values.kuartal_implementasi ?? "")
      .trim()
      .toUpperCase();
    const nominalRaw = (
      row.values.mata_anggaran ??
      row.values.nominal ??
      row.values.total_alokasi ??
      ""
    )
      .trim()
      .replace(/^rp\s*/i, "")
      .replace(/[.,\s]/g, "")
      .trim();
    const legacyAdhocRaw = isLegacySeparateAdhocCol
      ? (row.values.ad_hoc ?? row.values.adhoc ?? row.values.anggaran_adhoc ?? "")
          .replace(/[.,\s]/g, "")
          .trim()
      : "";

    // Lewati baris kosong / baris pre-generated yang belum diisi anggarannya oleh Tim Finance
    if (!tipeNormalized && !itemName && !quarterRaw && !nominalRaw && !legacyAdhocRaw) {
      continue;
    }

    const cc = snapshot.costCenters.find(
      (c) => c.code.toUpperCase() === ccCode && c.approvalStatus === "ACTIVE" && c.isActive,
    );
    if (!cc) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Kode Unit",
        value: ccCode,
        message: "Kode Unit tidak terdaftar, masih Menunggu Approval, atau berstatus Nonaktif.",
      });
    }

    const isValidType =
      tipeNormalized === "CAPEX" || tipeNormalized === "OPEX" || tipeNormalized === "ADHOC";
    if (!isValidType) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Tipe Anggaran",
        value: row.values.tipe_anggaran ?? "",
        message: "Tipe Anggaran wajib CapEx, OpEx, atau Adhoc.",
      });
    }

    const isAdhocRow = tipeNormalized === "ADHOC";

    if (!isAdhocRow && !itemName) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Nama Anggaran",
        value: itemName,
        message: "Nama Anggaran wajib diisi untuk tipe CapEx/OpEx (contoh: Mobil, Server, Lisensi).",
      });
    }

    // Adhoc tidak memiliki kuartal (selalu null); CapEx/OpEx wajib Q1-Q4
    const quarterValid = isAdhocRow ? true : VALID_QUARTERS.has(quarterRaw);
    if (!quarterValid) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Kuartal",
        value: row.values.kuartal ?? row.values.kuartal_implementasi ?? "",
        message: "Kuartal wajib Q1, Q2, Q3, atau Q4 untuk tipe CapEx/OpEx.",
      });
    }

    // 1 Cost Center boleh memiliki banyak pos CapEx/OpEx; duplikat hanya jika kombinasi identik (atau 2 baris Adhoc untuk CC yang sama)
    const dupKey = isAdhocRow
      ? `${ccCode}::ADHOC`
      : `${ccCode}::${itemName.toLowerCase()}::${tipeNormalized}::${quarterRaw}`;
    if (ccCode && isValidType && (isAdhocRow || (itemName && VALID_QUARTERS.has(quarterRaw)))) {
      if (seenKeys.has(dupKey)) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: isAdhocRow ? "Tipe Anggaran" : "Nama Anggaran",
          value: isAdhocRow ? `${ccCode} / Adhoc` : `${ccCode} / ${itemName} (${tipeNormalized} ${quarterRaw})`,
          message: isAdhocRow
            ? `Baris duplikat: ${ccCode} sudah memiliki baris Adhoc di file ini (cukup 1 baris Adhoc per Cost Center).`
            : "Baris duplikat untuk kombinasi Kode Unit, Nama Anggaran, Tipe Anggaran, dan Kuartal yang sama.",
        });
      }
      seenKeys.add(dupKey);
    }

    // Untuk Adhoc: Mata Anggaran bersifat opsional (boleh kosong / 0 atau > 0). Untuk CapEx/OpEx: wajib > 0.
    const isDigitsOnly = /^\d+$/.test(nominalRaw);
    const nominalNum = nominalRaw === "" ? 0 : Number(nominalRaw);
    const nominalValid = isAdhocRow
      ? nominalRaw === "" || (isDigitsOnly && Number.isFinite(nominalNum) && nominalNum >= 0)
      : nominalRaw.length > 0 && isDigitsOnly && Number.isFinite(nominalNum) && nominalNum > 0;
    if (!nominalValid) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Mata Anggaran",
        value: row.values.mata_anggaran ?? row.values.nominal ?? row.values.total_alokasi ?? "",
        message: isAdhocRow
          ? "Mata Anggaran untuk tipe Adhoc wajib berupa angka numerik >= 0 (atau kosongkan jika 0)."
          : "Mata Anggaran wajib berupa angka numerik lebih dari 0.",
      });
    }

    const adhocValid =
      !legacyAdhocRaw ||
      (/^\d+$/.test(legacyAdhocRaw) && Number.isFinite(Number(legacyAdhocRaw)) && Number(legacyAdhocRaw) >= 0);
    const adhocNum = legacyAdhocRaw && adhocValid ? Number(legacyAdhocRaw) : 0;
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
      isValidType &&
      (isAdhocRow || itemName.length > 0) &&
      quarterValid &&
      nominalValid &&
      adhocValid
    ) {
      items.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        budgetName: isAdhocRow ? "" : itemName,
        budgetType: tipeNormalized as "CAPEX" | "OPEX" | "ADHOC",
        implementationQuarter: isAdhocRow
          ? null
          : (quarterRaw as "Q1" | "Q2" | "Q3" | "Q4"),
        itemName: isAdhocRow ? "Adhoc" : itemName,
        annualBudget: nominalNum,
        allocatedBudget: nominalNum,
        adhocAmount: isAdhocRow ? 0 : adhocNum,
      });
    }
  }

  if (rowErrors.length === 0 && items.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "Belum ada baris anggaran yang diisi (kolom Kode Unit, Mata Anggaran, dan Tipe Anggaran masih kosong semua).",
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

  const paguViolations = validateBudgetItemsAgainstPagu({
    fiscalYear,
    costCenters: snapshot.costCenters,
    existingAllocations: snapshot.budgetAllocations,
    incomingItems: items.map((it) => ({
      costCenterId: it.costCenterId,
      budgetType: it.budgetType,
      budgetName: it.budgetName ?? it.itemName ?? "",
      implementationQuarter: it.implementationQuarter ?? null,
      allocatedBudget: it.allocatedBudget,
    })),
  });

  if (paguViolations.length > 0) {
    const first = paguViolations[0];
    return NextResponse.json(
      {
        ok: false,
        error: `HARD BLOCK: Total Mata Anggaran untuk ${first.costCenterCode} (${first.costCenterName}) menjadi ${formatIDR(first.projectedTotal)}, melebihi Pagu Cost Center sebesar ${formatIDR(first.paguAmount)} (kelebihan ${formatIDR(first.excessAmount)}).`,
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
