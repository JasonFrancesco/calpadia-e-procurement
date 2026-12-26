"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle,
  FileArrowUp,
  FileText,
  MagnifyingGlass,
  Plus,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import {
  BudgetUtilizationMeter,
  PrWorkflowStepper,
} from "@/components/ui/procurement-visuals";
import { formatDateTimeID, formatIDR } from "@/lib/format";
import { NominalInput } from "@/components/ui/nominal-input";

interface EligiblePlan {
  id: string;
  planCode: string;
  title: string;
  budgetType: "CAPEX" | "OPEX";
  estimatedAmount: number;
  remainingBudget: number;
  plannedQuarter: string;
  plannedYear: number;
  costCenterCode: string;
  costCenterName: string;
  defaultOrgUnitId: string;
  defaultDivisionId?: string;
  defaultDepartmentId?: string;
}

interface CostCenterNodeOption {
  id: string;
  code: string;
  name: string;
  ownName: string;
  levelType: "UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT";
  parentCostCenterId: string | null;
  unitName: string;
  subUnitName: string | null;
  subSubUnitName: string | null;
}

interface OrgUnitOption {
  id: string;
  code: string;
  name: string;
  levelType: string;
}

interface CatalogPickItem {
  id: string;
  itemCode: string;
  name: string;
  itemKind?: "GOODS" | "SERVICE";
  category?: string;
  uom: string;
  currentUnitPrice: number;
  specification: string;
}

interface PrItemRow {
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

interface PrAttachmentRow {
  id: string;
  docType: "KAK_DRAFT" | "JUSTIFICATION" | "SUPPORTING";
  originalName: string;
  sizeBytes: number;
  uploadedAt: string;
}

interface PrStepRow {
  id: string;
  levelOrder: number;
  requiredJobLevel: string;
  approverName: string | null;
  isSkippedDuplicate: boolean;
  decision: string;
  notes: string | null;
  decidedAt: string | null;
}

interface PrRow {
  id: string;
  prNumber: string | null;
  budgetPlanId: string;
  budgetPlanCode: string;
  budgetPlanTitle: string;
  budgetHoldAmount: number;
  remainingBudget: number;
  budgetType: "CAPEX" | "OPEX";
  costCenterCode: string;
  costCenterName: string;
  orgUnitId: string;
  orgUnitLabel: string;
  divisionCostCenterId?: string | null;
  divisionName?: string | null;
  departmentCostCenterId?: string | null;
  departmentName?: string | null;
  title: string;
  estimatedAmount: number;
  procurementMethod: "OPEN" | "CLOSED" | null;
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
    specification: string;
    volumeDescription: string;
    needStartDate: string;
    needEndDate: string;
    businessJustification: string;
  };
  items: PrItemRow[];
  attachments: PrAttachmentRow[];
  internalApprovedByName: string | null;
  eprocReviewedByName: string | null;
  eprocReviewNotes: string | null;
  approvalSteps: PrStepRow[];
  lastRevisionNote: string | null;
  lastRevisionByName: string | null;
  revisionHistory: {
    versionNo: number;
    estimatedAmount: number;
    submittedAt: string;
    notes: string;
  }[];
  createdByName: string;
  createdAt: string;
  linkedHpsStatus: string | null;
  linkedHpsNumber: string | null;
}

const STATUS_LABEL: Record<PrRow["status"], { label: string; cls: string }> = {
  DRAFT: { label: "Draft", cls: "bg-subtle text-ink-secondary" },
  WAIT_INTERNAL_APPR: { label: "Approval Internal", cls: "bg-warning-bg text-warning" },
  WAIT_EPROC_REV: { label: "Review Tim E-Proc", cls: "bg-brand-subtle text-brand" },
  WAIT_MATRIX_APPR: { label: "Approval Matrix", cls: "bg-warning-bg text-warning" },
  NEED_REVISION: { label: "Perlu Revisi", cls: "bg-danger-bg text-danger" },
  APPROVED: { label: "Disetujui (Siap HPS)", cls: "bg-success-bg text-success" },
  REJECTED: { label: "Ditolak", cls: "bg-danger-bg text-danger" },
};

export function PrConsole() {
  const [prs, setPrs] = useState<PrRow[]>([]);
  const [eligiblePlans, setEligiblePlans] = useState<EligiblePlan[]>([]);
  const [orgUnits, setOrgUnits] = useState<OrgUnitOption[]>([]);
  const [ccHierarchy, setCcHierarchy] = useState<CostCenterNodeOption[]>([]);
  const [currentUserOrgUnit, setCurrentUserOrgUnit] = useState<{
    id: string;
    code: string;
    name: string;
    label: string;
  } | null>(null);
  const [catalogItems, setCatalogItems] = useState<CatalogPickItem[]>([]);
  const [maxUploadMb, setMaxUploadMb] = useState(5);
  const [userRoles, setUserRoles] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err" | "warn"; text: string } | null>(null);

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [selectedPrId, setSelectedPrId] = useState<string | null>(null);

  // Modal Pilih Rencana Belanja -> Wizard UR & PR (SCR-21)
  const [showPlanPicker, setShowPlanPicker] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [editingPrId, setEditingPrId] = useState<string | null>(null);
  const [activePlan, setActivePlan] = useState<{
    id: string;
    code: string;
    title: string;
    holdAmount: number;
    remainingBudget: number;
    budgetType: string;
    costCenterLabel: string;
  } | null>(null);
  const [existingAttachments, setExistingAttachments] = useState<PrAttachmentRow[]>([]);
  const [revisionBanner, setRevisionBanner] = useState<string | null>(null);
  const [wizardError, setWizardError] = useState<string | null>(null);

  // Form fields UR & PR (Tabel 4 FSD)
  const [orgUnitId, setOrgUnitId] = useState("");
  const [divisionId, setDivisionId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [prBudgetType, setPrBudgetType] = useState<"CAPEX" | "OPEX">("OPEX");
  const [divisionPickerOpen, setDivisionPickerOpen] = useState(false);
  const [departmentPickerOpen, setDepartmentPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [title, setTitle] = useState("");
  const [specification, setSpecification] = useState("");
  const [volumeAmount, setVolumeAmount] = useState("");
  const [volumeUnit, setVolumeUnit] = useState("Unit");
  const QUANTITY_UNIT_OPTIONS = [
    "Unit",
    "Pcs",
    "Paket",
    "Set",
    "Lot",
    "Box",
    "Lisensi",
    "Bulan",
    "Tahun",
    "Mandays",
    "Meter",
  ];
  const parseVolumeText = (raw: string): { amount: string; unit: string } => {
    const trimmed = (raw ?? "").trim();
    if (!trimmed) return { amount: "", unit: "Unit" };
    const m = trimmed.match(/^(\d+)\s*(.*)$/);
    if (m) {
      return { amount: m[1], unit: m[2].trim() || "Unit" };
    }
    return { amount: trimmed, unit: "Unit" };
  };
  const [neededDate, setNeededDate] = useState("");
  const [needStartDate, setNeedStartDate] = useState("");
  const [needEndDate, setNeedEndDate] = useState("");
  const [businessJustification, setBusinessJustification] = useState("");
  const [prItems, setPrItems] = useState<PrItemRow[]>([]);
  const [catalogPickerOpen, setCatalogPickerOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogKindFilter, setCatalogKindFilter] = useState("ALL");
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState("ALL");
  const [manualEstimate, setManualEstimate] = useState("");
  const [suppFiles, setSuppFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Review Tim E-Proc (SCR-22)
  const [eprocUrOk, setEprocUrOk] = useState(true);
  const [eprocKakOk, setEprocKakOk] = useState(true);
  const [eprocBudgetOk, setEprocBudgetOk] = useState(true);
  const [eprocMethod, setEprocMethod] = useState<
    "DIRECT_APPOINTMENT" | "RFQ" | "E_BIDDING" | "REVERSE_AUCTION"
  >("RFQ");
  const [eprocNotes, setEprocNotes] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const canCreatePr = userRoles.includes("REQUESTOR") || userRoles.includes("SUPER_ADMIN");
  const canEprocReview = userRoles.includes("EPROC_TEAM") || userRoles.includes("SUPER_ADMIN");
  const isSuperAdmin = userRoles.includes("SUPER_ADMIN");

  const handleAdminDeletePr = async (pr: PrRow) => {
    if (!window.confirm(`Hapus PR "${pr.prNumber ?? pr.title}"?`)) return;
    setNotice(null);
    const res = await fetch("/api/admin/records", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityType: "PURCHASE_REQUISITION", id: pr.id }),
    });
    const j = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !j.ok) {
      setNotice({ type: "err", text: j.error ?? "Gagal menghapus PR." });
      return;
    }
    setSelectedPrId(null);
    setNotice({ type: "ok", text: j.message ?? "PR berhasil dihapus." });
    await loadData();
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/pr", { cache: "no-store" });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        purchaseRequisitions?: PrRow[];
        eligibleBudgetPlans?: EligiblePlan[];
        organizationUnits?: OrgUnitOption[];
        costCenterHierarchy?: CostCenterNodeOption[];
        currentUserOrgUnit?: { id: string; code: string; name: string; label: string } | null;
        activeCatalogItems?: CatalogPickItem[];
        maxUploadMb?: number;
        userRoles?: string[];
      };
      if (!res.ok || !json.ok) {
        setError(json.error ?? "Gagal memuat data Purchase Requisition.");
        return;
      }
      setPrs(json.purchaseRequisitions ?? []);
      setEligiblePlans(json.eligibleBudgetPlans ?? []);
      setOrgUnits(json.organizationUnits ?? []);
      setCcHierarchy(json.costCenterHierarchy ?? []);
      setCurrentUserOrgUnit(json.currentUserOrgUnit ?? null);
      setCatalogItems(json.activeCatalogItems ?? []);
      setMaxUploadMb(json.maxUploadMb ?? 5);
      setUserRoles(json.userRoles ?? []);
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (divisionPickerOpen) {
          setDivisionPickerOpen(false);
          return;
        }
        if (departmentPickerOpen) {
          setDepartmentPickerOpen(false);
          return;
        }
        if (catalogPickerOpen) {
          setCatalogPickerOpen(false);
          return;
        }
        setShowPlanPicker(false);
        setWizardOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [catalogPickerOpen, divisionPickerOpen, departmentPickerOpen]);

  const startNewPrFromPlan = (plan: EligiblePlan) => {
    setShowPlanPicker(false);
    setEditingPrId(null);
    setActivePlan({
      id: plan.id,
      code: plan.planCode,
      title: plan.title,
      holdAmount: plan.estimatedAmount,
      remainingBudget: plan.remainingBudget ?? 0,
      budgetType: plan.budgetType,
      costCenterLabel: `${plan.costCenterCode} - ${plan.costCenterName}`,
    });
    setOrgUnitId(currentUserOrgUnit?.id || plan.defaultOrgUnitId || orgUnits[0]?.id || "");
    setDivisionId(plan.defaultDivisionId ?? "");
    setDepartmentId(plan.defaultDepartmentId ?? "");
    setPrBudgetType(plan.budgetType);
    setTitle(plan.title);
    setSpecification("");
    setVolumeAmount("");
    setVolumeUnit("Unit");
    const today = new Date().toISOString().slice(0, 10);
    setNeededDate(today);
    setNeedStartDate("");
    setNeedEndDate("");
    setBusinessJustification("");
    setPrItems([]);
    setManualEstimate(String(plan.estimatedAmount));
    setExistingAttachments([]);
    setSuppFiles([]);
    setRevisionBanner(null);
    setWizardError(null);
    setWizardStep(1);
    setWizardOpen(true);
  };

  const openEditPr = (pr: PrRow) => {
    setEditingPrId(pr.id);
    setActivePlan({
      id: pr.budgetPlanId,
      code: pr.budgetPlanCode,
      title: pr.budgetPlanTitle,
      holdAmount: pr.budgetHoldAmount,
      remainingBudget: pr.remainingBudget ?? 0,
      budgetType: pr.budgetType,
      costCenterLabel: `${pr.costCenterCode} - ${pr.costCenterName}`,
    });
    setOrgUnitId(pr.orgUnitId);
    setDivisionId(pr.divisionCostCenterId ?? "");
    setDepartmentId(pr.departmentCostCenterId ?? "");
    setPrBudgetType(pr.budgetType);
    setTitle(pr.title);
    setSpecification(pr.userRequirement.specification);
    const parsedVol = parseVolumeText(pr.userRequirement.volumeDescription);
    setVolumeAmount(parsedVol.amount);
    setVolumeUnit(parsedVol.unit);
    setNeededDate(
      (pr.userRequirement as { neededDate?: string }).neededDate ??
        pr.userRequirement.needStartDate,
    );
    setNeedStartDate(pr.userRequirement.needStartDate);
    setNeedEndDate(pr.userRequirement.needEndDate);
    setBusinessJustification(pr.userRequirement.businessJustification);
    setPrItems(pr.items);
    setManualEstimate(String(pr.estimatedAmount));
    setExistingAttachments(pr.attachments);
    setSuppFiles([]);
    setRevisionBanner(
      pr.status === "NEED_REVISION" && pr.lastRevisionNote
        ? `Catatan Revisi (${pr.lastRevisionByName ?? "Reviewer"}): ${pr.lastRevisionNote}`
        : null,
    );
    setWizardError(null);
    setWizardStep(1);
    setWizardOpen(true);
  };

  const addCatalogItemToPr = (cat: CatalogPickItem) => {
    setPrItems((prev) => [
      ...prev,
      {
        id: `tmp-${Date.now()}-${Math.random()}`,
        source: "CATALOG",
        catalogItemId: cat.id,
        itemCode: cat.itemCode,
        itemName: cat.name,
        uom: cat.uom,
        quantity: 1,
        unitPrice: cat.currentUnitPrice,
        subtotal: cat.currentUnitPrice,
        specificationNote: cat.specification,
      },
    ]);
    // Autofill Spesifikasi Teknis Kebutuhan dari data spesifikasi Repository Katalog
    if (cat.specification.trim()) {
      const line = `${cat.name}: ${cat.specification.trim()}`;
      setSpecification((prev) => {
        const trimmed = prev.trim();
        if (!trimmed) return line;
        if (trimmed.includes(cat.specification.trim())) return prev;
        return `${trimmed}\n${line}`;
      });
    }
    if (!volumeAmount.trim()) {
      setVolumeAmount("1");
      setVolumeUnit(cat.uom || "Unit");
    }
  };

  const updatePrItem = (idx: number, patch: Partial<PrItemRow>) => {
    setPrItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        next.subtotal = Math.round((Number(next.quantity) || 0) * (Number(next.unitPrice) || 0));
        return next;
      }),
    );
  };

  const computedItemsTotal = prItems.reduce((acc, it) => acc + it.subtotal, 0);
  const effectiveEstimate =
    computedItemsTotal > 0 ? computedItemsTotal : Math.round(Number(manualEstimate) || 0);
  const exceedsHold = activePlan ? effectiveEstimate > activePlan.holdAmount : false;

  const handleSavePr = async (action: "draft" | "submit") => {
    if (!activePlan) return;
    setNotice(null);
    setWizardError(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("action", action);
      if (editingPrId) fd.set("prId", editingPrId);
      fd.set("budgetPlanId", activePlan.id);
      fd.set("orgUnitId", orgUnitId);
      fd.set("divisionCostCenterId", divisionId);
      fd.set("departmentCostCenterId", departmentId);
      fd.set("budgetType", prBudgetType);
      fd.set("title", title);
      fd.set("specification", specification);
      const combinedVolume = volumeAmount.trim()
        ? `${volumeAmount.trim()} ${volumeUnit}`
        : "";
      fd.set("volumeDescription", combinedVolume);
      fd.set("neededDate", neededDate);
      fd.set("needStartDate", needStartDate);
      fd.set("needEndDate", needEndDate);
      fd.set("businessJustification", businessJustification);
      fd.set("itemsJson", JSON.stringify(prItems));
      fd.set("estimatedAmount", String(effectiveEstimate));
      for (const sf of suppFiles) {
        fd.append("supportingFile", sf);
      }

      const res = await fetch("/api/pr", { method: "POST", body: fd });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        message?: string;
        budgetWarning?: string | null;
      };
      if (!res.ok || !json.ok) {
        setWizardError(json.error ?? "Gagal memproses PR.");
        return;
      }
      setNotice({
        type: json.budgetWarning ? "warn" : "ok",
        text: json.budgetWarning ?? json.message ?? "PR berhasil diproses.",
      });
      setWizardOpen(false);
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleEprocDecision = async (prId: string, decision: "APPROVE_EPROC" | "REVISION") => {
    setNotice(null);
    setReviewing(true);
    try {
      const res = await fetch(`/api/pr/${prId}/eproc-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          procurementMethod: decision === "APPROVE_EPROC" ? eprocMethod : undefined,
          checklist: {
            urComplete: eprocUrOk,
            kakAttached: eprocKakOk,
            budgetMatched: eprocBudgetOk,
          },
          notes: eprocNotes,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal menyimpan hasil review Tim E-Proc." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Review Tim E-Proc berhasil disimpan." });
      setEprocNotes("");
      await loadData();
    } finally {
      setReviewing(false);
    }
  };

  const filteredPrs = prs.filter((pr) => {
    const matchStatus = statusFilter === "ALL" || pr.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      (pr.prNumber ?? "draft").toLowerCase().includes(q) ||
      pr.title.toLowerCase().includes(q) ||
      pr.budgetPlanCode.toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  const selectedPr = prs.find((p) => p.id === selectedPrId) ?? null;

  if (loading) return <p className="text-sm text-ink-secondary">Memuat data Purchase Requisition...</p>;
  if (error) {
    return (
      <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-5 text-sm text-danger">
        {error}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Purchase Requisition &amp; User Requirement
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Relasi ketat 1 Rencana Belanja = 1 PR. Urutan alur: Approval Internal, Review Tim E-Proc (Terbuka/Tertutup), lalu Dynamic Approval Matrix.
          </p>
        </div>
        {canCreatePr && (
          <button
            type="button"
            onClick={() => setShowPlanPicker(true)}
            className="btn-primary h-10 px-4 text-xs"
          >
            <Plus size={16} weight="bold" aria-hidden="true" />
            Buat PR ({eligiblePlans.length})
          </button>
        )}
      </div>

      {notice && (
        <div
          role={notice.type === "err" ? "alert" : "status"}
          className={
            notice.type === "err"
              ? "flex items-center gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger"
              : notice.type === "warn"
                ? "flex items-center gap-2 rounded-[6px] border border-warning/40 bg-warning-bg px-4 py-3 text-sm text-warning"
                : "flex items-center gap-2 rounded-[6px] border border-success/40 bg-success-bg px-4 py-3 text-sm text-success"
          }
        >
          {notice.type === "ok" ? (
            <CheckCircle size={18} weight="fill" aria-hidden="true" />
          ) : (
            <WarningCircle size={18} weight="fill" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Filter & Pencarian */}
      <div className="surface-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-12">
        <div className="sm:col-span-8">
          <label htmlFor="pr-search" className="field-label">Pencarian PR</label>
          <div className="relative">
            <MagnifyingGlass
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              id="pr-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor PR, judul pengadaan, atau kode rencana belanja..."
              className="field-control-sm pl-9"
            />
          </div>
        </div>
        <div className="sm:col-span-4">
          <label htmlFor="pr-status-filter" className="field-label">Status PR</label>
          <select
            id="pr-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="field-control-sm"
          >
            <option value="ALL">Semua Status</option>
            <option value="DRAFT">Draft</option>
            <option value="WAIT_INTERNAL_APPR">Approval Internal</option>
            <option value="WAIT_EPROC_REV">Review Tim E-Proc</option>
            <option value="WAIT_MATRIX_APPR">Approval Matrix</option>
            <option value="NEED_REVISION">Perlu Revisi</option>
            <option value="APPROVED">Disetujui (Siap HPS)</option>
            <option value="REJECTED">Ditolak</option>
          </select>
        </div>
      </div>

      {/* Tabel Daftar PR (SCR-20) */}
      <section className="surface-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                <th className="px-4 py-2.5">No. PR</th>
                <th className="px-4 py-2.5">Judul</th>
                <th className="px-4 py-2.5">Tipe CapEx/OpEx</th>
                <th className="px-4 py-2.5 text-right">Estimasi Nilai</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredPrs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-ink-secondary">
                    Belum ada dokumen Purchase Requisition. Mulai dengan memilih Rencana Belanja yang memiliki Budget Hold aktif.
                  </td>
                </tr>
              ) : (
                filteredPrs.map((pr) => {
                  const badge = STATUS_LABEL[pr.status];
                  return (
                    <tr
                      key={pr.id}
                      className={selectedPrId === pr.id ? "bg-brand-subtle/60" : "hover:bg-subtle/60"}
                    >
                      <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                        <span className="font-semibold text-brand">{pr.prNumber ?? "DRAFT"}</span>
                        <span className="ml-1.5 rounded-[4px] bg-subtle px-1.5 py-0.5 text-[11px] text-ink-secondary">
                          v{pr.currentVersion}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{pr.title}</p>
                        <p className="font-mono text-[11px] text-ink-muted">
                          {pr.budgetPlanCode} / {pr.costCenterCode}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex rounded-[4px] bg-brand-subtle px-2 py-0.5 font-mono text-xs font-semibold text-brand">
                          {pr.budgetType === "CAPEX" ? "CapEx" : "OpEx"}
                        </span>
                        {pr.procurementMethod && (
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            {pr.procurementMethod === "OPEN" ? "Terbuka" : "Tertutup"}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums-strict">
                        <div className="font-semibold text-ink">{formatIDR(pr.estimatedAmount)}</div>
                        <div className="text-[11px] text-ink-muted">
                          Hold: {formatIDR(pr.budgetHoldAmount)}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`inline-flex rounded-[4px] px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {canCreatePr && (pr.status === "DRAFT" || pr.status === "NEED_REVISION") && (
                            <button
                              type="button"
                              onClick={() => openEditPr(pr)}
                              className="text-xs font-semibold text-warning hover:underline"
                            >
                              {pr.status === "NEED_REVISION" ? "Revisi & Submit Ulang" : "Lanjutkan Draft"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPrId(pr.id);
                              setEprocNotes("");
                            }}
                            className="text-xs font-semibold text-brand hover:underline"
                          >
                            {canEprocReview && pr.status === "WAIT_EPROC_REV" ? "Review E-Proc" : "Detail"}
                          </button>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleAdminDeletePr(pr)}
                              className="text-xs font-semibold text-danger hover:underline"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal Pop-up Detail & Review Tim E-Proc (SCR-22) */}
      {selectedPr && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pr-detail-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedPrId(null);
          }}
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="surface-modal flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden">
            <div className="flex items-start justify-between gap-4 border-b border-border bg-subtle/50 px-6 py-4">
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-brand">
                  {selectedPr.prNumber ?? "DRAFT"} / v{selectedPr.currentVersion} / {selectedPr.budgetPlanCode}
                </p>
                <h2 id="pr-detail-modal-title" className="mt-0.5 text-lg font-bold tracking-tight text-ink">
                  {selectedPr.title}
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Pemohon: {selectedPr.createdByName} | Unit: {selectedPr.orgUnitLabel} | Cost Center: {selectedPr.costCenterCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPrId(null)}
                aria-label="Tutup detail PR"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-8">

            <PrWorkflowStepper
              status={selectedPr.status}
              procurementMethod={selectedPr.procurementMethod}
            />

            {selectedPr.lastRevisionNote && (
              <div className="rounded-[4px] border border-danger/40 bg-danger-bg p-3 text-xs text-danger">
                Catatan Revisi Terakhir ({selectedPr.lastRevisionByName}): {selectedPr.lastRevisionNote}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div className="rounded-[4px] border border-border bg-subtle p-3">
                <p className="font-semibold text-ink">Spesifikasi Teknis (UR)</p>
                <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                  {selectedPr.userRequirement.specification || "-"}
                </p>
              </div>
              <div className="rounded-[4px] border border-border bg-subtle p-3">
                <p className="font-semibold text-ink">Justifikasi Bisnis &amp; Jadwal</p>
                <p className="mt-1 text-ink-secondary">
                  Volume: {selectedPr.userRequirement.volumeDescription || "-"}
                </p>
                <p className="font-mono text-[11px] text-ink-muted">
                  Periode: {selectedPr.userRequirement.needStartDate || "-"} s/d {selectedPr.userRequirement.needEndDate || "-"}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                  {selectedPr.userRequirement.businessJustification || "-"}
                </p>
              </div>
            </div>

            {selectedPr.items.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold text-ink">Rincian Item PR</h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                        <th className="px-3 py-2">Sumber &amp; Item</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Harga Satuan</th>
                        <th className="px-3 py-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {selectedPr.items.map((it) => (
                        <tr key={it.id}>
                          <td className="px-3 py-2">
                            <span className="font-mono text-[11px] text-brand">{it.itemCode}</span>{" "}
                            <span className="font-medium text-ink">{it.itemName}</span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums-strict">
                            {it.quantity} {it.uom}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums-strict">
                            {formatIDR(it.unitPrice)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict">
                            {formatIDR(it.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div>
              <h3 className="mb-2 text-xs font-semibold text-ink">Lampiran Dokumen (Max {maxUploadMb} MB)</h3>
              {selectedPr.attachments.length === 0 ? (
                <p className="text-xs text-ink-muted">Belum ada lampiran.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {selectedPr.attachments.map((att) => (
                    <li key={att.id}>
                      <a
                        href={`/api/files/${att.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-[4px] border border-border bg-subtle px-2.5 py-1.5 text-xs font-medium text-brand hover:underline"
                      >
                        <FileText size={14} aria-hidden="true" />
                        [{att.docType}] {att.originalName}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Jejak Dynamic Approval Matrix (termasuk penanda SKIPPED otomatis) */}
            {selectedPr.approvalSteps.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold text-ink">Routing Dynamic Approval Matrix</h3>
                <ul className="divide-y divide-border rounded-[4px] border border-border text-xs">
                  {selectedPr.approvalSteps.map((step) => (
                    <li key={step.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-mono font-semibold text-ink">
                          Level {step.levelOrder} ({step.requiredJobLevel})
                        </span>
                        {step.approverName && (
                          <span className="ml-2 text-ink-secondary">{step.approverName}</span>
                        )}
                        {step.notes && <p className="text-[11px] text-ink-muted">{step.notes}</p>}
                      </div>
                      <span
                        className={
                          step.decision === "APPROVED"
                            ? "rounded-[4px] bg-success-bg px-2 py-0.5 font-semibold text-success"
                            : step.decision === "SKIPPED"
                              ? "rounded-[4px] bg-brand-subtle px-2 py-0.5 font-semibold text-brand"
                              : step.decision === "REJECTED" || step.decision === "REVISION"
                                ? "rounded-[4px] bg-danger-bg px-2 py-0.5 font-semibold text-danger"
                                : "rounded-[4px] bg-warning-bg px-2 py-0.5 font-semibold text-warning"
                        }
                      >
                        {step.isSkippedDuplicate ? "SKIPPED (Sudah Approve Internal)" : step.decision}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Panel Kanan: Review Tim E-Proc (SCR-22) atau Ringkasan Status */}
          <aside className="h-fit rounded-[6px] border border-border bg-panel p-5 lg:sticky lg:top-6 lg:col-span-4">
            {canEprocReview && selectedPr.status === "WAIT_EPROC_REV" ? (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Review Paket UR &amp; PR (Tim E-Proc)</h3>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Approval Internal telah disetujui oleh {selectedPr.internalApprovedByName ?? "-"}. Tentukan metode pengadaan untuk memulai Dynamic Approval Matrix.
                  </p>
                </div>

                <fieldset className="space-y-2 rounded-[4px] border border-border bg-subtle p-3 text-xs">
                  <legend className="px-1 font-semibold text-ink">Checklist Kelengkapan</legend>
                  <label className="flex items-center gap-2 text-ink">
                    <input
                      type="checkbox"
                      checked={eprocUrOk}
                      onChange={(e) => setEprocUrOk(e.target.checked)}
                    />
                    Spesifikasi &amp; Justifikasi UR lengkap
                  </label>
                  <label className="flex items-center gap-2 text-ink">
                    <input
                      type="checkbox"
                      checked={eprocKakOk}
                      onChange={(e) => setEprocKakOk(e.target.checked)}
                    />
                    Draft KAK terlampir dan terbaca (jika ada)
                  </label>
                  <label className="flex items-center gap-2 text-ink">
                    <input
                      type="checkbox"
                      checked={eprocBudgetOk}
                      onChange={(e) => setEprocBudgetOk(e.target.checked)}
                    />
                    Estimasi sesuai Budget Hold ({formatIDR(selectedPr.budgetHoldAmount)})
                  </label>
                </fieldset>

                <fieldset className="space-y-2 text-xs">
                  <legend className="font-semibold text-ink">Metode Pengadaan (Wajib jika Sesuai)</legend>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(
                      [
                        { value: "DIRECT_APPOINTMENT", label: "Penunjukan Langsung" },
                        { value: "RFQ", label: "RFQ" },
                        { value: "E_BIDDING", label: "E-Bidding" },
                        { value: "REVERSE_AUCTION", label: "Reverse Auction" },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.value}
                        className="flex items-center gap-2 rounded-[4px] border border-border px-3 py-2 text-ink"
                      >
                        <input
                          type="radio"
                          name="eproc-method"
                          value={opt.value}
                          checked={eprocMethod === opt.value}
                          onChange={() => setEprocMethod(opt.value)}
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <div>
                  <label htmlFor="eproc-notes" className="mb-1 block text-xs font-semibold text-ink">
                    Catatan Review (Wajib jika Tidak Sesuai / Opsional jika Sesuai)
                  </label>
                  <textarea
                    id="eproc-notes"
                    rows={4}
                    value={eprocNotes}
                    onChange={(e) => setEprocNotes(e.target.value)}
                    placeholder="Tuliskan hasil verifikasi dokumen UR/PR dan dasar pemilihan metode pengadaan..."
                    className="w-full rounded-[4px] border border-border-strong bg-panel p-2.5 text-xs text-ink"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={reviewing}
                    onClick={() => void handleEprocDecision(selectedPr.id, "APPROVE_EPROC")}
                    className="btn-success h-10 px-3 text-xs disabled:opacity-50"
                  >
                    Sesuai &amp; Lanjut Matrix
                  </button>
                  <button
                    type="button"
                    disabled={reviewing}
                    onClick={() => void handleEprocDecision(selectedPr.id, "REVISION")}
                    className="btn-warning h-10 px-3 text-xs disabled:opacity-50"
                  >
                    Minta Revisi
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <h3 className="text-sm font-semibold text-ink">Ringkasan Alur PR</h3>
                <dl className="ledger-rule divide-y divide-border">
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Status PR</dt>
                    <dd className="font-semibold text-ink">{STATUS_LABEL[selectedPr.status].label}</dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Estimasi PR</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums-strict">
                      {formatIDR(selectedPr.estimatedAmount)}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Budget Hold</dt>
                    <dd className="font-mono text-ink tabular-nums-strict">
                      {formatIDR(selectedPr.budgetHoldAmount)}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Approval Internal</dt>
                    <dd className="text-ink">{selectedPr.internalApprovedByName ?? "Menunggu"}</dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Review Tim E-Proc</dt>
                    <dd className="text-ink">
                      {selectedPr.eprocReviewedByName
                        ? `${selectedPr.eprocReviewedByName} (${selectedPr.procurementMethod ?? "-"})`
                        : "Menunggu"}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Status HPS</dt>
                    <dd className="font-mono text-ink">
                      {selectedPr.linkedHpsNumber ?? selectedPr.linkedHpsStatus ?? "Belum Ditugaskan"}
                    </dd>
                  </div>
                </dl>
                {selectedPr.revisionHistory.length > 0 && (
                  <div className="pt-2">
                    <p className="font-semibold text-ink">Riwayat Versi Submit</p>
                    <ul className="mt-1.5 space-y-1 text-[11px] text-ink-secondary">
                      {selectedPr.revisionHistory.map((h) => (
                        <li key={h.versionNo}>
                          <span className="font-mono font-semibold text-brand">v{h.versionNo}</span>{" "}
                          ({formatDateTimeID(h.submittedAt)}): {formatIDR(h.estimatedAmount)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </aside>
        </section>
            </div>
          </div>
        </div>
      )}

      {/* Modal 1: Pilih Rencana Belanja (Relasi ketat 1:1) */}
      {showPlanPicker && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="plan-picker-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-[6px] border border-border bg-panel p-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 id="plan-picker-title" className="text-base font-semibold text-ink">
                  Pilih Rencana Belanja (Budget Hold Aktif)
                </h2>
                <p className="text-xs text-ink-secondary">
                  Hanya menampilkan Rencana Belanja berstatus Dalam Pengajuan Budget yang belum terikat pada PR lain (aturan 1:1).
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal pilih rencana belanja"
                onClick={() => setShowPlanPicker(false)}
                className="rounded-[4px] p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            {eligiblePlans.length === 0 ? (
              <p className="py-8 text-center text-sm text-ink-secondary">
                Tidak ada Rencana Belanja yang tersedia. Buat Pengajuan Penggunaan Budget terlebih dahulu di modul Budgeting.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border">
                {eligiblePlans.map((plan) => (
                  <li key={plan.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-mono text-xs font-semibold text-brand">
                        {plan.planCode} / {plan.costCenterCode} ({plan.budgetType})
                      </p>
                      <p className="text-sm font-semibold text-ink">{plan.title}</p>
                      <p className="text-xs text-ink-secondary">
                        Target {plan.plannedQuarter} {plan.plannedYear} | Budget Hold:{" "}
                        <span className="font-mono font-semibold text-ink tabular-nums-strict">
                          {formatIDR(plan.estimatedAmount)}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => startNewPrFromPlan(plan)}
                      className="btn-primary h-9 px-3.5 text-xs"
                    >
                      Pilih &amp; Susun UR
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Modal 2: Wizard 2-Step UR & PR (SCR-21) */}
      {wizardOpen && activePlan && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pr-wizard-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[6px] border border-border bg-panel p-5">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <p className="font-mono text-xs text-brand">
                  {activePlan.code} ({activePlan.budgetType}) / Hold: {formatIDR(activePlan.holdAmount)}
                </p>
                <h2 id="pr-wizard-title" className="text-lg font-semibold text-ink">
                  {editingPrId ? "Edit / Revisi Paket UR & PR" : "Wizard Penyusunan UR & PR"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Tutup wizard UR & PR"
                onClick={() => setWizardOpen(false)}
                className="rounded-[4px] p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            {revisionBanner && (
              <div className="mt-3 rounded-[4px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                {revisionBanner}
              </div>
            )}

            {wizardError && (
              <div role="alert" className="mt-3 rounded-[4px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs font-medium text-danger">
                {wizardError}
              </div>
            )}

            {/* Ringkasan Rencana Belanja Read-Only (FSD Step 6) */}
            <div className="mt-4 grid grid-cols-1 gap-3 rounded-[6px] border border-border bg-subtle/60 p-3.5 text-xs sm:grid-cols-3">
              <div>
                <p className="text-[11px] font-semibold text-ink-muted">Cost Center ({activePlan.budgetType})</p>
                <p className="mt-0.5 font-medium text-ink">{activePlan.costCenterLabel}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-ink-muted">Nominal Rencana Belanja (Hold)</p>
                <p className="mt-0.5 font-mono font-semibold text-brand tabular-nums-strict">
                  {formatIDR(activePlan.holdAmount)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-ink-muted">Sisa Anggaran Cost Center</p>
                <p className="mt-0.5 font-mono font-semibold text-success tabular-nums-strict">
                  {formatIDR(activePlan.remainingBudget)}
                </p>
              </div>
            </div>

            {/* Step Tabs */}
            <div className="tab-strip mt-4">
              <button
                type="button"
                data-active={wizardStep === 1}
                onClick={() => setWizardStep(1)}
                className="tab-btn"
              >
                1. User Requirement (UR)
              </button>
              <button
                type="button"
                data-active={wizardStep === 2}
                onClick={() => setWizardStep(2)}
                className="tab-btn"
              >
                2. Form PR &amp; Lampiran
              </button>
            </div>

            {wizardStep === 1 ? (
              <div className="mt-5 space-y-4">
                <div>
                  {(() => {
                    const hasCatalogSelection = prItems.some((it) => it.source === "CATALOG");
                    return (
                      <>
                        <label htmlFor="ur-spec" className="field-label">
                          Spesifikasi <span className="text-danger">*</span>{" "}
                          <span className="font-normal text-ink-muted">
                            {hasCatalogSelection
                              ? "(Otomatis dari Item Katalog, Read-Only)"
                              : "(Isi manual jika tidak memilih item dari katalog)"}
                          </span>
                        </label>
                        <textarea
                          id="ur-spec"
                          rows={3}
                          readOnly={hasCatalogSelection}
                          value={specification}
                          onChange={(e) => {
                            if (!hasCatalogSelection) setSpecification(e.target.value);
                          }}
                          placeholder={
                            hasCatalogSelection
                              ? "Terisi otomatis dari spesifikasi item katalog..."
                              : "Uraikan spesifikasi kebutuhan barang/jasa..."
                          }
                          className={
                            hasCatalogSelection
                              ? "field-textarea border-border bg-subtle text-xs text-ink-secondary"
                              : "field-textarea text-xs"
                          }
                        />
                      </>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                  <div className="grid grid-cols-12 gap-2.5">
                    <div className="col-span-5">
                      <label htmlFor="ur-vol-num" className="field-label">
                        Volume <span className="text-danger">*</span>
                      </label>
                      <input
                        id="ur-vol-num"
                        type="text"
                        inputMode="numeric"
                        value={volumeAmount}
                        onChange={(e) => setVolumeAmount(e.target.value.replace(/\D/g, ""))}
                        placeholder="Contoh: 10"
                        className="field-control-sm font-mono"
                      />
                    </div>
                    <div className="col-span-7">
                      <label htmlFor="ur-vol-unit" className="field-label">
                        Kuantitas / Satuan <span className="text-danger">*</span>
                      </label>
                      <select
                        id="ur-vol-unit"
                        value={volumeUnit}
                        onChange={(e) => setVolumeUnit(e.target.value)}
                        className="field-control-sm"
                      >
                        {!QUANTITY_UNIT_OPTIONS.includes(volumeUnit) && volumeUnit && (
                          <option value={volumeUnit}>{volumeUnit}</option>
                        )}
                        {QUANTITY_UNIT_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="ur-needed" className="field-label">
                      Tanggal Dibutuhkan <span className="text-danger">*</span>
                    </label>
                    <input
                      id="ur-needed"
                      type="date"
                      value={neededDate}
                      onChange={(e) => setNeededDate(e.target.value)}
                      className="field-control-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="ur-start" className="field-label">
                      Periode Pelaksanaan Mulai <span className="font-normal text-ink-muted">(Opsional, untuk jasa)</span>
                    </label>
                    <input
                      id="ur-start"
                      type="date"
                      value={needStartDate}
                      onChange={(e) => setNeedStartDate(e.target.value)}
                      className="field-control-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="ur-end" className="field-label">
                      Periode Pelaksanaan Selesai <span className="font-normal text-ink-muted">(Opsional, untuk jasa)</span>
                    </label>
                    <input
                      id="ur-end"
                      type="date"
                      value={needEndDate}
                      onChange={(e) => setNeedEndDate(e.target.value)}
                      className="field-control-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="ur-just" className="field-label">
                    Justifikasi Bisnis <span className="text-danger">*</span>{" "}
                    <span className="font-normal text-ink-muted">(min 10 karakter saat Submit)</span>
                  </label>
                  <textarea
                    id="ur-just"
                    rows={3}
                    value={businessJustification}
                    onChange={(e) => setBusinessJustification(e.target.value)}
                    placeholder="Jelaskan urgensi bisnis dan dampak operasional pengadaan ini..."
                    className="field-textarea text-xs"
                  />
                </div>

                {/* Pilih Item dari Repository Katalog (Opsional, FSD Step 7) */}
                <div className="space-y-3 rounded-[4px] border border-border bg-subtle p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink">
                      Pilih Item dari Repository Katalog (Opsional)
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogSearch("");
                        setCatalogKindFilter("ALL");
                        setCatalogCategoryFilter("ALL");
                        setCatalogPickerOpen(true);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-brand bg-brand-subtle px-3 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                    >
                      <Plus size={14} weight="bold" aria-hidden="true" />
                      <span>Item Katalog</span>
                    </button>
                  </div>

                  {prItems.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-border text-ink-secondary">
                            <th className="py-1.5 pr-2">Nama Item</th>
                            <th className="w-24 py-1.5 pr-2">Satuan</th>
                            <th className="w-20 py-1.5 pr-2">Qty</th>
                            <th className="w-36 py-1.5 pr-2">Harga Satuan (Rp)</th>
                            <th className="w-32 py-1.5 text-right">Subtotal</th>
                            <th className="w-8 py-1.5" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {prItems.map((row, idx) => {
                            const isFromCatalog = row.source === "CATALOG";
                            return (
                              <tr key={row.id}>
                                <td className="py-1.5 pr-2">
                                  {isFromCatalog ? (
                                    <div className="rounded-[4px] border border-border bg-panel/70 px-2.5 py-1.5 text-xs">
                                      <span className="font-mono text-[11px] font-semibold text-brand">
                                        {row.itemCode}
                                      </span>{" "}
                                      <span className="font-medium text-ink">{row.itemName}</span>
                                    </div>
                                  ) : (
                                    <input
                                      type="text"
                                      aria-label={`Nama item baris ${idx + 1}`}
                                      value={row.itemName}
                                      onChange={(e) => updatePrItem(idx, { itemName: e.target.value })}
                                      placeholder="Nama barang/jasa"
                                      className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2 text-xs text-ink"
                                    />
                                  )}
                                </td>
                                <td className="py-1.5 pr-2">
                                  {isFromCatalog ? (
                                    <input
                                      type="text"
                                      readOnly
                                      aria-label={`Satuan baris ${idx + 1}`}
                                      value={row.uom}
                                      className="h-8 w-full rounded-[4px] border border-border bg-panel/70 px-2 text-xs text-ink-secondary"
                                    />
                                  ) : (
                                    <input
                                      type="text"
                                      aria-label={`Satuan baris ${idx + 1}`}
                                      value={row.uom}
                                      onChange={(e) => updatePrItem(idx, { uom: e.target.value })}
                                      className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2 text-xs text-ink"
                                    />
                                  )}
                                </td>
                                <td className="py-1.5 pr-2">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    aria-label={`Kuantitas baris ${idx + 1}`}
                                    value={row.quantity ? String(row.quantity) : ""}
                                    onChange={(e) => {
                                      const d = e.target.value.replace(/\D/g, "");
                                      updatePrItem(idx, { quantity: d ? Number(d) : 0 });
                                    }}
                                    className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2 font-mono text-xs text-ink"
                                  />
                                </td>
                                <td className="py-1.5 pr-2">
                                  {isFromCatalog ? (
                                    <input
                                      type="text"
                                      readOnly
                                      aria-label={`Harga satuan baris ${idx + 1}`}
                                      value={formatIDR(row.unitPrice)}
                                      className="h-8 w-full rounded-[4px] border border-border bg-panel/70 px-2 font-mono text-xs text-ink-secondary"
                                    />
                                  ) : (
                                    <NominalInput
                                      aria-label={`Harga satuan baris ${idx + 1}`}
                                      value={row.unitPrice}
                                      onValueChange={(v) =>
                                        updatePrItem(idx, { unitPrice: Number(v || 0) })
                                      }
                                      className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2 font-mono text-xs text-ink"
                                    />
                                  )}
                                </td>
                                <td className="py-1.5 text-right font-mono font-semibold tabular-nums-strict">
                                  {formatIDR(row.subtotal)}
                                </td>
                                <td className="py-1.5 text-right">
                                  <button
                                    type="button"
                                    aria-label={`Hapus baris ${idx + 1}`}
                                    onClick={() => {
                                      setPrItems((prev) => {
                                        const next = prev.filter((_, i) => i !== idx);
                                        const rebuiltSpec = next
                                          .filter((r) => r.specificationNote.trim().length > 0)
                                          .map((r) => `${r.itemName}: ${r.specificationNote.trim()}`)
                                          .join("\n");
                                        setSpecification(rebuiltSpec);
                                        return next;
                                      });
                                    }}
                                    className="rounded-[4px] p-1 text-danger hover:bg-danger-bg"
                                  >
                                    <Trash size={14} />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="flex justify-end border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setWizardStep(2)}
                    className="btn-primary h-9 px-4 text-xs"
                  >
                    Lanjut ke Form PR
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                {/* 4a. Informasi PR (Tabel 4 FSD) */}
                {(() => {
                  const selectedDiv = ccHierarchy.find((c) => c.id === divisionId);
                  const selectedDept = ccHierarchy.find((c) => c.id === departmentId);
                  const deptsUnderDiv = selectedDiv
                    ? ccHierarchy.filter(
                        (c) => c.levelType !== "UNIT" && c.unitName === selectedDiv.unitName,
                      )
                    : [];

                  return (
                    <div className="space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                        4a. Informasi PR
                      </h3>
                      <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-12">
                        {/* Divisi (Wajib - Pop-up) */}
                        <div className="sm:col-span-6">
                          <label htmlFor="pr-divisi" className="field-label">
                            Divisi <span className="text-danger">*</span>
                          </label>
                          <div className="flex gap-2">
                            <input
                              id="pr-divisi"
                              type="text"
                              readOnly
                              value={
                                selectedDiv
                                  ? `${selectedDiv.code} — ${selectedDiv.ownName}`
                                  : ""
                              }
                              placeholder="Pilih Divisi melalui pop-up..."
                              className="field-control-sm flex-1 border-border bg-subtle text-ink"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setPickerSearch("");
                                setDivisionPickerOpen(true);
                              }}
                              className="btn-secondary h-9 shrink-0 px-3 text-xs"
                            >
                              Pilih Divisi
                            </button>
                          </div>
                        </div>

                        {/* Departemen (Wajib - Pop-up mengikuti Divisi) */}
                        <div className="sm:col-span-6">
                          <label htmlFor="pr-departemen" className="field-label">
                            Departemen <span className="text-danger">*</span>
                          </label>
                          <div className="flex gap-2">
                            <input
                              id="pr-departemen"
                              type="text"
                              readOnly
                              value={
                                selectedDept
                                  ? `${selectedDept.code} — ${selectedDept.name}`
                                  : selectedDiv && deptsUnderDiv.length === 0
                                    ? `${selectedDiv.code} — ${selectedDiv.ownName} (Level Divisi)`
                                    : ""
                              }
                              placeholder={
                                selectedDiv
                                  ? "Pilih Departemen melalui pop-up..."
                                  : "Pilih Divisi terlebih dahulu..."
                              }
                              className="field-control-sm flex-1 border-border bg-subtle text-ink"
                            />
                            <button
                              type="button"
                              disabled={!selectedDiv || deptsUnderDiv.length === 0}
                              onClick={() => {
                                setPickerSearch("");
                                setDepartmentPickerOpen(true);
                              }}
                              className="btn-secondary h-9 shrink-0 px-3 text-xs disabled:opacity-50"
                            >
                              Pilih Departemen
                            </button>
                          </div>
                        </div>

                        {/* Tipe PR (CapEx/OpEx) - Otomatis dari Rencana Belanja, bisa diperbaiki sebelum submit */}
                        <div className="sm:col-span-4">
                          <label htmlFor="pr-budget-type" className="field-label">
                            Tipe PR (CapEx/OpEx) <span className="text-danger">*</span>
                          </label>
                          <select
                            id="pr-budget-type"
                            value={prBudgetType}
                            onChange={(e) =>
                              setPrBudgetType(e.target.value as "CAPEX" | "OPEX")
                            }
                            className="field-control-sm font-mono font-semibold"
                          >
                            <option value="CAPEX">CapEx</option>
                            <option value="OPEX">OpEx</option>
                          </select>
                        </div>

                        {/* Judul PR - Otomatis dari Rencana Belanja, bisa diperbaiki */}
                        <div className="sm:col-span-8">
                          <label htmlFor="pr-title" className="field-label">
                            Judul PR <span className="text-danger">*</span>
                          </label>
                          <input
                            id="pr-title"
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="Masukkan judul pengadaan / PR"
                            className="field-control-sm"
                          />
                        </div>

                        {/* Estimasi Nilai PR - > 0 dan tidak melebihi nominal Rencana Belanja */}
                        <div className="sm:col-span-12">
                          <label htmlFor="pr-manual-est" className="field-label">
                            Estimasi Nilai PR (Rp) <span className="text-danger">*</span>{" "}
                            <span className="font-normal text-ink-muted">
                              (Harus lebih dari 0 dan tidak melebihi nominal Rencana Belanja {formatIDR(activePlan.holdAmount)})
                            </span>
                          </label>
                          {computedItemsTotal > 0 ? (
                            <input
                              id="pr-manual-est"
                              type="text"
                              readOnly
                              value={`${formatIDR(computedItemsTotal)} (dari ${prItems.length} item UR)`}
                              className="field-control-sm border-border bg-subtle font-mono font-semibold text-brand"
                            />
                          ) : (
                            <NominalInput
                              id="pr-manual-est"
                              value={manualEstimate}
                              onValueChange={(v) => setManualEstimate(v)}
                              className="field-control-sm font-mono"
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* 4b. Lampiran (Opsional, multi-upload lebih dari satu file) */}
                <div className="space-y-2 border-t border-border pt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    4b. Lampiran
                  </h3>
                  <div>
                    <label htmlFor="file-supp" className="field-label">
                      Lampiran Pendukung (Opsional — boleh lebih dari satu file, maks. {maxUploadMb} MB per file)
                    </label>
                    <input
                      id="file-supp"
                      type="file"
                      multiple
                      accept=".pdf,.xlsx,.csv,.jpg,.jpeg,.png"
                      onChange={(e) => {
                        const picked = Array.from(e.target.files ?? []);
                        if (picked.length > 0) {
                          setSuppFiles((prev) => [...prev, ...picked]);
                        }
                        e.target.value = "";
                      }}
                      className="field-file-box"
                    />
                    {suppFiles.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {suppFiles.map((f, idx) => (
                          <li
                            key={`${f.name}-${idx}`}
                            className="flex items-center justify-between rounded-[4px] border border-border bg-subtle/60 px-2.5 py-1 text-[11px] text-ink"
                          >
                            <span className="truncate">{f.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setSuppFiles((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="ml-2 shrink-0 font-semibold text-danger hover:underline"
                            >
                              Hapus
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {existingAttachments.length > 0 && suppFiles.length === 0 && (
                      <p className="mt-1 font-mono text-[11px] text-success">
                        {existingAttachments.length} lampiran tersimpan (tetap dipakai jika tidak diganti).
                      </p>
                    )}
                  </div>
                </div>

                {/* Real-Time Budget Hold Comparison (pola Ramp) */}
                <BudgetUtilizationMeter
                  label={`Perbandingan Estimasi PR terhadap Budget Hold (${activePlan.code})`}
                  limitAmount={activePlan.holdAmount}
                  incomingAmount={effectiveEstimate}
                  incomingLabel="Total Estimasi PR"
                  limitLabel="Budget Hold"
                />
                {exceedsHold && (
                  <p className="rounded-[6px] border border-danger/50 bg-danger-bg px-3.5 py-2.5 text-xs font-semibold text-danger">
                    PERINGATAN / HARD BLOCK: Estimasi PR melebihi Budget Hold. Simpan Draft masih diizinkan dengan peringatan, namun tombol Submit diblokir.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setWizardStep(1)}
                    className="h-9 rounded-[6px] border border-border-strong bg-panel px-3.5 text-xs font-semibold text-ink hover:bg-subtle"
                  >
                    Kembali ke UR
                  </button>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSavePr("draft")}
                      className="btn-secondary h-9 px-4 text-xs disabled:opacity-50"
                    >
                      Simpan Draft
                    </button>
                    <button
                      type="button"
                      disabled={submitting || exceedsHold}
                      onClick={() => void handleSavePr("submit")}
                      className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                    >
                      <FileArrowUp size={15} weight="bold" aria-hidden="true" />
                      Submit UR &amp; PR ke Approval Internal
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* POP-UP PILIH ITEM KATALOG (Search & Filter) */}
      {catalogPickerOpen && (() => {
        const catOptions = Array.from(
          new Set(catalogItems.map((c) => c.category).filter((v): v is string => Boolean(v))),
        ).sort();
        const qNorm = catalogSearch.trim().toLowerCase();
        const filteredCatalog = catalogItems.filter((c) => {
          const matchQ =
            !qNorm ||
            c.itemCode.toLowerCase().includes(qNorm) ||
            c.name.toLowerCase().includes(qNorm) ||
            c.specification.toLowerCase().includes(qNorm);
          const matchKind = catalogKindFilter === "ALL" || c.itemKind === catalogKindFilter;
          const matchCat = catalogCategoryFilter === "ALL" || c.category === catalogCategoryFilter;
          return matchQ && matchKind && matchCat;
        });

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pr-catalog-picker-title"
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          >
            <div className="max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-[8px] border border-border bg-panel shadow-xl flex flex-col">
              <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div>
                  <h2 id="pr-catalog-picker-title" className="text-base font-semibold text-ink">
                    Pilih Item dari Repository Katalog
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Hanya menampilkan item Katalog berstatus Aktif. Nama, satuan, dan harga ditarik otomatis; hanya Qty yang dapat diubah.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Tutup pop-up pilih item katalog"
                  onClick={() => setCatalogPickerOpen(false)}
                  className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 border-b border-border bg-subtle/40 px-5 py-3 sm:grid-cols-12">
                <div className="relative sm:col-span-6">
                  <MagnifyingGlass
                    size={15}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Cari kode, nama item, atau spesifikasi..."
                    className="field-control-sm pl-9"
                  />
                </div>
                <div className="sm:col-span-3">
                  <select
                    aria-label="Filter jenis item katalog"
                    value={catalogKindFilter}
                    onChange={(e) => setCatalogKindFilter(e.target.value)}
                    className="field-control-sm"
                  >
                    <option value="ALL">Semua Jenis</option>
                    <option value="GOODS">Barang</option>
                    <option value="SERVICE">Jasa</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <select
                    aria-label="Filter kategori item katalog"
                    value={catalogCategoryFilter}
                    onChange={(e) => setCatalogCategoryFilter(e.target.value)}
                    className="field-control-sm"
                  >
                    <option value="ALL">Semua Kategori</option>
                    {catOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="overflow-y-auto p-4">
                {filteredCatalog.length === 0 ? (
                  <p className="py-10 text-center text-xs text-ink-secondary">
                    {catalogItems.length === 0
                      ? "Belum ada item aktif di Repository Katalog. Tambahkan item melalui menu Repository Katalog terlebih dahulu."
                      : "Tidak ada item katalog yang cocok dengan pencarian/filter."}
                  </p>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                        <th className="px-3 py-2">Kode &amp; Nama Item</th>
                        <th className="px-3 py-2">Jenis / Kategori</th>
                        <th className="px-3 py-2 text-right">Harga Satuan</th>
                        <th className="px-3 py-2 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredCatalog.map((cat) => (
                        <tr key={cat.id} className="hover:bg-subtle/50">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[11px] font-semibold text-brand">
                              {cat.itemCode}
                            </p>
                            <p className="font-medium text-ink">{cat.name}</p>
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-ink-muted">
                              {cat.specification}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-ink-secondary whitespace-nowrap">
                            <div>{cat.itemKind === "SERVICE" ? "Jasa" : "Barang"}</div>
                            <div className="text-[11px] text-ink-muted">{cat.category ?? "-"}</div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                            {formatIDR(cat.currentUnitPrice)}
                            <span className="font-sans font-normal text-ink-muted">/{cat.uom}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                addCatalogItemToPr(cat);
                                setCatalogPickerOpen(false);
                              }}
                              className="inline-flex h-7 items-center rounded-[4px] bg-brand px-3 text-xs font-semibold text-brand-fg hover:bg-brand-hover"
                            >
                              Pilih
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="flex justify-end border-t border-border px-5 py-3">
                <button
                  type="button"
                  onClick={() => setCatalogPickerOpen(false)}
                  className="h-8 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-medium text-ink hover:bg-subtle"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* POP-UP PILIH DIVISI (Tabel 4a FSD) */}
      {divisionPickerOpen && (() => {
        const q = pickerSearch.trim().toLowerCase();
        const divisions = ccHierarchy.filter(
          (c) =>
            c.levelType === "UNIT" &&
            (!q ||
              c.code.toLowerCase().includes(q) ||
              c.ownName.toLowerCase().includes(q)),
        );
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Divisi"
            className="calpadia-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          >
            <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-[8px] border border-border bg-panel shadow-xl">
              <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Pilih Divisi (Unit)</h2>
                  <p className="text-[11px] text-ink-secondary">
                    Pilih Divisi untuk PR ini. Daftar Departemen akan otomatis mengikuti Divisi terpilih.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDivisionPickerOpen(false)}
                  aria-label="Tutup pop-up pilih divisi"
                  className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="border-b border-border px-5 py-2.5">
                <input
                  type="search"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Cari kode atau nama Divisi..."
                  className="field-control-sm"
                />
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-border">
                {divisions.length === 0 ? (
                  <p className="p-6 text-center text-xs text-ink-secondary">
                    Tidak ada Divisi aktif yang cocok.
                  </p>
                ) : (
                  divisions.map((div) => (
                    <button
                      key={div.id}
                      type="button"
                      onClick={() => {
                        setDivisionId(div.id);
                        // Reset departemen jika tidak berada di bawah divisi baru
                        const currentDept = ccHierarchy.find((c) => c.id === departmentId);
                        if (!currentDept || currentDept.unitName !== div.unitName) {
                          setDepartmentId("");
                        }
                        setDivisionPickerOpen(false);
                      }}
                      className={`flex w-full items-center justify-between px-5 py-3 text-left text-xs transition-colors hover:bg-subtle ${
                        divisionId === div.id ? "bg-brand-subtle/60" : ""
                      }`}
                    >
                      <div>
                        <span className="font-mono font-semibold text-brand">{div.code}</span>{" "}
                        <span className="font-medium text-ink">{div.ownName}</span>
                      </div>
                      <span className="text-[11px] font-semibold text-brand">Pilih</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* POP-UP PILIH DEPARTEMEN MENGIKUTI DIVISI (Tabel 4a FSD) */}
      {departmentPickerOpen && (() => {
        const selectedDiv = ccHierarchy.find((c) => c.id === divisionId);
        const q = pickerSearch.trim().toLowerCase();
        const departments = selectedDiv
          ? ccHierarchy.filter(
              (c) =>
                c.levelType !== "UNIT" &&
                c.unitName === selectedDiv.unitName &&
                (!q ||
                  c.code.toLowerCase().includes(q) ||
                  c.name.toLowerCase().includes(q)),
            )
          : [];
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Departemen"
            className="calpadia-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          >
            <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-[8px] border border-border bg-panel shadow-xl">
              <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    Pilih Departemen ({selectedDiv?.ownName ?? "-"})
                  </h2>
                  <p className="text-[11px] text-ink-secondary">
                    Menampilkan Sub-unit &amp; Sub sub-unit yang berada di bawah Divisi terpilih.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDepartmentPickerOpen(false)}
                  aria-label="Tutup pop-up pilih departemen"
                  className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="border-b border-border px-5 py-2.5">
                <input
                  type="search"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Cari kode atau nama Departemen..."
                  className="field-control-sm"
                />
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-border">
                {departments.length === 0 ? (
                  <p className="p-6 text-center text-xs text-ink-secondary">
                    Tidak ada Departemen / Sub-unit aktif di bawah Divisi ini.
                  </p>
                ) : (
                  departments.map((dept) => (
                    <button
                      key={dept.id}
                      type="button"
                      onClick={() => {
                        setDepartmentId(dept.id);
                        setDepartmentPickerOpen(false);
                      }}
                      className={`flex w-full items-center justify-between px-5 py-3 text-left text-xs transition-colors hover:bg-subtle ${
                        departmentId === dept.id ? "bg-brand-subtle/60" : ""
                      }`}
                    >
                      <div>
                        <span className="font-mono font-semibold text-brand">{dept.code}</span>{" "}
                        <span className="font-medium text-ink">{dept.name}</span>
                      </div>
                      <span className="text-[11px] font-semibold text-brand">Pilih</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
