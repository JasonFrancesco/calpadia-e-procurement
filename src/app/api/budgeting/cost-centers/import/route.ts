import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildCostCenterPath,
  buildHierarchyKey,
  generateBatchCode,
  generateHierarchicalCostCenterCode,
  normalizeHierarchySegment,
} from "@/lib/domain/budgeting-rules";
import { parseSpreadsheetRows } from "@/lib/excel";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  getParamInt,
  mutateStore,
  queueEmailOutbox,
  readStore,
  type CostCenterLevelType,
  type CostCenterRecord,
} from "@/lib/store";

export interface ImportRowError {
  rowNo: number;
  column: string;
  value: string;
  message: string;
}

export interface CostCenterImportPreviewRow {
  rowNo: number;
  previewCode: string;
  fullName: string;
  ownName: string;
  levelType: CostCenterLevelType;
  unitName: string;
  subUnitName: string | null;
  subSubUnitName: string | null;
}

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
    return NextResponse.json({ ok: false, error: "Format form import tidak valid." }, { status: 400 });
  }

  const mode = String(formData.get("mode") ?? "preview");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ ok: false, error: "File import Cost Center wajib dipilih." }, { status: 400 });
  }

  const snapshot = await readStore();
  const maxBytes = getParamInt(snapshot, "max_upload_mb", 5) * 1024 * 1024;

  let parsedSheet;
  try {
    parsedSheet = await parseSpreadsheetRows(file, maxBytes);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Gagal membaca file import." },
      { status: 400 },
    );
  }

  // Template Bagian A: Unit wajib, Sub Unit & Sub-sub Unit opsional; tanpa kolom kode & nama
  const hasUnitCol = parsedSheet.headers.includes("unit");
  if (!hasUnitCol) {
    return NextResponse.json(
      {
        ok: false,
        error: "Kolom wajib 'unit' tidak ditemukan pada header file. Gunakan template resmi (unit, sub_unit, sub_sub_unit).",
      },
      { status: 400 },
    );
  }

  if (parsedSheet.rows.length === 0) {
    return NextResponse.json(
      { ok: false, error: "File tidak memiliki baris data Cost Center." },
      { status: 400 },
    );
  }

  // Existing non-rejected Cost Centers indexed by hierarchy key
  const existingByKey = new Map<string, CostCenterRecord>();
  for (const cc of snapshot.costCenters) {
    if (cc.approvalStatus === "REJECTED") continue;
    existingByKey.set(buildHierarchyKey(cc.unitName, cc.subUnitName, cc.subSubUnitName), cc);
  }

  const rowErrors: ImportRowError[] = [];
  const seenKeys = new Map<string, number>();

  // First pass: collect valid shapes and detect missing required fields / intra-file duplicates / already registered
  interface ParsedRowItem {
    rowNo: number;
    unitName: string;
    subUnitName: string | null;
    subSubUnitName: string | null;
    levelType: CostCenterLevelType;
    ownName: string;
    fullName: string;
    hierarchyKey: string;
    parentKey: string | null;
    paguAmount: number;
    adhocAmount: number;
  }

  const candidates: ParsedRowItem[] = [];

  for (const row of parsedSheet.rows) {
    const unitName = normalizeHierarchySegment(row.values.unit);
    const subUnitName = normalizeHierarchySegment(row.values.sub_unit) || null;
    const subSubUnitName = normalizeHierarchySegment(row.values.sub_sub_unit) || null;
    const paguRaw = (row.values.pagu_anggaran ?? row.values.pagu ?? "").replace(/[.,\s]/g, "").trim();
    const paguNum = paguRaw ? Number(paguRaw) : 0;
    if (paguRaw && (!/^\d+$/.test(paguRaw) || !Number.isFinite(paguNum) || paguNum < 0)) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "pagu_anggaran",
        value: row.values.pagu_anggaran ?? row.values.pagu ?? "",
        message: "Kolom Pagu Anggaran harus berupa angka numerik >= 0.",
      });
      continue;
    }
    const adhocRaw = (row.values.adhoc ?? row.values.anggaran_adhoc ?? "").replace(/[.,\s]/g, "").trim();
    const adhocNum = adhocRaw ? Number(adhocRaw) : 0;
    if (adhocRaw && (!/^\d+$/.test(adhocRaw) || !Number.isFinite(adhocNum) || adhocNum < 0)) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "adhoc",
        value: row.values.adhoc ?? row.values.anggaran_adhoc ?? "",
        message: "Kolom Ad-hoc harus berupa angka numerik >= 0.",
      });
      continue;
    }
    if (adhocNum > 0 && (subUnitName || subSubUnitName)) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "adhoc",
        value: String(adhocNum),
        message: "Anggaran Ad-hoc hanya boleh diisi pada baris level Unit (kolom sub_unit & sub_sub_unit kosong).",
      });
      continue;
    }
    if (adhocNum > 0 && adhocNum > paguNum) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "adhoc",
        value: String(adhocNum),
        message: `HARD BLOCK: Nominal Ad-hoc (${formatIDR(adhocNum)}) melebihi Pagu Anggaran Unit (${formatIDR(paguNum)}).`,
      });
      continue;
    }

    if (!unitName) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "unit",
        value: "",
        message: "Kolom Unit wajib diisi.",
      });
      continue;
    }

    if (subSubUnitName && !subUnitName) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: "sub_unit",
        value: "",
        message: "Hierarki tidak sesuai: Sub Unit wajib diisi jika Sub-sub Unit diisi.",
      });
      continue;
    }

    const levelType: CostCenterLevelType = subSubUnitName
      ? "SUB_SUB_UNIT"
      : subUnitName
        ? "SUB_UNIT"
        : "UNIT";
    const ownName = subSubUnitName ?? subUnitName ?? unitName;
    const fullName = buildCostCenterPath(unitName, subUnitName, subSubUnitName);
    const hierarchyKey = buildHierarchyKey(unitName, subUnitName, subSubUnitName);
    const parentKey =
      levelType === "SUB_SUB_UNIT"
        ? buildHierarchyKey(unitName, subUnitName, null)
        : levelType === "SUB_UNIT"
          ? buildHierarchyKey(unitName, null, null)
          : null;

    if (seenKeys.has(hierarchyKey)) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: levelType === "SUB_SUB_UNIT" ? "sub_sub_unit" : levelType === "SUB_UNIT" ? "sub_unit" : "unit",
        value: fullName,
        message: `Kombinasi "${fullName}" duplikat di dalam file (sama dengan baris ${seenKeys.get(hierarchyKey)}).`,
      });
      continue;
    }
    seenKeys.set(hierarchyKey, row.rowNo);

    if (existingByKey.has(hierarchyKey)) {
      rowErrors.push({
        rowNo: row.rowNo,
        column: levelType === "SUB_SUB_UNIT" ? "sub_sub_unit" : levelType === "SUB_UNIT" ? "sub_unit" : "unit",
        value: fullName,
        message: `Kombinasi "${fullName}" sudah terdaftar di sistem (import hanya untuk Cost Center baru).`,
      });
      continue;
    }

    candidates.push({
      rowNo: row.rowNo,
      unitName,
      subUnitName,
      subSubUnitName,
      levelType,
      ownName,
      fullName,
      hierarchyKey,
      parentKey,
      paguAmount: paguNum,
      adhocAmount: adhocNum,
    });
  }

  // Second pass: validate parent hierarchy exists either in system (ACTIVE) or in the same import file
  const batchKeys = new Set(candidates.map((c) => c.hierarchyKey));
  for (const item of candidates) {
    if (!item.parentKey) continue;
    const parentInSystem = existingByKey.get(item.parentKey);
    const parentInBatch = batchKeys.has(item.parentKey);
    if (!parentInBatch && (!parentInSystem || parentInSystem.approvalStatus !== "ACTIVE")) {
      const parentLabel =
        item.levelType === "SUB_SUB_UNIT"
          ? `${item.unitName} > ${item.subUnitName}`
          : item.unitName;
      rowErrors.push({
        rowNo: item.rowNo,
        column: item.levelType === "SUB_SUB_UNIT" ? "sub_unit" : "unit",
        value: parentLabel,
        message: `Hierarki unit tidak sesuai: induk "${parentLabel}" belum terdaftar aktif di sistem maupun di dalam file import ini.`,
      });
    }
  }

  if (rowErrors.length > 0) {
    rowErrors.sort((a, b) => a.rowNo - b.rowNo);
    return NextResponse.json(
      {
        ok: false,
        error: `Ditemukan ${rowErrors.length} kesalahan pada file import. File tidak diproses.`,
        rowErrors,
      },
      { status: 400 },
    );
  }

  // Validasi total pagu dalam file terhadap Sisa Pagu Anggaran Perusahaan (bila ditetapkan)
  const currentYearKey = String(new Date().getFullYear());
  const companyPlafon = snapshot.companyBudgetCeilings?.[currentYearKey] ?? 0;
  const totalImportPagu = candidates.reduce((s, c) => s + c.paguAmount, 0);
  if (companyPlafon > 0 && totalImportPagu > 0) {
    const existingDistributed = snapshot.costCenters
      .filter((c) => c.approvalStatus !== "REJECTED")
      .reduce((s, c) => s + Math.max(0, Number(c.paguAmount ?? 0)), 0);
    const remainingCompanyPagu = Math.max(0, companyPlafon - existingDistributed);
    if (totalImportPagu > remainingCompanyPagu) {
      return NextResponse.json(
        {
          ok: false,
          error: `HARD BLOCK: Total pagu dalam file import (${formatIDR(totalImportPagu)}) melebihi Sisa Pagu Anggaran Perusahaan (${formatIDR(remainingCompanyPagu)}).`,
        },
        { status: 400 },
      );
    }
  }

  // Sort candidates by level so parents are always created before children
  const levelOrder: Record<CostCenterLevelType, number> = {
    UNIT: 1,
    SUB_UNIT: 2,
    SUB_SUB_UNIT: 3,
  };
  const ordered = [...candidates].sort(
    (a, b) => levelOrder[a.levelType] - levelOrder[b.levelType] || a.rowNo - b.rowNo,
  );

  // Preview mode: show auto-generated hierarchical code preview without persisting
  const simCodes = new Set(snapshot.costCenters.map((c) => c.code.toUpperCase()));
  const simCodeByKey = new Map<string, string>();
  for (const [k, cc] of existingByKey.entries()) {
    simCodeByKey.set(k, cc.code);
  }
  const previewRows: CostCenterImportPreviewRow[] = ordered.map((item) => {
    const parentCode = item.parentKey ? simCodeByKey.get(item.parentKey) ?? null : null;
    const previewCode = generateHierarchicalCostCenterCode({
      existingCodes: simCodes,
      levelType: item.levelType,
      ownName: item.ownName,
      parentCode,
    });
    simCodes.add(previewCode);
    simCodeByKey.set(item.hierarchyKey, previewCode);
    return {
      rowNo: item.rowNo,
      previewCode,
      fullName: item.fullName,
      ownName: item.ownName,
      levelType: item.levelType,
      unitName: item.unitName,
      subUnitName: item.subUnitName,
      subSubUnitName: item.subSubUnitName,
    };
  });

  if (mode === "preview") {
    return NextResponse.json({
      ok: true,
      preview: previewRows,
      summary: {
        total: previewRows.length,
        unitCount: previewRows.filter((r) => r.levelType === "UNIT").length,
        subUnitCount: previewRows.filter((r) => r.levelType === "SUB_UNIT").length,
        subSubUnitCount: previewRows.filter((r) => r.levelType === "SUB_SUB_UNIT").length,
      },
    });
  }

  // Submit untuk Approval (Bagian A Step 6)
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const result = await mutateStore((data) => {
    const now = new Date().toISOString();
    const batchId = crypto.randomUUID();
    const batchCode = generateBatchCode(data.costCenterBatches.length);

    const liveByKey = new Map<string, CostCenterRecord>();
    const liveCodes = new Set<string>();
    for (const cc of data.costCenters) {
      liveCodes.add(cc.code.toUpperCase());
      if (cc.approvalStatus !== "REJECTED") {
        liveByKey.set(buildHierarchyKey(cc.unitName, cc.subUnitName, cc.subSubUnitName), cc);
      }
    }

    const createdIds: string[] = [];
    const createdCodes: string[] = [];

    for (const item of ordered) {
      if (liveByKey.has(item.hierarchyKey)) {
        return {
          status: 409 as const,
          body: {
            ok: false,
            error: `Kombinasi "${item.fullName}" sudah terdaftar saat submit diproses.`,
          },
        };
      }
      const parentCc = item.parentKey ? liveByKey.get(item.parentKey) ?? null : null;
      const code = generateHierarchicalCostCenterCode({
        existingCodes: liveCodes,
        levelType: item.levelType,
        ownName: item.ownName,
        parentCode: parentCc?.code ?? null,
      });
      liveCodes.add(code);

      const newCc: CostCenterRecord = {
        id: crypto.randomUUID(),
        code,
        name: item.fullName,
        ownName: item.ownName,
        levelType: item.levelType,
        parentCostCenterId: parentCc?.id ?? null,
        unitName: item.unitName,
        subUnitName: item.subUnitName,
        subSubUnitName: item.subSubUnitName,
        unitId: null,
        subUnitId: null,
        subSubUnitId: null,
        approvalStatus: "PENDING_APPROVAL",
        isActive: false,
        paguAmount: item.paguAmount,
        adhocAmount: item.adhocAmount,
        batchId,
        createdAt: now,
        updatedAt: now,
      };
      data.costCenters.push(newCc);
      liveByKey.set(item.hierarchyKey, newCc);
      createdIds.push(newCc.id);
      createdCodes.push(code);
    }

    const batch = {
      id: batchId,
      batchCode,
      batchType: "IMPORT_NEW" as const,
      sourceFileName: file.name,
      createdCostCenterIds: createdIds,
      editProposal: null,
      status: "PENDING_APPROVAL" as const,
      submittedBy: session.id,
      submittedByName: session.fullName,
      decidedBy: null,
      decidedByName: null,
      decisionNotes: null,
      createdAt: now,
      decidedAt: null,
    };
    data.costCenterBatches.unshift(batch);

    const financeHeads = data.users.filter(
      (u) => u.status === "ACTIVE" && u.roles.includes("FINANCE_HEAD"),
    );
    for (const fh of financeHeads) {
      queueEmailOutbox(data, {
        to: fh.email,
        subject: `[E-Procurement Calpadia] Menunggu Approval Import Cost Center (${batchCode})`,
        bodyText: `${session.fullName} mengunggah ${createdIds.length} Cost Center baru melalui file "${file.name}" dalam batch ${batchCode}. Silakan tinjau dan proses di List Approval.`,
        actionUrl: "/approvals",
        meta: { entityType: "COST_CENTER_BATCH", batchId, batchCode },
      });
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "SUBMIT_COST_CENTER_IMPORT_BATCH",
      entityType: "COST_CENTER_BATCH",
      entityId: batchId,
      newValues: { batchCode, fileName: file.name, total: createdIds.length, codes: createdCodes },
      notes: `Mengajukan batch import Cost Center ${batchCode} (${createdIds.length} CC baru) untuk approval Finance Head.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        batch,
        message: `Batch ${batchCode} (${createdIds.length} Cost Center baru) berhasil disimpan dengan status Menunggu Approval dan dikirim ke Finance Head.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
