import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildCombinedEvaluationMatrix,
  DEFAULT_WEIGHT_COMPOSITION,
  normalizeWeightComposition,
  validateWeightComposition,
} from "@/lib/domain/procurement-shared";
import {
  addProcurementHistory,
  applyDeadlineClosure,
  buildEvaluationMatrix,
  buildProcurementApprovalSteps,
  getCurrentCycleBids,
  getCurrentCycleInvitations,
  getEligibleParticipantsForInvitation,
  getMinBidsForMethod,
  getMinPassedVendors,
  getProcurementCycle,
  getQualifiedShortlistCandidates,
  isMatrixConsistent,
  isPackageOfficer,
  isPackageRequestor,
  isPrivilegedEproc,
  isUploadWindowClosed,
  needsDeadlineClosure,
  notifyApproversForLevel,
  notifyEprocTeam,
  notifyOfficer,
  notifyRequestor,
  notifyVendor,
  parseFormulation,
  toProcurementFile,
  validateFormulation,
} from "@/lib/domain/procurement";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { saveUploadedFile } from "@/lib/storage";
import {
  appendAuditLog,
  getParamInt,
  mutateStore,
  readStore,
  type ProcurementEvalMatrixRowRecord,
  type ProcurementFileRecord,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const ALLOWED_ROLES = [
  "SUPER_ADMIN",
  "EPROC_TEAM",
  "PROCUREMENT_OFFICER",
  "REQUESTOR",
  "APPROVER",
] as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, [...ALLOWED_ROLES])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const { id } = await context.params;
  let data = await readStore();
  const target = data.procurementPackages.find((p) => p.id === id);
  if (!target) {
    return NextResponse.json({ ok: false, error: "Paket pengadaan tidak ditemukan." }, { status: 404 });
  }

  if (needsDeadlineClosure(target)) {
    data = await mutateStore((store) => {
      const p = store.procurementPackages.find((x) => x.id === id);
      if (p) applyDeadlineClosure(store, p);
      return store;
    });
  }

  const pkg = data.procurementPackages.find((p) => p.id === id)!;
  const canView =
    isPrivilegedEproc(session) ||
    session.roles.includes("APPROVER") ||
    session.roles.includes("PROCUREMENT_OFFICER") ||
    pkg.procurementOfficerId === session.id ||
    pkg.requestorUserId === session.id;
  if (!canView) {
    return NextResponse.json({ ok: false, error: "Anda tidak memiliki izin melihat paket ini." }, { status: 403 });
  }

  const pr = data.purchaseRequisitions.find((p) => p.id === pkg.prId);
  const cc = pr ? data.costCenters.find((c) => c.id === pr.costCenterId) : null;
  const org = pr ? data.organizationUnits.find((o) => o.id === pr.orgUnitId) : null;
  const plan = pr ? data.budgetPlans.find((b) => b.id === pr.budgetPlanId) : null;
  const hps = data.hpsDocuments.find((h) => h.prId === pkg.prId) ?? null;

  const maskedBids = (pkg.bids ?? []).map((b) => ({
    ...b,
    quotedPrice: pkg.priceOpenedAt ? b.quotedPrice : null,
  }));

  return NextResponse.json({
    ok: true,
    package: {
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
    },
    minPassedVendors: getMinPassedVendors(data),
    minBidsDirect: getMinBidsForMethod(data, "LANGSUNG"),
    minBidsIndirect: getMinBidsForMethod(data, "TIDAK_LANGSUNG"),
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, [...ALLOWED_ROLES])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const { id } = await context.params;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const contentType = request.headers.get("content-type") ?? "";

  // -------------------------------------------------------------------------
  // Multipart actions (Bagian B: SUBMIT_FORMULATION, Bagian C: SUBMIT_FINALIZATION)
  // -------------------------------------------------------------------------
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const action = String(form.get("action") ?? "");
    const saveDraft = String(form.get("saveDraft") ?? "false") === "true";
    const changeNotes = String(form.get("changeNotes") ?? "").trim().slice(0, 1000);

    const storeSnapshot = await readStore();
    const existingPkg = storeSnapshot.procurementPackages.find((p) => p.id === id);
    if (!existingPkg) {
      return NextResponse.json({ ok: false, error: "Paket pengadaan tidak ditemukan." }, { status: 404 });
    }

    const maxBytes = getParamInt(storeSnapshot, "max_upload_mb", 5) * 1024 * 1024;

    if (action === "SUBMIT_FORMULATION") {
      if (!isPackageRequestor(session, existingPkg)) {
        return NextResponse.json(
          { ok: false, error: "Hanya Requestor paket (atau Super Admin) yang dapat menyusun RKS, KAK & Formulasi." },
          { status: 403 },
        );
      }
      if (
        existingPkg.status !== "PENYUSUNAN_DOKUMEN" &&
        existingPkg.status !== "REVISI_FORMULASI"
      ) {
        return NextResponse.json(
          { ok: false, error: "Paket tidak berada pada tahap Penyusunan Dokumen atau Revisi Formulasi." },
          { status: 400 },
        );
      }

      const rksEntry = form.get("rksFile");
      const kakEntry = form.get("kakFile");
      const rawWeightComp = String(form.get("weightComposition") ?? "");
      const rawAdminFormulation = String(form.get("adminFormulation") ?? "");
      const rawFormulation = String(form.get("formulation") ?? "");
      let parsedWeightComp = existingPkg.weightComposition ?? { ...DEFAULT_WEIGHT_COMPOSITION };
      if (rawWeightComp) {
        try {
          parsedWeightComp = normalizeWeightComposition(JSON.parse(rawWeightComp));
        } catch {
          return NextResponse.json({ ok: false, error: "Format JSON komposisi bobot (Admin/Teknis/Harga) tidak valid." }, { status: 400 });
        }
      }
      let parsedAdminFormulation = existingPkg.adminFormulation ?? null;
      let parsedFormulation = existingPkg.formulation;
      if (rawAdminFormulation) {
        try {
          parsedAdminFormulation = parseFormulation(JSON.parse(rawAdminFormulation));
        } catch {
          return NextResponse.json({ ok: false, error: "Format JSON formulasi penilaian administrasi tidak valid." }, { status: 400 });
        }
      }
      if (rawFormulation) {
        try {
          parsedFormulation = parseFormulation(JSON.parse(rawFormulation));
        } catch {
          return NextResponse.json({ ok: false, error: "Format JSON formulasi penilaian teknis tidak valid." }, { status: 400 });
        }
      }

      let uploadedRks: ProcurementFileRecord | null = null;
      let uploadedKak: ProcurementFileRecord | null = null;
      try {
        if (rksEntry instanceof File && rksEntry.size > 0) {
          uploadedRks = toProcurementFile(await saveUploadedFile(rksEntry, maxBytes), session.fullName);
        }
        if (kakEntry instanceof File && kakEntry.size > 0) {
          uploadedKak = toProcurementFile(await saveUploadedFile(kakEntry, maxBytes), session.fullName);
        }
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : "Gagal mengunggah dokumen RKS/KAK." },
          { status: 400 },
        );
      }

      const effectiveRks = uploadedRks ?? existingPkg.rksFile;
      const effectiveKak = uploadedKak ?? existingPkg.kakFile;

      if (!saveDraft) {
        const fieldErrors: string[] = [];
        if (!effectiveRks) fieldErrors.push("Dokumen RKS wajib diunggah.");
        if (!effectiveKak) fieldErrors.push("Dokumen KAK wajib diunggah.");
        fieldErrors.push(...validateWeightComposition(parsedWeightComp));
        fieldErrors.push(...validateFormulation(parsedAdminFormulation, "administrasi"));
        fieldErrors.push(...validateFormulation(parsedFormulation, "teknis"));
        if (fieldErrors.length > 0) {
          return NextResponse.json(
            {
              ok: false,
              error: fieldErrors.join(" "),
              validationErrors: fieldErrors,
            },
            { status: 400 },
          );
        }
      }

      const result = await mutateStore((data) => {
        const pkg = data.procurementPackages.find((p) => p.id === id);
        if (!pkg) return { status: 404 as const, body: { ok: false, error: "Paket tidak ditemukan." } };

        const now = new Date().toISOString();
        if (uploadedRks) pkg.rksFile = uploadedRks;
        if (uploadedKak) pkg.kakFile = uploadedKak;
        pkg.weightComposition = parsedWeightComp;
        pkg.adminFormulation = parsedAdminFormulation;
        pkg.formulation = parsedFormulation;
        pkg.combinedEvaluationMatrix = buildCombinedEvaluationMatrix({
          weightComposition: parsedWeightComp,
          adminMatrix: parsedAdminFormulation ? buildEvaluationMatrix(parsedAdminFormulation) : [],
          techMatrix: parsedFormulation ? buildEvaluationMatrix(parsedFormulation) : [],
        });

        if (saveDraft) {
          addProcurementHistory(pkg, session.fullName, "SIMPAN_DRAFT_FORMULASI", "Menyimpan draft RKS, KAK & formulasi admin/teknis.", now);
          return {
            status: 200 as const,
            body: { ok: true, message: "Draft RKS, KAK & formulasi admin/teknis berhasil disimpan." },
          };
        }

        const nextVer = pkg.formulationVersion + 1;
        pkg.formulationVersion = nextVer;
        pkg.formulationSteps = buildProcurementApprovalSteps(data);
        pkg.status = "MENUNGGU_APPROVAL_FORMULASI";
        pkg.lastRevisionNotes = null;
        pkg.lastRevisionByName = null;

        pkg.docVersions.unshift({
          id: crypto.randomUUID(),
          stage: "FORMULASI",
          versionNo: nextVer,
          rksFile: pkg.rksFile,
          kakFile: pkg.kakFile,
          adminFormulation: pkg.adminFormulation ?? null,
          formulation: pkg.formulation,
          adminEvaluationMatrix: [],
          evaluationMatrix: [],
          minAdminScore: null,
          minShortlistScore: null,
          changeNotes: changeNotes || `Pengajuan formulasi admin & teknis versi v${nextVer}.`,
          submittedAt: now,
          submittedByName: session.fullName,
          outcome: "PENDING",
          outcomeNotes: null,
          outcomeByName: null,
          outcomeAt: null,
        });

        addProcurementHistory(
          pkg,
          session.fullName,
          "AJUKAN_APPROVAL_FORMULASI",
          `Mengajukan RKS, KAK & formulasi penilaian teknis v${nextVer} untuk approval.`,
          now,
        );

        notifyApproversForLevel(
          data,
          pkg.formulationSteps[0],
          `Approval Formulasi Teknis ${pkg.packageNo}`,
          `${session.fullName} mengajukan RKS, KAK & Formulasi Penilaian Teknis v${nextVer} untuk paket ${pkg.packageNo} (${pkg.title}). Silakan review di List Approval.`,
        );

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "PROCUREMENT",
          action: "SUBMIT_FORMULATION",
          entityType: "PROCUREMENT_PACKAGE",
          entityId: pkg.id,
          newValues: { version: nextVer, status: pkg.status },
          notes: `Mengajukan formulasi teknis & RKS/KAK v${nextVer} paket ${pkg.packageNo}.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: `RKS, KAK & Formulasi v${nextVer} berhasil diajukan ke List Approval.`,
          },
        };
      });

      return NextResponse.json(result.body, { status: result.status });
    }

    if (action === "SUBMIT_FINALIZATION") {
      if (!isPackageOfficer(session, existingPkg)) {
        return NextResponse.json(
          { ok: false, error: "Hanya Procurement Officer (PO) yang ditunjuk yang dapat memfinalisasi dokumen persiapan." },
          { status: 403 },
        );
      }
      if (
        existingPkg.status !== "FINALISASI_DOKUMEN" &&
        existingPkg.status !== "REVISI_DOKUMEN"
      ) {
        return NextResponse.json(
          { ok: false, error: "Paket tidak berada pada tahap Finalisasi Dokumen atau Revisi Dokumen." },
          { status: 400 },
        );
      }

      const finalRksEntry = form.get("finalRksFile");
      const finalKakEntry = form.get("finalKakFile");
      const rawWeightComp = String(form.get("weightComposition") ?? "");
      const rawAdminMatrix = String(form.get("adminEvaluationMatrix") ?? "");
      const rawMatrix = String(form.get("evaluationMatrix") ?? "");
      let parsedWeightComp = existingPkg.weightComposition ?? { ...DEFAULT_WEIGHT_COMPOSITION };
      if (rawWeightComp) {
        try {
          parsedWeightComp = normalizeWeightComposition(JSON.parse(rawWeightComp));
        } catch {
          return NextResponse.json({ ok: false, error: "Format JSON komposisi bobot (Admin/Teknis/Harga) tidak valid." }, { status: 400 });
        }
      }
      const rawMinAdminScore = form.get("minAdminScore");
      const rawMinScore = form.get("minShortlistScore");
      const minAdminScore =
        rawMinAdminScore !== null && String(rawMinAdminScore).trim() !== ""
          ? Number(rawMinAdminScore)
          : (existingPkg.minAdminScore ?? null);
      const minShortlistScore =
        rawMinScore !== null && String(rawMinScore).trim() !== ""
          ? Number(rawMinScore)
          : existingPkg.minShortlistScore;

      let parsedAdminMatrix: ProcurementEvalMatrixRowRecord[] = existingPkg.adminEvaluationMatrix ?? [];
      if (rawAdminMatrix) {
        try {
          parsedAdminMatrix = JSON.parse(rawAdminMatrix) as ProcurementEvalMatrixRowRecord[];
        } catch {
          return NextResponse.json({ ok: false, error: "Format matriks evaluasi administrasi tidak valid." }, { status: 400 });
        }
      } else if (parsedAdminMatrix.length === 0 && existingPkg.adminFormulation) {
        parsedAdminMatrix = buildEvaluationMatrix(existingPkg.adminFormulation);
      }

      let parsedMatrix: ProcurementEvalMatrixRowRecord[] = existingPkg.evaluationMatrix;
      if (rawMatrix) {
        try {
          parsedMatrix = JSON.parse(rawMatrix) as ProcurementEvalMatrixRowRecord[];
        } catch {
          return NextResponse.json({ ok: false, error: "Format matriks evaluasi teknis tidak valid." }, { status: 400 });
        }
      } else if (parsedMatrix.length === 0 && existingPkg.formulation) {
        parsedMatrix = buildEvaluationMatrix(existingPkg.formulation);
      }

      let uploadedFinalRks: ProcurementFileRecord | null = null;
      let uploadedFinalKak: ProcurementFileRecord | null = null;
      try {
        if (finalRksEntry instanceof File && finalRksEntry.size > 0) {
          uploadedFinalRks = toProcurementFile(await saveUploadedFile(finalRksEntry, maxBytes), session.fullName);
        }
        if (finalKakEntry instanceof File && finalKakEntry.size > 0) {
          uploadedFinalKak = toProcurementFile(await saveUploadedFile(finalKakEntry, maxBytes), session.fullName);
        }
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : "Gagal mengunggah dokumen final RKS/KAK." },
          { status: 400 },
        );
      }

      const effectiveFinalRks = uploadedFinalRks ?? existingPkg.finalRksFile ?? existingPkg.rksFile;
      const effectiveFinalKak = uploadedFinalKak ?? existingPkg.finalKakFile ?? existingPkg.kakFile;

      if (!saveDraft) {
        const fieldErrors: string[] = [];
        if (!effectiveFinalRks) fieldErrors.push("Dokumen RKS final wajib tersedia.");
        if (!effectiveFinalKak) fieldErrors.push("Dokumen KAK final wajib tersedia.");
        fieldErrors.push(...validateWeightComposition(parsedWeightComp));
        if (existingPkg.adminFormulation) {
          if (!isMatrixConsistent(parsedAdminMatrix, existingPkg.adminFormulation)) {
            fieldErrors.push("Matriks evaluasi administrasi belum dikonversi atau tidak sesuai formulasi.");
          }
          if (
            minAdminScore === null ||
            !Number.isFinite(minAdminScore) ||
            minAdminScore < 0 ||
            minAdminScore > 100
          ) {
            fieldErrors.push(
              "Nilai minimum administrasi harus berada pada rentang skala 0 sampai 100.",
            );
          }
        } else if (minAdminScore !== null && (!Number.isFinite(minAdminScore) || minAdminScore < 0 || minAdminScore > 100)) {
          fieldErrors.push("Nilai minimum administrasi tidak valid.");
        }
        if (!existingPkg.formulation || !isMatrixConsistent(parsedMatrix, existingPkg.formulation)) {
          fieldErrors.push("Matriks evaluasi teknis belum dikonversi atau tidak sesuai dengan formulasi yang disetujui.");
        }
        if (
          minShortlistScore === null ||
          !Number.isFinite(minShortlistScore) ||
          minShortlistScore < 0 ||
          minShortlistScore > 100
        ) {
          fieldErrors.push(
            "Nilai minimum teknis lolos shortlist harus berada pada rentang skala 0 sampai 100.",
          );
        }
        if (fieldErrors.length > 0) {
          return NextResponse.json(
            {
              ok: false,
              error: fieldErrors.join(" "),
              validationErrors: fieldErrors,
            },
            { status: 400 },
          );
        }
      }

      const result = await mutateStore((data) => {
        const pkg = data.procurementPackages.find((p) => p.id === id);
        if (!pkg) return { status: 404 as const, body: { ok: false, error: "Paket tidak ditemukan." } };

        const now = new Date().toISOString();
        if (!pkg.procurementOfficerId && session.roles.includes("PROCUREMENT_OFFICER")) {
          pkg.procurementOfficerId = session.id;
          pkg.procurementOfficerName = session.fullName;
          pkg.poAssignedAt = now;
          pkg.poAssignedByName = session.fullName;
        }
        if (uploadedFinalRks) pkg.finalRksFile = uploadedFinalRks;
        else if (!pkg.finalRksFile && pkg.rksFile) pkg.finalRksFile = pkg.rksFile;
        if (uploadedFinalKak) pkg.finalKakFile = uploadedFinalKak;
        else if (!pkg.finalKakFile && pkg.kakFile) pkg.finalKakFile = pkg.kakFile;

        pkg.weightComposition = parsedWeightComp;
        pkg.adminEvaluationMatrix = parsedAdminMatrix;
        pkg.evaluationMatrix = parsedMatrix;
        pkg.combinedEvaluationMatrix = buildCombinedEvaluationMatrix({
          weightComposition: parsedWeightComp,
          adminMatrix: parsedAdminMatrix,
          techMatrix: parsedMatrix,
        });
        pkg.minAdminScore = minAdminScore;
        pkg.minShortlistScore = minShortlistScore;

        if (saveDraft) {
          addProcurementHistory(pkg, session.fullName, "SIMPAN_DRAFT_FINALISASI", "PO menyimpan draft finalisasi dokumen & matriks evaluasi admin/teknis.", now);
          return {
            status: 200 as const,
            body: { ok: true, message: "Draft finalisasi dokumen persiapan berhasil disimpan." },
          };
        }

        const nextVer = pkg.finalVersion + 1;
        pkg.finalVersion = nextVer;
        pkg.status = "MENUNGGU_APPROVAL_USER";
        pkg.userReview = {
          decision: "PENDING",
          decidedBy: null,
          decidedByName: null,
          decidedAt: null,
          notes: null,
        };
        pkg.completenessSteps = [];
        pkg.lastRevisionNotes = null;
        pkg.lastRevisionByName = null;

        pkg.docVersions.unshift({
          id: crypto.randomUUID(),
          stage: "FINALISASI",
          versionNo: nextVer,
          rksFile: pkg.finalRksFile,
          kakFile: pkg.finalKakFile,
          adminFormulation: pkg.adminFormulation ?? null,
          formulation: pkg.formulation,
          adminEvaluationMatrix: pkg.adminEvaluationMatrix ?? [],
          evaluationMatrix: pkg.evaluationMatrix,
          minAdminScore: pkg.minAdminScore ?? null,
          minShortlistScore: pkg.minShortlistScore,
          changeNotes: changeNotes || `Finalisasi RKS, KAK & Matriks Evaluasi Admin/Teknis versi v${nextVer}.`,
          submittedAt: now,
          submittedByName: session.fullName,
          outcome: "PENDING",
          outcomeNotes: null,
          outcomeByName: null,
          outcomeAt: null,
        });

        addProcurementHistory(
          pkg,
          session.fullName,
          "SUBMIT_FINALISASI",
          `PO mengajukan dokumen persiapan final v${nextVer} (nilai min. shortlist: ${pkg.minShortlistScore}) untuk konfirmasi Requestor.`,
          now,
        );

        notifyRequestor(
          data,
          pkg,
          `Konfirmasi Dokumen Persiapan ${pkg.packageNo}`,
          `Procurement Officer ${session.fullName} telah memfinalisasi RKS, KAK & Matriks Evaluasi v${nextVer} untuk paket ${pkg.packageNo} (${pkg.title}). Silakan review di List Approval.`,
          "/approvals",
        );

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "PROCUREMENT",
          action: "SUBMIT_FINALIZATION",
          entityType: "PROCUREMENT_PACKAGE",
          entityId: pkg.id,
          newValues: { version: nextVer, minShortlistScore: pkg.minShortlistScore, status: pkg.status },
          notes: `PO mengajukan dokumen persiapan final v${nextVer} paket ${pkg.packageNo}.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: `Dokumen persiapan final v${nextVer} berhasil dikirim ke Requestor (List Approval).`,
          },
        };
      });

      return NextResponse.json(result.body, { status: result.status });
    }

    // -------------------------------------------------------------------------
    // BAGIAN D — Step 37-40: SEND_INVITATION (Pilih Metode Langsung/Tidak Langsung, RFP/RFQ, Jadwal & Undang Vendor)
    // -------------------------------------------------------------------------
    if (action === "SEND_INVITATION") {
      if (!isPrivilegedEproc(session)) {
        return NextResponse.json({ ok: false, error: "Hanya Tim E-Proc yang dapat mengundang vendor." }, { status: 403 });
      }
      if (existingPkg.status !== "SIAP_UNDANG_VENDOR") {
        return NextResponse.json(
          { ok: false, error: "Pengiriman undangan hanya dapat dilakukan saat status Siap Undang Vendor." },
          { status: 400 },
        );
      }

      const methodRaw = String(form.get("procurementMethodType") ?? "");
      if (methodRaw !== "LANGSUNG" && methodRaw !== "TIDAK_LANGSUNG") {
        return NextResponse.json(
          { ok: false, error: "Metode pengadaan wajib dipilih: Penunjukan Langsung atau Tidak Langsung." },
          { status: 400 },
        );
      }
      const isDirect = methodRaw === "LANGSUNG";

      const rawVendorIds = String(form.get("vendorIds") ?? "[]");
      let vendorIds: string[] = [];
      try {
        const arr = JSON.parse(rawVendorIds);
        if (Array.isArray(arr)) vendorIds = Array.from(new Set(arr.map((x) => String(x))));
      } catch {
        return NextResponse.json({ ok: false, error: "Daftar peserta vendor tidak valid." }, { status: 400 });
      }

      const eligibleParts = getEligibleParticipantsForInvitation(existingPkg);
      const selectedParts =
        vendorIds.length > 0
          ? eligibleParts.filter((p) => vendorIds.includes(p.vendorId))
          : eligibleParts;

      const interestDeadlineRaw = String(form.get("interestDeadline") ?? "").trim();
      const qaStartRaw = String(form.get("qaStartAt") ?? "").trim();
      const qaEndRaw = String(form.get("qaEndAt") ?? "").trim();
      const onsiteRaw = String(form.get("onsiteAanwijzingAt") ?? "").trim();
      const onsiteLocation = String(form.get("onsiteLocation") ?? "").trim().slice(0, 300) || null;
      const bidDeadlineRaw = String(form.get("bidDeadline") ?? "").trim();
      const adminOpenRaw = String(form.get("adminOpenAt") ?? "").trim();
      const techOpenRaw = String(form.get("techOpenAt") ?? "").trim();
      const priceOpenRaw = String(form.get("priceOpenAt") ?? "").trim();

      const rfpEntry = form.get("rfpRfqFile");
      let uploadedRfp: ProcurementFileRecord | null = null;
      try {
        if (rfpEntry instanceof File && rfpEntry.size > 0) {
          uploadedRfp = toProcurementFile(await saveUploadedFile(rfpEntry, maxBytes), session.fullName);
        }
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : "File RFP/RFQ tidak valid." },
          { status: 400 },
        );
      }
      const effectiveRfp = uploadedRfp ?? existingPkg.rfpRfqFile ?? null;

      // Step 39: Validasi kelengkapan peserta, jadwal & RFP/RFQ
      const errs: string[] = [];
      if (selectedParts.length === 0) {
        errs.push("Minimal 1 vendor peserta dari Bagian A wajib dikonfirmasi.");
      }
      if (!isDirect && !effectiveRfp) {
        errs.push("Dokumen RFP/RFQ wajib diunggah untuk metode Tidak Langsung.");
      }
      const parseIso = (raw: string, label: string, required: boolean): string | null => {
        if (!raw) {
          if (required) errs.push(`${label} wajib diisi.`);
          return null;
        }
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) {
          errs.push(`${label} tidak valid.`);
          return null;
        }
        return d.toISOString();
      };
      const interestDeadline = parseIso(interestDeadlineRaw, "Batas konfirmasi minat", !isDirect);
      const qaStartAt = parseIso(qaStartRaw, "Jadwal mulai Q&A", !isDirect);
      const qaEndAt = parseIso(qaEndRaw, "Jadwal selesai Q&A", !isDirect);
      const onsiteAanwijzingAt = parseIso(onsiteRaw, "Jadwal Aanwijzing Onsite", false);
      const bidDeadline = parseIso(bidDeadlineRaw, "Batas upload penawaran", true);
      const adminOpenAt = parseIso(adminOpenRaw, "Jadwal buka dokumen Admin", true);
      const techOpenAt = parseIso(techOpenRaw, "Jadwal buka dokumen Teknis", true);
      const priceOpenAt = parseIso(priceOpenRaw, "Jadwal buka dokumen Harga", true);

      if (bidDeadline && new Date(bidDeadline).getTime() <= Date.now()) {
        errs.push("Batas upload penawaran harus lebih besar dari waktu saat ini.");
      }
      if (qaStartAt && qaEndAt && new Date(qaEndAt).getTime() < new Date(qaStartAt).getTime()) {
        errs.push("Jadwal selesai Q&A tidak boleh lebih awal dari jadwal mulai Q&A.");
      }
      if (errs.length > 0) {
        return NextResponse.json({ ok: false, error: errs.join(" "), validationErrors: errs }, { status: 400 });
      }

      const result = await mutateStore((data) => {
        const pkg = data.procurementPackages.find((p) => p.id === id);
        if (!pkg) return { status: 404 as const, body: { ok: false, error: "Paket tidak ditemukan." } };
        const now = new Date().toISOString();
        const cycle = getProcurementCycle(pkg);

        pkg.procurementMethodType = methodRaw;
        if (effectiveRfp) pkg.rfpRfqFile = effectiveRfp;
        pkg.invitationSchedule = {
          interestDeadline,
          qaStartAt,
          qaEndAt,
          onsiteAanwijzingAt,
          onsiteLocation,
          bidDeadline: bidDeadline!,
          adminOpenAt: adminOpenAt!,
          techOpenAt: techOpenAt!,
          priceOpenAt: priceOpenAt!,
        };
        if (onsiteAanwijzingAt || onsiteLocation) {
          pkg.aanwijzingOnsite = {
            heldAt: onsiteAanwijzingAt,
            location: onsiteLocation,
            requestorAttended: false,
            requestorAttendedAt: null,
            notes: "",
          };
        }
        pkg.bidClosedAt = null;
        pkg.adminOpenedAt = null;
        pkg.adminOpenedByName = null;
        pkg.techOpenedAt = null;
        pkg.techOpenedByName = null;
        pkg.priceOpenedAt = null;
        pkg.priceOpenedByName = null;
        pkg.aanwijzingMinutes = null;
        pkg.addendumApprovedAt = null;
        pkg.addendumSteps = [];

        if (!Array.isArray(pkg.invitedVendors)) pkg.invitedVendors = [];
        pkg.invitedVendors = pkg.invitedVendors.filter((inv) => inv.cycleNo !== cycle);
        for (const p of selectedParts) {
          pkg.invitedVendors.push({
            id: crypto.randomUUID(),
            vendorId: p.vendorId,
            vendorCode: p.vendorCode,
            companyName: p.companyName,
            email: p.email,
            cycleNo: cycle,
            invitedAt: now,
            interestStatus: isDirect ? "BERMINAT" : "PENDING",
            respondedAt: isDirect ? now : null,
            declineReason: null,
          });
          notifyVendor(
            data,
            p.email,
            isDirect
              ? `Penunjukan Langsung — Upload Penawaran ${pkg.packageNo}`
              : `Undangan Pengadaan & Aanwijzing ${pkg.packageNo}`,
            isDirect
              ? `Anda ditunjuk langsung pada paket ${pkg.packageNo} (${pkg.title}). Silakan unggah penawaran Admin, Teknis & Harga di Portal Vendor sebelum batas waktu.`
              : `Anda diundang mengikuti pengadaan ${pkg.packageNo} (${pkg.title}). Silakan konfirmasi minat, unduh RKS/KAK/RFP-RFQ, dan ajukan pertanyaan di Q&A Board Portal Vendor.`,
          );
        }

        // Step 37a: Penunjukan Langsung -> langsung ke Step 47 (Penerimaan Penawaran); Tidak Langsung -> Step 40 (Undangan Terkirim)
        pkg.status = isDirect ? "PENERIMAAN_PENAWARAN" : "UNDANGAN_TERKIRIM";

        addProcurementHistory(
          pkg,
          session.fullName,
          isDirect ? "PENUNJUKAN_LANGSUNG_BUKA_PENAWARAN" : "KIRIM_UNDANGAN_VENDOR",
          isDirect
            ? `Memilih metode Penunjukan Langsung untuk ${selectedParts.length} vendor (siklus #${cycle}). Langsung membuka Penerimaan Penawaran.`
            : `Mengirim undangan, RKS, KAK & RFP/RFQ kepada ${selectedParts.length} vendor (siklus #${cycle}) dan mengaktifkan Q&A Board.`,
          now,
        );

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "PROCUREMENT",
          action: "SEND_PROCUREMENT_INVITATION",
          entityType: "PROCUREMENT_PACKAGE",
          entityId: pkg.id,
          newValues: { method: methodRaw, cycle, invitedCount: selectedParts.length, status: pkg.status },
          notes: `Mengirim undangan pengadaan (${methodRaw}) paket ${pkg.packageNo} kepada ${selectedParts.length} vendor.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: isDirect
              ? `Metode Penunjukan Langsung ditetapkan. Tahap Penerimaan Penawaran langsung dibuka untuk ${selectedParts.length} vendor.`
              : `Undangan & dokumen RFP/RFQ berhasil dikirim ke ${selectedParts.length} vendor. Q&A Board aktif.`,
          },
        };
      });

      return NextResponse.json(result.body, { status: result.status });
    }

    // -------------------------------------------------------------------------
    // BAGIAN D — Step 45: PUBLISH_AANWIJZING_MINUTES (Berita Acara Hasil Aanwijzing)
    // -------------------------------------------------------------------------
    if (action === "PUBLISH_AANWIJZING_MINUTES") {
      if (!isPrivilegedEproc(session)) {
        return NextResponse.json({ ok: false, error: "Hanya Tim E-Proc yang dapat menerbitkan Berita Acara Aanwijzing." }, { status: 403 });
      }
      if (existingPkg.status !== "UNDANGAN_TERKIRIM") {
        return NextResponse.json({ ok: false, error: "Berita Acara Aanwijzing hanya dapat diterbitkan saat status Undangan Terkirim." }, { status: 400 });
      }
      const summary = String(form.get("summary") ?? "").trim().slice(0, 2500);
      if (summary.length < 5) {
        return NextResponse.json({ ok: false, error: "Ringkasan Berita Acara Aanwijzing wajib diisi minimal 5 karakter." }, { status: 400 });
      }
      const fileEntry = form.get("minutesFile");
      let minutesFile: ProcurementFileRecord | null = existingPkg.aanwijzingMinutes?.file ?? null;
      try {
        if (fileEntry instanceof File && fileEntry.size > 0) {
          minutesFile = toProcurementFile(await saveUploadedFile(fileEntry, maxBytes), session.fullName);
        }
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : "File Berita Acara tidak valid." },
          { status: 400 },
        );
      }

      const result = await mutateStore((data) => {
        const pkg = data.procurementPackages.find((p) => p.id === id);
        if (!pkg) return { status: 404 as const, body: { ok: false, error: "Paket tidak ditemukan." } };
        const now = new Date().toISOString();
        pkg.aanwijzingMinutes = {
          publishedAt: now,
          publishedByName: session.fullName,
          summary,
          file: minutesFile,
        };
        for (const inv of getCurrentCycleInvitations(pkg)) {
          if (inv.interestStatus === "TIDAK_BERPARTISIPASI") continue;
          notifyVendor(
            data,
            inv.email,
            `Berita Acara Aanwijzing ${pkg.packageNo}`,
            `Tim E-Proc telah menerbitkan Berita Acara Hasil Aanwijzing untuk paket ${pkg.packageNo} (${pkg.title}). Silakan cek di Portal Vendor.`,
          );
        }
        addProcurementHistory(
          pkg,
          session.fullName,
          "TERBITKAN_BERITA_ACARA_AANWIJZING",
          `Menerbitkan Berita Acara Hasil Aanwijzing.`,
          now,
        );
        return {
          status: 200 as const,
          body: { ok: true, message: "Berita Acara Hasil Aanwijzing berhasil diterbitkan ke seluruh peserta." },
        };
      });

      return NextResponse.json(result.body, { status: result.status });
    }

    // -------------------------------------------------------------------------
    // BAGIAN D — Step 46a: SUBMIT_ADDENDUM (Susun Addendum RKS/KAK & Ajukan Approval)
    // -------------------------------------------------------------------------
    if (action === "SUBMIT_ADDENDUM") {
      if (!isPrivilegedEproc(session)) {
        return NextResponse.json({ ok: false, error: "Hanya Tim E-Proc yang dapat mengajukan Addendum RKS/KAK." }, { status: 403 });
      }
      if (existingPkg.status !== "UNDANGAN_TERKIRIM" && existingPkg.status !== "REVISI_ADDENDUM") {
        return NextResponse.json(
          { ok: false, error: "Addendum hanya dapat diajukan saat status Undangan Terkirim atau Revisi Addendum." },
          { status: 400 },
        );
      }

      const addendumNotes = String(form.get("addendumNotes") ?? "").trim().slice(0, 1500);
      if (addendumNotes.length < 5) {
        return NextResponse.json({ ok: false, error: "Uraian perubahan Addendum wajib diisi minimal 5 karakter." }, { status: 400 });
      }

      const rksEntry = form.get("addendumRksFile");
      const kakEntry = form.get("addendumKakFile");
      let uploadedRks: ProcurementFileRecord | null = null;
      let uploadedKak: ProcurementFileRecord | null = null;
      try {
        if (rksEntry instanceof File && rksEntry.size > 0) {
          uploadedRks = toProcurementFile(await saveUploadedFile(rksEntry, maxBytes), session.fullName);
        }
        if (kakEntry instanceof File && kakEntry.size > 0) {
          uploadedKak = toProcurementFile(await saveUploadedFile(kakEntry, maxBytes), session.fullName);
        }
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : "File Addendum RKS/KAK tidak valid." },
          { status: 400 },
        );
      }

      const effectiveRks = uploadedRks ?? existingPkg.addendumRksFile ?? null;
      const effectiveKak = uploadedKak ?? existingPkg.addendumKakFile ?? null;
      if (!effectiveRks && !effectiveKak) {
        return NextResponse.json(
          { ok: false, error: "Unggah minimal satu dokumen Addendum (RKS dan/atau KAK baru)." },
          { status: 400 },
        );
      }

      const bidDeadlineRaw = String(form.get("bidDeadline") ?? "").trim();
      const adminOpenRaw = String(form.get("adminOpenAt") ?? "").trim();
      const techOpenRaw = String(form.get("techOpenAt") ?? "").trim();
      const priceOpenRaw = String(form.get("priceOpenAt") ?? "").trim();
      const curSched = existingPkg.invitationSchedule;
      const proposedSchedule = {
        bidDeadline: bidDeadlineRaw ? new Date(bidDeadlineRaw).toISOString() : (curSched?.bidDeadline ?? new Date(Date.now() + 3 * 86400000).toISOString()),
        adminOpenAt: adminOpenRaw ? new Date(adminOpenRaw).toISOString() : (curSched?.adminOpenAt ?? new Date(Date.now() + 4 * 86400000).toISOString()),
        techOpenAt: techOpenRaw ? new Date(techOpenRaw).toISOString() : (curSched?.techOpenAt ?? new Date(Date.now() + 5 * 86400000).toISOString()),
        priceOpenAt: priceOpenRaw ? new Date(priceOpenRaw).toISOString() : (curSched?.priceOpenAt ?? new Date(Date.now() + 6 * 86400000).toISOString()),
      };

      const result = await mutateStore((data) => {
        const pkg = data.procurementPackages.find((p) => p.id === id);
        if (!pkg) return { status: 404 as const, body: { ok: false, error: "Paket tidak ditemukan." } };
        const now = new Date().toISOString();
        const nextVer = (pkg.addendumVersion ?? 0) + 1;
        pkg.addendumVersion = nextVer;
        if (effectiveRks) pkg.addendumRksFile = effectiveRks;
        if (effectiveKak) pkg.addendumKakFile = effectiveKak;
        pkg.addendumNotes = addendumNotes;
        pkg.addendumProposedSchedule = proposedSchedule;
        pkg.addendumSteps = buildProcurementApprovalSteps(data);
        pkg.addendumApprovedAt = null;
        pkg.status = "MENUNGGU_APPROVAL_ADDENDUM";
        pkg.lastRevisionNotes = null;
        pkg.lastRevisionByName = null;

        pkg.docVersions.unshift({
          id: crypto.randomUUID(),
          stage: "ADDENDUM",
          versionNo: nextVer,
          rksFile: effectiveRks ?? pkg.finalRksFile,
          kakFile: effectiveKak ?? pkg.finalKakFile,
          formulation: pkg.formulation,
          evaluationMatrix: pkg.evaluationMatrix,
          minShortlistScore: pkg.minShortlistScore,
          changeNotes: addendumNotes,
          submittedAt: now,
          submittedByName: session.fullName,
          outcome: "PENDING",
          outcomeNotes: null,
          outcomeByName: null,
          outcomeAt: null,
        });

        addProcurementHistory(
          pkg,
          session.fullName,
          "AJUKAN_APPROVAL_ADDENDUM",
          `Mengajukan Addendum RKS/KAK v${nextVer} ke List Approval. Catatan: ${addendumNotes}`,
          now,
        );
        notifyApproversForLevel(
          data,
          pkg.addendumSteps[0],
          `Approval Addendum RKS/KAK ${pkg.packageNo}`,
          `${session.fullName} mengajukan Addendum RKS/KAK v${nextVer} untuk paket ${pkg.packageNo} (${pkg.title}). Silakan review di List Approval.`,
        );
        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "PROCUREMENT",
          action: "SUBMIT_PROCUREMENT_ADDENDUM",
          entityType: "PROCUREMENT_PACKAGE",
          entityId: pkg.id,
          newValues: { addendumVersion: nextVer, status: pkg.status },
          notes: `Mengajukan Addendum RKS/KAK v${nextVer} paket ${pkg.packageNo}.`,
        });

        return {
          status: 200 as const,
          body: { ok: true, message: `Addendum RKS/KAK v${nextVer} berhasil diajukan ke List Approval.` },
        };
      });

      return NextResponse.json(result.body, { status: result.status });
    }

    return NextResponse.json({ ok: false, error: "Aksi multipart tidak dikenali." }, { status: 400 });
  }

  // -------------------------------------------------------------------------
  // JSON actions (Bagian A & Penunjukan PO Bagian C)
  // -------------------------------------------------------------------------
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== "string") {
    return NextResponse.json({ ok: false, error: "Payload aksi tidak valid." }, { status: 400 });
  }

  const action = body.action;

  const result = await mutateStore((data) => {
    const pkg = data.procurementPackages.find((p) => p.id === id);
    if (!pkg) {
      return { status: 404 as const, body: { ok: false, error: "Paket pengadaan tidak ditemukan." } };
    }

    applyDeadlineClosure(data, pkg);
    const now = new Date().toISOString();

    // -----------------------------------------------------------------------
    // Step 3a & 3b: Pengadaan Tertutup -> Pilih vendor langsung tanpa prakualifikasi
    // -----------------------------------------------------------------------
    if (action === "SELECT_CLOSED_VENDORS") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat memilih vendor." } };
      }
      if (pkg.isOpen) {
        return { status: 400 as const, body: { ok: false, error: "Paket ini adalah Pengadaan Terbuka dan wajib melalui prakualifikasi." } };
      }
      if (pkg.status !== "SELEKSI_VENDOR") {
        return { status: 400 as const, body: { ok: false, error: "Seleksi vendor tertutup hanya dapat dilakukan saat status Seleksi Vendor." } };
      }

      const vendorIds = Array.isArray(body.vendorIds)
        ? body.vendorIds.map((v) => String(v))
        : [];
      const uniqueIds = Array.from(new Set(vendorIds));
      if (uniqueIds.length === 0) {
        return { status: 400 as const, body: { ok: false, error: "Pilih minimal 1 vendor aktif dari database vendor." } };
      }

      const selectedVendors = uniqueIds
        .map((vid) => data.vendors.find((v) => v.id === vid && v.status === "ACTIVE"))
        .filter((v): v is NonNullable<typeof v> => Boolean(v));
      if (selectedVendors.length === 0) {
        return { status: 400 as const, body: { ok: false, error: "Tidak ada vendor aktif valid yang dipilih." } };
      }

      pkg.participants = selectedVendors.map((v) => ({
        id: crypto.randomUUID(),
        vendorId: v.id,
        vendorCode: v.vendorCode,
        companyName: v.companyName,
        email: v.email,
        categories: [...v.categories],
        source: "DIRECT",
        round: 1,
        invitedAt: now,
        submittedAt: null,
        documents: [],
        result: "LOLOS",
        resultNotes: "Dipilih langsung (pengadaan tertutup tanpa prakualifikasi).",
        autoDisqualified: false,
        evaluatedAt: now,
        evaluatedByName: session.fullName,
      }));
      pkg.vendorSelectionCompletedAt = now;
      pkg.status = "PENYUSUNAN_DOKUMEN";

      addProcurementHistory(
        pkg,
        session.fullName,
        "SIMPAN_VENDOR_TERTUTUP",
        `Memilih ${selectedVendors.length} vendor untuk pengadaan tertutup tanpa prakualifikasi. Lanjut ke Penyusunan Dokumen.`,
        now,
      );

      notifyRequestor(
        data,
        pkg,
        `Tugas Penyusunan Dokumen RKS & KAK (${pkg.packageNo})`,
        `Daftar vendor untuk paket ${pkg.packageNo} (${pkg.title}) telah ditetapkan. Silakan susun dokumen RKS, KAK, dan formulasi penilaian teknis di menu Pengadaan.`,
        `/procurement`,
      );

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PROCUREMENT",
        action: "SELECT_CLOSED_VENDORS",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: { vendorCount: selectedVendors.length, status: pkg.status },
        notes: `Menyimpan ${selectedVendors.length} vendor terpilih (tertutup) paket ${pkg.packageNo}.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `${selectedVendors.length} vendor terpilih disimpan. Tugas penyusunan RKS/KAK dikirim ke Requestor.`,
        },
      };
    }

    // -----------------------------------------------------------------------
    // Step 4, 5, 6: Pengadaan Terbuka -> Konfigurasi dokumen & kirim permintaan RFI & Prakualifikasi
    // -----------------------------------------------------------------------
    if (action === "START_PREQUAL") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menerbitkan RFI & Prakualifikasi." } };
      }
      if (!pkg.isOpen) {
        return { status: 400 as const, body: { ok: false, error: "Prakualifikasi hanya untuk Pengadaan Terbuka." } };
      }
      if (pkg.status !== "SELEKSI_VENDOR" && pkg.status !== "PRAKUALIFIKASI_ULANG") {
        return { status: 400 as const, body: { ok: false, error: "Prakualifikasi hanya dapat dimulai pada status Seleksi Vendor atau Prakualifikasi Ulang." } };
      }

      const rawReqs = Array.isArray(body.requirements) ? body.requirements : [];
      const requirements = rawReqs
        .map((r) => {
          const obj = (r ?? {}) as Record<string, unknown>;
          return {
            id: typeof obj.id === "string" && obj.id ? obj.id : crypto.randomUUID(),
            name: String(obj.name ?? "").trim().slice(0, 120),
            description: String(obj.description ?? "").trim().slice(0, 400),
            isMandatory: Boolean(obj.isMandatory),
          };
        })
        .filter((r) => r.name.length > 0);

      if (!requirements.some((r) => r.isMandatory)) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Minimal 1 dokumen persyaratan wajib harus ditentukan." },
        };
      }

      const registrationDate = String(body.registrationDate ?? "").trim();
      const uploadDeadlineRaw = String(body.uploadDeadline ?? "").trim();
      if (!registrationDate) {
        return { status: 400 as const, body: { ok: false, error: "Tanggal pendaftaran wajib diisi." } };
      }
      const deadlineDate = new Date(uploadDeadlineRaw);
      if (!uploadDeadlineRaw || Number.isNaN(deadlineDate.getTime()) || deadlineDate.getTime() <= Date.now()) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Batas waktu upload dokumen wajib diisi dan harus lebih besar dari waktu saat ini." },
        };
      }

      const vendorIds = Array.isArray(body.vendorIds)
        ? Array.from(new Set(body.vendorIds.map((v) => String(v))))
        : [];
      const invitedVendors = vendorIds
        .map((vid) => data.vendors.find((v) => v.id === vid && v.status === "ACTIVE"))
        .filter((v): v is NonNullable<typeof v> => Boolean(v));

      pkg.requirements = requirements;
      pkg.registrationDate = registrationDate;
      pkg.uploadDeadline = deadlineDate.toISOString();
      pkg.announcedAt = now;
      pkg.uploadClosedAt = null;
      pkg.status = "PRAKUALIFIKASI";

      // Tambahkan vendor yang diundang pada putaran saat ini
      for (const v of invitedVendors) {
        const existsInRound = pkg.participants.some(
          (p) => p.vendorId === v.id && p.round === pkg.prequalRound,
        );
        if (!existsInRound) {
          pkg.participants.push({
            id: crypto.randomUUID(),
            vendorId: v.id,
            vendorCode: v.vendorCode,
            companyName: v.companyName,
            email: v.email,
            categories: [...v.categories],
            source: "INVITED",
            round: pkg.prequalRound,
            invitedAt: now,
            submittedAt: null,
            documents: [],
            result: "PENDING",
            resultNotes: null,
            autoDisqualified: false,
            evaluatedAt: null,
            evaluatedByName: null,
          });
        }
        notifyVendor(
          data,
          v.email,
          `Permintaan RFI & Prakualifikasi ${pkg.packageNo} (Putaran ${pkg.prequalRound})`,
          `Anda diundang mengikuti prakualifikasi paket ${pkg.packageNo} (${pkg.title}). Silakan unggah dokumen persyaratan di menu Profil Vendor sebelum batas waktu ${deadlineDate.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB.`,
        );
      }

      // Notifikasi pengumuman ke seluruh vendor aktif lainnya (jika tidak ada yang dipilih khusus pun, pengumuman tetap terbit)
      const invitedSet = new Set(invitedVendors.map((v) => v.id));
      for (const v of data.vendors) {
        if (v.status !== "ACTIVE" || invitedSet.has(v.id)) continue;
        notifyVendor(
          data,
          v.email,
          `Pengumuman Prakualifikasi Terbuka ${pkg.packageNo}`,
          `Pengadaan terbuka ${pkg.packageNo} (${pkg.title}) telah dibuka untuk pendaftaran & upload dokumen prakualifikasi hingga ${deadlineDate.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB di menu Profil Vendor.`,
        );
      }

      addProcurementHistory(
        pkg,
        session.fullName,
        "TERBITKAN_PRAKUALIFIKASI",
        `Menerbitkan RFI & Prakualifikasi putaran #${pkg.prequalRound} (${requirements.length} dokumen persyaratan, ${invitedVendors.length} vendor diundang langsung).`,
        now,
      );

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PROCUREMENT",
        action: "START_PREQUAL",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: {
          round: pkg.prequalRound,
          requirementCount: requirements.length,
          invitedCount: invitedVendors.length,
          uploadDeadline: pkg.uploadDeadline,
        },
        notes: `Menerbitkan pengumuman RFI & Prakualifikasi putaran #${pkg.prequalRound} paket ${pkg.packageNo}.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Pengumuman RFI & Prakualifikasi putaran #${pkg.prequalRound} diterbitkan dan notifikasi dikirim ke vendor.`,
        },
      };
    }

    // -----------------------------------------------------------------------
    // Step 10 (operasional): Tutup upload prakualifikasi & gugurkan vendor yang belum submit
    // -----------------------------------------------------------------------
    if (action === "CLOSE_PREQUAL_UPLOAD") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menutup sesi upload." } };
      }
      if (pkg.status !== "PRAKUALIFIKASI") {
        return { status: 400 as const, body: { ok: false, error: "Paket tidak sedang pada status Prakualifikasi." } };
      }
      if (pkg.uploadClosedAt) {
        return { status: 200 as const, body: { ok: true, message: "Upload prakualifikasi sudah ditutup." } };
      }

      pkg.uploadClosedAt = now;
      let autoCount = 0;
      for (const p of pkg.participants) {
        if (p.round !== pkg.prequalRound || p.submittedAt || p.result !== "PENDING") continue;
        p.result = "GUGUR";
        p.autoDisqualified = true;
        p.resultNotes = "Tidak mengunggah dokumen persyaratan hingga penutupan upload.";
        p.evaluatedAt = now;
        p.evaluatedByName = "Sistem";
        autoCount += 1;
        notifyVendor(
          data,
          p.email,
          `Gugur Prakualifikasi ${pkg.packageNo}`,
          `Sesi upload dokumen prakualifikasi paket ${pkg.packageNo} (${pkg.title}) telah ditutup. ${p.companyName} dinyatakan gugur karena belum mengunggah dokumen persyaratan.`,
        );
      }

      addProcurementHistory(
        pkg,
        session.fullName,
        "TUTUP_UPLOAD_PRAKUALIFIKASI",
        `Menutup sesi upload prakualifikasi putaran #${pkg.prequalRound}${autoCount > 0 ? ` (${autoCount} vendor belum submit otomatis gugur)` : ""}.`,
        now,
      );

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Sesi upload ditutup.${autoCount > 0 ? ` ${autoCount} vendor yang belum submit otomatis gugur.` : ""}`,
        },
      };
    }

    // -----------------------------------------------------------------------
    // Step 11, 13, 13a: Evaluasi dokumen prakualifikasi per vendor
    // -----------------------------------------------------------------------
    if (action === "EVALUATE_VENDOR") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menilai prakualifikasi vendor." } };
      }
      if (pkg.status !== "PRAKUALIFIKASI") {
        return { status: 400 as const, body: { ok: false, error: "Penilaian vendor hanya dapat dilakukan saat status Prakualifikasi." } };
      }

      const participantId = String(body.participantId ?? "");
      const evalResult = String(body.result ?? "");
      const notes = String(body.notes ?? "").trim().slice(0, 1000);

      if (evalResult !== "LOLOS" && evalResult !== "GUGUR") {
        return { status: 400 as const, body: { ok: false, error: "Hasil evaluasi harus LOLOS atau GUGUR." } };
      }
      if (evalResult === "GUGUR" && notes.length < 5) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Alasan gugur wajib diisi oleh Tim E-Proc (minimal 5 karakter)." },
        };
      }

      const participant = pkg.participants.find(
        (p) => p.id === participantId && p.round === pkg.prequalRound,
      );
      if (!participant) {
        return { status: 404 as const, body: { ok: false, error: "Peserta vendor tidak ditemukan pada putaran ini." } };
      }
      if (!participant.submittedAt) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Vendor ini belum mengunggah dokumen persyaratan." },
        };
      }

      participant.result = evalResult;
      participant.resultNotes = notes || (evalResult === "LOLOS" ? "Dokumen lengkap dan sesuai." : null);
      participant.autoDisqualified = false;
      participant.evaluatedAt = now;
      participant.evaluatedByName = session.fullName;

      if (evalResult === "GUGUR") {
        notifyVendor(
          data,
          participant.email,
          `Hasil Prakualifikasi ${pkg.packageNo}: Gugur`,
          `Berdasarkan hasil evaluasi prakualifikasi paket ${pkg.packageNo} (${pkg.title}), ${participant.companyName} dinyatakan GUGUR. Alasan: ${notes}`,
        );
      } else {
        notifyVendor(
          data,
          participant.email,
          `Hasil Prakualifikasi ${pkg.packageNo}: Lolos Prakualifikasi`,
          `Selamat, ${participant.companyName} dinyatakan LOLOS PRAKUALIFIKASI pada paket ${pkg.packageNo} (${pkg.title}).`,
        );
      }

      addProcurementHistory(
        pkg,
        session.fullName,
        "EVALUASI_VENDOR",
        `Menilai ${participant.companyName}: ${evalResult}${notes ? ` (${notes})` : ""}.`,
        now,
      );

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PROCUREMENT",
        action: "EVALUATE_PREQUAL_VENDOR",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: { vendorId: participant.vendorId, result: evalResult, notes },
        notes: `Evaluasi prakualifikasi ${participant.companyName} pada ${pkg.packageNo}: ${evalResult}.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Hasil evaluasi ${participant.companyName} (${evalResult}) tersimpan.`,
        },
      };
    }

    // -----------------------------------------------------------------------
    // Step 14, 15, 15a, 16: Finalisasi hasil prakualifikasi putaran saat ini
    // -----------------------------------------------------------------------
    if (action === "FINALIZE_PREQUAL") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menetapkan hasil prakualifikasi." } };
      }
      if (pkg.status !== "PRAKUALIFIKASI") {
        return { status: 400 as const, body: { ok: false, error: "Paket tidak sedang pada status Prakualifikasi." } };
      }

      const roundParticipants = pkg.participants.filter((p) => p.round === pkg.prequalRound);
      const pendingSubmitted = roundParticipants.filter((p) => p.submittedAt && p.result === "PENDING");
      if (pendingSubmitted.length > 0) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Masih ada ${pendingSubmitted.length} vendor yang sudah submit namun belum dinilai.`,
          },
        };
      }

      // Jika belum ditutup dan masih ada vendor yang belum submit, pastikan upload sudah ditutup atau tutup otomatis
      if (!isUploadWindowClosed(pkg)) {
        const unsubmitted = roundParticipants.filter((p) => !p.submittedAt);
        if (unsubmitted.length > 0) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: "Batas waktu upload belum berakhir dan masih ada vendor yang belum submit. Tutup sesi upload terlebih dahulu atau tunggu hingga batas waktu berakhir.",
            },
          };
        }
        pkg.uploadClosedAt = now;
      }

      const passedVendors = roundParticipants.filter((p) => p.result === "LOLOS");
      const minPassed = getMinPassedVendors(data);
      const repeatReason = String(body.repeatReason ?? "").trim().slice(0, 500);

      if (passedVendors.length < minPassed) {
        const reason =
          repeatReason ||
          `Jumlah vendor lolos (${passedVendors.length}) kurang dari minimum yang dipersyaratkan (${minPassed}).`;
        pkg.prequalRounds.unshift({
          round: pkg.prequalRound,
          reason,
          passedCount: passedVendors.length,
          decidedAt: now,
          decidedByName: session.fullName,
        });
        pkg.prequalRound += 1;
        pkg.status = "PRAKUALIFIKASI_ULANG";
        pkg.announcedAt = null;
        pkg.uploadClosedAt = null;

        addProcurementHistory(
          pkg,
          session.fullName,
          "PRAKUALIFIKASI_ULANG",
          `Putaran #${pkg.prequalRound - 1} tidak memenuhi minimum vendor (${passedVendors.length}/${minPassed}). Alasan: ${reason}`,
          now,
        );

        notifyEprocTeam(
          data,
          `Prakualifikasi Ulang ${pkg.packageNo}`,
          `Paket ${pkg.packageNo} (${pkg.title}) masuk status Prakualifikasi Ulang (putaran #${pkg.prequalRound}) karena jumlah vendor lolos (${passedVendors.length}) kurang dari minimum (${minPassed}).`,
          `/procurement`,
        );

        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: session.roles.join(","),
          ipAddress,
          module: "PROCUREMENT",
          action: "PREQUAL_REPEAT",
          entityType: "PROCUREMENT_PACKAGE",
          entityId: pkg.id,
          newValues: { nextRound: pkg.prequalRound, passedCount: passedVendors.length, minPassed, reason },
          notes: `Prakualifikasi ulang paket ${pkg.packageNo} (putaran #${pkg.prequalRound}).`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message: `Vendor lolos (${passedVendors.length}) kurang dari minimum (${minPassed}). Status menjadi Prakualifikasi Ulang (putaran #${pkg.prequalRound}).`,
          },
        };
      }

      // Memenuhi minimum -> Step 16: Buat tugas penyusunan dokumen & notifikasi Requestor
      pkg.vendorSelectionCompletedAt = now;
      pkg.status = "PENYUSUNAN_DOKUMEN";

      addProcurementHistory(
        pkg,
        session.fullName,
        "PRAKUALIFIKASI_SELESAI",
        `${passedVendors.length} vendor Lolos Prakualifikasi (min. ${minPassed}). Tugas penyusunan RKS, KAK & formulasi dibuat untuk Requestor.`,
        now,
      );

      notifyRequestor(
        data,
        pkg,
        `Tugas Penyusunan Dokumen RKS & KAK (${pkg.packageNo})`,
        `Prakualifikasi paket ${pkg.packageNo} (${pkg.title}) telah selesai dengan ${passedVendors.length} vendor lolos. Silakan susun dokumen RKS, KAK, dan formulasi penilaian teknis di menu Pengadaan.`,
        `/procurement`,
      );

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PROCUREMENT",
        action: "FINALIZE_PREQUAL_PASSED",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: { passedCount: passedVendors.length, status: pkg.status },
        notes: `Prakualifikasi paket ${pkg.packageNo} selesai (${passedVendors.length} vendor lolos).`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Prakualifikasi selesai (${passedVendors.length} vendor lolos). Paket lanjut ke tahap Penyusunan Dokumen.`,
        },
      };
    }

    // -----------------------------------------------------------------------
    // Step 25 & 26: Tunjuk Procurement Officer (PO) — Prasyarat HPS disetujui
    // -----------------------------------------------------------------------
    if (action === "ASSIGN_PO") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menunjuk Procurement Officer." } };
      }
      if (pkg.status !== "FINALISASI_DOKUMEN") {
        return {
          status: 400 as const,
          body: { ok: false, error: "Penunjukan Procurement Officer hanya dapat dilakukan saat status Finalisasi Dokumen." },
        };
      }

      const hps = data.hpsDocuments.find((h) => h.prId === pkg.prId);
      if (!hps || hps.status !== "APPROVED_LOCKED") {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error:
              "Prasyarat belum terpenuhi: HPS untuk PR ini harus sudah disetujui dan terkunci di Repository HPS sebelum menunjuk Procurement Officer (PO).",
          },
        };
      }

      const officerId = String(body.procurementOfficerId ?? "");
      const officer = data.users.find(
        (u) =>
          u.id === officerId &&
          u.status === "ACTIVE" &&
          (u.roles.includes("PROCUREMENT_OFFICER") || u.roles.includes("EPROC_TEAM")),
      );
      if (!officer) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Procurement Officer yang dipilih tidak aktif atau tidak memiliki role Procurement Officer / Tim E-Proc." },
        };
      }

      pkg.procurementOfficerId = officer.id;
      pkg.procurementOfficerName = officer.fullName;
      pkg.poAssignedAt = now;
      pkg.poAssignedByName = session.fullName;

      // Auto-populate draft final RKS/KAK & matriks evaluasi admin & teknis dari formulasi yang sudah terkunci
      if (!pkg.finalRksFile && pkg.rksFile) pkg.finalRksFile = pkg.rksFile;
      if (!pkg.finalKakFile && pkg.kakFile) pkg.finalKakFile = pkg.kakFile;
      if ((!pkg.adminEvaluationMatrix || pkg.adminEvaluationMatrix.length === 0) && pkg.adminFormulation) {
        pkg.adminEvaluationMatrix = buildEvaluationMatrix(pkg.adminFormulation);
      }
      if (pkg.evaluationMatrix.length === 0 && pkg.formulation) {
        pkg.evaluationMatrix = buildEvaluationMatrix(pkg.formulation);
      }
      if (!pkg.weightComposition) {
        pkg.weightComposition = { ...DEFAULT_WEIGHT_COMPOSITION };
      }
      pkg.combinedEvaluationMatrix = buildCombinedEvaluationMatrix({
        weightComposition: pkg.weightComposition,
        adminMatrix: pkg.adminEvaluationMatrix ?? [],
        techMatrix: pkg.evaluationMatrix,
      });

      addProcurementHistory(
        pkg,
        session.fullName,
        "TUNJUK_PO",
        `Menunjuk ${officer.fullName} sebagai Procurement Officer (PO) untuk finalisasi dokumen persiapan (HPS ${hps.hpsNumber} telah disetujui).`,
        now,
      );

      notifyOfficer(
        data,
        pkg,
        `Penugasan Procurement Officer: ${pkg.packageNo}`,
        `Anda ditunjuk oleh ${session.fullName} sebagai Procurement Officer untuk memfinalisasi dokumen RKS, KAK, dan matriks evaluasi paket ${pkg.packageNo} (${pkg.title}).`,
        `/procurement`,
      );

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PROCUREMENT",
        action: "ASSIGN_PO",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: { procurementOfficerId: officer.id, hpsNumber: hps.hpsNumber },
        notes: `Menunjuk ${officer.fullName} sebagai PO untuk paket ${pkg.packageNo}.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `${officer.fullName} berhasil ditunjuk sebagai Procurement Officer dan notifikasi telah dikirim.`,
        },
      };
    }

    // -----------------------------------------------------------------------
    // BAGIAN D — Step 44: ANSWER_QA (Tim E-Proc jawab pertanyaan di Q&A Board)
    // -----------------------------------------------------------------------
    if (action === "ANSWER_QA") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menjawab Q&A Board." } };
      }
      const qaId = String(body.qaId ?? "");
      const answer = String(body.answer ?? "").trim().slice(0, 2000);
      if (!qaId || answer.length < 3) {
        return { status: 400 as const, body: { ok: false, error: "Jawaban Q&A wajib diisi minimal 3 karakter." } };
      }
      const qa = (pkg.qaBoard ?? []).find((q) => q.id === qaId);
      if (!qa) {
        return { status: 404 as const, body: { ok: false, error: "Pertanyaan Q&A tidak ditemukan." } };
      }
      qa.answer = answer;
      qa.answeredByName = session.fullName;
      qa.answeredAt = now;
      addProcurementHistory(
        pkg,
        session.fullName,
        "JAWAB_QA_BOARD",
        `Menjawab pertanyaan Q&A dari ${qa.vendorName}.`,
        now,
      );
      for (const inv of getCurrentCycleInvitations(pkg)) {
        if (inv.interestStatus === "TIDAK_BERPARTISIPASI") continue;
        notifyVendor(
          data,
          inv.email,
          `Jawaban Q&A Board ${pkg.packageNo}`,
          `Tim E-Proc telah menjawab pertanyaan pada Q&A Board paket ${pkg.packageNo} (${pkg.title}). Silakan cek di Portal Vendor.`,
        );
      }
      return { status: 200 as const, body: { ok: true, message: "Jawaban Q&A berhasil dipublikasikan ke seluruh peserta." } };
    }

    // -----------------------------------------------------------------------
    // BAGIAN D — Step 44 / 44a: Catat Aanwijzing Onsite & Kehadiran Requestor
    // -----------------------------------------------------------------------
    if (action === "RECORD_ONSITE_AANWIJZING") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat mencatat Aanwijzing Onsite." } };
      }
      const location = String(body.location ?? "").trim().slice(0, 300) || null;
      const heldAtRaw = String(body.heldAt ?? "").trim();
      const notes = String(body.notes ?? "").trim().slice(0, 1500);
      pkg.aanwijzingOnsite = {
        heldAt: heldAtRaw ? new Date(heldAtRaw).toISOString() : (pkg.aanwijzingOnsite?.heldAt ?? now),
        location: location ?? pkg.aanwijzingOnsite?.location ?? null,
        requestorAttended: pkg.aanwijzingOnsite?.requestorAttended ?? false,
        requestorAttendedAt: pkg.aanwijzingOnsite?.requestorAttendedAt ?? null,
        notes,
      };
      addProcurementHistory(
        pkg,
        session.fullName,
        "CATAT_AANWIJZING_ONSITE",
        `Mencatat pelaksanaan Aanwijzing Onsite${location ? ` di ${location}` : ""}.`,
        now,
      );
      return { status: 200 as const, body: { ok: true, message: "Catatan Aanwijzing Onsite tersimpan." } };
    }

    if (action === "REQUESTOR_ATTEND_AANWIJZING") {
      if (!isPackageRequestor(session, pkg)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Requestor paket yang dapat mengonfirmasi kehadiran Aanwijzing Onsite." } };
      }
      pkg.aanwijzingOnsite = {
        heldAt: pkg.aanwijzingOnsite?.heldAt ?? pkg.invitationSchedule?.onsiteAanwijzingAt ?? now,
        location: pkg.aanwijzingOnsite?.location ?? pkg.invitationSchedule?.onsiteLocation ?? null,
        requestorAttended: true,
        requestorAttendedAt: now,
        notes: pkg.aanwijzingOnsite?.notes ?? "",
      };
      addProcurementHistory(
        pkg,
        session.fullName,
        "KEHADIRAN_AANWIJZING_REQUESTOR",
        `Requestor ${session.fullName} mengonfirmasi kehadiran pada Aanwijzing Onsite bersama Vendor.`,
        now,
      );
      return { status: 200 as const, body: { ok: true, message: "Kehadiran Anda pada Aanwijzing Onsite tercatat." } };
    }

    // -----------------------------------------------------------------------
    // BAGIAN D — Step 46 (Tidak perlu Addendum) -> Buka Penerimaan Penawaran (Step 47)
    // -----------------------------------------------------------------------
    if (action === "SKIP_ADDENDUM_TO_BIDDING") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat membuka tahap Penerimaan Penawaran." } };
      }
      if (pkg.status !== "UNDANGAN_TERKIRIM") {
        return { status: 400 as const, body: { ok: false, error: "Paket tidak sedang pada status Undangan Terkirim." } };
      }
      if (!pkg.aanwijzingMinutes) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Terbitkan Berita Acara Hasil Aanwijzing (Step 45) terlebih dahulu sebelum lanjut ke Penerimaan Penawaran." },
        };
      }
      pkg.status = "PENERIMAAN_PENAWARAN";
      pkg.bidClosedAt = null;
      for (const inv of getCurrentCycleInvitations(pkg)) {
        if (inv.interestStatus === "TIDAK_BERPARTISIPASI") continue;
        notifyVendor(
          data,
          inv.email,
          `Penerimaan Penawaran Dibuka: ${pkg.packageNo}`,
          `Tahap Aanwijzing paket ${pkg.packageNo} (${pkg.title}) selesai tanpa addendum. Silakan unggah dokumen penawaran Administrasi, Teknis & Harga di Portal Vendor sebelum batas waktu.`,
        );
      }
      addProcurementHistory(
        pkg,
        session.fullName,
        "BUKA_PENERIMAAN_PENAWARAN",
        `Tidak ada addendum RKS/KAK. Tahap Penerimaan Penawaran dibuka untuk peserta.`,
        now,
      );
      return {
        status: 200 as const,
        body: { ok: true, message: "Tidak ada addendum. Tahap Penerimaan Penawaran kini dibuka untuk vendor." },
      };
    }

    // -----------------------------------------------------------------------
    // BAGIAN E — Step 51: Tutup Penerimaan Penawaran -> Status 'Penawaran Ditutup'
    // -----------------------------------------------------------------------
    if (action === "CLOSE_BID_SUBMISSION") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menutup penerimaan penawaran." } };
      }
      if (pkg.status !== "PENERIMAAN_PENAWARAN") {
        return { status: 400 as const, body: { ok: false, error: "Paket tidak sedang pada tahap Penerimaan Penawaran." } };
      }
      pkg.bidClosedAt = now;
      pkg.status = "PENAWARAN_DITUTUP";
      const bidCount = getCurrentCycleBids(pkg).length;
      addProcurementHistory(
        pkg,
        session.fullName,
        "TUTUP_PENERIMAAN_PENAWARAN",
        `Menutup penerimaan penawaran siklus #${getProcurementCycle(pkg)} (${bidCount} penawaran masuk). Status: Penawaran Ditutup.`,
        now,
      );
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PROCUREMENT",
        action: "CLOSE_BID_SUBMISSION",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: { bidCount, status: pkg.status },
        notes: `Menutup penerimaan penawaran paket ${pkg.packageNo} (${bidCount} penawaran masuk).`,
      });
      return {
        status: 200 as const,
        body: { ok: true, message: `Penerimaan penawaran ditutup (${bidCount} penawaran masuk). Lanjut cek jumlah minimum penawaran.` },
      };
    }

    // -----------------------------------------------------------------------
    // BAGIAN F — Step 52 & 53: Cek Minimum Penawaran & Buka Dokumen Administrasi
    // -----------------------------------------------------------------------
    if (action === "CHECK_MIN_BIDS_AND_OPEN_ADMIN") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat membuka dokumen penawaran." } };
      }
      if (pkg.status !== "PENAWARAN_DITUTUP") {
        return { status: 400 as const, body: { ok: false, error: "Pembukaan dokumen Admin hanya dapat dilakukan setelah status Penawaran Ditutup." } };
      }

      const cycleBids = getCurrentCycleBids(pkg);
      const minRequired = getMinBidsForMethod(data, pkg.procurementMethodType);
      const triggerPrepRevision = Boolean(body.triggerPrepRevision);
      const revisionReason = String(body.reason ?? "").trim().slice(0, 1000);

      if (cycleBids.length < minRequired) {
        if (!triggerPrepRevision) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              insufficientBids: true,
              error: `Jumlah penawaran masuk (${cycleBids.length}) kurang dari minimum metode ${pkg.procurementMethodType === "LANGSUNG" ? "Penunjukan Langsung" : "Tidak Langsung"} (${minRequired}). Lanjutkan ke Fase Revisi Dokumen Persiapan Pengadaan (Step 52).`,
            },
          };
        }
        const reason =
          revisionReason ||
          `Jumlah penawaran masuk (${cycleBids.length}) tidak memenuhi minimum (${minRequired}).`;
        if (!Array.isArray(pkg.prepRevisionHistory)) pkg.prepRevisionHistory = [];
        pkg.prepRevisionHistory.unshift({
          cycleNo: getProcurementCycle(pkg),
          triggerStep: "STEP_52",
          reason,
          revisedAt: now,
          revisedByName: session.fullName,
        });
        pkg.status = "REVISI_DOKUMEN_PERSIAPAN";
        addProcurementHistory(
          pkg,
          session.fullName,
          "FASE_REVISI_DOKUMEN_PERSIAPAN",
          `Step 52: Penawaran masuk (${cycleBids.length}/${minRequired}) kurang dari minimum. Masuk Fase Revisi Dokumen Persiapan Pengadaan. Alasan: ${reason}`,
          now,
        );
        return {
          status: 200 as const,
          body: { ok: true, message: "Paket masuk ke Fase Revisi Dokumen Persiapan Pengadaan (Step 52)." },
        };
      }

      // Step 53: Buka Dokumen Penawaran Admin sesuai jadwal
      pkg.adminOpenedAt = now;
      pkg.adminOpenedByName = session.fullName;
      pkg.status = "EVALUASI_ADMIN";
      addProcurementHistory(
        pkg,
        session.fullName,
        "BUKA_DOKUMEN_ADMIN",
        `Step 52 terpenuhi (${cycleBids.length}/${minRequired} penawaran). Membuka segel dokumen Administrasi untuk evaluasi.`,
        now,
      );
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PROCUREMENT",
        action: "OPEN_BID_ADMIN_DOCS",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: { bidCount: cycleBids.length, adminOpenedAt: now },
        notes: `Membuka dokumen penawaran Administrasi paket ${pkg.packageNo}.`,
      });
      return {
        status: 200 as const,
        body: { ok: true, message: `Segel dokumen Administrasi dibuka (${cycleBids.length} penawaran). Silakan lakukan evaluasi administrasi.` },
      };
    }

    // -----------------------------------------------------------------------
    // BAGIAN F — Step 54, 55, 56, 56b: Evaluasi Administrasi per Penawaran
    // -----------------------------------------------------------------------
    if (action === "EVALUATE_BID_ADMIN") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat mengevaluasi dokumen administrasi." } };
      }
      if (pkg.status !== "EVALUASI_ADMIN") {
        return { status: 400 as const, body: { ok: false, error: "Paket tidak sedang pada tahap Evaluasi Administrasi." } };
      }
      const bidId = String(body.bidId ?? "");
      const bid = getCurrentCycleBids(pkg).find((b) => b.id === bidId);
      if (!bid) {
        return { status: 404 as const, body: { ok: false, error: "Penawaran vendor tidak ditemukan." } };
      }

      const adminScore = Number(body.adminScore);
      if (!Number.isFinite(adminScore) || adminScore < 0 || adminScore > 100) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Skor administrasi harus berada pada rentang 0 sampai 100." },
        };
      }
      const minAdminThreshold = pkg.minAdminScore ?? 0;
      const notes = String(body.notes ?? "").trim().slice(0, 1000);
      const failAction = String(body.failAction ?? ""); // "KLARIFIKASI" | "GUGUR"

      bid.adminScore = adminScore;
      bid.adminNotes = notes || null;
      bid.adminEvaluatedAt = now;
      bid.adminEvaluatedByName = session.fullName;

      // Step 55: Memenuhi nilai minimum admin?
      if (adminScore >= minAdminThreshold) {
        bid.adminStatus = "LOLOS";
        addProcurementHistory(
          pkg,
          session.fullName,
          "EVALUASI_ADMIN_LOLOS",
          `${bid.companyName} LOLOS evaluasi administrasi (skor ${adminScore} ≥ min. ${minAdminThreshold}).`,
          now,
        );
        return {
          status: 200 as const,
          body: { ok: true, message: `${bid.companyName} dinyatakan LOLOS Administrasi (skor ${adminScore}).` },
        };
      }

      // Tidak memenuhi nilai minimum admin -> Step 56: Perlu klarifikasi?
      if (failAction === "KLARIFIKASI") {
        const clarDeadlineRaw = String(body.clarificationDeadline ?? "").trim();
        const clarDate = new Date(clarDeadlineRaw);
        if (!clarDeadlineRaw || Number.isNaN(clarDate.getTime()) || clarDate.getTime() <= Date.now()) {
          return {
            status: 400 as const,
            body: { ok: false, error: "Batas waktu klarifikasi wajib diisi dan harus lebih besar dari waktu saat ini." },
          };
        }
        if (notes.length < 5) {
          return {
            status: 400 as const,
            body: { ok: false, error: "Poin klarifikasi untuk vendor wajib diisi minimal 5 karakter." },
          };
        }
        bid.adminStatus = "KLARIFIKASI";
        bid.clarifications.push({
          id: crypto.randomUUID(),
          requestedAt: now,
          requestedByName: session.fullName,
          requestNotes: notes,
          deadline: clarDate.toISOString(),
          responseText: null,
          responseFile: null,
          respondedAt: null,
        });
        notifyVendor(
          data,
          bid.email,
          `Permintaan Klarifikasi Administrasi ${pkg.packageNo}`,
          `Tim E-Proc meminta klarifikasi administrasi untuk penawaran ${bid.companyName} pada paket ${pkg.packageNo} (${pkg.title}) sebelum ${clarDate.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB (tanpa mengubah substansi/harga). Catatan: ${notes}`,
        );
        addProcurementHistory(
          pkg,
          session.fullName,
          "MINTA_KLARIFIKASI_ADMIN",
          `Meminta klarifikasi administrasi kepada ${bid.companyName} (skor sementara ${adminScore} < min. ${minAdminThreshold}).`,
          now,
        );
        return {
          status: 200 as const,
          body: { ok: true, message: `Permintaan klarifikasi administrasi dikirim ke ${bid.companyName}.` },
        };
      }

      if (failAction === "GUGUR") {
        if (notes.length < 5) {
          return {
            status: 400 as const,
            body: { ok: false, error: "Alasan gugur administrasi wajib diisi minimal 5 karakter." },
          };
        }
        bid.adminStatus = "GUGUR";
        notifyVendor(
          data,
          bid.email,
          `Hasil Evaluasi Administrasi ${pkg.packageNo}: Gugur`,
          `Penawaran ${bid.companyName} pada paket ${pkg.packageNo} (${pkg.title}) dinyatakan GUGUR pada tahap Evaluasi Administrasi (skor ${adminScore} < min. ${minAdminThreshold}). Alasan: ${notes}`,
        );
        addProcurementHistory(
          pkg,
          session.fullName,
          "EVALUASI_ADMIN_GUGUR",
          `${bid.companyName} GUGUR pada evaluasi administrasi (skor ${adminScore} < min. ${minAdminThreshold}). Alasan: ${notes}`,
          now,
        );
        return {
          status: 200 as const,
          body: { ok: true, message: `${bid.companyName} dinyatakan GUGUR Administrasi dan telah dinotifikasi.` },
        };
      }

      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `Skor ${adminScore} di bawah nilai minimum admin (${minAdminThreshold}). Pilih tindakan: Minta Klarifikasi (Step 56a) atau Gugurkan (Step 56b).`,
        },
      };
    }

    // -----------------------------------------------------------------------
    // BAGIAN F — Step 57: Buka Dokumen Teknis peserta lolos admin
    // -----------------------------------------------------------------------
    if (action === "OPEN_TECH_DOCS") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat membuka dokumen teknis." } };
      }
      if (pkg.status !== "EVALUASI_ADMIN") {
        return { status: 400 as const, body: { ok: false, error: "Pembukaan dokumen teknis dilakukan setelah Evaluasi Administrasi selesai." } };
      }
      const cycleBids = getCurrentCycleBids(pkg);
      const unresolved = cycleBids.filter((b) => b.adminStatus === "PENDING" || b.adminStatus === "KLARIFIKASI");
      if (unresolved.length > 0) {
        return {
          status: 400 as const,
          body: { ok: false, error: `Masih ada ${unresolved.length} penawaran yang belum selesai evaluasi / klarifikasi administrasinya.` },
        };
      }
      const adminPassed = cycleBids.filter((b) => b.adminStatus === "LOLOS");
      if (adminPassed.length === 0) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Tidak ada peserta yang lolos administrasi. Lanjutkan ke Fase Revisi Dokumen Persiapan Pengadaan." },
        };
      }

      pkg.techOpenedAt = now;
      pkg.techOpenedByName = session.fullName;
      pkg.status = "EVALUASI_TEKNIS";
      addProcurementHistory(
        pkg,
        session.fullName,
        "BUKA_DOKUMEN_TEKNIS",
        `Membuka segel dokumen Teknis untuk ${adminPassed.length} peserta yang lolos administrasi.`,
        now,
      );
      return {
        status: 200 as const,
        body: { ok: true, message: `Dokumen Teknis dibuka untuk ${adminPassed.length} peserta lolos administrasi.` },
      };
    }

    // -----------------------------------------------------------------------
    // BAGIAN F — Step 57-58a: Periksa Kelengkapan Dokumen Teknis
    // -----------------------------------------------------------------------
    if (action === "EVALUATE_BID_TECH") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat memeriksa dokumen teknis." } };
      }
      if (pkg.status !== "EVALUASI_TEKNIS") {
        return { status: 400 as const, body: { ok: false, error: "Paket tidak sedang pada tahap Evaluasi Teknis." } };
      }
      const bidId = String(body.bidId ?? "");
      const bid = getCurrentCycleBids(pkg).find((b) => b.id === bidId && b.adminStatus === "LOLOS");
      if (!bid) {
        return { status: 404 as const, body: { ok: false, error: "Penawaran peserta lolos admin tidak ditemukan." } };
      }
      const techResult = String(body.result ?? "");
      const notes = String(body.notes ?? "").trim().slice(0, 1000);
      if (techResult !== "LENGKAP" && techResult !== "GUGUR") {
        return { status: 400 as const, body: { ok: false, error: "Hasil pemeriksaan dokumen teknis harus LENGKAP atau GUGUR." } };
      }
      if (techResult === "GUGUR" && notes.length < 5) {
        return { status: 400 as const, body: { ok: false, error: "Alasan gugur dokumen teknis wajib diisi minimal 5 karakter." } };
      }

      bid.techStatus = techResult;
      bid.techNotes = notes || (techResult === "LENGKAP" ? "Dokumen teknis lengkap." : null);
      bid.techEvaluatedAt = now;
      bid.techEvaluatedByName = session.fullName;

      if (techResult === "GUGUR") {
        notifyVendor(
          data,
          bid.email,
          `Hasil Pemeriksaan Dokumen Teknis ${pkg.packageNo}: Gugur`,
          `Penawaran ${bid.companyName} pada paket ${pkg.packageNo} (${pkg.title}) dinyatakan GUGUR pada pemeriksaan kelengkapan dokumen teknis. Alasan: ${notes}`,
        );
      }
      addProcurementHistory(
        pkg,
        session.fullName,
        techResult === "LENGKAP" ? "TEKNIS_LENGKAP" : "TEKNIS_GUGUR",
        `Pemeriksaan dokumen teknis ${bid.companyName}: ${techResult}${notes ? ` (${notes})` : ""}.`,
        now,
      );
      return { status: 200 as const, body: { ok: true, message: `Hasil dokumen teknis ${bid.companyName} (${techResult}) tersimpan.` } };
    }

    // -----------------------------------------------------------------------
    // BAGIAN F — Step 59: Buka Dokumen Harga peserta lolos teknis
    // -----------------------------------------------------------------------
    if (action === "OPEN_PRICE_DOCS") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat membuka dokumen harga." } };
      }
      if (pkg.status !== "EVALUASI_TEKNIS") {
        return { status: 400 as const, body: { ok: false, error: "Pembukaan dokumen harga dilakukan setelah pemeriksaan dokumen teknis selesai." } };
      }
      const adminPassed = getCurrentCycleBids(pkg).filter((b) => b.adminStatus === "LOLOS");
      const unresolved = adminPassed.filter((b) => b.techStatus === "PENDING");
      if (unresolved.length > 0) {
        return {
          status: 400 as const,
          body: { ok: false, error: `Masih ada ${unresolved.length} peserta yang belum diperiksa kelengkapan dokumen teknisnya.` },
        };
      }
      const techPassed = adminPassed.filter((b) => b.techStatus === "LENGKAP");
      if (techPassed.length === 0) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Tidak ada peserta yang lolos kelengkapan teknis. Lanjutkan ke Fase Revisi Dokumen Persiapan Pengadaan." },
        };
      }

      pkg.priceOpenedAt = now;
      pkg.priceOpenedByName = session.fullName;
      pkg.status = "EVALUASI_HARGA";
      addProcurementHistory(
        pkg,
        session.fullName,
        "BUKA_DOKUMEN_HARGA",
        `Membuka segel dokumen Harga untuk ${techPassed.length} peserta yang lolos kelengkapan teknis.`,
        now,
      );
      return {
        status: 200 as const,
        body: { ok: true, message: `Dokumen Harga dibuka untuk ${techPassed.length} peserta lolos teknis.` },
      };
    }

    // -----------------------------------------------------------------------
    // BAGIAN F — Step 59-60a: Periksa Kelengkapan Dokumen Harga
    // -----------------------------------------------------------------------
    if (action === "EVALUATE_BID_PRICE") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat memeriksa dokumen harga." } };
      }
      if (pkg.status !== "EVALUASI_HARGA") {
        return { status: 400 as const, body: { ok: false, error: "Paket tidak sedang pada tahap Evaluasi Harga." } };
      }
      const bidId = String(body.bidId ?? "");
      const bid = getCurrentCycleBids(pkg).find(
        (b) => b.id === bidId && b.adminStatus === "LOLOS" && b.techStatus === "LENGKAP",
      );
      if (!bid) {
        return { status: 404 as const, body: { ok: false, error: "Penawaran peserta lolos teknis tidak ditemukan." } };
      }
      const priceResult = String(body.result ?? "");
      const notes = String(body.notes ?? "").trim().slice(0, 1000);
      if (priceResult !== "LENGKAP" && priceResult !== "GUGUR") {
        return { status: 400 as const, body: { ok: false, error: "Hasil pemeriksaan dokumen harga harus LENGKAP atau GUGUR." } };
      }
      if (priceResult === "GUGUR" && notes.length < 5) {
        return { status: 400 as const, body: { ok: false, error: "Alasan gugur dokumen harga wajib diisi minimal 5 karakter." } };
      }

      bid.priceStatus = priceResult;
      bid.priceNotes = notes || (priceResult === "LENGKAP" ? "Dokumen harga lengkap." : null);
      bid.priceEvaluatedAt = now;
      bid.priceEvaluatedByName = session.fullName;

      if (priceResult === "GUGUR") {
        notifyVendor(
          data,
          bid.email,
          `Hasil Pemeriksaan Dokumen Harga ${pkg.packageNo}: Gugur`,
          `Penawaran ${bid.companyName} pada paket ${pkg.packageNo} (${pkg.title}) dinyatakan GUGUR pada pemeriksaan kelengkapan dokumen harga. Alasan: ${notes}`,
        );
      }
      addProcurementHistory(
        pkg,
        session.fullName,
        priceResult === "LENGKAP" ? "HARGA_LENGKAP" : "HARGA_GUGUR",
        `Pemeriksaan dokumen harga ${bid.companyName}: ${priceResult}${notes ? ` (${notes})` : ""}.`,
        now,
      );
      return { status: 200 as const, body: { ok: true, message: `Hasil dokumen harga ${bid.companyName} (${priceResult}) tersimpan.` } };
    }

    // -----------------------------------------------------------------------
    // BAGIAN F — Step 61, 62, 63: Tetapkan Shortlist (atau masuk Fase Revisi Dokumen Persiapan)
    // -----------------------------------------------------------------------
    if (action === "ESTABLISH_SHORTLIST") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menetapkan shortlist." } };
      }
      if (
        pkg.status !== "EVALUASI_HARGA" &&
        pkg.status !== "EVALUASI_ADMIN" &&
        pkg.status !== "EVALUASI_TEKNIS"
      ) {
        return { status: 400 as const, body: { ok: false, error: "Penetapan shortlist hanya dapat dilakukan pada tahap Evaluasi." } };
      }

      const triggerPrepRevision = Boolean(body.triggerPrepRevision);
      const notes = String(body.notes ?? "").trim().slice(0, 1000);
      const minRequired = getMinBidsForMethod(data, pkg.procurementMethodType);
      const qualified = getQualifiedShortlistCandidates(pkg);

      if (triggerPrepRevision) {
        const reason =
          notes ||
          `Jumlah peserta lolos (${qualified.length}) kurang dari minimum metode (${minRequired}).`;
        if (!Array.isArray(pkg.prepRevisionHistory)) pkg.prepRevisionHistory = [];
        pkg.prepRevisionHistory.unshift({
          cycleNo: getProcurementCycle(pkg),
          triggerStep: "STEP_61",
          reason,
          revisedAt: now,
          revisedByName: session.fullName,
        });
        pkg.status = "REVISI_DOKUMEN_PERSIAPAN";
        addProcurementHistory(
          pkg,
          session.fullName,
          "FASE_REVISI_DOKUMEN_PERSIAPAN",
          `Step 61: Peserta lolos (${qualified.length}/${minRequired}) kurang dari minimum. Masuk Fase Revisi Dokumen Persiapan Pengadaan. Alasan: ${reason}`,
          now,
        );
        return {
          status: 200 as const,
          body: { ok: true, message: "Paket masuk ke Fase Revisi Dokumen Persiapan Pengadaan (Step 61)." },
        };
      }

      if (pkg.status !== "EVALUASI_HARGA") {
        return { status: 400 as const, body: { ok: false, error: "Selesaikan pemeriksaan dokumen Admin, Teknis & Harga sebelum menetapkan shortlist." } };
      }
      const techPassed = getCurrentCycleBids(pkg).filter(
        (b) => b.adminStatus === "LOLOS" && b.techStatus === "LENGKAP",
      );
      const unresolvedPrice = techPassed.filter((b) => b.priceStatus === "PENDING");
      if (unresolvedPrice.length > 0) {
        return {
          status: 400 as const,
          body: { ok: false, error: `Masih ada ${unresolvedPrice.length} peserta yang belum diperiksa dokumen harganya.` },
        };
      }

      if (qualified.length < minRequired) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            insufficientQualified: true,
            error: `Jumlah peserta lolos (${qualified.length}) kurang dari minimum metode (${minRequired}). Klik 'Lanjut ke Fase Revisi Dokumen Persiapan' (Step 61).`,
          },
        };
      }

      for (const b of qualified) {
        b.shortlisted = true;
        notifyVendor(
          data,
          b.email,
          `Shortlist Ditetapkan: ${pkg.packageNo}`,
          `Selamat, ${b.companyName} masuk dalam SHORTLIST peserta lolos paket ${pkg.packageNo} (${pkg.title}) dan berlanjut ke Tahap Penilaian Teknis.`,
        );
      }
      pkg.shortlistEstablishedAt = now;
      pkg.shortlistEstablishedByName = session.fullName;
      pkg.shortlistNotes = notes || `Shortlist ditetapkan dengan ${qualified.length} peserta lolos.`;
      pkg.status = "SHORTLIST_DITETAPKAN";

      notifyRequestor(
        data,
        pkg,
        `Shortlist Ditetapkan: ${pkg.packageNo}`,
        `Tim E-Proc (${session.fullName}) telah menetapkan shortlist sebanyak ${qualified.length} vendor untuk paket ${pkg.packageNo} (${pkg.title}). Paket siap lanjut ke Tahap Penilaian Teknis.`,
        "/procurement",
      );
      addProcurementHistory(
        pkg,
        session.fullName,
        "TETAPKAN_SHORTLIST",
        `Menetapkan shortlist (${qualified.length} peserta lolos: ${qualified.map((q) => q.companyName).join(", ")}). Status: Shortlist Ditetapkan — Lanjut ke Tahap Penilaian Teknis.`,
        now,
      );
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PROCUREMENT",
        action: "ESTABLISH_SHORTLIST",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: {
          shortlistedVendors: qualified.map((q) => ({ vendorId: q.vendorId, companyName: q.companyName })),
          status: pkg.status,
        },
        notes: `Menetapkan shortlist (${qualified.length} vendor) paket ${pkg.packageNo}.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Shortlist ditetapkan (${qualified.length} vendor). Status: Shortlist Ditetapkan — siap lanjut ke Tahap Penilaian Teknis.`,
        },
      };
    }

    // -----------------------------------------------------------------------
    // Connector: Selesai Fase Revisi Dokumen Persiapan -> Kembali ke Step 37 (Siap Undang Vendor)
    // -----------------------------------------------------------------------
    if (action === "COMPLETE_PREP_REVISION") {
      if (!isPrivilegedEproc(session)) {
        return { status: 403 as const, body: { ok: false, error: "Hanya Tim E-Proc yang dapat menyelesaikan fase revisi dokumen persiapan." } };
      }
      if (pkg.status !== "REVISI_DOKUMEN_PERSIAPAN") {
        return { status: 400 as const, body: { ok: false, error: "Paket tidak sedang pada Fase Revisi Dokumen Persiapan Pengadaan." } };
      }
      const notes = String(body.notes ?? "").trim().slice(0, 1000);
      if (notes.length < 5) {
        return { status: 400 as const, body: { ok: false, error: "Catatan hasil revisi dokumen persiapan wajib diisi minimal 5 karakter." } };
      }
      const nextCycle = getProcurementCycle(pkg) + 1;
      pkg.procurementCycle = nextCycle;
      pkg.bidClosedAt = null;
      pkg.adminOpenedAt = null;
      pkg.adminOpenedByName = null;
      pkg.techOpenedAt = null;
      pkg.techOpenedByName = null;
      pkg.priceOpenedAt = null;
      pkg.priceOpenedByName = null;
      pkg.aanwijzingMinutes = null;
      pkg.addendumApprovedAt = null;
      pkg.status = "SIAP_UNDANG_VENDOR";

      addProcurementHistory(
        pkg,
        session.fullName,
        "SELESAI_REVISI_DOKUMEN_PERSIAPAN",
        `Menyelesaikan Fase Revisi Dokumen Persiapan Pengadaan (${notes}). Lanjut ke siklus #${nextCycle} (Step 37: Siap Undang Vendor).`,
        now,
      );
      return {
        status: 200 as const,
        body: { ok: true, message: `Fase Revisi selesai. Paket kembali ke Step 37 (Siap Undang Vendor · Siklus #${nextCycle}).` },
      };
    }

    return { status: 400 as const, body: { ok: false, error: `Aksi "${action}" tidak dikenali.` } };
  });

  return NextResponse.json(result.body, { status: result.status });
}
