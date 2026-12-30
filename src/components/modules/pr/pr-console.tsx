"use client";

import Link from "next/link";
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
  budgetName?: string;
  budgetType: "CAPEX" | "OPEX";
  estimatedAmount: number;
  remainingBudget: number;
  plannedQuarter: string;
  plannedYear: number;
  costCenterCode: string;
  costCenterName: string;
  defaultOrgUnitId: string;
  defaultDivisionId?: string;
  defaultDivisionLabel?: string;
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

interface UrItemDraft {
  key: string;
  source: "CATALOG" | "NON_CATALOG";
  catalogItemId: string | null;
  itemCode: string;
  itemName: string;
  specification: string;
  quantityText: string;
  uom: string;
  unitPrice: number;
  unitPriceText: string;
  catalogUnitPrice: number;
}

function makeUrDraftItem(source: "CATALOG" | "NON_CATALOG" = "NON_CATALOG"): UrItemDraft {
  return {
    key: `ur-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    source,
    catalogItemId: null,
    itemCode: source === "CATALOG" ? "" : "NON-CAT",
    itemName: "",
    specification: "",
    quantityText: "",
    uom: "Unit",
    unitPrice: 0,
    unitPriceText: "",
    catalogUnitPrice: 0,
  };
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
  budgetName?: string;
  budgetModalAmount?: number;
  budgetHoldAmount: number;
  plannedAdhocAmount?: number;
  prRegularHoldAmount?: number;
  prAdhocHoldAmount?: number;
  remainingBudget: number;
  realTimeAdhocRemaining?: number;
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
  deliveryLocation?: string;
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
    itemSource?: "CATALOG" | "NON_CATALOG";
    itemName?: string;
    specification: string;
    volumeDescription: string;
    neededDate?: string;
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
  const [currentUserFullName, setCurrentUserFullName] = useState("");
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
    budgetName: string;
    holdAmount: number;
    remainingBudget: number;
    budgetType: string;
    costCenterLabel: string;
    divisionLabel: string;
  } | null>(null);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [existingAttachments, setExistingAttachments] = useState<PrAttachmentRow[]>([]);
  const [revisionBanner, setRevisionBanner] = useState<string | null>(null);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [wizardFieldErrors, setWizardFieldErrors] = useState<Record<string, string>>({});
  const [floatingError, setFloatingError] = useState<string | null>(null);

  // Form fields UR & PR
  const [orgUnitId, setOrgUnitId] = useState("");
  const [title, setTitle] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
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
  const [expectedEndDate, setExpectedEndDate] = useState("");
  const [businessJustification, setBusinessJustification] = useState("");
  const [urItems, setUrItems] = useState<UrItemDraft[]>(() => [makeUrDraftItem("NON_CATALOG")]);
  const [catalogPickerTargetIdx, setCatalogPickerTargetIdx] = useState<number | null>(null);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogKindFilter, setCatalogKindFilter] = useState("ALL");
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState("ALL");
  const [manualEstimate, setManualEstimate] = useState("");
  const [suppFiles, setSuppFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Review Tim E-Proc (SCR-22)
  const [eprocUrOk, setEprocUrOk] = useState(true);
  const [eprocBudgetOk, setEprocBudgetOk] = useState(true);
  const [eprocMethod, setEprocMethod] = useState<"OPEN" | "CLOSED">("OPEN");
  const [eprocNotes, setEprocNotes] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const canCreatePr = userRoles.includes("REQUESTOR") || userRoles.includes("SUPER_ADMIN");
  const canEprocReview = userRoles.includes("EPROC_TEAM") || userRoles.includes("SUPER_ADMIN");
  const canViewHps =
    userRoles.includes("SUPER_ADMIN") ||
    userRoles.includes("EPROC_TEAM") ||
    userRoles.includes("HPS_QS") ||
    userRoles.includes("APPROVER");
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
        currentUserFullName?: string;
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
      setCurrentUserFullName(json.currentUserFullName ?? "");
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
        if (showSubmitConfirm) {
          setShowSubmitConfirm(false);
          return;
        }
        if (catalogPickerTargetIdx !== null) {
          setCatalogPickerTargetIdx(null);
          return;
        }
        setShowPlanPicker(false);
        setWizardOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [catalogPickerTargetIdx, showSubmitConfirm]);

  useEffect(() => {
    if (!floatingError) return;
    const timer = window.setTimeout(() => setFloatingError(null), 6000);
    return () => window.clearTimeout(timer);
  }, [floatingError]);

  const reportWizardFieldError = (
    message: string,
    fieldKey?: string,
    elementId?: string,
  ) => {
    setWizardError(message);
    setFloatingError(message);
    setWizardFieldErrors(fieldKey ? { [fieldKey]: message } : {});
    if (elementId) {
      window.setTimeout(() => {
        const el = document.getElementById(elementId);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          if ("focus" in el && typeof (el as HTMLElement).focus === "function") {
            (el as HTMLElement).focus();
          }
        }
      }, 30);
    }
  };

  const clearWizardFieldError = (fieldKey: string) => {
    setWizardFieldErrors((prev) => {
      if (!(fieldKey in prev)) return prev;
      const next = { ...prev };
      delete next[fieldKey];
      return next;
    });
  };

  const startNewPrFromPlan = (plan: EligiblePlan) => {
    setShowPlanPicker(false);
    setShowSubmitConfirm(false);
    setEditingPrId(null);
    const resolvedDiv =
      plan.defaultDivisionLabel || `${plan.costCenterCode} — ${plan.costCenterName}`;
    setActivePlan({
      id: plan.id,
      code: plan.planCode,
      title: plan.title,
      budgetName: plan.budgetName || plan.title,
      holdAmount: plan.estimatedAmount,
      remainingBudget: plan.remainingBudget ?? 0,
      budgetType: plan.budgetType,
      costCenterLabel: `${plan.costCenterCode} - ${plan.costCenterName}`,
      divisionLabel: resolvedDiv,
    });
    setOrgUnitId(currentUserOrgUnit?.id || plan.defaultOrgUnitId || orgUnits[0]?.id || "");
    setTitle(plan.title);
    setDeliveryLocation("");
    const today = new Date().toISOString().slice(0, 10);
    setNeededDate(today);
    setExpectedEndDate("");
    setBusinessJustification("");
    setUrItems([makeUrDraftItem("NON_CATALOG")]);
    setCatalogPickerTargetIdx(null);
    setManualEstimate(String(plan.estimatedAmount));
    setExistingAttachments([]);
    setSuppFiles([]);
    setRevisionBanner(null);
    setWizardError(null);
    setWizardFieldErrors({});
    setFloatingError(null);
    setWizardStep(1);
    setWizardOpen(true);
  };

  const openEditPr = (pr: PrRow) => {
    setShowSubmitConfirm(false);
    setEditingPrId(pr.id);
    const resolvedDiv =
      pr.costCenterCode && pr.costCenterName && pr.costCenterName !== "-"
        ? `${pr.costCenterCode} — ${pr.costCenterName}`
        : (pr.divisionName || `${pr.costCenterCode} — ${pr.costCenterName}`);
    setActivePlan({
      id: pr.budgetPlanId,
      code: pr.budgetPlanCode,
      title: pr.budgetPlanTitle,
      budgetName: pr.budgetName || pr.budgetPlanTitle,
      holdAmount: pr.budgetModalAmount ?? pr.budgetHoldAmount,
      remainingBudget: pr.remainingBudget ?? 0,
      budgetType: pr.budgetType,
      costCenterLabel: `${pr.costCenterCode} - ${pr.costCenterName}`,
      divisionLabel: resolvedDiv,
    });
    setOrgUnitId(pr.orgUnitId);
    setTitle(pr.title);
    setDeliveryLocation(pr.deliveryLocation ?? "");
    setNeededDate(
      pr.userRequirement.needStartDate || pr.userRequirement.neededDate || "",
    );
    setExpectedEndDate(pr.userRequirement.needEndDate || "");
    setBusinessJustification(pr.userRequirement.businessJustification);
    if (pr.items.length > 0) {
      setUrItems(
        pr.items.map((it) => ({
          key: it.id || `ur-${Math.random().toString(36).slice(2, 8)}`,
          source: it.source,
          catalogItemId: it.catalogItemId,
          itemCode: it.itemCode,
          itemName: it.itemName,
          specification: it.specificationNote || pr.userRequirement.specification || "",
          quantityText: it.quantity > 0 ? String(it.quantity) : "",
          uom: it.uom || "Unit",
          unitPrice: it.unitPrice,
          unitPriceText: it.unitPrice > 0 ? String(it.unitPrice) : "",
          catalogUnitPrice: it.source === "CATALOG" ? it.unitPrice : 0,
        })),
      );
    } else {
      const parsedVol = parseVolumeText(pr.userRequirement.volumeDescription);
      setUrItems([
        {
          key: `ur-init-${Date.now()}`,
          source: pr.userRequirement.itemSource ?? "NON_CATALOG",
          catalogItemId: null,
          itemCode: "NON-CAT",
          itemName: pr.userRequirement.itemName ?? "",
          specification: pr.userRequirement.specification ?? "",
          quantityText: parsedVol.amount,
          uom: parsedVol.unit,
          unitPrice: 0,
          unitPriceText: "",
          catalogUnitPrice: 0,
        },
      ]);
    }
    setCatalogPickerTargetIdx(null);
    setManualEstimate(String(pr.estimatedAmount));
    setExistingAttachments(pr.attachments);
    setSuppFiles([]);
    setRevisionBanner(
      pr.status === "NEED_REVISION" && pr.lastRevisionNote
        ? `Catatan Revisi (${pr.lastRevisionByName ?? "Reviewer"}): ${pr.lastRevisionNote}`
        : null,
    );
    setWizardError(null);
    setWizardFieldErrors({});
    setFloatingError(null);
    setWizardStep(1);
    setWizardOpen(true);
  };

  const updateUrItem = (idx: number, patch: Partial<UrItemDraft>) => {
    setUrItems((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    );
  };

  const handleUrItemSourceChange = (idx: number, nextSource: "CATALOG" | "NON_CATALOG") => {
    setUrItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx || row.source === nextSource) return row;
        if (nextSource === "NON_CATALOG") {
          const wasCatalog = row.source === "CATALOG" && Boolean(row.catalogItemId);
          return {
            ...row,
            source: "NON_CATALOG",
            catalogItemId: null,
            itemCode: "NON-CAT",
            unitPrice: 0,
            unitPriceText: "",
            catalogUnitPrice: 0,
            itemName: wasCatalog ? "" : row.itemName,
            specification: wasCatalog ? "" : row.specification,
          };
        }
        return {
          ...row,
          source: "CATALOG",
          catalogItemId: null,
          itemCode: "",
          itemName: "",
          specification: "",
          unitPrice: 0,
          unitPriceText: "",
          catalogUnitPrice: 0,
        };
      }),
    );
  };

  const selectCatalogItemForUrRow = (idx: number, cat: CatalogPickItem) => {
    setUrItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const qtyNum = Math.max(1, Number(row.quantityText) || 1);
        return {
          ...row,
          source: "CATALOG",
          catalogItemId: cat.id,
          itemCode: cat.itemCode,
          itemName: cat.name,
          specification: cat.specification,
          quantityText: String(qtyNum),
          uom: cat.uom || "Unit",
          unitPrice: cat.currentUnitPrice,
          unitPriceText: cat.currentUnitPrice > 0 ? String(cat.currentUnitPrice) : "",
          catalogUnitPrice: cat.currentUnitPrice,
        };
      }),
    );
  };

  const totalItemsSubtotal = urItems.reduce((sum, it) => {
    const qty = Math.max(0, Number(it.quantityText) || 0);
    const price = Math.max(0, Number(it.unitPriceText) || 0);
    return sum + Math.round(qty * price);
  }, 0);
  const catalogItemsTotal = urItems.reduce((sum, it) => {
    if (it.source !== "CATALOG" || !it.catalogItemId) return sum;
    const qty = Math.max(0, Number(it.quantityText) || 0);
    const price = Math.max(0, Number(it.unitPriceText) || 0);
    return sum + Math.round(qty * price);
  }, 0);
  const allItemsAreCatalog =
    urItems.length > 0 && urItems.every((it) => it.source === "CATALOG");
  const effectiveEstimate = totalItemsSubtotal;
  const exceedsHold = activePlan ? effectiveEstimate > activePlan.holdAmount : false;

  const urValidationError: string | null = (() => {
    if (businessJustification.trim().length < 10) {
      return "Latar Belakang / Justifikasi Bisnis wajib diisi minimal 10 karakter.";
    }
    if (!neededDate.trim()) {
      return "Tanggal Ekspektasi Pengadaan Dimulai wajib diisi.";
    }
    if (!expectedEndDate.trim()) {
      return "Tanggal Ekspektasi Penunjukan Pemenang Selesai wajib diisi.";
    }
    if (expectedEndDate.trim() < neededDate.trim()) {
      return "Tanggal Ekspektasi Penunjukan Pemenang Selesai tidak boleh sebelum Tanggal Ekspektasi Pengadaan Dimulai.";
    }
    if (urItems.length === 0) {
      return "Minimal 1 item kebutuhan wajib diisi.";
    }
    for (let i = 0; i < urItems.length; i++) {
      const it = urItems[i];
      const prefix = urItems.length > 1 ? `Item #${i + 1}: ` : "";
      if (it.source === "CATALOG" && !it.catalogItemId) {
        return `${prefix}Item Katalog wajib dipilih dari Repository Katalog.`;
      }
      if (it.itemName.trim().length < 2) {
        return `${prefix}Nama Barang / Jasa wajib diisi (minimal 2 karakter).`;
      }
      if (it.specification.trim().length < 3) {
        return `${prefix}Spesifikasi wajib diisi minimal 3 karakter.`;
      }
      const qtyNum = Number(it.quantityText);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        return `${prefix}Quantity wajib diisi dan harus lebih dari 0.`;
      }
      if (!it.uom.trim()) {
        return `${prefix}Satuan wajib dipilih.`;
      }
    }
    return null;
  })();
  const isUrComplete = urValidationError === null;

  const handleProceedToPr = () => {
    if (!isUrComplete) {
      reportWizardFieldError(urValidationError ?? "Lengkapi seluruh field wajib UR terlebih dahulu.");
      return;
    }
    setWizardError(null);
    setWizardFieldErrors({});
    setFloatingError(null);
    setWizardStep(2);
  };

  const handleRequestSubmitConfirm = () => {
    if (!activePlan) return;
    if (!isUrComplete) {
      setWizardStep(1);
      reportWizardFieldError(urValidationError ?? "Lengkapi seluruh field wajib UR terlebih dahulu.");
      return;
    }
    if (title.trim().length < 3) {
      reportWizardFieldError(
        "Judul PR wajib diisi minimal 3 karakter.",
        "title",
        "pr-title",
      );
      return;
    }
    if (deliveryLocation.trim().length < 3) {
      reportWizardFieldError(
        "Lokasi Pengiriman / Pelaksanaan wajib diisi minimal 3 karakter.",
        "deliveryLocation",
        "pr-location",
      );
      return;
    }
    for (let i = 0; i < urItems.length; i++) {
      const price = Number(urItems[i].unitPriceText);
      if (!Number.isFinite(price) || price <= 0) {
        reportWizardFieldError(
          `${urItems.length > 1 ? `Item #${i + 1}: ` : ""}Estimasi Harga Satuan wajib diisi dan lebih dari Rp 0.`,
          `itemPrice-${i}`,
          `pr-item-price-${i}`,
        );
        return;
      }
    }
    if (effectiveEstimate <= 0) {
      reportWizardFieldError(
        "Total Estimasi Nilai PR harus lebih besar dari Rp 0.",
        "itemPrice-0",
        "pr-item-price-0",
      );
      return;
    }
    if (exceedsHold) {
      reportWizardFieldError(
        `HARD BLOCK ANGGARAN: Estimasi PR (${formatIDR(effectiveEstimate)}) melebihi Budget Hold (${formatIDR(activePlan.holdAmount)}).`,
        "estimate",
        "pr-manual-est",
      );
      return;
    }
    setWizardError(null);
    setWizardFieldErrors({});
    setFloatingError(null);
    setShowSubmitConfirm(true);
  };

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
      fd.set("budgetType", activePlan.budgetType);
      fd.set("title", title);
      fd.set("deliveryLocation", deliveryLocation);
      fd.set("neededDate", neededDate);
      fd.set("needStartDate", neededDate);
      fd.set("needEndDate", expectedEndDate);
      fd.set("businessJustification", businessJustification);

      const itemsPayload: PrItemRow[] = urItems.map((it) => {
        const qty = Math.max(0, Number(it.quantityText) || 0);
        const isCat = it.source === "CATALOG";
        const price = Math.max(0, Number(it.unitPriceText) || 0);
        return {
          id: it.key,
          source: it.source,
          catalogItemId: isCat ? it.catalogItemId : null,
          itemCode: isCat ? it.itemCode || "CAT" : "NON-CAT",
          itemName: it.itemName.trim(),
          uom: it.uom || "Unit",
          quantity: qty,
          unitPrice: price,
          subtotal: Math.round(qty * price),
          specificationNote: it.specification.trim(),
        };
      });

      const firstItem = itemsPayload[0];
      fd.set("itemSource", allItemsAreCatalog ? "CATALOG" : "NON_CATALOG");
      fd.set("itemName", firstItem?.itemName ?? "");
      fd.set("specification", firstItem?.specificationNote ?? "");
      fd.set(
        "volumeDescription",
        firstItem && firstItem.quantity > 0 ? `${firstItem.quantity} ${firstItem.uom}` : "",
      );
      fd.set("itemsJson", JSON.stringify(itemsPayload));
      fd.set("estimatedAmount", String(effectiveEstimate || Math.round(Number(manualEstimate) || 0)));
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
        setShowSubmitConfirm(false);
        const errMsg = json.error ?? "Gagal memproses PR.";
        setWizardError(errMsg);
        setFloatingError(errMsg);
        return;
      }
      setNotice({
        type: json.budgetWarning ? "warn" : "ok",
        text: json.budgetWarning ?? json.message ?? "PR berhasil diproses.",
      });
      setShowSubmitConfirm(false);
      setFloatingError(null);
      setWizardFieldErrors({});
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
                            {pr.procurementMethod === "OPEN" ? "Pengadaan Terbuka" : "Pengadaan Tertutup"}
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
                          {pr.status === "APPROVED"
                            ? !canViewHps
                              ? "Disetujui"
                              : pr.procurementMethod === "OPEN"
                                ? "Disetujui (Seleksi Vendor)"
                                : "Disetujui (Siap HPS)"
                            : badge.label}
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
                  Pemohon: {selectedPr.createdByName} | Divisi: {selectedPr.divisionName ?? selectedPr.orgUnitLabel} | Cost Center: {selectedPr.costCenterCode}
                </p>
                {selectedPr.deliveryLocation && (
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Lokasi Pengiriman / Pelaksanaan:{" "}
                    <span className="font-medium text-ink">{selectedPr.deliveryLocation}</span>
                  </p>
                )}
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
                <p className="font-semibold text-ink">Barang / Jasa &amp; Spesifikasi (UR)</p>
                {selectedPr.userRequirement.itemName && (
                  <p className="mt-1 text-ink">
                    <span className="font-medium">{selectedPr.userRequirement.itemName}</span>{" "}
                    <span className="rounded-[4px] bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-brand border border-border">
                      {selectedPr.userRequirement.itemSource === "CATALOG" ? "Katalog" : "Non-Katalog"}
                    </span>
                  </p>
                )}
                <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                  {selectedPr.userRequirement.specification || "-"}
                </p>
              </div>
              <div className="rounded-[4px] border border-border bg-subtle p-3">
                <p className="font-semibold text-ink">Latar Belakang &amp; Jadwal</p>
                {selectedPr.budgetName && (
                  <p className="mt-1 text-ink-secondary">
                    Nama Anggaran: <strong className="text-ink">{selectedPr.budgetName}</strong>
                  </p>
                )}
                <p className="mt-0.5 text-ink-secondary">
                  Quantity: {selectedPr.userRequirement.volumeDescription || "-"}
                </p>
                <p className="font-mono text-[11px] text-ink-muted">
                  Ekspektasi Pengadaan Dimulai:{" "}
                  {selectedPr.userRequirement.needStartDate || selectedPr.userRequirement.neededDate || "-"}
                </p>
                <p className="font-mono text-[11px] text-ink-muted">
                  Ekspektasi Penunjukan Pemenang Selesai:{" "}
                  {selectedPr.userRequirement.needEndDate || "-"}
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
                      checked={eprocBudgetOk}
                      onChange={(e) => setEprocBudgetOk(e.target.checked)}
                    />
                    Estimasi sesuai Budget Hold ({formatIDR(selectedPr.budgetHoldAmount)})
                  </label>
                </fieldset>

                <fieldset className="space-y-2 text-xs">
                  <legend className="font-semibold text-ink">Metode Pengadaan (Wajib jika Sesuai)</legend>
                  <div className="space-y-2">
                    {(
                      [
                        {
                          value: "OPEN",
                          label: "Pengadaan Terbuka",
                          desc: "Seleksi vendor terlebih dahulu di Modul Pengadaan sebelum penyusunan HPS.",
                        },
                        {
                          value: "CLOSED",
                          label: "Pengadaan Tertutup",
                          desc: "Langsung masuk ke tahap Penyusunan HPS setelah PR disetujui.",
                        },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.value}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-[6px] border px-3 py-2.5 text-ink transition-colors ${
                          eprocMethod === opt.value
                            ? "border-brand bg-brand-subtle/60"
                            : "border-border bg-panel hover:bg-subtle/60"
                        }`}
                      >
                        <input
                          type="radio"
                          name="eproc-method"
                          value={opt.value}
                          checked={eprocMethod === opt.value}
                          onChange={() => setEprocMethod(opt.value)}
                          className="mt-0.5 accent-brand"
                        />
                        <div>
                          <p className="font-semibold text-ink">{opt.label}</p>
                          <p className="mt-0.5 text-[11px] text-ink-secondary">{opt.desc}</p>
                        </div>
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
                    <dd className="font-semibold text-ink">
                      {selectedPr.status === "APPROVED"
                        ? !canViewHps
                          ? "Disetujui"
                          : selectedPr.procurementMethod === "OPEN"
                            ? "Disetujui (Seleksi Vendor)"
                            : "Disetujui (Siap HPS)"
                        : STATUS_LABEL[selectedPr.status].label}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Estimasi PR</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums-strict">
                      {formatIDR(selectedPr.estimatedAmount)}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Sisa Anggaran (Real-Time)</dt>
                    <dd className="font-mono font-semibold text-success tabular-nums-strict">
                      {formatIDR(
                        selectedPr.status === "DRAFT"
                          ? Math.max(0, selectedPr.remainingBudget - selectedPr.estimatedAmount)
                          : selectedPr.remainingBudget,
                      )}
                    </dd>
                  </div>
                  {(selectedPr.realTimeAdhocRemaining !== undefined ||
                    (selectedPr.prAdhocHoldAmount ?? 0) > 0) && (
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-secondary">Sisa Ad-hoc (Real-Time)</dt>
                      <dd className="font-mono font-semibold text-warning tabular-nums-strict">
                        {formatIDR(selectedPr.realTimeAdhocRemaining ?? 0)}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Approval Internal</dt>
                    <dd className="text-ink">{selectedPr.internalApprovedByName ?? "Menunggu"}</dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-ink-secondary">Review Tim E-Proc</dt>
                    <dd className="text-ink">
                      {selectedPr.eprocReviewedByName
                        ? `${selectedPr.eprocReviewedByName} (${
                            selectedPr.procurementMethod === "OPEN"
                              ? "Pengadaan Terbuka"
                              : selectedPr.procurementMethod === "CLOSED"
                                ? "Pengadaan Tertutup"
                                : selectedPr.procurementMethod ?? "-"
                          })`
                        : "Menunggu"}
                    </dd>
                  </div>
                  {canViewHps && selectedPr.procurementMethod !== "OPEN" && (
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-secondary">Status HPS</dt>
                      <dd className="font-mono text-ink">
                        {selectedPr.linkedHpsNumber ?? selectedPr.linkedHpsStatus ?? "Belum Ditugaskan"}
                      </dd>
                    </div>
                  )}
                </dl>
                {selectedPr.status === "APPROVED" && selectedPr.procurementMethod === "OPEN" && (
                  <div className="rounded-[6px] border border-brand/30 bg-brand-subtle/40 p-3 space-y-2">
                    <p className="text-[11px] text-ink-secondary">
                      Metode <strong className="text-ink">Pengadaan Terbuka</strong>: lanjutkan ke proses Seleksi Vendor di Modul Pengadaan terlebih dahulu.
                    </p>
                    <Link
                      href="/procurement"
                      className="btn-primary h-9 w-full px-3 text-xs"
                    >
                      Lanjut ke Seleksi Vendor (Modul Pengadaan)
                    </Link>
                  </div>
                )}
                {selectedPr.status === "APPROVED" &&
                  selectedPr.procurementMethod === "CLOSED" &&
                  canViewHps && (
                    <div className="rounded-[6px] border border-success/30 bg-success-bg/50 p-3 space-y-2">
                      <p className="text-[11px] text-ink-secondary">
                        Metode <strong className="text-ink">Pengadaan Tertutup</strong>: PR langsung siap masuk ke tahap Penyusunan HPS.
                      </p>
                      <Link
                        href="/hps"
                        className="btn-success h-9 w-full px-3 text-xs"
                      >
                        Lanjut ke Penyusunan HPS
                      </Link>
                    </div>
                  )}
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
                  {editingPrId ? "Edit / Revisi Paket UR & PR" : "Penyusunan UR & PR"}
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

            {/* Step Tabs (Read-only sampai seluruh field wajib UR lengkap) + Nama Requestor di paling kanan */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="tab-strip">
                <button
                  type="button"
                  data-active={wizardStep === 1}
                  disabled={!isUrComplete}
                  aria-disabled={!isUrComplete}
                  title={
                    !isUrComplete
                      ? "Lengkapi seluruh field wajib UR terlebih dahulu"
                      : undefined
                  }
                  onClick={() => {
                    if (isUrComplete) setWizardStep(1);
                  }}
                  className="tab-btn disabled:cursor-not-allowed"
                >
                  1. User Requirement (UR)
                </button>
                <button
                  type="button"
                  data-active={wizardStep === 2}
                  disabled={!isUrComplete}
                  aria-disabled={!isUrComplete}
                  title={
                    !isUrComplete
                      ? `Lengkapi UR terlebih dahulu: ${urValidationError}`
                      : undefined
                  }
                  onClick={handleProceedToPr}
                  className="tab-btn disabled:cursor-not-allowed disabled:opacity-50"
                >
                  2. Form PR
                </button>
              </div>

              <div className="ml-auto text-right text-xs">
                <span className="text-ink-muted">Nama Requestor: </span>
                <span className="font-semibold text-ink">
                  {currentUserFullName || "-"}
                </span>
              </div>
            </div>

            {wizardStep === 1 ? (
              <div className="mt-5 space-y-4">
                {/* 1. Latar Belakang / Justifikasi Bisnis (Mandatory) */}
                <div>
                  <label htmlFor="ur-just" className="field-label">
                    Latar Belakang / Justifikasi Bisnis <span className="text-danger">*</span>{" "}
                    <span className="font-normal text-ink-muted">(min. 10 karakter saat Submit)</span>
                  </label>
                  <textarea
                    id="ur-just"
                    rows={3}
                    value={businessJustification}
                    onChange={(e) => setBusinessJustification(e.target.value)}
                    placeholder="Jelaskan latar belakang, urgensi bisnis, dan dampak operasional pengadaan ini..."
                    className="field-textarea text-xs"
                  />
                </div>

                {/* 2. Jadwal Ekspektasi Pengadaan (Mandatory) */}
                <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="ur-start-date" className="field-label">
                      Tanggal Ekspektasi Pengadaan Dimulai <span className="text-danger">*</span>
                    </label>
                    <input
                      id="ur-start-date"
                      type="date"
                      required
                      value={neededDate}
                      onChange={(e) => setNeededDate(e.target.value)}
                      className="field-control-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="ur-end-date" className="field-label">
                      Tanggal Ekspektasi Penunjukan Pemenang Selesai{" "}
                      <span className="text-danger">*</span>
                    </label>
                    <input
                      id="ur-end-date"
                      type="date"
                      required
                      min={neededDate || undefined}
                      value={expectedEndDate}
                      onChange={(e) => setExpectedEndDate(e.target.value)}
                      className="field-control-sm"
                    />
                  </div>
                </div>

                {/* 3-8. Daftar Item Kebutuhan (Mendukung Multiple Item: Katalog / Non-Katalog) */}
                <div className="space-y-3 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink">
                        Daftar Item Kebutuhan ({urItems.length} Item)
                      </h3>
                      <p className="mt-0.5 text-[11px] text-ink-secondary">
                        Tambahkan satu atau beberapa item barang/jasa (dapat memilih Katalog maupun Non-Katalog).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setUrItems((prev) => [...prev, makeUrDraftItem("NON_CATALOG")])
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-brand bg-brand-subtle px-3 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                    >
                      <Plus size={14} weight="bold" aria-hidden="true" />
                      <span>Tambah Item</span>
                    </button>
                  </div>

                  {urItems.map((item, idx) => {
                    const isCatalog = item.source === "CATALOG";
                    const qtyNum = Math.max(0, Number(item.quantityText) || 0);
                    const rowSubtotal = isCatalog ? Math.round(qtyNum * item.unitPrice) : 0;

                    return (
                      <div
                        key={item.key}
                        className="space-y-3.5 rounded-[8px] border border-border bg-subtle/25 p-4"
                      >
                        <div className="flex items-center justify-between border-b border-border/70 pb-2">
                          <span className="text-xs font-semibold text-brand">
                            Item #{idx + 1}
                          </span>
                          {urItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setUrItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-xs font-semibold text-danger hover:bg-danger-bg"
                            >
                              <Trash size={13} aria-hidden="true" />
                              <span>Hapus Item</span>
                            </button>
                          )}
                        </div>

                        {/* 3. Sumber Item (Katalog / Non-Katalog) - Radio Button */}
                        <fieldset className="space-y-2">
                          <legend className="field-label">
                            Sumber Item <span className="text-danger">*</span>
                          </legend>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {(
                              [
                                {
                                  value: "CATALOG",
                                  label: "Katalog",
                                  desc: "Pilih item dari Repository Katalog (nama, spesifikasi & satuan otomatis).",
                                },
                                {
                                  value: "NON_CATALOG",
                                  label: "Non-Katalog",
                                  desc: "Input manual nama barang/jasa dan spesifikasi di luar katalog.",
                                },
                              ] as const
                            ).map((opt) => {
                              const active = item.source === opt.value;
                              return (
                                <label
                                  key={opt.value}
                                  className={`flex cursor-pointer items-start gap-2.5 rounded-[6px] border px-3.5 py-2.5 text-xs transition-colors ${
                                    active
                                      ? "border-brand bg-brand-subtle/60 ring-1 ring-brand/30"
                                      : "border-border bg-panel hover:bg-subtle"
                                  }`}
                                >
                                  <input
                                    type="radio"
                                    name={`ur-item-source-${item.key}`}
                                    value={opt.value}
                                    checked={active}
                                    onChange={() => handleUrItemSourceChange(idx, opt.value)}
                                    className="mt-0.5 accent-brand"
                                  />
                                  <div>
                                    <p className="font-semibold text-ink">{opt.label}</p>
                                    <p className="mt-0.5 text-[11px] text-ink-secondary">{opt.desc}</p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>

                        {/* 4. Item Katalog (dari repo) - Mandatory, hanya muncul ketika Sumber Item = Katalog */}
                        {isCatalog && (
                          <div className="space-y-2 rounded-[6px] border border-brand/30 bg-brand-subtle/25 p-3.5">
                            <label htmlFor={`ur-catalog-item-${idx}`} className="field-label">
                              Item Katalog (dari Repo) <span className="text-danger">*</span>
                            </label>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                id={`ur-catalog-item-${idx}`}
                                type="text"
                                readOnly
                                value={
                                  item.catalogItemId
                                    ? `${item.itemCode} — ${item.itemName} (${formatIDR(item.unitPrice)} / ${item.uom})`
                                    : ""
                                }
                                placeholder="Klik tombol Pilih Item Katalog untuk memilih dari Repository Katalog..."
                                className="field-control-sm flex-1 border-border bg-panel text-xs text-ink"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  setCatalogSearch("");
                                  setCatalogKindFilter("ALL");
                                  setCatalogCategoryFilter("ALL");
                                  setCatalogPickerTargetIdx(idx);
                                }}
                                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[6px] border border-brand bg-brand-subtle px-3 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                              >
                                <MagnifyingGlass size={14} weight="bold" aria-hidden="true" />
                                <span>
                                  {item.catalogItemId ? "Ganti Item Katalog" : "Pilih Item Katalog"}
                                </span>
                              </button>
                              {item.catalogItemId && (
                                <button
                                  type="button"
                                  aria-label={`Kosongkan item katalog baris ${idx + 1}`}
                                  onClick={() =>
                                    updateUrItem(idx, {
                                      catalogItemId: null,
                                      itemCode: "",
                                      itemName: "",
                                      specification: "",
                                      unitPrice: 0,
                                      unitPriceText: "",
                                      catalogUnitPrice: 0,
                                    })
                                  }
                                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[6px] border border-danger/40 bg-danger-bg px-2.5 text-xs font-semibold text-danger hover:opacity-90"
                                >
                                  <Trash size={14} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                            {item.catalogItemId && (
                              <p className="font-mono text-[11px] text-ink-secondary">
                                Harga Satuan Katalog:{" "}
                                <strong className="text-ink">{formatIDR(item.unitPrice)}</strong> /{" "}
                                {item.uom} · Subtotal ({qtyNum} {item.uom}):{" "}
                                <strong className="text-brand">{formatIDR(rowSubtotal)}</strong>
                              </p>
                            )}
                          </div>
                        )}

                        {/* 5. Nama Barang / Jasa (Otomatis terisi jika dari katalog) */}
                        <div>
                          <label htmlFor={`ur-item-name-${idx}`} className="field-label">
                            Nama Barang / Jasa <span className="text-danger">*</span>{" "}
                            <span className="font-normal text-ink-muted">
                              {isCatalog
                                ? "(Otomatis dari Item Katalog)"
                                : "(Isi nama barang atau jasa yang dibutuhkan)"}
                            </span>
                          </label>
                          <input
                            id={`ur-item-name-${idx}`}
                            type="text"
                            readOnly={isCatalog}
                            value={item.itemName}
                            onChange={(e) => {
                              if (!isCatalog) updateUrItem(idx, { itemName: e.target.value });
                            }}
                            placeholder={
                              isCatalog
                                ? "Terisi otomatis setelah memilih Item Katalog..."
                                : "Contoh: Pengadaan Firewall Enterprise / Jasa Konsultasi Audit"
                            }
                            className={
                              isCatalog
                                ? "field-control-sm cursor-not-allowed border-border bg-subtle text-ink-secondary"
                                : "field-control-sm bg-panel"
                            }
                          />
                        </div>

                        {/* 6. Spesifikasi (Otomatis terisi jika dari katalog) */}
                        <div>
                          <label htmlFor={`ur-spec-${idx}`} className="field-label">
                            Spesifikasi <span className="text-danger">*</span>{" "}
                            <span className="font-normal text-ink-muted">
                              {isCatalog
                                ? "(Otomatis dari Item Katalog)"
                                : "(Isi spesifikasi teknis barang/jasa)"}
                            </span>
                          </label>
                          <textarea
                            id={`ur-spec-${idx}`}
                            rows={2}
                            readOnly={isCatalog}
                            value={item.specification}
                            onChange={(e) => {
                              if (!isCatalog) updateUrItem(idx, { specification: e.target.value });
                            }}
                            placeholder={
                              isCatalog
                                ? "Terisi otomatis setelah memilih Item Katalog..."
                                : "Uraikan spesifikasi teknis kebutuhan barang/jasa..."
                            }
                            className={
                              isCatalog
                                ? "field-textarea cursor-not-allowed border-border bg-subtle text-xs text-ink-secondary"
                                : "field-textarea bg-panel text-xs"
                            }
                          />
                        </div>

                        {/* 7. Quantity (>0) (Mandatory) & 8. Satuan (dropdown) (Mandatory) */}
                        <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                          <div>
                            <label htmlFor={`ur-qty-${idx}`} className="field-label">
                              Quantity <span className="text-danger">*</span>{" "}
                              <span className="font-normal text-ink-muted">(&gt; 0)</span>
                            </label>
                            <input
                              id={`ur-qty-${idx}`}
                              type="text"
                              inputMode="numeric"
                              value={item.quantityText}
                              onChange={(e) =>
                                updateUrItem(idx, {
                                  quantityText: e.target.value.replace(/\D/g, ""),
                                })
                              }
                              placeholder="Contoh: 10"
                              className="field-control-sm bg-panel font-mono"
                            />
                          </div>
                          <div>
                            <label htmlFor={`ur-uom-${idx}`} className="field-label">
                              Satuan <span className="text-danger">*</span>{" "}
                              {isCatalog && (
                                <span className="font-normal text-ink-muted">
                                  (Otomatis dari Katalog)
                                </span>
                              )}
                            </label>
                            <select
                              id={`ur-uom-${idx}`}
                              value={item.uom}
                              disabled={isCatalog}
                              onChange={(e) => updateUrItem(idx, { uom: e.target.value })}
                              className="field-control-sm bg-panel disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-secondary"
                            >
                              {!QUANTITY_UNIT_OPTIONS.includes(item.uom) && item.uom && (
                                <option value={item.uom}>{item.uom}</option>
                              )}
                              {QUANTITY_UNIT_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setUrItems((prev) => [...prev, makeUrDraftItem("NON_CATALOG")])
                      }
                      className="btn-secondary h-8 px-3 text-xs"
                    >
                      <Plus size={14} weight="bold" aria-hidden="true" />
                      <span>Tambah Item Lainnya</span>
                    </button>
                    {catalogItemsTotal > 0 && (
                      <p className="font-mono text-xs text-ink-secondary">
                        Total Item Katalog:{" "}
                        <strong className="text-brand">{formatIDR(catalogItemsTotal)}</strong>
                      </p>
                    )}
                  </div>
                </div>

                {/* 9. Lampiran (Opsional) */}
                <div className="space-y-2 border-t border-border pt-4">
                  <label htmlFor="file-supp" className="field-label">
                    Lampiran <span className="font-normal text-ink-muted">(Opsional — boleh lebih dari satu file, maks. {maxUploadMb} MB per file)</span>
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

                <div className="flex justify-end border-t border-border pt-3">
                  <button
                    type="button"
                    disabled={!isUrComplete}
                    onClick={handleProceedToPr}
                    className="btn-primary h-9 px-4 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Lanjut ke Form PR
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                {/* 4a. Informasi PR */}
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    Informasi PR
                  </h3>
                  <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-12">
                    {/* Divisi (Otomatis dari Cost Center Budget Hold, Read-Only) */}
                    <div className="sm:col-span-8">
                      <label htmlFor="pr-divisi" className="field-label">
                        Divisi <span className="font-normal text-ink-muted">(Otomatis)</span>
                      </label>
                      <input
                        id="pr-divisi"
                        type="text"
                        readOnly
                        value={activePlan.divisionLabel}
                        className="field-control-sm cursor-not-allowed border-border bg-subtle font-medium text-ink"
                      />
                    </div>

                    {/* Tipe Anggaran (CapEx/OpEx) - Otomatis mengikuti Budget Hold, Read-only */}
                    <div className="sm:col-span-4">
                      <label htmlFor="pr-budget-type" className="field-label">
                        Tipe Anggaran <span className="font-normal text-ink-muted">(Otomatis)</span>
                      </label>
                      <input
                        id="pr-budget-type"
                        type="text"
                        readOnly
                        value={activePlan.budgetType === "CAPEX" ? "CapEx" : "OpEx"}
                        className="field-control-sm cursor-not-allowed border-border bg-subtle font-mono font-semibold text-ink"
                      />
                    </div>

                    {/* Nama Anggaran (Otomatis dari mata anggaran yang dicomot, Read-Only) */}
                    <div className="sm:col-span-12">
                      <label htmlFor="pr-budget-name" className="field-label">
                        Nama Anggaran <span className="font-normal text-ink-muted">(Otomatis · Read-Only)</span>
                      </label>
                      <input
                        id="pr-budget-name"
                        type="text"
                        readOnly
                        value={activePlan.budgetName}
                        className="field-control-sm cursor-not-allowed border-border bg-subtle font-medium text-ink"
                      />
                    </div>

                    {/* Judul PR - Otomatis dari Rencana Belanja, bisa diperbaiki */}
                    <div className="sm:col-span-12">
                      <label htmlFor="pr-title" className="field-label">
                        Judul PR <span className="text-danger">*</span>
                      </label>
                      <input
                        id="pr-title"
                        type="text"
                        value={title}
                        onChange={(e) => {
                          setTitle(e.target.value);
                          clearWizardFieldError("title");
                        }}
                        placeholder="Masukkan judul pengadaan / PR"
                        className={
                          wizardFieldErrors.title
                            ? "field-control-sm border-danger ring-2 ring-danger/20"
                            : "field-control-sm"
                        }
                      />
                      {wizardFieldErrors.title && (
                        <p className="mt-1 text-xs font-semibold text-danger">
                          {wizardFieldErrors.title}
                        </p>
                      )}
                    </div>

                    {/* Lokasi Pengiriman / Pelaksanaan (Wajib diisi) */}
                    <div className="sm:col-span-12">
                      <label htmlFor="pr-location" className="field-label">
                        Lokasi Pengiriman / Pelaksanaan <span className="text-danger">*</span>
                      </label>
                      <input
                        id="pr-location"
                        type="text"
                        required
                        value={deliveryLocation}
                        onChange={(e) => {
                          setDeliveryLocation(e.target.value);
                          clearWizardFieldError("deliveryLocation");
                        }}
                        placeholder="Contoh: Gedung Head Office Lt. 5, Jakarta Selatan"
                        className={
                          wizardFieldErrors.deliveryLocation
                            ? "field-control-sm border-danger ring-2 ring-danger/20"
                            : "field-control-sm"
                        }
                      />
                      {wizardFieldErrors.deliveryLocation && (
                        <p className="mt-1 text-xs font-semibold text-danger">
                          {wizardFieldErrors.deliveryLocation}
                        </p>
                      )}
                    </div>

                    {/* Estimasi Nilai PR - Otomatis dari Total Estimasi Nilai seluruh item */}
                    <div className="sm:col-span-12">
                      <label htmlFor="pr-manual-est" className="field-label">
                        Estimasi Nilai PR (Rp) <span className="font-normal text-ink-muted">(Otomatis dari Total Estimasi Nilai di bawah · Maks. {formatIDR(activePlan.holdAmount)})</span>
                      </label>
                      <input
                        id="pr-manual-est"
                        type="text"
                        readOnly
                        value={formatIDR(totalItemsSubtotal)}
                        className="field-control-sm cursor-not-allowed border-border bg-subtle font-mono font-semibold text-brand"
                      />
                    </div>
                  </div>
                </div>

                {/* Rincian Item & Estimasi Harga Satuan PR (Item, Spesifikasi, Qty, Satuan dari UR read-only) */}
                <div className="space-y-2.5 border-t border-border pt-4">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      Rincian Item &amp; Estimasi Harga PR ({urItems.length} Item)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-ink-secondary">
                      Item, Spesifikasi, Qty, dan Satuan diambil otomatis dari UR (read-only). Isi Estimasi Harga Satuan untuk menghitung Subtotal dan Total Estimasi Nilai.
                    </p>
                  </div>
                  <div className="overflow-x-auto rounded-[6px] border border-border">
                    <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                          <th className="w-8 px-3 py-2.5">#</th>
                          <th className="px-3 py-2.5">Item</th>
                          <th className="px-3 py-2.5">Spesifikasi</th>
                          <th className="w-16 px-3 py-2.5 text-right">Qty</th>
                          <th className="w-20 px-3 py-2.5">Satuan</th>
                          <th className="w-44 px-3 py-2.5">Estimasi Harga Satuan (Rp) *</th>
                          <th className="w-36 px-3 py-2.5 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {urItems.map((it, idx) => {
                          const qty = Math.max(0, Number(it.quantityText) || 0);
                          const price = Math.max(0, Number(it.unitPriceText) || 0);
                          const sub = Math.round(qty * price);
                          return (
                            <tr key={it.key} className="align-top">
                              <td className="px-3 py-2.5 font-mono text-ink-muted">{idx + 1}</td>
                              <td className="px-3 py-2.5">
                                <div className="mb-1">
                                  <span
                                    className={
                                      it.source === "CATALOG"
                                        ? "inline-flex rounded-[4px] bg-brand-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand"
                                        : "inline-flex rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary"
                                    }
                                  >
                                    {it.source === "CATALOG" ? it.itemCode || "Katalog" : "Non-Katalog"}
                                  </span>
                                </div>
                                <p className="font-medium text-ink">
                                  {it.itemName.trim() || "(Belum diisi di UR)"}
                                </p>
                              </td>
                              <td className="max-w-[200px] px-3 py-2.5 text-ink-secondary whitespace-pre-wrap break-words">
                                {it.specification.trim() || "—"}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-medium text-ink tabular-nums-strict whitespace-nowrap">
                                {qty > 0 ? qty : "0"}
                              </td>
                              <td className="px-3 py-2.5 text-ink-secondary whitespace-nowrap">
                                {it.uom || "—"}
                              </td>
                              <td className="px-3 py-2">
                                <NominalInput
                                  id={`pr-item-price-${idx}`}
                                  aria-label={`Estimasi harga satuan item ${idx + 1}`}
                                  value={it.unitPriceText}
                                  onValueChange={(v) => {
                                    updateUrItem(idx, {
                                      unitPriceText: v,
                                      unitPrice: Number(v || 0),
                                    });
                                    clearWizardFieldError(`itemPrice-${idx}`);
                                  }}
                                  placeholder="Contoh: 15.000.000"
                                  className={
                                    wizardFieldErrors[`itemPrice-${idx}`]
                                      ? "field-control-sm border-danger font-mono ring-2 ring-danger/20"
                                      : "field-control-sm font-mono"
                                  }
                                />
                                {wizardFieldErrors[`itemPrice-${idx}`] && (
                                  <p className="mt-1 text-[11px] font-semibold text-danger">
                                    {wizardFieldErrors[`itemPrice-${idx}`]}
                                  </p>
                                )}
                                {it.source === "CATALOG" && it.catalogUnitPrice > 0 && (
                                  <p className="mt-1 font-mono text-[10px] text-ink-muted">
                                    Harga Katalog: {formatIDR(it.catalogUnitPrice)}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                                {formatIDR(sub)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-border bg-subtle/70">
                          <td colSpan={6} className="px-3 py-2.5 text-right text-xs font-semibold text-ink">
                            Total Estimasi Nilai (Jumlah seluruh subtotal)
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono text-sm font-bold tabular-nums-strict whitespace-nowrap ${
                              exceedsHold ? "text-danger" : "text-brand"
                            }`}
                          >
                            {formatIDR(totalItemsSubtotal)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {(suppFiles.length > 0 || existingAttachments.length > 0) && (
                  <div className="rounded-[6px] border border-border bg-subtle/50 px-3.5 py-2.5 text-xs text-ink-secondary">
                    Lampiran UR terlampir:{" "}
                    <strong className="font-mono text-ink">
                      {suppFiles.length > 0 ? suppFiles.length : existingAttachments.length} file
                    </strong>{" "}
                    (kelola lampiran pada tab 1. User Requirement).
                  </div>
                )}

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

                {wizardError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-[6px] border border-danger/50 bg-danger-bg px-3.5 py-2.5 text-xs font-semibold text-danger"
                  >
                    <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{wizardError}</span>
                  </div>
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
                      onClick={handleRequestSubmitConfirm}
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

      {/* FLOATING ERROR TOAST (selalu terlihat tanpa perlu scroll ke atas) */}
      {floatingError && (
        <div
          role="alert"
          aria-live="assertive"
          className="calpadia-toast-in fixed top-5 right-5 z-[80] flex max-w-md items-start gap-2.5 rounded-[8px] border border-danger/60 bg-danger-bg px-4 py-3 text-xs font-semibold text-danger shadow-2xl"
        >
          <WarningCircle size={18} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="flex-1 leading-relaxed">{floatingError}</div>
          <button
            type="button"
            aria-label="Tutup notifikasi error"
            onClick={() => setFloatingError(null)}
            className="shrink-0 rounded-[4px] p-0.5 text-danger/80 hover:bg-danger/10 hover:text-danger"
          >
            <X size={15} weight="bold" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* POP-UP KONFIRMASI SUBMIT UR & PR (RINGKASAN LENGKAP) */}
      {showSubmitConfirm && activePlan && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pr-submit-confirm-title"
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/55 p-4"
        >
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-[8px] border border-border bg-panel shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <p className="font-mono text-xs font-semibold text-brand">
                  {activePlan.code} ({activePlan.budgetType === "CAPEX" ? "CapEx" : "OpEx"})
                </p>
                <h2 id="pr-submit-confirm-title" className="mt-0.5 text-base font-semibold text-ink">
                  Konfirmasi Submit UR &amp; PR
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Periksa kembali ringkasan User Requirement (UR) dan Purchase Requisition (PR) di bawah ini sebelum diajukan ke Approval Internal.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup konfirmasi submit"
                onClick={() => setShowSubmitConfirm(false)}
                className="rounded-[4px] p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
              {/* Ringkasan PR */}
              <div className="rounded-[6px] border border-border bg-subtle/40 p-3.5 space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-brand">
                  Ringkasan Purchase Requisition (PR)
                </p>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-ink-muted">Nama Requestor</dt>
                    <dd className="font-medium text-ink">{currentUserFullName || "-"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Divisi / Cost Center</dt>
                    <dd className="font-medium text-ink">{activePlan.divisionLabel}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Tipe Anggaran</dt>
                    <dd className="font-mono font-semibold text-ink">
                      {activePlan.budgetType === "CAPEX" ? "CapEx" : "OpEx"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-ink-muted">Nama Anggaran</dt>
                    <dd className="font-semibold text-ink">{activePlan.budgetName}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-ink-muted">Judul PR</dt>
                    <dd className="font-semibold text-ink">{title.trim()}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-ink-muted">Lokasi Pengiriman / Pelaksanaan</dt>
                    <dd className="text-ink">{deliveryLocation.trim()}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Nominal Budget Hold</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums-strict">
                      {formatIDR(activePlan.holdAmount)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Total Estimasi Nilai PR</dt>
                    <dd className="font-mono font-bold text-brand tabular-nums-strict">
                      {formatIDR(effectiveEstimate)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Ringkasan UR */}
              <div className="rounded-[6px] border border-border bg-subtle/40 p-3.5 space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-brand">
                  Ringkasan User Requirement (UR)
                </p>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] text-ink-muted">Tanggal Ekspektasi Pengadaan Dimulai</dt>
                    <dd className="font-mono font-semibold text-ink">{neededDate || "-"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">
                      Tanggal Ekspektasi Penunjukan Pemenang Selesai
                    </dt>
                    <dd className="font-mono font-semibold text-ink">{expectedEndDate || "-"}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-ink-muted">Latar Belakang / Justifikasi Bisnis</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap text-ink">
                      {businessJustification.trim()}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-ink-muted">Lampiran Pendukung</dt>
                    <dd className="mt-0.5 text-ink">
                      {suppFiles.length > 0
                        ? suppFiles.map((f) => f.name).join(", ")
                        : existingAttachments.length > 0
                          ? existingAttachments.map((a) => a.originalName).join(", ")
                          : "Tidak ada lampiran"}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Ringkasan Item */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">
                  Daftar Item Kebutuhan ({urItems.length} Item)
                </p>
                <div className="overflow-x-auto rounded-[6px] border border-border">
                  <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Item &amp; Spesifikasi</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Est. Harga Satuan</th>
                        <th className="px-3 py-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {urItems.map((it, idx) => {
                        const qty = Math.max(0, Number(it.quantityText) || 0);
                        const price = Math.max(0, Number(it.unitPriceText) || 0);
                        const sub = Math.round(qty * price);
                        return (
                          <tr key={it.key}>
                            <td className="px-3 py-2 font-mono text-ink-muted">{idx + 1}</td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={
                                    it.source === "CATALOG"
                                      ? "rounded-[4px] bg-brand-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand"
                                      : "rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary"
                                  }
                                >
                                  {it.source === "CATALOG" ? it.itemCode || "Katalog" : "Non-Katalog"}
                                </span>
                                <span className="font-semibold text-ink">{it.itemName.trim()}</span>
                              </div>
                              <p className="mt-0.5 whitespace-pre-wrap text-[11px] text-ink-secondary">
                                {it.specification.trim()}
                              </p>
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums-strict whitespace-nowrap">
                              {qty} {it.uom}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums-strict whitespace-nowrap">
                              {formatIDR(price)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap">
                              {formatIDR(sub)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-border bg-subtle/60 font-semibold">
                        <td colSpan={4} className="px-3 py-2 text-right text-ink-secondary">
                          Total Estimasi Nilai PR
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-sm font-bold text-brand tabular-nums-strict whitespace-nowrap">
                          {formatIDR(effectiveEstimate)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border bg-subtle/50 px-5 py-3.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowSubmitConfirm(false)}
                className="btn-secondary h-9 px-4 text-xs disabled:opacity-50"
              >
                Kembali &amp; Periksa
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSavePr("submit")}
                className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
              >
                <CheckCircle size={15} weight="bold" aria-hidden="true" />
                {submitting ? "Mengirim..." : "Ya, Konfirmasi & Submit PR"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POP-UP PILIH ITEM KATALOG (Search & Filter) */}
      {catalogPickerTargetIdx !== null && (() => {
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
                  onClick={() => setCatalogPickerTargetIdx(null)}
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
                                selectCatalogItemForUrRow(catalogPickerTargetIdx, cat);
                                setCatalogPickerTargetIdx(null);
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
                  onClick={() => setCatalogPickerTargetIdx(null)}
                  className="h-8 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-medium text-ink hover:bg-subtle"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
