import { NextResponse } from "next/server";
import {
  computeRemainingBudget,
  getScopedAdhocAllocationsByPriority,
} from "@/lib/domain/budgeting-rules";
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
  const isSuperAdmin = session.roles.includes("SUPER_ADMIN");

  const data = await readStore();
  const actorUser = data.users.find((u) => u.id === session.id);
  const actorJobLevel = (actorUser?.jobLevel ?? "").toUpperCase();
  const orgMap = new Map(data.organizationUnits.map((o) => [o.id, o]));
  const ccMap = new Map(data.costCenters.map((c) => [c.id, c]));
  const allocMap = new Map(data.budgetAllocations.map((a) => [a.id, a]));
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
      const alloc = plan ? allocMap.get(plan.budgetAllocationId) : null;
      const realTimeRegularAllocated = alloc?.allocatedAmount ?? 0;
      const realTimeRegularRealized = alloc?.realizedAmount ?? 0;
      const realTimeRegularHeld = alloc?.heldAmount ?? 0;
      const realTimeRegularRemaining = alloc ? Math.max(0, computeRemainingBudget(alloc)) : 0;
      const realTimeAdhocRemaining = cc
        ? getScopedAdhocAllocationsByPriority({
            costCenters: data.costCenters,
            budgetAllocations: data.budgetAllocations,
            targetCc: cc,
            fiscalYear: plan?.plannedYear ?? new Date().getFullYear(),
          }).totalRemaining
        : 0;
      const prRegularHoldAmount = plan?.regularHoldAmount ?? 0;
      const prAdhocHoldAmount = plan?.adhocHoldAmount ?? 0;
      const budgetNameLabel = plan?.budgetName ?? alloc?.budgetName ?? "-";
      const fullDivisionLabel = cc
        ? `${cc.code} — ${cc.name}`
        : (pr.divisionName ?? (org ? `${org.code} - ${org.name}` : "-"));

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
        canCurrentUserDecide: internalStatus === "PENDING_APPROVAL" && canGeneralApprove,
        currentUserDecision:
          pr.internalApprovedBy === session.id
            ? "APPROVED"
            : internalStatus === "REJECTED"
              ? "REJECTED"
              : null,
        actionBlockedReason: null,
        stageLabel: "Approval Internal Rancangan PR",
        createdAt: pr.submittedAt ?? pr.createdAt,
        decidedAt: pr.internalApprovedAt,
        decidedByName: pr.internalApprovedByName,
        decisionNotes: pr.internalNotes ?? pr.lastRevisionNote,
        detail: {
          prNumber: pr.prNumber,
          currentVersion: pr.currentVersion,
          budgetType: pr.budgetType,
          budgetName: budgetNameLabel,
          budgetPlanCode: plan?.planCode ?? "-",
          budgetHoldAmount: plan?.estimatedAmount ?? 0,
          realTimeRegularAllocated,
          realTimeRegularRealized,
          realTimeRegularHeld,
          realTimeRegularRemaining,
          realTimeAdhocRemaining,
          prRegularHoldAmount,
          prAdhocHoldAmount,
          costCenterLabel: cc ? `${cc.code} - ${cc.name}` : "-",
          orgUnitLabel: fullDivisionLabel,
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

        const userMatrixStep = pr.approvalSteps.find(
          (s) =>
            s.approverUserId === session.id &&
            (s.decision === "APPROVED" || s.decision === "REJECTED" || s.decision === "REVISION"),
        );
        const alreadyApprovedInternal = Boolean(
          pr.internalApprovedBy && pr.internalApprovedBy === session.id,
        );

        let prMatrixCanDecide = false;
        let prMatrixBlockedReason: string | null = null;
        let prMatrixUserDecision: "APPROVED" | "REJECTED" | "REVISION" | null =
          userMatrixStep &&
          (userMatrixStep.decision === "APPROVED" ||
            userMatrixStep.decision === "REJECTED" ||
            userMatrixStep.decision === "REVISION")
            ? userMatrixStep.decision
            : alreadyApprovedInternal
              ? "APPROVED"
              : null;

        if (matrixStatus === "PENDING_APPROVAL" && nextPendingStep) {
          if (isSuperAdmin) {
            prMatrixCanDecide = true;
          } else if (alreadyApprovedInternal) {
            prMatrixCanDecide = false;
            prMatrixBlockedReason = `Anda sudah menyetujui tahap Approval Internal PR ini. Menunggu persetujuan Matrix Level ${nextPendingStep.levelOrder} (${nextPendingStep.requiredJobLevel}).`;
          } else if (userMatrixStep) {
            prMatrixCanDecide = false;
            prMatrixBlockedReason = `Anda sudah memberikan keputusan pada Matrix Level ${userMatrixStep.levelOrder}. Menunggu persetujuan Matrix Level ${nextPendingStep.levelOrder} (${nextPendingStep.requiredJobLevel}).`;
          } else if (
            actorJobLevel &&
            actorJobLevel !== nextPendingStep.requiredJobLevel.toUpperCase()
          ) {
            prMatrixCanDecide = false;
            prMatrixBlockedReason = `Menunggu giliran persetujuan Matrix Level ${nextPendingStep.levelOrder} (${nextPendingStep.requiredJobLevel}).`;
          } else {
            prMatrixCanDecide = true;
          }
        } else if (matrixStatus !== "PENDING_APPROVAL") {
          prMatrixUserDecision =
            prMatrixUserDecision ??
            (matrixStatus === "APPROVED" ||
            matrixStatus === "REJECTED" ||
            matrixStatus === "REVISION"
              ? matrixStatus
              : null);
        }

        items.push({
          queueKey: `PR_MATRIX:${pr.id}`,
          id: pr.id,
          entityType: "PR_MATRIX",
          referenceNo: `${pr.prNumber ?? "PR"} (v${pr.currentVersion})`,
          title: `Approval Matrix PR: ${pr.title}`,
          submittedByName: pr.createdByName,
          nominal: pr.estimatedAmount,
          status: matrixStatus,
          canCurrentUserDecide: prMatrixCanDecide,
          currentUserDecision: prMatrixUserDecision,
          actionBlockedReason: prMatrixBlockedReason,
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
            budgetName: budgetNameLabel,
            budgetPlanCode: plan?.planCode ?? "-",
            budgetHoldAmount: plan?.estimatedAmount ?? 0,
            realTimeRegularAllocated,
            realTimeRegularRealized,
            realTimeRegularHeld,
            realTimeRegularRemaining,
            realTimeAdhocRemaining,
            prRegularHoldAmount,
            prAdhocHoldAmount,
            procurementMethod: pr.procurementMethod,
            eprocReviewedByName: pr.eprocReviewedByName,
            eprocReviewNotes: pr.eprocReviewNotes,
            internalApprovedByName: pr.internalApprovedByName,
            costCenterLabel: cc ? `${cc.code} - ${cc.name}` : "-",
            orgUnitLabel: fullDivisionLabel,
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

      const userHpsStep = hps.approvalSteps.find(
        (s) =>
          s.decidedBy === session.id &&
          (s.decision === "APPROVED" || s.decision === "REJECTED"),
      );

      let hpsCanDecide = false;
      let hpsBlockedReason: string | null = null;
      const hpsUserDecision: "APPROVED" | "REJECTED" | null =
        userHpsStep &&
        (userHpsStep.decision === "APPROVED" || userHpsStep.decision === "REJECTED")
          ? userHpsStep.decision
          : null;

      if (hpsStatus === "PENDING_APPROVAL" && nextStep) {
        if (isSuperAdmin) {
          hpsCanDecide = true;
        } else if (userHpsStep) {
          hpsCanDecide = false;
          hpsBlockedReason = `Anda sudah ${userHpsStep.decision === "APPROVED" ? "menyetujui" : "menolak"} Level ${userHpsStep.levelOrder} (${userHpsStep.requiredJobLevel}). Menunggu persetujuan Level ${nextStep.levelOrder} (${nextStep.requiredJobLevel}).`;
        } else if (
          actorJobLevel &&
          actorJobLevel !== nextStep.requiredJobLevel.toUpperCase()
        ) {
          hpsCanDecide = false;
          hpsBlockedReason = `Menunggu giliran persetujuan Level ${nextStep.levelOrder} (${nextStep.requiredJobLevel}).`;
        } else {
          hpsCanDecide = true;
        }
      }

      items.push({
        queueKey: `HPS:${hps.id}`,
        id: hps.id,
        entityType: "HPS",
        referenceNo: hps.hpsNumber ?? `${pr?.prNumber ?? "HPS"} (v${hps.currentVersion})`,
        title: `Approval HPS: ${pr?.title ?? hps.id}`,
        submittedByName: hps.assignedQsName,
        nominal: hps.totalHpsAmount,
        status: hpsStatus,
        canCurrentUserDecide: hpsCanDecide,
        currentUserDecision: hpsUserDecision,
        actionBlockedReason: hpsBlockedReason,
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
