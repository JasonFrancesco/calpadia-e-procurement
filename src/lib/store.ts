import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import argon2 from "argon2";
import { isSmtpConfigured, sendSmtpEmail } from "@/lib/mailer";
import {
  ensurePersistenceTables,
  getPgPool,
  isPostgresPersistenceEnabled,
} from "@/lib/pg-client";
import type { AccountType, UserRoleCode } from "@/types/common";

export interface OrgUnitRecord {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  levelType: "UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT";
  isActive: boolean;
  createdAt: string;
}

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  fullName: string;
  accountType: AccountType;
  roles: UserRoleCode[];
  orgUnitId: string | null;
  jobLevel: string;
  status: "PENDING_ACTIVATION" | "ACTIVE" | "LOCKED" | "INACTIVE";
  failedLoginCount: number;
  lockedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PasswordTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  purpose: "FORGOT_PASSWORD" | "VENDOR_ACTIVATION";
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface ApprovalMatrixRuleRecord {
  id: string;
  name: string;
  entityType: "PR_MATRIX" | "HPS" | "PROCUREMENT_DOC";
  matrixMode: "DYNAMIC" | "FIXED";
  orgUnitId: string | null;
  minAmount: number | null;
  maxAmount: number | null;
  levels: {
    levelOrder: number;
    approverRoleCode: UserRoleCode;
    requiredJobLevel: string;
  }[];
  isActive: boolean;
  createdAt: string;
}

export interface SystemParameterRecord {
  paramKey: string;
  paramValue: string;
  dataType: "INT" | "STRING" | "BOOL" | "LIST";
  description: string;
  updatedAt: string;
}

export interface VendorDocRecord {
  id: string;
  docType: "NIB" | "NPWP" | "DEED" | "QUALIFICATION";
  originalName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  revisionNo: number;
  uploadedAt: string;
}

export interface VendorReviewRecord {
  id: string;
  reviewerUserId: string;
  reviewerName: string;
  decision: "APPROVED" | "NEED_REVISION" | "REJECTED";
  highlightedFields: string[];
  notes: string;
  reviewedAt: string;
}

export interface VendorRevisionCredentialRecord {
  id: string;
  registrationId: string;
  linkTokenHash: string;
  tempUsername: string;
  tempPasswordHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface VendorRegistrationRecord {
  id: string;
  companyName: string;
  businessEntityType: string;
  categories: string[];
  address: string;
  city: string;
  province: string;
  postalCode?: string;
  phone: string;
  website?: string;
  picName: string;
  picTitle: string;
  picPhone: string;
  email: string;
  nib: string;
  npwp: string;
  deedNumber: string;
  deedDate: string;
  notaryName?: string;
  status: "WAITING_VERIFICATION" | "NEED_REVISION" | "APPROVED" | "REJECTED";
  submissionCount: number;
  documents: VendorDocRecord[];
  reviews: VendorReviewRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface VendorRecord {
  id: string;
  registrationId: string;
  userId: string;
  vendorCode: string;
  companyName: string;
  businessEntityType: string;
  categories: string[];
  address: string;
  city: string;
  province: string;
  postalCode?: string;
  phone: string;
  website?: string;
  picName: string;
  picTitle: string;
  picPhone: string;
  email: string;
  nib: string;
  npwp: string;
  deedNumber: string;
  deedDate: string;
  notaryName?: string;
  documents: VendorDocRecord[];
  status: "ACTIVE" | "SUSPENDED" | "BLACKLISTED";
  createdAt: string;
}

export interface EmailOutboxRecord {
  id: string;
  to: string;
  subject: string;
  bodyText: string;
  actionUrl?: string;
  meta?: Record<string, string>;
  status: "SENT_LOCAL_OUTBOX" | "QUEUED_SMTP" | "SENT_SMTP" | "FAILED_SMTP";
  deliveryError?: string;
  sentAt?: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  eventTimestamp: string; // ISO-8601
  actorUserId: string | null;
  actorUsername: string;
  actorRole: string;
  ipAddress: string;
  module: string;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValues?: unknown;
  newValues?: unknown;
  notes: string;
}

export type CostCenterLevelType = "UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT";
export type CostCenterApprovalStatus = "PENDING_APPROVAL" | "ACTIVE" | "REJECTED";
export type CostCenterBatchType = "IMPORT_NEW" | "FORM_NEW" | "EDIT_BATCH";

export interface CostCenterRecord {
  id: string;
  code: string;
  name: string; // full path: "Unit" | "Unit > Sub-unit" | "Unit > Sub-unit > Sub sub-unit"
  ownName: string; // nama level CC sendiri
  levelType: CostCenterLevelType;
  parentCostCenterId: string | null;
  unitName: string;
  subUnitName: string | null;
  subSubUnitName: string | null;
  unitId: string | null;
  subUnitId: string | null;
  subSubUnitId: string | null;
  approvalStatus: CostCenterApprovalStatus;
  isActive: boolean;
  paguAmount?: number;
  adhocAmount?: number;
  batchId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CostCenterBatchEditProposal {
  targetCostCenterId: string;
  previousOwnName: string;
  previousFullName: string;
  previousIsActive: boolean;
  previousPaguAmount?: number;
  proposedOwnName: string;
  proposedFullName: string;
  proposedIsActive: boolean;
  proposedPaguAmount?: number;
  changeNotes: string;
  impactedDescendants: {
    id: string;
    code: string;
    currentFullName: string;
    proposedFullName: string;
    currentIsActive: boolean;
    proposedIsActive: boolean;
  }[];
}

export interface CostCenterBatchRecord {
  id: string;
  batchCode: string;
  batchType: CostCenterBatchType;
  sourceFileName: string | null;
  createdCostCenterIds: string[];
  editProposal: CostCenterBatchEditProposal | null;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  submittedBy: string;
  submittedByName: string;
  decidedBy: string | null;
  decidedByName: string | null;
  decisionNotes: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface CostCenterChangeRequestRecord {
  id: string;
  costCenterId: string;
  proposedCode: string;
  proposedName: string;
  proposedUnitId: string;
  proposedSubUnitId: string;
  proposedSubSubUnitId: string;
  proposedIsActive: boolean;
  changeNotes: string;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  requestedBy: string;
  requestedByName: string;
  decidedBy: string | null;
  decidedByName: string | null;
  decisionNotes: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface BudgetImportItemRecord {
  targetAllocationId?: string | null;
  costCenterId: string;
  costCenterCode: string;
  costCenterName: string;
  budgetName: string;
  budgetType: "CAPEX" | "OPEX" | "ADHOC";
  implementationQuarter: "Q1" | "Q2" | "Q3" | "Q4" | null;
  itemName?: string;
  annualBudget: number;
  allocatedBudget: number;
  adhocAmount?: number;
}

export interface BudgetImportBatchRecord {
  id: string;
  fiscalYear: number;
  fileName: string;
  totalRows: number;
  totalAnnualAmount: number;
  totalAllocatedAmount: number;
  items: BudgetImportItemRecord[];
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  uploadedBy: string;
  uploadedByName: string;
  approvedBy: string | null;
  approvedByName: string | null;
  rejectReason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface BudgetAllocationRecord {
  id: string;
  uid?: string; // Unique ID manusia-baca permanen, mis. MA-2026-0001
  costCenterId: string;
  fiscalYear: number;
  budgetName: string;
  budgetType: "CAPEX" | "OPEX" | "ADHOC";
  implementationQuarter: "Q1" | "Q2" | "Q3" | "Q4" | null;
  annualAmount: number;
  allocatedAmount: number;
  realizedAmount: number;
  heldAmount: number;
  updatedAt: string;
}

export function generateNextBudgetUid(
  allocations: { uid?: string; fiscalYear: number }[],
  fiscalYear: number,
): string {
  const prefix = `MA-${fiscalYear}-`;
  const used = new Set<string>();
  let maxSeq = 0;
  for (const a of allocations) {
    if (!a.uid) continue;
    const upper = a.uid.trim().toUpperCase();
    used.add(upper);
    if (upper.startsWith(prefix)) {
      const n = Number(upper.slice(prefix.length));
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  let next = maxSeq + 1;
  let candidate = `${prefix}${String(next).padStart(4, "0")}`;
  while (used.has(candidate)) {
    next += 1;
    candidate = `${prefix}${String(next).padStart(4, "0")}`;
  }
  return candidate;
}

export function getBudgetUid(alloc: { uid?: string; id: string } | null | undefined): string {
  if (!alloc) return "-";
  return alloc.uid && alloc.uid.trim().length > 0
    ? alloc.uid.trim()
    : alloc.id.slice(0, 8).toUpperCase();
}

export interface BudgetPlanRecord {
  id: string;
  planCode: string;
  budgetAllocationId: string;
  budgetName?: string;
  costCenterId: string;
  budgetType: "CAPEX" | "OPEX";
  title: string;
  estimatedAmount: number;
  initialHoldAmount?: number;
  /** Plafon Nominal Ad-hoc yang diajukan Requestor pada form Ajukan Penggunaan Budget (baru di-hold saat Submit PR). */
  plannedAdhocAmount?: number;
  /** False saat baru disimpan di form Ajukan Budget (belum mengurangi saldo); berubah true saat PR di-submit. */
  holdActivated?: boolean;
  regularHoldAmount?: number;
  adhocAllocationId?: string | null;
  adhocHoldAmount?: number;
  adhocHoldBreakdown?: { allocationId: string; amount: number }[];
  usesAdhoc?: boolean;
  adhocApprovalStage?: "PR" | null;
  plannedQuarter: "Q1" | "Q2" | "Q3" | "Q4";
  plannedYear: number;
  plannedStartDate?: string;
  plannedEndDate?: string;
  status:
    | "HOLD_BUDGET_SUBMITTED"
    | "USED_IN_PR"
    | "PR_APPROVED"
    | "CANCELLED"
    | "RELEASED";
  cancelReason: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetReallocationSourceItem {
  sourceAllocationId: string;
  sourceCostCenterId: string;
  sourceCostCenterCode: string;
  sourceCostCenterName: string;
  sourceBudgetName: string;
  sourceBudgetType: "CAPEX" | "OPEX" | "ADHOC";
  amount: number;
}

export interface BudgetReallocationRecord {
  id: string;
  reallocationCode: string;
  reallocationType?: "PAGU" | "BUDGET";
  fiscalYear: number;
  sources: BudgetReallocationSourceItem[];
  targetCostCenterId: string;
  targetCostCenterCode: string;
  targetCostCenterName: string;
  targetAllocationId?: string | null;
  targetBudgetType: "CAPEX" | "OPEX" | "ADHOC";
  targetBudgetName: string;
  targetQuarter: "Q1" | "Q2" | "Q3" | "Q4";
  totalAmount: number;
  notes: string;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  submittedBy: string;
  submittedByName: string;
  decidedBy: string | null;
  decidedByName: string | null;
  decisionNotes: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface BudgetLedgerHistoryRecord {
  id: string;
  budgetAllocationId: string;
  budgetPlanId: string | null;
  costCenterCode: string;
  budgetType: "CAPEX" | "OPEX" | "ADHOC";
  movementType:
    | "ALLOCATE"
    | "HOLD"
    | "UPGRADE_HOLD"
    | "RELEASE_CANCEL"
    | "RELEASE_REJECT"
    | "REALLOCATE_OUT"
    | "REALLOCATE_IN";
  amountDelta: number;
  balanceAfter: number;
  notes: string;
  actorUsername: string;
  createdAt: string;
}

export interface CatalogPriceVersionRecord {
  id: string;
  versionNo: number;
  materialCost: number;
  serviceCost: number;
  marginCost: number;
  taxCost: number;
  unitPrice: number;
  previousUnitPrice: number | null;
  diffPercentage: number | null;
  changeReason: string;
  analysisFile: {
    id: string;
    originalName: string;
    storedFileName: string;
    mimeType: string;
    sizeBytes: number;
  };
  createdBy: string;
  createdByUsername: string;
  ipAddress: string;
  createdAt: string;
}

export interface CatalogStatusHistoryRecord {
  id: string;
  oldIsActive: boolean;
  newIsActive: boolean;
  reason: string;
  changedByUsername: string;
  ipAddress: string;
  changedAt: string;
}

export interface CatalogItemRecord {
  id: string;
  itemCode: string;
  name: string;
  itemKind: "GOODS" | "SERVICE";
  category: string;
  uom: string;
  specification: string;
  currentPriceVersion: number;
  currentUnitPrice: number;
  isActive: boolean;
  priceVersions: CatalogPriceVersionRecord[];
  statusHistories: CatalogStatusHistoryRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface PrItemRecord {
  id: string;
  source: "CATALOG" | "NON_CATALOG";
  catalogItemId: string | null;
  itemCode: string;
  itemName: string;
  uom: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  specificationNote: string;
}

export interface PrAttachmentRecord {
  id: string;
  docType: "KAK_DRAFT" | "JUSTIFICATION" | "SUPPORTING";
  originalName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface PrApprovalStepRecord {
  id: string;
  levelOrder: number;
  requiredJobLevel: string;
  approverRoleCode: UserRoleCode;
  approverUserId: string | null;
  approverName: string | null;
  isSkippedDuplicate: boolean;
  decision: "PENDING" | "APPROVED" | "REVISION" | "REJECTED" | "SKIPPED";
  notes: string | null;
  decidedAt: string | null;
}

export interface PrRevisionHistoryRecord {
  versionNo: number;
  title: string;
  estimatedAmount: number;
  specification: string;
  submittedAt: string;
  notes: string;
}

export interface PurchaseRequisitionRecord {
  id: string;
  prNumber: string | null;
  budgetPlanId: string;
  costCenterId: string;
  orgUnitId: string;
  divisionCostCenterId?: string | null;
  divisionName?: string | null;
  departmentCostCenterId?: string | null;
  departmentName?: string | null;
  title: string;
  deliveryLocation?: string;
  budgetType: "CAPEX" | "OPEX";
  estimatedAmount: number;
  procurementMethod:
    | "DIRECT_APPOINTMENT"
    | "RFQ"
    | "E_BIDDING"
    | "REVERSE_AUCTION"
    | "OPEN"
    | "CLOSED"
    | null;
  currentVersion: number;
  status:
    | "DRAFT"
    | "WAIT_INTERNAL_APPR"
    | "WAIT_EPROC_REV"
    | "WAIT_MATRIX_APPR"
    | "NEED_REVISION"
    | "APPROVED"
    | "REJECTED";
  userRequirement: {
    itemSource?: "CATALOG" | "NON_CATALOG";
    itemName?: string;
    specification: string;
    volumeDescription: string;
    neededDate?: string;
    needStartDate: string;
    needEndDate: string;
    businessJustification: string;
  };
  items: PrItemRecord[];
  attachments: PrAttachmentRecord[];
  internalApprovedBy: string | null;
  internalApprovedByName: string | null;
  internalApprovedAt: string | null;
  internalNotes: string | null;
  eprocReviewedBy: string | null;
  eprocReviewedByName: string | null;
  eprocReviewedAt: string | null;
  eprocReviewNotes: string | null;
  eprocChecklist: {
    urComplete: boolean;
    kakAttached: boolean;
    budgetMatched: boolean;
  } | null;
  approvalSteps: PrApprovalStepRecord[];
  lastRevisionNote: string | null;
  lastRevisionByName: string | null;
  revisionHistory: PrRevisionHistoryRecord[];
  createdBy: string;
  createdByName: string;
  submittedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HpsItemRecord {
  id: string;
  catalogItemId: string;
  catalogItemCode: string;
  catalogItemName: string;
  uom: string;
  catalogPriceVersion: number;
  quantity: number;
  snapshotMaterialCost: number;
  snapshotServiceCost: number;
  snapshotMarginCost: number;
  snapshotTaxCost: number;
  snapshotUnitPrice: number;
  subtotalAmount: number;
  snapshotAnalysisFileId: string;
  snapshotAnalysisFileName: string;
  flaggedInactive: boolean;
}

export interface HpsApprovalStepRecord {
  id: string;
  levelOrder: number;
  requiredJobLevel: string;
  approverRoleCode: UserRoleCode;
  decision: "PENDING" | "APPROVED" | "REJECTED";
  decidedBy: string | null;
  decidedByName: string | null;
  notes: string | null;
  decidedAt: string | null;
}

export interface HpsVersionRecord {
  versionNo: number;
  totalHpsAmount: number;
  itemCount: number;
  submittedAt: string;
  rejectNotes: string | null;
  rejectedByName: string | null;
}

export interface HpsDocumentRecord {
  id: string;
  prId: string;
  hpsNumber: string | null;
  assignedQsUserId: string;
  assignedQsName: string;
  assignedByEprocId: string;
  assignedByEprocName: string;
  dueDate: string;
  assignmentNotes: string;
  sourceTemplateId: string | null;
  currentVersion: number;
  totalHpsAmount: number;
  status: "ASSIGNED" | "DRAFT" | "WAIT_APPROVAL" | "REVISION" | "APPROVED_LOCKED";
  items: HpsItemRecord[];
  approvalSteps: HpsApprovalStepRecord[];
  versions: HpsVersionRecord[];
  lastRejectNotes: string | null;
  lastRejectedByName: string | null;
  stampApproverName: string | null;
  stampApprovedAt: string | null;
  isPermanentlyLocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HpsTemplateRecord {
  id: string;
  sourceHpsId: string;
  sourceHpsNumber: string;
  templateName: string;
  items: {
    catalogItemId: string;
    itemCode: string;
    itemName: string;
    uom: string;
    defaultQuantity: number;
  }[];
  createdAt: string;
}

// ---------------------------------------------------------------------------
// MODUL PENGADAAN (FSD Pengadaan Part 1: Bagian A Seleksi Vendor & Prakualifikasi,
// Bagian B Penyusunan RKS/KAK & Formulasi Penilaian Teknis, Bagian C Finalisasi Dokumen)
// ---------------------------------------------------------------------------

export type ProcurementPackageStatus =
  // Bagian A: Seleksi Vendor & Prakualifikasi
  | "SELEKSI_VENDOR"
  | "PRAKUALIFIKASI"
  | "PRAKUALIFIKASI_ULANG"
  // Bagian B: Penyusunan RKS, KAK & Formulasi Admin & Teknis
  | "PENYUSUNAN_DOKUMEN"
  | "MENUNGGU_APPROVAL_FORMULASI"
  | "REVISI_FORMULASI"
  // Bagian C: Finalisasi Dokumen Persiapan
  | "FINALISASI_DOKUMEN"
  | "MENUNGGU_APPROVAL_USER"
  | "REVISI_DOKUMEN"
  | "MENUNGGU_REVIEW_KELENGKAPAN"
  // Bagian D: Undang Vendor & Aanwijzing
  | "SIAP_UNDANG_VENDOR"
  | "UNDANGAN_TERKIRIM"
  | "MENUNGGU_APPROVAL_ADDENDUM"
  | "REVISI_ADDENDUM"
  // Bagian E: Penerimaan Penawaran
  | "PENERIMAAN_PENAWARAN"
  | "PENAWARAN_DITUTUP"
  // Bagian F: Evaluasi & Shortlist
  | "EVALUASI_ADMIN"
  | "EVALUASI_TEKNIS"
  | "EVALUASI_HARGA"
  | "REVISI_DOKUMEN_PERSIAPAN"
  | "SHORTLIST_DITETAPKAN";

export type ProcurementMethodType = "LANGSUNG" | "TIDAK_LANGSUNG";

export interface ProcurementInvitationScheduleRecord {
  interestDeadline: string | null;
  qaStartAt: string | null;
  qaEndAt: string | null;
  onsiteAanwijzingAt: string | null;
  onsiteLocation: string | null;
  bidDeadline: string;
  adminOpenAt: string;
  techOpenAt: string;
  priceOpenAt: string;
}

export interface ProcurementInvitationRecord {
  id: string;
  vendorId: string;
  vendorCode: string;
  companyName: string;
  email: string;
  cycleNo: number;
  invitedAt: string;
  interestStatus: "PENDING" | "BERMINAT" | "TIDAK_BERPARTISIPASI";
  respondedAt: string | null;
  declineReason: string | null;
}

export interface ProcurementQaItemRecord {
  id: string;
  cycleNo: number;
  vendorId: string;
  vendorName: string;
  question: string;
  askedAt: string;
  answer: string | null;
  answeredByName: string | null;
  answeredAt: string | null;
}

export interface ProcurementAanwijzingOnsiteRecord {
  heldAt: string | null;
  location: string | null;
  requestorAttended: boolean;
  requestorAttendedAt: string | null;
  notes: string;
}

export interface ProcurementAanwijzingMinutesRecord {
  publishedAt: string;
  publishedByName: string;
  summary: string;
  file: ProcurementFileRecord | null;
}

export interface ProcurementBidClarificationRecord {
  id: string;
  requestedAt: string;
  requestedByName: string;
  requestNotes: string;
  deadline: string;
  responseText: string | null;
  responseFile: ProcurementFileRecord | null;
  respondedAt: string | null;
}

export interface ProcurementBidRecord {
  id: string;
  vendorId: string;
  vendorCode: string;
  companyName: string;
  email: string;
  cycleNo: number;
  submittedAt: string;
  adminDoc: ProcurementFileRecord;
  techDoc: ProcurementFileRecord;
  priceDoc: ProcurementFileRecord;
  quotedPrice: number | null;
  hardcopySent: boolean;
  hardcopyNotes: string | null;
  sealedHash: string;
  adminStatus: "PENDING" | "KLARIFIKASI" | "LOLOS" | "GUGUR";
  adminScore: number | null;
  adminNotes: string | null;
  adminEvaluatedAt: string | null;
  adminEvaluatedByName: string | null;
  clarifications: ProcurementBidClarificationRecord[];
  techStatus: "PENDING" | "LENGKAP" | "GUGUR";
  techNotes: string | null;
  techEvaluatedAt: string | null;
  techEvaluatedByName: string | null;
  priceStatus: "PENDING" | "LENGKAP" | "GUGUR";
  priceNotes: string | null;
  priceEvaluatedAt: string | null;
  priceEvaluatedByName: string | null;
  shortlisted: boolean;
}

export interface ProcurementPrepRevisionRecord {
  cycleNo: number;
  triggerStep: "STEP_52" | "STEP_61";
  reason: string;
  revisedAt: string;
  revisedByName: string;
}

export interface ProcurementFileRecord {
  id: string;
  originalName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedByName: string;
}

export interface ProcurementDocRequirementRecord {
  id: string;
  name: string;
  description: string;
  isMandatory: boolean;
}

export interface ProcurementSubmissionDocRecord {
  requirementId: string;
  requirementName: string;
  file: ProcurementFileRecord;
}

export interface ProcurementParticipantRecord {
  id: string;
  vendorId: string;
  vendorCode: string;
  companyName: string;
  email: string;
  categories: string[];
  /** INVITED = diundang Tim E-Proc (RFI), ANNOUNCEMENT = mendaftar via pengumuman terbuka, DIRECT = dipilih langsung (pengadaan tertutup) */
  source: "INVITED" | "ANNOUNCEMENT" | "DIRECT";
  round: number;
  invitedAt: string;
  submittedAt: string | null;
  documents: ProcurementSubmissionDocRecord[];
  result: "PENDING" | "LOLOS" | "GUGUR";
  resultNotes: string | null;
  autoDisqualified: boolean;
  evaluatedAt: string | null;
  evaluatedByName: string | null;
}

export interface ProcurementPrequalRoundRecord {
  round: number;
  reason: string;
  passedCount: number;
  decidedAt: string;
  decidedByName: string;
}

export interface ProcurementSubCriterionRecord {
  id: string;
  name: string;
  /** Bobot sub-kriteria (%) relatif terhadap kriteria induk; total per kriteria = 100% */
  weight: number;
}

export interface ProcurementCriterionRecord {
  id: string;
  name: string;
  description: string;
  /** Bobot kriteria (%) ; total seluruh kriteria = 100% */
  weight: number;
  subCriteria: ProcurementSubCriterionRecord[];
}

export interface ProcurementFormulationRecord {
  criteria: ProcurementCriterionRecord[];
  scaleMin: number;
  scaleMax: number;
}

export interface ProcurementEvalMatrixRowRecord {
  id: string;
  criterionId: string;
  criterionName: string;
  subCriterionId: string | null;
  subCriterionName: string | null;
  /** Bobot efektif (%) terhadap nilai total 100 */
  effectiveWeight: number;
  scaleMin: number;
  scaleMax: number;
}

export interface ProcurementApprovalStepRecord {
  id: string;
  levelOrder: number;
  requiredJobLevel: string;
  approverRoleCode: UserRoleCode;
  decision: "PENDING" | "APPROVED" | "REVISION";
  decidedBy: string | null;
  decidedByName: string | null;
  notes: string | null;
  decidedAt: string | null;
}

export interface ProcurementDocVersionRecord {
  id: string;
  stage: "FORMULASI" | "FINALISASI" | "ADDENDUM";
  versionNo: number;
  rksFile: ProcurementFileRecord | null;
  kakFile: ProcurementFileRecord | null;
  adminFormulation?: ProcurementFormulationRecord | null;
  formulation: ProcurementFormulationRecord | null;
  adminEvaluationMatrix?: ProcurementEvalMatrixRowRecord[];
  evaluationMatrix: ProcurementEvalMatrixRowRecord[];
  minAdminScore?: number | null;
  minShortlistScore: number | null;
  changeNotes: string;
  submittedAt: string;
  submittedByName: string;
  outcome: "PENDING" | "APPROVED" | "REVISION";
  outcomeNotes: string | null;
  outcomeByName: string | null;
  outcomeAt: string | null;
}

export interface ProcurementHistoryRecord {
  id: string;
  at: string;
  actorName: string;
  action: string;
  notes: string;
  status: ProcurementPackageStatus;
}

export interface ProcurementUserReviewRecord {
  decision: "PENDING" | "APPROVED" | "REVISION";
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  notes: string | null;
}

export interface ProcurementWeightComposition {
  adminWeight: number;
  techWeight: number;
  priceWeight: number;
}

export interface ProcurementCombinedMatrixRowRecord {
  id: string;
  category: "ADMIN" | "TEKNIS" | "HARGA";
  categoryWeight: number;
  criterionName: string;
  subCriterionName: string | null;
  internalWeight: number;
  effectiveWeight: number;
  scaleMin: number;
  scaleMax: number;
}

export interface ProcurementPackageRecord {
  id: string;
  packageNo: string;
  prId: string;
  prNumber: string;
  title: string;
  /** Jenis pengadaan sesuai isian PR: true = terbuka (prakualifikasi), false = tertutup */
  isOpen: boolean;
  status: ProcurementPackageStatus;
  requestorUserId: string;
  requestorName: string;

  // Bagian A: Seleksi Vendor & Prakualifikasi
  prequalRound: number;
  registrationDate: string | null;
  uploadDeadline: string | null;
  requirements: ProcurementDocRequirementRecord[];
  announcedAt: string | null;
  uploadClosedAt: string | null;
  prequalRounds: ProcurementPrequalRoundRecord[];
  participants: ProcurementParticipantRecord[];
  vendorSelectionCompletedAt: string | null;

  // Bagian B: Penyusunan RKS, KAK & Formulasi Admin & Teknis
  rksFile: ProcurementFileRecord | null;
  kakFile: ProcurementFileRecord | null;
  weightComposition?: ProcurementWeightComposition | null;
  adminFormulation?: ProcurementFormulationRecord | null;
  formulation: ProcurementFormulationRecord | null;
  formulationVersion: number;
  formulationLocked: boolean;
  formulationSteps: ProcurementApprovalStepRecord[];

  // Bagian C: Finalisasi Dokumen Persiapan
  procurementOfficerId: string | null;
  procurementOfficerName: string | null;
  poAssignedAt: string | null;
  poAssignedByName: string | null;
  finalRksFile: ProcurementFileRecord | null;
  finalKakFile: ProcurementFileRecord | null;
  adminEvaluationMatrix?: ProcurementEvalMatrixRowRecord[];
  evaluationMatrix: ProcurementEvalMatrixRowRecord[];
  combinedEvaluationMatrix?: ProcurementCombinedMatrixRowRecord[];
  minAdminScore?: number | null;
  minShortlistScore: number | null;
  finalVersion: number;
  userReview: ProcurementUserReviewRecord | null;
  completenessSteps: ProcurementApprovalStepRecord[];
  documentsLocked: boolean;
  documentsLockedAt: string | null;

  // Bagian D: Undang Vendor & Aanwijzing (Step 37-46c)
  procurementCycle?: number;
  procurementMethodType?: ProcurementMethodType | null;
  rfpRfqFile?: ProcurementFileRecord | null;
  invitationSchedule?: ProcurementInvitationScheduleRecord | null;
  invitedVendors?: ProcurementInvitationRecord[];
  qaBoard?: ProcurementQaItemRecord[];
  aanwijzingOnsite?: ProcurementAanwijzingOnsiteRecord | null;
  aanwijzingMinutes?: ProcurementAanwijzingMinutesRecord | null;
  addendumVersion?: number;
  addendumRksFile?: ProcurementFileRecord | null;
  addendumKakFile?: ProcurementFileRecord | null;
  addendumNotes?: string | null;
  addendumProposedSchedule?: {
    bidDeadline: string;
    adminOpenAt: string;
    techOpenAt: string;
    priceOpenAt: string;
  } | null;
  addendumSteps?: ProcurementApprovalStepRecord[];
  addendumApprovedAt?: string | null;

  // Bagian E: Penerimaan Penawaran (Step 47-51)
  bidClosedAt?: string | null;
  bids?: ProcurementBidRecord[];

  // Bagian F: Evaluasi & Shortlist (Step 52-63)
  prepRevisionHistory?: ProcurementPrepRevisionRecord[];
  adminOpenedAt?: string | null;
  adminOpenedByName?: string | null;
  techOpenedAt?: string | null;
  techOpenedByName?: string | null;
  priceOpenedAt?: string | null;
  priceOpenedByName?: string | null;
  shortlistEstablishedAt?: string | null;
  shortlistEstablishedByName?: string | null;
  shortlistNotes?: string | null;

  docVersions: ProcurementDocVersionRecord[];
  lastRevisionNotes: string | null;
  lastRevisionByName: string | null;
  history: ProcurementHistoryRecord[];
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface InAppNotificationRecord {
  id: string;
  recipientUserId: string | null;
  recipientEmail: string;
  title: string;
  message: string;
  actionUrl?: string;
  isRead: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface EprocStoreData {
  organizationUnits: OrgUnitRecord[];
  users: UserRecord[];
  passwordTokens: PasswordTokenRecord[];
  approvalMatrixRules: ApprovalMatrixRuleRecord[];
  systemParameters: SystemParameterRecord[];
  vendorRegistrations: VendorRegistrationRecord[];
  vendorRevisionCredentials: VendorRevisionCredentialRecord[];
  vendors: VendorRecord[];
  costCenters: CostCenterRecord[];
  companyBudgetCeilings?: Record<string, number>;
  costCenterBatches: CostCenterBatchRecord[];
  costCenterChangeRequests: CostCenterChangeRequestRecord[];
  budgetImportBatches: BudgetImportBatchRecord[];
  budgetReallocations: BudgetReallocationRecord[];
  budgetAllocations: BudgetAllocationRecord[];
  budgetPlans: BudgetPlanRecord[];
  budgetLedgerHistories: BudgetLedgerHistoryRecord[];
  catalogItems: CatalogItemRecord[];
  purchaseRequisitions: PurchaseRequisitionRecord[];
  hpsDocuments: HpsDocumentRecord[];
  hpsTemplates: HpsTemplateRecord[];
  procurementPackages: ProcurementPackageRecord[];
  inAppNotifications: InAppNotificationRecord[];
  emailOutbox: EmailOutboxRecord[];
  auditLogs: AuditLogRecord[];
}

const STORE_FILE = path.resolve(process.cwd(), "storage", "dev-store.json");

let writeLock: Promise<void> = Promise.resolve();

export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

async function createInitialStore(): Promise<EprocStoreData> {
  const now = new Date().toISOString();
  const unitHqId = crypto.randomUUID();
  const subUnitOpsId = crypto.randomUUID();
  const subSubProcId = crypto.randomUUID();

  const superAdminHash = await argon2.hash("CalpadiaAdmin#2026", {
    type: argon2.argon2id,
  });
  const eprocHash = await argon2.hash("CalpadiaEproc#2026", {
    type: argon2.argon2id,
  });

  const superAdminId = crypto.randomUUID();
  const eprocUserId = crypto.randomUUID();

  return {
    organizationUnits: [
      {
        id: unitHqId,
        parentId: null,
        code: "UNIT-HQ",
        name: "Calpadia Head Office",
        levelType: "UNIT",
        isActive: true,
        createdAt: now,
      },
      {
        id: subUnitOpsId,
        parentId: unitHqId,
        code: "SUB-OPS",
        name: "Divisi Operasional & Pengadaan",
        levelType: "SUB_UNIT",
        isActive: true,
        createdAt: now,
      },
      {
        id: subSubProcId,
        parentId: subUnitOpsId,
        code: "DEPT-EPROC",
        name: "Departemen E-Procurement",
        levelType: "SUB_SUB_UNIT",
        isActive: true,
        createdAt: now,
      },
    ],
    users: [
      {
        id: superAdminId,
        username: "superadmin",
        email: "superadmin@calpadia.local",
        passwordHash: superAdminHash,
        fullName: "Super Admin Sistem",
        accountType: "INTERNAL",
        roles: [
          "SUPER_ADMIN",
          "FINANCE_TEAM",
          "FINANCE_HEAD",
          "REQUESTOR",
          "APPROVER",
          "EPROC_TEAM",
          "PROCUREMENT_OFFICER",
          "HPS_QS",
        ],
        orgUnitId: unitHqId,
        jobLevel: "ADMIN",
        status: "ACTIVE",
        failedLoginCount: 0,
        lockedAt: null,
        lastLoginAt: null,
        createdAt: now,
      },
      {
        id: eprocUserId,
        username: "eproc.officer",
        email: "eproc@calpadia.local",
        passwordHash: eprocHash,
        fullName: "Petugas Tim E-Proc",
        accountType: "INTERNAL",
        roles: ["EPROC_TEAM"],
        orgUnitId: subSubProcId,
        jobLevel: "STAFF",
        status: "ACTIVE",
        failedLoginCount: 0,
        lockedAt: null,
        lastLoginAt: null,
        createdAt: now,
      },
    ],
    passwordTokens: [],
    approvalMatrixRules: [
      {
        id: crypto.randomUUID(),
        name: "PR Tier 1 (<= Rp 50.000.000)",
        entityType: "PR_MATRIX",
        matrixMode: "DYNAMIC",
        orgUnitId: null,
        minAmount: 0,
        maxAmount: 50000000,
        levels: [{ levelOrder: 1, approverRoleCode: "APPROVER", requiredJobLevel: "MANAGER" }],
        isActive: true,
        createdAt: now,
      },
      {
        id: crypto.randomUUID(),
        name: "PR Tier 2 (> Rp 50.000.000)",
        entityType: "PR_MATRIX",
        matrixMode: "DYNAMIC",
        orgUnitId: null,
        minAmount: 50000001,
        maxAmount: null,
        levels: [
          { levelOrder: 1, approverRoleCode: "APPROVER", requiredJobLevel: "MANAGER" },
          { levelOrder: 2, approverRoleCode: "APPROVER", requiredJobLevel: "DIRECTOR" },
        ],
        isActive: true,
        createdAt: now,
      },
      {
        id: crypto.randomUUID(),
        name: "Approval HPS Jenjang Tetap",
        entityType: "HPS",
        matrixMode: "FIXED",
        orgUnitId: null,
        minAmount: null,
        maxAmount: null,
        levels: [
          { levelOrder: 1, approverRoleCode: "APPROVER", requiredJobLevel: "MANAGER" },
          { levelOrder: 2, approverRoleCode: "APPROVER", requiredJobLevel: "DIRECTOR" },
        ],
        isActive: true,
        createdAt: now,
      },
    ],
    systemParameters: [
      {
        paramKey: "failed_login_limit",
        paramValue: "5",
        dataType: "INT",
        description: "Batas percobaan gagal login berturut-turut sebelum akun dikunci.",
        updatedAt: now,
      },
      {
        paramKey: "forgot_password_hours",
        paramValue: "24",
        dataType: "INT",
        description: "Masa berlaku link lupa password (jam).",
        updatedAt: now,
      },
      {
        paramKey: "vendor_temp_cred_days",
        paramValue: "7",
        dataType: "INT",
        description: "Masa berlaku link dan kredensial sementara revisi/aktivasi vendor (hari).",
        updatedAt: now,
      },
      {
        paramKey: "max_upload_mb",
        paramValue: "5",
        dataType: "INT",
        description: "Batas maksimal ukuran file lampiran (1 sampai 5 MB).",
        updatedAt: now,
      },
      {
        paramKey: "allowed_upload_extensions",
        paramValue: "pdf,xlsx,csv,jpg,png",
        dataType: "LIST",
        description: "Ekstensi file lampiran yang diizinkan sistem.",
        updatedAt: now,
      },
    ],
    vendorRegistrations: [],
    vendorRevisionCredentials: [],
    vendors: [],
    costCenters: [],
    companyBudgetCeilings: {},
    costCenterBatches: [],
    costCenterChangeRequests: [],
    budgetImportBatches: [],
    budgetReallocations: [],
    budgetAllocations: [],
    budgetPlans: [],
    budgetLedgerHistories: [],
    catalogItems: [],
    purchaseRequisitions: [],
    hpsDocuments: [],
    hpsTemplates: [],
    procurementPackages: [],
    inAppNotifications: [],
    emailOutbox: [],
    auditLogs: [
      {
        id: crypto.randomUUID(),
        eventTimestamp: now,
        actorUserId: null,
        actorUsername: "system",
        actorRole: "SYSTEM",
        ipAddress: "127.0.0.1",
        module: "SYSTEM",
        action: "BOOTSTRAP_SEED",
        entityType: "SYSTEM",
        entityId: null,
        notes: "Inisialisasi data awal Milestone 1 (Organisasi dasar, akun sistem, matrix, parameter max 5 MB).",
      },
    ],
  };
}

const PROCUREMENT_DEFAULT_PARAMS: Omit<SystemParameterRecord, "updatedAt">[] = [
  {
    paramKey: "procurement_min_passed_vendors",
    paramValue: "1",
    dataType: "INT",
    description: "Jumlah minimum vendor Lolos Prakualifikasi agar pengadaan terbuka dapat lanjut ke Penyusunan Dokumen.",
  },
  {
    paramKey: "procurement_min_bids_direct",
    paramValue: "1",
    dataType: "INT",
    description: "Jumlah minimum penawaran masuk & peserta lolos shortlist untuk metode Penunjukan Langsung.",
  },
  {
    paramKey: "procurement_min_bids_indirect",
    paramValue: "2",
    dataType: "INT",
    description: "Jumlah minimum penawaran masuk & peserta lolos shortlist untuk metode Tidak Langsung (Tender/Seleksi).",
  },
];

interface SeedAccountSpec {
  username: string;
  email: string;
  password: string;
  fullName: string;
  roles: UserRoleCode[];
  jobLevel: string;
}

const DEFAULT_ROLE_ACCOUNTS: SeedAccountSpec[] = [
  {
    username: "finance.staff",
    email: "finance.staff@calpadia.local",
    password: "CalpadiaFin#2026",
    fullName: "Staf Tim Finance",
    roles: ["FINANCE_TEAM"],
    jobLevel: "STAFF",
  },
  {
    username: "finance.head",
    email: "finance.head@calpadia.local",
    password: "CalpadiaHead#2026",
    fullName: "Kepala Divisi Finance",
    roles: ["FINANCE_HEAD"],
    jobLevel: "HEAD",
  },
  {
    username: "requestor.it",
    email: "requestor.it@calpadia.local",
    password: "CalpadiaIt#2026",
    fullName: "Requestor IT",
    roles: ["REQUESTOR"],
    jobLevel: "STAFF",
  },
  {
    username: "approver.mgr",
    email: "approver.mgr@calpadia.local",
    password: "CalpadiaAppr#2026",
    fullName: "Manager Approver",
    roles: ["APPROVER"],
    jobLevel: "MANAGER",
  },
  {
    username: "approver.dir",
    email: "approver.dir@calpadia.local",
    password: "CalpadiaDir#2026",
    fullName: "Direktur Approver",
    roles: ["APPROVER"],
    jobLevel: "DIRECTOR",
  },
  {
    username: "qs.hps",
    email: "qs.hps@calpadia.local",
    password: "CalpadiaQs#2026",
    fullName: "Penyusun HPS (QS)",
    roles: ["HPS_QS"],
    jobLevel: "STAFF",
  },
  {
    username: "procurement.officer",
    email: "procurement.officer@calpadia.local",
    password: "CalpadiaPo#2026",
    fullName: "Procurement Officer (PO)",
    roles: ["PROCUREMENT_OFFICER"],
    jobLevel: "OFFICER",
  },
];

async function ensureRoleAccounts(
  users: UserRecord[],
  defaultOrgUnitId: string | null,
): Promise<boolean> {
  let changed = false;
  const now = new Date().toISOString();
  for (const spec of DEFAULT_ROLE_ACCOUNTS) {
    if (!users.some((u) => u.username === spec.username)) {
      const passwordHash = await argon2.hash(spec.password, {
        type: argon2.argon2id,
      });
      users.push({
        id: crypto.randomUUID(),
        username: spec.username,
        email: spec.email,
        passwordHash,
        fullName: spec.fullName,
        accountType: "INTERNAL",
        roles: [...spec.roles],
        orgUnitId: defaultOrgUnitId,
        jobLevel: spec.jobLevel,
        status: "ACTIVE",
        failedLoginCount: 0,
        lockedAt: null,
        lastLoginAt: null,
        createdAt: now,
      });
      changed = true;
    }
  }
  return changed;
}

interface SeedDemoVendorSpec {
  username: string;
  email: string;
  password: string;
  vendorCode: string;
  companyName: string;
  businessEntityType: string;
  categories: string[];
  address: string;
  city: string;
  province: string;
  postalCode: string;
  phone: string;
  website: string;
  picName: string;
  picTitle: string;
  picPhone: string;
  nib: string;
  npwp: string;
  deedNumber: string;
  deedDate: string;
  notaryName: string;
}

const DEFAULT_DEMO_VENDORS: SeedDemoVendorSpec[] = [
  {
    username: "vendor.nusantara",
    email: "tender@nusantarasolusi.co.id",
    password: "CalpadiaVnd1#2026",
    vendorCode: "VND-2026-0001",
    companyName: "Nusantara Solusi Teknologi",
    businessEntityType: "PT",
    categories: [
      "Perangkat Keras & Infrastruktur TI",
      "Perangkat Lunak & Lisensi",
      "Jasa Konsultansi & Implementasi TI",
    ],
    address: "Jl. Jend. Sudirman Kav. 52-53, SCBD",
    city: "Jakarta Selatan",
    province: "DKI Jakarta",
    postalCode: "12190",
    phone: "021-51508801",
    website: "https://nusantarasolusi.co.id",
    picName: "Raka Pratama",
    picTitle: "Account Director",
    picPhone: "0812-8800-1101",
    nib: "1209000145821",
    npwp: "01.234.567.8-021.000",
    deedNumber: "AHU-0041291.AH.01.01.TAHUN 2021",
    deedDate: "2021-05-14",
    notaryName: "Dewi Anggraini, S.H., M.Kn.",
  },
  {
    username: "vendor.prima",
    email: "procurement@primainfra.co.id",
    password: "CalpadiaVnd2#2026",
    vendorCode: "VND-2026-0002",
    companyName: "Prima Infrastruktur Mandiri",
    businessEntityType: "PT",
    categories: [
      "Perangkat Keras & Infrastruktur TI",
      "Jaringan & Keamanan Siber",
      "Pengadaan Umum & Perkantoran",
    ],
    address: "Jl. HR. Rasuna Said Blok X-5 Kav. 11",
    city: "Jakarta Selatan",
    province: "DKI Jakarta",
    postalCode: "12950",
    phone: "021-52907702",
    website: "https://primainfra.co.id",
    picName: "Nadia Kusuma",
    picTitle: "Business Development Manager",
    picPhone: "0813-9900-2202",
    nib: "1209000289314",
    npwp: "02.876.543.2-012.000",
    deedNumber: "AHU-0087420.AH.01.01.TAHUN 2020",
    deedDate: "2020-08-20",
    notaryName: "Budi Santoso, S.H., M.Kn.",
  },
];

async function ensureDemoVendorAccounts(
  users: UserRecord[],
  vendors: VendorRecord[],
): Promise<boolean> {
  let changed = false;
  const now = new Date().toISOString();
  for (const spec of DEFAULT_DEMO_VENDORS) {
    let user = users.find((u) => u.username === spec.username);
    if (!user) {
      const passwordHash = await argon2.hash(spec.password, {
        type: argon2.argon2id,
      });
      user = {
        id: crypto.randomUUID(),
        username: spec.username,
        email: spec.email,
        passwordHash,
        fullName: `${spec.businessEntityType} ${spec.companyName}`,
        accountType: "VENDOR",
        roles: ["VENDOR"],
        orgUnitId: null,
        jobLevel: "VENDOR",
        status: "ACTIVE",
        failedLoginCount: 0,
        lockedAt: null,
        lastLoginAt: null,
        createdAt: now,
      };
      users.push(user);
      changed = true;
    }

    const existingVendor = vendors.find(
      (v) => v.userId === user!.id || v.vendorCode === spec.vendorCode,
    );
    if (!existingVendor) {
      vendors.push({
        id: crypto.randomUUID(),
        registrationId: `seed-reg-${spec.vendorCode.toLowerCase()}`,
        userId: user.id,
        vendorCode: spec.vendorCode,
        companyName: spec.companyName,
        businessEntityType: spec.businessEntityType,
        categories: [...spec.categories],
        address: spec.address,
        city: spec.city,
        province: spec.province,
        postalCode: spec.postalCode,
        phone: spec.phone,
        website: spec.website,
        picName: spec.picName,
        picTitle: spec.picTitle,
        picPhone: spec.picPhone,
        email: spec.email,
        nib: spec.nib,
        npwp: spec.npwp,
        deedNumber: spec.deedNumber,
        deedDate: spec.deedDate,
        notaryName: spec.notaryName,
        documents: [],
        status: "ACTIVE",
        createdAt: now,
      });
      changed = true;
    }
  }
  return changed;
}

async function normalizeLoadedStore(
  parsed: Partial<EprocStoreData>,
): Promise<{ normalized: EprocStoreData; changed: boolean }> {
  const users = parsed.users ?? [];
  const orgUnits = parsed.organizationUnits ?? [];
  // Pastikan akun superadmin eksisting punya seluruh role internal
  const admin = users.find((u) => u.username === "superadmin");
  if (admin) {
    const requiredRoles: UserRoleCode[] = [
      "SUPER_ADMIN",
      "FINANCE_TEAM",
      "FINANCE_HEAD",
      "REQUESTOR",
      "APPROVER",
      "EPROC_TEAM",
      "PROCUREMENT_OFFICER",
      "HPS_QS",
    ];
    for (const r of requiredRoles) {
      if (!admin.roles.includes(r)) {
        admin.roles.push(r);
      }
    }
  }
  let removedLegacyUsers = false;
  for (let i = users.length - 1; i >= 0; i--) {
    if (users[i].username === "requestor.ops") {
      users.splice(i, 1);
      removedLegacyUsers = true;
    }
  }
  const addedRoleAccounts = await ensureRoleAccounts(
    users,
    orgUnits[0]?.id ?? null,
  );
  const vendors = parsed.vendors ?? [];
  const addedDemoVendors = await ensureDemoVendorAccounts(users, vendors);
  const normalized: EprocStoreData = {
    organizationUnits: orgUnits,
    users,
    passwordTokens: parsed.passwordTokens ?? [],
    approvalMatrixRules: (parsed.approvalMatrixRules ?? []).map((rule) => {
      if (rule.entityType === "HPS" && rule.name === "Approval HPS Jenjang Tetap") {
        const hasHeadApprover = users.some(
          (u) => u.status === "ACTIVE" && u.roles.includes("APPROVER") && u.jobLevel.toUpperCase() === "HEAD",
        );
        if (!hasHeadApprover) {
          return {
            ...rule,
            levels: rule.levels.map((l) =>
              l.requiredJobLevel.toUpperCase() === "HEAD"
                ? { ...l, requiredJobLevel: "DIRECTOR" }
                : l,
            ),
          };
        }
      }
      return rule;
    }),
    systemParameters: parsed.systemParameters ?? [],
    vendorRegistrations: parsed.vendorRegistrations ?? [],
    vendorRevisionCredentials: parsed.vendorRevisionCredentials ?? [],
    vendors,
    costCenters: (parsed.costCenters ?? []).map((cc) => {
      const legacy = cc as Partial<CostCenterRecord>;
      const unitOrg = orgUnits.find((o) => o.id === legacy.unitId);
      const subOrg = orgUnits.find((o) => o.id === legacy.subUnitId);
      const subSubOrg = orgUnits.find((o) => o.id === legacy.subSubUnitId);
      const unitName = legacy.unitName ?? unitOrg?.name ?? legacy.name ?? "Unit";
      const subUnitName = legacy.subUnitName ?? subOrg?.name ?? null;
      const subSubUnitName = legacy.subSubUnitName ?? subSubOrg?.name ?? null;
      const levelType: CostCenterLevelType =
        legacy.levelType ??
        (subSubUnitName ? "SUB_SUB_UNIT" : subUnitName ? "SUB_UNIT" : "UNIT");
      const ownName =
        legacy.ownName ??
        (levelType === "SUB_SUB_UNIT"
          ? subSubUnitName ?? legacy.name ?? ""
          : levelType === "SUB_UNIT"
            ? subUnitName ?? legacy.name ?? ""
            : unitName);
      return {
        id: cc.id,
        code: cc.code,
        name: cc.name,
        ownName,
        levelType,
        parentCostCenterId: legacy.parentCostCenterId ?? null,
        unitName,
        subUnitName,
        subSubUnitName,
        unitId: legacy.unitId ?? null,
        subUnitId: legacy.subUnitId ?? null,
        subSubUnitId: legacy.subSubUnitId ?? null,
        approvalStatus: legacy.approvalStatus ?? "ACTIVE",
        isActive: cc.isActive,
        // Fitur Set Pagu sudah dihapus: pagu CC selalu dihitung dinamis dari total Mata Anggaran aktif per tahun fiskal
        paguAmount: 0,
        adhocAmount: 0,
        batchId: legacy.batchId ?? null,
        createdAt: cc.createdAt,
        updatedAt: cc.updatedAt,
      };
    }),
    companyBudgetCeilings: parsed.companyBudgetCeilings ?? {},
    costCenterBatches: parsed.costCenterBatches ?? [],
    costCenterChangeRequests: parsed.costCenterChangeRequests ?? [],
    budgetImportBatches: (parsed.budgetImportBatches ?? []).map((b) => ({
      ...b,
      items: (b.items ?? []).map((it) => {
        const legacy = it as Partial<BudgetImportItemRecord>;
        const rawName = (legacy.budgetName ?? legacy.itemName ?? "").trim();
        const isAdhocItem =
          it.budgetType === "ADHOC" || /\bad[\s-]?hoc\b/i.test(rawName);
        return {
          ...it,
          budgetType: isAdhocItem ? ("ADHOC" as const) : it.budgetType,
          budgetName: isAdhocItem
            ? "Ad-hoc"
            : rawName || `Anggaran ${it.budgetType}`,
          implementationQuarter: isAdhocItem
            ? null
            : (legacy.implementationQuarter ?? "Q1"),
        };
      }),
    })),
    budgetReallocations: parsed.budgetReallocations ?? [],
    budgetAllocations: [],
    budgetPlans: parsed.budgetPlans ?? [],
    budgetLedgerHistories: parsed.budgetLedgerHistories ?? [],
    catalogItems: parsed.catalogItems ?? [],
    purchaseRequisitions: parsed.purchaseRequisitions ?? [],
    hpsDocuments: parsed.hpsDocuments ?? [],
    hpsTemplates: parsed.hpsTemplates ?? [],
    procurementPackages: parsed.procurementPackages ?? [],
    inAppNotifications: parsed.inAppNotifications ?? [],
    emailOutbox: parsed.emailOutbox ?? [],
    auditLogs: parsed.auditLogs ?? [],
  };

  // Normalisasi & gabungkan seluruh Ad-hoc lama (CapEx/OpEx bernama "Ad-hoc") menjadi 1 baris ADHOC per Cost Center per Tahun
  let migratedAllocationsOrPagu = (parsed.costCenters ?? []).some(
    (c) => typeof (c as Partial<CostCenterRecord>).paguAmount === "number" && (c as Partial<CostCenterRecord>).paguAmount !== 0,
  );
  const mergedAdhocIdMap = new Map<string, string>();
  const adhocByCcYear = new Map<string, BudgetAllocationRecord>();
  const normalizedAllocs: BudgetAllocationRecord[] = [];

  for (const a of parsed.budgetAllocations ?? []) {
    const legacy = a as Partial<BudgetAllocationRecord>;
    const rawName = (legacy.budgetName ?? "").trim();
    const isAdhocItem = a.budgetType === "ADHOC" || /\bad[\s-]?hoc\b/i.test(rawName);

    if (isAdhocItem) {
      const key = `${a.costCenterId}::${a.fiscalYear}`;
      const existing = adhocByCcYear.get(key);
      if (
        a.budgetType !== "ADHOC" ||
        rawName !== "Ad-hoc" ||
        legacy.implementationQuarter !== null
      ) {
        migratedAllocationsOrPagu = true;
      }
      if (existing) {
        migratedAllocationsOrPagu = true;
        existing.annualAmount += Number(a.annualAmount) || 0;
        existing.allocatedAmount += Number(a.allocatedAmount) || 0;
        existing.realizedAmount += Number(a.realizedAmount) || 0;
        existing.heldAmount += Number(a.heldAmount) || 0;
        mergedAdhocIdMap.set(a.id, existing.id);
      } else {
        const cleanAdhoc: BudgetAllocationRecord = {
          ...a,
          budgetType: "ADHOC",
          budgetName: "Ad-hoc",
          implementationQuarter: null,
        };
        adhocByCcYear.set(key, cleanAdhoc);
        normalizedAllocs.push(cleanAdhoc);
      }
    } else {
      normalizedAllocs.push({
        ...a,
        budgetName: rawName || `Anggaran ${a.budgetType}`,
        implementationQuarter: legacy.implementationQuarter ?? "Q1",
      });
    }
  }
  normalized.budgetAllocations = normalizedAllocs;

  // Pastikan setiap Nilai Mata Anggaran memiliki Unique ID (UID) permanen, mis. MA-2026-0001
  for (const alloc of normalized.budgetAllocations) {
    if (!alloc.uid || !alloc.uid.trim()) {
      alloc.uid = generateNextBudgetUid(normalized.budgetAllocations, alloc.fiscalYear);
      migratedAllocationsOrPagu = true;
    }
  }

  // Repoint referensi plan & realokasi jika ada Ad-hoc yang digabung
  if (mergedAdhocIdMap.size > 0) {
    for (const p of normalized.budgetPlans) {
      if (mergedAdhocIdMap.has(p.budgetAllocationId)) {
        p.budgetAllocationId = mergedAdhocIdMap.get(p.budgetAllocationId)!;
      }
      if (p.adhocAllocationId && mergedAdhocIdMap.has(p.adhocAllocationId)) {
        p.adhocAllocationId = mergedAdhocIdMap.get(p.adhocAllocationId)!;
      }
      if (p.adhocHoldBreakdown && p.adhocHoldBreakdown.length > 0) {
        const combined = new Map<string, number>();
        for (const item of p.adhocHoldBreakdown) {
          const targetId = mergedAdhocIdMap.get(item.allocationId) ?? item.allocationId;
          combined.set(targetId, (combined.get(targetId) ?? 0) + item.amount);
        }
        p.adhocHoldBreakdown = Array.from(combined.entries()).map(([allocationId, amount]) => ({
          allocationId,
          amount,
        }));
      }
    }
    for (const r of normalized.budgetReallocations) {
      if (r.targetAllocationId && mergedAdhocIdMap.has(r.targetAllocationId)) {
        r.targetAllocationId = mergedAdhocIdMap.get(r.targetAllocationId)!;
      }
      for (const s of r.sources) {
        if (mergedAdhocIdMap.has(s.sourceAllocationId)) {
          s.sourceAllocationId = mergedAdhocIdMap.get(s.sourceAllocationId)!;
        }
      }
    }
  }

  // Migrasi satu kali (idempoten): selaraskan aturan pemakaian "Mata Anggaran reguler dulu, baru Ad-hoc".
  // Jika ada plan aktif (USED_IN_PR / PR_APPROVED) yang sedang menahan/merealisasikan dana Ad-hoc
  // padahal Mata Anggaran reguler-nya masih memiliki sisa tersedia, pindahkan kembali dari Ad-hoc -> Reguler.
  for (const plan of normalized.budgetPlans) {
    if (
      plan.holdActivated !== true ||
      (plan.status !== "USED_IN_PR" && plan.status !== "PR_APPROVED") ||
      (plan.adhocHoldAmount ?? 0) <= 0
    ) {
      continue;
    }

    const regularAlloc = normalized.budgetAllocations.find(
      (a) => a.id === plan.budgetAllocationId && a.budgetType !== "ADHOC",
    );
    if (!regularAlloc) continue;

    let regRem = Math.max(
      0,
      regularAlloc.allocatedAmount - regularAlloc.realizedAmount - regularAlloc.heldAmount,
    );
    if (regRem <= 0) continue;

    const isApproved = plan.status === "PR_APPROVED";
    const breakdown =
      plan.adhocHoldBreakdown && plan.adhocHoldBreakdown.length > 0
        ? plan.adhocHoldBreakdown.map((b) => ({ ...b }))
        : plan.adhocAllocationId
          ? [{ allocationId: plan.adhocAllocationId, amount: plan.adhocHoldAmount ?? 0 }]
          : (() => {
              const fallbackAdhoc = normalized.budgetAllocations.find(
                (a) =>
                  a.costCenterId === plan.costCenterId &&
                  a.fiscalYear === plan.plannedYear &&
                  a.budgetType === "ADHOC",
              );
              return fallbackAdhoc
                ? [{ allocationId: fallbackAdhoc.id, amount: plan.adhocHoldAmount ?? 0 }]
                : [];
            })();

    let totalMovedToReg = 0;
    const updatedBreakdown: { allocationId: string; amount: number }[] = [];

    for (const item of breakdown) {
      const adhocAlloc = normalized.budgetAllocations.find(
        (a) => a.id === item.allocationId && a.budgetType === "ADHOC",
      );
      if (!adhocAlloc || item.amount <= 0) continue;

      const sourcePool = isApproved ? adhocAlloc.realizedAmount : adhocAlloc.heldAmount;
      const movable = Math.min(item.amount, sourcePool, regRem);
      if (movable > 0) {
        if (isApproved) {
          adhocAlloc.realizedAmount = Math.max(0, adhocAlloc.realizedAmount - movable);
          regularAlloc.realizedAmount += movable;
        } else {
          adhocAlloc.heldAmount = Math.max(0, adhocAlloc.heldAmount - movable);
          regularAlloc.heldAmount += movable;
        }
        regRem = Math.max(0, regRem - movable);
        totalMovedToReg += movable;
      }

      const remainingOnBucket = Math.max(0, item.amount - movable);
      if (remainingOnBucket > 0) {
        updatedBreakdown.push({ allocationId: item.allocationId, amount: remainingOnBucket });
      }
    }

    if (totalMovedToReg > 0) {
      plan.regularHoldAmount = (plan.regularHoldAmount ?? 0) + totalMovedToReg;
      plan.adhocHoldAmount = Math.max(0, (plan.adhocHoldAmount ?? 0) - totalMovedToReg);
      plan.adhocHoldBreakdown = updatedBreakdown;
      plan.usesAdhoc = plan.adhocHoldAmount > 0;
      if (plan.adhocHoldAmount === 0) {
        plan.adhocAllocationId = null;
      } else {
        plan.adhocAllocationId = updatedBreakdown[0]?.allocationId ?? plan.adhocAllocationId;
      }
      migratedAllocationsOrPagu = true;
    }
  }

  // Parameter sistem Modul Pengadaan (idempoten)
  let addedProcurementParams = false;
  for (const param of PROCUREMENT_DEFAULT_PARAMS) {
    if (!normalized.systemParameters.some((p) => p.paramKey === param.paramKey)) {
      normalized.systemParameters.push({ ...param, updatedAt: new Date().toISOString() });
      addedProcurementParams = true;
    }
  }

  // Standarisasi skala penilaian & matriks pengadaan ke 0-100 untuk seluruh paket eksisting (idempoten)
  let normalizedProcurementScales = false;
  for (const pkg of normalized.procurementPackages) {
    if (pkg.adminFormulation && (pkg.adminFormulation.scaleMin !== 0 || pkg.adminFormulation.scaleMax !== 100)) {
      pkg.adminFormulation.scaleMin = 0;
      pkg.adminFormulation.scaleMax = 100;
      normalizedProcurementScales = true;
    }
    if (pkg.formulation && (pkg.formulation.scaleMin !== 0 || pkg.formulation.scaleMax !== 100)) {
      pkg.formulation.scaleMin = 0;
      pkg.formulation.scaleMax = 100;
      normalizedProcurementScales = true;
    }
    for (const row of pkg.adminEvaluationMatrix ?? []) {
      if (row.scaleMin !== 0 || row.scaleMax !== 100) {
        row.scaleMin = 0;
        row.scaleMax = 100;
        normalizedProcurementScales = true;
      }
    }
    for (const row of pkg.evaluationMatrix ?? []) {
      if (row.scaleMin !== 0 || row.scaleMax !== 100) {
        row.scaleMin = 0;
        row.scaleMax = 100;
        normalizedProcurementScales = true;
      }
    }
    for (const ver of pkg.docVersions ?? []) {
      if (ver.adminFormulation && (ver.adminFormulation.scaleMin !== 0 || ver.adminFormulation.scaleMax !== 100)) {
        ver.adminFormulation.scaleMin = 0;
        ver.adminFormulation.scaleMax = 100;
        normalizedProcurementScales = true;
      }
      if (ver.formulation && (ver.formulation.scaleMin !== 0 || ver.formulation.scaleMax !== 100)) {
        ver.formulation.scaleMin = 0;
        ver.formulation.scaleMax = 100;
        normalizedProcurementScales = true;
      }
      for (const row of ver.adminEvaluationMatrix ?? []) {
        if (row.scaleMin !== 0 || row.scaleMax !== 100) {
          row.scaleMin = 0;
          row.scaleMax = 100;
          normalizedProcurementScales = true;
        }
      }
      for (const row of ver.evaluationMatrix ?? []) {
        if (row.scaleMin !== 0 || row.scaleMax !== 100) {
          row.scaleMin = 0;
          row.scaleMax = 100;
          normalizedProcurementScales = true;
        }
      }
    }
  }

  return {
    normalized,
    changed:
      addedRoleAccounts ||
      addedDemoVendors ||
      removedLegacyUsers ||
      migratedAllocationsOrPagu ||
      addedProcurementParams ||
      normalizedProcurementScales,
  };
}

declare global {
  var __calpadiaStoreCache:
    | { updatedAtIso: string; data: EprocStoreData }
    | undefined;
}

async function readStoreFromPostgres(): Promise<EprocStoreData> {
  await ensurePersistenceTables();
  const pool = getPgPool();
  const cached = globalThis.__calpadiaStoreCache;

  if (cached) {
    const res = await pool.query<{
      updated_at: string;
      data: Partial<EprocStoreData> | null;
    }>(
      `SELECT updated_at::text AS updated_at,
              CASE WHEN updated_at > $1::timestamptz THEN data ELSE NULL END AS data
       FROM eproc_app_state WHERE id = 'primary' LIMIT 1`,
      [cached.updatedAtIso],
    );
    if (res.rows.length > 0) {
      const row = res.rows[0];
      if (row.data === null) {
        return cached.data;
      }
      const { normalized, changed } = await normalizeLoadedStore(row.data);
      let effectiveUpdatedAt = row.updated_at;
      if (changed) {
        const upd = await pool.query<{ updated_at: string }>(
          `UPDATE eproc_app_state SET data = $1::jsonb, updated_at = NOW() WHERE id = 'primary' RETURNING updated_at::text AS updated_at`,
          [JSON.stringify(normalized)],
        );
        if (upd.rows[0]?.updated_at) effectiveUpdatedAt = upd.rows[0].updated_at;
      }
      globalThis.__calpadiaStoreCache = { updatedAtIso: effectiveUpdatedAt, data: normalized };
      return normalized;
    }
  }

  const res = await pool.query<{ updated_at: string; data: Partial<EprocStoreData> }>(
    `SELECT updated_at::text AS updated_at, data FROM eproc_app_state WHERE id = 'primary' LIMIT 1`,
  );
  if (res.rows.length > 0 && res.rows[0].data) {
    const { normalized, changed } = await normalizeLoadedStore(res.rows[0].data);
    let effectiveUpdatedAt = res.rows[0].updated_at;
    if (changed) {
      const upd = await pool.query<{ updated_at: string }>(
        `UPDATE eproc_app_state SET data = $1::jsonb, updated_at = NOW() WHERE id = 'primary' RETURNING updated_at::text AS updated_at`,
        [JSON.stringify(normalized)],
      );
      if (upd.rows[0]?.updated_at) effectiveUpdatedAt = upd.rows[0].updated_at;
    }
    globalThis.__calpadiaStoreCache = { updatedAtIso: effectiveUpdatedAt, data: normalized };
    return normalized;
  }

  const initial = await createInitialStore();
  await ensureRoleAccounts(initial.users, initial.organizationUnits[0]?.id ?? null);
  await ensureDemoVendorAccounts(initial.users, initial.vendors);
  await pool.query(
    `INSERT INTO eproc_app_state (id, data, updated_at)
     VALUES ('primary', $1::jsonb, NOW())
     ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(initial)],
  );
  const recheck = await pool.query<{ updated_at: string; data: Partial<EprocStoreData> }>(
    `SELECT updated_at::text AS updated_at, data FROM eproc_app_state WHERE id = 'primary' LIMIT 1`,
  );
  if (recheck.rows.length > 0 && recheck.rows[0].data) {
    const { normalized } = await normalizeLoadedStore(recheck.rows[0].data);
    globalThis.__calpadiaStoreCache = {
      updatedAtIso: recheck.rows[0].updated_at,
      data: normalized,
    };
    return normalized;
  }
  return initial;
}

export async function readStore(): Promise<EprocStoreData> {
  if (isPostgresPersistenceEnabled()) {
    return readStoreFromPostgres();
  }

  try {
    const raw = await fs.readFile(STORE_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<EprocStoreData>;
    const { normalized, changed } = await normalizeLoadedStore(parsed);
    if (changed) {
      await fs.writeFile(STORE_FILE, JSON.stringify(normalized, null, 2), "utf8");
    }
    return normalized;
  } catch {
    const initial = await createInitialStore();
    await ensureRoleAccounts(initial.users, initial.organizationUnits[0]?.id ?? null);
    await ensureDemoVendorAccounts(initial.users, initial.vendors);
    await fs.mkdir(path.dirname(STORE_FILE), { recursive: true });
    await fs.writeFile(STORE_FILE, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  }
}

export async function mutateStore<T>(
  mutator: (data: EprocStoreData) => Promise<T> | T,
): Promise<T> {
  if (isPostgresPersistenceEnabled()) {
    await ensurePersistenceTables();
    const pool = getPgPool();
    const maxAttempts = 2;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const client = await pool.connect();
      try {
        // Gabungkan BEGIN + seluruh SET LOCAL dalam 1 round-trip jaringan (hemat 3 RTT per mutasi)
        await client.query(
          "BEGIN; SET LOCAL lock_timeout = '8000'; SET LOCAL statement_timeout = '20000'; SET LOCAL idle_in_transaction_session_timeout = '15000';",
        );

        let res = await client.query<{ data: Partial<EprocStoreData> }>(
          `SELECT data FROM eproc_app_state WHERE id = 'primary' FOR UPDATE`,
        );
        if (res.rows.length === 0) {
          const initial = await createInitialStore();
          await ensureRoleAccounts(initial.users, initial.organizationUnits[0]?.id ?? null);
          await ensureDemoVendorAccounts(initial.users, initial.vendors);
          await client.query(
            `INSERT INTO eproc_app_state (id, data, updated_at)
             VALUES ('primary', $1::jsonb, NOW())
             ON CONFLICT (id) DO NOTHING`,
            [JSON.stringify(initial)],
          );
          res = await client.query<{ data: Partial<EprocStoreData> }>(
            `SELECT data FROM eproc_app_state WHERE id = 'primary' FOR UPDATE`,
          );
        }
        const { normalized } = await normalizeLoadedStore(res.rows[0]?.data ?? {});
        const result = await mutator(normalized);
        if (normalized.auditLogs.length > 500) normalized.auditLogs.length = 500;
        if (normalized.emailOutbox.length > 200) normalized.emailOutbox.length = 200;
        if (normalized.budgetLedgerHistories.length > 500) {
          normalized.budgetLedgerHistories.length = 500;
        }
        const upd = await client.query<{ updated_at: string }>(
          `UPDATE eproc_app_state SET data = $1::jsonb, updated_at = NOW() WHERE id = 'primary' RETURNING updated_at::text AS updated_at`,
          [JSON.stringify(normalized)],
        );
        await client.query("COMMIT");
        if (upd.rows[0]?.updated_at) {
          globalThis.__calpadiaStoreCache = {
            updatedAtIso: upd.rows[0].updated_at,
            data: normalized,
          };
        } else {
          globalThis.__calpadiaStoreCache = undefined;
        }
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        globalThis.__calpadiaStoreCache = undefined;
        lastError = err;
        const pgCode = (err as { code?: string } | null)?.code;
        if (pgCode === "55P03" && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        throw err;
      } finally {
        client.release();
      }
    }
    throw lastError;
  }

  let result!: T;
  const run = writeLock.then(async () => {
    const data = await readStore();
    result = await mutator(data);
    await fs.mkdir(path.dirname(STORE_FILE), { recursive: true });
    const tmp = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmp, STORE_FILE);
  });
  writeLock = run.catch(() => {});
  await run;
  return result;
}

export function getParamInt(
  data: EprocStoreData,
  key: string,
  fallback: number,
): number {
  const found = data.systemParameters.find((p) => p.paramKey === key);
  const num = Number(found?.paramValue);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

export function appendAuditLog(
  data: EprocStoreData,
  entry: Omit<AuditLogRecord, "id" | "eventTimestamp">,
): void {
  data.auditLogs.unshift({
    id: crypto.randomUUID(),
    eventTimestamp: new Date().toISOString(),
    ...entry,
  });
  if (data.auditLogs.length > 1000) {
    data.auditLogs.length = 1000;
  }
}

export function queueEmailOutbox(
  data: EprocStoreData,
  email: Omit<EmailOutboxRecord, "id" | "status" | "createdAt" | "deliveryError" | "sentAt">,
): EmailOutboxRecord {
  const smtpReady = isSmtpConfigured();
  const now = new Date().toISOString();
  const record: EmailOutboxRecord = {
    id: crypto.randomUUID(),
    status: smtpReady ? "QUEUED_SMTP" : "SENT_LOCAL_OUTBOX",
    createdAt: now,
    ...email,
  };
  data.emailOutbox.unshift(record);
  if (data.emailOutbox.length > 500) {
    data.emailOutbox.length = 500;
  }

  // Sinkronkan juga ke notifikasi web (in-app) untuk masing-masing akun/role penerima
  const normalizedTo = email.to.trim().toLowerCase();
  const recipientUser = data.users.find(
    (u) => u.email.trim().toLowerCase() === normalizedTo,
  );
  const cleanTitle = email.subject
    .replace(/^\[E-Procurement Calpadia\]\s*/i, "")
    .trim();
  if (!Array.isArray(data.inAppNotifications)) {
    data.inAppNotifications = [];
  }
  data.inAppNotifications.unshift({
    id: crypto.randomUUID(),
    recipientUserId: recipientUser?.id ?? null,
    recipientEmail: normalizedTo,
    title: cleanTitle || email.subject,
    message: email.bodyText,
    actionUrl: email.actionUrl,
    isRead: false,
    createdAt: now,
    readAt: null,
  });
  if (data.inAppNotifications.length > 500) {
    data.inAppNotifications.length = 500;
  }

  if (smtpReady) {
    // Kirim secara asinkron di luar lock mutateStore agar respons API cepat dan tidak deadlock
    setTimeout(() => {
      void sendSmtpEmail({
        id: record.id,
        to: record.to,
        subject: record.subject,
        bodyText: record.bodyText,
        actionUrl: record.actionUrl,
      }).then((res) => {
        if (res.mode === "LOCAL_ONLY") return;
        return mutateStore((store) => {
          const item = store.emailOutbox.find((e) => e.id === record.id);
          if (!item) return;
          if (res.mode === "SENT_SMTP") {
            item.status = "SENT_SMTP";
            item.sentAt = new Date().toISOString();
            item.deliveryError = undefined;
          } else {
            item.status = "FAILED_SMTP";
            item.deliveryError = res.error;
          }
        });
      });
    }, 0);
  }

  return record;
}
