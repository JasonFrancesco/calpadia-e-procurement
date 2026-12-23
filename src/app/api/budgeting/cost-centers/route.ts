import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildCostCenterPath,
  generateBatchCode,
  generateHierarchicalCostCenterCode,
  isNameUniqueUnderParent,
  normalizeHierarchySegment,
  normalizeKeySegment,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  mutateStore,
  queueEmailOutbox,
  type CostCenterRecord,
} from "@/lib/store";

const createCostCenterFormSchema = z.object({
  unitName: z.string().trim().min(1, "Nama Unit wajib diisi.").max(150),
  paguAmount: z.coerce.number().min(0, "Pagu Anggaran tidak boleh negatif.").optional().default(0),
  adhocAmount: z.coerce.number().min(0, "Anggaran Ad-hoc tidak boleh negatif.").optional().default(0),
  subUnits: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Nama Sub-unit wajib diisi.").max(150),
        paguAmount: z.coerce.number().min(0, "Pagu Anggaran tidak boleh negatif.").optional().default(0),
        subSubUnits: z
          .array(
            z.object({
              name: z.string().trim().min(1, "Nama Sub sub-unit wajib diisi.").max(150),
              paguAmount: z.coerce.number().min(0, "Pagu Anggaran tidak boleh negatif.").optional().default(0),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = createCostCenterFormSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Isian form Cost Center belum lengkap atau tidak valid.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const unitName = normalizeHierarchySegment(parsed.data.unitName);
  const unitPaguAmount = parsed.data.paguAmount ?? 0;
  const unitAdhocAmount = parsed.data.adhocAmount ?? 0;
  if (unitAdhocAmount > 0 && unitAdhocAmount > unitPaguAmount) {
    return NextResponse.json(
      {
        ok: false,
        error: `HARD BLOCK: Anggaran Ad-hoc Unit (${formatIDR(unitAdhocAmount)}) tidak boleh melebihi Pagu Anggaran Unit (${formatIDR(unitPaguAmount)}).`,
      },
      { status: 400 },
    );
  }
  const subUnits = parsed.data.subUnits.map((su) => ({
    name: normalizeHierarchySegment(su.name),
    paguAmount: su.paguAmount ?? 0,
    subSubUnits: su.subSubUnits.map((ssu) => ({
      name: normalizeHierarchySegment(ssu.name),
      paguAmount: ssu.paguAmount ?? 0,
    })),
  }));

  // Validasi duplikasi nama dalam batch pada induk yang sama
  const seenSubNames = new Set<string>();
  for (let i = 0; i < subUnits.length; i++) {
    const su = subUnits[i];
    if (!su.name) {
      return NextResponse.json(
        { ok: false, error: `Nama Sub-unit #${i + 1} wajib diisi.` },
        { status: 400 },
      );
    }
    const suKey = normalizeKeySegment(su.name);
    if (seenSubNames.has(suKey)) {
      return NextResponse.json(
        { ok: false, error: `Nama Sub-unit "${su.name}" duplikat di bawah Unit "${unitName}".` },
        { status: 400 },
      );
    }
    seenSubNames.add(suKey);

    const seenSubSubNames = new Set<string>();
    for (let j = 0; j < su.subSubUnits.length; j++) {
      const ssu = su.subSubUnits[j];
      if (!ssu.name) {
        return NextResponse.json(
          { ok: false, error: `Nama Sub sub-unit #${j + 1} pada Sub-unit "${su.name}" wajib diisi.` },
          { status: 400 },
        );
      }
      const ssuKey = normalizeKeySegment(ssu.name);
      if (seenSubSubNames.has(ssuKey)) {
        return NextResponse.json(
          {
            ok: false,
            error: `Nama Sub sub-unit "${ssu.name}" duplikat di bawah Sub-unit "${su.name}".`,
          },
          { status: 400 },
        );
      }
      seenSubSubNames.add(ssuKey);
    }
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    if (!isNameUniqueUnderParent(data.costCenters, null, "UNIT", unitName)) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Unit "${unitName}" sudah terdaftar di level teratas. Gunakan nama lain atau tambah Sub-unit melalui menu Edit pada Unit tersebut.`,
        },
      };
    }

    // Validasi terhadap Sisa Pagu Anggaran Perusahaan (bila plafon perusahaan sudah ditetapkan)
    const currentYearKey = String(new Date().getFullYear());
    const companyPlafon = data.companyBudgetCeilings?.[currentYearKey] ?? 0;
    const batchPaguTotal =
      unitPaguAmount +
      subUnits.reduce(
        (s, su) => s + su.paguAmount + su.subSubUnits.reduce((ss, ssu) => ss + ssu.paguAmount, 0),
        0,
      );
    if (companyPlafon > 0 && batchPaguTotal > 0) {
      const existingDistributed = data.costCenters
        .filter((c) => c.approvalStatus !== "REJECTED")
        .reduce((s, c) => s + Math.max(0, Number(c.paguAmount ?? 0)), 0);
      const remainingCompanyPagu = Math.max(0, companyPlafon - existingDistributed);
      if (batchPaguTotal > remainingCompanyPagu) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `HARD BLOCK: Total pembagian pagu batch ini (${formatIDR(batchPaguTotal)}) melebihi Sisa Pagu Anggaran Perusahaan (${formatIDR(remainingCompanyPagu)}).`,
          },
        };
      }
    }

    const now = new Date().toISOString();
    const batchId = crypto.randomUUID();
    const batchCode = generateBatchCode(data.costCenterBatches.length);
    const usedCodes = new Set(data.costCenters.map((c) => c.code.toUpperCase()));

    const createdRecords: CostCenterRecord[] = [];

    const unitCode = generateHierarchicalCostCenterCode({
      existingCodes: usedCodes,
      levelType: "UNIT",
      ownName: unitName,
    });
    usedCodes.add(unitCode);
    const unitCc: CostCenterRecord = {
      id: crypto.randomUUID(),
      code: unitCode,
      name: buildCostCenterPath(unitName),
      ownName: unitName,
      levelType: "UNIT",
      parentCostCenterId: null,
      unitName,
      subUnitName: null,
      subSubUnitName: null,
      unitId: null,
      subUnitId: null,
      subSubUnitId: null,
      approvalStatus: "PENDING_APPROVAL",
      isActive: false,
      paguAmount: unitPaguAmount,
      adhocAmount: unitAdhocAmount,
      batchId,
      createdAt: now,
      updatedAt: now,
    };
    data.costCenters.push(unitCc);
    createdRecords.push(unitCc);

    for (const su of subUnits) {
      const subCode = generateHierarchicalCostCenterCode({
        existingCodes: usedCodes,
        levelType: "SUB_UNIT",
        ownName: su.name,
        parentCode: unitCc.code,
      });
      usedCodes.add(subCode);
      const subCc: CostCenterRecord = {
        id: crypto.randomUUID(),
        code: subCode,
        name: buildCostCenterPath(unitName, su.name),
        ownName: su.name,
        levelType: "SUB_UNIT",
        parentCostCenterId: unitCc.id,
        unitName,
        subUnitName: su.name,
        subSubUnitName: null,
        unitId: null,
        subUnitId: null,
        subSubUnitId: null,
        approvalStatus: "PENDING_APPROVAL",
        isActive: false,
        paguAmount: su.paguAmount,
        batchId,
        createdAt: now,
        updatedAt: now,
      };
      data.costCenters.push(subCc);
      createdRecords.push(subCc);

      for (const ssu of su.subSubUnits) {
        const ssuCode = generateHierarchicalCostCenterCode({
          existingCodes: usedCodes,
          levelType: "SUB_SUB_UNIT",
          ownName: ssu.name,
          parentCode: subCc.code,
        });
        usedCodes.add(ssuCode);
        const ssuCc: CostCenterRecord = {
          id: crypto.randomUUID(),
          code: ssuCode,
          name: buildCostCenterPath(unitName, su.name, ssu.name),
          ownName: ssu.name,
          levelType: "SUB_SUB_UNIT",
          parentCostCenterId: subCc.id,
          unitName,
          subUnitName: su.name,
          subSubUnitName: ssu.name,
          unitId: null,
          subUnitId: null,
          subSubUnitId: null,
          approvalStatus: "PENDING_APPROVAL",
          isActive: false,
          paguAmount: ssu.paguAmount,
          batchId,
          createdAt: now,
          updatedAt: now,
        };
        data.costCenters.push(ssuCc);
        createdRecords.push(ssuCc);
      }
    }

    const batch = {
      id: batchId,
      batchCode,
      batchType: "FORM_NEW" as const,
      sourceFileName: null,
      createdCostCenterIds: createdRecords.map((r) => r.id),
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
        subject: `[E-Procurement Calpadia] Menunggu Approval Tambah Cost Center (${batchCode})`,
        bodyText: `${session.fullName} mengajukan ${createdRecords.length} Cost Center baru (Unit "${unitName}") melalui form dalam batch ${batchCode}. Silakan review di List Approval.`,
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
      action: "SUBMIT_COST_CENTER_FORM_BATCH",
      entityType: "COST_CENTER_BATCH",
      entityId: batchId,
      newValues: {
        batchCode,
        total: createdRecords.length,
        costCenters: createdRecords.map((r) => ({ code: r.code, name: r.name, levelType: r.levelType })),
      },
      notes: `Mengajukan tambah ${createdRecords.length} Cost Center via form (${batchCode}) untuk approval Finance Head.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        batch,
        createdCostCenters: createdRecords,
        message: `Batch ${batchCode} (${createdRecords.length} Cost Center baru) berhasil diajukan dengan status Menunggu Approval.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
