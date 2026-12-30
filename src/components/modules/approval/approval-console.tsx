"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle,
  FileText,
  MagnifyingGlass,
  Stamp,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  BudgetUtilizationMeter,
  PrWorkflowStepper,
} from "@/components/ui/procurement-visuals";
import { formatDateTimeID, formatIDR } from "@/lib/format";

interface CostCenterSnapshot {
  code: string;
  name: string;
  unit: string;
  subUnit: string;
  subSubUnit: string;
  isActive: boolean;
}

interface BudgetImportItemRow {
  costCenterCode: string;
  costCenterName: string;
  budgetName?: string;
  budgetType: string;
  implementationQuarter?: string;
  itemName?: string;
  annualBudget: number;
  allocatedBudget: number;
  adhocAmount?: number;
}

interface PrItemSnap {
  id: string;
  source: "CATALOG" | "NON_CATALOG";
  itemCode: string;
  itemName: string;
  uom: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  specificationNote: string;
}

interface PrAttachmentSnap {
  id: string;
  docType: string;
  originalName: string;
}

interface PrStepSnap {
  id: string;
  levelOrder: number;
  requiredJobLevel: string;
  approverName: string | null;
  isSkippedDuplicate: boolean;
  decision: string;
  notes: string | null;
}

interface HpsItemSnap {
  id: string;
  catalogItemCode: string;
  catalogItemName: string;
  catalogPriceVersion: number;
  uom: string;
  quantity: number;
  snapshotMaterialCost?: number;
  snapshotServiceCost?: number;
  snapshotMarginCost?: number;
  snapshotTaxCost?: number;
  snapshotUnitPrice: number;
  subtotalAmount: number;
  snapshotAnalysisFileId: string;
  snapshotAnalysisFileName: string;
}

interface HpsStepSnap {
  id: string;
  levelOrder: number;
  requiredJobLevel: string;
  decision: string;
  decidedByName: string | null;
  notes: string | null;
}

interface HpsVersionSnap {
  versionNo: number;
  totalHpsAmount: number;
  itemCount: number;
  submittedAt: string;
  rejectNotes: string | null;
  rejectedByName: string | null;
}

type ApprovalEntityType =
  | "COST_CENTER_BATCH"
  | "COST_CENTER_EDIT"
  | "BUDGET_IMPORT"
  | "BUDGET_REALLOCATION"
  | "PR_INTERNAL"
  | "PR_MATRIX"
  | "HPS"
  | "PROCUREMENT_FORMULATION"
  | "PROCUREMENT_USER_REVIEW"
  | "PROCUREMENT_COMPLETENESS"
  | "PROCUREMENT_ADDENDUM";

interface ProcurementFileSnap {
  id: string;
  originalName: string;
  uploadedByName?: string;
  uploadedAt?: string;
}

interface ProcurementFormulationSnap {
  scaleMin: number;
  scaleMax: number;
  criteria: {
    id: string;
    name: string;
    description: string;
    weight: number;
    subCriteria: { id: string; name: string; weight: number }[];
  }[];
}

interface ProcurementEvalMatrixSnap {
  id: string;
  criterionName: string;
  subCriterionName: string | null;
  effectiveWeight: number;
  scaleMin: number;
  scaleMax: number;
}

interface ProcurementStepSnap {
  id: string;
  levelOrder: number;
  requiredJobLevel: string;
  decision: string;
  decidedByName: string | null;
  notes: string | null;
}

interface ProcurementDocVerSnap {
  id: string;
  versionNo: number;
  changeNotes: string;
  submittedAt: string;
  submittedByName: string;
  outcome: string;
  outcomeNotes: string | null;
  outcomeByName: string | null;
}

interface CostCenterBatchCreatedRow {
  id: string;
  code: string;
  name: string;
  ownName: string;
  levelType: "UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT";
  unitName: string;
  subUnitName: string | null;
  subSubUnitName: string | null;
  paguAmount?: number;
  adhocAmount?: number;
  approvalStatus: string;
}

interface CostCenterBatchEditSnap {
  targetCostCenterId: string;
  targetCostCenterCode: string;
  targetLevelType: "UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT";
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

interface ApprovalItem {
  queueKey: string;
  id: string;
  entityType: ApprovalEntityType;
  referenceNo: string;
  title: string;
  submittedByName: string;
  nominal: number | null;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "REVISION";
  canCurrentUserDecide?: boolean;
  currentUserDecision?: "APPROVED" | "REJECTED" | "REVISION" | null;
  actionBlockedReason?: string | null;
  stageLabel?: string;
  createdAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  decisionNotes: string | null;
  detail: {
    batchCode?: string;
    batchType?: "IMPORT_NEW" | "FORM_NEW" | "EDIT_BATCH";
    sourceFileName?: string | null;
    createdCostCenters?: CostCenterBatchCreatedRow[];
    editProposal?: CostCenterBatchEditSnap | null;
    changeNotes?: string;
    before?: CostCenterSnapshot | null;
    after?: CostCenterSnapshot;
    fiscalYear?: number;
    fileName?: string;
    totalAnnualAmount?: number;
    totalAllocatedAmount?: number;
    items?: BudgetImportItemRow[];
    reallocationCode?: string;
    reallocationType?: "PAGU" | "BUDGET";
    reallocationSources?: {
      sourceCostCenterCode: string;
      sourceCostCenterName: string;
      sourceBudgetName: string;
      sourceBudgetType: string;
      amount: number;
    }[];
    reallocationTarget?: {
      costCenterCode: string;
      costCenterName: string;
      budgetType: string;
      budgetName: string;
      quarter: string;
      totalAmount: number;
      isNewBudget?: boolean;
    };
    prNumber?: string;
    budgetType?: string;
    budgetName?: string;
    budgetPlanCode?: string;
    budgetHoldAmount?: number;
    realTimeRegularAllocated?: number;
    realTimeRegularRealized?: number;
    realTimeRegularHeld?: number;
    realTimeRegularRemaining?: number;
    realTimeAdhocRemaining?: number;
    prRegularHoldAmount?: number;
    prAdhocHoldAmount?: number;
    procurementMethod?: string | null;
    eprocReviewedByName?: string | null;
    eprocReviewNotes?: string | null;
    internalApprovedByName?: string | null;
    costCenterLabel?: string;
    orgUnitLabel?: string;
    deliveryLocation?: string;
    userRequirement?: {
      itemSource?: "CATALOG" | "NON_CATALOG";
      itemName?: string;
      specification: string;
      volumeDescription: string;
      neededDate?: string;
      needStartDate: string;
      needEndDate: string;
      businessJustification: string;
    };
    prItems?: PrItemSnap[];
    attachments?: PrAttachmentSnap[];
    approvalSteps?: PrStepSnap[];
    hpsNumber?: string | null;
    prEstimatedAmount?: number;
    totalHpsAmount?: number;
    assignedQsName?: string;
    dueDate?: string;
    isPermanentlyLocked?: boolean;
    stampApproverName?: string | null;
    stampApprovedAt?: string | null;
    hpsItems?: HpsItemSnap[];
    hpsSteps?: HpsStepSnap[];
    hpsVersions?: HpsVersionSnap[];
    packageNo?: string;
    formulationVersion?: number;
    formulationLocked?: boolean;
    finalVersion?: number;
    documentsLocked?: boolean;
    documentsLockedAt?: string | null;
    procurementOfficerName?: string | null;
    rksFile?: ProcurementFileSnap | null;
    kakFile?: ProcurementFileSnap | null;
    weightComposition?: {
      adminWeight: number;
      techWeight: number;
      priceWeight: number;
    } | null;
    adminFormulation?: ProcurementFormulationSnap | null;
    formulation?: ProcurementFormulationSnap | null;
    adminEvaluationMatrix?: ProcurementEvalMatrixSnap[];
    evaluationMatrix?: ProcurementEvalMatrixSnap[];
    combinedEvaluationMatrix?: {
      id: string;
      category: "ADMIN" | "TEKNIS" | "HARGA";
      categoryWeight: number;
      criterionName: string;
      subCriterionName: string | null;
      internalWeight: number;
      effectiveWeight: number;
      scaleMin: number;
      scaleMax: number;
    }[];
    minAdminScore?: number | null;
    minShortlistScore?: number | null;
    addendumVersion?: number;
    addendumNotes?: string;
    addendumProposedSchedule?: {
      bidDeadline: string;
      adminOpenAt: string;
      techOpenAt: string;
      priceOpenAt: string;
    } | null;
    userReview?: {
      decision: string;
      decidedByName: string | null;
      decidedAt: string | null;
      notes: string | null;
    } | null;
    procurementSteps?: ProcurementStepSnap[];
    docVersions?: ProcurementDocVerSnap[];
  };
}

const ENTITY_LABEL: Record<ApprovalEntityType, string> = {
  COST_CENTER_BATCH: "Batch Cost Center",
  COST_CENTER_EDIT: "Edit Cost Center",
  BUDGET_IMPORT: "Import Anggaran",
  BUDGET_REALLOCATION: "Realokasi Anggaran",
  PR_INTERNAL: "PR Internal",
  PR_MATRIX: "PR Matrix",
  HPS: "Approval HPS",
  PROCUREMENT_FORMULATION: "Pengadaan · Formulasi",
  PROCUREMENT_USER_REVIEW: "Pengadaan · Konfirmasi User",
  PROCUREMENT_COMPLETENESS: "Pengadaan · Kelengkapan",
  PROCUREMENT_ADDENDUM: "Pengadaan · Addendum",
};

function derivePrStepperStatus(item: ApprovalItem) {
  if (item.status === "REJECTED") return "REJECTED" as const;
  if (item.status === "REVISION") return "NEED_REVISION" as const;
  if (item.entityType === "PR_INTERNAL") {
    return item.status === "PENDING_APPROVAL"
      ? ("WAIT_INTERNAL_APPR" as const)
      : ("WAIT_EPROC_REV" as const);
  }
  return item.status === "PENDING_APPROVAL"
    ? ("WAIT_MATRIX_APPR" as const)
    : ("APPROVED" as const);
}

export function ApprovalConsole() {
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [statusFilter, setStatusFilter] = useState<
    "PENDING_APPROVAL" | "ALL" | "APPROVED" | "REVISION" | "REJECTED"
  >("PENDING_APPROVAL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [detailTableSearch, setDetailTableSearch] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const [notes, setNotes] = useState("");
  const [deciding, setDeciding] = useState(false);

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/approvals", { cache: "no-store" });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        items?: ApprovalItem[];
        userRoles?: string[];
      };
      if (!res.ok || !json.ok) {
        setError(json.error ?? "Gagal memuat List Approval.");
        return;
      }
      setItems(json.items ?? []);
      setUserRoles(json.userRoles ?? []);
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  const canFinanceApprove =
    userRoles.includes("FINANCE_HEAD") || userRoles.includes("SUPER_ADMIN");
  const canGeneralApprove =
    userRoles.includes("APPROVER") || userRoles.includes("SUPER_ADMIN");
  const canRequestorReview =
    userRoles.includes("REQUESTOR") || userRoles.includes("SUPER_ADMIN");

  const canActOnItem = (item: ApprovalItem) =>
    item.status === "PENDING_APPROVAL" && item.canCurrentUserDecide !== false;

  const counts = {
    PENDING_APPROVAL: items.filter((i) => canActOnItem(i)).length,
    ALL: items.length,
    APPROVED: items.filter(
      (i) => i.status === "APPROVED" || (i.status === "PENDING_APPROVAL" && i.currentUserDecision === "APPROVED"),
    ).length,
    REVISION: items.filter(
      (i) => i.status === "REVISION" || (i.status === "PENDING_APPROVAL" && i.currentUserDecision === "REVISION"),
    ).length,
    REJECTED: items.filter(
      (i) => i.status === "REJECTED" || (i.status === "PENDING_APPROVAL" && i.currentUserDecision === "REJECTED"),
    ).length,
  };

  const filtered = items.filter((item) => {
    const matchType = typeFilter === "ALL" || item.entityType === typeFilter;
    const matchStatus =
      statusFilter === "ALL"
        ? true
        : statusFilter === "PENDING_APPROVAL"
          ? canActOnItem(item)
          : statusFilter === "APPROVED"
            ? item.status === "APPROVED" ||
              (item.status === "PENDING_APPROVAL" && item.currentUserDecision === "APPROVED")
            : statusFilter === "REVISION"
              ? item.status === "REVISION" ||
                (item.status === "PENDING_APPROVAL" && item.currentUserDecision === "REVISION")
              : item.status === "REJECTED" ||
                (item.status === "PENDING_APPROVAL" && item.currentUserDecision === "REJECTED");
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      item.title.toLowerCase().includes(q) ||
      item.referenceNo.toLowerCase().includes(q) ||
      item.submittedByName.toLowerCase().includes(q);
    return matchType && matchStatus && matchSearch;
  });

  // Auto-pilih item pertama pada daftar terfilter agar panel detail selalu siap dibaca (pola Ramp/Linear)
  const activeSelected =
    filtered.find((i) => i.queueKey === selectedKey) ?? filtered[0] ?? null;

  const handleDecision = async (decision: "APPROVED" | "REVISION" | "REJECTED") => {
    if (!activeSelected) return;
    setNotice(null);
    setDeciding(true);
    try {
      const res = await fetch(`/api/approvals/${activeSelected.id}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: activeSelected.entityType,
          decision,
          notes,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal memproses keputusan." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Keputusan approval tersimpan." });
      setNotes("");
      await loadApprovals();
    } finally {
      setDeciding(false);
    }
  };

  if (loading) return <p className="text-sm text-ink-secondary">Memuat List Approval Terpusat...</p>;
  if (error) {
    return (
      <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-5 text-sm text-danger">
        {error}
      </div>
    );
  }

  return (
    <div className="w-full space-y-5">
      <div className="border-b border-border pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          List Approval Terpusat
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Tinjau dokumen di panel kanan dan berikan keputusan persetujuan secara langsung tanpa berpindah halaman.
        </p>
      </div>

      {notice && (
        <div
          role={notice.type === "err" ? "alert" : "status"}
          className={
            notice.type === "err"
              ? "calpadia-toast-in flex items-center gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger"
              : "calpadia-toast-in flex items-center justify-between gap-3 rounded-[6px] border border-success/40 bg-success-bg px-4 py-3 text-sm text-success"
          }
        >
          <div className="flex items-center gap-2">
            {notice.type === "err" ? (
              <WarningCircle size={18} weight="fill" aria-hidden="true" />
            ) : (
              <CheckCircle
                size={18}
                weight="fill"
                className="calpadia-stamp-pop shrink-0"
                aria-hidden="true"
              />
            )}
            <span>{notice.text}</span>
          </div>
          {notice.type === "ok" && (
            <span className="calpadia-stamp-pop shrink-0 rounded-[4px] border border-success/50 bg-success/10 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase text-success">
              Diproses
            </span>
          )}
        </div>
      )}

      {/* Saved Views / Quick Status Tabs + Faceted Filters (pola Linear & Stripe) */}
      <div className="space-y-3">
        <div role="tablist" aria-label="Filter status approval" className="tab-strip">
          {(
            [
              { id: "PENDING_APPROVAL", label: `Menunggu (${counts.PENDING_APPROVAL})` },
              { id: "ALL", label: `Semua (${counts.ALL})` },
              { id: "APPROVED", label: `Disetujui (${counts.APPROVED})` },
              { id: "REVISION", label: `Revisi (${counts.REVISION})` },
              { id: "REJECTED", label: `Ditolak (${counts.REJECTED})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === t.id}
              onClick={() => {
                setStatusFilter(t.id);
                setNotes("");
                setDetailTableSearch("");
              }}
              className="tab-btn"
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="relative sm:col-span-7">
            <MagnifyingGlass
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Cari nomor referensi, judul, atau pengaju"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor referensi, judul dokumen, atau nama pengaju..."
              className="field-control-sm pl-9"
            />
          </div>
          <div className="sm:col-span-5">
            <select
              aria-label="Filter jenis dokumen approval"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="field-control-sm"
            >
              <option value="ALL">Semua Jenis Dokumen</option>
              {canFinanceApprove && (
                <>
                  <option value="COST_CENTER_BATCH">Batch Cost Center (Import / Form / Edit)</option>
                  <option value="BUDGET_IMPORT">Import Data Anggaran</option>
                  <option value="BUDGET_REALLOCATION">Realokasi Anggaran</option>
                  <option value="COST_CENTER_EDIT">Edit Master Cost Center (Legacy)</option>
                </>
              )}
              {canGeneralApprove && (
                <>
                  <option value="PR_INTERNAL">PR (Approval Internal)</option>
                  <option value="PR_MATRIX">PR (Dynamic Approval Matrix)</option>
                  <option value="HPS">Approval HPS (Fixed Matrix)</option>
                  <option value="PROCUREMENT_FORMULATION">Pengadaan · Formulasi Admin/Teknis &amp; RKS/KAK</option>
                  <option value="PROCUREMENT_COMPLETENESS">Pengadaan · Review Kelengkapan Dokumen</option>
                  <option value="PROCUREMENT_ADDENDUM">Pengadaan · Approval Addendum RKS/KAK</option>
                </>
              )}
              {canRequestorReview && (
                <option value="PROCUREMENT_USER_REVIEW">Pengadaan · Konfirmasi User (Dokumen Final)</option>
              )}
            </select>
          </div>
        </div>
      </div>

      {/* Master-Detail Split-Pane Inbox (Ramp & Linear Pattern) */}
      {filtered.length === 0 ? (
        <section className="surface-card flex flex-col items-center justify-center px-6 py-14 text-center">
          <CheckCircle size={36} weight="duotone" className="text-success" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-ink">
            {statusFilter === "PENDING_APPROVAL"
              ? "Semua antrean persetujuan sudah selesai"
              : "Tidak ada dokumen approval pada filter ini"}
          </h2>
          <p className="mt-1 max-w-md text-xs text-ink-secondary">
            {statusFilter === "PENDING_APPROVAL"
              ? "Tidak ada pengajuan yang menunggu keputusan Anda saat ini."
              : "Coba ubah filter jenis dokumen atau kata kunci pencarian Anda."}
          </p>
          {statusFilter === "PENDING_APPROVAL" && counts.ALL > 0 && (
            <button
              type="button"
              onClick={() => setStatusFilter("ALL")}
              className="btn-secondary mt-4 h-9 px-4 text-xs"
            >
              Lihat Riwayat Semua Keputusan ({counts.ALL})
            </button>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* PANEL KIRI (5 cols): Master Queue List */}
          <section
            aria-label="Daftar antrean approval"
            className="surface-card overflow-hidden lg:sticky lg:top-6 lg:col-span-5 lg:self-start"
          >
            <div className="flex items-center justify-between border-b border-border bg-subtle px-4 py-2.5 text-xs font-semibold text-ink-secondary">
              <span>Daftar Antrean</span>
              <span className="font-mono">{filtered.length} item</span>
            </div>
            <ul className="max-h-[72vh] divide-y divide-border overflow-y-auto">
              {filtered.map((item) => {
                const isSelected = activeSelected?.queueKey === item.queueKey;
                return (
                  <li key={item.queueKey}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedKey(item.queueKey);
                        setNotes("");
                        setDetailTableSearch("");
                      }}
                      className={`relative block w-full px-4 py-3.5 text-left transition-colors duration-150 ${
                        isSelected
                          ? "bg-brand-subtle/80"
                          : "bg-panel hover:bg-subtle/70"
                      }`}
                    >
                      {isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute top-0 bottom-0 left-0 w-[3px] bg-brand"
                        />
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-brand">
                          {ENTITY_LABEL[item.entityType]}
                        </span>
                        <span
                          className={
                            item.status === "APPROVED" ||
                            (item.status === "PENDING_APPROVAL" && item.currentUserDecision === "APPROVED")
                              ? "rounded-[4px] bg-success-bg px-1.5 py-0.5 text-[10px] font-semibold text-success"
                              : item.status === "REJECTED" ||
                                  item.status === "REVISION" ||
                                  item.currentUserDecision === "REJECTED" ||
                                  item.currentUserDecision === "REVISION"
                                ? "rounded-[4px] bg-danger-bg px-1.5 py-0.5 text-[10px] font-semibold text-danger"
                                : "rounded-[4px] bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning"
                          }
                        >
                          {item.status === "PENDING_APPROVAL"
                            ? item.currentUserDecision === "APPROVED"
                              ? "Sudah Anda Setujui"
                              : item.canCurrentUserDecide === false
                                ? "Menunggu Level Lain"
                                : "Menunggu"
                            : item.status === "REVISION"
                              ? "Revisi"
                              : item.status}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm font-semibold text-ink">
                        {item.title}
                      </p>
                      <div className="mt-1.5 flex items-baseline justify-between gap-2 text-xs">
                        <span className="truncate text-ink-secondary">
                          {item.submittedByName} ·{" "}
                          <span className="font-mono text-[11px] text-ink-muted">
                            {item.referenceNo}
                          </span>
                        </span>
                        {item.nominal !== null && (
                          <span className="shrink-0 font-mono font-semibold text-ink tabular-nums-strict">
                            {formatIDR(item.nominal)}
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* PANEL KANAN (7 cols): Detail Review Canvas + Sticky Decision Bar */}
          {activeSelected && (
            <section
              aria-label="Detail review approval"
              className="surface-card overflow-x-clip border-t-[3px] border-t-brand lg:col-span-7"
            >
              <div className="rounded-t-[6px] border-b border-border bg-subtle/50 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs font-semibold text-brand">
                      {ENTITY_LABEL[activeSelected.entityType]} / {activeSelected.referenceNo}
                    </p>
                    <h2 className="mt-0.5 text-lg font-semibold text-ink">
                      {activeSelected.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      Diajukan oleh <strong className="text-ink">{activeSelected.submittedByName}</strong> pada{" "}
                      <span className="font-mono">{formatDateTimeID(activeSelected.createdAt)}</span>
                    </p>
                  </div>
                  {activeSelected.nominal !== null && (
                    <div className="text-right">
                      <p className="text-[11px] font-semibold text-ink-muted">Nominal</p>
                      <p className="font-mono text-lg font-semibold text-ink tabular-nums-strict">
                        {formatIDR(activeSelected.nominal)}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4 p-5">
                {/* Visual Step-Tracker untuk PR (pola Zip) */}
                {(activeSelected.entityType === "PR_INTERNAL" ||
                  activeSelected.entityType === "PR_MATRIX") && (
                  <PrWorkflowStepper
                    status={derivePrStepperStatus(activeSelected)}
                    procurementMethod={activeSelected.detail.procurementMethod}
                  />
                )}

                {activeSelected.entityType === "COST_CENTER_BATCH" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                      <span className="rounded-[4px] bg-brand-subtle px-2 py-0.5 font-mono font-semibold text-brand">
                        {activeSelected.detail.batchType === "IMPORT_NEW"
                          ? "Bagian A · Import CC Baru"
                          : activeSelected.detail.batchType === "FORM_NEW"
                            ? "Bagian A2 · Tambah CC via Form"
                            : "Bagian B · Edit CC & Turunan"}
                      </span>
                      {activeSelected.detail.sourceFileName && (
                        <span>
                          File:{" "}
                          <span className="font-mono text-ink">
                            {activeSelected.detail.sourceFileName}
                          </span>
                        </span>
                      )}
                      <span>· Satu batch = satu keputusan Approve/Reject</span>
                    </div>

                    {activeSelected.detail.editProposal && (
                      <div className="space-y-3">
                        {activeSelected.detail.editProposal.changeNotes && (
                          <p className="rounded-[6px] border border-border bg-subtle p-3 text-xs text-ink">
                            Catatan Tim Finance: {activeSelected.detail.editProposal.changeNotes}
                          </p>
                        )}
                        <div className="overflow-x-auto rounded-[6px] border border-border">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                <th className="px-3 py-2">Atribut ({activeSelected.detail.editProposal.targetCostCenterCode})</th>
                                <th className="px-3 py-2">Data Lama (Berlaku)</th>
                                <th className="px-3 py-2">Usulan Baru</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              <tr>
                                <td className="px-3 py-2 font-semibold text-ink">Nama Unit</td>
                                <td className="px-3 py-2">{activeSelected.detail.editProposal.previousFullName}</td>
                                <td className="px-3 py-2 font-semibold text-brand">
                                  {activeSelected.detail.editProposal.proposedFullName}
                                </td>
                              </tr>
                              <tr>
                                <td className="px-3 py-2 font-semibold text-ink">Status Aktif</td>
                                <td className="px-3 py-2">
                                  {activeSelected.detail.editProposal.previousIsActive ? "Aktif" : "Nonaktif"}
                                </td>
                                <td className="px-3 py-2 font-semibold text-brand">
                                  {activeSelected.detail.editProposal.proposedIsActive ? "Aktif" : "Nonaktif"}
                                </td>
                              </tr>
                              {(typeof activeSelected.detail.editProposal.previousPaguAmount === "number" ||
                                typeof activeSelected.detail.editProposal.proposedPaguAmount === "number") && (
                                <tr>
                                  <td className="px-3 py-2 font-semibold text-ink">Pagu Anggaran</td>
                                  <td className="px-3 py-2 font-mono tabular-nums-strict">
                                    {formatIDR(activeSelected.detail.editProposal.previousPaguAmount ?? 0)}
                                  </td>
                                  <td className="px-3 py-2 font-mono font-semibold text-brand tabular-nums-strict">
                                    {formatIDR(activeSelected.detail.editProposal.proposedPaguAmount ?? 0)}
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        {activeSelected.detail.editProposal.impactedDescendants &&
                          activeSelected.detail.editProposal.impactedDescendants.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-xs font-semibold text-ink">
                                CC Turunan yang Terdampak (
                                {activeSelected.detail.editProposal.impactedDescendants.length})
                              </p>
                              <div className="overflow-x-auto rounded-[6px] border border-border">
                                <table className="w-full border-collapse text-left text-xs">
                                  <thead>
                                    <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                      <th className="px-3 py-2">Kode CC</th>
                                      <th className="px-3 py-2">Nama Lama</th>
                                      <th className="px-3 py-2">Nama Usulan</th>
                                      <th className="px-3 py-2">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border">
                                    {activeSelected.detail.editProposal.impactedDescendants.map((desc) => (
                                      <tr key={desc.id}>
                                        <td className="px-3 py-2 font-mono font-semibold text-ink">
                                          {desc.code}
                                        </td>
                                        <td className="px-3 py-2 text-ink-secondary">
                                          {desc.currentFullName}
                                        </td>
                                        <td className="px-3 py-2 font-semibold text-brand">
                                          {desc.proposedFullName}
                                        </td>
                                        <td className="px-3 py-2 whitespace-nowrap">
                                          {desc.currentIsActive ? "Aktif" : "Nonaktif"} →{" "}
                                          <strong
                                            className={
                                              desc.proposedIsActive ? "text-success" : "text-danger"
                                            }
                                          >
                                            {desc.proposedIsActive ? "Aktif" : "Nonaktif"}
                                          </strong>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                      </div>
                    )}

                    {activeSelected.detail.createdCostCenters &&
                      activeSelected.detail.createdCostCenters.length > 0 && (() => {
                        const allCreated = activeSelected.detail.createdCostCenters;
                        const q = detailTableSearch.trim().toLowerCase();
                        const visibleCreated = q
                          ? allCreated.filter(
                              (cc) =>
                                cc.code.toLowerCase().includes(q) ||
                                (cc.ownName || cc.name).toLowerCase().includes(q) ||
                                cc.unitName.toLowerCase().includes(q) ||
                                (cc.subUnitName ?? "").toLowerCase().includes(q) ||
                                (cc.subSubUnitName ?? "").toLowerCase().includes(q),
                            )
                          : allCreated;
                        return (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-ink">
                              Cost Center Baru dalam Batch ({visibleCreated.length}
                              {q ? ` dari ${allCreated.length}` : ""})
                            </p>
                            {allCreated.length > 5 && (
                              <div className="relative w-full sm:w-64">
                                <MagnifyingGlass
                                  size={13}
                                  className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-muted"
                                  aria-hidden="true"
                                />
                                <input
                                  type="search"
                                  value={detailTableSearch}
                                  onChange={(e) => setDetailTableSearch(e.target.value)}
                                  placeholder="Cari kode atau nama unit..."
                                  className="field-control-sm h-8 pl-8 text-xs"
                                />
                              </div>
                            )}
                          </div>
                          <div className="max-h-[380px] overflow-auto rounded-[6px] border border-border">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead className="sticky top-0 z-10 bg-subtle shadow-[0_1px_0_0_var(--color-border)]">
                                <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                  <th className="px-3 py-2">Kode (Otomatis)</th>
                                  <th className="px-3 py-2">Nama Unit</th>
                                  <th className="px-3 py-2">Level</th>
                                  <th className="px-3 py-2">Unit</th>
                                  <th className="px-3 py-2">Sub Unit</th>
                                  <th className="px-3 py-2">Sub-sub Unit</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {visibleCreated.length === 0 ? (
                                  <tr>
                                    <td colSpan={6} className="px-3 py-6 text-center text-ink-muted">
                                      Tidak ada Cost Center yang cocok dengan pencarian &quot;{detailTableSearch}&quot;.
                                    </td>
                                  </tr>
                                ) : visibleCreated.map((cc) => (
                                  <tr key={cc.id}>
                                    <td className="px-3 py-2 font-mono font-semibold text-brand whitespace-nowrap">{cc.code}</td>
                                    <td className="px-3 py-2 text-ink" title={cc.name}>
                                      <div
                                        className={
                                          cc.levelType === "SUB_SUB_UNIT"
                                            ? "pl-8 text-ink-secondary"
                                            : cc.levelType === "SUB_UNIT"
                                              ? "pl-4 font-medium text-ink"
                                              : "font-semibold text-ink"
                                        }
                                      >
                                        {cc.levelType !== "UNIT" && (
                                          <span className="mr-1.5 text-ink-muted" aria-hidden="true">
                                            ↳
                                          </span>
                                        )}
                                        <span>{cc.ownName || cc.name}</span>
                                      </div>
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      <span
                                        className={
                                          cc.levelType === "UNIT"
                                            ? "rounded-[4px] bg-brand-subtle px-1.5 py-0.5 text-[10px] font-semibold text-brand"
                                            : cc.levelType === "SUB_UNIT"
                                              ? "rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink"
                                              : "rounded-[4px] border border-border bg-panel px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary"
                                        }
                                      >
                                        {cc.levelType === "UNIT"
                                          ? "Unit"
                                          : cc.levelType === "SUB_UNIT"
                                            ? "Sub-unit"
                                            : "Sub sub-unit"}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2 text-ink-secondary">{cc.unitName}</td>
                                    <td className="px-3 py-2 text-ink-secondary">{cc.subUnitName ?? "-"}</td>
                                    <td className="px-3 py-2 text-ink-secondary">{cc.subSubUnitName ?? "-"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                        );
                      })()}
                  </div>
                )}

                {activeSelected.entityType === "COST_CENTER_EDIT" &&
                  activeSelected.detail.before &&
                  activeSelected.detail.after && (
                    <div className="space-y-3">
                      {activeSelected.detail.changeNotes && (
                        <p className="rounded-[6px] border border-border bg-subtle p-3 text-xs text-ink">
                          Catatan Tim Finance: {activeSelected.detail.changeNotes}
                        </p>
                      )}
                      <div className="overflow-x-auto rounded-[6px] border border-border">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                              <th className="px-3 py-2">Atribut</th>
                              <th className="px-3 py-2">Sebelum (Before)</th>
                              <th className="px-3 py-2">Usulan (After)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            <tr>
                              <td className="px-3 py-2 font-semibold text-ink">Kode Cost Center</td>
                              <td className="px-3 py-2 font-mono">{activeSelected.detail.before.code}</td>
                              <td className="px-3 py-2 font-mono font-semibold text-brand">
                                {activeSelected.detail.after.code}
                              </td>
                            </tr>
                            <tr>
                              <td className="px-3 py-2 font-semibold text-ink">Nama Cost Center</td>
                              <td className="px-3 py-2">{activeSelected.detail.before.name}</td>
                              <td className="px-3 py-2 font-semibold text-brand">
                                {activeSelected.detail.after.name}
                              </td>
                            </tr>
                            <tr>
                              <td className="px-3 py-2 font-semibold text-ink">
                                Mapping Unit / Sub-Unit / Sub-Sub Unit
                              </td>
                              <td className="px-3 py-2 font-mono">
                                {activeSelected.detail.before.unit} / {activeSelected.detail.before.subUnit} /{" "}
                                {activeSelected.detail.before.subSubUnit}
                              </td>
                              <td className="px-3 py-2 font-mono font-semibold text-brand">
                                {activeSelected.detail.after.unit} / {activeSelected.detail.after.subUnit} /{" "}
                                {activeSelected.detail.after.subSubUnit}
                              </td>
                            </tr>
                            <tr>
                              <td className="px-3 py-2 font-semibold text-ink">Status</td>
                              <td className="px-3 py-2">
                                {activeSelected.detail.before.isActive ? "Aktif" : "Nonaktif"}
                              </td>
                              <td className="px-3 py-2 font-semibold text-brand">
                                {activeSelected.detail.after.isActive ? "Aktif" : "Nonaktif"}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                {activeSelected.entityType === "BUDGET_REALLOCATION" &&
                  activeSelected.detail.reallocationTarget && (() => {
                    const isBudgetRealloc = activeSelected.detail.reallocationType === "BUDGET";
                    return (
                    <div className="space-y-3">
                      <div className="rounded-[6px] border border-brand/30 bg-brand-subtle/60 px-3.5 py-2.5 text-xs text-ink">
                        <span className="font-semibold text-brand">
                          {isBudgetRealloc ? "Realokasi Anggaran CapEx/OpEx (Zero-Sum):" : "Realokasi Pagu (Zero-Sum):"}
                        </span>{" "}
                        Total Pagu Perusahaan <strong>tetap</strong> (tidak bertambah/berkurang).{" "}
                        {isBudgetRealloc
                          ? "Dana diprioritaskan dari Ad-hoc sendiri/sumber terlebih dahulu, lalu sisa mata anggaran CapEx/OpEx dalam 1 lingkup, dan dipindahkan ke mata anggaran tujuan."
                          : "Dana diambil dari dana Ad-hoc sumber (prioritas sendiri → 1 lingkup) dan dipindahkan ke tujuan."}
                      </div>

                      {activeSelected.detail.changeNotes && (
                        <p className="text-xs text-ink-secondary">
                          Catatan Tim Finance: <span className="text-ink">{activeSelected.detail.changeNotes}</span>
                        </p>
                      )}

                      <div className="rounded-[6px] border border-success/40 bg-success-bg/60 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-success">
                            1. {isBudgetRealloc ? "Anggaran Tujuan Penerima" : "Cost Center Tujuan Penerima"}
                          </p>
                          {isBudgetRealloc && (
                            <span className="rounded-[4px] bg-panel px-2 py-0.5 text-[10px] font-semibold text-brand border border-brand/30">
                              {activeSelected.detail.reallocationTarget.isNewBudget
                                ? "Mata Anggaran Baru"
                                : "Tambah ke Eksisting"}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-ink">
                          <span className="font-mono font-semibold text-brand">
                            {activeSelected.detail.reallocationTarget.costCenterCode}
                          </span>{" "}
                          — {activeSelected.detail.reallocationTarget.costCenterName}
                        </p>
                        {isBudgetRealloc && (
                          <p className="mt-0.5 text-ink">
                            Mata Anggaran Tujuan:{" "}
                            <span className="font-mono font-semibold text-brand">
                              {activeSelected.detail.reallocationTarget.budgetType} · {activeSelected.detail.reallocationTarget.quarter}
                            </span>{" "}
                            — <span className="font-semibold">{activeSelected.detail.reallocationTarget.budgetName}</span>
                          </p>
                        )}
                        <p className="mt-0.5 text-ink-secondary">
                          Tahun Fiskal <span className="font-mono font-semibold text-ink">{activeSelected.detail.fiscalYear}</span> →{" "}
                          <strong className="font-mono text-success">
                            +{formatIDR(activeSelected.detail.reallocationTarget.totalAmount)}
                          </strong>
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-ink">
                          2. {isBudgetRealloc ? "Mata Anggaran Sumber Pemotongan" : "Cost Center Sumber Pemotongan"} ({activeSelected.detail.reallocationSources?.length ?? 0} sumber)
                        </p>
                        <div className="overflow-x-auto rounded-[6px] border border-border">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                <th className="px-3 py-2">
                                  {isBudgetRealloc ? "Cost Center & Mata Anggaran Sumber" : "Cost Center Sumber"}
                                </th>
                                <th className="px-3 py-2 text-right">Nominal Dipotong</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {(activeSelected.detail.reallocationSources ?? []).map((src, idx) => (
                                <tr key={`${src.sourceCostCenterCode}-${idx}`}>
                                  <td className="px-3 py-2">
                                    <span className="font-mono font-semibold text-brand">{src.sourceCostCenterCode}</span>{" "}
                                    <span className="text-ink-secondary">{src.sourceCostCenterName}</span>
                                    {isBudgetRealloc && (
                                      <p className="mt-0.5 text-[11px] text-ink">
                                        <span className="font-mono font-semibold text-brand">{src.sourceBudgetType}</span> — {src.sourceBudgetName}
                                      </p>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono font-semibold text-danger whitespace-nowrap">
                                    -{formatIDR(src.amount)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                    );
                  })()}

                {activeSelected.entityType === "BUDGET_IMPORT" && activeSelected.detail.items && (() => {
                  const allImportRows = activeSelected.detail.items;
                  const hasLegacyAdhocCol = allImportRows.some((r) => (r.adhocAmount ?? 0) > 0);
                  const q = detailTableSearch.trim().toLowerCase();
                  const visibleImportRows = q
                    ? allImportRows.filter((row) => {
                        const budgetLabel =
                          row.budgetType === "ADHOC" ? "ad-hoc" : (row.budgetName || row.itemName || "");
                        return (
                          row.costCenterCode.toLowerCase().includes(q) ||
                          row.costCenterName.toLowerCase().includes(q) ||
                          row.budgetType.toLowerCase().includes(q) ||
                          budgetLabel.toLowerCase().includes(q) ||
                          (row.implementationQuarter ?? "").toLowerCase().includes(q)
                        );
                      })
                    : allImportRows;
                  return (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-ink-secondary">
                        File: <span className="font-mono text-ink">{activeSelected.detail.fileName}</span> | Tahun{" "}
                        <span className="font-mono font-semibold text-ink">
                          {activeSelected.detail.fiscalYear}
                        </span>{" "}
                        · <span className="font-mono text-ink">{visibleImportRows.length}{q ? `/${allImportRows.length}` : ""} baris</span>
                      </p>
                      {allImportRows.length > 5 && (
                        <div className="relative w-full sm:w-64">
                          <MagnifyingGlass
                            size={13}
                            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-muted"
                            aria-hidden="true"
                          />
                          <input
                            type="search"
                            value={detailTableSearch}
                            onChange={(e) => setDetailTableSearch(e.target.value)}
                            placeholder="Cari CC, nama anggaran, tipe..."
                            className="field-control-sm h-8 pl-8 text-xs"
                          />
                        </div>
                      )}
                    </div>
                    <div className="max-h-[380px] overflow-auto rounded-[6px] border border-border">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-subtle shadow-[0_1px_0_0_var(--color-border)]">
                          <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                            <th className="px-3 py-2">Kode CC</th>
                            <th className="px-3 py-2">Nama Unit</th>
                            <th className="px-3 py-2">Tipe Anggaran</th>
                            <th className="px-3 py-2">Nama Anggaran</th>
                            <th className="px-3 py-2">Kuartal</th>
                            <th className="px-3 py-2 text-right">Nilai Mata Anggaran</th>
                            {hasLegacyAdhocCol && (
                              <th className="px-3 py-2 text-right">Ad-hoc</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {visibleImportRows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={hasLegacyAdhocCol ? 7 : 6}
                                className="px-3 py-6 text-center text-ink-muted"
                              >
                                Tidak ada baris anggaran yang cocok dengan pencarian &quot;{detailTableSearch}&quot;.
                              </td>
                            </tr>
                          ) : visibleImportRows.map((row, idx) => {
                            const isAdhocRow = row.budgetType === "ADHOC";
                            return (
                              <tr key={idx}>
                                <td className="px-3 py-2 font-mono font-semibold text-ink whitespace-nowrap">
                                  {row.costCenterCode}
                                </td>
                                <td className="px-3 py-2 text-ink">{row.costCenterName}</td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  <span
                                    className={
                                      isAdhocRow
                                        ? "inline-flex rounded-[4px] bg-warning-bg px-1.5 py-0.5 font-mono text-[11px] font-semibold text-warning"
                                        : "inline-flex rounded-[4px] bg-brand-subtle px-1.5 py-0.5 font-mono text-[11px] font-semibold text-brand"
                                    }
                                  >
                                    {isAdhocRow ? "AD-HOC" : row.budgetType}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-ink">
                                  {isAdhocRow ? "Ad-hoc" : (row.budgetName || row.itemName || "-")}
                                </td>
                                <td className="px-3 py-2 font-mono text-ink-secondary">
                                  {isAdhocRow ? "—" : (row.implementationQuarter ?? "Q1")}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap">
                                  {formatIDR(row.allocatedBudget)}
                                </td>
                                {hasLegacyAdhocCol && (
                                  <td className="px-3 py-2 text-right font-mono text-warning tabular-nums-strict whitespace-nowrap">
                                    {(row.adhocAmount ?? 0) > 0 ? formatIDR(row.adhocAmount ?? 0) : "—"}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  );
                })()}

                {(activeSelected.entityType === "PR_INTERNAL" ||
                  activeSelected.entityType === "PR_MATRIX") && (
                  <div className="space-y-4 text-xs">
                    {(activeSelected.detail.realTimeRegularAllocated ?? 0) > 0 ? (
                      <div className="space-y-3">
                        <BudgetUtilizationMeter
                          label={`Utilisasi Mata Anggaran Real-Time — ${activeSelected.detail.budgetName ?? activeSelected.detail.budgetPlanCode ?? "-"}`}
                          limitAmount={activeSelected.detail.realTimeRegularAllocated ?? 0}
                          baseUsedAmount={activeSelected.detail.realTimeRegularRealized ?? 0}
                          heldAmount={activeSelected.detail.realTimeRegularHeld ?? 0}
                          baseLabel="PR Disetujui"
                          heldLabel="Budget Hold Aktif"
                          limitLabel="Nilai Mata Anggaran"
                        />
                        <div className="grid grid-cols-1 gap-2.5 rounded-[6px] border border-border bg-subtle/50 p-3 sm:grid-cols-3">
                          <div>
                            <p className="text-[11px] font-semibold text-ink-muted">
                              Sisa Mata Anggaran (Real-Time)
                            </p>
                            <p className="mt-0.5 font-mono text-sm font-semibold text-success tabular-nums-strict">
                              {formatIDR(activeSelected.detail.realTimeRegularRemaining ?? 0)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] font-semibold text-ink-muted">
                              Sisa Ad-hoc (Real-Time)
                            </p>
                            <p className="mt-0.5 font-mono text-sm font-semibold text-warning tabular-nums-strict">
                              {formatIDR(activeSelected.detail.realTimeAdhocRemaining ?? 0)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] font-semibold text-ink-muted">
                              Sumber Dana PR Ini
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] font-semibold text-ink tabular-nums-strict">
                              Reguler: {formatIDR(activeSelected.detail.prRegularHoldAmount ?? activeSelected.nominal ?? 0)}
                            </p>
                            {(activeSelected.detail.prAdhocHoldAmount ?? 0) > 0 && (
                              <p className="font-mono text-[11px] font-semibold text-warning tabular-nums-strict">
                                Ad-hoc: {formatIDR(activeSelected.detail.prAdhocHoldAmount ?? 0)}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <BudgetUtilizationMeter
                        label={`Estimasi PR vs Budget Hold (${activeSelected.detail.budgetPlanCode ?? "-"})`}
                        limitAmount={activeSelected.detail.budgetHoldAmount ?? 0}
                        incomingAmount={activeSelected.nominal ?? 0}
                        incomingLabel="Estimasi PR"
                        limitLabel="Budget Hold"
                      />
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-[6px] border border-border bg-subtle p-3">
                        <p className="font-semibold text-ink">Divisi, Cost Center &amp; Lokasi</p>
                        <p className="mt-1 text-ink-secondary">Divisi: {activeSelected.detail.orgUnitLabel}</p>
                        <p className="text-ink-secondary">
                          {activeSelected.detail.costCenterLabel} ({activeSelected.detail.budgetType})
                        </p>
                        {activeSelected.detail.deliveryLocation && (
                          <p className="mt-1 text-ink-secondary">
                            Lokasi: <span className="font-medium text-ink">{activeSelected.detail.deliveryLocation}</span>
                          </p>
                        )}
                      </div>
                      <div className="rounded-[6px] border border-border bg-subtle p-3">
                        <p className="font-semibold text-ink">User Requirement</p>
                        {activeSelected.detail.userRequirement?.itemName && (
                          <p className="mt-1 text-ink">
                            Item:{" "}
                            <span className="font-medium">
                              {activeSelected.detail.userRequirement.itemName}
                            </span>{" "}
                            <span className="text-ink-muted">
                              ({activeSelected.detail.userRequirement.itemSource === "CATALOG" ? "Katalog" : "Non-Katalog"})
                            </span>
                          </p>
                        )}
                        <p className="mt-0.5 text-ink-secondary">
                          Quantity: {activeSelected.detail.userRequirement?.volumeDescription || "-"}
                        </p>
                        <p className="font-mono text-[11px] text-ink-muted">
                          Ekspektasi Pengadaan Dimulai:{" "}
                          {activeSelected.detail.userRequirement?.needStartDate ||
                            activeSelected.detail.userRequirement?.neededDate ||
                            "-"}
                        </p>
                        <p className="font-mono text-[11px] text-ink-muted">
                          Ekspektasi Penunjukan Pemenang Selesai:{" "}
                          {activeSelected.detail.userRequirement?.needEndDate || "-"}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                          {activeSelected.detail.userRequirement?.specification}
                        </p>
                      </div>
                    </div>

                    {activeSelected.detail.prItems && activeSelected.detail.prItems.length > 0 && (
                      <div>
                        <p className="mb-1.5 font-semibold text-ink">
                          Rincian Item Kebutuhan ({activeSelected.detail.prItems.length} item)
                        </p>
                        <div className="overflow-x-auto rounded-[6px] border border-border">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                <th className="px-3 py-2">Sumber &amp; Barang / Jasa</th>
                                <th className="px-3 py-2 text-right">Qty</th>
                                <th className="px-3 py-2 text-right">Harga Satuan</th>
                                <th className="px-3 py-2 text-right">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {activeSelected.detail.prItems.map((it) => (
                                <tr key={it.id}>
                                  <td className="px-3 py-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={
                                          it.source === "CATALOG"
                                            ? "rounded-[4px] bg-brand-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand"
                                            : "rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary"
                                        }
                                      >
                                        {it.source === "CATALOG" ? it.itemCode : "Non-Katalog"}
                                      </span>
                                      <span className="font-medium text-ink">{it.itemName}</span>
                                    </div>
                                    {it.specificationNote && (
                                      <p className="mt-0.5 text-[11px] text-ink-muted line-clamp-2">
                                        {it.specificationNote}
                                      </p>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums-strict whitespace-nowrap">
                                    {it.quantity} {it.uom}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums-strict whitespace-nowrap">
                                    {it.unitPrice > 0 ? formatIDR(it.unitPrice) : "—"}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap">
                                    {it.subtotal > 0 ? formatIDR(it.subtotal) : "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {activeSelected.detail.eprocReviewNotes && (
                      <p className="rounded-[6px] border border-border bg-subtle p-3 text-ink">
                        Review Tim E-Proc ({activeSelected.detail.eprocReviewedByName}):{" "}
                        {activeSelected.detail.eprocReviewNotes}
                      </p>
                    )}

                    {activeSelected.detail.attachments &&
                      activeSelected.detail.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {activeSelected.detail.attachments.map((att) => (
                            <a
                              key={att.id}
                              href={`/api/files/${att.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-[5px] border border-border bg-subtle px-2.5 py-1.5 font-medium text-brand hover:underline"
                            >
                              <FileText size={14} aria-hidden="true" />
                              [{att.docType}] {att.originalName}
                            </a>
                          ))}
                        </div>
                      )}

                    {activeSelected.detail.approvalSteps &&
                      activeSelected.detail.approvalSteps.length > 0 && (
                        <div>
                          <p className="mb-1.5 font-semibold text-ink">
                            Jenjang Dynamic Approval Matrix
                          </p>
                          <ul className="divide-y divide-border rounded-[6px] border border-border">
                            {activeSelected.detail.approvalSteps.map((step) => (
                              <li
                                key={step.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                              >
                                <span>
                                  Level {step.levelOrder} ({step.requiredJobLevel})
                                  {step.approverName ? ` - ${step.approverName}` : ""}
                                </span>
                                <span className="font-mono font-semibold text-brand">
                                  {step.isSkippedDuplicate
                                    ? "SKIPPED (Sudah Approve Internal)"
                                    : step.decision}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                )}

                {(activeSelected.entityType === "PROCUREMENT_FORMULATION" ||
                  activeSelected.entityType === "PROCUREMENT_USER_REVIEW" ||
                  activeSelected.entityType === "PROCUREMENT_COMPLETENESS" ||
                  activeSelected.entityType === "PROCUREMENT_ADDENDUM") && (
                  <div className="space-y-4 text-xs">
                    <div className="grid grid-cols-1 gap-3 rounded-[6px] border border-border bg-subtle/60 p-3.5 sm:grid-cols-3">
                      <div>
                        <p className="text-[11px] font-semibold text-ink-muted">No. Paket &amp; PR</p>
                        <p className="mt-0.5 font-mono font-semibold text-ink">
                          {activeSelected.detail.packageNo ?? "-"} · {activeSelected.detail.prNumber ?? "-"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold text-ink-muted">Jenis Pengadaan</p>
                        <p className="mt-0.5 font-semibold text-ink">
                          {activeSelected.detail.procurementMethod === "OPEN" ? "Terbuka" : "Tertutup"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold text-ink-muted">
                          {activeSelected.entityType === "PROCUREMENT_FORMULATION"
                            ? "Versi Formulasi"
                            : activeSelected.entityType === "PROCUREMENT_ADDENDUM"
                              ? "Versi Addendum"
                              : "Procurement Officer (PO)"}
                        </p>
                        <p className="mt-0.5 font-semibold text-ink">
                          {activeSelected.entityType === "PROCUREMENT_FORMULATION"
                            ? `v${activeSelected.detail.formulationVersion ?? 1}`
                            : activeSelected.entityType === "PROCUREMENT_ADDENDUM"
                              ? `Addendum v${activeSelected.detail.addendumVersion ?? 1}`
                              : activeSelected.detail.procurementOfficerName ?? "-"}
                        </p>
                      </div>
                    </div>

                    {activeSelected.entityType === "PROCUREMENT_ADDENDUM" && (
                      <div className="rounded-[6px] border border-warning/40 bg-warning-bg/35 p-3.5 space-y-2">
                        <p className="font-semibold text-ink">Uraian Perubahan Addendum RKS/KAK</p>
                        <p className="whitespace-pre-wrap text-ink-secondary">
                          {activeSelected.detail.addendumNotes || "-"}
                        </p>
                        {activeSelected.detail.addendumProposedSchedule && (
                          <div className="grid grid-cols-2 gap-2 border-t border-warning/25 pt-2 text-[11px] sm:grid-cols-4">
                            <div>
                              <span className="text-ink-muted">Batas Upload:</span>
                              <p className="font-mono font-semibold text-ink">
                                {formatDateTimeID(activeSelected.detail.addendumProposedSchedule.bidDeadline)}
                              </p>
                            </div>
                            <div>
                              <span className="text-ink-muted">Buka Admin:</span>
                              <p className="font-mono font-semibold text-ink">
                                {formatDateTimeID(activeSelected.detail.addendumProposedSchedule.adminOpenAt)}
                              </p>
                            </div>
                            <div>
                              <span className="text-ink-muted">Buka Teknis:</span>
                              <p className="font-mono font-semibold text-ink">
                                {formatDateTimeID(activeSelected.detail.addendumProposedSchedule.techOpenAt)}
                              </p>
                            </div>
                            <div>
                              <span className="text-ink-muted">Buka Harga:</span>
                              <p className="font-mono font-semibold text-ink">
                                {formatDateTimeID(activeSelected.detail.addendumProposedSchedule.priceOpenAt)}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {activeSelected.detail.documentsLocked && (
                      <div className="approval-stamp flex items-center justify-between gap-3 px-3.5 py-2.5 font-mono text-xs">
                        <span className="flex items-center gap-1.5 font-semibold">
                          <Stamp size={15} aria-hidden="true" />
                          DOKUMEN PERSIAPAN TERKUNCI — SIAP UNDANG VENDOR
                        </span>
                        {activeSelected.detail.documentsLockedAt && (
                          <span>{formatDateTimeID(activeSelected.detail.documentsLockedAt)}</span>
                        )}
                      </div>
                    )}

                    {activeSelected.detail.weightComposition && (
                      <div className="grid grid-cols-3 gap-2.5 rounded-[6px] border border-brand/30 bg-brand-subtle/25 p-3 text-xs">
                        <div>
                          <p className="text-[11px] font-semibold text-ink-muted">Bobot Administrasi</p>
                          <p className="mt-0.5 font-mono text-base font-bold text-warning">
                            {activeSelected.detail.weightComposition.adminWeight}%
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold text-ink-muted">Bobot Teknis</p>
                          <p className="mt-0.5 font-mono text-base font-bold text-brand">
                            {activeSelected.detail.weightComposition.techWeight}%
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold text-ink-muted">Bobot Harga</p>
                          <p className="mt-0.5 font-mono text-base font-bold text-success">
                            {activeSelected.detail.weightComposition.priceWeight}%
                          </p>
                        </div>
                      </div>
                    )}

                    {activeSelected.detail.combinedEvaluationMatrix &&
                      activeSelected.detail.combinedEvaluationMatrix.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-ink">
                              Matriks Evaluasi Gabungan (Administrasi + Teknis + Harga)
                            </p>
                            <span className="rounded-[4px] bg-brand-subtle px-2 py-0.5 font-mono text-[11px] font-semibold text-brand">
                              Total:{" "}
                              {Math.round(
                                activeSelected.detail.combinedEvaluationMatrix.reduce(
                                  (s, r) => s + r.effectiveWeight,
                                  0,
                                ) * 100,
                              ) / 100}
                              %
                            </span>
                          </div>
                          <div className="overflow-x-auto rounded-[6px] border border-border">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                  <th className="px-3 py-2">Kategori</th>
                                  <th className="px-3 py-2">Kriteria &amp; Sub-Kriteria</th>
                                  <th className="px-3 py-2 text-right">Bobot Internal</th>
                                  <th className="px-3 py-2 text-right">Bobot Efektif</th>
                                  <th className="px-3 py-2 text-right">Skala</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {activeSelected.detail.combinedEvaluationMatrix.map((row) => (
                                  <tr key={row.id}>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      <span
                                        className={
                                          row.category === "ADMIN"
                                            ? "rounded-[4px] bg-warning-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warning"
                                            : row.category === "TEKNIS"
                                              ? "rounded-[4px] bg-brand-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand"
                                              : "rounded-[4px] bg-success-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold text-success"
                                        }
                                      >
                                        {row.category} ({row.categoryWeight}%)
                                      </span>
                                    </td>
                                    <td className="px-3 py-2 text-ink">
                                      <span className="font-medium">{row.criterionName}</span>
                                      {row.subCriterionName && (
                                        <span className="text-ink-secondary"> · {row.subCriterionName}</span>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono text-ink-secondary">
                                      {row.internalWeight}%
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono font-semibold text-ink tabular-nums-strict">
                                      {row.effectiveWeight}%
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono text-ink-secondary">
                                      {row.scaleMin}–{row.scaleMax}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                    {activeSelected.detail.minAdminScore !== null &&
                      activeSelected.detail.minAdminScore !== undefined && (
                        <div className="rounded-[6px] border border-border bg-subtle/40 px-3.5 py-2 text-xs">
                          Nilai Minimum Administrasi:{" "}
                          <strong className="font-mono text-brand">
                            {activeSelected.detail.minAdminScore}
                          </strong>
                          {activeSelected.detail.minShortlistScore !== null &&
                            activeSelected.detail.minShortlistScore !== undefined && (
                              <>
                                {" "}· Nilai Minimum Teknis Shortlist:{" "}
                                <strong className="font-mono text-brand">
                                  {activeSelected.detail.minShortlistScore}
                                </strong>
                              </>
                            )}
                        </div>
                      )}

                    {/* Dokumen RKS & KAK */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {[
                        { label: "Dokumen RKS", file: activeSelected.detail.rksFile },
                        { label: "Dokumen KAK", file: activeSelected.detail.kakFile },
                      ].map((doc) => (
                        <div
                          key={doc.label}
                          className="flex items-center justify-between gap-2 rounded-[6px] border border-border bg-panel p-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-ink-muted">{doc.label}</p>
                            <p className="mt-0.5 truncate font-medium text-ink">
                              {doc.file?.originalName ?? "Belum diunggah"}
                            </p>
                          </div>
                          {doc.file && (
                            <a
                              href={`/api/files/${doc.file.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-border px-2.5 py-1 text-[11px] font-semibold text-brand hover:bg-subtle"
                            >
                              <FileText size={13} aria-hidden="true" />
                              Lihat
                            </a>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Formulasi Penilaian Teknis (Bagian B) */}
                    {activeSelected.entityType === "PROCUREMENT_FORMULATION" &&
                      activeSelected.detail.formulation && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="font-semibold text-ink">Formulasi Penilaian Teknis</p>
                            <span className="rounded-[4px] bg-brand-subtle px-2 py-0.5 font-mono text-[11px] font-semibold text-brand">
                              Skala Nilai: {activeSelected.detail.formulation.scaleMin} –{" "}
                              {activeSelected.detail.formulation.scaleMax}
                            </span>
                          </div>
                          <div className="overflow-x-auto rounded-[6px] border border-border">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                  <th className="px-3 py-2">Kriteria &amp; Sub-Kriteria</th>
                                  <th className="px-3 py-2 text-right">Bobot (%)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {activeSelected.detail.formulation.criteria.map((c) => (
                                  <tr key={c.id}>
                                    <td className="px-3 py-2">
                                      <p className="font-semibold text-ink">{c.name}</p>
                                      {c.description && (
                                        <p className="text-[11px] text-ink-secondary">{c.description}</p>
                                      )}
                                      {c.subCriteria.length > 0 && (
                                        <ul className="mt-1 space-y-0.5 pl-3 text-[11px] text-ink-secondary">
                                          {c.subCriteria.map((s) => (
                                            <li key={s.id}>
                                              • {s.name}{" "}
                                              <span className="font-mono text-ink">({s.weight}%)</span>
                                            </li>
                                          ))}
                                        </ul>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono font-semibold text-ink tabular-nums-strict">
                                      {c.weight}%
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                    {/* Matriks Evaluasi & Nilai Minimum Shortlist (Bagian C) */}
                    {(activeSelected.entityType === "PROCUREMENT_USER_REVIEW" ||
                      activeSelected.entityType === "PROCUREMENT_COMPLETENESS") &&
                      activeSelected.detail.evaluationMatrix && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-ink">Matriks Evaluasi Teknis</p>
                            <span className="rounded-[4px] bg-brand-subtle px-2.5 py-1 font-mono text-[11px] font-semibold text-brand">
                              Nilai Minimum Lolos Shortlist:{" "}
                              {activeSelected.detail.minShortlistScore ?? "-"}
                            </span>
                          </div>
                          <div className="overflow-x-auto rounded-[6px] border border-border">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                  <th className="px-3 py-2">Kriteria</th>
                                  <th className="px-3 py-2">Sub-Kriteria</th>
                                  <th className="px-3 py-2 text-right">Bobot Efektif</th>
                                  <th className="px-3 py-2 text-right">Skala</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {activeSelected.detail.evaluationMatrix.map((row) => (
                                  <tr key={row.id}>
                                    <td className="px-3 py-2 font-medium text-ink">{row.criterionName}</td>
                                    <td className="px-3 py-2 text-ink-secondary">
                                      {row.subCriterionName ?? "-"}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono font-semibold text-ink tabular-nums-strict">
                                      {row.effectiveWeight}%
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono text-ink-secondary">
                                      {row.scaleMin}–{row.scaleMax}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                    {activeSelected.detail.userReview &&
                      activeSelected.entityType === "PROCUREMENT_COMPLETENESS" && (
                        <div className="rounded-[6px] border border-border bg-subtle/50 p-3">
                          <p className="font-semibold text-ink">
                            Konfirmasi Requestor: {activeSelected.detail.userReview.decision}
                          </p>
                          <p className="mt-0.5 text-ink-secondary">
                            Oleh {activeSelected.detail.userReview.decidedByName ?? "-"}{" "}
                            {activeSelected.detail.userReview.decidedAt
                              ? `· ${formatDateTimeID(activeSelected.detail.userReview.decidedAt)}`
                              : ""}
                          </p>
                        </div>
                      )}

                    {activeSelected.detail.procurementSteps &&
                      activeSelected.detail.procurementSteps.length > 0 && (
                        <ul className="divide-y divide-border rounded-[6px] border border-border">
                          {activeSelected.detail.procurementSteps.map((step) => (
                            <li
                              key={step.id}
                              className="flex items-center justify-between px-3 py-2"
                            >
                              <span>
                                Level {step.levelOrder} ({step.requiredJobLevel})
                                {step.decidedByName ? ` - ${step.decidedByName}` : ""}
                              </span>
                              <span className="font-mono font-semibold text-brand">
                                {step.decision}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                    {activeSelected.detail.docVersions &&
                      activeSelected.detail.docVersions.length > 0 && (
                        <div>
                          <p className="mb-1.5 font-semibold text-ink">
                            Riwayat Versi ({activeSelected.detail.docVersions.length})
                          </p>
                          <ul className="divide-y divide-border rounded-[6px] border border-border">
                            {activeSelected.detail.docVersions.map((ver) => (
                              <li key={ver.id} className="px-3 py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono font-semibold text-brand">
                                    v{ver.versionNo} · {ver.submittedByName}
                                  </span>
                                  <span className="text-[11px] text-ink-muted">
                                    {formatDateTimeID(ver.submittedAt)}
                                  </span>
                                </div>
                                {ver.changeNotes && (
                                  <p className="mt-0.5 text-ink-secondary">{ver.changeNotes}</p>
                                )}
                                {ver.outcomeNotes && ver.outcome === "REVISION" && (
                                  <p className="mt-0.5 text-[11px] text-danger">
                                    Revisi ({ver.outcomeByName ?? "Approver"}): {ver.outcomeNotes}
                                  </p>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                )}

                {activeSelected.entityType === "HPS" && (
                  <div className="space-y-4 text-xs">
                    <BudgetUtilizationMeter
                      label={`Total HPS vs Estimasi PR (${activeSelected.detail.prNumber ?? "-"})`}
                      limitAmount={activeSelected.detail.prEstimatedAmount ?? 0}
                      incomingAmount={activeSelected.detail.totalHpsAmount ?? 0}
                      incomingLabel="Total HPS"
                      limitLabel="Estimasi PR"
                    />

                    {activeSelected.detail.isPermanentlyLocked &&
                      activeSelected.detail.hpsNumber && (
                        <div className="approval-stamp flex items-center justify-between gap-3 px-3.5 py-2.5 font-mono text-xs">
                          <span className="flex items-center gap-1.5 font-semibold">
                            <Stamp size={15} aria-hidden="true" />
                            {activeSelected.detail.hpsNumber}
                          </span>
                          <span>
                            {activeSelected.detail.stampApproverName} ·{" "}
                            {activeSelected.detail.stampApprovedAt}
                          </span>
                        </div>
                      )}

                    {activeSelected.detail.hpsItems && (
                      <div className="overflow-x-auto rounded-[6px] border border-border">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                              <th className="px-3 py-2">Item Katalog</th>
                              <th className="px-3 py-2 text-right">Harga Satuan (Read-Only)</th>
                              <th className="px-3 py-2">Analisa Pasar</th>
                              <th className="px-3 py-2 text-right">Qty</th>
                              <th className="px-3 py-2 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {activeSelected.detail.hpsItems.map((it) => (
                              <tr key={it.id}>
                                <td className="px-3 py-2">
                                  <span className="font-mono font-semibold text-brand">
                                    {it.catalogItemCode} (v{it.catalogPriceVersion})
                                  </span>
                                  <div className="text-ink">{it.catalogItemName}</div>
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums-strict">
                                  <div className="font-semibold text-ink">
                                    {formatIDR(it.snapshotUnitPrice)} / {it.uom}
                                  </div>
                                  {it.snapshotMaterialCost !== undefined && (
                                    <div className="text-[10px] text-ink-muted">
                                      Mat {formatIDR(it.snapshotMaterialCost)} + Jasa{" "}
                                      {formatIDR(it.snapshotServiceCost ?? 0)} + Mgn{" "}
                                      {formatIDR(it.snapshotMarginCost ?? 0)} + Pjk{" "}
                                      {formatIDR(it.snapshotTaxCost ?? 0)}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2">
                                  {it.snapshotAnalysisFileId ? (
                                    <a
                                      href={`/api/files/${it.snapshotAnalysisFileId}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-brand hover:underline"
                                    >
                                      {it.snapshotAnalysisFileName}
                                    </a>
                                  ) : (
                                    "-"
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums-strict">
                                  {it.quantity} {it.uom}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict">
                                  {formatIDR(it.subtotalAmount)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {activeSelected.detail.hpsSteps && (
                      <ul className="divide-y divide-border rounded-[6px] border border-border">
                        {activeSelected.detail.hpsSteps.map((step) => (
                          <li
                            key={step.id}
                            className="flex items-center justify-between px-3 py-2"
                          >
                            <span>
                              Level {step.levelOrder} ({step.requiredJobLevel})
                              {step.decidedByName ? ` - ${step.decidedByName}` : ""}
                            </span>
                            <span className="font-mono font-semibold text-brand">
                              {step.decision}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {activeSelected.detail.hpsVersions &&
                      activeSelected.detail.hpsVersions.length > 0 && (
                        <div>
                          <p className="mb-1.5 font-semibold text-ink">
                            Riwayat Versi HPS ({activeSelected.detail.hpsVersions.length})
                          </p>
                          <ul className="divide-y divide-border rounded-[6px] border border-border">
                            {activeSelected.detail.hpsVersions.map((ver) => (
                              <li
                                key={ver.versionNo}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                              >
                                <div>
                                  <span className="font-mono font-semibold text-brand">
                                    v{ver.versionNo}
                                  </span>{" "}
                                  <span className="text-ink-secondary">
                                    ({ver.itemCount} item · {formatDateTimeID(ver.submittedAt)})
                                  </span>
                                  {ver.rejectNotes && (
                                    <p className="mt-0.5 text-[11px] text-danger">
                                      Ditolak {ver.rejectedByName ?? "Approver"}: {ver.rejectNotes}
                                    </p>
                                  )}
                                </div>
                                <span className="font-mono font-semibold text-ink tabular-nums-strict">
                                  {formatIDR(ver.totalHpsAmount)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                )}
              </div>

              {/* Sticky Decision Action Footer */}
              <div className="sticky bottom-0 z-20 rounded-b-[6px] border-t border-border bg-panel/95 px-5 py-4 shadow-[0_-6px_20px_-6px_rgba(15,23,42,0.12)] backdrop-blur-sm">
                {activeSelected.status !== "PENDING_APPROVAL" ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                    <div>
                      Status akhir:{" "}
                      <strong className="text-ink">{activeSelected.status}</strong>
                      {activeSelected.decidedByName && ` oleh ${activeSelected.decidedByName}`}
                    </div>
                    {activeSelected.decisionNotes && (
                      <p className="w-full rounded-[5px] border border-border bg-panel p-2.5 text-ink">
                        Catatan: {activeSelected.decisionNotes}
                      </p>
                    )}
                  </div>
                ) : activeSelected.canCurrentUserDecide === false ? (
                  <div className="flex items-start gap-2.5 rounded-[6px] border border-border bg-panel p-3.5 text-xs text-ink-secondary">
                    <CheckCircle
                      size={16}
                      weight="fill"
                      className={
                        activeSelected.currentUserDecision === "APPROVED"
                          ? "mt-0.5 shrink-0 text-success"
                          : "mt-0.5 shrink-0 text-brand"
                      }
                      aria-hidden="true"
                    />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-ink">
                        {activeSelected.currentUserDecision === "APPROVED"
                          ? "Persetujuan pada level Anda sudah tercatat"
                          : "Belum pada giliran level persetujuan Anda"}
                      </p>
                      <p>
                        {activeSelected.actionBlockedReason ??
                          "Dokumen sedang menunggu keputusan dari level persetujuan berikutnya."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="ap-notes" className="field-label">
                        Catatan Keputusan{" "}
                        <span className="font-normal text-ink-muted">
                          (Wajib min. 10 karakter jika Revisi / Reject)
                        </span>
                      </label>
                      <textarea
                        id="ap-notes"
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Tuliskan catatan persetujuan, poin revisi, atau alasan penolakan..."
                        className="field-textarea text-xs"
                      />
                    </div>

                    {activeSelected.entityType === "PR_INTERNAL" ||
                    activeSelected.entityType === "PR_MATRIX" ? (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={deciding}
                          onClick={() => void handleDecision("REJECTED")}
                          className="btn-danger h-9 px-3.5 text-xs disabled:opacity-50"
                        >
                          Tolak (Lepas Hold)
                        </button>
                        <button
                          type="button"
                          disabled={deciding}
                          onClick={() => void handleDecision("REVISION")}
                          className="btn-warning h-9 px-3.5 text-xs disabled:opacity-50"
                        >
                          Minta Revisi
                        </button>
                        <button
                          type="button"
                          disabled={deciding}
                          onClick={() => void handleDecision("APPROVED")}
                          className="btn-success h-9 px-5 text-xs disabled:opacity-50"
                        >
                          Approve
                        </button>
                      </div>
                    ) : activeSelected.entityType === "PROCUREMENT_FORMULATION" ||
                      activeSelected.entityType === "PROCUREMENT_USER_REVIEW" ||
                      activeSelected.entityType === "PROCUREMENT_COMPLETENESS" ||
                      activeSelected.entityType === "PROCUREMENT_ADDENDUM" ? (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={deciding}
                          onClick={() => void handleDecision("REVISION")}
                          className="btn-warning h-9 px-4 text-xs disabled:opacity-50"
                        >
                          Minta Revisi
                        </button>
                        <button
                          type="button"
                          disabled={deciding}
                          onClick={() => void handleDecision("APPROVED")}
                          className="btn-success h-9 px-5 text-xs disabled:opacity-50"
                        >
                          {activeSelected.entityType === "PROCUREMENT_USER_REVIEW"
                            ? "Sesuai Kebutuhan (Approve)"
                            : activeSelected.entityType === "PROCUREMENT_COMPLETENESS"
                              ? "Lengkap & Sesuai (Kunci Dokumen)"
                              : activeSelected.entityType === "PROCUREMENT_ADDENDUM"
                                ? "Setujui & Kirim Addendum ke Vendor"
                                : "Approve & Kunci Formulasi"}
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={deciding}
                          onClick={() => void handleDecision("REJECTED")}
                          className="btn-danger h-9 px-4 text-xs disabled:opacity-50"
                        >
                          {activeSelected.entityType === "HPS" ? "Reject (Reset Lv 1)" : "Reject"}
                        </button>
                        <button
                          type="button"
                          disabled={deciding}
                          onClick={() => void handleDecision("APPROVED")}
                          className="btn-success h-9 px-5 text-xs disabled:opacity-50"
                        >
                          Approve
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
