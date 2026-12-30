import crypto from "node:crypto";
import type { StoredFileMeta } from "@/lib/storage";
import {
  getParamInt,
  queueEmailOutbox,
  type EprocStoreData,
  type ProcurementApprovalStepRecord,
  type ProcurementBidRecord,
  type ProcurementEvalMatrixRowRecord,
  type ProcurementFileRecord,
  type ProcurementFormulationRecord,
  type ProcurementInvitationRecord,
  type ProcurementMethodType,
  type ProcurementPackageRecord,
  type ProcurementPackageStatus,
  type ProcurementParticipantRecord,
  type UserRecord,
} from "@/lib/store";
import type { SessionUser } from "@/types/common";

// ---------------------------------------------------------------------------
// Label & pengelompokan status (FSD Pengadaan Part 1)
// ---------------------------------------------------------------------------

export const PROCUREMENT_STATUS_LABEL: Record<ProcurementPackageStatus, string> = {
  SELEKSI_VENDOR: "Seleksi Vendor",
  PRAKUALIFIKASI: "Prakualifikasi",
  PRAKUALIFIKASI_ULANG: "Prakualifikasi Ulang",
  PENYUSUNAN_DOKUMEN: "Penyusunan Dokumen",
  MENUNGGU_APPROVAL_FORMULASI: "Menunggu Approval Formulasi",
  REVISI_FORMULASI: "Revisi",
  FINALISASI_DOKUMEN: "Finalisasi Dokumen",
  MENUNGGU_APPROVAL_USER: "Menunggu Approval User",
  REVISI_DOKUMEN: "Revisi Dokumen",
  MENUNGGU_REVIEW_KELENGKAPAN: "Menunggu Review Kelengkapan",
  SIAP_UNDANG_VENDOR: "Siap Undang Vendor",
  UNDANGAN_TERKIRIM: "Undangan Terkirim",
  MENUNGGU_APPROVAL_ADDENDUM: "Menunggu Approval Addendum",
  REVISI_ADDENDUM: "Revisi Addendum",
  PENERIMAAN_PENAWARAN: "Penerimaan Penawaran",
  PENAWARAN_DITUTUP: "Penawaran Ditutup",
  EVALUASI_ADMIN: "Evaluasi Administrasi",
  EVALUASI_TEKNIS: "Evaluasi Teknis",
  EVALUASI_HARGA: "Evaluasi Harga",
  REVISI_DOKUMEN_PERSIAPAN: "Revisi Dokumen Persiapan",
  SHORTLIST_DITETAPKAN: "Shortlist Ditetapkan",
};

export type ProcurementSection = "A" | "B" | "C" | "D" | "E" | "F" | "DONE";

export function getProcurementSection(status: ProcurementPackageStatus): ProcurementSection {
  switch (status) {
    case "SELEKSI_VENDOR":
    case "PRAKUALIFIKASI":
    case "PRAKUALIFIKASI_ULANG":
      return "A";
    case "PENYUSUNAN_DOKUMEN":
    case "MENUNGGU_APPROVAL_FORMULASI":
    case "REVISI_FORMULASI":
      return "B";
    case "FINALISASI_DOKUMEN":
    case "MENUNGGU_APPROVAL_USER":
    case "REVISI_DOKUMEN":
    case "MENUNGGU_REVIEW_KELENGKAPAN":
      return "C";
    case "SIAP_UNDANG_VENDOR":
    case "UNDANGAN_TERKIRIM":
    case "MENUNGGU_APPROVAL_ADDENDUM":
    case "REVISI_ADDENDUM":
      return "D";
    case "PENERIMAAN_PENAWARAN":
    case "PENAWARAN_DITUTUP":
      return "E";
    case "EVALUASI_ADMIN":
    case "EVALUASI_TEKNIS":
    case "EVALUASI_HARGA":
    case "REVISI_DOKUMEN_PERSIAPAN":
      return "F";
    case "SHORTLIST_DITETAPKAN":
      return "DONE";
  }
}

/** Seleksi vendor (Bagian A) dianggap selesai saat paket sudah melewati tahap prakualifikasi. */
export function isVendorSelectionDone(pkg: ProcurementPackageRecord | null | undefined): boolean {
  if (!pkg) return false;
  return getProcurementSection(pkg.status) !== "A";
}

export const PREQUAL_REQUIREMENT_PRESETS: { name: string; description: string; isMandatory: boolean }[] = [
  { name: "NIB", description: "Nomor Induk Berusaha (OSS RBA) yang masih berlaku.", isMandatory: true },
  { name: "NPWP", description: "NPWP badan usaha.", isMandatory: true },
  { name: "Akta Pendirian & Perubahan", description: "Akta pendirian beserta perubahan terakhir dan SK Kemenkumham.", isMandatory: true },
  { name: "Laporan Keuangan", description: "Laporan keuangan 1 tahun terakhir.", isMandatory: false },
  { name: "Pengalaman Pekerjaan Sejenis", description: "Daftar dan bukti kontrak pekerjaan sejenis 3 tahun terakhir.", isMandatory: false },
  { name: "Sertifikat Kompetensi / ISO", description: "Sertifikasi terkait bidang usaha (mis. ISO 9001).", isMandatory: false },
];

// ---------------------------------------------------------------------------
// Utilitas umum
// ---------------------------------------------------------------------------

export function nextPackageNo(data: EprocStoreData, now = new Date()): string {
  const year = now.getFullYear();
  const prefix = `PKT-${year}-`;
  let maxSeq = 0;
  for (const p of data.procurementPackages) {
    if (p.packageNo.startsWith(prefix)) {
      const n = Number(p.packageNo.slice(prefix.length));
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

export function toProcurementFile(meta: StoredFileMeta, uploadedByName: string): ProcurementFileRecord {
  return {
    id: meta.id,
    originalName: meta.originalName,
    storedFileName: meta.storedFileName,
    mimeType: meta.mimeType,
    sizeBytes: meta.sizeBytes,
    uploadedAt: meta.uploadedAt,
    uploadedByName,
  };
}

export function addProcurementHistory(
  pkg: ProcurementPackageRecord,
  actorName: string,
  action: string,
  notes: string,
  now = new Date().toISOString(),
): void {
  pkg.history.unshift({
    id: crypto.randomUUID(),
    at: now,
    actorName,
    action,
    notes,
    status: pkg.status,
  });
  pkg.updatedAt = now;
}

export function getMinPassedVendors(data: EprocStoreData): number {
  return getParamInt(data, "procurement_min_passed_vendors", 1);
}

export function getMinBidsForMethod(
  data: EprocStoreData,
  method: ProcurementMethodType | null | undefined,
): number {
  if (method === "LANGSUNG") {
    return getParamInt(data, "procurement_min_bids_direct", 1);
  }
  return getParamInt(data, "procurement_min_bids_indirect", 2);
}

export function getProcurementCycle(pkg: ProcurementPackageRecord): number {
  return pkg.procurementCycle && pkg.procurementCycle >= 1 ? pkg.procurementCycle : 1;
}

/** Mengembalikan daftar vendor peserta sah dari Bagian A (Lolos Prakualifikasi / Dipilih Langsung). */
export function getEligibleParticipantsForInvitation(
  pkg: ProcurementPackageRecord,
): ProcurementParticipantRecord[] {
  const seen = new Set<string>();
  const list: ProcurementParticipantRecord[] = [];
  for (const p of pkg.participants) {
    if (p.result !== "LOLOS") continue;
    if (pkg.isOpen && p.round !== pkg.prequalRound) continue;
    if (seen.has(p.vendorId)) continue;
    seen.add(p.vendorId);
    list.push(p);
  }
  return list;
}

export function getCurrentCycleInvitations(
  pkg: ProcurementPackageRecord,
): ProcurementInvitationRecord[] {
  const cycle = getProcurementCycle(pkg);
  return (pkg.invitedVendors ?? []).filter((inv) => inv.cycleNo === cycle);
}

export function getCurrentCycleBids(pkg: ProcurementPackageRecord): ProcurementBidRecord[] {
  const cycle = getProcurementCycle(pkg);
  return (pkg.bids ?? []).filter((b) => b.cycleNo === cycle);
}

export function getQualifiedShortlistCandidates(
  pkg: ProcurementPackageRecord,
): ProcurementBidRecord[] {
  return getCurrentCycleBids(pkg).filter(
    (b) => b.adminStatus === "LOLOS" && b.techStatus === "LENGKAP" && b.priceStatus === "LENGKAP",
  );
}

export function computeBidSealHash(params: {
  packageId: string;
  vendorId: string;
  cycleNo: number;
  adminFileId: string;
  techFileId: string;
  priceFileId: string;
  submittedAt: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      `${params.packageId}|${params.vendorId}|${params.cycleNo}|${params.adminFileId}|${params.techFileId}|${params.priceFileId}|${params.submittedAt}`,
    )
    .digest("hex");
}

export function isPrivilegedEproc(session: SessionUser): boolean {
  return session.roles.includes("SUPER_ADMIN") || session.roles.includes("EPROC_TEAM");
}

export function isPackageRequestor(session: SessionUser, pkg: ProcurementPackageRecord): boolean {
  return session.roles.includes("SUPER_ADMIN") || pkg.requestorUserId === session.id;
}

export function isPackageOfficer(session: SessionUser, pkg: ProcurementPackageRecord): boolean {
  if (!pkg.procurementOfficerId) return false;
  return session.roles.includes("SUPER_ADMIN") || pkg.procurementOfficerId === session.id;
}

// ---------------------------------------------------------------------------
// Notifikasi
// ---------------------------------------------------------------------------

function activeUsers(data: EprocStoreData): UserRecord[] {
  return data.users.filter((u) => u.status === "ACTIVE" && u.accountType === "INTERNAL");
}

export function notifyUsers(
  data: EprocStoreData,
  users: UserRecord[],
  subject: string,
  bodyText: string,
  actionUrl: string,
): void {
  const seen = new Set<string>();
  for (const u of users) {
    const key = u.email.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    queueEmailOutbox(data, {
      to: u.email,
      subject: `[E-Procurement Calpadia] ${subject}`,
      bodyText,
      actionUrl,
    });
  }
}

export function notifyEprocTeam(data: EprocStoreData, subject: string, body: string, url: string) {
  notifyUsers(
    data,
    activeUsers(data).filter((u) => u.roles.includes("EPROC_TEAM")),
    subject,
    body,
    url,
  );
}

export function notifyRequestor(
  data: EprocStoreData,
  pkg: ProcurementPackageRecord,
  subject: string,
  body: string,
  url: string,
) {
  const user = data.users.find((u) => u.id === pkg.requestorUserId && u.status === "ACTIVE");
  if (user) notifyUsers(data, [user], subject, body, url);
}

export function notifyOfficer(
  data: EprocStoreData,
  pkg: ProcurementPackageRecord,
  subject: string,
  body: string,
  url: string,
) {
  const user = data.users.find((u) => u.id === pkg.procurementOfficerId && u.status === "ACTIVE");
  if (user) notifyUsers(data, [user], subject, body, url);
}

export function notifyApproversForLevel(
  data: EprocStoreData,
  step: ProcurementApprovalStepRecord | undefined,
  subject: string,
  body: string,
) {
  if (!step) return;
  const targets = activeUsers(data).filter(
    (u) =>
      u.roles.includes(step.approverRoleCode) &&
      u.jobLevel.toUpperCase() === step.requiredJobLevel.toUpperCase(),
  );
  notifyUsers(data, targets, subject, body, "/approvals");
}

export function notifyVendor(
  data: EprocStoreData,
  vendorEmail: string,
  subject: string,
  body: string,
) {
  queueEmailOutbox(data, {
    to: vendorEmail,
    subject: `[E-Procurement Calpadia] ${subject}`,
    bodyText: body,
    actionUrl: "/vendor/profile",
  });
}

// ---------------------------------------------------------------------------
// Approval matrix (approver sesuai approval matrix; fallback 1 jenjang Manager)
// ---------------------------------------------------------------------------

export function buildProcurementApprovalSteps(data: EprocStoreData): ProcurementApprovalStepRecord[] {
  const rule = data.approvalMatrixRules.find(
    (r) => r.isActive && r.entityType === "PROCUREMENT_DOC",
  );
  const levels =
    rule && rule.levels.length > 0
      ? rule.levels
      : [{ levelOrder: 1, approverRoleCode: "APPROVER" as const, requiredJobLevel: "MANAGER" }];
  return [...levels]
    .sort((a, b) => a.levelOrder - b.levelOrder)
    .map((l) => ({
      id: crypto.randomUUID(),
      levelOrder: l.levelOrder,
      requiredJobLevel: l.requiredJobLevel,
      approverRoleCode: l.approverRoleCode,
      decision: "PENDING" as const,
      decidedBy: null,
      decidedByName: null,
      notes: null,
      decidedAt: null,
    }));
}

// ---------------------------------------------------------------------------
// Formulasi penilaian teknis & matriks evaluasi
// ---------------------------------------------------------------------------

const roundTo2 = (n: number) => Math.round(n * 100) / 100;

export function validateFormulation(
  f: ProcurementFormulationRecord | null,
  categoryLabel = "teknis",
): string[] {
  const errors: string[] = [];
  if (!f || f.criteria.length === 0) {
    errors.push(`Minimal 1 kriteria penilaian ${categoryLabel} wajib diisi.`);
    return errors;
  }
  if (!Number.isFinite(f.scaleMin) || !Number.isFinite(f.scaleMax) || f.scaleMin < 0 || f.scaleMax <= f.scaleMin) {
    errors.push(`Skala nilai ${categoryLabel} tidak valid (nilai maksimum harus lebih besar dari nilai minimum, minimum >= 0).`);
  }
  const names = new Set<string>();
  let total = 0;
  f.criteria.forEach((c, idx) => {
    const label = c.name.trim() || `Kriteria ${categoryLabel} #${idx + 1}`;
    if (!c.name.trim()) errors.push(`Nama kriteria ${categoryLabel} #${idx + 1} wajib diisi.`);
    const key = c.name.trim().toLowerCase();
    if (key && names.has(key)) errors.push(`Nama kriteria ${categoryLabel} "${c.name}" duplikat.`);
    names.add(key);
    if (!Number.isFinite(c.weight) || c.weight <= 0) errors.push(`Bobot ${label} harus lebih dari 0%.`);
    total += Number(c.weight) || 0;
    if (c.subCriteria.length > 0) {
      let subTotal = 0;
      c.subCriteria.forEach((s, sIdx) => {
        if (!s.name.trim()) errors.push(`Nama sub-kriteria #${sIdx + 1} pada ${label} wajib diisi.`);
        if (!Number.isFinite(s.weight) || s.weight <= 0) {
          errors.push(`Bobot sub-kriteria "${s.name || `#${sIdx + 1}`}" pada ${label} harus lebih dari 0%.`);
        }
        subTotal += Number(s.weight) || 0;
      });
      if (Math.abs(roundTo2(subTotal) - 100) > 0.001) {
        errors.push(`Total bobot sub-kriteria pada ${label} harus 100% (saat ini ${roundTo2(subTotal)}%).`);
      }
    }
  });
  if (Math.abs(roundTo2(total) - 100) > 0.001) {
    errors.push(`Total bobot kriteria ${categoryLabel} harus 100% (saat ini ${roundTo2(total)}%).`);
  }
  return errors;
}

export function buildEvaluationMatrix(f: ProcurementFormulationRecord): ProcurementEvalMatrixRowRecord[] {
  const rows: ProcurementEvalMatrixRowRecord[] = [];
  for (const c of f.criteria) {
    if (c.subCriteria.length === 0) {
      rows.push({
        id: `${c.id}::_`,
        criterionId: c.id,
        criterionName: c.name.trim(),
        subCriterionId: null,
        subCriterionName: null,
        effectiveWeight: roundTo2(c.weight),
        scaleMin: f.scaleMin,
        scaleMax: f.scaleMax,
      });
      continue;
    }
    for (const s of c.subCriteria) {
      rows.push({
        id: `${c.id}::${s.id}`,
        criterionId: c.id,
        criterionName: c.name.trim(),
        subCriterionId: s.id,
        subCriterionName: s.name.trim(),
        effectiveWeight: roundTo2((c.weight * s.weight) / 100),
        scaleMin: f.scaleMin,
        scaleMax: f.scaleMax,
      });
    }
  }
  return rows;
}

export function isMatrixConsistent(
  matrix: ProcurementEvalMatrixRowRecord[],
  f: ProcurementFormulationRecord | null,
): boolean {
  if (!f || matrix.length === 0) return false;
  const expected = buildEvaluationMatrix(f);
  if (expected.length !== matrix.length) return false;
  return expected.every((row, i) => {
    const m = matrix[i];
    return (
      m.id === row.id &&
      Math.abs(m.effectiveWeight - row.effectiveWeight) < 0.001 &&
      m.scaleMin === row.scaleMin &&
      m.scaleMax === row.scaleMax
    );
  });
}

export function parseFormulation(raw: unknown): ProcurementFormulationRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const criteriaRaw = Array.isArray(obj.criteria) ? obj.criteria : [];
  const criteria = criteriaRaw.slice(0, 30).map((cr) => {
    const c = (cr ?? {}) as Record<string, unknown>;
    const subsRaw = Array.isArray(c.subCriteria) ? c.subCriteria : [];
    return {
      id: typeof c.id === "string" && c.id ? c.id.slice(0, 60) : crypto.randomUUID(),
      name: String(c.name ?? "").trim().slice(0, 150),
      description: String(c.description ?? "").trim().slice(0, 500),
      weight: Number(c.weight),
      subCriteria: subsRaw.slice(0, 30).map((sr) => {
        const s = (sr ?? {}) as Record<string, unknown>;
        return {
          id: typeof s.id === "string" && s.id ? s.id.slice(0, 60) : crypto.randomUUID(),
          name: String(s.name ?? "").trim().slice(0, 150),
          weight: Number(s.weight),
        };
      }),
    };
  });
  return {
    criteria,
    scaleMin: Number(obj.scaleMin ?? 1),
    scaleMax: Number(obj.scaleMax ?? 5),
  };
}

// ---------------------------------------------------------------------------
// Batas waktu prakualifikasi: tutup upload & vendor yang belum submit otomatis gugur
// ---------------------------------------------------------------------------

export function isUploadWindowClosed(pkg: ProcurementPackageRecord, now = new Date()): boolean {
  if (pkg.uploadClosedAt) return true;
  if (!pkg.uploadDeadline) return false;
  return new Date(pkg.uploadDeadline).getTime() <= now.getTime();
}

export function isInterestWindowClosed(pkg: ProcurementPackageRecord, now = new Date()): boolean {
  const deadline = pkg.invitationSchedule?.interestDeadline;
  if (!deadline) return false;
  return new Date(deadline).getTime() <= now.getTime();
}

export function isBidWindowClosed(pkg: ProcurementPackageRecord, now = new Date()): boolean {
  if (pkg.bidClosedAt) return true;
  const deadline = pkg.invitationSchedule?.bidDeadline;
  if (!deadline) return false;
  return new Date(deadline).getTime() <= now.getTime();
}

export function needsDeadlineClosure(pkg: ProcurementPackageRecord, now = new Date()): boolean {
  if (pkg.status === "PRAKUALIFIKASI" && !pkg.uploadClosedAt && isUploadWindowClosed(pkg, now)) {
    return true;
  }
  if (
    pkg.status === "UNDANGAN_TERKIRIM" &&
    isInterestWindowClosed(pkg, now) &&
    getCurrentCycleInvitations(pkg).some((i) => i.interestStatus === "PENDING")
  ) {
    return true;
  }
  if (pkg.status === "PENERIMAAN_PENAWARAN" && !pkg.bidClosedAt && isBidWindowClosed(pkg, now)) {
    return true;
  }
  return false;
}

/** Menjalankan penutupan otomatis batas waktu (Prakualifikasi Step 10, Konfirmasi Minat Step 42a, Penawaran Step 51). */
export function applyDeadlineClosure(data: EprocStoreData, pkg: ProcurementPackageRecord, now = new Date()): boolean {
  let changed = false;
  const nowIso = now.toISOString();

  // 1) Step 10: Batas waktu upload prakualifikasi
  if (pkg.status === "PRAKUALIFIKASI" && !pkg.uploadClosedAt && isUploadWindowClosed(pkg, now)) {
    pkg.uploadClosedAt = nowIso;
    let autoCount = 0;
    for (const p of pkg.participants) {
      if (p.round !== pkg.prequalRound || p.submittedAt || p.result !== "PENDING") continue;
      p.result = "GUGUR";
      p.autoDisqualified = true;
      p.resultNotes = "Tidak mengunggah dokumen persyaratan hingga batas waktu.";
      p.evaluatedAt = nowIso;
      p.evaluatedByName = "Sistem";
      autoCount += 1;
      notifyVendor(
        data,
        p.email,
        `Gugur Prakualifikasi ${pkg.packageNo}`,
        `Batas waktu upload dokumen prakualifikasi paket ${pkg.packageNo} (${pkg.title}) telah berakhir. ${p.companyName} dinyatakan gugur karena tidak mengunggah dokumen persyaratan.`,
      );
    }
    addProcurementHistory(
      pkg,
      "Sistem",
      "UPLOAD_DITUTUP",
      `Batas waktu upload tercapai. Upload ditutup${autoCount > 0 ? `, ${autoCount} vendor otomatis gugur` : ""}.`,
      nowIso,
    );
    notifyEprocTeam(
      data,
      `Upload Prakualifikasi ${pkg.packageNo} Ditutup`,
      `Batas waktu upload dokumen prakualifikasi paket ${pkg.packageNo} (${pkg.title}) telah berakhir. Silakan jalankan prakualifikasi.`,
      `/procurement`,
    );
    changed = true;
  }

  // 2) Step 42a: Batas waktu konfirmasi minat undangan vendor
  if (pkg.status === "UNDANGAN_TERKIRIM" && isInterestWindowClosed(pkg, now)) {
    let noResponseCount = 0;
    for (const inv of getCurrentCycleInvitations(pkg)) {
      if (inv.interestStatus === "PENDING") {
        inv.interestStatus = "TIDAK_BERPARTISIPASI";
        inv.respondedAt = nowIso;
        inv.declineReason = "Tidak merespons konfirmasi minat hingga batas waktu.";
        noResponseCount += 1;
      }
    }
    if (noResponseCount > 0) {
      addProcurementHistory(
        pkg,
        "Sistem",
        "KONFIRMASI_MINAT_DITUTUP",
        `${noResponseCount} vendor tidak merespons hingga batas waktu konfirmasi minat dan dicatat 'Tidak Berpartisipasi'.`,
        nowIso,
      );
      changed = true;
    }
  }

  // 3) Step 51: Batas waktu penerimaan penawaran -> status 'Penawaran Ditutup'
  if (pkg.status === "PENERIMAAN_PENAWARAN" && !pkg.bidClosedAt && isBidWindowClosed(pkg, now)) {
    pkg.bidClosedAt = nowIso;
    pkg.status = "PENAWARAN_DITUTUP";
    const bidCount = getCurrentCycleBids(pkg).length;
    addProcurementHistory(
      pkg,
      "Sistem",
      "PENAWARAN_DITUTUP",
      `Batas waktu penerimaan penawaran tercapai (${bidCount} penawaran masuk). Status: Penawaran Ditutup.`,
      nowIso,
    );
    notifyEprocTeam(
      data,
      `Penerimaan Penawaran Ditutup: ${pkg.packageNo}`,
      `Batas waktu penerimaan penawaran paket ${pkg.packageNo} (${pkg.title}) telah berakhir dengan ${bidCount} penawaran masuk. Silakan lanjutkan evaluasi.`,
      `/procurement`,
    );
    changed = true;
  }

  return changed;
}

// ---------------------------------------------------------------------------
// Approval steps helper
// ---------------------------------------------------------------------------

export function evaluateStepPermission(
  steps: ProcurementApprovalStepRecord[],
  session: SessionUser,
  actorJobLevel: string,
): { canDecide: boolean; blockedReason: string | null; userDecision: "APPROVED" | "REVISION" | null } {
  const next = steps.find((s) => s.decision === "PENDING");
  const userStep = steps.find((s) => s.decidedBy === session.id && s.decision !== "PENDING");
  const userDecision = userStep ? (userStep.decision as "APPROVED" | "REVISION") : null;
  if (!next) return { canDecide: false, blockedReason: null, userDecision };
  if (session.roles.includes("SUPER_ADMIN")) return { canDecide: true, blockedReason: null, userDecision };
  if (!session.roles.includes(next.approverRoleCode)) {
    return { canDecide: false, blockedReason: "Anda bukan approver pada jenjang ini.", userDecision };
  }
  if (userStep) {
    return {
      canDecide: false,
      blockedReason: `Anda sudah memberi keputusan pada Level ${userStep.levelOrder}. Menunggu Level ${next.levelOrder} (${next.requiredJobLevel}).`,
      userDecision,
    };
  }
  if (actorJobLevel && actorJobLevel !== next.requiredJobLevel.toUpperCase()) {
    return {
      canDecide: false,
      blockedReason: `Menunggu giliran persetujuan Level ${next.levelOrder} (${next.requiredJobLevel}).`,
      userDecision,
    };
  }
  return { canDecide: true, blockedReason: null, userDecision };
}
