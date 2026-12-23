import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  applyCostCenterEditCascade,
  buildCostCenterPath,
  computeCostCenterAvailablePagu,
  computeRemainingBudget,
  hasActiveBudgetHoldInSubtree,
  validateBudgetItemsAgainstPagu,
} from "@/lib/domain/budgeting-rules";
import { buildHpsTemplateWithoutPrices } from "@/lib/domain/pr-hps-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore, queueEmailOutbox } from "@/lib/store";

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

            // Jika Unit menyertakan Anggaran Ad-hoc opsional, langsung aktifkan kantong Ad-hoc Unit
            if (cc.levelType === "UNIT" && (cc.adhocAmount ?? 0) > 0) {
              const adhocAmt = cc.adhocAmount!;
              const existingAdhoc = data.budgetAllocations.find(
                (a) =>
                  a.costCenterId === cc.id &&
                  a.fiscalYear === currentFiscalYear &&
                  a.budgetType === "ADHOC",
              );
              if (!existingAdhoc) {
                const adhocAlloc = {
                  id: crypto.randomUUID(),
                  costCenterId: cc.id,
                  fiscalYear: currentFiscalYear,
                  budgetName: "",
                  budgetType: "ADHOC" as const,
                  implementationQuarter: null,
                  annualAmount: adhocAmt,
                  allocatedAmount: adhocAmt,
                  realizedAmount: 0,
                  heldAmount: 0,
                  updatedAt: now,
                };
                data.budgetAllocations.push(adhocAlloc);
                data.budgetLedgerHistories.unshift({
                  id: crypto.randomUUID(),
                  budgetAllocationId: adhocAlloc.id,
                  budgetPlanId: null,
                  costCenterCode: cc.code,
                  budgetType: "ADHOC",
                  movementType: "ALLOCATE",
                  amountDelta: adhocAmt,
                  balanceAfter: adhocAmt,
                  notes: `Aktivasi Anggaran Ad-hoc Unit [${currentFiscalYear}] dari batch ${batch.batchCode}`,
                  actorUsername: session.username,
                  createdAt: now,
                });
              }
            }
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
        // Simpan per pos anggaran: (costCenterId, fiscalYear, budgetName, budgetType, implementationQuarter)
        // sehingga 1 Sub sub-unit dapat memiliki banyak Nama Anggaran & Kuartal Implementasi
        const matchAlloc = (
          a: (typeof data.budgetAllocations)[number],
          item: (typeof batch.items)[number],
        ) => {
          if (item.budgetType === "ADHOC") {
            return (
              a.costCenterId === item.costCenterId &&
              a.fiscalYear === batch.fiscalYear &&
              a.budgetType === "ADHOC"
            );
          }
          const bName = (item.budgetName ?? item.itemName ?? `Anggaran ${item.budgetType}`).toLowerCase();
          const bQuarter = item.implementationQuarter ?? "Q1";
          return (
            a.costCenterId === item.costCenterId &&
            a.fiscalYear === batch.fiscalYear &&
            a.budgetType === item.budgetType &&
            a.budgetName.toLowerCase() === bName &&
            a.implementationQuarter === bQuarter
          );
        };

        // Re-validasi HARD BLOCK terhadap Pagu Cost Center untuk pos reguler (non-Adhoc)
        const nonAdhocItems = batch.items.filter((it) => it.budgetType !== "ADHOC");
        if (nonAdhocItems.length > 0) {
          const paguViolations = validateBudgetItemsAgainstPagu({
            fiscalYear: batch.fiscalYear,
            costCenters: data.costCenters,
            existingAllocations: data.budgetAllocations,
            incomingItems: nonAdhocItems,
          });
          if (paguViolations.length > 0) {
            const first = paguViolations[0];
            return {
              status: 400 as const,
              body: {
                ok: false,
                error: `HARD BLOCK Approve: Total anggaran ${first.costCenterCode} (${formatIDR(first.projectedTotal)}) melebihi Pagu Anggaran Cost Center (${formatIDR(first.paguAmount)}).`,
              },
            };
          }
        }

        for (const item of batch.items) {
          if (item.budgetType === "ADHOC") {
            const unitCcRec = data.costCenters.find((c) => c.id === item.costCenterId);
            const unitRegRem = unitCcRec
              ? computeCostCenterAvailablePagu({
                  costCenter: unitCcRec,
                  allocations: data.budgetAllocations,
                  fiscalYear: batch.fiscalYear,
                  excludeAdhoc: true,
                })
              : 0;
            if (item.allocatedBudget > unitRegRem) {
              return {
                status: 400 as const,
                body: {
                  ok: false,
                  error: `Gagal Approve Ad-hoc: Sisa Pagu Sendiri Unit ${item.costCenterCode} sekarang hanya ${formatIDR(unitRegRem)}, kurang dari nominal Ad-hoc ${formatIDR(item.allocatedBudget)}.`,
                },
              };
            }
            continue;
          }
          const existingAlloc = data.budgetAllocations.find((a) => matchAlloc(a, item));
          if (
            existingAlloc &&
            item.allocatedBudget < existingAlloc.realizedAmount + existingAlloc.heldAmount
          ) {
            return {
              status: 400 as const,
              body: {
                ok: false,
                error: `Alokasi baru untuk ${item.costCenterCode} - ${item.budgetName ?? item.itemName} lebih kecil dari dana yang sudah terpakai/di-hold.`,
              },
            };
          }
        }

        for (const item of batch.items) {
          const isAdhocItem = item.budgetType === "ADHOC";

          // Jika Ad-hoc Unit: potong dari Sisa Pagu Sendiri Unit (Zero-Sum, Total Pagu Unit tetap)
          if (isAdhocItem) {
            const unitRegularAllocs = data.budgetAllocations
              .filter(
                (a) =>
                  a.costCenterId === item.costCenterId &&
                  a.fiscalYear === batch.fiscalYear &&
                  a.budgetType !== "ADHOC",
              )
              .map((a) => ({ alloc: a, rem: computeRemainingBudget(a) }))
              .filter((x) => x.rem > 0)
              .sort((a, b) => b.rem - a.rem);

            let remainingToCarve = item.allocatedBudget;
            for (const { alloc: srcAlloc, rem } of unitRegularAllocs) {
              if (remainingToCarve <= 0) break;
              const cut = Math.min(rem, remainingToCarve);
              srcAlloc.allocatedAmount = Math.max(0, srcAlloc.allocatedAmount - cut);
              srcAlloc.annualAmount = Math.max(0, srcAlloc.annualAmount - cut);
              srcAlloc.updatedAt = now;
              data.budgetLedgerHistories.unshift({
                id: crypto.randomUUID(),
                budgetAllocationId: srcAlloc.id,
                budgetPlanId: null,
                costCenterCode: item.costCenterCode,
                budgetType: srcAlloc.budgetType,
                movementType: "REALLOCATE_OUT",
                amountDelta: -cut,
                balanceAfter: computeRemainingBudget(srcAlloc),
                notes: `Penyisihan Pagu Unit ke Anggaran Ad-hoc [${batch.fiscalYear}] (Total Pagu Unit tetap)`,
                actorUsername: session.username,
                createdAt: now,
              });
              remainingToCarve -= cut;
            }
          }

          const bName = isAdhocItem ? "" : (item.budgetName ?? item.itemName ?? `Anggaran ${item.budgetType}`);
          const bQuarter = isAdhocItem ? null : (item.implementationQuarter ?? "Q1");
          let alloc = data.budgetAllocations.find((a) => matchAlloc(a, item));
          if (alloc) {
            alloc.annualAmount = item.annualBudget;
            alloc.allocatedAmount = item.allocatedBudget;
            alloc.updatedAt = now;
          } else {
            alloc = {
              id: crypto.randomUUID(),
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
          }

          const remaining = alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount;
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
              ? `Aktivasi Anggaran Ad-hoc Unit [${batch.fiscalYear}] (Total Pagu Unit tetap, dapat dipakai anak-anaknya)`
              : `Aktivasi Anggaran [${bName} · ${bQuarter} ${batch.fiscalYear}] (${batch.fileName})`,
            actorUsername: session.username,
            createdAt: now,
          });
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

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "APPROVE_BUDGET_IMPORT",
          entityType: "BUDGET_IMPORT_BATCH",
          entityId: batch.id,
          newValues: { fiscalYear: batch.fiscalYear, totalAllocatedAmount: batch.totalAllocatedAmount },
          notes: `Mengaktifkan import anggaran tahun ${batch.fiscalYear} (${batch.totalRows} baris).`,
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
          body: { ok: false, error: "Approval Realokasi Pagu hanya mendukung Approve atau Reject." },
        };
      }
      const realloc = (data.budgetReallocations ?? []).find((r) => r.id === id);
      if (!realloc) {
        return { status: 404 as const, body: { ok: false, error: "Pengajuan realokasi pagu tidak ditemukan." } };
      }
      if (realloc.status !== "PENDING_APPROVAL") {
        return { status: 409 as const, body: { ok: false, error: "Pengajuan realokasi pagu ini sudah diputuskan." } };
      }

      const submitter = data.users.find((u) => u.id === realloc.submittedBy);

      if (decision === "APPROVED") {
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
                error: `Pos sumber "${src.sourceBudgetName}" (${src.sourceCostCenterCode}) sudah tidak ditemukan.`,
              },
            };
          }
          const rem = computeRemainingBudget(srcAlloc);
          if (src.amount > rem) {
            return {
              status: 400 as const,
              body: {
                ok: false,
                error: `Gagal Approve: Sisa Tersedia pada pos sumber "${src.sourceBudgetName}" (${src.sourceCostCenterCode}) sekarang hanya ${formatIDR(rem)}, kurang dari nominal realokasi ${formatIDR(src.amount)}.`,
              },
            };
          }
        }

        // 1) Kurangi pagu / alokasi di setiap sumber (REALLOCATE_OUT)
        let allocatedTransferAmount = 0;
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
          srcAlloc.allocatedAmount = Math.max(0, srcAlloc.allocatedAmount - src.amount);
          srcAlloc.annualAmount = Math.max(0, srcAlloc.annualAmount - src.amount);
          srcAlloc.updatedAt = now;
          allocatedTransferAmount += src.amount;
          if (srcCcRec && typeof srcCcRec.paguAmount === "number") {
            srcCcRec.paguAmount = Math.max(0, srcCcRec.paguAmount - src.amount);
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
            notes: `Realokasi Keluar [${realloc.reallocationCode}] → ${realloc.targetCostCenterCode} (${realloc.targetBudgetName})`,
            actorUsername: session.username,
            createdAt: now,
          });
        }

        // 2) Tambah pagu di Cost Center tujuan (dan tambah alokasi bila ada dana dari pos teralokasi)
        const targetCcRec = data.costCenters.find((c) => c.id === realloc.targetCostCenterId);
        if (targetCcRec) {
          targetCcRec.paguAmount = (targetCcRec.paguAmount ?? 0) + realloc.totalAmount;
          targetCcRec.updatedAt = now;
        }

        if (allocatedTransferAmount > 0) {
          const targetNorm = realloc.targetBudgetName.trim().toLowerCase();
          let targetAlloc = data.budgetAllocations.find(
            (a) =>
              a.costCenterId === realloc.targetCostCenterId &&
              a.fiscalYear === realloc.fiscalYear &&
              a.budgetType === realloc.targetBudgetType &&
              a.budgetName.trim().toLowerCase() === targetNorm,
          );
          if (!targetAlloc) {
            targetAlloc = {
              id: crypto.randomUUID(),
              costCenterId: realloc.targetCostCenterId,
              fiscalYear: realloc.fiscalYear,
              budgetName: realloc.targetBudgetName,
              budgetType: realloc.targetBudgetType,
              implementationQuarter: realloc.targetQuarter,
              annualAmount: allocatedTransferAmount,
              allocatedAmount: allocatedTransferAmount,
              realizedAmount: 0,
              heldAmount: 0,
              updatedAt: now,
            };
            data.budgetAllocations.push(targetAlloc);
          } else {
            targetAlloc.annualAmount += allocatedTransferAmount;
            targetAlloc.allocatedAmount += allocatedTransferAmount;
            targetAlloc.updatedAt = now;
          }

          const targetBalanceAfter = computeRemainingBudget(targetAlloc);
          data.budgetLedgerHistories.unshift({
            id: crypto.randomUUID(),
            budgetAllocationId: targetAlloc.id,
            budgetPlanId: null,
            costCenterCode: realloc.targetCostCenterCode,
            budgetType: realloc.targetBudgetType,
            movementType: "REALLOCATE_IN",
            amountDelta: allocatedTransferAmount,
            balanceAfter: targetBalanceAfter,
            notes: `Realokasi Masuk [${realloc.reallocationCode}] dari ${realloc.sources.length} sumber (Total Perusahaan tetap)`,
            actorUsername: session.username,
            createdAt: now,
          });
        } else {
          const targetPaguAfter = targetCcRec
            ? computeCostCenterAvailablePagu({
                costCenter: targetCcRec,
                allocations: data.budgetAllocations,
                fiscalYear: realloc.fiscalYear,
              })
            : realloc.totalAmount;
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
            subject: `[E-Procurement Calpadia] Realokasi Pagu ${realloc.reallocationCode} Disetujui`,
            bodyText: `Realokasi pagu ${realloc.reallocationCode} sebesar ${formatIDR(realloc.totalAmount)} ke ${realloc.targetCostCenterCode} (${realloc.targetBudgetName}) telah disetujui oleh ${session.fullName}. Total Anggaran Perusahaan tetap.`,
            actionUrl: "/budgeting",
          });
        }

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "APPROVAL",
          action: "APPROVE_BUDGET_REALLOCATION",
          entityType: "BUDGET_REALLOCATION",
          entityId: realloc.id,
          newValues: {
            reallocationCode: realloc.reallocationCode,
            totalAmount: realloc.totalAmount,
            targetCostCenterCode: realloc.targetCostCenterCode,
          },
          notes: `Menyetujui realokasi pagu ${realloc.reallocationCode} sebesar ${formatIDR(realloc.totalAmount)} ke ${realloc.targetCostCenterCode}.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: `Realokasi Pagu ${realloc.reallocationCode} (${formatIDR(realloc.totalAmount)}) berhasil disetujui. Total Anggaran Perusahaan tetap.`,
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
          subject: `[E-Procurement Calpadia] Realokasi Pagu ${realloc.reallocationCode} Ditolak`,
          bodyText: `Pengajuan realokasi pagu ${realloc.reallocationCode} ditolak oleh ${session.fullName}. Alasan: ${notes}`,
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
        notes: `Menolak realokasi pagu ${realloc.reallocationCode}: ${notes}`,
      });

      return { status: 200 as const, body: { ok: true, message: `Realokasi Pagu ${realloc.reallocationCode} ditolak.` } };
    }

    // Helper pelepasan Budget Hold jika PR ditolak permanen
    const releaseBudgetHoldForPr = (prId: string, reason: string) => {
      const prRef = data.purchaseRequisitions.find((p) => p.id === prId);
      if (!prRef) return;
      const plan = data.budgetPlans.find((p) => p.id === prRef.budgetPlanId);
      if (!plan || plan.status === "RELEASED" || plan.status === "CANCELLED") return;
      const alloc = data.budgetAllocations.find((a) => a.id === plan.budgetAllocationId);
      const cc = data.costCenters.find((c) => c.id === plan.costCenterId);

      plan.status = "RELEASED";
      plan.updatedAt = now;

      if (alloc) {
        alloc.heldAmount = Math.max(0, alloc.heldAmount - plan.estimatedAmount);
        alloc.updatedAt = now;
        const remaining = alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount;
        data.budgetLedgerHistories.unshift({
          id: crypto.randomUUID(),
          budgetAllocationId: alloc.id,
          budgetPlanId: plan.id,
          costCenterCode: cc?.code ?? "-",
          budgetType: plan.budgetType,
          movementType: "RELEASE_REJECT",
          amountDelta: plan.estimatedAmount,
          balanceAfter: remaining,
          notes: `Pelepasan Budget Hold karena PR ${prRef.prNumber} ditolak: ${reason}`,
          actorUsername: session.username,
          createdAt: now,
        });
      }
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

      // Approver terakhir -> validasi anggaran real-time & upgrade Budget Hold menjadi PR_APPROVED
      const plan = data.budgetPlans.find((p) => p.id === pr.budgetPlanId);
      const alloc = plan
        ? data.budgetAllocations.find((a) => a.id === plan.budgetAllocationId)
        : null;
      const cc = data.costCenters.find((c) => c.id === pr.costCenterId);

      if (!plan || !alloc) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Data alokasi anggaran tidak ditemukan saat validasi final PR." },
        };
      }

      const remainingWithHold =
        alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount + plan.estimatedAmount;
      if (pr.estimatedAmount > remainingWithHold) {
        currentStep.decision = "REVISION";
        pr.status = "NEED_REVISION";
        pr.lastRevisionNote = "Sisa anggaran tidak mencukupi saat cek ulang budget pada approver terakhir.";
        pr.lastRevisionByName = "Sistem";
        if (requestor) {
          queueEmailOutbox(data, {
            to: requestor.email,
            subject: `[E-Procurement Calpadia] Revisi PR ${pr.prNumber} (Sisa Anggaran Tidak Mencukupi)`,
            bodyText: `Approval akhir PR ${pr.prNumber} (${pr.title}) diblokir karena sisa anggaran tidak mencukupi. PR dikembalikan ke status Perlu Revisi.`,
            actionUrl: "/pr",
          });
        }
        return {
          status: 409 as const,
          body: { ok: false, error: "Sisa anggaran tidak mencukupi. PR dikembalikan untuk revisi." },
        };
      }

      plan.status = "PR_APPROVED";
      plan.updatedAt = now;
      pr.status = "APPROVED";
      pr.approvedAt = now;

      data.budgetLedgerHistories.unshift({
        id: crypto.randomUUID(),
        budgetAllocationId: alloc.id,
        budgetPlanId: plan.id,
        costCenterCode: cc?.code ?? "-",
        budgetType: pr.budgetType,
        movementType: "UPGRADE_HOLD",
        amountDelta: 0,
        balanceAfter: alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount,
        notes: `Upgrade status Budget Hold ke PR Disetujui (${pr.prNumber})`,
        actorUsername: session.username,
        createdAt: now,
      });

      const notifyTargets = data.users.filter(
        (u) =>
          u.status === "ACTIVE" &&
          (u.id === pr.createdBy || u.roles.includes("EPROC_TEAM")),
      );
      for (const target of notifyTargets) {
        queueEmailOutbox(data, {
          to: target.email,
          subject: `[E-Procurement Calpadia] PR ${pr.prNumber} Disetujui Final`,
          bodyText: `PR ${pr.prNumber} (${pr.title}, ${formatIDR(pr.estimatedAmount)}) telah disetujui penuh hingga jenjang terakhir oleh ${session.fullName}. Status Budget Hold diperbarui ke PR Disetujui dan PR siap ditugaskan penyusunan HPS.`,
          actionUrl: "/hps",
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
        newValues: { status: "APPROVED", budgetPlanStatus: "PR_APPROVED" },
        notes: `Menyetujui final PR ${pr.prNumber} (Matrix Level ${currentStep.levelOrder}) dan memperbarui Budget Hold ke PR_APPROVED.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `PR ${pr.prNumber} disetujui final! Status Budget Hold ditingkatkan ke PR Disetujui dan PR masuk ke Repository HPS.`,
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
