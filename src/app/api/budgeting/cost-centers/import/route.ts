import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildHierarchyKey,
  expandCostCenterImportRows,
  generateBatchCode,
  generateHierarchicalCostCenterCode,
  type RawCostCenterImportRow,
} from "@/lib/domain/budgeting-rules";
import { parseSpreadsheetRows } from "@/lib/excel";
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
  autoExpandedParent?: boolean;
  paguAmount: number;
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

  const rawRows: RawCostCenterImportRow[] = parsedSheet.rows.map((row) => ({
    rowNo: row.rowNo,
    unit: row.values.unit,
    subUnit: row.values.sub_unit ?? row.values.subunit,
    subSubUnit: row.values.sub_sub_unit ?? row.values.subsubunit,
    pagu: row.values.pagu ?? row.values.pagu_anggaran,
  }));

  const {
    items: ordered,
    rowErrors,
    skippedExistingCount,
  } = expandCostCenterImportRows({
    rows: rawRows,
    existingCostCenters: snapshot.costCenters,
  });

  if (rowErrors.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `Ditemukan ${rowErrors.length} kesalahan pada file import. File tidak diproses.`,
        rowErrors,
      },
      { status: 400 },
    );
  }

  if (ordered.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          skippedExistingCount > 0
            ? `Smart Sync: Tidak ada Cost Center baru — seluruh ${skippedExistingCount} Cost Center pada file sudah terdaftar di sistem (data lama tetap aman).`
            : "Tidak ada baris Cost Center baru yang dapat diproses.",
      },
      { status: 400 },
    );
  }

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
      autoExpandedParent: item.autoExpandedParent,
      paguAmount: item.paguAmount,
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
        totalPagu: previewRows.reduce((s, r) => s + r.paguAmount, 0),
        skippedExistingCount,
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
        adhocAmount: 0,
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
        message:
          skippedExistingCount > 0
            ? `Smart Sync: Batch ${batchCode} (${createdIds.length} Cost Center baru) berhasil dikirim ke Finance Head (${skippedExistingCount} Cost Center lama dipertahankan utuh).`
            : `Batch ${batchCode} (${createdIds.length} Cost Center baru) berhasil disimpan dengan status Menunggu Approval dan dikirim ke Finance Head.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
