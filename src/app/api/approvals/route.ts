import { NextResponse } from "next/server";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_HEAD", "APPROVER", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Finance Head, Approver, atau Super Admin." },
      { status: 403 },
    );
  }

  const canFinanceApprove = hasAnyRole(session, ["FINANCE_HEAD", "SUPER_ADMIN"]);
  const canGeneralApprove = hasAnyRole(session, ["APPROVER", "SUPER_ADMIN"]);

  const data = await readStore();
  const orgMap = new Map(data.organizationUnits.map((o) => [o.id, o]));
  const ccMap = new Map(data.costCenters.map((c) => [c.id, c]));
  const planMap = new Map(data.budgetPlans.map((p) => [p.id, p]));
  const prMap = new Map(data.purchaseRequisitions.map((p) => [p.id, p]));

  const items: Array<Record<string, unknown>> = [];

  if (canFinanceApprove) {
    for (const batch of data.costCenterBatches) {
      const createdCostCenters = batch.createdCostCenterIds
        .map((cid) => ccMap.get(cid))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          ownName: c.ownName,
          levelType: c.levelType,
          unitName: c.unitName,
          subUnitName: c.subUnitName,
          subSubUnitName: c.subSubUnitName,
          paguAmount: c.paguAmount ?? 0,
          adhocAmount: c.adhocAmount ?? 0,
          approvalStatus: c.approvalStatus,
        }));

      const targetCc = batch.editProposal
        ? ccMap.get(batch.editProposal.targetCostCenterId)
        : null;

      const batchTypeLabel =
        batch.batchType === "IMPORT_NEW"
          ? "Import Cost Center Baru"
          : batch.batchType === "FORM_NEW"
            ? "Tambah Cost Center via Form"
            : "Edit Cost Center";

      const title =
        batch.batchType === "EDIT_BATCH" && batch.editProposal
          ? `Edit Cost Center: ${targetCc?.code ?? "-"} (${batch.editProposal.previousFullName})`
          : `${batchTypeLabel} (${createdCostCenters.length} CC)`;

      const createdPaguTotal = createdCostCenters.reduce((s, c) => s + (c.paguAmount ?? 0), 0);
      const batchNominal =
        batch.batchType === "EDIT_BATCH" && batch.editProposal
          ? (batch.editProposal.proposedPaguAmount ?? 0) + createdPaguTotal
          : createdPaguTotal;

      items.push({
        queueKey: `COST_CENTER_BATCH:${batch.id}`,
        id: batch.id,
        entityType: "COST_CENTER_BATCH",
        referenceNo: batch.batchCode,
        title,
        submittedByName: batch.submittedByName,
        nominal: batchNominal > 0 ? batchNominal : null,
        status: batch.status,
        stageLabel: "Approval Finance Head",
        createdAt: batch.createdAt,
        decidedAt: batch.decidedAt,
        decidedByName: batch.decidedByName,
        decisionNotes: batch.decisionNotes,
        detail: {
          batchCode: batch.batchCode,
          batchType: batch.batchType,
          sourceFileName: batch.sourceFileName,
          createdCostCenters,
          editProposal: batch.editProposal
            ? {
                ...batch.editProposal,
                targetCostCenterCode: targetCc?.code ?? "-",
                targetLevelType: targetCc?.levelType ?? "UNIT",
              }
            : null,
        },
      });
    }

    for (const req of data.costCenterChangeRequests) {
      const current = ccMap.get(req.costCenterId);
      items.push({
        queueKey: `COST_CENTER_EDIT:${req.id}`,
        id: req.id,
        entityType: "COST_CENTER_EDIT",
        referenceNo: req.proposedCode,
        title: `Edit Cost Center: ${current?.code ?? req.proposedCode}`,
        submittedByName: req.requestedByName,
        nominal: null,
        status: req.status,
        stageLabel: "Approval Finance Head",
        createdAt: req.createdAt,
        decidedAt: req.decidedAt,
        decidedByName: req.decidedByName,
        decisionNotes: req.decisionNotes,
        detail: {
          changeNotes: req.changeNotes,
          before: current
            ? {
                code: current.code,
                name: current.name,
                unit: (current.unitId ? orgMap.get(current.unitId)?.code : null) ?? current.unitName ?? "-",
                subUnit: (current.subUnitId ? orgMap.get(current.subUnitId)?.code : null) ?? current.subUnitName ?? "-",
                subSubUnit: (current.subSubUnitId ? orgMap.get(current.subSubUnitId)?.code : null) ?? current.subSubUnitName ?? "-",
                isActive: current.isActive,
              }
            : null,
          after: {
            code: req.proposedCode,
            name: req.proposedName,
            unit: orgMap.get(req.proposedUnitId)?.code ?? "-",
            subUnit: orgMap.get(req.proposedSubUnitId)?.code ?? "-",
            subSubUnit: orgMap.get(req.proposedSubSubUnitId)?.code ?? "-",
            isActive: req.proposedIsActive,
          },
        },
      });
    }

    for (const batch of data.budgetImportBatches) {
      items.push({
        queueKey: `BUDGET_IMPORT:${batch.id}`,
        id: batch.id,
        entityType: "BUDGET_IMPORT",
        referenceNo: `IMP-${batch.fiscalYear}-${batch.id.slice(0, 6).toUpperCase()}`,
        title: `Import Anggaran Tahun ${batch.fiscalYear} (${batch.totalRows} baris)`,
        submittedByName: batch.uploadedByName,
        nominal: batch.totalAllocatedAmount,
        status: batch.status,
        stageLabel: "Approval Finance Head",
        createdAt: batch.createdAt,
        decidedAt: batch.decidedAt,
        decidedByName: batch.approvedByName,
        decisionNotes: batch.rejectReason,
        detail: {
          fiscalYear: batch.fiscalYear,
          fileName: batch.fileName,
          totalAnnualAmount: batch.totalAnnualAmount,
          totalAllocatedAmount: batch.totalAllocatedAmount,
          items: batch.items,
        },
      });
    }

    for (const realloc of data.budgetReallocations ?? []) {
      const isBudgetMode = realloc.reallocationType === "BUDGET";
      items.push({
        queueKey: `BUDGET_REALLOCATION:${realloc.id}`,
        id: realloc.id,
        entityType: "BUDGET_REALLOCATION",
        referenceNo: realloc.reallocationCode,
        title: `${isBudgetMode ? "Realokasi Anggaran" : "Realokasi Pagu"} → ${realloc.targetCostCenterCode} (${realloc.targetCostCenterName})`,
        submittedByName: realloc.submittedByName,
        nominal: realloc.totalAmount,
        status: realloc.status,
        stageLabel: isBudgetMode
          ? "Approval Realokasi Anggaran CapEx/OpEx (Total Perusahaan Tetap)"
          : "Approval Realokasi Pagu (Total Perusahaan Tetap)",
        createdAt: realloc.createdAt,
        decidedAt: realloc.decidedAt,
        decidedByName: realloc.decidedByName,
        decisionNotes: realloc.decisionNotes,
        detail: {
          fiscalYear: realloc.fiscalYear,
          reallocationCode: realloc.reallocationCode,
          reallocationType: realloc.reallocationType ?? "PAGU",
          reallocationSources: realloc.sources,
          reallocationTarget: {
            costCenterCode: realloc.targetCostCenterCode,
            costCenterName: realloc.targetCostCenterName,
            budgetType: realloc.targetBudgetType,
            budgetName: realloc.targetBudgetName,
            quarter: realloc.targetQuarter,
            totalAmount: realloc.totalAmount,
            isNewBudget: !realloc.targetAllocationId,
          },
          changeNotes: realloc.notes,
        },
      });
    }
  }

  if (canGeneralApprove) {
    for (const pr of data.purchaseRequisitions) {
      if (pr.status === "DRAFT") continue;

      const cc = ccMap.get(pr.costCenterId);
      const org = orgMap.get(pr.orgUnitId);
      const plan = planMap.get(pr.budgetPlanId);

      // 1) Tahap Approval Internal Rancangan PR
      const internalStatus =
        pr.status === "WAIT_INTERNAL_APPR"
          ? "PENDING_APPROVAL"
          : pr.internalApprovedBy
            ? "APPROVED"
            : pr.status === "REJECTED"
              ? "REJECTED"
              : "REVISION";

      items.push({
        queueKey: `PR_INTERNAL:${pr.id}`,
        id: pr.id,
        entityType: "PR_INTERNAL",
        referenceNo: `${pr.prNumber ?? "PR-DRAFT"} (v${pr.currentVersion})`,
        title: `Approval Internal PR: ${pr.title}`,
        submittedByName: pr.createdByName,
        nominal: pr.estimatedAmount,
        status: internalStatus,
        stageLabel: "Approval Internal Rancangan PR",
        createdAt: pr.submittedAt ?? pr.createdAt,
        decidedAt: pr.internalApprovedAt,
        decidedByName: pr.internalApprovedByName,
        decisionNotes: pr.internalNotes ?? pr.lastRevisionNote,
        detail: {
          prNumber: pr.prNumber,
          currentVersion: pr.currentVersion,
          budgetType: pr.budgetType,
          budgetPlanCode: plan?.planCode ?? "-",
          budgetHoldAmount: plan?.estimatedAmount ?? 0,
          costCenterLabel: cc ? `${cc.code} - ${cc.name}` : "-",
          orgUnitLabel: pr.divisionName ?? (org ? `${org.code} - ${org.name}` : "-"),
          deliveryLocation: pr.deliveryLocation ?? "",
          userRequirement: pr.userRequirement,
          prItems: pr.items,
          items: pr.items,
          attachments: pr.attachments,
        },
      });

      // 2) Tahap Dynamic Approval Matrix PR (muncul setelah Review Tim E-Proc selesai)
      if (pr.approvalSteps.length > 0 || pr.status === "WAIT_MATRIX_APPR") {
        const nextPendingStep = pr.approvalSteps.find((s) => s.decision === "PENDING");
        const matrixStatus =
          pr.status === "WAIT_MATRIX_APPR"
            ? "PENDING_APPROVAL"
            : pr.status === "APPROVED"
              ? "APPROVED"
              : pr.status === "REJECTED"
                ? "REJECTED"
                : "REVISION";

        const lastDecidedStep = [...pr.approvalSteps]
          .reverse()
          .find((s) => s.decision === "APPROVED" || s.decision === "REJECTED" || s.decision === "REVISION");

        items.push({
          queueKey: `PR_MATRIX:${pr.id}`,
          id: pr.id,
          entityType: "PR_MATRIX",
          referenceNo: `${pr.prNumber ?? "PR"} (v${pr.currentVersion})`,
          title: `Approval Matrix PR: ${pr.title}`,
          submittedByName: pr.createdByName,
          nominal: pr.estimatedAmount,
          status: matrixStatus,
          stageLabel: nextPendingStep
            ? `Matrix Level ${nextPendingStep.levelOrder} (${nextPendingStep.requiredJobLevel})`
            : "Dynamic Approval Matrix Selesai",
          createdAt: pr.eprocReviewedAt ?? pr.updatedAt,
          decidedAt: pr.approvedAt ?? lastDecidedStep?.decidedAt ?? null,
          decidedByName: lastDecidedStep?.approverName ?? null,
          decisionNotes: lastDecidedStep?.notes ?? pr.lastRevisionNote,
          detail: {
            prNumber: pr.prNumber,
            currentVersion: pr.currentVersion,
            budgetType: pr.budgetType,
            budgetPlanCode: plan?.planCode ?? "-",
            budgetHoldAmount: plan?.estimatedAmount ?? 0,
            procurementMethod: pr.procurementMethod,
            eprocReviewedByName: pr.eprocReviewedByName,
            eprocReviewNotes: pr.eprocReviewNotes,
            internalApprovedByName: pr.internalApprovedByName,
            costCenterLabel: cc ? `${cc.code} - ${cc.name}` : "-",
            orgUnitLabel: pr.divisionName ?? (org ? `${org.code} - ${org.name}` : "-"),
            deliveryLocation: pr.deliveryLocation ?? "",
            userRequirement: pr.userRequirement,
            prItems: pr.items,
            items: pr.items,
            attachments: pr.attachments,
            approvalSteps: pr.approvalSteps,
          },
        });
      }
    }

    // 3) Tahap Approval HPS (Jenjang Tetap / Fixed Matrix)
    for (const hps of data.hpsDocuments) {
      if (hps.status === "ASSIGNED" || hps.status === "DRAFT") continue;
      const pr = prMap.get(hps.prId);
      const nextStep = hps.approvalSteps.find((s) => s.decision === "PENDING");
      const hpsStatus =
        hps.status === "WAIT_APPROVAL"
          ? "PENDING_APPROVAL"
          : hps.status === "APPROVED_LOCKED"
            ? "APPROVED"
            : "REJECTED";

      items.push({
        queueKey: `HPS:${hps.id}`,
        id: hps.id,
        entityType: "HPS",
        referenceNo: hps.hpsNumber ?? `${pr?.prNumber ?? "HPS"} (v${hps.currentVersion})`,
        title: `Approval HPS: ${pr?.title ?? hps.id}`,
        submittedByName: hps.assignedQsName,
        nominal: hps.totalHpsAmount,
        status: hpsStatus,
        stageLabel: nextStep
          ? `Fixed Matrix Level ${nextStep.levelOrder} (${nextStep.requiredJobLevel})`
          : hps.isPermanentlyLocked
            ? "Disetujui - Terkunci Permanen"
            : "Dikembalikan ke QS (Reset Level 1)",
        createdAt: hps.versions[0]?.submittedAt ?? hps.updatedAt,
        decidedAt: hps.stampApprovedAt,
        decidedByName: hps.stampApproverName ?? hps.lastRejectedByName,
        decisionNotes: hps.lastRejectNotes,
        detail: {
          hpsNumber: hps.hpsNumber,
          currentVersion: hps.currentVersion,
          prNumber: pr?.prNumber ?? "-",
          prTitle: pr?.title ?? "-",
          prEstimatedAmount: pr?.estimatedAmount ?? 0,
          totalHpsAmount: hps.totalHpsAmount,
          assignedQsName: hps.assignedQsName,
          dueDate: hps.dueDate,
          isPermanentlyLocked: hps.isPermanentlyLocked,
          stampApproverName: hps.stampApproverName,
          stampApprovedAt: hps.stampApprovedAt,
          hpsItems: hps.items,
          hpsSteps: hps.approvalSteps,
          hpsVersions: hps.versions,
        },
      });
    }
  }

  items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return NextResponse.json({ ok: true, items, userRoles: session.roles });
}
