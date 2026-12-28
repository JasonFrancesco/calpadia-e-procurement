import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildCostCenterPath,
  canEditCostCenter,
  generateBatchCode,
  generateHierarchicalCostCenterCode,
  hasActiveBudgetHoldInSubtree,
  isNameUniqueUnderParent,
  normalizeHierarchySegment,
  normalizeKeySegment,
  previewEditImpact,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  mutateStore,
  queueEmailOutbox,
  type CostCenterRecord,
} from "@/lib/store";

const editCostCenterSchema = z.object({
  proposedOwnName: z.string().trim().min(1, "Nama level Cost Center wajib diisi.").max(150),
  proposedIsActive: z.boolean(),
  proposedPaguAmount: z.coerce.number().min(0, "Pagu Anggaran tidak boleh negatif.").optional(),
  changeNotes: z.string().trim().max(1000).optional(),
  // Hanya berlaku jika target = UNIT
  newSubUnits: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Nama Sub-unit baru wajib diisi.").max(150),
        paguAmount: z.coerce.number().min(0).optional().default(0),
        subSubUnits: z
          .array(
            z.object({
              name: z.string().trim().min(1, "Nama Sub sub-unit baru wajib diisi.").max(150),
              paguAmount: z.coerce.number().min(0).optional().default(0),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
  // Hanya berlaku jika target = SUB_UNIT
  newSubSubUnits: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Nama Sub sub-unit baru wajib diisi.").max(150),
        paguAmount: z.coerce.number().min(0).optional().default(0),
      }),
    )
    .default([]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = editCostCenterSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Data edit Cost Center belum valid.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const input = parsed.data;
  const proposedOwnName = normalizeHierarchySegment(input.proposedOwnName);
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const cc = data.costCenters.find((c) => c.id === id);
    if (!cc) {
      return { status: 404 as const, body: { ok: false, error: "Cost Center tidak ditemukan." } };
    }

    if (!canEditCostCenter({ costCenters: data.costCenters, costCenterBatches: data.costCenterBatches }, cc)) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error:
            "Cost Center berstatus Menunggu Approval atau sudah memiliki usulan edit (pada CC ini, induk, atau turunannya) yang menunggu approval Finance Head.",
        },
      };
    }

    // Tidak boleh mengaktifkan anak bila Cost Center induknya berstatus Nonaktif
    if (input.proposedIsActive && cc.parentCostCenterId) {
      const parentCc = data.costCenters.find((c) => c.id === cc.parentCostCenterId);
      if (!parentCc || parentCc.approvalStatus !== "ACTIVE" || !parentCc.isActive) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error:
              "Tidak dapat mengaktifkan Cost Center ini karena Cost Center induknya berstatus Nonaktif.",
          },
        };
      }
    }

    // Validasi aturan tombol "+" sesuai level CC
    if (cc.levelType === "UNIT" && input.newSubSubUnits.length > 0) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: "Hierarki tidak sesuai: pada level Unit, Sub sub-unit hanya dapat ditambahkan di bawah Sub-unit.",
        },
      };
    }
    if (cc.levelType === "SUB_UNIT" && input.newSubUnits.length > 0) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: "Hierarki tidak sesuai: level Sub-unit hanya mendukung penambahan Sub sub-unit.",
        },
      };
    }
    if (
      cc.levelType === "SUB_SUB_UNIT" &&
      (input.newSubUnits.length > 0 || input.newSubSubUnits.length > 0)
    ) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: "Level Sub sub-unit tidak dapat memiliki turunan lagi.",
        },
      };
    }

    // Validasi nama unik pada induk yang sama (termasuk terhadap usulan edit saudara yang masih pending)
    if (
      !isNameUniqueUnderParent(
        data.costCenters,
        cc.parentCostCenterId,
        cc.levelType,
        proposedOwnName,
        cc.id,
      )
    ) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Nama "${proposedOwnName}" sudah digunakan pada induk yang sama.`,
        },
      };
    }

    const pendingSiblingCollision = data.costCenterBatches.some((b) => {
      if (b.status !== "PENDING_APPROVAL" || b.batchType !== "EDIT_BATCH" || !b.editProposal) {
        return false;
      }
      const otherCc = data.costCenters.find((c) => c.id === b.editProposal!.targetCostCenterId);
      if (!otherCc || otherCc.id === cc.id) return false;
      return (
        otherCc.levelType === cc.levelType &&
        otherCc.parentCostCenterId === cc.parentCostCenterId &&
        normalizeKeySegment(b.editProposal.proposedOwnName) === normalizeKeySegment(proposedOwnName)
      );
    });
    if (pendingSiblingCollision) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Nama "${proposedOwnName}" sedang diusulkan oleh Cost Center saudara lain yang menunggu approval Finance Head.`,
        },
      };
    }

    // Jika menonaktifkan -> tolak bila masih ada Budget Hold (termasuk di CC turunan)
    if (!input.proposedIsActive) {
      if (input.newSubUnits.length > 0 || input.newSubSubUnits.length > 0) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: "Tidak dapat menambahkan CC turunan baru bersamaan dengan penonaktifan Cost Center induk.",
          },
        };
      }
      const holdCheck = hasActiveBudgetHoldInSubtree(
        {
          costCenters: data.costCenters,
          budgetAllocations: data.budgetAllocations,
          budgetPlans: data.budgetPlans,
        },
        cc.id,
      );
      if (holdCheck.hasHold) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Penonaktifan ditolak selama Budget Hold masih ada (terdeteksi pada: ${holdCheck.blockingCostCenterCodes.join(", ")}).`,
          },
        };
      }
    }

    // Validasi CC baru yang ditambahkan dalam batch edit
    const newSubUnitsClean = input.newSubUnits.map((su) => ({
      name: normalizeHierarchySegment(su.name),
      paguAmount: su.paguAmount ?? 0,
      subSubUnits: su.subSubUnits.map((ssu) => ({
        name: normalizeHierarchySegment(ssu.name),
        paguAmount: ssu.paguAmount ?? 0,
      })),
    }));
    const newSubSubUnitsClean = input.newSubSubUnits.map((ssu) => ({
      name: normalizeHierarchySegment(ssu.name),
      paguAmount: ssu.paguAmount ?? 0,
    }));

    if (cc.levelType === "UNIT" && newSubUnitsClean.length > 0) {
      const seenSub = new Set<string>();
      for (const su of newSubUnitsClean) {
        const k = normalizeKeySegment(su.name);
        if (seenSub.has(k)) {
          return {
            status: 400 as const,
            body: { ok: false, error: `Nama Sub-unit baru "${su.name}" duplikat dalam form.` },
          };
        }
        seenSub.add(k);
        if (!isNameUniqueUnderParent(data.costCenters, cc.id, "SUB_UNIT", su.name)) {
          return {
            status: 409 as const,
            body: {
              ok: false,
              error: `Sub-unit "${su.name}" sudah terdaftar di bawah Unit "${cc.ownName}".`,
            },
          };
        }
        const seenSsu = new Set<string>();
        for (const ssu of su.subSubUnits) {
          const ssuKey = normalizeKeySegment(ssu.name);
          if (seenSsu.has(ssuKey)) {
            return {
              status: 400 as const,
              body: {
                ok: false,
                error: `Nama Sub sub-unit "${ssu.name}" duplikat di bawah Sub-unit "${su.name}".`,
              },
            };
          }
          seenSsu.add(ssuKey);
        }
      }
    }

    if (cc.levelType === "SUB_UNIT" && newSubSubUnitsClean.length > 0) {
      const seenSsu = new Set<string>();
      for (const ssu of newSubSubUnitsClean) {
        const k = normalizeKeySegment(ssu.name);
        if (seenSsu.has(k)) {
          return {
            status: 400 as const,
            body: { ok: false, error: `Nama Sub sub-unit baru "${ssu.name}" duplikat dalam form.` },
          };
        }
        seenSsu.add(k);
        if (!isNameUniqueUnderParent(data.costCenters, cc.id, "SUB_SUB_UNIT", ssu.name)) {
          return {
            status: 409 as const,
            body: {
              ok: false,
              error: `Sub sub-unit "${ssu.name}" sudah terdaftar di bawah Sub-unit "${cc.ownName}".`,
            },
          };
        }
      }
    }

    // Pastikan memang ada perubahan atau penambahan CC baru (termasuk perubahan kapitalisasi huruf)
    const currentPagu = cc.paguAmount ?? 0;
    const proposedPagu =
      typeof input.proposedPaguAmount === "number" ? input.proposedPaguAmount : currentPagu;
    const hasFieldChange =
      proposedOwnName !== normalizeHierarchySegment(cc.ownName) ||
      input.proposedIsActive !== cc.isActive ||
      proposedPagu !== currentPagu;
    const hasNewChildren = newSubUnitsClean.length > 0 || newSubSubUnitsClean.length > 0;
    if (!hasFieldChange && !hasNewChildren) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: "Tidak ada perubahan data maupun penambahan Sub-unit / Sub sub-unit yang diajukan.",
        },
      };
    }

    const now = new Date().toISOString();
    const batchId = crypto.randomUUID();
    const batchCode = generateBatchCode(data.costCenterBatches.length);
    const usedCodes = new Set(data.costCenters.map((c) => c.code.toUpperCase()));
    const createdChildRecords: CostCenterRecord[] = [];

    const effectiveUnitName = cc.levelType === "UNIT" ? proposedOwnName : cc.unitName;
    const effectiveSubUnitName = cc.levelType === "SUB_UNIT" ? proposedOwnName : cc.subUnitName;

    if (cc.levelType === "UNIT") {
      for (const su of newSubUnitsClean) {
        const subCode = generateHierarchicalCostCenterCode({
          existingCodes: usedCodes,
          levelType: "SUB_UNIT",
          ownName: su.name,
          parentCode: cc.code,
        });
        usedCodes.add(subCode);
        const subCc: CostCenterRecord = {
          id: crypto.randomUUID(),
          code: subCode,
          name: buildCostCenterPath(effectiveUnitName, su.name),
          ownName: su.name,
          levelType: "SUB_UNIT",
          parentCostCenterId: cc.id,
          unitName: effectiveUnitName,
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
        createdChildRecords.push(subCc);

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
            name: buildCostCenterPath(effectiveUnitName, su.name, ssu.name),
            ownName: ssu.name,
            levelType: "SUB_SUB_UNIT",
            parentCostCenterId: subCc.id,
            unitName: effectiveUnitName,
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
          createdChildRecords.push(ssuCc);
        }
      }
    } else if (cc.levelType === "SUB_UNIT") {
      for (const ssu of newSubSubUnitsClean) {
        const ssuCode = generateHierarchicalCostCenterCode({
          existingCodes: usedCodes,
          levelType: "SUB_SUB_UNIT",
          ownName: ssu.name,
          parentCode: cc.code,
        });
        usedCodes.add(ssuCode);
        const ssuCc: CostCenterRecord = {
          id: crypto.randomUUID(),
          code: ssuCode,
          name: buildCostCenterPath(effectiveUnitName, effectiveSubUnitName, ssu.name),
          ownName: ssu.name,
          levelType: "SUB_SUB_UNIT",
          parentCostCenterId: cc.id,
          unitName: effectiveUnitName,
          subUnitName: effectiveSubUnitName,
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
        createdChildRecords.push(ssuCc);
      }
    }

    const impact = previewEditImpact(
      data.costCenters,
      cc,
      proposedOwnName,
      input.proposedIsActive,
    );

    const batch = {
      id: batchId,
      batchCode,
      batchType: "EDIT_BATCH" as const,
      sourceFileName: null,
      createdCostCenterIds: createdChildRecords.map((r) => r.id),
      editProposal: {
        targetCostCenterId: cc.id,
        previousOwnName: cc.ownName,
        previousFullName: cc.name,
        previousIsActive: cc.isActive,
        previousPaguAmount: currentPagu,
        proposedOwnName,
        proposedFullName: impact.proposedFullName,
        proposedIsActive: input.proposedIsActive,
        proposedPaguAmount: proposedPagu,
        changeNotes: input.changeNotes ?? "",
        impactedDescendants: impact.impactedDescendants,
      },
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
        subject: `[E-Procurement Calpadia] Menunggu Approval Edit Cost Center (${cc.code} / ${batchCode})`,
        bodyText: `${session.fullName} mengajukan perubahan Cost Center ${cc.code} (${cc.name} -> ${impact.proposedFullName}, status: ${input.proposedIsActive ? "Aktif" : "Nonaktif"})${createdChildRecords.length > 0 ? ` beserta ${createdChildRecords.length} CC turunan baru` : ""}. Silakan tinjau di List Approval.`,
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
      action: "SUBMIT_COST_CENTER_EDIT_BATCH",
      entityType: "COST_CENTER_BATCH",
      entityId: batchId,
      oldValues: { code: cc.code, name: cc.name, isActive: cc.isActive },
      newValues: {
        batchCode,
        proposedFullName: impact.proposedFullName,
        proposedIsActive: input.proposedIsActive,
        createdChildren: createdChildRecords.map((r) => ({ code: r.code, name: r.name })),
        impactedCount: impact.impactedDescendants.length,
      },
      notes: `Mengajukan batch edit Cost Center ${cc.code} (${batchCode}) untuk approval Finance Head. Data lama tetap berlaku hingga disetujui.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        batch,
        message: `Usulan edit Cost Center ${cc.code} (${batchCode}) dikirim ke List Approval Finance Head. Data lama tetap berlaku sampai disetujui.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
