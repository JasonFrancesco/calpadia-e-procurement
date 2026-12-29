import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { parseNominalRupiah, parseSpreadsheetRows } from "@/lib/excel";
import { formatIDR } from "@/lib/format";
import {
  isAdhocAllocation,
  isAdhocBudgetName,
  isCostCenterUsableForBudget,
} from "@/lib/domain/budgeting-rules";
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
    parsedSheet.headers.includes("nilai_mata_anggaran") ||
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
  if (!hasMataAnggaran) missingCols.push("Nilai Mata Anggaran");
  if (!hasNamaAnggaran) missingCols.push("Nama Anggaran");
  if (!hasTipeAnggaran) missingCols.push("Tipe Anggaran");
  if (!hasKuartal) missingCols.push("Kuartal");

  if (missingCols.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `Kolom wajib tidak ditemukan: ${missingCols.join(", ")}. Gunakan template resmi dari tab Import Data Anggaran (Kode Unit, Nama Unit, Nilai Mata Anggaran, Nama Anggaran, Tipe Anggaran, Kuartal).`,
      },
      { status: 400 },
    );
  }
  if (parsedSheet.rows.length === 0) {
    return NextResponse.json({ ok: false, error: "File anggaran tidak memiliki baris data." }, { status: 400 });
  }

  const rowErrors: ImportRowError[] = [];
  const seenKeys = new Set<string>();
  const seenTargetAllocIds = new Set<string>();
  const items: BudgetImportItemRecord[] = [];
  let skippedInactiveCount = 0;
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
    const rawNominalCell = (
      row.values.nilai_mata_anggaran ??
      row.values.mata_anggaran ??
      row.values.nominal ??
      row.values.total_alokasi ??
      ""
    ).trim();
    const legacyAdhocRaw = isLegacySeparateAdhocCol
      ? (row.values.ad_hoc ?? row.values.adhoc ?? row.values.anggaran_adhoc ?? "").trim()
      : "";
    const targetAllocIdRaw = (row.values.id_anggaran ?? "").trim();

    // Lewati baris kosong / baris pre-generated yang belum diisi anggarannya oleh Tim Finance
    if (!tipeNormalized && !itemName && !quarterRaw && !rawNominalCell && !legacyAdhocRaw) {
      continue;
    }

    const rowErrorStart = rowErrors.length;
    const isValidType =
      tipeNormalized === "CAPEX" || tipeNormalized === "OPEX" || tipeNormalized === "ADHOC";
    const isAdhocRow = tipeNormalized === "ADHOC";

    // Parse nominal secara aman (mencegah "100.000.000,00" terkali 100x)
    const parsedNominal = rawNominalCell === "" ? 0 : parseNominalRupiah(rawNominalCell);
    const nominalNum = Number.isFinite(parsedNominal) ? parsedNominal : Number.NaN;
    const nominalValid = isAdhocRow
      ? rawNominalCell === "" || (Number.isFinite(nominalNum) && nominalNum >= 0)
      : rawNominalCell.length > 0 && Number.isFinite(nominalNum) && nominalNum > 0;

    // Cari CC termasuk yang nonaktif (non-rejected) untuk membedakan CC Nonaktif vs belum terdaftar
    const ccAny = snapshot.costCenters.find(
      (c) => c.code.toUpperCase() === ccCode && c.approvalStatus !== "REJECTED",
    );

    // Jika file merupakan re-upload dari Export Data Anggaran yang memuat baris CC Nonaktif
    // dan baris tersebut tidak diubah sama sekali, lewati dengan aman agar upload tidak gagal.
    if (ccAny && ccAny.approvalStatus === "ACTIVE" && !ccAny.isActive) {
      const existingInactiveAlloc =
        (targetAllocIdRaw
          ? snapshot.budgetAllocations.find(
              (a) =>
                a.id === targetAllocIdRaw &&
                a.costCenterId === ccAny.id &&
                a.fiscalYear === fiscalYear,
            )
          : null) ??
        snapshot.budgetAllocations.find((a) => {
          if (a.costCenterId !== ccAny.id || a.fiscalYear !== fiscalYear) return false;
          if (isAdhocRow) return isAdhocAllocation(a);
          return (
            !isAdhocAllocation(a) &&
            a.budgetType === tipeNormalized &&
            a.budgetName.trim().toLowerCase() === itemName.toLowerCase() &&
            (a.implementationQuarter ?? "Q1") === quarterRaw
          );
        });

      const isUnchangedInactive =
        existingInactiveAlloc &&
        isValidType &&
        nominalValid &&
        existingInactiveAlloc.allocatedAmount === nominalNum &&
        (isAdhocRow
          ? isAdhocAllocation(existingInactiveAlloc)
          : !isAdhocAllocation(existingInactiveAlloc) &&
            existingInactiveAlloc.budgetType === tipeNormalized &&
            existingInactiveAlloc.budgetName.trim().toLowerCase() === itemName.toLowerCase() &&
            (existingInactiveAlloc.implementationQuarter ?? "Q1") === quarterRaw);

      if (isUnchangedInactive) {
        skippedInactiveCount += 1;
        continue;
      }

      rowErrors.push({
        rowNo: row.rowNo,
        column: "Kode Unit",
        value: ccCode,
        message: `Cost Center ${ccCode} berstatus Nonaktif: mata anggaran pada unit nonaktif tidak dapat ditambah atau diubah.`,
      });
      continue;
    }

    const cc =
      ccAny &&
      isCostCenterUsableForBudget(
        { costCenters: snapshot.costCenters, costCenterBatches: snapshot.costCenterBatches },
        ccAny,
      )
        ? ccAny
        : null;

    if (!cc) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Kode Unit",
        value: ccCode,
        message: ccAny
          ? ccAny.approvalStatus !== "ACTIVE"
            ? `Kode Unit ${ccCode} masih Menunggu Approval Finance Head.`
            : `Kode Unit ${ccCode} sedang diusulkan Nonaktif pada batch edit Cost Center.`
          : "Kode Unit tidak terdaftar, masih Menunggu Approval, atau berstatus Nonaktif.",
      });
    }

    if (!isValidType) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Tipe Anggaran",
        value: row.values.tipe_anggaran ?? "",
        message: "Tipe Anggaran wajib CapEx, OpEx, atau Adhoc.",
      });
    }

    // Validasi Nama Anggaran:
    // - CapEx / OpEx wajib diisi (>= 2 karakter) dan tidak boleh mengandung kata "Ad-hoc"
    // - Adhoc: nama standarnya "Ad-hoc" (menerima "Ad-hoc", "Adhoc", "-", atau kosong)
    const normalizedAdhocNameValid =
      itemName === "" || itemName === "-" || /^ad[\s-]*hoc$/i.test(itemName);
    if (isAdhocRow) {
      if (!normalizedAdhocNameValid) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "Nama Anggaran",
          value: itemName,
          message:
            'Untuk Tipe Anggaran Adhoc, Nama Anggaran cukup diisi "Ad-hoc" (atau dikosongkan).',
        });
      }
    } else if (isValidType) {
      if (!itemName || itemName.length < 2) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "Nama Anggaran",
          value: itemName,
          message:
            "Nama Anggaran wajib diisi (min. 2 karakter) untuk tipe CapEx/OpEx (contoh: Mobil, Server, Lisensi).",
        });
      } else if (isAdhocBudgetName(itemName)) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "Nama Anggaran",
          value: itemName,
          message:
            'Nama Anggaran CapEx/OpEx tidak boleh menggunakan kata "Ad-hoc". Pilih Tipe Anggaran = Adhoc untuk dana Ad-hoc.',
        });
      }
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
          value: isAdhocRow
            ? `${ccCode} / Ad-hoc`
            : `${ccCode} / ${itemName} (${tipeNormalized} ${quarterRaw})`,
          message: isAdhocRow
            ? `Baris duplikat: ${ccCode} sudah memiliki baris Adhoc di file ini (cukup 1 baris Adhoc per Cost Center).`
            : "Baris duplikat untuk kombinasi Kode Unit, Nama Anggaran, Tipe Anggaran, dan Kuartal yang sama.",
        });
      }
      seenKeys.add(dupKey);
    }

    if (!nominalValid) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Nilai Mata Anggaran",
        value: rawNominalCell,
        message: isAdhocRow
          ? "Nilai Mata Anggaran untuk tipe Adhoc wajib berupa angka numerik >= 0 (atau kosongkan jika 0)."
          : "Nilai Mata Anggaran wajib berupa angka numerik lebih dari 0.",
      });
    }

    const parsedLegacyAdhoc = legacyAdhocRaw === "" ? 0 : parseNominalRupiah(legacyAdhocRaw);
    const adhocValid =
      legacyAdhocRaw === "" || (Number.isFinite(parsedLegacyAdhoc) && parsedLegacyAdhoc >= 0);
    const adhocNum = legacyAdhocRaw && adhocValid ? parsedLegacyAdhoc : 0;
    if (!adhocValid) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "Ad-hoc",
        value: legacyAdhocRaw,
        message: "Ad-hoc wajib berupa angka numerik >= 0 (atau kosongkan jika 0).",
      });
    }

    // Cocokkan dengan mata anggaran eksisting via hidden ID Anggaran (Update Data Anggaran) atau key
    let matchedExistingById: (typeof snapshot.budgetAllocations)[number] | null = null;
    if (targetAllocIdRaw && cc) {
      const candidate = snapshot.budgetAllocations.find(
        (a) =>
          a.id === targetAllocIdRaw &&
          a.costCenterId === cc.id &&
          a.fiscalYear === fiscalYear,
      );
      if (candidate) {
        if (seenTargetAllocIds.has(candidate.id)) {
          rowErrors.push({
            rowNo: row.rowNo,
            column: "Nama Anggaran",
            value: itemName || ccCode,
            message:
              "ID Anggaran terduplikasi pada file ini. Untuk membuat mata anggaran baru, isi pada baris kosong baru (jangan menyalin baris yang sudah ada).",
          });
        } else {
          seenTargetAllocIds.add(candidate.id);
          matchedExistingById = candidate;
        }
      }
    }

    const existingAlloc =
      matchedExistingById ??
      (cc && isValidType
        ? snapshot.budgetAllocations.find((a) => {
            if (a.costCenterId !== cc.id || a.fiscalYear !== fiscalYear) return false;
            if (isAdhocRow) return isAdhocAllocation(a);
            return (
              !isAdhocAllocation(a) &&
              a.budgetType === tipeNormalized &&
              a.budgetName.trim().toLowerCase() === itemName.toLowerCase() &&
              (a.implementationQuarter ?? "Q1") === quarterRaw
            );
          }) ?? null
        : null);

    if (existingAlloc && isValidType) {
      if (matchedExistingById && isAdhocAllocation(existingAlloc) !== isAdhocRow) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "Tipe Anggaran",
          value: row.values.tipe_anggaran ?? "",
          message:
            "Tidak dapat mengubah tipe mata anggaran eksisting antara Adhoc dan CapEx/OpEx.",
        });
      }

      const minUsed = existingAlloc.realizedAmount + existingAlloc.heldAmount;
      if (
        matchedExistingById &&
        !isAdhocRow &&
        existingAlloc.budgetType !== tipeNormalized &&
        minUsed > 0
      ) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "Tipe Anggaran",
          value: row.values.tipe_anggaran ?? "",
          message: `Tipe anggaran (${existingAlloc.budgetType}) tidak dapat diubah ke ${tipeNormalized} karena sudah memiliki Budget Hold atau realisasi PR (${formatIDR(minUsed)}).`,
        });
      }

      // HARD BLOCK langsung saat Preview / Submit bila nominal baru < dana yang sudah di-hold / terpakai PR
      if (nominalValid && nominalNum < minUsed) {
        rowErrors.push({
          rowNo: row.rowNo,
          column: "Mata Anggaran",
          value: rawNominalCell,
          message: `HARD BLOCK: Nominal baru (${formatIDR(nominalNum)}) lebih kecil dari dana yang sedang di-hold / terpakai PR (${formatIDR(minUsed)}).`,
        });
      }
    }

    if (cc && rowErrors.length === rowErrorStart) {
      items.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        targetAllocationId: matchedExistingById?.id ?? null,
        budgetName: isAdhocRow ? "Ad-hoc" : itemName,
        budgetType: tipeNormalized as "CAPEX" | "OPEX" | "ADHOC",
        implementationQuarter: isAdhocRow
          ? null
          : (quarterRaw as "Q1" | "Q2" | "Q3" | "Q4"),
        itemName: isAdhocRow ? "Ad-hoc" : itemName,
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
        error:
          skippedInactiveCount > 0
            ? `Semua ${skippedInactiveCount} baris pada file ini merupakan data Cost Center Nonaktif yang tidak berubah. Tidak ada data anggaran aktif yang diperbarui.`
            : "Belum ada baris anggaran yang diisi (kolom Kode Unit, Mata Anggaran, dan Tipe Anggaran masih kosong semua).",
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
        skippedInactiveCount,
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
      newValues: {
        fiscalYear,
        fileName: file.name,
        totalRows: items.length,
        totalAllocatedAmount,
      },
      notes: `${session.fullName} (@${session.username}) mengunggah ${file.name} untuk tahun ${fiscalYear} (${items.length} baris, total Nilai Mata Anggaran ${formatIDR(totalAllocatedAmount)}) guna approval Finance Head.`,
    });

    return record;
  });

  return NextResponse.json(
    {
      ok: true,
      data: batch,
      message:
        skippedInactiveCount > 0
          ? `Import Data Anggaran berhasil dikirim ke List Approval Finance Head (${skippedInactiveCount} baris Cost Center Nonaktif yang tidak berubah dilewati otomatis).`
          : "Import Data Anggaran berhasil dikirim ke List Approval Finance Head (status belum aktif hingga disetujui).",
    },
    { status: 201 },
  );
}
