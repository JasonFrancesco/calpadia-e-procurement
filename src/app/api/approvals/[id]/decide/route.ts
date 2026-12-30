import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  applyCostCenterEditCascade,
  buildCostCenterPath,
  computeCostCenterAvailablePagu,
  computeRemainingBudget,
  hasActiveBudgetHoldInSubtree,
  isAdhocAllocation,
  isNameUniqueUnderParent,
} from "@/lib/domain/budgeting-rules";
import {
  releaseBudgetHold,
  settleBudgetHoldOnPrApproved,
} from "@/lib/domain/budget-settlement";
import { buildHpsTemplateWithoutPrices } from "@/lib/domain/pr-hps-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  generateNextBudgetUid,
  getBudgetUid,
  mutateStore,
  queueEmailOutbox,
} from "@/lib/store";

const decideSchema = z.object({
  entityType: z.enum([
    "COST_CENTER_BATCH",
    "COST_CENTER_EDIT",
    "BUDGET_IMPORT",
    "BUDGET_REALLOCATION",
    "PR_INTERNAL",
    "PR_MATRIX",
    "HPS",
  ]),
  decision: z.enum(["APPROVED", "REVISION", "REJECTED"]),
  notes: z.string().trim().max(1500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_HEAD", "APPROVER", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Finance Head, Approver, atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = decideSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Payload keputusan approval tidak valid." },
      { status: 400 },
    );
  }

  const { entityType, decision, notes = "" } = parsed.data;

  // Pemisahan kewenangan sesuai RBAC
  if (
    (entityType === "COST_CENTER_BATCH" ||
      entityType === "COST_CENTER_EDIT" ||
      entityType === "BUDGET_IMPORT" ||
      entityType === "BUDGET_REALLOCATION") &&
    !hasAnyRole(session, ["FINANCE_HEAD", "SUPER_ADMIN"])
  ) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Finance Head atau Super Admin." },
      { status: 403 },
    );
  }

  if (
    (entityType === "PR_INTERNAL" || entityType === "PR_MATRIX" || entityType === "HPS") &&
    !hasAnyRole(session, ["APPROVER", "SUPER_ADMIN"])
  ) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Approver atau Super Admin." },
      { status: 403 },
    );
  }

  if ((decision === "REJECTED" || decision === "REVISION") && notes.length < 10) {
    return NextResponse.json(
      {
        ok: false,
        error: "Catatan / alasan untuk keputusan Reject atau Minta Revisi wajib diisi minimal 10 karakter.",
      },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const now = new Date().toISOString();

    // -------------------------------------------------------------------------
    // 0. COST_CENTER_BATCH (Bagian A Import, A2 Form, B Edit -> Finance Head)
    // -------------------------------------------------------------------------
    if (entityType === "COST_CENTER_BATCH") {
      if (decision === "REVISION") {
        return {
          status: 400 as const,
          body: { ok: false, error: "Approval batch Cost Center hanya mendukung Approve atau Reject." },
        };
      }
      const batch = data.costCenterBatches.find((b) => b.id === id);
      if (!batch) {
        return { status: 404 as const, body: { ok: false, error: "Batch pengajuan Cost Center tidak ditemukan." } };
      }
      if (batch.status !== "PENDING_APPROVAL") {
        return { status: 409 as const, body: { ok: false, error: "Batch Cost Center ini sudah diproses sebelumnya." } };
      }

      const submitter = data.users.find((u) => u.id === batch.submittedBy);

      if (decision === "APPROVED") {
        if (batch.batchType === "EDIT_BATCH" && batch.editProposal) {
          const targetCc = data.costCenters.find(
            (c) => c.id === batch.editProposal!.targetCostCenterId,
          );
          if (!targetCc) {
            return {
              status: 404 as const,
              body: { ok: false, error: "Cost Center target pada usulan edit tidak ditemukan." },
            };
          }

          if (batch.editProposal.proposedIsActive && targetCc.parentCostCenterId) {
            const parentCc = data.costCenters.find(
              (c) => c.id === targetCc.parentCostCenterId,
            );
            if (!parentCc || parentCc.approvalStatus !== "ACTIVE" || !parentCc.isActive) {
              return {
                status: 409 as const,
                body: {
                  ok: false,
                  error:
                    "Approval pengaktifan ditolak karena Cost Center induknya berstatus Nonaktif atau belum Aktif.",
                },
              };
            }
          }

          if (
            !isNameUniqueUnderParent(
              data.costCenters,
              targetCc.parentCostCenterId,
              targetCc.levelType,
              batch.editProposal.proposedOwnName,
              targetCc.id,
            )
          ) {
            return {
              status: 409 as const,
              body: {
                ok: false,
                error: `Approval ditolak karena nama "${batch.editProposal.proposedOwnName}" sudah digunakan Cost Center lain pada induk yang sama.`,
              },
            };
          }

          if (!batch.editProposal.proposedIsActive) {
            const holdCheck = hasActiveBudgetHoldInSubtree(
              {
                costCenters: data.costCenters,
                budgetAllocations: data.budgetAllocations,
                budgetPlans: data.budgetPlans,
              },
              targetCc.id,
            );
            if (holdCheck.hasHold) {
              return {
                status: 409 as const,
                body: {
                  ok: false,
                  error: `Approval penonaktifan ditolak karena masih terdapat Budget Hold aktif pada: ${holdCheck.blockingCostCenterCodes.join(", ")}.`,
                },
              };
            }
          }

          // Terapkan perubahan nama (cascade ke turunan) dan status aktif (nonaktif cascade ke turunan)
          applyCostCenterEditCascade(
            data.costCenters,
            targetCc,
            batch.editProposal.proposedOwnName,
            batch.editProposal.proposedIsActive,
            now,
          );
          if (typeof batch.editProposal.proposedPaguAmount === "number") {
            targetCc.paguAmount = batch.editProposal.proposedPaguAmount;
          }

          // Aktifkan CC turunan baru dalam batch (jika ada) & pastikan path induknya sinkron
          for (const cid of batch.createdCostCenterIds) {
            const childCc = data.costCenters.find((c) => c.id === cid);
            if (!childCc) continue;
            if (targetCc.levelType === "UNIT") {
              childCc.unitName = targetCc.ownName;
            } else if (targetCc.levelType === "SUB_UNIT") {
              childCc.subUnitName = targetCc.ownName;
            }
            childCc.name = buildCostCenterPath(
              childCc.unitName,
              childCc.subUnitName,
              childCc.subSubUnitName,
            );
            childCc.approvalStatus = "ACTIVE";
            childCc.isActive = targetCc.isActive;
            childCc.updatedAt = now;
          }
        } else {
          // IMPORT_NEW atau FORM_NEW: aktifkan seluruh CC baru dalam batch
          const currentFiscalYear = new Date().getFullYear();
          for (const cid of batch.createdCostCenterIds) {
            const cc = data.costCenters.find((c) => c.id === cid);
            if (!cc) continue;
            cc.approvalStatus = "ACTIVE";
            cc.isActive = true;
            cc.updatedAt = now;
          }
        }

        batch.status = "APPROVED";
        batch.decidedBy = session.id;
        batch.decidedByName = session.fullName;
        batch.decisionNotes = notes || "Disetujui Finance Head";
        batch.decidedAt = now;

        if (submitter) {
          queueEmailOutbox(data, {
            to: submitter.email,
            subject: `[E-Procurement Calpadia] Batch Cost Center ${batch.batchCode} Disetujui`,
            bodyText: `Pengajuan batch Cost Center ${batch.batchCode} telah disetujui oleh ${session.fullName} dan kini berstatus Aktif di Repository Budgeting.`,
            actionUrl: "/budgeting",
          });
        }

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "APPROVE_COST_CENTER_BATCH",
          entityType: "COST_CENTER_BATCH",
          entityId: batch.id,
          newValues: {
            batchCode: batch.batchCode,
            batchType: batch.batchType,
            activatedCount: batch.createdCostCenterIds.length,
            editProposal: batch.editProposal
              ? {
                  targetCostCenterId: batch.editProposal.targetCostCenterId,
                  proposedFullName: batch.editProposal.proposedFullName,
                  proposedIsActive: batch.editProposal.proposedIsActive,
                }
              : null,
          },
          notes: `Finance Head menyetujui batch Cost Center ${batch.batchCode}.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: `Batch Cost Center ${batch.batchCode} disetujui dan seluruh perubahan telah diterapkan.`,
          },
        };
      }

      // REJECTED: tandai seluruh CC baru dalam batch sebagai REJECTED; pada Edit CC data lama tetap berlaku
      for (const cid of batch.createdCostCenterIds) {
        const cc = data.costCenters.find((c) => c.id === cid);
        if (!cc) continue;
        cc.approvalStatus = "REJECTED";
        cc.isActive = false;
        cc.updatedAt = now;
      }

      batch.status = "REJECTED";
      batch.decidedBy = session.id;
      batch.decidedByName = session.fullName;
      batch.decisionNotes = notes;
      batch.decidedAt = now;

      if (submitter) {
        queueEmailOutbox(data, {
          to: submitter.email,
          subject: `[E-Procurement Calpadia] Batch Cost Center ${batch.batchCode} Ditolak`,
          bodyText: `Pengajuan batch Cost Center ${batch.batchCode} ditolak oleh ${session.fullName}. Alasan: ${notes}`,
          actionUrl: "/budgeting",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "APPROVAL",
        action: "REJECT_COST_CENTER_BATCH",
        entityType: "COST_CENTER_BATCH",
        entityId: batch.id,
        newValues: { batchCode: batch.batchCode, status: "REJECTED", notes },
        notes: `Finance Head menolak batch Cost Center ${batch.batchCode}: ${notes}`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Batch Cost Center ${batch.batchCode} ditolak. Data Cost Center lama tetap berlaku dan CC baru tidak dapat digunakan.`,
        },
      };
    }

    // -------------------------------------------------------------------------
    // 1. COST_CENTER_EDIT (Legacy single request - Finance Head)
    // -------------------------------------------------------------------------
    if (entityType === "COST_CENTER_EDIT") {
      if (decision === "REVISION") {
        return { status: 400 as const, body: { ok: false, error: "Edit Cost Center hanya mendukung Approve atau Reject." } };
      }
      const reqItem = data.costCenterChangeRequests.find((r) => r.id === id);
      if (!reqItem) {
        return { status: 404 as const, body: { ok: false, error: "Pengajuan edit Cost Center tidak ditemukan." } };
      }
      if (reqItem.status !== "PENDING_APPROVAL") {
        return { status: 409 as const, body: { ok: false, error: "Pengajuan ini sudah diproses sebelumnya." } };
      }

      const cc = data.costCenters.find((c) => c.id === reqItem.costCenterId);
      if (!cc) {
        return { status: 404 as const, body: { ok: false, error: "Master Cost Center terkait tidak ditemukan." } };
      }

      const requester = data.users.find((u) => u.id === reqItem.requestedBy);

      if (decision === "APPROVED") {
        const dup = data.costCenters.some(
          (c) => c.id !== cc.id && c.code.toUpperCase() === reqItem.proposedCode.toUpperCase(),
        );
        if (dup) {
          return { status: 409 as const, body: { ok: false, error: `Kode ${reqItem.proposedCode} sudah dipakai.` } };
        }
        const oldSnap = { code: cc.code, name: cc.name, isActive: cc.isActive };
        cc.code = reqItem.proposedCode;
        cc.name = reqItem.proposedName;
        cc.unitId = reqItem.proposedUnitId;
        cc.subUnitId = reqItem.proposedSubUnitId;
        cc.subSubUnitId = reqItem.proposedSubSubUnitId;
        cc.isActive = reqItem.proposedIsActive;
        cc.updatedAt = now;

        reqItem.status = "APPROVED";
        reqItem.decidedBy = session.id;
        reqItem.decidedByName = session.fullName;
        reqItem.decisionNotes = notes || "Disetujui Finance Head";
        reqItem.decidedAt = now;

        if (requester) {
          queueEmailOutbox(data, {
            to: requester.email,
            subject: `[E-Procurement Calpadia] Edit Cost Center ${cc.code} Disetujui`,
            bodyText: `Perubahan Master Cost Center ${cc.code} (${cc.name}) telah disetujui oleh ${session.fullName}.`,
            actionUrl: "/budgeting",
          });
        }

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "APPROVE_COST_CENTER_EDIT",
          entityType: "COST_CENTER",
          entityId: cc.id,
          oldValues: oldSnap,
          newValues: { code: cc.code, name: cc.name, isActive: cc.isActive },
          notes: `Finance Head menyetujui pembaruan Cost Center ${cc.code}.`,
        });

        return { status: 200 as const, body: { ok: true, message: `Perubahan Cost Center ${cc.code} disetujui dan diterapkan.` } };
      }

      reqItem.status = "REJECTED";
      reqItem.decidedBy = session.id;
      reqItem.decidedByName = session.fullName;
      reqItem.decisionNotes = notes;
      reqItem.decidedAt = now;

      if (requester) {
        queueEmailOutbox(data, {
          to: requester.email,
          subject: `[E-Procurement Calpadia] Edit Cost Center ${cc.code} Ditolak`,
          bodyText: `Pengajuan perubahan Cost Center ${cc.code} ditolak oleh ${session.fullName}. Alasan: ${notes}`,
          actionUrl: "/budgeting",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "APPROVAL",
        action: "REJECT_COST_CENTER_EDIT",
        entityType: "COST_CENTER_CHANGE_REQUEST",
        entityId: reqItem.id,
        newValues: { status: "REJECTED", notes },
        notes: `Finance Head menolak edit Cost Center ${cc.code}: ${notes}`,
      });

      return { status: 200 as const, body: { ok: true, message: "Pengajuan edit Cost Center ditolak." } };
    }

    // -------------------------------------------------------------------------
    // 2. BUDGET_IMPORT (Finance Head)
    // -------------------------------------------------------------------------
    if (entityType === "BUDGET_IMPORT") {
      if (decision === "REVISION") {
        return { status: 400 as const, body: { ok: false, error: "Import Anggaran hanya mendukung Approve atau Reject." } };
      }
      const batch = data.budgetImportBatches.find((b) => b.id === id);
      if (!batch) {
        return { status: 404 as const, body: { ok: false, error: "Batch import anggaran tidak ditemukan." } };
      }
      if (batch.status !== "PENDING_APPROVAL") {
        return { status: 409 as const, body: { ok: false, error: "Batch anggaran ini sudah diproses sebelumnya." } };
      }

      const uploader = data.users.find((u) => u.id === batch.uploadedBy);

      if (decision === "APPROVED") {
        // Cocokkan pos eksisting: prioritas via hidden targetAllocationId (agar rename/ubah kuartal menimpa pos lama),
        // fallback via key (costCenterId, fiscalYear, budgetType, budgetName, implementationQuarter)
        const findMatchedAlloc = (item: (typeof batch.items)[number]) => {
          if (item.targetAllocationId) {
            const byId = data.budgetAllocations.find(
              (a) =>
                a.id === item.targetAllocationId &&
                a.costCenterId === item.costCenterId &&
                a.fiscalYear === batch.fiscalYear,
            );
            if (byId) return byId;
          }
          if (item.budgetType === "ADHOC") {
            return data.budgetAllocations.find(
              (a) =>
                a.costCenterId === item.costCenterId &&
                a.fiscalYear === batch.fiscalYear &&
                isAdhocAllocation(a),
            );
          }
          const bName = (item.budgetName ?? item.itemName ?? `Anggaran ${item.budgetType}`)
            .trim()
            .toLowerCase();
          const bQuarter = item.implementationQuarter ?? "Q1";
          return data.budgetAllocations.find(
            (a) =>
              a.costCenterId === item.costCenterId &&
              a.fiscalYear === batch.fiscalYear &&
              !isAdhocAllocation(a) &&
              a.budgetType === item.budgetType &&
              a.budgetName.trim().toLowerCase() === bName &&
              (a.implementationQuarter ?? "Q1") === bQuarter,
          );
        };

        for (const item of batch.items) {
          const ccRec = data.costCenters.find((c) => c.id === item.costCenterId);
          if (!ccRec || ccRec.approvalStatus !== "ACTIVE" || !ccRec.isActive) {
            return {
              status: 400 as const,
              body: {
                ok: false,
                error: `Cost Center ${item.costCenterCode} sudah tidak aktif atau tidak ditemukan.`,
              },
            };
          }
          const existingAlloc = findMatchedAlloc(item);
          if (existingAlloc) {
            const minUsed = existingAlloc.realizedAmount + existingAlloc.heldAmount;
            if (item.allocatedBudget < minUsed) {
              return {
                status: 400 as const,
                body: {
                  ok: false,
                  error: `Alokasi baru untuk ${item.costCenterCode} - ${item.budgetType === "ADHOC" ? "Ad-hoc" : (item.budgetName ?? item.itemName)} (${formatIDR(item.allocatedBudget)}) lebih kecil dari dana yang sudah terpakai/di-hold (${formatIDR(minUsed)}).`,
                },
              };
            }
            if (
              item.budgetType !== "ADHOC" &&
              existingAlloc.budgetType !== item.budgetType &&
              minUsed > 0
            ) {
              return {
                status: 400 as const,
                body: {
                  ok: false,
                  error: `Tipe anggaran ${item.costCenterCode} - ${existingAlloc.budgetName} tidak dapat diubah karena sudah memiliki Budget Hold atau realisasi PR.`,
                },
              };
            }
          }
        }

        const actorLabel = `${session.fullName} (@${session.username})`;
        const uploaderLabel = batch.uploadedByName || uploader?.fullName || "Tim Finance";
        const changeSummaries: string[] = [];

        for (const item of batch.items) {
          const isAdhocItem = item.budgetType === "ADHOC";
          const bName = isAdhocItem
            ? "Ad-hoc"
            : (item.budgetName ?? item.itemName ?? `Anggaran ${item.budgetType}`).trim();
          const bQuarter = isAdhocItem ? null : (item.implementationQuarter ?? "Q1");
          let alloc = findMatchedAlloc(item);
          if (alloc) {
            const prevType = alloc.budgetType;
            const prevName = alloc.budgetName;
            const prevQuarter = alloc.implementationQuarter;
            const prevAmount = alloc.allocatedAmount;
            alloc.budgetType = item.budgetType;
            alloc.budgetName = bName;
            alloc.implementationQuarter = bQuarter;
            alloc.annualAmount = item.annualBudget;
            alloc.allocatedAmount = item.allocatedBudget;
            alloc.updatedAt = now;
            if (!isAdhocItem && prevName !== bName) {
              for (const plan of data.budgetPlans) {
                if (plan.budgetAllocationId === alloc.id) {
                  plan.budgetName = bName;
                }
              }
            }
            const allocUid = getBudgetUid(alloc);
            const fieldDiffs: string[] = [];
            if (prevAmount !== alloc.allocatedAmount) {
              fieldDiffs.push(
                `Nilai ${formatIDR(prevAmount)} → ${formatIDR(alloc.allocatedAmount)}`,
              );
            }
            if (prevName !== alloc.budgetName) {
              fieldDiffs.push(`Nama "${prevName}" → "${alloc.budgetName}"`);
            }
            if (prevType !== alloc.budgetType) {
              fieldDiffs.push(`Tipe ${prevType} → ${alloc.budgetType}`);
            }
            if (prevQuarter !== alloc.implementationQuarter) {
              fieldDiffs.push(
                `Kuartal ${prevQuarter ?? "-"} → ${alloc.implementationQuarter ?? "-"}`,
              );
            }
            if (fieldDiffs.length > 0) {
              const summaryLine = `UPDATE UID ${allocUid} (${item.costCenterCode} · ${bName}): ${fieldDiffs.join(", ")}`;
              changeSummaries.push(summaryLine);
              appendAuditLog(data, {
                actorUserId: session.id,
                actorUsername: session.username,
                actorRole: session.roles.join(","),
                ipAddress,
                module: "BUDGETING",
                action: "UPDATE_BUDGET_ALLOCATION",
                entityType: "BUDGET_ALLOCATION",
                entityId: allocUid,
                oldValues: {
                  uid: allocUid,
                  budgetType: prevType,
                  budgetName: prevName,
                  implementationQuarter: prevQuarter,
                  allocatedAmount: prevAmount,
                },
                newValues: {
                  uid: allocUid,
                  budgetType: alloc.budgetType,
                  budgetName: alloc.budgetName,
                  implementationQuarter: alloc.implementationQuarter,
                  allocatedAmount: alloc.allocatedAmount,
                  fileName: batch.fileName,
                  submittedBy: uploaderLabel,
                },
                notes: `${actorLabel} menyetujui update Excel (${batch.fileName}, diunggah ${uploaderLabel}) pada UID ${allocUid} (${item.costCenterCode}): ${fieldDiffs.join(", ")}.`,
              });
            }
          } else {
            const newUid = generateNextBudgetUid(data.budgetAllocations, batch.fiscalYear);
            alloc = {
              id: crypto.randomUUID(),
              uid: newUid,
              costCenterId: item.costCenterId,
              fiscalYear: batch.fiscalYear,
              budgetName: bName,
              budgetType: item.budgetType,
              implementationQuarter: bQuarter,
              annualAmount: item.annualBudget,
              allocatedAmount: item.allocatedBudget,
              realizedAmount: 0,
              heldAmount: 0,
              updatedAt: now,
            };
            data.budgetAllocations.push(alloc);
            const summaryLine = `CREATE UID ${newUid} (${item.costCenterCode} · ${item.budgetType} · ${bName}${bQuarter ? ` · ${bQuarter}` : ""}): ${formatIDR(alloc.allocatedAmount)}`;
            changeSummaries.push(summaryLine);
            appendAuditLog(data, {
              actorUserId: session.id,
              actorUsername: session.username,
              actorRole: session.roles.join(","),
              ipAddress,
              module: "BUDGETING",
              action: "CREATE_BUDGET_ALLOCATION",
              entityType: "BUDGET_ALLOCATION",
              entityId: newUid,
              newValues: {
                uid: newUid,
                costCenterCode: item.costCenterCode,
                fiscalYear: batch.fiscalYear,
                budgetType: alloc.budgetType,
                budgetName: alloc.budgetName,
                implementationQuarter: alloc.implementationQuarter,
                allocatedAmount: alloc.allocatedAmount,
                fileName: batch.fileName,
                submittedBy: uploaderLabel,
              },
              notes: `${actorLabel} mengaktifkan UID ${newUid} (${item.costCenterCode} · ${alloc.budgetType} "${alloc.budgetName}"${bQuarter ? ` · ${bQuarter}` : ""}) dengan Nilai Mata Anggaran ${formatIDR(alloc.allocatedAmount)} dari ${batch.fileName} (diunggah ${uploaderLabel}).`,
            });
          }

          const remaining = alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount;
          const allocUid = getBudgetUid(alloc);
          data.budgetLedgerHistories.unshift({
            id: crypto.randomUUID(),
            budgetAllocationId: alloc.id,
            budgetPlanId: null,
            costCenterCode: item.costCenterCode,
            budgetType: item.budgetType,
            movementType: "ALLOCATE",
            amountDelta: item.allocatedBudget,
            balanceAfter: remaining,
            notes: isAdhocItem
              ? `Aktivasi Anggaran Ad-hoc UID ${allocUid} [${batch.fiscalYear}]`
              : `Aktivasi Anggaran UID ${allocUid} [${bName} · ${bQuarter} ${batch.fiscalYear}] (${batch.fileName})`,
            actorUsername: session.username,
            createdAt: now,
          });

          // Jika baris menyertakan dana Ad-hoc (> 0) dari format lama, tambahkan ke kantong Ad-hoc Cost Center tersebut
          const rowAdhocAmt = Math.max(0, Number(item.adhocAmount ?? 0));
          if (!isAdhocItem && rowAdhocAmt > 0) {
            let adhocAlloc = data.budgetAllocations.find(
              (a) =>
                a.costCenterId === item.costCenterId &&
                a.fiscalYear === batch.fiscalYear &&
                isAdhocAllocation(a),
            );
            if (adhocAlloc) {
              const prevAdhocAmt = adhocAlloc.allocatedAmount;
              adhocAlloc.budgetType = "ADHOC";
              adhocAlloc.budgetName = "Ad-hoc";
              adhocAlloc.implementationQuarter = null;
              adhocAlloc.annualAmount += rowAdhocAmt;
              adhocAlloc.allocatedAmount += rowAdhocAmt;
              adhocAlloc.updatedAt = now;
              const adhocUid = getBudgetUid(adhocAlloc);
              changeSummaries.push(
                `UPDATE Ad-hoc UID ${adhocUid} (${item.costCenterCode}): ${formatIDR(prevAdhocAmt)} → ${formatIDR(adhocAlloc.allocatedAmount)}`,
              );
            } else {
              const newAdhocUid = generateNextBudgetUid(data.budgetAllocations, batch.fiscalYear);
              adhocAlloc = {
                id: crypto.randomUUID(),
                uid: newAdhocUid,
                costCenterId: item.costCenterId,
                fiscalYear: batch.fiscalYear,
                budgetName: "Ad-hoc",
                budgetType: "ADHOC",
                implementationQuarter: null,
                annualAmount: rowAdhocAmt,
                allocatedAmount: rowAdhocAmt,
                realizedAmount: 0,
                heldAmount: 0,
                updatedAt: now,
              };
              data.budgetAllocations.push(adhocAlloc);
              changeSummaries.push(
                `CREATE Ad-hoc UID ${newAdhocUid} (${item.costCenterCode}): ${formatIDR(rowAdhocAmt)}`,
              );
            }
            const adhocRem = computeRemainingBudget(adhocAlloc);
            data.budgetLedgerHistories.unshift({
              id: crypto.randomUUID(),
              budgetAllocationId: adhocAlloc.id,
              budgetPlanId: null,
              costCenterCode: item.costCenterCode,
              budgetType: "ADHOC",
              movementType: "ALLOCATE",
              amountDelta: rowAdhocAmt,
              balanceAfter: adhocRem,
              notes: `Aktivasi Dana Ad-hoc UID ${getBudgetUid(adhocAlloc)} (${item.costCenterCode}) [${batch.fiscalYear}] (${batch.fileName})`,
              actorUsername: session.username,
              createdAt: now,
            });
          }
        }

        batch.status = "APPROVED";
        batch.approvedBy = session.id;
        batch.approvedByName = session.fullName;
        batch.rejectReason = notes || null;
        batch.decidedAt = now;

        if (uploader) {
          queueEmailOutbox(data, {
            to: uploader.email,
            subject: `[E-Procurement Calpadia] Import Anggaran Tahun ${batch.fiscalYear} Disetujui`,
            bodyText: `Import data anggaran tahun ${batch.fiscalYear} (${batch.totalRows} baris, total alokasi ${formatIDR(batch.totalAllocatedAmount)}) telah disetujui dan diaktifkan oleh ${session.fullName}.`,
            actionUrl: "/budgeting",
          });
        }

        const previewList = changeSummaries.slice(0, 4).join("; ");
        const extraMore =
          changeSummaries.length > 4 ? `; +${changeSummaries.length - 4} perubahan lainnya` : "";

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "APPROVE_BUDGET_IMPORT",
          entityType: "BUDGET_IMPORT_BATCH",
          entityId: batch.id,
          newValues: {
            fiscalYear: batch.fiscalYear,
            fileName: batch.fileName,
            submittedBy: uploaderLabel,
            approvedBy: actorLabel,
            totalAllocatedAmount: batch.totalAllocatedAmount,
            changeCount: changeSummaries.length,
            changes: changeSummaries,
          },
          notes: `${actorLabel} menyetujui & mengaktifkan import anggaran ${batch.fiscalYear} (${batch.fileName}, pengaju: ${uploaderLabel}, ${batch.totalRows} baris)${previewList ? ` — ${previewList}${extraMore}` : ""}.`,
        });

        return {
          status: 200 as const,
          body: { ok: true, message: `Data anggaran tahun ${batch.fiscalYear} berhasil disetujui dan diaktifkan.` },
        };
      }

      batch.status = "REJECTED";
      batch.approvedBy = session.id;
      batch.approvedByName = session.fullName;
      batch.rejectReason = notes;
      batch.decidedAt = now;

      if (uploader) {
        queueEmailOutbox(data, {
          to: uploader.email,
          subject: `[E-Procurement Calpadia] Import Anggaran Tahun ${batch.fiscalYear} Ditolak`,
          bodyText: `Import data anggaran tahun ${batch.fiscalYear} ditolak oleh ${session.fullName}. Alasan: ${notes}`,
          actionUrl: "/budgeting",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "APPROVAL",
        action: "REJECT_BUDGET_IMPORT",
        entityType: "BUDGET_IMPORT_BATCH",
        entityId: batch.id,
        newValues: { status: "REJECTED", notes },
        notes: `Menolak import anggaran tahun ${batch.fiscalYear}: ${notes}`,
      });

      return { status: 200 as const, body: { ok: true, message: "Import data anggaran ditolak." } };
    }

    // -------------------------------------------------------------------------
    // 2B. BUDGET_REALLOCATION (Realokasi / Transfer Anggaran · Total Perusahaan Tetap)
    // -------------------------------------------------------------------------
    if (entityType === "BUDGET_REALLOCATION") {
      if (decision === "REVISION") {
        return {
          status: 400 as const,
          body: { ok: false, error: "Approval Realokasi Anggaran hanya mendukung Approve atau Reject." },
        };
      }
      const realloc = (data.budgetReallocations ?? []).find((r) => r.id === id);
      if (!realloc) {
        return { status: 404 as const, body: { ok: false, error: "Pengajuan realokasi anggaran tidak ditemukan." } };
      }
      if (realloc.status !== "PENDING_APPROVAL") {
        return { status: 409 as const, body: { ok: false, error: "Pengajuan realokasi anggaran ini sudah diputuskan." } };
      }

      const isBudgetRealloc = realloc.reallocationType === "BUDGET";
      const reallocLabel = isBudgetRealloc ? "Realokasi Anggaran" : "Realokasi Pagu";
      const submitter = data.users.find((u) => u.id === realloc.submittedBy);

      if (decision === "APPROVED") {
        const targetCcRec = data.costCenters.find((c) => c.id === realloc.targetCostCenterId);
        if (!targetCcRec || targetCcRec.approvalStatus !== "ACTIVE" || !targetCcRec.isActive) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Cost Center tujuan (${realloc.targetCostCenterCode}) berstatus Nonaktif atau tidak ditemukan.`,
            },
          };
        }

        // Re-validasi ketersediaan Sisa Pagu / Tersedia di setiap sumber saat approval
        for (const src of realloc.sources) {
          if (src.sourceAllocationId === "PAGU_UNALLOCATED") {
            const srcCcRec = data.costCenters.find((c) => c.id === src.sourceCostCenterId);
            if (!srcCcRec) {
              return {
                status: 400 as const,
                body: {
                  ok: false,
                  error: `Cost Center sumber (${src.sourceCostCenterCode}) sudah tidak ditemukan.`,
                },
              };
            }
            const remPagu = computeCostCenterAvailablePagu({
              costCenter: srcCcRec,
              allocations: data.budgetAllocations,
              fiscalYear: realloc.fiscalYear,
            });
            if (src.amount > remPagu) {
              return {
                status: 400 as const,
                body: {
                  ok: false,
                  error: `Gagal Approve: Sisa Pagu Cost Center sumber (${src.sourceCostCenterCode}) sekarang hanya ${formatIDR(remPagu)}, kurang dari nominal realokasi ${formatIDR(src.amount)}.`,
                },
              };
            }
            continue;
          }
          const srcAlloc = data.budgetAllocations.find((a) => a.id === src.sourceAllocationId);
          if (!srcAlloc) {
            return {
              status: 400 as const,
              body: {
                ok: false,
                error: `Mata anggaran sumber "${src.sourceBudgetName}" (${src.sourceCostCenterCode}) sudah tidak ditemukan.`,
              },
            };
          }
          const rem = computeRemainingBudget(srcAlloc);
          if (src.amount > rem) {
            return {
              status: 400 as const,
              body: {
                ok: false,
                error: `Gagal Approve: Sisa Tersedia pada mata anggaran sumber "${src.sourceBudgetName}" (${src.sourceCostCenterCode}) sekarang hanya ${formatIDR(rem)}, kurang dari nominal realokasi ${formatIDR(src.amount)}.`,
              },
            };
          }
        }

        // 1) Kurangi alokasi di setiap sumber (REALLOCATE_OUT)
        // Catatan Zero-Sum Pagu: Pagu CC selalu diturunkan dinamis dari total alokasi aktif (cc.paguAmount = 0),
        // sehingga mengurangi srcAlloc.allocatedAmount dan menambah targetAlloc.allocatedAmount otomatis
        // memperbarui Pagu CC sumber (-X), Pagu CC tujuan (+X), dan menjaga Total Pagu Perusahaan 100% tetap.
        let allocatedTransferAmount = 0;
        const sourceAuditTrails: {
          uid: string;
          costCenterCode: string;
          budgetName: string;
          before: number;
          after: number;
          deducted: number;
        }[] = [];

        for (const src of realloc.sources) {
          const srcCcRec = data.costCenters.find((c) => c.id === src.sourceCostCenterId);
          if (src.sourceAllocationId === "PAGU_UNALLOCATED") {
            if (srcCcRec) {
              srcCcRec.paguAmount = Math.max(0, (srcCcRec.paguAmount ?? 0) - src.amount);
              srcCcRec.updatedAt = now;
            }
            const balAfter = srcCcRec
              ? computeCostCenterAvailablePagu({
                  costCenter: srcCcRec,
                  allocations: data.budgetAllocations,
                  fiscalYear: realloc.fiscalYear,
                })
              : 0;
            data.budgetLedgerHistories.unshift({
              id: crypto.randomUUID(),
              budgetAllocationId: `pagu:${src.sourceCostCenterId}`,
              budgetPlanId: null,
              costCenterCode: src.sourceCostCenterCode,
              budgetType: src.sourceBudgetType,
              movementType: "REALLOCATE_OUT",
              amountDelta: -src.amount,
              balanceAfter: balAfter,
              notes: `Realokasi Pagu Keluar [${realloc.reallocationCode}] → ${realloc.targetCostCenterCode}`,
              actorUsername: session.username,
              createdAt: now,
            });
            continue;
          }

          const srcAlloc = data.budgetAllocations.find((a) => a.id === src.sourceAllocationId)!;
          const srcBefore = srcAlloc.allocatedAmount;
          const srcUid = getBudgetUid(srcAlloc);
          srcAlloc.allocatedAmount = Math.max(0, srcAlloc.allocatedAmount - src.amount);
          srcAlloc.annualAmount = Math.max(0, srcAlloc.annualAmount - src.amount);
          srcAlloc.updatedAt = now;
          allocatedTransferAmount += src.amount;
          sourceAuditTrails.push({
            uid: srcUid,
            costCenterCode: src.sourceCostCenterCode,
            budgetName: srcAlloc.budgetName,
            before: srcBefore,
            after: srcAlloc.allocatedAmount,
            deducted: src.amount,
          });
          if (srcCcRec) {
            if ((srcCcRec.paguAmount ?? 0) > 0) {
              srcCcRec.paguAmount = Math.max(0, (srcCcRec.paguAmount ?? 0) - src.amount);
            }
            srcCcRec.updatedAt = now;
          }
          const balanceAfter = computeRemainingBudget(srcAlloc);
          data.budgetLedgerHistories.unshift({
            id: crypto.randomUUID(),
            budgetAllocationId: srcAlloc.id,
            budgetPlanId: null,
            costCenterCode: src.sourceCostCenterCode,
            budgetType: srcAlloc.budgetType,
            movementType: "REALLOCATE_OUT",
            amountDelta: -src.amount,
            balanceAfter,
            notes: `Realokasi Keluar UID ${srcUid} [${realloc.reallocationCode}] (${formatIDR(srcBefore)} → ${formatIDR(srcAlloc.allocatedAmount)}) → ${realloc.targetCostCenterCode} (${realloc.targetBudgetName})`,
            actorUsername: session.username,
            createdAt: now,
          });
        }

        // 2) Tambah alokasi di mata anggaran tujuan (Zero-Sum: Total Pagu 1 Perusahaan tetap 100%)
        let targetAuditUid: string | null = null;
        let targetBeforeAmount = 0;
        let targetAfterAmount = 0;
        let createdNewTargetUid = false;

        if (allocatedTransferAmount > 0) {
          if ((targetCcRec.paguAmount ?? 0) > 0) {
            targetCcRec.paguAmount = (targetCcRec.paguAmount ?? 0) + allocatedTransferAmount;
          }
          targetCcRec.updatedAt = now;

          const targetNorm = realloc.targetBudgetName.trim().toLowerCase();
          const isAdhocTarget = realloc.targetBudgetType === "ADHOC";
          let targetAlloc = realloc.targetAllocationId
            ? data.budgetAllocations.find((a) => a.id === realloc.targetAllocationId)
            : isAdhocTarget || !isBudgetRealloc
              ? data.budgetAllocations.find(
                  (a) =>
                    a.costCenterId === realloc.targetCostCenterId &&
                    a.fiscalYear === realloc.fiscalYear &&
                    isAdhocAllocation(a),
                )
              : data.budgetAllocations.find(
                  (a) =>
                    a.costCenterId === realloc.targetCostCenterId &&
                    a.fiscalYear === realloc.fiscalYear &&
                    !isAdhocAllocation(a) &&
                    a.budgetType === realloc.targetBudgetType &&
                    a.budgetName.trim().toLowerCase() === targetNorm &&
                    (a.implementationQuarter ?? "Q1") === realloc.targetQuarter,
                );
          if (!targetAlloc) {
            const createAsRegular = !isAdhocTarget && (Boolean(realloc.targetAllocationId) || isBudgetRealloc);
            const newTargetUid = generateNextBudgetUid(data.budgetAllocations, realloc.fiscalYear);
            targetAlloc = {
              id: crypto.randomUUID(),
              uid: newTargetUid,
              costCenterId: realloc.targetCostCenterId,
              fiscalYear: realloc.fiscalYear,
              budgetName: createAsRegular ? realloc.targetBudgetName : "Ad-hoc",
              budgetType: createAsRegular ? realloc.targetBudgetType : "ADHOC",
              implementationQuarter: createAsRegular ? realloc.targetQuarter : null,
              annualAmount: allocatedTransferAmount,
              allocatedAmount: allocatedTransferAmount,
              realizedAmount: 0,
              heldAmount: 0,
              updatedAt: now,
            };
            data.budgetAllocations.push(targetAlloc);
            createdNewTargetUid = true;
            targetBeforeAmount = 0;
            targetAfterAmount = allocatedTransferAmount;
          } else {
            targetBeforeAmount = targetAlloc.allocatedAmount;
            targetAlloc.annualAmount += allocatedTransferAmount;
            targetAlloc.allocatedAmount += allocatedTransferAmount;
            targetAlloc.updatedAt = now;
            targetAfterAmount = targetAlloc.allocatedAmount;
          }
          targetAuditUid = getBudgetUid(targetAlloc);

          const targetBalanceAfter = computeRemainingBudget(targetAlloc);
          data.budgetLedgerHistories.unshift({
            id: crypto.randomUUID(),
            budgetAllocationId: targetAlloc.id,
            budgetPlanId: null,
            costCenterCode: realloc.targetCostCenterCode,
            budgetType: targetAlloc.budgetType,
            movementType: "REALLOCATE_IN",
            amountDelta: allocatedTransferAmount,
            balanceAfter: targetBalanceAfter,
            notes: `Realokasi Masuk ke UID ${targetAuditUid} [${realloc.reallocationCode}] (${formatIDR(targetBeforeAmount)} → ${formatIDR(targetAfterAmount)}) dari ${sourceAuditTrails.map((s) => `UID ${s.uid} (-${formatIDR(s.deducted)})`).join(", ")}`,
            actorUsername: session.username,
            createdAt: now,
          });
        } else {
          targetCcRec.paguAmount = (targetCcRec.paguAmount ?? 0) + realloc.totalAmount;
          targetCcRec.updatedAt = now;
          const targetPaguAfter = computeCostCenterAvailablePagu({
            costCenter: targetCcRec,
            allocations: data.budgetAllocations,
            fiscalYear: realloc.fiscalYear,
          });
          data.budgetLedgerHistories.unshift({
            id: crypto.randomUUID(),
            budgetAllocationId: `pagu:${realloc.targetCostCenterId}`,
            budgetPlanId: null,
            costCenterCode: realloc.targetCostCenterCode,
            budgetType: realloc.targetBudgetType,
            movementType: "REALLOCATE_IN",
            amountDelta: realloc.totalAmount,
            balanceAfter: targetPaguAfter,
            notes: `Realokasi Pagu Masuk [${realloc.reallocationCode}] dari ${realloc.sources.length} sumber (Total Perusahaan tetap)`,
            actorUsername: session.username,
            createdAt: now,
          });
        }

        realloc.status = "APPROVED";
        realloc.decidedBy = session.id;
        realloc.decidedByName = session.fullName;
        realloc.decisionNotes = notes || "Disetujui Finance Head";
        realloc.decidedAt = now;

        if (submitter) {
          queueEmailOutbox(data, {
            to: submitter.email,
            subject: `[E-Procurement Calpadia] ${reallocLabel} ${realloc.reallocationCode} Disetujui`,
            bodyText: `${reallocLabel} ${realloc.reallocationCode} sebesar ${formatIDR(realloc.totalAmount)} ke ${realloc.targetCostCenterCode} (${realloc.targetBudgetName}${targetAuditUid ? ` · UID ${targetAuditUid}` : ""}) telah disetujui oleh ${session.fullName}. Pagu masing-masing unit telah diperbarui dan Total Anggaran Perusahaan tetap.`,
            actionUrl: "/budgeting",
          });
        }

        const actorLabel = `${session.fullName} (@${session.username})`;
        const submitterLabel = realloc.submittedByName || submitter?.fullName || "Tim Finance";
        const srcText = sourceAuditTrails
          .map(
            (s) =>
              `UID ${s.uid} (${s.costCenterCode} · ${s.budgetName}: ${formatIDR(s.before)} → ${formatIDR(s.after)}, -${formatIDR(s.deducted)})`,
          )
          .join(" + ");
        const tgtText = targetAuditUid
          ? `UID ${targetAuditUid} (${realloc.targetCostCenterCode} · ${realloc.targetBudgetName}${createdNewTargetUid ? " [Baru]" : ""}: ${formatIDR(targetBeforeAmount)} → ${formatIDR(targetAfterAmount)}, +${formatIDR(allocatedTransferAmount)})`
          : `${realloc.targetCostCenterCode} (${realloc.targetBudgetName}, +${formatIDR(realloc.totalAmount)})`;

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "APPROVE_BUDGET_REALLOCATION",
          entityType: "BUDGET_REALLOCATION",
          entityId: targetAuditUid ?? realloc.id,
          oldValues: {
            sources: sourceAuditTrails.map((s) => ({
              uid: s.uid,
              costCenterCode: s.costCenterCode,
              allocatedAmount: s.before,
            })),
            target: {
              uid: targetAuditUid,
              costCenterCode: realloc.targetCostCenterCode,
              allocatedAmount: targetBeforeAmount,
            },
          },
          newValues: {
            reallocationCode: realloc.reallocationCode,
            submittedBy: submitterLabel,
            approvedBy: actorLabel,
            totalAmount: realloc.totalAmount,
            sources: sourceAuditTrails.map((s) => ({
              uid: s.uid,
              costCenterCode: s.costCenterCode,
              allocatedAmount: s.after,
              deducted: s.deducted,
            })),
            target: {
              uid: targetAuditUid,
              costCenterCode: realloc.targetCostCenterCode,
              budgetName: realloc.targetBudgetName,
              allocatedAmount: targetAfterAmount,
              createdNew: createdNewTargetUid,
            },
          },
          notes: `${actorLabel} menyetujui ${reallocLabel} ${realloc.reallocationCode} (pengaju: ${submitterLabel}): transfer ${srcText} → ${tgtText}. Total Pagu Perusahaan tetap.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: `${reallocLabel} ${realloc.reallocationCode} (${formatIDR(realloc.totalAmount)}) berhasil disetujui. Pagu unit diperbarui & Total Anggaran Perusahaan tetap.`,
          },
        };
      }

      realloc.status = "REJECTED";
      realloc.decidedBy = session.id;
      realloc.decidedByName = session.fullName;
      realloc.decisionNotes = notes;
      realloc.decidedAt = now;

      if (submitter) {
        queueEmailOutbox(data, {
          to: submitter.email,
          subject: `[E-Procurement Calpadia] ${reallocLabel} ${realloc.reallocationCode} Ditolak`,
          bodyText: `Pengajuan ${reallocLabel.toLowerCase()} ${realloc.reallocationCode} ditolak oleh ${session.fullName}. Alasan: ${notes}`,
          actionUrl: "/budgeting",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "APPROVAL",
        action: "REJECT_BUDGET_REALLOCATION",
        entityType: "BUDGET_REALLOCATION",
        entityId: realloc.id,
        newValues: { status: "REJECTED", notes },
        notes: `Menolak ${reallocLabel.toLowerCase()} ${realloc.reallocationCode}: ${notes}`,
      });

      return { status: 200 as const, body: { ok: true, message: `${reallocLabel} ${realloc.reallocationCode} ditolak.` } };
    }

    // Helper pelepasan Budget Hold (Reguler + semua kantong Ad-hoc) jika PR ditolak permanen
    const releaseBudgetHoldForPr = (prId: string, reason: string) => {
      const prRef = data.purchaseRequisitions.find((p) => p.id === prId);
      if (!prRef) return;
      const plan = data.budgetPlans.find((p) => p.id === prRef.budgetPlanId);
      if (!plan || plan.status === "RELEASED" || plan.status === "CANCELLED") return;

      releaseBudgetHold({
        data,
        plan,
        movementType: "RELEASE_REJECT",
        nextStatus: "RELEASED",
        reasonNote: `Pelepasan Budget Hold karena PR ${prRef.prNumber} ditolak: ${reason}`,
        actorUsername: session.username,
        now,
      });
    };

    // -------------------------------------------------------------------------
    // 3. PR_INTERNAL (Approval Internal Rancangan PR sebelum Review Tim E-Proc)
    // -------------------------------------------------------------------------
    if (entityType === "PR_INTERNAL") {
      const pr = data.purchaseRequisitions.find((p) => p.id === id);
      if (!pr) {
        return { status: 404 as const, body: { ok: false, error: "Dokumen PR tidak ditemukan." } };
      }
      if (pr.status !== "WAIT_INTERNAL_APPR") {
        return {
          status: 409 as const,
          body: { ok: false, error: `PR tidak sedang menunggu Approval Internal (status saat ini: ${pr.status}).` },
        };
      }

      const requestor = data.users.find((u) => u.id === pr.createdBy);

      if (decision === "APPROVED") {
        pr.internalApprovedBy = session.id;
        pr.internalApprovedByName = session.fullName;
        pr.internalApprovedAt = now;
        pr.internalNotes = notes || "Disetujui pada Approval Internal";
        pr.status = "WAIT_EPROC_REV";
        pr.updatedAt = now;

        const eprocUsers = data.users.filter(
          (u) => u.status === "ACTIVE" && u.roles.includes("EPROC_TEAM"),
        );
        for (const ep of eprocUsers) {
          queueEmailOutbox(data, {
            to: ep.email,
            subject: `[E-Procurement Calpadia] Review Paket UR & PR ${pr.prNumber}`,
            bodyText: `PR ${pr.prNumber} (${pr.title}) senilai ${formatIDR(pr.estimatedAmount)} telah lulus Approval Internal oleh ${session.fullName} dan siap direview Tim E-Proc untuk penentuan metode Terbuka/Tertutup.`,
            actionUrl: "/pr",
          });
        }

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "APPROVE_PR_INTERNAL",
          entityType: "PURCHASE_REQUISITION",
          entityId: pr.id,
          newValues: { status: "WAIT_EPROC_REV", internalApprovedBy: session.id },
          notes: `Menyetujui Approval Internal PR ${pr.prNumber}; diteruskan ke Review Tim E-Proc.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: `Approval Internal PR ${pr.prNumber} disetujui. Dokumen diteruskan ke Review Tim E-Proc.`,
          },
        };
      }

      if (decision === "REVISION") {
        pr.status = "NEED_REVISION";
        pr.internalNotes = notes;
        pr.lastRevisionNote = notes;
        pr.lastRevisionByName = `${session.fullName} (Approval Internal)`;
        pr.updatedAt = now;

        if (requestor) {
          queueEmailOutbox(data, {
            to: requestor.email,
            subject: `[E-Procurement Calpadia] Revisi PR ${pr.prNumber} dari Approval Internal`,
            bodyText: `PR ${pr.prNumber} (${pr.title}) dikembalikan untuk revisi oleh ${session.fullName}. Catatan: ${notes}`,
            actionUrl: "/pr",
          });
        }

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "REVISION_PR_INTERNAL",
          entityType: "PURCHASE_REQUISITION",
          entityId: pr.id,
          newValues: { status: "NEED_REVISION", notes },
          notes: `Meminta revisi Approval Internal PR ${pr.prNumber}: ${notes}`,
        });

        return {
          status: 200 as const,
          body: { ok: true, message: `PR ${pr.prNumber} dikembalikan ke Requestor untuk revisi.` },
        };
      }

      // REJECTED -> lepas Budget Hold
      pr.status = "REJECTED";
      pr.internalNotes = notes;
      pr.updatedAt = now;
      releaseBudgetHoldForPr(pr.id, notes);

      if (requestor) {
        queueEmailOutbox(data, {
          to: requestor.email,
          subject: `[E-Procurement Calpadia] PR ${pr.prNumber} Ditolak & Budget Hold Dilepas`,
          bodyText: `PR ${pr.prNumber} (${pr.title}) ditolak permanen oleh ${session.fullName}. Dana Budget Hold telah dilepas kembali ke Sisa Anggaran. Alasan: ${notes}`,
          actionUrl: "/pr",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "APPROVAL",
        action: "REJECT_PR_INTERNAL",
        entityType: "PURCHASE_REQUISITION",
        entityId: pr.id,
        newValues: { status: "REJECTED", notes },
        notes: `Menolak PR ${pr.prNumber} pada tahap Approval Internal dan melepas Budget Hold.`,
      });

      return {
        status: 200 as const,
        body: { ok: true, message: `PR ${pr.prNumber} ditolak dan dana Budget Hold dikembalikan ke Sisa Anggaran.` },
      };
    }

    // -------------------------------------------------------------------------
    // 4. PR_MATRIX (Dynamic Approval Matrix setelah Review Tim E-Proc)
    // -------------------------------------------------------------------------
    if (entityType === "PR_MATRIX") {
      const pr = data.purchaseRequisitions.find((p) => p.id === id);
      if (!pr) {
        return { status: 404 as const, body: { ok: false, error: "Dokumen PR tidak ditemukan." } };
      }
      if (pr.status !== "WAIT_MATRIX_APPR") {
        return {
          status: 409 as const,
          body: { ok: false, error: `PR tidak sedang menunggu Approval Matrix (status saat ini: ${pr.status}).` },
        };
      }

      const currentStep = pr.approvalSteps.find((s) => s.decision === "PENDING");
      if (!currentStep) {
        return { status: 409 as const, body: { ok: false, error: "Tidak ada jenjang matrix aktif untuk PR ini." } };
      }

      if (!session.roles.includes("SUPER_ADMIN")) {
        if (pr.internalApprovedBy && pr.internalApprovedBy === session.id) {
          return {
            status: 403 as const,
            body: {
              ok: false,
              error: `Anda sudah menyetujui tahap Approval Internal PR ini. Persetujuan lanjutan memerlukan Approver level ${currentStep.requiredJobLevel}.`,
            },
          };
        }
        const actorUser = data.users.find((u) => u.id === session.id);
        if (
          actorUser &&
          actorUser.jobLevel.toUpperCase() !== currentStep.requiredJobLevel.toUpperCase()
        ) {
          return {
            status: 403 as const,
            body: {
              ok: false,
              error: `Tahap Approval Matrix Level ${currentStep.levelOrder} memerlukan Approver level ${currentStep.requiredJobLevel} (${currentStep.approverName ?? currentStep.requiredJobLevel}).`,
            },
          };
        }
      }

      const requestor = data.users.find((u) => u.id === pr.createdBy);

      if (decision === "REVISION") {
        currentStep.decision = "REVISION";
        currentStep.approverUserId = session.id;
        currentStep.approverName = session.fullName;
        currentStep.notes = notes;
        currentStep.decidedAt = now;

        pr.status = "NEED_REVISION";
        pr.lastRevisionNote = notes;
        pr.lastRevisionByName = `${session.fullName} (Matrix Level ${currentStep.levelOrder})`;
        pr.updatedAt = now;

        if (requestor) {
          queueEmailOutbox(data, {
            to: requestor.email,
            subject: `[E-Procurement Calpadia] Revisi Matrix PR ${pr.prNumber}`,
            bodyText: `Approver Matrix Level ${currentStep.levelOrder} (${session.fullName}) meminta revisi PR ${pr.prNumber}. Catatan: ${notes}`,
            actionUrl: "/pr",
          });
        }

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "REVISION_PR_MATRIX",
          entityType: "PURCHASE_REQUISITION",
          entityId: pr.id,
          newValues: { levelOrder: currentStep.levelOrder, status: "NEED_REVISION", notes },
          notes: `Meminta revisi PR ${pr.prNumber} pada Matrix Level ${currentStep.levelOrder}: ${notes}`,
        });

        return {
          status: 200 as const,
          body: { ok: true, message: `PR ${pr.prNumber} dikembalikan ke Requestor untuk revisi.` },
        };
      }

      if (decision === "REJECTED") {
        currentStep.decision = "REJECTED";
        currentStep.approverUserId = session.id;
        currentStep.approverName = session.fullName;
        currentStep.notes = notes;
        currentStep.decidedAt = now;

        pr.status = "REJECTED";
        pr.updatedAt = now;
        releaseBudgetHoldForPr(pr.id, notes);

        if (requestor) {
          queueEmailOutbox(data, {
            to: requestor.email,
            subject: `[E-Procurement Calpadia] PR ${pr.prNumber} Ditolak di Approval Matrix`,
            bodyText: `PR ${pr.prNumber} ditolak pada Matrix Level ${currentStep.levelOrder} oleh ${session.fullName}. Budget Hold dilepas kembali ke Sisa Anggaran. Alasan: ${notes}`,
            actionUrl: "/pr",
          });
        }

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "REJECT_PR_MATRIX",
          entityType: "PURCHASE_REQUISITION",
          entityId: pr.id,
          newValues: { levelOrder: currentStep.levelOrder, status: "REJECTED", notes },
          notes: `Menolak PR ${pr.prNumber} pada Matrix Level ${currentStep.levelOrder} dan melepas Budget Hold.`,
        });

        return {
          status: 200 as const,
          body: { ok: true, message: `PR ${pr.prNumber} ditolak dan Budget Hold dilepas kembali ke Sisa Anggaran.` },
        };
      }

      // APPROVED pada currentStep
      currentStep.decision = "APPROVED";
      currentStep.approverUserId = session.id;
      currentStep.approverName = session.fullName;
      currentStep.notes = notes || `Disetujui Matrix Level ${currentStep.levelOrder}`;
      currentStep.decidedAt = now;
      pr.updatedAt = now;

      const remainingPending = pr.approvalSteps.filter((s) => s.decision === "PENDING");
      if (remainingPending.length > 0) {
        const nextLvl = remainingPending[0];
        const approvers = data.users.filter(
          (u) => u.status === "ACTIVE" && u.roles.includes("APPROVER"),
        );
        for (const appr of approvers) {
          queueEmailOutbox(data, {
            to: appr.email,
            subject: `[E-Procurement Calpadia] Approval Matrix Level ${nextLvl.levelOrder} PR ${pr.prNumber}`,
            bodyText: `PR ${pr.prNumber} (${pr.title}) telah disetujui Level ${currentStep.levelOrder} oleh ${session.fullName} dan memerlukan persetujuan Level ${nextLvl.levelOrder} (${nextLvl.requiredJobLevel}).`,
            actionUrl: "/approvals",
          });
        }

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "APPROVE_PR_MATRIX_STEP",
          entityType: "PURCHASE_REQUISITION",
          entityId: pr.id,
          newValues: { approvedLevel: currentStep.levelOrder, nextLevel: nextLvl.levelOrder },
          notes: `Menyetujui PR ${pr.prNumber} Matrix Level ${currentStep.levelOrder}; lanjut ke Level ${nextLvl.levelOrder}.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: `Matrix Level ${currentStep.levelOrder} disetujui. Dilanjutkan ke Level ${nextLvl.levelOrder} (${nextLvl.requiredJobLevel}).`,
          },
        };
      }

      // Approver terakhir -> validasi anggaran real-time & settlement hold mengikuti nominal final PR
      const plan = data.budgetPlans.find((p) => p.id === pr.budgetPlanId);
      if (!plan) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Data rencana belanja tidak ditemukan saat validasi final PR." },
        };
      }

      const settled = settleBudgetHoldOnPrApproved({
        data,
        plan,
        pr,
        actorUsername: session.username,
        now,
      });

      if (!settled.ok) {
        if (settled.insufficientBudget) {
          currentStep.decision = "REVISION";
          pr.status = "NEED_REVISION";
          pr.lastRevisionNote = settled.error;
          pr.lastRevisionByName = "Sistem";
          if (requestor) {
            queueEmailOutbox(data, {
              to: requestor.email,
              subject: `[E-Procurement Calpadia] Revisi PR ${pr.prNumber} (Sisa Anggaran Tidak Mencukupi)`,
              bodyText: `Approval akhir PR ${pr.prNumber} (${pr.title}) diblokir karena sisa anggaran tidak mencukupi. PR dikembalikan ke status Perlu Revisi.`,
              actionUrl: "/pr",
            });
          }
        }
        return {
          status: settled.status,
          body: { ok: false, error: settled.error },
        };
      }

      pr.status = "APPROVED";
      pr.approvedAt = now;

      const surplusInfo =
        settled.releasedSurplus > 0
          ? ` Selisih hold sebesar ${formatIDR(settled.releasedSurplus)} otomatis dikembalikan ke Sisa Anggaran.`
          : "";

      const isOpenProcurement = pr.procurementMethod === "OPEN";
      const notifyTargets = data.users.filter(
        (u) =>
          u.status === "ACTIVE" &&
          (u.id === pr.createdBy || u.roles.includes("EPROC_TEAM")),
      );
      for (const target of notifyTargets) {
        const isTargetEproc = target.roles.includes("EPROC_TEAM") || target.roles.includes("SUPER_ADMIN");
        const nextStepText = isOpenProcurement
          ? " Tahap selanjutnya: Seleksi Vendor di Modul Pengadaan."
          : isTargetEproc
            ? " PR siap ditugaskan penyusunan HPS."
            : "";
        queueEmailOutbox(data, {
          to: target.email,
          subject: `[E-Procurement Calpadia] PR ${pr.prNumber} Disetujui Final`,
          bodyText: `PR ${pr.prNumber} (${pr.title}, ${formatIDR(pr.estimatedAmount)}) telah disetujui penuh hingga jenjang terakhir oleh ${session.fullName}. Status Budget Hold diperbarui ke PR Disetujui (${formatIDR(settled.finalPrAmount)}).${surplusInfo}${nextStepText}`,
          actionUrl: isTargetEproc
            ? isOpenProcurement
              ? "/procurement"
              : "/hps"
            : "/pr",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "APPROVAL",
        action: "APPROVE_PR_FINAL",
        entityType: "PURCHASE_REQUISITION",
        entityId: pr.id,
        newValues: {
          status: "APPROVED",
          budgetPlanStatus: "PR_APPROVED",
          realizedAmount: settled.finalPrAmount,
          releasedSurplus: settled.releasedSurplus,
        },
        notes: `Menyetujui final PR ${pr.prNumber} (Matrix Level ${currentStep.levelOrder}) — realisasi ${formatIDR(settled.finalPrAmount)}${settled.releasedSurplus > 0 ? `, selisih hold ${formatIDR(settled.releasedSurplus)} dilepas kembali` : ""}.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `PR ${pr.prNumber} disetujui final! Budget Hold : PR Disetujui diperbarui ke ${formatIDR(settled.finalPrAmount)}.${surplusInfo}`,
        },
      };
    }

    // -------------------------------------------------------------------------
    // 5. HPS (Fixed Matrix Approval -> Stamp, Permanent Lock & Template HPS)
    // -------------------------------------------------------------------------
    if (decision === "REVISION") {
      return {
        status: 400 as const,
        body: { ok: false, error: "Approval HPS menggunakan keputusan Approve atau Reject (Reject mengembalikan ke QS & reset ke Level 1)." },
      };
    }

    const hps = data.hpsDocuments.find((h) => h.id === id);
    if (!hps) {
      return { status: 404 as const, body: { ok: false, error: "Dokumen HPS tidak ditemukan." } };
    }
    if (hps.isPermanentlyLocked || hps.status !== "WAIT_APPROVAL") {
      return {
        status: 409 as const,
        body: { ok: false, error: `HPS tidak dalam status menunggu approval (status: ${hps.status}).` },
      };
    }

    const currentHpsStep = hps.approvalSteps.find((s) => s.decision === "PENDING");
    if (!currentHpsStep) {
      return { status: 409 as const, body: { ok: false, error: "Jenjang approval HPS aktif tidak ditemukan." } };
    }

    if (!session.roles.includes("SUPER_ADMIN")) {
      const alreadyApprovedEarlier = hps.approvalSteps.some(
        (s) => s.decision === "APPROVED" && s.decidedBy === session.id,
      );
      if (alreadyApprovedEarlier) {
        return {
          status: 403 as const,
          body: {
            ok: false,
            error: `Anda sudah menyetujui jenjang sebelumnya pada HPS ini. Jenjang Level ${currentHpsStep.levelOrder} memerlukan Approver level ${currentHpsStep.requiredJobLevel}.`,
          },
        };
      }
      const actorUser = data.users.find((u) => u.id === session.id);
      if (
        actorUser &&
        actorUser.jobLevel.toUpperCase() !== currentHpsStep.requiredJobLevel.toUpperCase()
      ) {
        return {
          status: 403 as const,
          body: {
            ok: false,
            error: `Approval HPS Level ${currentHpsStep.levelOrder} memerlukan Approver level ${currentHpsStep.requiredJobLevel}.`,
          },
        };
      }
    }

    const pr = data.purchaseRequisitions.find((p) => p.id === hps.prId);
    const qsUser = data.users.find((u) => u.id === hps.assignedQsUserId);

    if (decision === "REJECTED") {
      currentHpsStep.decision = "REJECTED";
      currentHpsStep.decidedBy = session.id;
      currentHpsStep.decidedByName = session.fullName;
      currentHpsStep.notes = notes;
      currentHpsStep.decidedAt = now;

      hps.status = "REVISION";
      hps.lastRejectNotes = notes;
      hps.lastRejectedByName = `${session.fullName} (Level ${currentHpsStep.levelOrder})`;
      hps.updatedAt = now;

      if (hps.versions[0]) {
        hps.versions[0].rejectNotes = notes;
        hps.versions[0].rejectedByName = session.fullName;
      }

      if (qsUser) {
        queueEmailOutbox(data, {
          to: qsUser.email,
          subject: `[E-Procurement Calpadia] HPS ${pr?.prNumber ?? ""} Ditolak (Revisi & Reset Level 1)`,
          bodyText: `HPS v${hps.currentVersion} untuk PR ${pr?.prNumber ?? "-"} ditolak pada Level ${currentHpsStep.levelOrder} oleh ${session.fullName}. Silakan revisi; saat diajukan ulang, approval dimulai lagi dari Level 1. Alasan: ${notes}`,
          actionUrl: "/hps",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "APPROVAL",
        action: "REJECT_HPS",
        entityType: "HPS_DOCUMENT",
        entityId: hps.id,
        newValues: { levelOrder: currentHpsStep.levelOrder, status: "REVISION", notes },
        notes: `Menolak HPS v${hps.currentVersion} (${pr?.prNumber ?? "-"}) pada Level ${currentHpsStep.levelOrder}: ${notes}`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `HPS ditolak dan dikembalikan ke QS untuk revisi (approval berikutnya dimulai ulang dari Level 1).`,
        },
      };
    }

    // APPROVED pada currentHpsStep
    currentHpsStep.decision = "APPROVED";
    currentHpsStep.decidedBy = session.id;
    currentHpsStep.decidedByName = session.fullName;
    currentHpsStep.notes = notes || `Disetujui Level ${currentHpsStep.levelOrder}`;
    currentHpsStep.decidedAt = now;
    hps.updatedAt = now;

    const remainingHpsSteps = hps.approvalSteps.filter((s) => s.decision === "PENDING");
    if (remainingHpsSteps.length > 0) {
      const nextStep = remainingHpsSteps[0];
      const matchedApprovers = data.users.filter(
        (u) =>
          u.status === "ACTIVE" &&
          u.roles.includes("APPROVER") &&
          u.jobLevel.toUpperCase() === nextStep.requiredJobLevel.toUpperCase(),
      );
      const approvers =
        matchedApprovers.length > 0
          ? matchedApprovers
          : data.users.filter(
              (u) => u.status === "ACTIVE" && u.roles.includes("APPROVER"),
            );
      for (const appr of approvers) {
        queueEmailOutbox(data, {
          to: appr.email,
          subject: `[E-Procurement Calpadia] Approval HPS Level ${nextStep.levelOrder} (${pr?.prNumber ?? ""})`,
          bodyText: `HPS v${hps.currentVersion} untuk PR ${pr?.prNumber ?? "-"} (${formatIDR(hps.totalHpsAmount)}) telah disetujui Level ${currentHpsStep.levelOrder} oleh ${session.fullName} dan menunggu Approval Level ${nextStep.levelOrder} (${nextStep.requiredJobLevel}).`,
          actionUrl: "/approvals",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "APPROVAL",
        action: "APPROVE_HPS_STEP",
        entityType: "HPS_DOCUMENT",
        entityId: hps.id,
        newValues: { approvedLevel: currentHpsStep.levelOrder, nextLevel: nextStep.levelOrder },
        notes: `Menyetujui HPS (${pr?.prNumber ?? "-"}) Level ${currentHpsStep.levelOrder}; lanjut ke Level ${nextStep.levelOrder}.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Approval HPS Level ${currentHpsStep.levelOrder} disetujui. Dilanjutkan ke Level ${nextStep.levelOrder} (${nextStep.requiredJobLevel}).`,
        },
      };
    }

    // Approval final HPS -> generate nomor HPS, bubuhkan System-Generated Approval Stamp, kunci permanen, & simpan Template HPS tanpa harga!
    const year = new Date().getFullYear();
    const lockedCount = data.hpsDocuments.filter((h) => h.hpsNumber !== null).length + 1;
    const hpsNumber = `HPS-${year}-${String(lockedCount).padStart(4, "0")}`;

    hps.hpsNumber = hpsNumber;
    hps.stampApproverName = session.fullName;
    hps.stampApprovedAt = now;
    hps.status = "APPROVED_LOCKED";
    hps.isPermanentlyLocked = true;

    const template = buildHpsTemplateWithoutPrices({
      sourceHpsId: hps.id,
      sourceHpsNumber: hpsNumber,
      templateName: `Template ${hpsNumber} - ${pr?.title ?? "Pengadaan"}`,
      items: hps.items,
    });
    data.hpsTemplates.unshift(template);

    const notifyTargets = data.users.filter(
      (u) =>
        u.status === "ACTIVE" &&
        (u.id === hps.assignedQsUserId ||
          u.id === pr?.createdBy ||
          u.roles.includes("EPROC_TEAM")),
    );
    for (const target of notifyTargets) {
      queueEmailOutbox(data, {
        to: target.email,
        subject: `[E-Procurement Calpadia] HPS ${hpsNumber} Disetujui dan Terkunci Permanen`,
        bodyText: `HPS ${hpsNumber} untuk PR ${pr?.prNumber ?? "-"} (${pr?.title ?? "-"}) senilai ${formatIDR(hps.totalHpsAmount)} telah disetujui final oleh ${session.fullName} pada ${now}. Dokumen kini berstatus Disetujui - Terkunci (permanen read-only) dan tersimpan sebagai Template HPS tanpa harga.`,
        actionUrl: "/hps",
      });
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "APPROVAL",
      action: "LOCK_HPS",
      entityType: "HPS_DOCUMENT",
      entityId: hps.id,
      newValues: {
        hpsNumber,
        totalHpsAmount: hps.totalHpsAmount,
        stampApproverName: session.fullName,
        stampApprovedAt: now,
        isPermanentlyLocked: true,
        templateId: template.id,
      },
      notes: `Menyetujui final & mengunci permanen HPS ${hpsNumber} (${formatIDR(hps.totalHpsAmount)}) dengan stamp sistem serta membuat Template HPS tanpa harga.`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: `HPS ${hpsNumber} disetujui final, dibubuhi Approval Stamp sistem, dikunci permanen, dan otomatis tersimpan ke Template HPS (tanpa harga).`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
