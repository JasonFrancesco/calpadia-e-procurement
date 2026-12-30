import { NextResponse } from "next/server";
import {
  computeRemainingBudget,
  getScopedAdhocAllocationsByPriority,
} from "@/lib/domain/budgeting-rules";
import { evaluateStepPermission } from "@/lib/domain/procurement";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_HEAD", "APPROVER", "REQUESTOR", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Finance Head, Approver, Requestor, atau Super Admin." },
      { status: 403 },
    );
  }

  const canFinanceApprove = hasAnyRole(session, ["FINANCE_HEAD", "SUPER_ADMIN"]);
  const canGeneralApprove = hasAnyRole(session, ["APPROVER", "SUPER_ADMIN"]);
  const canRequestorReview = hasAnyRole(session, ["REQUESTOR", "SUPER_ADMIN"]);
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

    // 4) Modul Pengadaan — Bagian B: Approval Formulasi Penilaian Teknis, RKS & KAK (Step 22-24)
    for (const pkg of data.procurementPackages) {
      if (pkg.formulationVersion === 0 && pkg.formulationSteps.length === 0) continue;
      const pr = prMap.get(pkg.prId);
      const latestVer = pkg.docVersions.find((v) => v.stage === "FORMULASI");
      const formStatus =
        pkg.status === "MENUNGGU_APPROVAL_FORMULASI"
          ? "PENDING_APPROVAL"
          : pkg.formulationLocked
            ? "APPROVED"
            : "REVISION";
      const perm = evaluateStepPermission(pkg.formulationSteps, session, actorJobLevel);
      const nextStep = pkg.formulationSteps.find((s) => s.decision === "PENDING");
      const lastDecided = [...pkg.formulationSteps].reverse().find((s) => s.decision !== "PENDING");

      items.push({
        queueKey: `PROCUREMENT_FORMULATION:${pkg.id}`,
        id: pkg.id,
        entityType: "PROCUREMENT_FORMULATION",
        referenceNo: `${pkg.packageNo} (v${pkg.formulationVersion})`,
        title: `Formulasi Teknis & RKS/KAK: ${pkg.title}`,
        submittedByName: pkg.requestorName,
        nominal: pr?.estimatedAmount ?? null,
        status: formStatus,
        canCurrentUserDecide: formStatus === "PENDING_APPROVAL" && perm.canDecide,
        currentUserDecision: perm.userDecision,
        actionBlockedReason: perm.blockedReason,
        stageLabel: nextStep
          ? `Approval Formulasi Lv ${nextStep.levelOrder} (${nextStep.requiredJobLevel})`
          : pkg.formulationLocked
            ? "Formulasi Disetujui & Terkunci"
            : "Dikembalikan ke Requestor untuk Revisi",
        createdAt: latestVer?.submittedAt ?? pkg.updatedAt,
        decidedAt: lastDecided?.decidedAt ?? null,
        decidedByName: lastDecided?.decidedByName ?? null,
        decisionNotes: lastDecided?.notes ?? pkg.lastRevisionNotes,
        detail: {
          packageNo: pkg.packageNo,
          prNumber: pkg.prNumber,
          procurementMethod: pkg.isOpen ? "OPEN" : "CLOSED",
          formulationVersion: pkg.formulationVersion,
          formulationLocked: pkg.formulationLocked,
          rksFile: pkg.rksFile,
          kakFile: pkg.kakFile,
          weightComposition: pkg.weightComposition ?? null,
          adminFormulation: pkg.adminFormulation ?? null,
          formulation: pkg.formulation,
          combinedEvaluationMatrix: pkg.combinedEvaluationMatrix ?? [],
          procurementSteps: pkg.formulationSteps,
          docVersions: pkg.docVersions.filter((v) => v.stage === "FORMULASI"),
        },
      });

      // 5) Modul Pengadaan — Bagian C: Review Kelengkapan & Kesesuaian Dokumen Persiapan (Step 35-37)
      if (pkg.completenessSteps.length > 0 || pkg.status === "MENUNGGU_REVIEW_KELENGKAPAN") {
        const latestFinal = pkg.docVersions.find((v) => v.stage === "FINALISASI");
        const compStatus =
          pkg.status === "MENUNGGU_REVIEW_KELENGKAPAN"
            ? "PENDING_APPROVAL"
            : pkg.documentsLocked
              ? "APPROVED"
              : "REVISION";
        const compPerm = evaluateStepPermission(pkg.completenessSteps, session, actorJobLevel);
        const compNext = pkg.completenessSteps.find((s) => s.decision === "PENDING");
        const compLast = [...pkg.completenessSteps].reverse().find((s) => s.decision !== "PENDING");

        items.push({
          queueKey: `PROCUREMENT_COMPLETENESS:${pkg.id}`,
          id: pkg.id,
          entityType: "PROCUREMENT_COMPLETENESS",
          referenceNo: `${pkg.packageNo} (Final v${pkg.finalVersion})`,
          title: `Review Kelengkapan Dokumen Persiapan: ${pkg.title}`,
          submittedByName: pkg.procurementOfficerName ?? pkg.createdByName,
          nominal: pr?.estimatedAmount ?? null,
          status: compStatus,
          canCurrentUserDecide: compStatus === "PENDING_APPROVAL" && compPerm.canDecide,
          currentUserDecision: compPerm.userDecision,
          actionBlockedReason: compPerm.blockedReason,
          stageLabel: compNext
            ? `Review Kelengkapan Lv ${compNext.levelOrder} (${compNext.requiredJobLevel})`
            : pkg.documentsLocked
              ? "Dokumen Persiapan Terkunci — Siap Undang Vendor"
              : "Dikembalikan ke PO untuk Revisi",
          createdAt: pkg.userReview?.decidedAt ?? latestFinal?.submittedAt ?? pkg.updatedAt,
          decidedAt: pkg.documentsLockedAt ?? compLast?.decidedAt ?? null,
          decidedByName: compLast?.decidedByName ?? null,
          decisionNotes: compLast?.notes ?? pkg.lastRevisionNotes,
          detail: {
            packageNo: pkg.packageNo,
            prNumber: pkg.prNumber,
            procurementMethod: pkg.isOpen ? "OPEN" : "CLOSED",
            finalVersion: pkg.finalVersion,
            documentsLocked: pkg.documentsLocked,
            documentsLockedAt: pkg.documentsLockedAt,
            procurementOfficerName: pkg.procurementOfficerName,
            rksFile: pkg.finalRksFile ?? pkg.rksFile,
            kakFile: pkg.finalKakFile ?? pkg.kakFile,
            weightComposition: pkg.weightComposition ?? null,
            adminFormulation: pkg.adminFormulation ?? null,
            formulation: pkg.formulation,
            adminEvaluationMatrix: pkg.adminEvaluationMatrix ?? [],
            evaluationMatrix: pkg.evaluationMatrix,
            combinedEvaluationMatrix: pkg.combinedEvaluationMatrix ?? [],
            minAdminScore: pkg.minAdminScore ?? null,
            minShortlistScore: pkg.minShortlistScore,
            userReview: pkg.userReview,
            procurementSteps: pkg.completenessSteps,
            docVersions: pkg.docVersions.filter((v) => v.stage === "FINALISASI"),
          },
        });
      }

      // 5b) Modul Pengadaan — Bagian D: Approval Addendum RKS/KAK (Step 46b-46c)
      if ((pkg.addendumSteps ?? []).length > 0 || pkg.status === "MENUNGGU_APPROVAL_ADDENDUM") {
        const addSteps = pkg.addendumSteps ?? [];
        const latestAdd = pkg.docVersions.find((v) => v.stage === "ADDENDUM");
        const addStatus =
          pkg.status === "MENUNGGU_APPROVAL_ADDENDUM"
            ? "PENDING_APPROVAL"
            : pkg.addendumApprovedAt
              ? "APPROVED"
              : "REVISION";
        const addPerm = evaluateStepPermission(addSteps, session, actorJobLevel);
        const addNext = addSteps.find((s) => s.decision === "PENDING");
        const addLast = [...addSteps].reverse().find((s) => s.decision !== "PENDING");

        items.push({
          queueKey: `PROCUREMENT_ADDENDUM:${pkg.id}`,
          id: pkg.id,
          entityType: "PROCUREMENT_ADDENDUM",
          referenceNo: `${pkg.packageNo} (Addendum v${pkg.addendumVersion ?? 1})`,
          title: `Approval Addendum RKS/KAK: ${pkg.title}`,
          submittedByName: pkg.procurementOfficerName ?? pkg.createdByName,
          nominal: pr?.estimatedAmount ?? null,
          status: addStatus,
          canCurrentUserDecide: addStatus === "PENDING_APPROVAL" && addPerm.canDecide,
          currentUserDecision: addPerm.userDecision,
          actionBlockedReason: addPerm.blockedReason,
          stageLabel: addNext
            ? `Approval Addendum Lv ${addNext.levelOrder} (${addNext.requiredJobLevel})`
            : pkg.addendumApprovedAt
              ? "Addendum Disetujui & Dikirim ke Vendor"
              : "Dikembalikan ke Tim E-Proc untuk Revisi Addendum",
          createdAt: latestAdd?.submittedAt ?? pkg.updatedAt,
          decidedAt: pkg.addendumApprovedAt ?? addLast?.decidedAt ?? null,
          decidedByName: addLast?.decidedByName ?? null,
          decisionNotes: addLast?.notes ?? pkg.lastRevisionNotes,
          detail: {
            packageNo: pkg.packageNo,
            prNumber: pkg.prNumber,
            procurementMethod: pkg.isOpen ? "OPEN" : "CLOSED",
            addendumVersion: pkg.addendumVersion ?? 1,
            addendumNotes: pkg.addendumNotes ?? "",
            addendumProposedSchedule: pkg.addendumProposedSchedule ?? null,
            rksFile: pkg.addendumRksFile ?? pkg.finalRksFile,
            kakFile: pkg.addendumKakFile ?? pkg.finalKakFile,
            procurementSteps: addSteps,
            docVersions: pkg.docVersions.filter((v) => v.stage === "ADDENDUM"),
          },
        });
      }
    }
  }

  // 6) Modul Pengadaan — Bagian C: Konfirmasi Requestor atas Dokumen Final PO (Step 32-34)
  if (canRequestorReview) {
    for (const pkg of data.procurementPackages) {
      if (!pkg.userReview) continue;
      if (!isSuperAdmin && pkg.requestorUserId !== session.id) continue;
      const pr = prMap.get(pkg.prId);
      const latestFinal = pkg.docVersions.find((v) => v.stage === "FINALISASI");
      const reviewStatus =
        pkg.status === "MENUNGGU_APPROVAL_USER"
          ? "PENDING_APPROVAL"
          : pkg.userReview.decision === "APPROVED"
            ? "APPROVED"
            : "REVISION";

      items.push({
        queueKey: `PROCUREMENT_USER_REVIEW:${pkg.id}`,
        id: pkg.id,
        entityType: "PROCUREMENT_USER_REVIEW",
        referenceNo: `${pkg.packageNo} (Final v${pkg.finalVersion})`,
        title: `Konfirmasi User RKS, KAK & Matriks: ${pkg.title}`,
        submittedByName: pkg.procurementOfficerName ?? pkg.createdByName,
        nominal: pr?.estimatedAmount ?? null,
        status: reviewStatus,
        canCurrentUserDecide: reviewStatus === "PENDING_APPROVAL",
        currentUserDecision:
          pkg.userReview.decision === "PENDING" ? null : pkg.userReview.decision,
        actionBlockedReason: null,
        stageLabel:
          reviewStatus === "PENDING_APPROVAL"
            ? "Konfirmasi Kesesuaian Kebutuhan oleh Requestor"
            : pkg.userReview.decision === "APPROVED"
              ? "Disetujui User — Diteruskan ke Review Kelengkapan"
              : "Dikembalikan ke PO untuk Revisi",
        createdAt: latestFinal?.submittedAt ?? pkg.updatedAt,
        decidedAt: pkg.userReview.decidedAt,
        decidedByName: pkg.userReview.decidedByName,
        decisionNotes: pkg.userReview.notes,
        detail: {
          packageNo: pkg.packageNo,
          prNumber: pkg.prNumber,
          procurementMethod: pkg.isOpen ? "OPEN" : "CLOSED",
          finalVersion: pkg.finalVersion,
          procurementOfficerName: pkg.procurementOfficerName,
          rksFile: pkg.finalRksFile ?? pkg.rksFile,
          kakFile: pkg.finalKakFile ?? pkg.kakFile,
          weightComposition: pkg.weightComposition ?? null,
          adminFormulation: pkg.adminFormulation ?? null,
          formulation: pkg.formulation,
          adminEvaluationMatrix: pkg.adminEvaluationMatrix ?? [],
          evaluationMatrix: pkg.evaluationMatrix,
          combinedEvaluationMatrix: pkg.combinedEvaluationMatrix ?? [],
          minAdminScore: pkg.minAdminScore ?? null,
          minShortlistScore: pkg.minShortlistScore,
          docVersions: pkg.docVersions.filter((v) => v.stage === "FINALISASI"),
        },
      });
    }
  }

  items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return NextResponse.json({ ok: true, items, userRoles: session.roles });
}
