import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  addProcurementHistory,
  applyDeadlineClosure,
  getCurrentCycleBids,
  getCurrentCycleInvitations,
  getMinBidsForMethod,
  getMinPassedVendors,
  isPrivilegedEproc,
  needsDeadlineClosure,
  nextPackageNo,
} from "@/lib/domain/procurement";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  mutateStore,
  readStore,
  type EprocStoreData,
  type ProcurementPackageRecord,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const ALLOWED_ROLES = [
  "SUPER_ADMIN",
  "EPROC_TEAM",
  "PROCUREMENT_OFFICER",
  "REQUESTOR",
  "APPROVER",
] as const;

function enrichPackage(data: EprocStoreData, pkg: ProcurementPackageRecord) {
  const pr = data.purchaseRequisitions.find((p) => p.id === pkg.prId);
  const cc = pr ? data.costCenters.find((c) => c.id === pr.costCenterId) : null;
  const org = pr ? data.organizationUnits.find((o) => o.id === pr.orgUnitId) : null;
  const plan = pr ? data.budgetPlans.find((b) => b.id === pr.budgetPlanId) : null;
  const hps = data.hpsDocuments.find((h) => h.prId === pkg.prId) ?? null;

  const currentRoundParticipants = pkg.participants.filter((p) => p.round === pkg.prequalRound);
  const submittedCount = currentRoundParticipants.filter((p) => Boolean(p.submittedAt)).length;
  const passedCount = currentRoundParticipants.filter((p) => p.result === "LOLOS").length;
  const failedCount = currentRoundParticipants.filter((p) => p.result === "GUGUR").length;

  const cycleInvitations = getCurrentCycleInvitations(pkg);
  const cycleBids = getCurrentCycleBids(pkg);
  const maskedBids = (pkg.bids ?? []).map((b) => ({
    ...b,
    quotedPrice: pkg.priceOpenedAt ? b.quotedPrice : null,
  }));

  return {
    ...pkg,
    bids: maskedBids,
    prDetail: pr
      ? {
          id: pr.id,
          prNumber: pr.prNumber ?? "-",
          title: pr.title,
          costCenterLabel: cc ? `${cc.code} - ${cc.name}` : "-",
          orgUnitLabel: pr.divisionName ?? (org ? `${org.code} - ${org.name}` : "-"),
          budgetType: pr.budgetType,
          estimatedAmount: pr.estimatedAmount,
          budgetHoldAmount: plan?.estimatedAmount ?? pr.estimatedAmount,
          procurementMethod: pr.procurementMethod,
          isOpen: pr.procurementMethod === "OPEN",
          specification: pr.userRequirement.specification,
          volumeDescription: pr.userRequirement.volumeDescription,
          needStartDate: pr.userRequirement.needStartDate,
          needEndDate: pr.userRequirement.needEndDate,
          businessJustification: pr.userRequirement.businessJustification,
          attachments: pr.attachments,
          approvedAt: pr.approvedAt,
          createdByName: pr.createdByName,
        }
      : null,
    hpsSummary: hps
      ? {
          id: hps.id,
          hpsNumber: hps.hpsNumber,
          status: hps.status,
          totalHpsAmount: hps.totalHpsAmount,
          isApprovedLocked: hps.status === "APPROVED_LOCKED",
          stampApprovedAt: hps.stampApprovedAt,
        }
      : null,
    counts: {
      totalParticipants: currentRoundParticipants.length,
      submittedCount,
      passedCount,
      failedCount,
      invitedCount: cycleInvitations.length,
      interestedCount: cycleInvitations.filter((i) => i.interestStatus === "BERMINAT").length,
      bidCount: cycleBids.length,
      shortlistedCount: cycleBids.filter((b) => b.shortlisted).length,
    },
  };
}

export async function GET() {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, [...ALLOWED_ROLES])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus pengguna internal Modul Pengadaan." },
      { status: 403 },
    );
  }

  let data = await readStore();
  if (data.procurementPackages.some((p) => needsDeadlineClosure(p))) {
    data = await mutateStore((store) => {
      for (const p of store.procurementPackages) {
        applyDeadlineClosure(store, p);
      }
      return store;
    });
  }

  const isEproc = isPrivilegedEproc(session);
  const isApprover = session.roles.includes("APPROVER");
  const isProcurementOfficer = session.roles.includes("PROCUREMENT_OFFICER");

  const visiblePackages = data.procurementPackages
    .filter((pkg) => {
      if (isEproc || isApprover || isProcurementOfficer) return true;
      return pkg.requestorUserId === session.id || pkg.procurementOfficerId === session.id;
    })
    .map((pkg) => enrichPackage(data, pkg));

  const existingPrIds = new Set(data.procurementPackages.map((p) => p.prId));
  const ccMap = new Map(data.costCenters.map((c) => [c.id, c]));
  const planMap = new Map(data.budgetPlans.map((b) => [b.id, b]));
  const hpsByPr = new Map(data.hpsDocuments.map((h) => [h.prId, h]));

  const eligiblePrs = isEproc
    ? data.purchaseRequisitions
        .filter((pr) => pr.status === "APPROVED" && !existingPrIds.has(pr.id))
        .map((pr) => {
          const cc = ccMap.get(pr.costCenterId);
          const plan = planMap.get(pr.budgetPlanId);
          const hps = hpsByPr.get(pr.id);
          return {
            id: pr.id,
            prNumber: pr.prNumber ?? "-",
            title: pr.title,
            budgetType: pr.budgetType,
            estimatedAmount: pr.estimatedAmount,
            budgetHoldAmount: plan?.estimatedAmount ?? pr.estimatedAmount,
            procurementMethod: pr.procurementMethod,
            isOpen: pr.procurementMethod === "OPEN",
            costCenterLabel: cc ? `${cc.code} - ${cc.name}` : "-",
            createdByName: pr.createdByName,
            approvedAt: pr.approvedAt,
            hpsStatus: hps?.status ?? "UNASSIGNED",
          };
        })
    : [];

  const activeVendors = data.vendors
    .filter((v) => v.status === "ACTIVE")
    .map((v) => ({
      id: v.id,
      vendorCode: v.vendorCode,
      companyName: v.companyName,
      businessEntityType: v.businessEntityType,
      categories: v.categories,
      city: v.city,
      province: v.province,
      email: v.email,
      status: v.status,
      documentCount: v.documents.length,
    }));

  const officerCandidates = data.users
    .filter(
      (u) =>
        u.status === "ACTIVE" &&
        (u.roles.includes("PROCUREMENT_OFFICER") || u.roles.includes("EPROC_TEAM")),
    )
    .sort((a, b) => {
      const aPo = a.roles.includes("PROCUREMENT_OFFICER") ? 0 : 1;
      const bPo = b.roles.includes("PROCUREMENT_OFFICER") ? 0 : 1;
      if (aPo !== bPo) return aPo - bPo;
      return a.fullName.localeCompare(b.fullName);
    })
    .map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      email: u.email,
      jobLevel: u.jobLevel,
    }));

  return NextResponse.json({
    ok: true,
    packages: visiblePackages,
    eligiblePrs,
    activeVendors,
    officerCandidates,
    minPassedVendors: getMinPassedVendors(data),
    minBidsDirect: getMinBidsForMethod(data, "LANGSUNG"),
    minBidsIndirect: getMinBidsForMethod(data, "TIDAK_LANGSUNG"),
    userRoles: session.roles,
    currentUserId: session.id,
  });
}

const createPackageSchema = z.object({
  prId: z.string().min(1, "PR wajib dipilih."),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !isPrivilegedEproc(session)) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Hanya Tim E-Proc yang dapat membuka paket pengadaan baru." },
      { status: 403 },
    );
  }

  const parsed = createPackageSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Payload tidak valid." },
      { status: 400 },
    );
  }

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const pr = data.purchaseRequisitions.find((p) => p.id === parsed.data.prId);
    if (!pr) {
      return { status: 404 as const, body: { ok: false, error: "PR tidak ditemukan." } };
    }
    if (pr.status !== "APPROVED") {
      return {
        status: 400 as const,
        body: { ok: false, error: "Hanya PR berstatus Disetujui (APPROVED) yang dapat dibuat menjadi paket pengadaan." },
      };
    }

    const existing = data.procurementPackages.find((p) => p.prId === pr.id);
    if (existing) {
      return {
        status: 200 as const,
        body: {
          ok: true,
          package: existing,
          message: `Paket pengadaan ${existing.packageNo} sudah tersedia.`,
        },
      };
    }

    const now = new Date().toISOString();
    const packageNo = nextPackageNo(data);
    const isOpen = pr.procurementMethod === "OPEN";

    const pkg: ProcurementPackageRecord = {
      id: crypto.randomUUID(),
      packageNo,
      prId: pr.id,
      prNumber: pr.prNumber ?? "-",
      title: pr.title,
      isOpen,
      status: "SELEKSI_VENDOR",
      requestorUserId: pr.createdBy,
      requestorName: pr.createdByName,

      prequalRound: 1,
      registrationDate: null,
      uploadDeadline: null,
      requirements: [],
      announcedAt: null,
      uploadClosedAt: null,
      prequalRounds: [],
      participants: [],
      vendorSelectionCompletedAt: null,

      rksFile: null,
      kakFile: null,
      formulation: null,
      formulationVersion: 0,
      formulationLocked: false,
      formulationSteps: [],

      procurementOfficerId: null,
      procurementOfficerName: null,
      poAssignedAt: null,
      poAssignedByName: null,
      finalRksFile: null,
      finalKakFile: null,
      evaluationMatrix: [],
      minShortlistScore: null,
      finalVersion: 0,
      userReview: null,
      completenessSteps: [],
      documentsLocked: false,
      documentsLockedAt: null,

      docVersions: [],
      lastRevisionNotes: null,
      lastRevisionByName: null,
      history: [],
      createdBy: session.id,
      createdByName: session.fullName,
      createdAt: now,
      updatedAt: now,
    };

    addProcurementHistory(
      pkg,
      session.fullName,
      "PAKET_DIBUKA",
      `Paket pengadaan ${packageNo} dibuat dari ${pkg.prNumber} (${isOpen ? "Pengadaan Terbuka" : "Pengadaan Tertutup"}).`,
      now,
    );

    data.procurementPackages.unshift(pkg);

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "PROCUREMENT",
      action: "CREATE_PROCUREMENT_PACKAGE",
      entityType: "PROCUREMENT_PACKAGE",
      entityId: pkg.id,
      newValues: { packageNo, prId: pr.id, prNumber: pr.prNumber, isOpen },
      notes: `Membuka paket pengadaan ${packageNo} dari PR ${pr.prNumber}.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        package: pkg,
        message: `Paket pengadaan ${packageNo} berhasil dibuat.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
