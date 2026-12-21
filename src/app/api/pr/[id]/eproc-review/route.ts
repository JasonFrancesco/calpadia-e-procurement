import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { buildDynamicPrMatrixSteps } from "@/lib/domain/pr-hps-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore, queueEmailOutbox } from "@/lib/store";

const reviewSchema = z.object({
  decision: z.enum(["APPROVE_EPROC", "REVISION"]),
  procurementMethod: z
    .enum(["DIRECT_APPOINTMENT", "RFQ", "E_BIDDING", "REVERSE_AUCTION", "OPEN", "CLOSED"])
    .optional(),
  checklist: z.object({
    urComplete: z.boolean(),
    kakAttached: z.boolean(),
    budgetMatched: z.boolean(),
  }),
  notes: z.string().trim().max(1500).optional().default(""),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["EPROC_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim E-Proc atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Payload review tidak valid." },
      { status: 400 },
    );
  }

  const { decision, procurementMethod, checklist, notes } = parsed.data;
  if (decision === "REVISION" && notes.length < 5) {
    return NextResponse.json(
      { ok: false, error: "Catatan review wajib diisi (minimal 5 karakter) jika hasil Tidak Sesuai / Minta Revisi." },
      { status: 400 },
    );
  }
  if (decision === "APPROVE_EPROC") {
    if (!procurementMethod) {
      return NextResponse.json(
        { ok: false, error: "Metode pengadaan (Penunjukan Langsung / RFQ / E-Bidding / Reverse Auction) wajib dipilih jika dokumen sesuai." },
        { status: 400 },
      );
    }
    if (!checklist.urComplete || !checklist.budgetMatched) {
      return NextResponse.json(
        { ok: false, error: "Checklist kelengkapan UR dan Kesesuaian Budget harus tercentang." },
        { status: 400 },
      );
    }
  }

  const { id } = await context.params;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const now = new Date().toISOString();
    const pr = data.purchaseRequisitions.find((p) => p.id === id);
    if (!pr) {
      return { status: 404 as const, body: { ok: false, error: "Dokumen PR tidak ditemukan." } };
    }
    if (pr.status !== "WAIT_EPROC_REV") {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `PR berstatus ${pr.status}. Review Tim E-Proc hanya untuk PR yang telah lulus Approval Internal (WAIT_EPROC_REV).`,
        },
      };
    }

    const requestor = data.users.find((u) => u.id === pr.createdBy);

    if (decision === "REVISION") {
      pr.status = "NEED_REVISION";
      pr.eprocReviewedBy = session.id;
      pr.eprocReviewedByName = session.fullName;
      pr.eprocReviewedAt = now;
      pr.eprocReviewNotes = notes;
      pr.eprocChecklist = checklist;
      pr.lastRevisionNote = notes;
      pr.lastRevisionByName = `${session.fullName} (Tim E-Proc)`;
      pr.updatedAt = now;

      if (requestor) {
        queueEmailOutbox(data, {
          to: requestor.email,
          subject: `[E-Procurement Calpadia] Revisi PR ${pr.prNumber} dari Tim E-Proc`,
          bodyText: `Tim E-Proc (${session.fullName}) meminta revisi untuk PR ${pr.prNumber} (${pr.title}). Catatan: ${notes}`,
          actionUrl: "/pr",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PR",
        action: "EPROC_REQUEST_REVISION_PR",
        entityType: "PURCHASE_REQUISITION",
        entityId: pr.id,
        newValues: { status: "NEED_REVISION", notes },
        notes: `Tim E-Proc meminta revisi PR ${pr.prNumber}: ${notes}`,
      });

      return {
        status: 200 as const,
        body: { ok: true, message: `PR ${pr.prNumber} dikembalikan ke Requestor untuk revisi.` },
      };
    }

    // APPROVE_EPROC -> tetapkan metode (OPEN/CLOSED) dan bentuk Dynamic Approval Matrix
    pr.procurementMethod = procurementMethod!;
    pr.eprocReviewedBy = session.id;
    pr.eprocReviewedByName = session.fullName;
    pr.eprocReviewedAt = now;
    pr.eprocReviewNotes = notes;
    pr.eprocChecklist = checklist;
    pr.updatedAt = now;

    const steps = buildDynamicPrMatrixSteps({
      rules: data.approvalMatrixRules,
      users: data.users,
      estimatedAmount: pr.estimatedAmount,
      orgUnitId: pr.orgUnitId,
      internalApprovedByUserId: pr.internalApprovedBy,
    });
    pr.approvalSteps = steps;

    const pendingSteps = steps.filter((s) => s.decision === "PENDING");
    const skippedCount = steps.filter((s) => s.isSkippedDuplicate).length;

    if (pendingSteps.length === 0) {
      // Semua jenjang matrix dilewati karena approver sudah menyetujui pada Approval Internal -> finalisasi langsung dengan real-time budget re-check
      const plan = data.budgetPlans.find((p) => p.id === pr.budgetPlanId);
      const alloc = plan
        ? data.budgetAllocations.find((a) => a.id === plan.budgetAllocationId)
        : null;
      const cc = data.costCenters.find((c) => c.id === pr.costCenterId);

      if (!plan || !alloc) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Alokasi anggaran terkait PR tidak ditemukan saat validasi final." },
        };
      }

      const remainingWithHold =
        alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount + plan.estimatedAmount;
      if (pr.estimatedAmount > remainingWithHold) {
        pr.status = "NEED_REVISION";
        pr.lastRevisionNote = "Validasi anggaran real-time gagal: sisa anggaran tidak mencukupi.";
        pr.lastRevisionByName = "Sistem";
        return {
          status: 409 as const,
          body: { ok: false, error: "Validasi anggaran final gagal. PR dikembalikan ke status Revisi." },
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

      if (requestor) {
        queueEmailOutbox(data, {
          to: requestor.email,
          subject: `[E-Procurement Calpadia] PR ${pr.prNumber} Disetujui Final`,
          bodyText: `PR ${pr.prNumber} (${pr.title}) telah lulus Review Tim E-Proc (${procurementMethod}) dan disetujui final (seluruh jenjang matrix sudah tercakup oleh Approval Internal). Siap untuk penugasan HPS.`,
          actionUrl: "/hps",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PR",
        action: "EPROC_APPROVE_AND_FINALIZE_PR",
        entityType: "PURCHASE_REQUISITION",
        entityId: pr.id,
        newValues: { procurementMethod, skippedCount, status: "APPROVED" },
        notes: `Tim E-Proc menyetujui PR ${pr.prNumber} (${procurementMethod}); ${skippedCount} jenjang matrix dilewati otomatis dan PR berstatus APPROVED.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Review selesai (${procurementMethod}). Seluruh jenjang matrix sudah disetujui di tahap Internal sehingga PR ${pr.prNumber} langsung berstatus Disetujui dan siap masuk Repository HPS.`,
        },
      };
    }

    pr.status = "WAIT_MATRIX_APPR";

    const firstPending = pendingSteps[0];
    const matchedApprovers = data.users.filter(
      (u) =>
        u.status === "ACTIVE" &&
        u.roles.includes("APPROVER") &&
        (firstPending.approverUserId
          ? u.id === firstPending.approverUserId
          : u.jobLevel.toUpperCase() === firstPending.requiredJobLevel.toUpperCase()),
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
        subject: `[E-Procurement Calpadia] Approval Matrix PR ${pr.prNumber} (${procurementMethod})`,
        bodyText: `PR ${pr.prNumber} (${pr.title}) senilai ${formatIDR(pr.estimatedAmount)} telah lulus Review Tim E-Proc dengan metode ${procurementMethod} dan membutuhkan Approval Matrix level ${firstPending.levelOrder} (${firstPending.requiredJobLevel}).`,
        actionUrl: "/approvals",
      });
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "PR",
      action: "EPROC_APPROVE_PR",
      entityType: "PURCHASE_REQUISITION",
      entityId: pr.id,
      newValues: {
        procurementMethod,
        totalMatrixLevels: steps.length,
        skippedDuplicateLevels: skippedCount,
        pendingLevels: pendingSteps.length,
      },
      notes: `Tim E-Proc meloloskan PR ${pr.prNumber} (Metode: ${procurementMethod}, ${skippedCount} jenjang dilewati otomatis, ${pendingSteps.length} jenjang menunggu).`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: `PR ${pr.prNumber} diloloskan (${procurementMethod}) ke Dynamic Approval Matrix (${skippedCount} jenjang dilewati otomatis, ${pendingSteps.length} jenjang menunggu).`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
