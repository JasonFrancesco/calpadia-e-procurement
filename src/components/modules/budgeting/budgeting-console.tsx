"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowsLeftRight,
  CaretDown,
  CaretRight,
  CheckCircle,
  DotsThreeVertical,
  DownloadSimple,
  Eye,
  Folder,
  FolderOpen,
  PencilSimple,
  Plus,
  Trash,
  UploadSimple,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { BudgetUtilizationMeter } from "@/components/ui/procurement-visuals";
import { AnimatedIDR } from "@/components/ui/animated-number";
import { NominalInput } from "@/components/ui/nominal-input";
import {
  computeBudgetRollupSummary,
  evaluateBudgetUsageWithAdhoc,
  getScopedAdhocAllocationsByPriority,
  isAdhocAllocation,
  isEligibleReallocationSource,
  type BudgetRollupNode,
} from "@/lib/domain/budgeting-rules";
import { formatDateTimeID, formatIDR } from "@/lib/format";
import type {
  CostCenterImportPreviewRow,
  ImportRowError,
} from "@/app/api/budgeting/cost-centers/import/route";

type CostCenterLevelType = "UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT";

interface CostCenter {
  id: string;
  code: string;
  name: string;
  ownName: string;
  levelType: CostCenterLevelType;
  parentCostCenterId: string | null;
  unitName: string;
  subUnitName: string | null;
  subSubUnitName: string | null;
  approvalStatus: "PENDING_APPROVAL" | "ACTIVE" | "REJECTED";
  isActive: boolean;
  paguAmount?: number;
  batchId: string | null;
}

interface CostCenterBatch {
  id: string;
  batchCode: string;
  batchType: "IMPORT_NEW" | "FORM_NEW" | "EDIT_BATCH";
  sourceFileName: string | null;
  createdCostCenterIds: string[];
  editProposal: {
    targetCostCenterId: string;
    previousFullName: string;
    proposedFullName: string;
    previousIsActive: boolean;
    proposedIsActive: boolean;
  } | null;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  submittedByName: string;
  decidedByName: string | null;
  decisionNotes: string | null;
  createdAt: string;
}

interface BudgetAllocation {
  id: string;
  uid?: string;
  costCenterId: string;
  fiscalYear: number;
  budgetName: string;
  budgetType: "CAPEX" | "OPEX" | "ADHOC";
  implementationQuarter: "Q1" | "Q2" | "Q3" | "Q4" | null;
  annualAmount: number;
  allocatedAmount: number;
  realizedAmount: number;
  heldAmount: number;
}

interface BudgetPlan {
  id: string;
  planCode: string;
  budgetAllocationId?: string;
  budgetName?: string;
  costCenterId: string;
  budgetType: "CAPEX" | "OPEX";
  title: string;
  estimatedAmount: number;
  initialHoldAmount?: number;
  plannedAdhocAmount?: number;
  holdActivated?: boolean;
  regularHoldAmount?: number;
  adhocAllocationId?: string | null;
  adhocHoldAmount?: number;
  adhocHoldBreakdown?: { allocationId: string; amount: number }[];
  usesAdhoc?: boolean;
  adhocApprovalStage?: "PR" | null;
  plannedQuarter: "Q1" | "Q2" | "Q3" | "Q4";
  plannedYear: number;
  status: string;
  cancelReason: string | null;
  createdByName?: string;
  createdAt: string;
  linkedPr?: {
    id: string;
    prNumber: string | null;
    title: string;
    status: string;
    estimatedAmount: number;
    createdByName: string;
    deliveryLocation?: string;
    businessJustification?: string;
  } | null;
}

interface BudgetBatch {
  id: string;
  fiscalYear: number;
  fileName: string;
  totalRows: number;
  totalAllocatedAmount: number;
  items?: {
    costCenterId: string;
    costCenterCode: string;
    costCenterName: string;
    budgetName?: string;
    budgetType: "CAPEX" | "OPEX" | "ADHOC";
    implementationQuarter?: "Q1" | "Q2" | "Q3" | "Q4" | null;
    itemName?: string;
    annualBudget: number;
    allocatedBudget: number;
  }[];
  status: string;
  rejectReason: string | null;
  createdAt: string;
}

interface LedgerRow {
  id: string;
  budgetAllocationId?: string;
  costCenterCode: string;
  budgetType: string;
  movementType: string;
  amountDelta: number;
  balanceAfter: number;
  notes: string;
  actorUsername: string;
  createdAt: string;
}

interface BudgetReallocationItem {
  id: string;
  reallocationCode: string;
  reallocationType?: "PAGU" | "BUDGET";
  fiscalYear: number;
  sources: {
    sourceAllocationId: string;
    sourceCostCenterCode: string;
    sourceCostCenterName: string;
    sourceBudgetName: string;
    sourceBudgetType: "CAPEX" | "OPEX" | "ADHOC";
    amount: number;
  }[];
  targetCostCenterCode: string;
  targetCostCenterName: string;
  targetBudgetType: "CAPEX" | "OPEX";
  targetBudgetName: string;
  targetQuarter: "Q1" | "Q2" | "Q3" | "Q4";
  totalAmount: number;
  notes: string;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  submittedByName: string;
  decidedByName: string | null;
  decisionNotes: string | null;
  createdAt: string;
}

interface OverviewData {
  userRoles: string[];
  costCenters: CostCenter[];
  companyBudgetCeilings?: Record<string, number>;
  costCenterBatches: CostCenterBatch[];
  budgetImportBatches: BudgetBatch[];
  budgetReallocations?: BudgetReallocationItem[];
  budgetAllocations: BudgetAllocation[];
  budgetPlans: BudgetPlan[];
  budgetLedgerHistories: LedgerRow[];
  meta: {
    nextCostCenterCode: string;
    pendingEditIds: string[];
    pendingAncestorEditIds: string[];
    pendingDescendantEditIds?: string[];
    pendingDeactivationIds: string[];
    usableCostCenterIds: string[];
  };
}

interface BudgetPreview {
  fiscalYear: number;
  fileName: string;
  totalRows: number;
  skippedInactiveCount?: number;
  totalAnnualAmount: number;
  totalAllocatedAmount: number;
  items: {
    costCenterCode: string;
    costCenterName: string;
    budgetName?: string;
    budgetType: string;
    implementationQuarter?: "Q1" | "Q2" | "Q3" | "Q4" | null;
    itemName?: string;
    annualBudget: number;
    allocatedBudget: number;
  }[];
}

interface DraftSubSubUnit {
  key: string;
  name: string;
  paguAmount?: string;
}

interface DraftSubUnit {
  key: string;
  name: string;
  paguAmount?: string;
  subSubUnits: DraftSubSubUnit[];
}

type BudgetingTab = "monitoring" | "holds" | "cost-centers" | "imports";

  const LEVEL_BADGE: Record<CostCenterLevelType, string> = {
  UNIT: "Unit",
  SUB_UNIT: "Sub-unit",
  SUB_SUB_UNIT: "Sub sub-unit",
};

interface SearchableCcOption {
  id: string;
  code: string;
  name: string;
  levelType?: CostCenterLevelType;
  badgeLabel?: string;
  sublabel?: string;
}

function SearchableCostCenterSelect({
  value,
  options,
  onChange,
  placeholder = "Pilih Cost Center...",
  searchPlaceholder = "Cari kode atau nama...",
  emptyMessage = "Tidak ada data yang sesuai.",
  disabled = false,
}: {
  value: string;
  options: SearchableCcOption[];
  onChange: (id: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutsideClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutsideClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const selected = options.find((o) => o.id === value);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter(
        (o) =>
          o.code.toLowerCase().includes(q) ||
          o.name.toLowerCase().includes(q) ||
          (o.sublabel ?? "").toLowerCase().includes(q) ||
          (o.badgeLabel ?? "").toLowerCase().includes(q),
      )
    : options;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className="flex min-h-[2.375rem] w-full items-center justify-between gap-2 rounded-[8px] border border-border-strong bg-panel px-3 py-1.5 text-left text-[0.8125rem] text-ink disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted"
      >
        <span className="min-w-0 whitespace-normal break-words leading-snug">
          {selected ? (
            <>
              <span className="font-mono font-semibold">{selected.code}</span> — {selected.name}
              {selected.sublabel ? (
                <span className="ml-1 text-ink-secondary">({selected.sublabel})</span>
              ) : null}
            </>
          ) : (
            <span className="text-ink-muted">{placeholder}</span>
          )}
        </span>
        <CaretDown size={13} className="shrink-0 text-ink-secondary" aria-hidden="true" />
      </button>

      {open && !disabled && (
        <div className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-[6px] border border-border-strong bg-panel shadow-xl">
          <div className="border-b border-border bg-subtle/60 p-2">
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-8 w-full rounded-[5px] border border-border-strong bg-panel px-2.5 text-xs text-ink focus:border-brand focus:outline-none"
            />
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-border/50">
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs text-ink-muted">{emptyMessage}</div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.id === value;
                const badgeText =
                  opt.badgeLabel ?? (opt.levelType ? LEVEL_BADGE[opt.levelType] : null);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onChange(opt.id);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-subtle ${
                      isSelected ? "bg-brand-subtle/60 font-semibold text-brand" : "text-ink"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="whitespace-normal break-words leading-snug">
                        <span className="font-mono font-semibold">{opt.code}</span> — {opt.name}
                      </p>
                      {opt.sublabel && (
                        <p className="mt-0.5 text-[11px] font-mono text-ink-secondary">{opt.sublabel}</p>
                      )}
                    </div>
                    {badgeText && (
                      <span className="mt-0.5 shrink-0 rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
                        {badgeText}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function makeKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const ABBR_STOP_WORDS = new Set(["of", "and", "the", "dan", "di", "ke", "untuk", "for"]);

function previewAbbr(name: string): string {
  const cleaned = name.trim().replace(/[^a-zA-Z0-9\s]/g, " ");
  const rawWords = cleaned.split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return "XX";
  const meaningful = rawWords.filter((w) => !ABBR_STOP_WORDS.has(w.toLowerCase()));
  const words = meaningful.length > 0 ? meaningful : rawWords;
  if (words.length === 1) {
    const w = words[0].toUpperCase();
    return w.length <= 3 ? w : w.slice(0, 3);
  }
  return words
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 4);
}

function previewChildCode(
  parentCode: string,
  childName: string,
  usedCodes: Set<string>,
): string {
  const base = `${parentCode.toUpperCase()}-${previewAbbr(childName)}`;
  if (!usedCodes.has(base)) {
    usedCodes.add(base);
    return base;
  }
  let suffix = 2;
  let candidate = `${base}${suffix}`;
  while (usedCodes.has(candidate)) {
    suffix += 1;
    candidate = `${base}${suffix}`;
  }
  usedCodes.add(candidate);
  return candidate;
}

export function BudgetingConsole() {
  const [tab, setTab] = useState<BudgetingTab | null>(null);
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Bagian D: Monitoring & Form Ajukan Penggunaan Budget
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedCcId, setSelectedCcId] = useState("");
  const [selectedType, setSelectedType] = useState<"CAPEX" | "OPEX">("OPEX");
  const [selectedAllocId, setSelectedAllocId] = useState<string>("");
  const [planTitle, setPlanTitle] = useState("");
  const [planAdhocAmount, setPlanAdhocAmount] = useState("");
  const [planStartDate, setPlanStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [planEndDate, setPlanEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [submittingPlan, setSubmittingPlan] = useState(false);

  // Bagian E: Pembatalan Budget Hold Modal
  const [cancelTarget, setCancelTarget] = useState<BudgetPlan | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  // Bagian A: Import Cost Center Modal
  const [openImportMenu, setOpenImportMenu] = useState<"template" | "export" | null>(null);
  const [expandedImportCcIds, setExpandedImportCcIds] = useState<Set<string>>(() => new Set());
  const [importCcModalOpen, setImportCcModalOpen] = useState(false);
  const [ccFile, setCcFile] = useState<File | null>(null);
  const [ccPreview, setCcPreview] = useState<CostCenterImportPreviewRow[] | null>(null);
  const [ccSkippedExistingCount, setCcSkippedExistingCount] = useState(0);
  const [ccRowErrors, setCcRowErrors] = useState<ImportRowError[]>([]);
  const [ccImportError, setCcImportError] = useState<string | null>(null);
  const [ccImporting, setCcImporting] = useState(false);

  // Bagian A2: Modal Tambah Cost Center via Form
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addUnitName, setAddUnitName] = useState("");
  const [addUnitPagu, setAddUnitPagu] = useState("");
  const [addUnitAdhoc, setAddUnitAdhoc] = useState("");
  const [addSubUnits, setAddSubUnits] = useState<DraftSubUnit[]>([]);
  const [addFormError, setAddFormError] = useState<string | null>(null);
  const [savingAdd, setSavingAdd] = useState(false);

  // Bagian B: Modal Edit Cost Center & Tambah Turunan
  const [expandedCcIds, setExpandedCcIds] = useState<Set<string>>(() => new Set());
  const [editTarget, setEditTarget] = useState<CostCenter | null>(null);
  const [editOwnName, setEditOwnName] = useState("");
  const [editIsActive, setEditIsActive] = useState(true);
  const [editPaguAmount, setEditPaguAmount] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editNewSubUnits, setEditNewSubUnits] = useState<DraftSubUnit[]>([]);
  const [editNewSubSubUnits, setEditNewSubSubUnits] = useState<DraftSubSubUnit[]>([]);
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Bagian C: Import Anggaran Modal (1x import merangkap semua unit / Cost Center Aktif)
  const [impModalOpen, setImpModalOpen] = useState(false);
  const [impModalMode, setImpModalMode] = useState<"import" | "update">("import");
  const [impYear, setImpYear] = useState(new Date().getFullYear());
  const [impFile, setImpFile] = useState<File | null>(null);
  const [impPreview, setImpPreview] = useState<BudgetPreview | null>(null);
  const [impRowErrors, setImpRowErrors] = useState<ImportRowError[]>([]);
  const [impFormError, setImpFormError] = useState<string | null>(null);
  const [impSubmitting, setImpSubmitting] = useState(false);
  const [impTypeFilter, setImpTypeFilter] = useState<"ALL" | "CAPEX" | "OPEX" | "ADHOC">("ALL");
  const [ccDetailTargetId, setCcDetailTargetId] = useState<string | null>(null);
  const [budgetDetailTarget, setBudgetDetailTarget] = useState<BudgetAllocation | null>(null);
  const [budgetDetailTab, setBudgetDetailTab] = useState<"usage" | "mutations">("usage");
  const [budgetDetailUsageFilter, setBudgetDetailUsageFilter] = useState<
    "ALL" | "ON_HOLD" | "APPROVED" | "CANCELLED"
  >("ALL");
  const [openAllocMenu, setOpenAllocMenu] = useState<{
    alloc: BudgetAllocation;
    top: number;
    right: number;
    openUp: boolean;
  } | null>(null);
  const [editAllocTarget, setEditAllocTarget] = useState<BudgetAllocation | null>(null);
  const [editAllocType, setEditAllocType] = useState<"CAPEX" | "OPEX">("CAPEX");
  const [editAllocName, setEditAllocName] = useState("");
  const [editAllocQuarter, setEditAllocQuarter] = useState<"Q1" | "Q2" | "Q3" | "Q4">("Q1");
  const [editAllocError, setEditAllocError] = useState<string | null>(null);
  const [editAllocSubmitting, setEditAllocSubmitting] = useState(false);
  const [deleteAllocTarget, setDeleteAllocTarget] = useState<BudgetAllocation | null>(null);
  const [deleteAllocError, setDeleteAllocError] = useState<string | null>(null);
  const [deleteAllocSubmitting, setDeleteAllocSubmitting] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);

  // Bagian C2: Tambah Anggaran Baru (dari sisa pos CapEx/OpEx lain dalam 1 lingkup -> approval Finance Head)
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualYear, setManualYear] = useState(new Date().getFullYear());
  const [newPosTargetCcId, setNewPosTargetCcId] = useState("");
  const [newPosType, setNewPosType] = useState<"CAPEX" | "OPEX">("CAPEX");
  const [newPosQuarter, setNewPosQuarter] = useState<"Q1" | "Q2" | "Q3" | "Q4">("Q1");
  const [newPosName, setNewPosName] = useState("");
  const [newPosNotes, setNewPosNotes] = useState("");
  const [newPosSources, setNewPosSources] = useState<
    { key: string; sourceAllocationId: string; amount: string }[]
  >([]);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSubmitting, setManualSubmitting] = useState(false);

  // Bagian C5: Realokasi Anggaran (CapEx/OpEx antar pos eksisting dalam 1 lingkup Unit/Divisi)
  const [budgetReallocOpen, setBudgetReallocOpen] = useState(false);
  const [budgetReallocYear, setBudgetReallocYear] = useState(new Date().getFullYear());
  const [budgetReallocTargetCcId, setBudgetReallocTargetCcId] = useState("");
  const [budgetReallocTargetAllocId, setBudgetReallocTargetAllocId] = useState("");
  const [budgetReallocSources, setBudgetReallocSources] = useState<
    { key: string; sourceAllocationId: string; amount: string }[]
  >([]);
  const [budgetReallocNotes, setBudgetReallocNotes] = useState("");
  const [budgetReallocError, setBudgetReallocError] = useState<string | null>(null);
  const [budgetReallocSubmitting, setBudgetReallocSubmitting] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/budgeting/overview", { cache: "no-store" });
      const json = (await res.json()) as { ok: boolean; error?: string } & Partial<OverviewData>;
      if (!res.ok || !json.ok) {
        setLoadError(json.error ?? "Gagal memuat data Repository Budgeting.");
        return;
      }
      const payload: OverviewData = {
        userRoles: json.userRoles ?? [],
        costCenters: json.costCenters ?? [],
        companyBudgetCeilings: json.companyBudgetCeilings ?? {},
        costCenterBatches: json.costCenterBatches ?? [],
        budgetImportBatches: json.budgetImportBatches ?? [],
        budgetReallocations: json.budgetReallocations ?? [],
        budgetAllocations: json.budgetAllocations ?? [],
        budgetPlans: json.budgetPlans ?? [],
        budgetLedgerHistories: json.budgetLedgerHistories ?? [],
        meta: json.meta ?? {
          nextCostCenterCode: "CC-0001",
          pendingEditIds: [],
          pendingAncestorEditIds: [],
          pendingDeactivationIds: [],
          usableCostCenterIds: [],
        },
      };
      setData(payload);

      const usableSet = new Set(payload.meta.usableCostCenterIds);
      const usableList = payload.costCenters.filter((c) => usableSet.has(c.id));
      setSelectedCcId((prev) => {
        if (prev && usableSet.has(prev)) return prev;
        return usableList[0]?.id ?? "";
      });
    } catch {
      setLoadError("Gagal terhubung ke server aplikasi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCancelTarget(null);
        setEditTarget(null);
        setAddModalOpen(false);
        setImportCcModalOpen(false);
        setImpModalOpen(false);
        setManualModalOpen(false);
        setBudgetReallocOpen(false);
        setBudgetDetailTarget(null);
        setOpenImportMenu(null);
        setOpenAllocMenu(null);
        setEditAllocTarget(null);
        setDeleteAllocTarget(null);
        setCcDetailTargetId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!openAllocMenu) return;
    const closeMenu = () => setOpenAllocMenu(null);
    window.addEventListener("scroll", closeMenu, true);
    window.addEventListener("resize", closeMenu);
    return () => {
      window.removeEventListener("scroll", closeMenu, true);
      window.removeEventListener("resize", closeMenu);
    };
  }, [openAllocMenu]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Memuat Repository Budgeting">
        <div className="space-y-2 border-b border-border pb-5">
          <div className="calpadia-skeleton h-7 w-64" />
          <div className="calpadia-skeleton h-4 w-96 max-w-full" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="calpadia-skeleton h-10 w-80 max-w-full" />
          <div className="calpadia-skeleton h-9 w-44" />
        </div>
        <div className="surface-card space-y-4 p-5">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="calpadia-skeleton h-5 w-72 max-w-full" />
              <div className="calpadia-skeleton h-3.5 w-96 max-w-full" />
            </div>
            <div className="calpadia-skeleton h-8 w-40" />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="calpadia-skeleton h-14 w-full" />
            <div className="calpadia-skeleton h-14 w-full" />
            <div className="calpadia-skeleton h-14 w-full" />
            <div className="calpadia-skeleton h-14 w-full" />
          </div>
          <div className="space-y-2 pt-2">
            <div className="calpadia-skeleton h-9 w-full" />
            <div className="calpadia-skeleton h-9 w-full" />
            <div className="calpadia-skeleton h-9 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-5 text-sm text-danger">
        <p className="font-semibold">Gagal Memuat Repository Budgeting</p>
        <p className="mt-1">{loadError ?? "Data tidak tersedia."}</p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="mt-3 rounded-[6px] border border-danger px-3 py-1.5 text-xs font-semibold"
        >
          Coba Muat Ulang
        </button>
      </div>
    );
  }

  const ccMap = new Map(data.costCenters.map((c) => [c.id, c]));
  const pendingEditSet = new Set(data.meta.pendingEditIds);
  const pendingAncestorEditSet = new Set(data.meta.pendingAncestorEditIds ?? []);
  const pendingDescendantEditSet = new Set(data.meta.pendingDescendantEditIds ?? []);
  const pendingDeactSet = new Set(data.meta.pendingDeactivationIds);
  const usableSet = new Set(data.meta.usableCostCenterIds);
  const usableCostCenters = data.costCenters.filter((c) => usableSet.has(c.id));

  // Helper: hitung nominal sumber yang sedang direservasi oleh pengajuan realokasi PENDING_APPROVAL pada tahun tertentu
  const getPendingReallocOutForYear = (yr: number): Map<string, number> => {
    const outMap = new Map<string, number>();
    for (const r of data.budgetReallocations ?? []) {
      if (r.status !== "PENDING_APPROVAL" || r.fiscalYear !== yr) continue;
      for (const s of r.sources) {
        outMap.set(s.sourceAllocationId, (outMap.get(s.sourceAllocationId) ?? 0) + s.amount);
      }
    }
    return outMap;
  };

  // Helper: daftar sumber realokasi dalam 1 lingkup diurutkan prioritas (Ad-hoc Sendiri -> Ad-hoc 1 Lingkup -> CapEx/OpEx Sendiri -> CapEx/OpEx 1 Lingkup)
  const getEligibleReallocSourcesForTarget = (params: {
    yr: number;
    targetCc: CostCenter | null;
    excludeAllocId?: string;
  }) => {
    const { yr, targetCc, excludeAllocId } = params;
    const pendingOut = getPendingReallocOutForYear(yr);
    const items = data.budgetAllocations
      .filter((a) => {
        if (a.fiscalYear !== yr) return false;
        if (excludeAllocId && a.id === excludeAllocId) return false;
        const rem = Math.max(
          0,
          a.allocatedAmount - a.realizedAmount - a.heldAmount - (pendingOut.get(a.id) ?? 0),
        );
        if (rem <= 0) return false;
        const srcCc = data.costCenters.find((c) => c.id === a.costCenterId);
        return Boolean(srcCc && (!targetCc || isEligibleReallocationSource(srcCc, targetCc)));
      })
      .map((a) => {
        const srcCc = data.costCenters.find((c) => c.id === a.costCenterId)!;
        const pending = pendingOut.get(a.id) ?? 0;
        const rem = Math.max(0, a.allocatedAmount - a.realizedAmount - a.heldAmount - pending);
        const isAdhoc = isAdhocAllocation(a);
        const isOwnCc = Boolean(targetCc && a.costCenterId === targetCc.id);
        const priorityRank = isOwnCc && isAdhoc ? 0 : isAdhoc ? 1 : isOwnCc ? 2 : 3;
        return {
          alloc: a,
          cc: srcCc,
          remaining: rem,
          pendingOut: pending,
          isAdhoc,
          isOwnCc,
          priorityRank,
        };
      });

    items.sort((x, y) => {
      if (x.priorityRank !== y.priorityRank) return x.priorityRank - y.priorityRank;
      if (x.cc.code !== y.cc.code) return x.cc.code.localeCompare(y.cc.code);
      return x.alloc.budgetName.localeCompare(y.alloc.budgetName);
    });
    return items;
  };

  // Ringkasan saldo per CapEx & OpEx untuk CC terpilih (pisahkan Pos Reguler Excel vs Kantong Ad-hoc 1 Lingkup)
  const selectedCcObj = ccMap.get(selectedCcId);
  const opexAllocs = data.budgetAllocations.filter(
    (a) => a.costCenterId === selectedCcId && a.fiscalYear === selectedYear && a.budgetType === "OPEX",
  );
  const capexAllocs = data.budgetAllocations.filter(
    (a) => a.costCenterId === selectedCcId && a.fiscalYear === selectedYear && a.budgetType === "CAPEX",
  );
  const scopedAdhocInfo = selectedCcObj
    ? getScopedAdhocAllocationsByPriority({
        costCenters: data.costCenters,
        budgetAllocations: data.budgetAllocations,
        targetCc: selectedCcObj,
        fiscalYear: selectedYear,
      })
    : null;
  const universalAdhocAllocs = scopedAdhocInfo?.allOrdered ?? [];
  const opexRegularAllocs = opexAllocs.filter((a) => !isAdhocAllocation(a));
  const opexAdhocAllocs = universalAdhocAllocs;
  const capexRegularAllocs = capexAllocs.filter((a) => !isAdhocAllocation(a));
  const capexAdhocAllocs = universalAdhocAllocs;

  const sumRem = (list: BudgetAllocation[]) =>
    list.reduce((s, a) => s + (a.allocatedAmount - a.realizedAmount - a.heldAmount), 0);

  const opexRemaining = opexRegularAllocs.length > 0 ? sumRem(opexRegularAllocs) : null;
  const opexAdhocRemaining = opexAdhocAllocs.length > 0 ? sumRem(opexAdhocAllocs) : null;
  const capexRemaining = capexRegularAllocs.length > 0 ? sumRem(capexRegularAllocs) : null;
  const capexAdhocRemaining = capexAdhocAllocs.length > 0 ? sumRem(capexAdhocAllocs) : null;

  const activeRegularAllocs = selectedType === "OPEX" ? opexRegularAllocs : capexRegularAllocs;
  const activeAdhocAllocs = selectedType === "OPEX" ? opexAdhocAllocs : capexAdhocAllocs;
  const activeAdhocAlloc = activeAdhocAllocs[0];
  const activeAdhocAllocated = activeAdhocAllocs.reduce((s, a) => s + a.allocatedAmount, 0);
  const activeAdhocRemaining = Math.max(0, sumRem(activeAdhocAllocs));

  // Ad-hoc hanya pelengkap: tidak bisa dipilih langsung, hanya menutup kekurangan pos CapEx/OpEx secara otomatis.
  const effectiveAllocId = activeRegularAllocs.some((a) => a.id === selectedAllocId)
    ? selectedAllocId
    : (activeRegularAllocs[0]?.id ?? "");

  const isAdhocOnlySelection = false as boolean;
  const selectedRegularAlloc = isAdhocOnlySelection
    ? undefined
    : activeRegularAllocs.find((a) => a.id === effectiveAllocId);

  const matchingAllocs = selectedType === "OPEX" ? opexAllocs : capexAllocs;
  const matchingAlloc = selectedRegularAlloc ?? activeAdhocAlloc;
  const annualAmt = selectedRegularAlloc
    ? selectedRegularAlloc.annualAmount
    : isAdhocOnlySelection
      ? activeAdhocAllocs.reduce((s, a) => s + a.annualAmount, 0)
      : matchingAllocs.reduce((s, a) => s + a.annualAmount, 0);
  const allocatedAmt = selectedRegularAlloc
    ? selectedRegularAlloc.allocatedAmount
    : isAdhocOnlySelection
      ? activeAdhocAllocated
      : matchingAllocs.reduce((s, a) => s + a.allocatedAmount, 0);
  const realizedAmt = selectedRegularAlloc
    ? selectedRegularAlloc.realizedAmount
    : isAdhocOnlySelection
      ? activeAdhocAllocs.reduce((s, a) => s + a.realizedAmount, 0)
      : matchingAllocs.reduce((s, a) => s + a.realizedAmount, 0);
  const heldAmt = selectedRegularAlloc
    ? selectedRegularAlloc.heldAmount
    : isAdhocOnlySelection
      ? activeAdhocAllocs.reduce((s, a) => s + a.heldAmount, 0)
      : matchingAllocs.reduce((s, a) => s + a.heldAmount, 0);
  const remainingAmt = Math.max(0, allocatedAmt - realizedAmt - heldAmt);

  // Mata Anggaran yang sedang punya pengajuan tersimpan (menunggu Submit PR) -> Budget On Hold & terkunci untuk user berikutnya
  const pendingSubmitPlanByAllocId = new Map<string, BudgetPlan>();
  for (const p of data.budgetPlans) {
    if (
      p.status === "HOLD_BUDGET_SUBMITTED" &&
      p.budgetAllocationId &&
      !pendingSubmitPlanByAllocId.has(p.budgetAllocationId)
    ) {
      pendingSubmitPlanByAllocId.set(p.budgetAllocationId, p);
    }
  }
  const blockingPendingPlan = effectiveAllocId
    ? (pendingSubmitPlanByAllocId.get(effectiveAllocId) ?? null)
    : null;

  const adhocRequestNum = Math.max(0, Math.round(Number(planAdhocAmount || 0)));
  const adhocExceedsAvail = adhocRequestNum > activeAdhocRemaining;
  const totalPlanModal = remainingAmt + adhocRequestNum;
  const isHardBlocked =
    !effectiveAllocId ||
    !selectedCcId ||
    adhocExceedsAvail ||
    totalPlanModal <= 0 ||
    Boolean(blockingPendingPlan);

  // Handlers
  const handleSubmitPlan = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (adhocExceedsAvail) {
      setNotice({
        type: "err",
        text: `HARD BLOCK: Nominal Ad-hoc (${formatIDR(adhocRequestNum)}) melebihi Sisa Ad-hoc tersedia (${formatIDR(activeAdhocRemaining)}).`,
      });
      return;
    }
    setSubmittingPlan(true);
    try {
      const res = await fetch("/api/budgeting/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          costCenterId: selectedCcId,
          budgetType: selectedType,
          budgetAllocationId: effectiveAllocId || undefined,
          title: planTitle,
          estimatedAmount: totalPlanModal,
          requestedAdhocAmount: adhocRequestNum,
          plannedStartDate: planStartDate,
          plannedEndDate: planEndDate,
          plannedYear: selectedYear,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setNotice({ type: "err", text: json.error ?? "Pengajuan budget gagal." });
        return;
      }
      setPlanTitle("");
      setPlanAdhocAmount("");
      setNotice({ type: "ok", text: json.message ?? "Rencana penggunaan budget berhasil disimpan." });
      await loadOverview();
    } catch {
      setNotice({ type: "err", text: "Gangguan jaringan saat menyimpan pengajuan budget." });
    } finally {
      setSubmittingPlan(false);
    }
  };

  const handleCancelHold = async (e: FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setNotice(null);
    setCancelling(true);
    try {
      const res = await fetch(`/api/budgeting/plans/${cancelTarget.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cancelReason }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setNotice({ type: "err", text: json.error ?? "Pembatalan gagal." });
        return;
      }
      setCancelTarget(null);
      setCancelReason("");
      setNotice({ type: "ok", text: json.message ?? "Budget Hold dilepaskan." });
      await loadOverview();
    } finally {
      setCancelling(false);
    }
  };

  // Bagian A: Import Cost Center
  const openImportCostCenterModal = () => {
    setCcFile(null);
    setCcPreview(null);
    setCcRowErrors([]);
    setCcImportError(null);
    setImportCcModalOpen(true);
  };

  const handleCostCenterImport = async (mode: "preview" | "submit") => {
    if (!ccFile) {
      setCcImportError("Pilih file template Excel (.xlsx) terlebih dahulu.");
      return;
    }
    setNotice(null);
    setCcImportError(null);
    setCcRowErrors([]);
    setCcImporting(true);
    try {
      const fd = new FormData();
      fd.set("file", ccFile);
      fd.set("mode", mode);
      const res = await fetch("/api/budgeting/cost-centers/import", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        message?: string;
        rowErrors?: ImportRowError[];
        preview?: CostCenterImportPreviewRow[];
        summary?: { skippedExistingCount?: number };
      };
      if (!json.ok) {
        setCcImportError(json.error ?? "Validasi file import gagal.");
        setCcRowErrors(json.rowErrors ?? []);
        setCcPreview(null);
        setCcSkippedExistingCount(0);
        return;
      }
      if (mode === "preview") {
        setCcPreview(json.preview ?? []);
        setCcSkippedExistingCount(json.summary?.skippedExistingCount ?? 0);
        return;
      }
      setCcPreview(null);
      setCcSkippedExistingCount(0);
      setCcFile(null);
      setImportCcModalOpen(false);
      setTab("cost-centers");
      setNotice({
        type: "ok",
        text: json.message ?? "Batch import Cost Center dikirim ke Finance Head.",
      });
      await loadOverview();
    } finally {
      setCcImporting(false);
    }
  };

  // Bagian A2: Tambah Cost Center via Form
  const openAddCostCenterModal = () => {
    setAddUnitName("");
    setAddUnitPagu("");
    setAddUnitAdhoc("");
    setAddSubUnits([]);
    setAddFormError(null);
    setAddModalOpen(true);
  };

  const handleSubmitAddCostCenter = async (e: FormEvent) => {
    e.preventDefault();
    setAddFormError(null);
    setNotice(null);
    setSavingAdd(true);
    try {
      const res = await fetch("/api/budgeting/cost-centers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitName: addUnitName,
          paguAmount: addUnitPagu ? Number(addUnitPagu) : 0,
          adhocAmount: addUnitAdhoc ? Number(addUnitAdhoc) : 0,
          subUnits: addSubUnits.map((su) => ({
            name: su.name,
            paguAmount: su.paguAmount ? Number(su.paguAmount) : 0,
            subSubUnits: su.subSubUnits.map((ssu) => ({
              name: ssu.name,
              paguAmount: ssu.paguAmount ? Number(ssu.paguAmount) : 0,
            })),
          })),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        // Isian form tidak hilang saat validasi gagal (Bagian A2 Step 11a)
        setAddFormError(json.error ?? "Data Cost Center belum valid.");
        return;
      }
      setAddModalOpen(false);
      setNotice({ type: "ok", text: json.message ?? "Batch Cost Center dikirim untuk approval." });
      await loadOverview();
    } catch {
      setAddFormError("Gangguan jaringan saat mengirim form Cost Center.");
    } finally {
      setSavingAdd(false);
    }
  };

  // Bagian B: Edit Cost Center
  const openEditCostCenter = (cc: CostCenter) => {
    setEditTarget(cc);
    setEditOwnName(cc.ownName);
    setEditIsActive(cc.isActive);
    setEditPaguAmount(String(cc.paguAmount ?? 0));
    setEditNotes("");
    setEditNewSubUnits([]);
    setEditNewSubSubUnits([]);
    setEditFormError(null);
  };

  const handleSaveCostCenterEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditFormError(null);
    setNotice(null);
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/budgeting/cost-centers/${editTarget.id}/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposedOwnName: editOwnName,
          proposedIsActive: editIsActive,
          proposedPaguAmount: editPaguAmount !== "" ? Number(editPaguAmount) : (editTarget.paguAmount ?? 0),
          changeNotes: editNotes,
          newSubUnits:
            editTarget.levelType === "UNIT"
              ? editNewSubUnits.map((su) => ({
                  name: su.name,
                  paguAmount: su.paguAmount ? Number(su.paguAmount) : 0,
                  subSubUnits: su.subSubUnits.map((ssu) => ({
                    name: ssu.name,
                    paguAmount: ssu.paguAmount ? Number(ssu.paguAmount) : 0,
                  })),
                }))
              : [],
          newSubSubUnits:
            editTarget.levelType === "SUB_UNIT"
              ? editNewSubSubUnits.map((ssu) => ({
                  name: ssu.name,
                  paguAmount: ssu.paguAmount ? Number(ssu.paguAmount) : 0,
                }))
              : [],
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        // Isian form tidak hilang (Bagian B Step 17a)
        setEditFormError(json.error ?? "Pengajuan edit Cost Center gagal.");
        return;
      }
      setEditTarget(null);
      setNotice({ type: "ok", text: json.message ?? "Dikirim ke Finance Head." });
      await loadOverview();
    } catch {
      setEditFormError("Gangguan jaringan saat mengirim usulan edit.");
    } finally {
      setSavingEdit(false);
    }
  };

  // Bagian C: Import / Update Anggaran Modal (1x import untuk semua Cost Center berstatus Aktif)
  const openImportBudgetModal = (mode: "import" | "update" = "import") => {
    setImpModalMode(mode);
    setImpModalOpen(true);
    setImpFile(null);
    setImpPreview(null);
    setImpRowErrors([]);
    setImpFormError(null);
  };

  const openManualBudgetModal = () => {
    const yr = impYear;
    setManualYear(yr);
    setManualError(null);
    const defaultCc =
      usableCostCenters.find(
        (c) => getEligibleReallocSourcesForTarget({ yr, targetCc: c }).length > 0,
      ) ??
      usableCostCenters[0] ??
      null;
    const defaultCcId = defaultCc?.id ?? "";
    const eligibleSrc = defaultCc
      ? getEligibleReallocSourcesForTarget({ yr, targetCc: defaultCc })
      : [];
    setNewPosTargetCcId(defaultCcId);
    setNewPosType("CAPEX");
    setNewPosQuarter("Q1");
    setNewPosName("");
    setNewPosNotes("");
    setNewPosSources([
      {
        key: makeKey(),
        sourceAllocationId: eligibleSrc[0]?.alloc.id ?? "",
        amount: "",
      },
    ]);
    setManualModalOpen(true);
  };

  const handleManualBudgetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setManualError(null);
    setNotice(null);

    if (!newPosTargetCcId) {
      setManualError("Pilih Cost Center tujuan terlebih dahulu.");
      return;
    }
    if (newPosName.trim().length < 2) {
      setManualError("Nama Anggaran baru wajib diisi (minimal 2 karakter).");
      return;
    }
    if (newPosSources.length === 0) {
      setManualError("Minimal pilih 1 Mata Anggaran sumber.");
      return;
    }
    const payloadSources = [];
    for (let i = 0; i < newPosSources.length; i++) {
      const s = newPosSources[i];
      const amt = Number(s.amount);
      if (!s.sourceAllocationId) {
        setManualError(`Sumber #${i + 1}: Pilih Mata Anggaran sumber terlebih dahulu.`);
        return;
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        setManualError(`Sumber #${i + 1}: Nominal diambil wajib lebih dari 0.`);
        return;
      }
      payloadSources.push({ sourceAllocationId: s.sourceAllocationId, amount: amt });
    }

    setManualSubmitting(true);
    try {
      const res = await fetch("/api/budgeting/reallocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reallocationType: "BUDGET",
          fiscalYear: manualYear,
          sources: payloadSources,
          targetCostCenterId: newPosTargetCcId,
          targetAllocationId: undefined,
          targetBudgetType: newPosType,
          targetBudgetName: newPosName.trim(),
          targetQuarter: newPosQuarter,
          notes: newPosNotes.trim(),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setManualError(json.error ?? "Gagal mengirim pengajuan anggaran baru.");
        return;
      }
      setManualModalOpen(false);
      setTab("imports");
      setNotice({
        type: "ok",
        text: json.message ?? "Pengajuan anggaran baru dikirim ke List Approval Finance Head.",
      });
      await loadOverview();
    } catch {
      setManualError("Gangguan jaringan saat mengirim pengajuan anggaran baru.");
    } finally {
      setManualSubmitting(false);
    }
  };

  const openBudgetReallocModal = () => {
    const yr = impYear;
    const defaultTarget =
      usableCostCenters.find((c) =>
        data.budgetAllocations.some(
          (a) => a.costCenterId === c.id && a.fiscalYear === yr && !isAdhocAllocation(a),
        ),
      ) ??
      usableCostCenters[0] ??
      null;
    const targetRegular = defaultTarget
      ? data.budgetAllocations.filter(
          (a) =>
            a.costCenterId === defaultTarget.id &&
            a.fiscalYear === yr &&
            !isAdhocAllocation(a),
        )
      : [];
    const targetAdhoc = defaultTarget
      ? data.budgetAllocations.find(
          (a) =>
            a.costCenterId === defaultTarget.id &&
            a.fiscalYear === yr &&
            isAdhocAllocation(a),
        )
      : null;
    const defaultTargetAllocId =
      targetRegular[0]?.id ?? targetAdhoc?.id ?? (defaultTarget ? "__TARGET_ADHOC__" : "");
    const defaultIsAdhocTarget =
      defaultTargetAllocId === "__TARGET_ADHOC__" ||
      Boolean(targetAdhoc && defaultTargetAllocId === targetAdhoc.id);
    const eligibleSrcAllocs = defaultTarget
      ? getEligibleReallocSourcesForTarget({
          yr,
          targetCc: defaultTarget,
          excludeAllocId:
            defaultTargetAllocId === "__TARGET_ADHOC__" ? targetAdhoc?.id : defaultTargetAllocId,
        }).filter((item) => !(defaultIsAdhocTarget && item.isOwnCc && item.isAdhoc))
      : [];

    setBudgetReallocYear(yr);
    setBudgetReallocError(null);
    setBudgetReallocTargetCcId(defaultTarget?.id ?? "");
    setBudgetReallocTargetAllocId(defaultTargetAllocId);
    setBudgetReallocSources([
      {
        key: makeKey(),
        sourceAllocationId: eligibleSrcAllocs[0]?.alloc.id ?? "",
        amount: "",
      },
    ]);
    setBudgetReallocNotes("");
    setBudgetReallocOpen(true);
  };

  const handleBudgetReallocSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBudgetReallocError(null);
    setNotice(null);
    if (!budgetReallocTargetCcId) {
      setBudgetReallocError("Pilih Cost Center tujuan terlebih dahulu.");
      return;
    }
    if (!budgetReallocTargetAllocId) {
      setBudgetReallocError("Pilih Mata Anggaran tujuan terlebih dahulu.");
      return;
    }
    if (budgetReallocSources.length === 0) {
      setBudgetReallocError("Minimal pilih 1 Mata Anggaran sumber.");
      return;
    }
    const payloadSources = [];
    for (let i = 0; i < budgetReallocSources.length; i++) {
      const s = budgetReallocSources[i];
      const amt = Number(s.amount);
      if (!s.sourceAllocationId) {
        setBudgetReallocError(`Sumber #${i + 1}: Pilih Mata Anggaran sumber terlebih dahulu.`);
        return;
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        setBudgetReallocError(`Sumber #${i + 1}: Nominal pemotongan wajib lebih dari 0.`);
        return;
      }
      payloadSources.push({ sourceAllocationId: s.sourceAllocationId, amount: amt });
    }

    const targetAlloc =
      budgetReallocTargetAllocId === "__TARGET_ADHOC__"
        ? null
        : data.budgetAllocations.find((a) => a.id === budgetReallocTargetAllocId);
    const isTargetAdhoc =
      budgetReallocTargetAllocId === "__TARGET_ADHOC__" ||
      Boolean(targetAlloc && isAdhocAllocation(targetAlloc));

    setBudgetReallocSubmitting(true);
    try {
      const res = await fetch("/api/budgeting/reallocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reallocationType: "BUDGET",
          fiscalYear: budgetReallocYear,
          sources: payloadSources,
          targetCostCenterId: budgetReallocTargetCcId,
          targetAllocationId: targetAlloc?.id ?? undefined,
          targetBudgetType: isTargetAdhoc
            ? "ADHOC"
            : targetAlloc?.budgetType === "OPEX"
              ? "OPEX"
              : "CAPEX",
          targetBudgetName: isTargetAdhoc ? "Ad-hoc" : (targetAlloc?.budgetName ?? ""),
          targetQuarter: isTargetAdhoc ? "Q1" : (targetAlloc?.implementationQuarter ?? "Q1"),
          notes: budgetReallocNotes.trim(),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setBudgetReallocError(json.error ?? "Gagal mengirim pengajuan realokasi anggaran.");
        return;
      }
      setBudgetReallocOpen(false);
      setTab("imports");
      setNotice({
        type: "ok",
        text: json.message ?? "Pengajuan Realokasi Anggaran dikirim ke List Approval Finance Head.",
      });
      await loadOverview();
    } catch {
      setBudgetReallocError("Gangguan jaringan saat mengirim pengajuan realokasi anggaran.");
    } finally {
      setBudgetReallocSubmitting(false);
    }
  };

  const handleBudgetImport = async (mode: "preview" | "submit") => {
    if (!impFile) {
      setImpFormError("Pilih file Excel (.xlsx) anggaran terlebih dahulu.");
      return;
    }
    setNotice(null);
    setImpFormError(null);
    setImpRowErrors([]);
    setImpSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("fiscalYear", String(impYear));
      fd.set("file", impFile);
      fd.set("mode", mode);
      const res = await fetch("/api/budgeting/imports", { method: "POST", body: fd });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        message?: string;
        rowErrors?: ImportRowError[];
        preview?: BudgetPreview;
      };
      if (!json.ok) {
        setImpFormError(json.error ?? "Validasi file anggaran gagal.");
        setImpRowErrors(json.rowErrors ?? []);
        setImpPreview(null);
        return;
      }
      if (mode === "preview") {
        setImpPreview(json.preview ?? null);
        return;
      }
      setImpPreview(null);
      setImpFile(null);
      setImpModalOpen(false);
      setTab("imports");
      setNotice({
        type: "ok",
        text: json.message ?? "Import anggaran dikirim untuk approval Finance Head.",
      });
      await loadOverview();
    } finally {
      setImpSubmitting(false);
    }
  };

  const toggleAllocMenu = (alloc: BudgetAllocation, triggerEl: HTMLButtonElement) => {
    setOpenAllocMenu((prev) => {
      if (prev?.alloc.id === alloc.id) return null;
      const rect = triggerEl.getBoundingClientRect();
      const openUp = window.innerHeight - rect.bottom < 160;
      return {
        alloc,
        top: openUp ? rect.top - 6 : rect.bottom + 6,
        right: Math.max(8, window.innerWidth - rect.right),
        openUp,
      };
    });
  };

  const openEditAllocModal = (alloc: BudgetAllocation) => {
    if (alloc.budgetType === "ADHOC") return;
    setEditAllocTarget(alloc);
    setEditAllocType(alloc.budgetType);
    setEditAllocName(alloc.budgetName);
    setEditAllocQuarter(alloc.implementationQuarter ?? "Q1");
    setEditAllocError(null);
  };

  const handleEditAllocSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editAllocTarget || editAllocTarget.budgetType === "ADHOC") return;
    setEditAllocError(null);
    setNotice(null);

    if (editAllocName.trim().length < 2) {
      setEditAllocError("Nama Anggaran wajib diisi (minimal 2 karakter).");
      return;
    }

    setEditAllocSubmitting(true);
    try {
      const res = await fetch(`/api/budgeting/allocations/${editAllocTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          budgetType: editAllocType,
          budgetName: editAllocName.trim(),
          implementationQuarter: editAllocQuarter,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setEditAllocError(json.error ?? "Gagal memperbarui mata anggaran.");
        return;
      }
      setEditAllocTarget(null);
      setNotice({ type: "ok", text: json.message ?? "Mata anggaran berhasil diperbarui." });
      await loadOverview();
    } catch {
      setEditAllocError("Gangguan jaringan saat memperbarui mata anggaran.");
    } finally {
      setEditAllocSubmitting(false);
    }
  };

  const handleDeleteAllocConfirm = async () => {
    if (!deleteAllocTarget) return;
    setDeleteAllocError(null);
    setNotice(null);
    setDeleteAllocSubmitting(true);
    try {
      const res = await fetch(`/api/budgeting/allocations/${deleteAllocTarget.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setDeleteAllocError(json.error ?? "Gagal menghapus mata anggaran.");
        return;
      }
      setDeleteAllocTarget(null);
      setNotice({ type: "ok", text: json.message ?? "Mata anggaran berhasil dihapus." });
      await loadOverview();
    } catch {
      setDeleteAllocError("Gangguan jaringan saat menghapus mata anggaran.");
    } finally {
      setDeleteAllocSubmitting(false);
    }
  };

  const isSuperAdmin = data.userRoles.includes("SUPER_ADMIN");
  const isFinanceTeam = data.userRoles.includes("FINANCE_TEAM") || isSuperAdmin;
  const isFinanceHead = data.userRoles.includes("FINANCE_HEAD");
  const isRequestor = data.userRoles.includes("REQUESTOR") || isSuperAdmin;
  const canViewFinanceTabs = isFinanceTeam || isFinanceHead;
  const canViewHoldTab = isRequestor || isFinanceHead;

  const activeCostCenterCount = data.costCenters.filter(
    (c) => c.approvalStatus === "ACTIVE" && c.isActive,
  ).length;

  const tabs: { id: BudgetingTab; label: string }[] = [
    ...(canViewFinanceTabs && !isRequestor
      ? [
          { id: "cost-centers" as const, label: `Master Cost Center (${data.costCenters.length})` },
          { id: "imports" as const, label: "Import Data Anggaran" },
          ...(canViewHoldTab
            ? [{ id: "holds" as const, label: `Daftar Budget Hold (${data.budgetPlans.length})` }]
            : []),
        ]
      : [
          ...(canViewFinanceTabs
            ? [
                {
                  id: "cost-centers" as const,
                  label: `Master Cost Center (${data.costCenters.length})`,
                },
                { id: "imports" as const, label: "Import Data Anggaran" },
              ]
            : []),
          ...(isRequestor
            ? [{ id: "monitoring" as const, label: "Buat Rencana Belanja" }]
            : []),
          ...(canViewHoldTab
            ? [
                {
                  id: "holds" as const,
                  label: isRequestor
                    ? `Budget Hold & Pembatalan (${data.budgetPlans.length})`
                    : `Daftar Budget Hold (${data.budgetPlans.length})`,
                },
              ]
            : []),
        ]),
  ];

  const activeTab: BudgetingTab =
    tab && tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id ?? "monitoring");

  // Ringkasan Akumulasi Bottom-Up (Sub sub-unit -> Sub-unit -> Unit -> Total Perusahaan)
  const rollupYear = activeTab === "monitoring" ? selectedYear : impYear;
  const companyRollup = computeBudgetRollupSummary({
    costCenters: data.costCenters as unknown as Parameters<typeof computeBudgetRollupSummary>[0]["costCenters"],
    budgetAllocations: data.budgetAllocations as unknown as Parameters<typeof computeBudgetRollupSummary>[0]["budgetAllocations"],
    fiscalYear: rollupYear,
  });

  const rollupNodeById = new Map<string, BudgetRollupNode>();
  const indexRollupNodes = (n: BudgetRollupNode) => {
    rollupNodeById.set(n.costCenterId, n);
    for (const c of n.children) indexRollupNodes(c);
  };
  for (const u of companyRollup.units) indexRollupNodes(u);

  const masterHierarchyRows: { cc: CostCenter; depth: number; childCount: number }[] = [];
  const expandableMasterIds: string[] = [];
  {
    const childrenByParent = new Map<string, CostCenter[]>();
    const roots: CostCenter[] = [];
    for (const cc of data.costCenters) {
      if (cc.parentCostCenterId && ccMap.has(cc.parentCostCenterId)) {
        const list = childrenByParent.get(cc.parentCostCenterId) ?? [];
        list.push(cc);
        childrenByParent.set(cc.parentCostCenterId, list);
      } else {
        roots.push(cc);
      }
    }
    for (const [parentId, kids] of childrenByParent.entries()) {
      if (kids.length > 0) expandableMasterIds.push(parentId);
    }
    const visited = new Set<string>();
    const walk = (cc: CostCenter, depth: number) => {
      if (visited.has(cc.id)) return;
      visited.add(cc.id);
      const kids = (childrenByParent.get(cc.id) ?? []).sort((a, b) =>
        a.code.localeCompare(b.code),
      );
      masterHierarchyRows.push({ cc, depth, childCount: kids.length });
      if (kids.length > 0 && expandedCcIds.has(cc.id)) {
        for (const kid of kids) walk(kid, depth + 1);
      }
    };
    for (const r of roots.sort((a, b) => a.code.localeCompare(b.code))) walk(r, 0);
  }

  const allMasterExpanded =
    expandableMasterIds.length > 0 &&
    expandableMasterIds.every((id) => expandedCcIds.has(id));

  const toggleMasterFolder = (id: string) => {
    setExpandedCcIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllMasterFolders = () => {
    if (allMasterExpanded) {
      setExpandedCcIds(new Set());
    } else {
      setExpandedCcIds(new Set(expandableMasterIds));
    }
  };

  const showMasterActions = activeTab === "cost-centers";
  const yearAllocs = data.budgetAllocations.filter((a) => a.fiscalYear === rollupYear);
  const totalPaguAnggaran = companyRollup.companyEffectivePagu;
  const totalAnggaranSisa = companyRollup.companyEffectiveRemaining;
  const totalAnggaranTerpakai = Math.max(
    yearAllocs.reduce((sum, a) => sum + a.realizedAmount, 0),
    data.budgetPlans
      .filter((p) => p.plannedYear === rollupYear && p.status === "PR_APPROVED")
      .reduce((sum, p) => sum + p.estimatedAmount, 0),
  );

  const companyRollupSection = (
    <section className="surface-card overflow-hidden">
      <div className="space-y-3.5 border-b border-border bg-subtle/50 px-5 py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-ink">
              {showMasterActions
                ? `Master Cost Center (Tahun ${rollupYear})`
                : `Ringkasan Anggaran Perusahaan & Per Unit (Tahun ${rollupYear})`}
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {showMasterActions
                ? "Struktur hierarki Unit, Sub-unit, dan Sub sub-unit Cost Center perusahaan."
                : "Total anggaran tiap Unit otomatis dihitung dari pagu sendiri ditambah seluruh Sub-unit & Sub sub-unit di bawahnya."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-5 lg:justify-end">
            <div className="lg:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted whitespace-nowrap">
                Total Pagu Anggaran
              </p>
              <p className="mt-0.5 font-mono text-lg font-bold text-success tabular-nums-strict whitespace-nowrap">
                <AnimatedIDR value={totalPaguAnggaran} />
              </p>
            </div>
            <div className="border-l border-border pl-5 lg:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted whitespace-nowrap">
                Total Anggaran Sisa
              </p>
              <p
                className={`mt-0.5 font-mono text-lg font-bold tabular-nums-strict whitespace-nowrap ${
                  totalAnggaranSisa < 0 ? "text-danger" : "text-brand"
                }`}
              >
                <AnimatedIDR value={totalAnggaranSisa} />
              </p>
            </div>
            <div className="border-l border-border pl-5 lg:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted whitespace-nowrap">
                Total Anggaran Terpakai
              </p>
              <p className="mt-0.5 font-mono text-lg font-bold text-warning tabular-nums-strict whitespace-nowrap">
                <AnimatedIDR value={totalAnggaranTerpakai} />
              </p>
            </div>
          </div>
        </div>
        {showMasterActions && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
            {expandableMasterIds.length > 0 && (
              <button
                type="button"
                onClick={toggleAllMasterFolders}
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle"
              >
                {allMasterExpanded ? (
                  <CaretDown size={13} weight="bold" aria-hidden="true" />
                ) : (
                  <CaretRight size={13} weight="bold" aria-hidden="true" />
                )}
                <span>{allMasterExpanded ? "Tutup Semua" : "Buka Semua"}</span>
              </button>
            )}
            {canViewFinanceTabs && data.costCenters.length > 0 && (
              <a
                href={`/api/budgeting/export?type=cost-centers&year=${rollupYear}&format=xlsx`}
                title="Ekspor struktur Master Cost Center dalam format Excel (.xlsx)"
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-success/60 bg-success-bg px-3 text-xs font-semibold text-success transition-colors hover:bg-success hover:text-white"
              >
                <DownloadSimple size={14} weight="bold" aria-hidden="true" />
                <span>Ekspor Struktur (.xlsx)</span>
              </a>
            )}
            {isFinanceTeam && (
              <>
                <button
                  type="button"
                  onClick={openImportCostCenterModal}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-brand bg-brand-subtle px-3 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                >
                  <UploadSimple size={14} weight="bold" aria-hidden="true" />
                  <span>Import Cost Center</span>
                </button>
                <button
                  type="button"
                  onClick={openAddCostCenterModal}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-brand px-3 text-xs font-semibold text-brand-fg hover:bg-brand-hover"
                >
                  <Plus size={14} weight="bold" aria-hidden="true" />
                  <span>Tambah Cost Center</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {masterHierarchyRows.length === 0 ? (
        <div className="p-8 text-center text-sm text-ink-secondary">
          Belum ada data Master Cost Center. Klik &quot;Tambah Cost Center&quot; atau lakukan Import Excel (.xlsx) di atas.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table
            className={`w-full border-collapse text-left text-xs ${
              showMasterActions ? "min-w-[540px]" : "min-w-[780px]"
            }`}
          >
            <thead>
              <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                <th className="px-4 py-2.5 align-top">Unit / Sub-unit / Sub sub-unit</th>
                {!showMasterActions && (
                  <>
                    <th className="px-4 py-2.5 text-right align-top">
                      <div>Pagu Sendiri</div>
                      <div className="text-[10px] font-normal text-ink-muted">Khusus level ini</div>
                    </th>
                    <th className="px-4 py-2.5 text-right align-top">
                      <div>Total dari Bawahan</div>
                      <div className="text-[10px] font-normal text-ink-muted">Sub unit dan sub sub unit dibawahnya</div>
                    </th>
                    <th className="px-4 py-2.5 text-right align-top">
                      <div>Total Pagu</div>
                      <div className="text-[10px] font-normal text-ink-muted">Sendiri + Bawahan</div>
                    </th>
                    <th className="px-4 py-2.5 text-right align-top">
                      <div>Sisa Tersedia</div>
                      <div className="text-[10px] font-normal text-ink-muted">Belum terpakai / di-hold</div>
                    </th>
                  </>
                )}
                {showMasterActions && (
                  <>
                    <th className="px-4 py-2.5 align-top">Status</th>
                    {(isFinanceTeam || isSuperAdmin) && (
                      <th className="px-4 py-2.5 text-right align-top">Aksi</th>
                    )}
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {masterHierarchyRows.map(({ cc, depth, childCount }) => {
                const node = rollupNodeById.get(cc.id);
                const ownPagu = node?.ownEffectivePagu ?? Math.max(0, Number(cc.paguAmount ?? 0));
                const childrenPagu = node?.childrenEffectivePagu ?? 0;
                const rollupPagu = node?.rollupEffectivePagu ?? ownPagu;
                const rollupPaguRemaining = node?.rollupEffectiveRemaining ?? 0;
                const hasPendingEdit = pendingEditSet.has(cc.id);
                const hasPendingAncestor = pendingAncestorEditSet.has(cc.id);
                const hasPendingDescendant = pendingDescendantEditSet.has(cc.id);
                const hasPendingDeact = pendingDeactSet.has(cc.id);
                const editDisabled =
                  cc.approvalStatus !== "ACTIVE" ||
                  hasPendingEdit ||
                  hasPendingAncestor ||
                  hasPendingDescendant;
                const hasChildren = childCount > 0;
                const isExpanded = expandedCcIds.has(cc.id);

                return (
                  <tr
                    key={cc.id}
                    onClick={hasChildren ? () => toggleMasterFolder(cc.id) : undefined}
                    className={`${
                      depth === 0
                        ? "bg-subtle/30 font-semibold"
                        : depth === 1
                          ? "bg-panel"
                          : "bg-panel text-ink-secondary"
                    } ${hasChildren ? "cursor-pointer transition-colors hover:bg-subtle/60" : ""}`}
                  >
                    <td className="px-4 py-2.5">
                      <div
                        style={{ paddingLeft: `${depth * 22}px` }}
                        className="flex items-center gap-2"
                      >
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-ink-muted">
                          {hasChildren ? (
                            isExpanded ? (
                              <CaretDown size={13} weight="bold" aria-hidden="true" />
                            ) : (
                              <CaretRight size={13} weight="bold" aria-hidden="true" />
                            )
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-full bg-border-strong" />
                          )}
                        </span>
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] ${
                            hasChildren
                              ? "bg-brand-subtle text-brand"
                              : "bg-subtle text-ink-muted"
                          }`}
                        >
                          {hasChildren && isExpanded ? (
                            <FolderOpen size={14} weight="duotone" aria-hidden="true" />
                          ) : (
                            <Folder size={14} weight="duotone" aria-hidden="true" />
                          )}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-brand">
                          {cc.code}
                        </span>
                        <span className="text-ink">{cc.ownName}</span>
                      </div>
                    </td>
                    {!showMasterActions && (
                      <>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums-strict whitespace-nowrap">
                          {formatIDR(ownPagu)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums-strict text-ink-secondary whitespace-nowrap">
                          {childCount > 0 ? formatIDR(childrenPagu) : "-"}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                          {formatIDR(rollupPagu)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap ${
                            rollupPaguRemaining > 0
                              ? "text-success"
                              : rollupPaguRemaining < 0
                                ? "text-danger"
                                : "text-ink-muted"
                          }`}
                        >
                          {formatIDR(rollupPaguRemaining)}
                        </td>
                      </>
                    )}
                    {showMasterActions && (
                      <>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1">
                            {cc.approvalStatus === "PENDING_APPROVAL" ? (
                              <span className="inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 text-[11px] font-semibold text-warning">
                                Menunggu Approval
                              </span>
                            ) : cc.isActive ? (
                              <span className="inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-[11px] font-semibold text-success">
                                Aktif
                              </span>
                            ) : (
                              <span className="inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-[11px] font-semibold text-danger">
                                Nonaktif
                              </span>
                            )}
                            {hasPendingEdit && (
                              <span className="inline-flex rounded-[4px] bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                Menunggu Edit
                              </span>
                            )}
                            {!hasPendingEdit && hasPendingDeact && (
                              <span className="inline-flex rounded-[4px] bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                Induk Diusulkan Nonaktif
                              </span>
                            )}
                          </div>
                        </td>
                        {(isFinanceTeam || isSuperAdmin) && (
                          <td
                            className="px-4 py-2.5 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-2.5">
                              {isFinanceTeam && (
                                <button
                                  type="button"
                                  disabled={editDisabled}
                                  title={
                                    cc.approvalStatus !== "ACTIVE"
                                      ? "Tunggu approval Finance Head terlebih dahulu"
                                      : hasPendingEdit || hasPendingAncestor || hasPendingDescendant
                                        ? "Ada usulan edit yang sedang menunggu approval pada CC ini, induk, atau turunannya"
                                        : "Edit Cost Center & tambah turunan"
                                  }
                                  onClick={() => openEditCostCenter(cc)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <PencilSimple size={14} aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                              )}
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleAdminDelete(
                                      "COST_CENTER",
                                      cc.id,
                                      `Cost Center ${cc.code} (${cc.name}) beserta turunannya`,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-danger hover:underline"
                                >
                                  <Trash size={14} aria-hidden="true" />
                                  <span>Hapus</span>
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  const handleResetDemoBudgeting = async () => {
    if (
      !window.confirm(
        "Hapus seluruh data dummy Cost Center & Anggaran lama, lalu ganti dengan data dummy baru (Divisi IT Rp 5 M + Divisi Operasional Rp 3 M = Total Perusahaan Rp 8 M) untuk testing user?",
      )
    ) {
      return;
    }
    setNotice(null);
    setResettingDemo(true);
    try {
      const res = await fetch("/api/admin/seed-budgeting-demo", { method: "POST" });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal mereset data dummy budgeting." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Data dummy budgeting baru berhasil dimuat." });
      await loadOverview();
    } catch {
      setNotice({ type: "err", text: "Gangguan jaringan saat mereset data dummy." });
    } finally {
      setResettingDemo(false);
    }
  };

  const handleAdminDelete = async (
    entityType: "COST_CENTER" | "COST_CENTER_BATCH" | "BUDGET_PLAN" | "BUDGET_IMPORT_BATCH",
    id: string,
    label: string,
  ) => {
    if (!window.confirm(`Hapus ${label}? Tindakan ini dicatat di Audit Trail.`)) return;
    setNotice(null);
    const res = await fetch("/api/admin/records", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityType, id }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal menghapus data." });
      return;
    }
    setNotice({ type: "ok", text: json.message ?? "Data berhasil dihapus." });
    await loadOverview();
  };

  // Track used codes for live hierarchical preview in Modal A2
  const addPreviewUsedCodes = new Set(data.costCenters.map((c) => c.code.toUpperCase()));
  addPreviewUsedCodes.add(data.meta.nextCostCenterCode.toUpperCase());

  return (
    <div className="w-full space-y-6">
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Repository Budgeting
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Pengelolaan Master Cost Center berjenjang (Unit / Sub-unit / Sub sub-unit, kode otomatis, approval Finance Head), Import Anggaran, dan Budget Hold real-time.
        </p>
      </div>

      {notice && (
        <div
          role={notice.type === "err" ? "alert" : "status"}
          className={
            notice.type === "err"
              ? "calpadia-toast-in flex items-center gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger"
              : "calpadia-toast-in flex items-center gap-2 rounded-[6px] border border-success/40 bg-success-bg px-4 py-3 text-sm text-success"
          }
        >
          {notice.type === "err" ? (
            <WarningCircle size={18} weight="fill" aria-hidden="true" />
          ) : (
            <CheckCircle size={18} weight="fill" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Menu Repository Budgeting" className="tab-strip">
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className="tab-btn"
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && (
            <button
              type="button"
              disabled={resettingDemo}
              onClick={() => void handleResetDemoBudgeting()}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 text-xs font-semibold text-danger hover:opacity-90 disabled:opacity-50"
            >
              <Trash size={14} aria-hidden="true" />
              <span>{resettingDemo ? "Mereset..." : "Reset & Isi Dummy Baru"}</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: MONITORING & AJUKAN PENGGUNAAN BUDGET (BAGIAN D) */}
      {activeTab === "monitoring" && (
        <div className="space-y-6">
          {usableCostCenters.length === 0 ? (
            isFinanceTeam ? (
              <section className="surface-card overflow-hidden">
                <div className="border-b border-border bg-subtle/60 px-6 py-5">
                  <h2 className="text-lg font-semibold text-ink">
                    Mulai Pengaturan Anggaran Cost Center
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm text-ink-secondary">
                    Belum ada Cost Center berstatus Aktif yang tersedia untuk pengajuan budget. Ikuti alur di bawah ini untuk mengaktifkan Master Cost Center dan Data Anggaran.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-3">
                  <div className="rounded-[10px] border border-border bg-subtle/40 p-4">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] bg-brand-subtle font-mono text-xs font-semibold text-brand">
                      01
                    </span>
                    <h3 className="mt-3 text-sm font-semibold text-ink">Tambah / Import Cost Center</h3>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      Tambahkan Cost Center (Unit / Sub-unit / Sub sub-unit) via Form atau Import Excel (.xlsx). Kode CC dibuat otomatis oleh sistem dan dikirim ke Finance Head.
                    </p>
                    <div className="mt-4 flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={openImportCostCenterModal}
                        className="btn-primary h-9 w-full px-3 text-xs"
                      >
                        Import Cost Center
                      </button>
                      <button
                        type="button"
                        onClick={openAddCostCenterModal}
                        className="btn-secondary h-9 w-full px-3 text-xs"
                      >
                        Tambah Cost Center via Form
                      </button>
                    </div>
                  </div>

                  <div className="rounded-[10px] border border-border bg-subtle/40 p-4">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] bg-brand-subtle font-mono text-xs font-semibold text-brand">
                      02
                    </span>
                    <h3 className="mt-3 text-sm font-semibold text-ink">Approval Finance Head</h3>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      Satu kali submit = satu batch = satu approval Finance Head. Cost Center baru dapat dipakai setelah berstatus Aktif.
                    </p>
                    {isSuperAdmin && (
                      <a
                        href="/approvals"
                        className="btn-secondary mt-4 h-9 w-full px-3 text-xs"
                      >
                        Buka List Approval
                      </a>
                    )}
                  </div>

                  <div className="rounded-[10px] border border-border bg-subtle/40 p-4">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] bg-brand-subtle font-mono text-xs font-semibold text-brand">
                      03
                    </span>
                    <h3 className="mt-3 text-sm font-semibold text-ink">Import &amp; Aktivasi Anggaran</h3>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      Unggah alokasi CapEx/OpEx tahunan untuk Cost Center Aktif, lalu setujui di List Approval agar siap digunakan untuk Budget Hold.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab("imports")}
                      className="btn-secondary mt-4 h-9 w-full px-3 text-xs"
                    >
                      Buka Import Anggaran
                    </button>
                  </div>
                </div>
              </section>
            ) : (
              <section className="surface-card p-6 text-center">
                <h2 className="text-base font-semibold text-ink">
                  Belum Ada Cost Center Aktif Tersedia
                </h2>
                <p className="mx-auto mt-1 max-w-xl text-sm text-ink-secondary">
                  Saat ini belum ada Cost Center berstatus Aktif (tanpa usulan penonaktifan) untuk pengajuan anggaran. Hubungi Tim Finance untuk menyiapkan Master Cost Center dan Data Anggaran.
                </p>
              </section>
            )
          ) : (
            <div className="space-y-6">
              {canViewFinanceTabs && companyRollupSection}

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Kiri: Ringkasan Ledger Anggaran + Histori Mutasi */}
              <div className={isRequestor ? "space-y-6 lg:col-span-7" : "space-y-6 lg:col-span-12"}>
                <section className="surface-card p-5">
                  <div className="border-b border-border pb-3">
                    <h2 className="text-base font-semibold text-ink">Ringkasan Anggaran Cost Center</h2>
                    <p className="text-xs text-ink-muted">
                      Hanya menampilkan Cost Center berstatus Aktif tanpa usulan penonaktifan. Sisa Anggaran dihitung terpisah untuk CapEx dan OpEx.
                    </p>
                  </div>

                  {/* Bar Filter Cost Center & Tahun */}
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-8">
                      <label className="field-label">Cost Center Aktif</label>
                      <SearchableCostCenterSelect
                        value={selectedCcId}
                        options={usableCostCenters.map((cc) => ({
                          id: cc.id,
                          code: cc.code,
                          name: cc.name,
                          levelType: cc.levelType,
                        }))}
                        onChange={(nextId) => {
                          setSelectedCcId(nextId);
                          setSelectedAllocId("");
                          setPlanAdhocAmount("");
                        }}
                        placeholder="Pilih Cost Center Aktif..."
                        searchPlaceholder="Cari kode atau nama Cost Center..."
                        emptyMessage="Cost Center tidak ditemukan."
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label htmlFor="mon-year" className="field-label">Tahun Fiskal</label>
                      <input
                        id="mon-year"
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={selectedYear ? String(selectedYear) : ""}
                        onChange={(e) => {
                          const d = e.target.value.replace(/\D/g, "").slice(0, 4);
                          setSelectedYear(d ? Number(d) : 0);
                        }}
                        className="field-control-sm font-mono"
                      />
                    </div>
                  </div>

                  {/* Pilihan CapEx / OpEx beserta Sisa Anggaran Reguler & Ad-hoc masing-masing (Bagian D Poin 9 & 10) */}
                  <div className="mt-3 grid grid-cols-2 gap-3" role="radiogroup" aria-label="Pilih Jenis Anggaran">
                    {(["OPEX", "CAPEX"] as const).map((bType) => {
                      const active = selectedType === bType;
                      const rem = bType === "OPEX" ? opexRemaining : capexRemaining;
                      const adhocRem = bType === "OPEX" ? opexAdhocRemaining : capexAdhocRemaining;
                      return (
                        <button
                          key={bType}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setSelectedType(bType);
                            setSelectedAllocId("");
                          }}
                          className={`rounded-[6px] border px-3.5 py-2.5 text-left transition-colors ${
                            active
                              ? "border-brand bg-brand-subtle/70 ring-1 ring-brand/30"
                              : "border-border bg-subtle/40 hover:bg-subtle"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-semibold text-ink">{bType}</span>
                            {active && (
                              <span className="rounded-[4px] bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-brand-fg">
                                Dipilih
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[11px] text-ink-muted">Sisa Anggaran (Excel)</p>
                          <p
                            className={`font-mono text-sm font-semibold tabular-nums-strict ${
                              rem === null ? "text-ink-muted" : rem > 0 ? "text-success" : "text-danger"
                            }`}
                          >
                            {rem === null ? "Belum diaktifkan" : formatIDR(rem)}
                          </p>
                          <div className="mt-2 flex items-center justify-between border-t border-border/70 pt-1.5 text-[11px]">
                            <span className="font-medium text-warning">Anggaran Ad-hoc:</span>
                            <span className="font-mono font-semibold text-ink tabular-nums-strict">
                              {adhocRem === null ? "Belum ada" : formatIDR(adhocRem)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Tabel Pos Nama Anggaran (dari Excel) + Ad-hoc untuk CC & Jenis terpilih */}
                  {(activeRegularAllocs.length > 0 || activeAdhocAllocs.length > 0) && (
                    <div className="mt-4 overflow-hidden rounded-[6px] border border-border">
                      <div className="border-b border-border bg-subtle/60 px-3.5 py-2 text-[11px] font-semibold text-ink-secondary">
                        Daftar Nama Anggaran {selectedType} {selectedYear} (klik baris untuk memilih di form)
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-border bg-subtle/30 text-[11px] font-semibold text-ink-muted">
                              <th className="px-3 py-2">Nama Anggaran</th>
                              <th className="px-3 py-2 text-center">Kuartal</th>
                              <th className="px-3 py-2 text-right">Alokasi Excel</th>
                              <th className="px-3 py-2 text-right">Sisa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {activeRegularAllocs.map((a) => {
                              const rem = Math.max(0, a.allocatedAmount - a.realizedAmount - a.heldAmount);
                              const isSelected = effectiveAllocId === a.id;
                              const lockPlan = pendingSubmitPlanByAllocId.get(a.id);
                              return (
                                <tr
                                  key={a.id}
                                  onClick={() => setSelectedAllocId(a.id)}
                                  className={`cursor-pointer transition-colors ${
                                    isSelected
                                      ? "bg-brand-subtle/60"
                                      : lockPlan
                                        ? "bg-warning-bg/25 hover:bg-warning-bg/40"
                                        : "hover:bg-subtle/50"
                                  }`}
                                >
                                  <td className="px-3 py-2 font-medium text-ink">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span>{a.budgetName}</span>
                                      {isSelected && (
                                        <span className="rounded-[4px] bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-brand-fg">
                                          Aktif
                                        </span>
                                      )}
                                      {lockPlan && (
                                        <span className="rounded-[4px] border border-warning/40 bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                          Budget On Hold · Dalam Pembuatan Rencana Belanja
                                        </span>
                                      )}
                                    </div>
                                    {lockPlan && (
                                      <p className="mt-0.5 text-[10px] font-normal text-warning">
                                        Dipakai oleh {lockPlan.createdByName ?? "Requestor"} ({lockPlan.planCode}: {lockPlan.title})
                                      </p>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-center font-mono text-ink-secondary">
                                    {a.implementationQuarter ?? "Q1"}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums-strict text-ink-secondary whitespace-nowrap">
                                    {formatIDR(a.allocatedAmount)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict text-success whitespace-nowrap">
                                    {formatIDR(rem)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {!matchingAlloc ? (
                    <p className="py-6 text-sm text-ink-secondary">
                      Anggaran {selectedType} tahun {selectedYear} untuk Cost Center ini belum diaktifkan. Silakan import anggaran dan setujui di List Approval.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-4">
                      <BudgetUtilizationMeter
                        label={
                          selectedRegularAlloc
                            ? `Utilisasi Anggaran ${selectedRegularAlloc.budgetName}`
                            : `Utilisasi Anggaran ${selectedType} ${selectedYear}`
                        }
                        limitAmount={allocatedAmt}
                        baseUsedAmount={realizedAmt}
                        heldAmount={heldAmt}
                        incomingAmount={0}
                        baseLabel="Anggaran Terpakai"
                        heldLabel="Budget On Hold"
                        incomingLabel="Simulasi Pengajuan Baru"
                        limitLabel="Nilai Mata Anggaran"
                      />
                      <dl className="ledger-rule divide-y divide-border text-sm">
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-ink-secondary">Nilai Mata Anggaran Aktif</dt>
                          <dd className="tabular-nums-strict font-mono font-medium text-ink">{formatIDR(allocatedAmt)}</dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-ink-secondary">Anggaran Terpakai</dt>
                          <dd className="tabular-nums-strict font-mono text-ink-secondary">{formatIDR(realizedAmt)}</dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-ink-secondary">Budget On Hold</dt>
                          <dd className="tabular-nums-strict font-mono font-medium text-warning">{formatIDR(heldAmt)}</dd>
                        </div>
                        <div className="flex items-center justify-between bg-subtle/60 px-2 py-3">
                          <dt className="font-semibold text-ink">Sisa Anggaran Real-Time</dt>
                          <dd className="tabular-nums-strict font-mono text-lg font-semibold text-success">
                            {formatIDR(remainingAmt)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  )}
                </section>

                <section className="rounded-[6px] border border-border bg-panel">
                  <div className="border-b border-border px-5 py-3.5">
                    <h2 className="text-sm font-semibold text-ink">Histori Mutasi Penggunaan Anggaran</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                          <th className="px-4 py-2.5">Waktu</th>
                          <th className="px-4 py-2.5">Cost Center / Mutasi</th>
                          <th className="px-4 py-2.5 text-right">Delta</th>
                          <th className="px-4 py-2.5 text-right">Saldo Setelah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {data.budgetLedgerHistories.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-4 py-8 text-center text-ink-secondary">
                              Belum ada histori mutasi anggaran.
                            </td>
                          </tr>
                        ) : (
                          data.budgetLedgerHistories.slice(0, 12).map((row) => (
                            <tr key={row.id}>
                              <td className="px-4 py-2.5 font-mono text-ink-muted whitespace-nowrap">
                                {formatDateTimeID(row.createdAt)}
                              </td>
                              <td className="px-4 py-2.5">
                                <span className="font-mono font-semibold text-brand">
                                  {row.costCenterCode} ({row.budgetType} · {row.movementType})
                                </span>
                                <p className="text-ink-secondary">{row.notes}</p>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums-strict whitespace-nowrap">
                                <span className={row.amountDelta < 0 ? "text-warning" : "text-success"}>
                                  {row.amountDelta >= 0 ? `+${formatIDR(row.amountDelta)}` : formatIDR(row.amountDelta)}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                                {formatIDR(row.balanceAfter)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              {/* Kanan: Form Ajukan Penggunaan Budget (Khusus Requestor / Super Admin) */}
              {isRequestor && (
              <section className="surface-card h-fit border-t-[3px] border-t-brand p-5 lg:col-span-5">
                <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
                  <div>
                    <h2 className="text-base font-semibold text-ink">Buat Rencana Belanja</h2>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      Pilih Nama Anggaran yang tersedia. Nominal melebihi mata anggaran dapat mengambil Sisa Ad-hoc (approval di tahap PR).
                    </p>
                  </div>
                  <span className="page-eyebrow shrink-0">{selectedType} {selectedYear}</span>
                </div>
                <form onSubmit={handleSubmitPlan} className="mt-4 space-y-4">
                  <div>
                    <label className="field-label">
                      Nama Anggaran (dari Tabel Excel) <span className="text-danger">*</span>
                    </label>
                    <SearchableCostCenterSelect
                      value={effectiveAllocId}
                      disabled={activeRegularAllocs.length === 0}
                      options={activeRegularAllocs.map((a) => {
                        const rem = Math.max(0, a.allocatedAmount - a.realizedAmount - a.heldAmount);
                        const lockPlan = pendingSubmitPlanByAllocId.get(a.id);
                        return {
                          id: a.id,
                          code: a.uid ?? `${a.budgetType} · ${a.implementationQuarter ?? "Q1"}`,
                          name: a.budgetName,
                          badgeLabel: lockPlan ? "On Hold" : (a.implementationQuarter ?? "Q1"),
                          sublabel: lockPlan
                            ? `Budget On Hold · Dalam Pembuatan Rencana Belanja (${lockPlan.createdByName ?? "Requestor"})`
                            : `Sisa ${formatIDR(rem)}`,
                        };
                      })}
                      onChange={(nextId) => setSelectedAllocId(nextId)}
                      placeholder="Belum ada mata anggaran aktif"
                      searchPlaceholder="Cari nama anggaran, UID, atau kuartal..."
                      emptyMessage="Mata anggaran tidak ditemukan."
                    />
                  </div>

                  {blockingPendingPlan && (
                    <div
                      role="alert"
                      className="rounded-[6px] border border-warning/60 bg-warning-bg p-3.5 text-xs text-warning"
                    >
                      <div className="flex items-start gap-2">
                        <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
                        <div className="space-y-1">
                          <p className="font-semibold text-ink">
                            Budget On Hold · Dalam Pembuatan Rencana Belanja
                          </p>
                          <p className="text-ink-secondary">
                            Mata Anggaran ini sedang dipakai oleh{" "}
                            <strong className="text-ink">
                              {blockingPendingPlan.createdByName ?? "Requestor"}
                            </strong>{" "}
                            untuk{" "}
                            <strong className="text-ink">
                              &quot;{blockingPendingPlan.title}&quot;
                            </strong>{" "}
                            (<span className="font-mono font-semibold text-brand">{blockingPendingPlan.planCode}</span>).
                          </p>
                          <p className="text-[11px] font-medium text-warning">
                            Pengajuan baru pada Mata Anggaran ini dikunci sampai Requestor sebelumnya melakukan Submit PR atau membatalkan pengajuan tersebut.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label htmlFor="bp-title" className="field-label">
                      Judul / Keterangan Pengajuan <span className="text-danger">*</span>
                    </label>
                    <input
                      id="bp-title"
                      type="text"
                      required
                      disabled={Boolean(blockingPendingPlan)}
                      value={planTitle}
                      onChange={(e) => setPlanTitle(e.target.value)}
                      placeholder="Contoh: Pengadaan Perangkat Jaringan Q1"
                      className="field-control placeholder:text-ink-muted disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted"
                    />
                  </div>

                  <div>
                    <label htmlFor="bp-est" className="field-label">
                      Sisa Anggaran (Rp) <span className="font-normal text-ink-muted">(Otomatis · Read-Only)</span>
                    </label>
                    <input
                      id="bp-est"
                      type="text"
                      readOnly
                      value={formatIDR(remainingAmt)}
                      className="field-control cursor-not-allowed border-border bg-subtle font-mono font-semibold text-brand"
                    />
                  </div>

                  <div>
                    <label htmlFor="bp-adhoc" className="field-label">
                      Nominal Ad-hoc (Rp){" "}
                      <span className="font-normal text-ink-muted">
                        (Opsional — maks. {formatIDR(activeAdhocRemaining)})
                      </span>
                    </label>
                    <NominalInput
                      id="bp-adhoc"
                      value={planAdhocAmount}
                      disabled={activeAdhocRemaining <= 0 || Boolean(blockingPendingPlan)}
                      onValueChange={(v) => setPlanAdhocAmount(v)}
                      placeholder={
                        blockingPendingPlan
                          ? "Terkunci — Budget On Hold"
                          : activeAdhocRemaining > 0
                            ? "Isi bila ingin mengambil dana Ad-hoc (opsional)"
                            : "Sisa Ad-hoc Rp 0"
                      }
                      className="field-control font-mono placeholder:font-sans placeholder:text-ink-muted disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted"
                    />
                    {adhocRequestNum > 0 && !blockingPendingPlan && (
                      <p className="field-hint font-mono text-warning">
                        Mengambil Ad-hoc: {formatIDR(adhocRequestNum)} (langsung di-hold saat Simpan; sisa tak terpakai kembali saat Submit PR)
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="bp-start" className="field-label">
                        Periode Rencana Mulai <span className="text-danger">*</span>
                      </label>
                      <input
                        id="bp-start"
                        type="date"
                        required
                        disabled={Boolean(blockingPendingPlan)}
                        value={planStartDate}
                        onChange={(e) => setPlanStartDate(e.target.value)}
                        className="field-control disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted"
                      />
                    </div>
                    <div>
                      <label htmlFor="bp-end" className="field-label">
                        Periode Rencana Selesai <span className="text-danger">*</span>
                      </label>
                      <input
                        id="bp-end"
                        type="date"
                        required
                        disabled={Boolean(blockingPendingPlan)}
                        value={planEndDate}
                        onChange={(e) => setPlanEndDate(e.target.value)}
                        className="field-control disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted"
                      />
                    </div>
                  </div>

                  <div
                    className={`transition-colors duration-200 ${
                      blockingPendingPlan
                        ? "rounded-[4px] border border-warning/60 bg-warning-bg p-3 text-xs text-warning"
                        : isHardBlocked
                          ? "rounded-[4px] border border-danger/50 bg-danger-bg p-3 text-xs text-danger"
                          : adhocRequestNum > 0
                            ? "rounded-[4px] border border-warning/50 bg-warning-bg p-3 text-xs text-warning"
                            : "rounded-[4px] border border-success/40 bg-success-bg p-3 text-xs text-success"
                    }`}
                  >
                    <div className="flex justify-between font-semibold">
                      <span>Sisa Mata Anggaran:</span>
                      <span className="font-mono">{formatIDR(remainingAmt)}</span>
                    </div>
                    <div className="mt-1 flex justify-between text-[11px] opacity-90">
                      <span>Sisa Ad-hoc:</span>
                      <span className="font-mono font-semibold">{formatIDR(activeAdhocRemaining)}</span>
                    </div>
                    <div className="mt-1.5 flex justify-between border-t border-current/15 pt-1.5 font-semibold">
                      <span>Total Plafon Rencana (Modal PR):</span>
                      <span className="font-mono">{formatIDR(totalPlanModal)}</span>
                    </div>
                    {blockingPendingPlan && (
                      <p className="mt-1.5 font-semibold">
                        TERKUNCI: Dalam Pembuatan Rencana Belanja untuk {blockingPendingPlan.planCode} sebelum pengajuan baru dapat dibuat.
                      </p>
                    )}
                    {!blockingPendingPlan && adhocExceedsAvail && (
                      <p className="mt-1.5 font-semibold">
                        HARD BLOCK: Nominal Ad-hoc ({formatIDR(adhocRequestNum)}) melebihi Sisa Ad-hoc tersedia ({formatIDR(activeAdhocRemaining)}).
                      </p>
                    )}
                    {!blockingPendingPlan && !adhocExceedsAvail && effectiveAllocId && totalPlanModal > 0 && (
                      <p className="mt-1.5 text-[11px] opacity-90">
                        Saldo real-time mata anggaran {adhocRequestNum > 0 ? "& Ad-hoc " : ""}langsung di-hold saat Simpan. Selisih yang tidak terpakai akan otomatis dikembalikan saat PR di-submit.
                      </p>
                    )}
                    {!effectiveAllocId && (
                      <p className="mt-1 font-semibold">
                        Anggaran belum tersedia atau belum disetujui Finance Head.
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submittingPlan || isHardBlocked}
                    className="h-10 w-full rounded-[6px] bg-brand px-4 text-sm font-semibold text-brand-fg hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submittingPlan
                      ? "Menyimpan..."
                      : blockingPendingPlan
                        ? "Terkunci · Dalam Pembuatan Rencana Belanja"
                        : "Simpan"}
                  </button>
                </form>
              </section>
              )}
            </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DAFTAR BUDGET HOLD & PEMBATALAN (BAGIAN E) */}
      {activeTab === "holds" && (
        <section className="rounded-[6px] border border-border bg-panel">
          <div className="border-b border-border px-5 py-3.5">
            <h2 className="text-base font-semibold text-ink">Daftar Pengajuan Budget Hold</h2>
            <p className="text-xs text-ink-secondary">
              Tanpa approval: rencana belanja berstatus &quot;Dalam Pembuatan Rencana Belanja&quot; dapat dibatalkan untuk melepaskan Budget Hold ke Sisa Anggaran jenis yang sama (CapEx / OpEx).
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                  <th className="px-4 py-2.5">Kode</th>
                  <th className="px-4 py-2.5">Judul Rencana Belanja</th>
                  <th className="px-4 py-2.5">Cost Center / Jenis / Periode</th>
                  <th className="px-4 py-2.5 text-right">Nominal Hold</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.budgetPlans.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-ink-secondary">
                      Belum ada pengajuan Budget Hold. Buat rencana belanja pada tab Buat Rencana Belanja.
                    </td>
                  </tr>
                ) : (
                  data.budgetPlans.map((plan) => {
                    const cc = ccMap.get(plan.costCenterId);
                    return (
                      <tr key={plan.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-brand">
                          {plan.planCode}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-ink">{plan.title}</p>
                          {plan.budgetName && (
                            <p className="mt-0.5 text-[11px] text-ink-muted">
                              Mata Anggaran: <span className="font-medium text-ink-secondary">{plan.budgetName}</span>
                            </p>
                          )}
                          {plan.usesAdhoc && (plan.adhocHoldAmount ?? 0) > 0 && (
                            <span className="mt-1 inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 text-[10px] font-semibold text-warning">
                              Pakai Ad-hoc {formatIDR(plan.adhocHoldAmount ?? 0)} · Approval di PR
                            </span>
                          )}
                          {plan.cancelReason && (
                            <p className="mt-0.5 text-xs text-danger">Alasan batal: {plan.cancelReason}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-ink-secondary">
                          <span className="font-mono font-semibold text-ink">{cc?.code ?? "-"}</span>{" "}
                          {cc ? `(${cc.name})` : ""} ·{" "}
                          <span className="font-mono font-semibold text-brand">{plan.budgetType}</span> ·{" "}
                          {plan.plannedQuarter} {plan.plannedYear}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                          <div>{formatIDR(plan.estimatedAmount)}</div>
                          {typeof plan.initialHoldAmount === "number" &&
                            plan.initialHoldAmount !== plan.estimatedAmount && (
                              <div className="text-[10px] font-normal text-ink-muted">
                                Hold awal: {formatIDR(plan.initialHoldAmount)}
                              </div>
                            )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={
                              plan.status === "HOLD_BUDGET_SUBMITTED"
                                ? "inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning"
                                : plan.status === "USED_IN_PR"
                                  ? "inline-flex rounded-[4px] bg-brand-subtle px-2 py-0.5 text-xs font-semibold text-brand"
                                  : plan.status === "CANCELLED" || plan.status === "RELEASED"
                                    ? "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger"
                                    : "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success"
                            }
                          >
                            {plan.status === "HOLD_BUDGET_SUBMITTED"
                              ? "Dalam Pembuatan Rencana Belanja"
                              : plan.status === "USED_IN_PR"
                                ? "Digunakan di PR"
                                : plan.status === "PR_APPROVED"
                                  ? "PR Disetujui"
                                  : plan.status === "CANCELLED"
                                    ? "Dibatalkan"
                                    : plan.status === "RELEASED"
                                      ? "Dilepas (PR Ditolak)"
                                      : plan.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3">
                            {isRequestor && plan.status === "HOLD_BUDGET_SUBMITTED" ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelTarget(plan);
                                  setCancelReason("");
                                }}
                                className="text-xs font-semibold text-danger hover:underline"
                              >
                                Batalkan Pengajuan
                              </button>
                            ) : !isSuperAdmin ? (
                              <span className="text-xs text-ink-muted">-</span>
                            ) : null}
                            {isSuperAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleAdminDelete("BUDGET_PLAN", plan.id, `Pengajuan ${plan.planCode}`)
                                }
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
      )}

      {/* TAB 3: MASTER COST CENTER */}
      {activeTab === "cost-centers" && (
        <div className="space-y-6">
          {companyRollupSection}

          {/* Riwayat Batch Pengajuan Cost Center */}
          {data.costCenterBatches.length > 0 && (
            <section className="rounded-[6px] border border-border bg-panel">
              <div className="border-b border-border px-5 py-3.5">
                <h2 className="text-sm font-semibold text-ink">
                  Riwayat Batch Pengajuan Cost Center (Approval Finance Head)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                      <th className="px-4 py-2.5">Batch</th>
                      <th className="px-4 py-2.5">Jenis Pengajuan</th>
                      <th className="px-4 py-2.5">Ringkasan</th>
                      <th className="px-4 py-2.5">Status</th>
                      {isSuperAdmin && <th className="px-4 py-2.5 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.costCenterBatches.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-brand whitespace-nowrap">
                          {b.batchCode}
                        </td>
                        <td className="px-4 py-2.5 text-ink">
                          {b.batchType === "IMPORT_NEW"
                            ? `Import Excel (${b.sourceFileName ?? "-"})`
                            : b.batchType === "FORM_NEW"
                              ? "Tambah CC via Form"
                              : "Edit CC & Turunan"}
                        </td>
                        <td className="px-4 py-2.5 text-ink-secondary">
                          {b.editProposal
                            ? `${b.editProposal.previousFullName} → ${b.editProposal.proposedFullName} (${b.editProposal.proposedIsActive ? "Aktif" : "Nonaktif"})${b.createdCostCenterIds.length > 0 ? ` + ${b.createdCostCenterIds.length} CC baru` : ""}`
                            : `${b.createdCostCenterIds.length} Cost Center baru`}
                          {b.decisionNotes && b.status === "REJECTED" && (
                            <p className="mt-0.5 text-danger">Alasan reject: {b.decisionNotes}</p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={
                              b.status === "APPROVED"
                                ? "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 font-semibold text-success"
                                : b.status === "REJECTED"
                                  ? "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 font-semibold text-danger"
                                  : "inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 font-semibold text-warning"
                            }
                          >
                            {b.status === "PENDING_APPROVAL"
                              ? "Menunggu Approval"
                              : b.status === "APPROVED"
                                ? "Aktif (Disetujui)"
                                : "Rejected"}
                          </span>
                        </td>
                        {isSuperAdmin && (
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                void handleAdminDelete("COST_CENTER_BATCH", b.id, `Batch ${b.batchCode}`)
                              }
                              className="text-xs font-semibold text-danger hover:underline"
                            >
                              Hapus
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 4: IMPORT DATA ANGGARAN (Tabel Data Anggaran berdasarkan Cost Center mengikuti kolom Template Excel + Detail) */}
      {activeTab === "imports" && (
        <div className="space-y-6">
          {(() => {
            const availableYears = Array.from(
              new Set([impYear, new Date().getFullYear(), ...data.budgetAllocations.map((a) => a.fiscalYear)]),
            ).sort((a, b) => b - a);

            const yearAllocs = data.budgetAllocations.filter((a) => a.fiscalYear === impYear);
            const pendingImportBatchForImpYear =
              data.budgetImportBatches.find(
                (b) => b.status === "PENDING_APPROVAL" && b.fiscalYear === impYear,
              ) ?? null;
            const pendingReallocOutForImpYear = getPendingReallocOutForYear(impYear);
            const hasAvailableRegularForRealloc = yearAllocs.some(
              (a) =>
                !isAdhocAllocation(a) &&
                a.allocatedAmount -
                  a.realizedAmount -
                  a.heldAmount -
                  (pendingReallocOutForImpYear.get(a.id) ?? 0) >
                  0,
            );
            const importRollup = computeBudgetRollupSummary({
              costCenters: data.costCenters as unknown as Parameters<
                typeof computeBudgetRollupSummary
              >[0]["costCenters"],
              budgetAllocations: data.budgetAllocations as unknown as Parameters<
                typeof computeBudgetRollupSummary
              >[0]["budgetAllocations"],
              fiscalYear: impYear,
            });
            const importTotalPagu = importRollup.companyEffectivePagu;
            const importTotalSisa = importRollup.companyEffectiveRemaining;
            const importTotalTerpakai = Math.max(
              yearAllocs.reduce((sum, a) => sum + a.realizedAmount, 0),
              data.budgetPlans
                .filter((p) => p.plannedYear === impYear && p.status === "PR_APPROVED")
                .reduce((sum, p) => sum + p.estimatedAmount, 0),
            );
            const importRollupById = new Map<string, BudgetRollupNode>();
            const indexImportNodes = (nodes: BudgetRollupNode[]) => {
              for (const n of nodes) {
                importRollupById.set(n.costCenterId, n);
                indexImportNodes(n.children);
              }
            };
            indexImportNodes(importRollup.units);

            const capexCount = yearAllocs.filter((a) => a.budgetType === "CAPEX").length;
            const opexCount = yearAllocs.filter((a) => a.budgetType === "OPEX").length;
            const adhocCount = yearAllocs.filter((a) => isAdhocAllocation(a)).length;
            const filteredAllocs = (
              impTypeFilter === "ALL"
                ? yearAllocs
                : impTypeFilter === "ADHOC"
                  ? yearAllocs.filter((a) => isAdhocAllocation(a))
                  : yearAllocs.filter((a) => a.budgetType === impTypeFilter)
            )
              .slice()
              .sort((a, b) => {
                const codeA = ccMap.get(a.costCenterId)?.code ?? "";
                const codeB = ccMap.get(b.costCenterId)?.code ?? "";
                return (
                  codeA.localeCompare(codeB) ||
                  a.budgetType.localeCompare(b.budgetType) ||
                  a.budgetName.localeCompare(b.budgetName)
                );
              });

            const allocsByCc = new Map<string, BudgetAllocation[]>();
            for (const a of filteredAllocs) {
              const list = allocsByCc.get(a.costCenterId) ?? [];
              list.push(a);
              allocsByCc.set(a.costCenterId, list);
            }

            const activeImportCcs = data.costCenters.filter((c) => c.approvalStatus === "ACTIVE");
            const activeImportCcMap = new Map(activeImportCcs.map((c) => [c.id, c]));
            const importChildrenByParent = new Map<string, CostCenter[]>();
            const importRoots: CostCenter[] = [];
            for (const cc of activeImportCcs) {
              if (cc.parentCostCenterId && activeImportCcMap.has(cc.parentCostCenterId)) {
                const list = importChildrenByParent.get(cc.parentCostCenterId) ?? [];
                list.push(cc);
                importChildrenByParent.set(cc.parentCostCenterId, list);
              } else {
                importRoots.push(cc);
              }
            }

            const matchingSubtreeCache = new Map<string, boolean>();
            const hasMatchingInSubtree = (ccId: string): boolean => {
              if (matchingSubtreeCache.has(ccId)) return matchingSubtreeCache.get(ccId)!;
              if ((allocsByCc.get(ccId)?.length ?? 0) > 0) {
                matchingSubtreeCache.set(ccId, true);
                return true;
              }
              const kids = importChildrenByParent.get(ccId) ?? [];
              const found = kids.some((k) => hasMatchingInSubtree(k.id));
              matchingSubtreeCache.set(ccId, found);
              return found;
            };

            const isCcVisibleInImport = (ccId: string) =>
              impTypeFilter === "ALL" || hasMatchingInSubtree(ccId);

            const expandableImportIds: string[] = [];
            for (const cc of activeImportCcs) {
              if (!isCcVisibleInImport(cc.id)) continue;
              const visibleKids = (importChildrenByParent.get(cc.id) ?? []).filter((k) =>
                isCcVisibleInImport(k.id),
              );
              if (visibleKids.length > 0) {
                expandableImportIds.push(cc.id);
              }
            }

            const allImportExpanded =
              expandableImportIds.length > 0 &&
              expandableImportIds.every((id) => expandedImportCcIds.has(id));

            const toggleImportFolder = (id: string) => {
              setExpandedImportCcIds((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              });
            };

            const toggleAllImportFolders = () => {
              if (allImportExpanded) {
                setExpandedImportCcIds(new Set());
              } else {
                setExpandedImportCcIds(new Set(expandableImportIds));
              }
            };

            type ImportTreeRow = {
              cc: CostCenter;
              depth: number;
              childCcCount: number;
              directAllocs: BudgetAllocation[];
              hasExpandable: boolean;
              isExpanded: boolean;
            };

            const importTreeRows: ImportTreeRow[] = [];
            const visitedImport = new Set<string>();
            const walkImportTree = (cc: CostCenter, depth: number) => {
              if (visitedImport.has(cc.id) || !isCcVisibleInImport(cc.id)) return;
              visitedImport.add(cc.id);

              const visibleKids = (importChildrenByParent.get(cc.id) ?? [])
                .filter((k) => isCcVisibleInImport(k.id))
                .sort((a, b) => a.code.localeCompare(b.code));
              const directAllocs = allocsByCc.get(cc.id) ?? [];
              const hasExpandable = visibleKids.length > 0;
              const isExpanded =
                hasExpandable && (impTypeFilter !== "ALL" || expandedImportCcIds.has(cc.id));

              importTreeRows.push({
                cc,
                depth,
                childCcCount: visibleKids.length,
                directAllocs,
                hasExpandable,
                isExpanded,
              });

              if (isExpanded) {
                for (const kid of visibleKids) {
                  walkImportTree(kid, depth + 1);
                }
              }
            };

            for (const root of importRoots.sort((a, b) => a.code.localeCompare(b.code))) {
              walkImportTree(root, 0);
            }

            return (
              <section className="surface-card">
                {openImportMenu !== null && (
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setOpenImportMenu(null)}
                    aria-hidden="true"
                  />
                )}
                <div className="space-y-3 rounded-t-[inherit] border-b border-border bg-subtle/50 px-5 py-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base font-semibold text-ink">
                        Data Anggaran per Cost Center ({impYear})
                      </h2>
                      <p className="mt-0.5 text-xs text-ink-secondary">
                        Ringkasan pagu per Cost Center dalam tampilan folder. Klik tombol <strong className="text-ink">Detail</strong> untuk melihat rincian Tipe Anggaran, Nama Anggaran, Kuartal, Nilai Mata Anggaran, serta aksi Edit/Delete.
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-5 lg:justify-end">
                      <div className="lg:text-right">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted whitespace-nowrap">
                          Total Pagu Anggaran
                        </p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-success tabular-nums-strict whitespace-nowrap">
                          <AnimatedIDR value={importTotalPagu} />
                        </p>
                      </div>
                      <div className="border-l border-border pl-5 lg:text-right">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted whitespace-nowrap">
                          Total Anggaran Sisa
                        </p>
                        <p
                          className={`mt-0.5 font-mono text-lg font-bold tabular-nums-strict whitespace-nowrap ${
                            importTotalSisa < 0 ? "text-danger" : "text-brand"
                          }`}
                        >
                          <AnimatedIDR value={importTotalSisa} />
                        </p>
                      </div>
                      <div className="border-l border-border pl-5 lg:text-right">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted whitespace-nowrap">
                          Total Anggaran Terpakai
                        </p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-warning tabular-nums-strict whitespace-nowrap">
                          <AnimatedIDR value={importTotalTerpakai} />
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                    {expandableImportIds.length > 0 && impTypeFilter === "ALL" && (
                      <button
                        type="button"
                        onClick={toggleAllImportFolders}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle"
                      >
                        {allImportExpanded ? (
                          <CaretDown size={13} weight="bold" aria-hidden="true" />
                        ) : (
                          <CaretRight size={13} weight="bold" aria-hidden="true" />
                        )}
                        <span>{allImportExpanded ? "Tutup Semua" : "Buka Semua"}</span>
                      </button>
                    )}
                    {!isFinanceTeam &&
                      (isFinanceHead || isSuperAdmin) &&
                      (data.costCenters.length > 0 || yearAllocs.length > 0) && (
                        <div className="relative z-30">
                          <button
                            type="button"
                            aria-expanded={openImportMenu === "export"}
                            onClick={() =>
                              setOpenImportMenu((prev) => (prev === "export" ? null : "export"))
                            }
                            className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle"
                          >
                            <DownloadSimple size={14} weight="bold" aria-hidden="true" />
                            <span>Export Excel (.xlsx)</span>
                            <CaretDown size={12} weight="bold" aria-hidden="true" />
                          </button>
                          {openImportMenu === "export" && (
                            <div className="absolute left-0 top-full z-30 mt-1.5 w-60 rounded-[6px] border border-border bg-panel p-1 shadow-lg">
                              {yearAllocs.length > 0 && (
                                <a
                                  href={`/api/budgeting/export?type=budgets&year=${impYear}&format=xlsx`}
                                  onClick={() => setOpenImportMenu(null)}
                                  className="block rounded-[4px] px-3 py-2 text-xs font-medium text-ink hover:bg-subtle"
                                >
                                  Data Anggaran (.xlsx)
                                </a>
                              )}
                              {yearAllocs.length > 0 && data.costCenters.length > 0 && (
                                <div className="my-1 border-t border-border" />
                              )}
                              {data.costCenters.length > 0 && (
                                <a
                                  href={`/api/budgeting/export?type=cost-centers&year=${impYear}&format=xlsx`}
                                  onClick={() => setOpenImportMenu(null)}
                                  className="block rounded-[4px] px-3 py-2 text-xs font-medium text-ink hover:bg-subtle"
                                >
                                  Master Cost Center (.xlsx)
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    {isFinanceTeam && (
                      <>
                        <button
                          type="button"
                          disabled={!hasAvailableRegularForRealloc}
                          title="Realokasi dana antar mata anggaran CapEx/OpEx dalam 1 lingkup Unit/Divisi (Total Perusahaan tetap)"
                          onClick={openBudgetReallocModal}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <ArrowsLeftRight size={14} weight="bold" aria-hidden="true" />
                          <span>Realokasi Anggaran</span>
                        </button>
                        <button
                          type="button"
                          disabled={usableCostCenters.length === 0}
                          title={
                            usableCostCenters.length > 0
                              ? "Download template dan import Data Anggaran baru untuk seluruh Cost Center Aktif"
                              : "Aktif setelah kerangka Cost Center di-upload dan disetujui Finance Head"
                          }
                          onClick={() => openImportBudgetModal("import")}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-brand bg-brand-subtle px-3 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <UploadSimple size={14} weight="bold" aria-hidden="true" />
                          <span>Import Data Anggaran</span>
                        </button>
                        <button
                          type="button"
                          disabled={usableCostCenters.length === 0}
                          title={
                            usableCostCenters.length > 0
                              ? "Ekspor data anggaran saat ini, edit, lalu upload kembali untuk update"
                              : "Aktif setelah kerangka Cost Center di-upload dan disetujui Finance Head"
                          }
                          onClick={() => openImportBudgetModal("update")}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-success/60 bg-success-bg px-3 text-xs font-semibold text-success hover:bg-success hover:text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <UploadSimple size={14} weight="bold" aria-hidden="true" />
                          <span>Update Data Anggaran</span>
                        </button>
                        <button
                          type="button"
                          disabled={usableCostCenters.length === 0 || !hasAvailableRegularForRealloc}
                          title={
                            usableCostCenters.length === 0
                              ? "Aktif setelah kerangka Cost Center di-upload dan disetujui Finance Head"
                              : !hasAvailableRegularForRealloc
                                ? "Belum ada sisa mata anggaran CapEx/OpEx aktif yang tersedia (atau seluruh sisa sedang menunggu approval realokasi)"
                                : "Tambah anggaran baru dengan mengambil sisa dari mata anggaran lain dalam 1 lingkup Unit/Divisi (Total Perusahaan tetap)"
                          }
                          onClick={openManualBudgetModal}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-brand px-3 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Plus size={14} weight="bold" aria-hidden="true" />
                          <span>Tambah Anggaran Baru</span>
                        </button>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <label htmlFor="imp-table-year" className="sr-only">
                      Tahun Anggaran
                    </label>
                    <select
                      id="imp-table-year"
                      value={impYear}
                      onChange={(e) => setImpYear(Number(e.target.value))}
                      className="h-7 rounded-[5px] border border-border-strong bg-panel px-2 font-mono text-xs font-semibold text-ink"
                    >
                      {availableYears.map((yr) => (
                        <option key={yr} value={yr}>
                          Tahun {yr}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setImpTypeFilter("ALL")}
                      className={`h-7 rounded-[5px] border px-2.5 font-semibold ${
                        impTypeFilter === "ALL"
                          ? "border-brand bg-brand-subtle text-brand"
                          : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                      }`}
                    >
                      Semua ({yearAllocs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setImpTypeFilter("CAPEX")}
                      className={`h-7 rounded-[5px] border px-2.5 font-semibold ${
                        impTypeFilter === "CAPEX"
                          ? "border-brand bg-brand-subtle text-brand"
                          : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                      }`}
                    >
                      CapEx ({capexCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setImpTypeFilter("OPEX")}
                      className={`h-7 rounded-[5px] border px-2.5 font-semibold ${
                        impTypeFilter === "OPEX"
                          ? "border-brand bg-brand-subtle text-brand"
                          : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                      }`}
                    >
                      OpEx ({opexCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setImpTypeFilter("ADHOC")}
                      className={`h-7 rounded-[5px] border px-2.5 font-semibold ${
                        impTypeFilter === "ADHOC"
                          ? "border-warning bg-warning-bg text-warning"
                          : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                      }`}
                    >
                      Ad-hoc ({adhocCount})
                    </button>
                  </div>
                  {pendingImportBatchForImpYear && (
                    <div className="flex items-center gap-2 rounded-[6px] border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning">
                      <WarningCircle size={15} weight="fill" className="shrink-0" aria-hidden="true" />
                      <span>
                        Aksi <strong>Edit</strong> dan <strong>Delete</strong> mata anggaran tahun {impYear} sementara dikunci karena pengajuan Import/Update{" "}
                        <span className="font-mono font-semibold">{pendingImportBatchForImpYear.fileName}</span> sedang menunggu approval Finance Head.
                      </span>
                    </div>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                        <th className="px-4 py-3 align-top">Kode CC</th>
                        <th className="px-4 py-3 align-top">Nama Unit</th>
                        <th className="px-4 py-3 text-right align-top">
                          <div>Pagu Sendiri</div>
                          <div className="text-[10px] font-normal text-ink-muted">Khusus level ini</div>
                        </th>
                        <th className="px-4 py-3 text-right align-top">
                          <div>Total dari Bawahan</div>
                          <div className="text-[10px] font-normal text-ink-muted">Sub unit &amp; sub sub unit di bawahnya</div>
                        </th>
                        <th className="px-4 py-3 text-right align-top">
                          <div>Total Pagu</div>
                          <div className="text-[10px] font-normal text-ink-muted">Sendiri + Bawahan</div>
                        </th>
                        <th className="px-4 py-3 text-right align-top">
                          <div>Sisa Tersedia</div>
                          <div className="text-[10px] font-normal text-ink-muted">Belum terpakai / di-hold</div>
                        </th>
                        <th className="px-4 py-3 text-right align-top">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {importTreeRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                            Belum ada data Cost Center atau anggaran aktif untuk tahun {impYear}.
                          </td>
                        </tr>
                      ) : (
                        importTreeRows.map((row) => {
                          const { cc, depth, childCcCount, directAllocs, hasExpandable, isExpanded } = row;
                          const ccNode = importRollupById.get(cc.id);
                          const ccOwnPagu =
                            ccNode?.ownEffectivePagu ?? Math.max(0, Number(cc.paguAmount ?? 0));
                          const ccChildrenPagu = ccNode?.childrenEffectivePagu ?? 0;
                          const ccRollupPagu = ccNode?.rollupEffectivePagu ?? ccOwnPagu;
                          const ccAvailable = ccNode?.rollupEffectiveRemaining ?? 0;
                          const allDirectCount = yearAllocs.filter((a) => a.costCenterId === cc.id).length;
                          const badgeCount = impTypeFilter === "ALL" ? allDirectCount : directAllocs.length;

                          return (
                            <tr
                              key={`cc:${cc.id}`}
                              onClick={hasExpandable ? () => toggleImportFolder(cc.id) : undefined}
                              className={`${
                                depth === 0
                                  ? "bg-subtle/35 font-semibold"
                                  : depth === 1
                                    ? "bg-panel"
                                    : "bg-panel text-ink-secondary"
                              } ${hasExpandable ? "cursor-pointer transition-colors hover:bg-subtle/60" : "transition-colors hover:bg-subtle/40"}`}
                            >
                              <td className="px-4 py-3 font-mono text-[11px] font-semibold text-brand whitespace-nowrap">
                                {cc.code}
                              </td>
                              <td className="px-4 py-3">
                                <div
                                  style={{ paddingLeft: `${depth * 22}px` }}
                                  className="flex items-center gap-2"
                                >
                                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-ink-muted">
                                    {hasExpandable ? (
                                      isExpanded ? (
                                        <CaretDown size={13} weight="bold" aria-hidden="true" />
                                      ) : (
                                        <CaretRight size={13} weight="bold" aria-hidden="true" />
                                      )
                                    ) : (
                                      <span className="h-1.5 w-1.5 rounded-full bg-border-strong" />
                                    )}
                                  </span>
                                  <span
                                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] ${
                                      hasExpandable
                                        ? "bg-brand-subtle text-brand"
                                        : "bg-subtle text-ink-muted"
                                    }`}
                                  >
                                    {hasExpandable && isExpanded ? (
                                      <FolderOpen size={14} weight="duotone" aria-hidden="true" />
                                    ) : (
                                      <Folder size={14} weight="duotone" aria-hidden="true" />
                                    )}
                                  </span>
                                  <span className="text-ink">{cc.ownName}</span>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums-strict whitespace-nowrap">
                                {formatIDR(ccOwnPagu)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums-strict text-ink-secondary whitespace-nowrap">
                                {childCcCount > 0 ? formatIDR(ccChildrenPagu) : "-"}
                              </td>
                              <td className="px-4 py-3 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                                {formatIDR(ccRollupPagu)}
                              </td>
                              <td
                                className={`px-4 py-3 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap ${
                                  ccAvailable > 0
                                    ? "text-success"
                                    : ccAvailable < 0
                                      ? "text-danger"
                                      : "text-ink-muted"
                                }`}
                              >
                                {formatIDR(ccAvailable)}
                              </td>
                              <td
                                className="px-4 py-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => setCcDetailTargetId(cc.id)}
                                  className="inline-flex h-7 items-center gap-1.5 rounded-[5px] border border-brand/35 bg-brand-subtle/60 px-2.5 text-[11px] font-semibold text-brand transition-colors hover:border-brand hover:bg-brand hover:text-brand-fg"
                                >
                                  <Eye size={13} weight="bold" aria-hidden="true" />
                                  <span>Detail</span>
                                  {badgeCount > 0 && (
                                    <span className="rounded-full bg-panel/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-brand">
                                      {badgeCount}
                                    </span>
                                  )}
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })()}

          {/* Riwayat Realokasi Anggaran (CapEx/OpEx) */}
          {(() => {
            const yearBudgetReallocs = (data.budgetReallocations ?? []).filter(
              (r) => r.reallocationType === "BUDGET" && r.fiscalYear === impYear,
            );
            if (yearBudgetReallocs.length === 0) return null;
            return (
            <section className="rounded-[6px] border border-border bg-panel">
              <div className="border-b border-border px-5 py-3.5">
                <h2 className="text-sm font-semibold text-ink">
                  Riwayat Realokasi Anggaran CapEx / OpEx (Tahun {impYear} · Total Perusahaan Tetap)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                      <th className="px-4 py-2.5">Kode</th>
                      <th className="px-4 py-2.5">Mata Anggaran Sumber</th>
                      <th className="px-4 py-2.5">Mata Anggaran Tujuan</th>
                      <th className="px-4 py-2.5 text-right">Nominal Transfer</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {yearBudgetReallocs.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-3 font-mono font-semibold text-brand whitespace-nowrap">
                            {r.reallocationCode}
                          </td>
                          <td className="px-4 py-3 text-ink-secondary">
                            {r.sources.map((s, idx) => (
                              <div key={`${s.sourceAllocationId}-${idx}`}>
                                <span className="font-mono font-semibold text-ink">{s.sourceCostCenterCode}</span>{" "}
                                · <span className="font-mono text-brand">{s.sourceBudgetType}</span> ({s.sourceBudgetName}):{" "}
                                <span className="font-mono text-danger">-{formatIDR(s.amount)}</span>
                              </div>
                            ))}
                          </td>
                          <td className="px-4 py-3 text-ink">
                            <span className="font-mono font-semibold text-brand">{r.targetCostCenterCode}</span>{" "}
                            · <span className="font-mono text-brand">{r.targetBudgetType} {r.targetQuarter}</span> — {r.targetBudgetName}
                            {r.decisionNotes && r.status === "REJECTED" && (
                              <p className="mt-0.5 text-danger">Alasan reject: {r.decisionNotes}</p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                            {formatIDR(r.totalAmount)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={
                                r.status === "APPROVED"
                                  ? "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success"
                                  : r.status === "REJECTED"
                                    ? "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger"
                                    : "inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning"
                              }
                            >
                              {r.status === "APPROVED"
                                ? "Disetujui"
                                : r.status === "REJECTED"
                                  ? "Ditolak"
                                  : "Menunggu Approval"}
                            </span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
            );
          })()}

          <section className="rounded-[6px] border border-border bg-panel">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-ink">Riwayat Batch Import Anggaran</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                    <th className="px-4 py-2.5">Tahun</th>
                    <th className="px-4 py-2.5">Nama File</th>
                    <th className="px-4 py-2.5 text-right">Total Alokasi</th>
                    <th className="px-4 py-2.5">Status</th>
                    {isSuperAdmin && <th className="px-4 py-2.5 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.budgetImportBatches.length === 0 ? (
                    <tr>
                      <td colSpan={isSuperAdmin ? 5 : 4} className="px-4 py-8 text-center text-sm text-ink-secondary">
                        Belum ada riwayat import data anggaran.
                      </td>
                    </tr>
                  ) : (
                    data.budgetImportBatches.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-3 font-mono font-semibold text-ink">{b.fiscalYear}</td>
                        <td className="px-4 py-3 text-xs text-ink">
                          {b.fileName} ({b.totalRows} baris)
                          {b.rejectReason && (
                            <p className="text-danger">Alasan reject: {b.rejectReason}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums-strict">
                          {formatIDR(b.totalAllocatedAmount)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={
                              b.status === "APPROVED"
                                ? "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success"
                                : b.status === "REJECTED"
                                  ? "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger"
                                  : "inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning"
                            }
                          >
                            {b.status === "PENDING_APPROVAL"
                              ? "Menunggu Approval"
                              : b.status === "APPROVED"
                                ? "Aktif"
                                : "Rejected"}
                          </span>
                        </td>
                        {isSuperAdmin && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                void handleAdminDelete("BUDGET_IMPORT_BATCH", b.id, `Batch Import ${b.fileName}`)
                              }
                              className="text-xs font-semibold text-danger hover:underline"
                            >
                              Hapus
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* MODAL PEMBATALAN BUDGET HOLD (BAGIAN E) */}
      {cancelTarget && (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Pembatalan Pengajuan Budget"
        >
          <div className="w-full max-w-lg rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-ink">
                Batalkan Pengajuan {cancelTarget.planCode}
              </h2>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                aria-label="Tutup modal pembatalan"
                className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleCancelHold} className="mt-4 space-y-4">
              <div className="rounded-[4px] border border-border bg-subtle p-3 text-xs">
                <p className="font-semibold text-ink">{cancelTarget.title}</p>
                <p className="mt-1 font-mono text-ink-secondary">
                  Nominal yang akan dilepas ke Sisa Anggaran ({cancelTarget.budgetType}):{" "}
                  <span className="font-semibold text-success">
                    {formatIDR(cancelTarget.estimatedAmount)}
                  </span>
                </p>
              </div>
              <div>
                <label htmlFor="cancel-reason" className="mb-1 block text-xs font-semibold text-ink">
                  Alasan Pembatalan (Wajib, minimal 10 karakter)
                </label>
                <textarea
                  id="cancel-reason"
                  rows={3}
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Jelaskan alasan pembatalan pengajuan budget ini..."
                  className="w-full rounded-[4px] border border-border-strong bg-panel p-2.5 text-sm text-ink"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="h-9 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-medium text-ink hover:bg-subtle"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={cancelling}
                  className="h-9 rounded-[6px] bg-danger px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  {cancelling ? "Memproses..." : "Konfirmasi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL IMPORT / UPDATE DATA ANGGARAN (1x Import merangkap seluruh unit / Cost Center Aktif) */}
      {impModalOpen && (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={impModalMode === "update" ? "Update Data Anggaran" : "Import Data Anggaran"}
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {impModalMode === "update"
                    ? "Update Data Anggaran (Ekspor & Upload Revisi)"
                    : "Import Data Anggaran (Semua Unit / Cost Center Aktif)"}
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {impModalMode === "update"
                    ? `Ekspor data anggaran aktif tahun ${impYear}, ubah nominal atau tambah baris baru di Excel (.xlsx), lalu unggah kembali untuk approval Finance Head.`
                    : `Satu kali import merangkap seluruh Cost Center berstatus Aktif (${activeCostCenterCount} unit). Data yang disubmit berstatus Menunggu Approval Finance Head.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImpModalOpen(false)}
                aria-label="Tutup modal Import / Update Data Anggaran"
                className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {impModalMode === "import" ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-border bg-subtle/50 px-4 py-3">
                  <div className="text-xs space-y-1">
                    <p className="font-semibold text-ink">
                      1. Download Template Anggaran (Excel .xlsx)
                    </p>
                    <p className="text-ink-muted">
                      Urutan kolom: <code className="font-mono">Kode Unit</code> (Dropdown),{" "}
                      <code className="font-mono">Nama Unit</code> (Auto-fill),{" "}
                      <code className="font-mono">Nilai Mata Anggaran</code> (Nominal),{" "}
                      <code className="font-mono">Nama Anggaran</code>,{" "}
                      <code className="font-mono">Tipe Anggaran</code> (CapEx / OpEx / Adhoc),{" "}
                      <code className="font-mono">Kuartal</code> (Q1–Q4).
                    </p>
                  </div>
                  <a
                    href="/api/templates/budget?format=xlsx"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-success/60 bg-success-bg px-3 text-xs font-semibold text-success hover:bg-success hover:text-white transition-colors"
                  >
                    <DownloadSimple size={14} weight="bold" aria-hidden="true" />
                    <span>Download Template (.xlsx)</span>
                  </a>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-border bg-subtle/50 px-4 py-3">
                  <div className="text-xs space-y-1">
                    <p className="font-semibold text-ink">
                      1. Ekspor Data Anggaran Saat Ini (Tahun {impYear})
                    </p>
                    <p className="text-ink-secondary">
                      Unduh data anggaran aktif terbaru dalam format Excel (.xlsx), edit kolom berwarna biru/putih (termasuk <code className="font-mono">Nilai Mata Anggaran</code>) atau tambah baris baru di bawah (kolom abu-abu bersifat read-only), lalu unggah kembali.
                    </p>
                  </div>
                  <a
                    href={`/api/budgeting/export?type=budgets&year=${impYear}&format=xlsx`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-success/60 bg-success-bg px-3 text-xs font-semibold text-success hover:bg-success hover:text-white transition-colors"
                  >
                    <DownloadSimple size={14} weight="bold" aria-hidden="true" />
                    <span>Ekspor Data (.xlsx)</span>
                  </a>
                </div>
              )}

              {/* Step 2: Pilih Tahun Anggaran dan file import, lalu klik Upload */}
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="modal-imp-year" className="mb-1 block text-xs font-semibold text-ink">
                    Tahun Anggaran
                  </label>
                  <input
                    id="modal-imp-year"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={impYear ? String(impYear) : ""}
                    onChange={(e) => {
                      const d = e.target.value.replace(/\D/g, "").slice(0, 4);
                      setImpYear(d ? Number(d) : 0);
                    }}
                    className="h-9 w-28 rounded-[4px] border border-border-strong bg-panel px-3 font-mono text-xs text-ink"
                  />
                </div>
                <div className="flex-1 min-w-[220px]">
                  <label htmlFor="modal-imp-file" className="mb-1 block text-xs font-semibold text-ink">
                    {impModalMode === "update"
                      ? "2. Pilih File Update Anggaran (Excel .xlsx, maks. 5 MB)"
                      : "2. Pilih File Import Anggaran (Excel .xlsx, maks. 5 MB)"}
                  </label>
                  <input
                    id="modal-imp-file"
                    type="file"
                    accept=".xlsx"
                    onChange={(e) => {
                      setImpFile(e.target.files?.[0] ?? null);
                      setImpPreview(null);
                      setImpRowErrors([]);
                      setImpFormError(null);
                    }}
                    className="w-full rounded-[4px] border border-border-strong bg-panel p-1.5 text-xs text-ink"
                  />
                </div>
                <button
                  type="button"
                  disabled={impSubmitting || !impFile}
                  onClick={() => void handleBudgetImport("preview")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                >
                  <UploadSimple size={15} aria-hidden="true" />
                  <span>{impSubmitting ? "Memvalidasi..." : "Upload"}</span>
                </button>
              </div>

              {impFormError && (
                <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg p-3.5 text-xs text-danger">
                  <p className="font-semibold">{impFormError}</p>
                  {impRowErrors.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-4">
                      {impRowErrors.map((err, idx) => (
                        <li key={idx}>
                          Baris {err.rowNo} [{err.column} = &quot;{err.value}&quot;]: {err.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {impPreview && (
                <div className="space-y-3 rounded-[6px] border border-brand/40 bg-brand-subtle/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <p className="font-semibold text-ink">
                        Preview Import Tahun {impPreview.fiscalYear} ({impPreview.totalRows} baris, belum aktif)
                      </p>
                      <p className="font-mono text-ink-secondary">
                        Total Alokasi: {formatIDR(impPreview.totalAllocatedAmount)}
                      </p>
                      {(impPreview.skippedInactiveCount ?? 0) > 0 && (
                        <p className="mt-0.5 text-[11px] font-medium text-success">
                          {impPreview.skippedInactiveCount} baris Cost Center Nonaktif yang tidak berubah dilewati otomatis.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={impSubmitting}
                      onClick={() => void handleBudgetImport("submit")}
                      className="h-9 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                    >
                      {impSubmitting
                        ? "Mengirim..."
                        : impModalMode === "update"
                          ? "Submit Update untuk Approval"
                          : "Submit untuk Approval"}
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-panel font-semibold text-ink-secondary">
                          <th className="px-3 py-2">Kode CC</th>
                          <th className="px-3 py-2">Nama Unit</th>
                          <th className="px-3 py-2">Tipe Anggaran</th>
                          <th className="px-3 py-2">Nama Anggaran</th>
                          <th className="px-3 py-2">Kuartal</th>
                          <th className="px-3 py-2 text-right">Nilai Mata Anggaran</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-panel">
                        {impPreview.items.map((it, idx) => {
                          const isAdhocRow = it.budgetType === "ADHOC";
                          return (
                            <tr key={idx}>
                              <td className="px-3 py-2 font-mono font-semibold text-ink whitespace-nowrap">
                                {it.costCenterCode}
                              </td>
                              <td className="px-3 py-2 text-ink">{it.costCenterName}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span
                                  className={
                                    isAdhocRow
                                      ? "inline-flex rounded-[4px] bg-warning-bg px-1.5 py-0.5 font-mono text-[11px] font-semibold text-warning"
                                      : "inline-flex rounded-[4px] bg-brand-subtle px-1.5 py-0.5 font-mono text-[11px] font-semibold text-brand"
                                  }
                                >
                                  {isAdhocRow ? "AD-HOC" : it.budgetType}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-ink">
                                {isAdhocRow ? "Ad-hoc" : (it.budgetName || it.itemName || "-")}
                              </td>
                              <td className="px-3 py-2 font-mono text-ink-secondary">
                                {isAdhocRow ? "—" : (it.implementationQuarter ?? "Q1")}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap">
                                {formatIDR(it.allocatedBudget)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-end border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setImpModalOpen(false)}
                  className="h-9 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-medium text-ink hover:bg-subtle"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL IMPORT COST CENTER (BAGIAN A) */}
      {importCcModalOpen && (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Import Cost Center"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Import Cost Center (Excel .xlsx)
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Isi kolom <code className="font-mono">Unit</code>,{" "}
                  <code className="font-mono">Sub Unit</code>, &amp;{" "}
                  <code className="font-mono">Sub Sub Unit</code> langsung per baris (contoh: <code className="font-mono">School of Computer Science | Computer Science | Software Engineer</code>). Sistem otomatis memisahkan hierarki Unit, Sub-unit, dan Sub sub-unit serta kode CC berjenjang. Mendukung Smart Sync.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportCcModalOpen(false)}
                aria-label="Tutup modal Import Cost Center"
                className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Link Unduh Template Excel (.xlsx) */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-border bg-subtle/50 px-4 py-3">
                <div className="text-xs">
                  <p className="font-semibold text-ink">1. Unduh Template Import Cost Center</p>
                  <p className="text-ink-secondary">
                    Format Excel (.xlsx) tanpa kolom kode &amp; nama (maks. 5 MB).
                  </p>
                </div>
                <a
                  href="/api/templates/cost-center?format=xlsx"
                  className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-success/60 bg-success-bg px-3 text-xs font-semibold text-success hover:bg-success hover:text-white transition-colors"
                >
                  <DownloadSimple size={15} aria-hidden="true" />
                  <span>Unduh Template Excel (.xlsx)</span>
                </a>
              </div>

              {/* Pilih File & Upload */}
              <div className="space-y-2">
                <label htmlFor="modal-cc-file" className="block text-xs font-semibold text-ink">
                  2. Pilih File Template Excel (.xlsx) yang Sudah Diisi, lalu Klik &quot;Upload&quot;
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    id="modal-cc-file"
                    type="file"
                    accept=".xlsx"
                    onChange={(e) => {
                      setCcFile(e.target.files?.[0] ?? null);
                      setCcPreview(null);
                      setCcRowErrors([]);
                      setCcImportError(null);
                    }}
                    className="flex-1 rounded-[4px] border border-border-strong bg-panel p-1.5 text-xs text-ink"
                  />
                  <button
                    type="button"
                    disabled={ccImporting || !ccFile}
                    onClick={() => void handleCostCenterImport("preview")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                  >
                    <UploadSimple size={15} aria-hidden="true" />
                    <span>{ccImporting ? "Memvalidasi..." : "Upload"}</span>
                  </button>
                </div>
              </div>

              {ccImportError && (
                <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg p-3.5 text-xs text-danger">
                  <p className="font-semibold">{ccImportError}</p>
                  {ccRowErrors.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-4">
                      {ccRowErrors.map((err, idx) => (
                        <li key={idx}>
                          Baris {err.rowNo} [{err.column} = &quot;{err.value}&quot;]: {err.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {ccPreview && (
                <div className="space-y-3 rounded-[6px] border border-brand/40 bg-brand-subtle/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-ink">
                        3. Review Preview Data Import ({ccPreview.length} Cost Center baru — belum tersimpan)
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded-[4px] bg-brand-subtle px-2 py-0.5 font-semibold text-brand">
                          {ccPreview.filter((r) => r.levelType === "UNIT").length} Unit
                        </span>
                        <span className="rounded-[4px] bg-subtle px-2 py-0.5 font-semibold text-ink">
                          {ccPreview.filter((r) => r.levelType === "SUB_UNIT").length} Sub-unit
                        </span>
                        <span className="rounded-[4px] bg-panel px-2 py-0.5 font-semibold text-ink-secondary border border-border">
                          {ccPreview.filter((r) => r.levelType === "SUB_SUB_UNIT").length} Sub sub-unit
                        </span>
                      </div>
                      {ccSkippedExistingCount > 0 && (
                        <p className="mt-1 text-[11px] font-medium text-success">
                          Smart Sync: {ccSkippedExistingCount} Cost Center yang sudah ada otomatis dipertahankan (anggaran &amp; transaksi lama tetap aman).
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={ccImporting}
                      onClick={() => void handleCostCenterImport("submit")}
                      className="h-9 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                    >
                      {ccImporting ? "Menyimpan..." : "Submit untuk Approval"}
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-panel font-semibold text-ink-secondary">
                          <th className="px-3 py-2">Kode (Otomatis)</th>
                          <th className="px-3 py-2">Nama Unit</th>
                          <th className="px-3 py-2">Level</th>
                          <th className="px-3 py-2">Unit</th>
                          <th className="px-3 py-2">Sub Unit</th>
                          <th className="px-3 py-2">Sub-sub Unit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-panel">
                        {ccPreview.map((r) => (
                          <tr key={r.previewCode}>
                            <td className="px-3 py-2 font-mono font-semibold text-brand whitespace-nowrap">{r.previewCode}</td>
                            <td className="px-3 py-2 text-ink" title={r.fullName}>
                              <div
                                className={
                                  r.levelType === "SUB_SUB_UNIT"
                                    ? "pl-8 text-ink-secondary"
                                    : r.levelType === "SUB_UNIT"
                                      ? "pl-4 font-medium text-ink"
                                      : "font-semibold text-ink"
                                }
                              >
                                {r.levelType !== "UNIT" && (
                                  <span className="mr-1.5 text-ink-muted" aria-hidden="true">
                                    ↳
                                  </span>
                                )}
                                <span>{r.ownName}</span>
                              </div>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={
                                  r.levelType === "UNIT"
                                    ? "rounded-[4px] bg-brand-subtle px-1.5 py-0.5 text-[10px] font-semibold text-brand"
                                    : r.levelType === "SUB_UNIT"
                                      ? "rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink"
                                      : "rounded-[4px] border border-border bg-panel px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary"
                                }
                              >
                                {LEVEL_BADGE[r.levelType]}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-ink-secondary">{r.unitName}</td>
                            <td className="px-3 py-2 text-ink-secondary">{r.subUnitName ?? "-"}</td>
                            <td className="px-3 py-2 text-ink-secondary">{r.subSubUnitName ?? "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-end border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setImportCcModalOpen(false)}
                  className="h-9 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-medium text-ink hover:bg-subtle"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH COST CENTER VIA FORM (BAGIAN A2) */}
      {addModalOpen && (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Cost Center via Form"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Tambah Cost Center via Form
                </h2>
                <p className="text-xs text-ink-secondary">
                  Setiap level (Unit, Sub-unit, Sub sub-unit) = 1 Cost Center dengan kode otomatis. Satu kali submit = satu batch approval Finance Head.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Tutup modal tambah Cost Center"
                className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitAddCostCenter} className="mt-4 space-y-4">
              {addFormError && (
                <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                  {addFormError}
                </div>
              )}

              {/* Level Unit */}
              <div className="rounded-[6px] border border-border bg-subtle/40 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">Level 1 · Unit (Wajib)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAddSubUnits((prev) => [
                        ...prev,
                        { key: makeKey(), name: "", subSubUnits: [] },
                      ])
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-[5px] border border-brand bg-brand-subtle px-2.5 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                  >
                    <Plus size={13} weight="bold" aria-hidden="true" />
                    <span>Sub-unit</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-ink">Kode CC (Otomatis)</label>
                    <input
                      type="text"
                      readOnly
                      value={data.meta.nextCostCenterCode}
                      className="h-9 w-full rounded-[4px] border border-border bg-subtle px-3 font-mono text-xs text-ink-secondary"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="add-unit-name" className="mb-1 block text-xs font-semibold text-ink">
                      Nama Unit <span className="text-danger">*</span>
                    </label>
                    <input
                      id="add-unit-name"
                      type="text"
                      required
                      value={addUnitName}
                      onChange={(e) => setAddUnitName(e.target.value)}
                      placeholder="Contoh: IT"
                      className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink"
                    />
                  </div>
                </div>
              </div>

              {/* Level Sub-unit & Sub sub-unit */}
              {addSubUnits.map((su, suIdx) => {
                const subPreviewCode = previewChildCode(
                  data.meta.nextCostCenterCode,
                  su.name,
                  addPreviewUsedCodes,
                );
                return (
                  <div
                    key={su.key}
                    className="ml-4 rounded-[6px] border border-border bg-panel p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-brand">
                        Level 2 · Sub-unit #{suIdx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setAddSubUnits((prev) =>
                              prev.map((item) =>
                                item.key === su.key
                                  ? {
                                      ...item,
                                      subSubUnits: [
                                        ...item.subSubUnits,
                                        { key: makeKey(), name: "" },
                                      ],
                                    }
                                  : item,
                              ),
                            )
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-[5px] border border-border-strong bg-subtle px-2.5 text-xs font-semibold text-ink hover:bg-brand-subtle hover:text-brand"
                        >
                          <Plus size={12} weight="bold" aria-hidden="true" />
                          <span>Sub sub-unit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAddSubUnits((prev) => prev.filter((item) => item.key !== su.key))
                          }
                          aria-label={`Hapus Sub-unit ${suIdx + 1}`}
                          className="rounded-[4px] p-1 text-danger hover:bg-danger-bg"
                        >
                          <Trash size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-ink-secondary">
                          Kode CC (Otomatis)
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={subPreviewCode}
                          className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 font-mono text-xs text-ink-secondary"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-ink-secondary">
                          Unit (Read-only)
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={addUnitName || "(Isi nama Unit)"}
                          className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 text-xs text-ink-secondary"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-ink">
                          Nama Sub-unit <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={su.name}
                          onChange={(e) =>
                            setAddSubUnits((prev) =>
                              prev.map((item) =>
                                item.key === su.key ? { ...item, name: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="Contoh: Infra"
                          className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 text-xs text-ink"
                        />
                      </div>
                    </div>

                    {su.subSubUnits.map((ssu, ssuIdx) => {
                      const ssuPreviewCode = previewChildCode(
                        subPreviewCode,
                        ssu.name,
                        addPreviewUsedCodes,
                      );
                      return (
                        <div
                          key={ssu.key}
                          className="ml-4 rounded-[5px] border border-border bg-subtle/40 p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-ink-secondary">
                              Level 3 · Sub sub-unit #{ssuIdx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setAddSubUnits((prev) =>
                                  prev.map((item) =>
                                    item.key === su.key
                                      ? {
                                          ...item,
                                          subSubUnits: item.subSubUnits.filter(
                                            (c) => c.key !== ssu.key,
                                          ),
                                        }
                                      : item,
                                  ),
                                )
                              }
                              aria-label={`Hapus Sub sub-unit ${ssuIdx + 1}`}
                              className="rounded-[4px] p-1 text-danger hover:bg-danger-bg"
                            >
                              <Trash size={13} aria-hidden="true" />
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-ink-secondary">
                                Kode CC (Otomatis)
                              </label>
                              <input
                                type="text"
                                readOnly
                                value={ssuPreviewCode}
                                className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 font-mono text-xs text-ink-secondary"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-ink-secondary">
                                Unit (Read-only)
                              </label>
                              <input
                                type="text"
                                readOnly
                                value={addUnitName || "(Isi nama Unit)"}
                                className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 text-xs text-ink-secondary"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-ink-secondary">
                                Sub-unit (Read-only)
                              </label>
                              <input
                                type="text"
                                readOnly
                                value={su.name || "(Isi nama Sub-unit)"}
                                className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 text-xs text-ink-secondary"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-ink">
                                Nama Sub sub-unit <span className="text-danger">*</span>
                              </label>
                              <input
                                type="text"
                                required
                                value={ssu.name}
                                onChange={(e) =>
                                  setAddSubUnits((prev) =>
                                    prev.map((item) =>
                                      item.key === su.key
                                        ? {
                                            ...item,
                                            subSubUnits: item.subSubUnits.map((c) =>
                                              c.key === ssu.key ? { ...c, name: e.target.value } : c,
                                            ),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                placeholder="Contoh: Network"
                                className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 text-xs text-ink"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="h-9 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-medium text-ink hover:bg-subtle"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingAdd}
                  className="h-9 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                >
                  {savingAdd ? "Mengirim..." : "Submit untuk Approval"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT COST CENTER & TAMBAH TURUNAN (BAGIAN B) */}
      {editTarget && (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Master Cost Center"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Edit Cost Center ({editTarget.code}) · {LEVEL_BADGE[editTarget.levelType]}
                </h2>
                <p className="text-xs text-ink-secondary">
                  Kode &amp; induk bersifat read-only. Perubahan memerlukan approval Finance Head.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label="Tutup modal edit Cost Center"
                className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveCostCenterEdit} className="mt-4 space-y-4">
              {editFormError && (
                <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                  {editFormError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-ink-secondary">
                    Kode CC (Read-only)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={editTarget.code}
                    className="h-9 w-full rounded-[4px] border border-border bg-subtle px-3 font-mono text-xs text-ink-secondary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-ink-secondary">
                    Level Induk (Read-only)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      editTarget.levelType === "UNIT"
                        ? "Level Teratas (Unit)"
                        : editTarget.levelType === "SUB_UNIT"
                          ? editTarget.unitName
                          : `${editTarget.unitName} > ${editTarget.subUnitName ?? ""}`
                    }
                    className="h-9 w-full rounded-[4px] border border-border bg-subtle px-3 text-xs text-ink-secondary"
                  />
                </div>
                <div>
                  <label htmlFor="ec-status" className="mb-1 block text-xs font-semibold text-ink">
                    Status Aktif
                  </label>
                  <select
                    id="ec-status"
                    value={editIsActive ? "ACTIVE" : "INACTIVE"}
                    onChange={(e) => setEditIsActive(e.target.value === "ACTIVE")}
                    className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink"
                  >
                    <option value="ACTIVE">Aktif</option>
                    <option value="INACTIVE">Nonaktif</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="ec-name" className="mb-1 block text-xs font-semibold text-ink">
                  Nama {LEVEL_BADGE[editTarget.levelType]} <span className="text-danger">*</span>
                </label>
                <input
                  id="ec-name"
                  type="text"
                  required
                  value={editOwnName}
                  onChange={(e) => setEditOwnName(e.target.value)}
                  className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink"
                />
              </div>

              {!editIsActive && (
                <div className="rounded-[5px] border border-warning/50 bg-warning-bg px-3.5 py-2.5 text-xs text-warning">
                  Penonaktifan akan ditolak bila masih ada Budget Hold (termasuk di CC turunan). Selama menunggu approval, pengajuan budget baru pada CC ini dan turunannya akan diblokir.
                </div>
              )}

              {/* Tombol "+ Sub-unit" hanya di level UNIT */}
              {editTarget.levelType === "UNIT" && editIsActive && (() => {
                const editUsedCodes = new Set(data.costCenters.map((c) => c.code.toUpperCase()));
                return (
                <div className="space-y-3 rounded-[6px] border border-border bg-subtle/30 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="block text-xs font-semibold text-ink">
                        Tambah Sub-unit Baru di Bawah &quot;{editOwnName || editTarget.ownName}&quot; (Opsional)
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        Untuk menambah Sub sub-unit pada Sub-unit yang sudah ada, klik Edit pada baris Sub-unit tersebut.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditNewSubUnits((prev) => [
                          ...prev,
                          { key: makeKey(), name: "", subSubUnits: [] },
                        ])
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-[5px] border border-brand bg-brand-subtle px-2.5 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                    >
                      <Plus size={12} weight="bold" aria-hidden="true" />
                      <span>Sub-unit</span>
                    </button>
                  </div>

                  {editNewSubUnits.map((su, idx) => {
                    const subPreviewCode = previewChildCode(editTarget.code, su.name, editUsedCodes);
                    return (
                    <div key={su.key} className="rounded-[5px] border border-border bg-panel p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-brand">Sub-unit Baru #{idx + 1}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setEditNewSubUnits((prev) =>
                                prev.map((item) =>
                                  item.key === su.key
                                    ? {
                                        ...item,
                                        subSubUnits: [
                                          ...item.subSubUnits,
                                          { key: makeKey(), name: "" },
                                        ],
                                      }
                                    : item,
                                ),
                              )
                            }
                            className="inline-flex h-6 items-center gap-1 rounded-[4px] border border-border-strong bg-subtle px-2 text-[11px] font-semibold text-ink hover:text-brand"
                          >
                            <Plus size={11} aria-hidden="true" />
                            <span>Sub sub-unit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditNewSubUnits((prev) => prev.filter((item) => item.key !== su.key))
                            }
                            className="rounded-[4px] p-1 text-danger hover:bg-danger-bg"
                          >
                            <Trash size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-ink-secondary">
                            Kode CC (Otomatis)
                          </label>
                          <input
                            type="text"
                            readOnly
                            value={subPreviewCode}
                            className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 font-mono text-xs text-ink-secondary"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-ink-secondary">
                            Unit (Read-only)
                          </label>
                          <input
                            type="text"
                            readOnly
                            value={editOwnName || editTarget.ownName}
                            className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 text-xs text-ink-secondary"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-ink">
                            Nama Sub-unit <span className="text-danger">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={su.name}
                            onChange={(e) =>
                              setEditNewSubUnits((prev) =>
                                prev.map((item) =>
                                  item.key === su.key ? { ...item, name: e.target.value } : item,
                                ),
                              )
                            }
                            placeholder="Nama Sub-unit baru..."
                            className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 text-xs text-ink"
                          />
                        </div>
                      </div>
                      {su.subSubUnits.map((ssu, sIdx) => {
                        const ssuPreviewCode = previewChildCode(subPreviewCode, ssu.name, editUsedCodes);
                        return (
                        <div key={ssu.key} className="ml-4 rounded-[5px] border border-border bg-subtle/40 p-2.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-ink-secondary">
                              Sub sub-unit Baru #{sIdx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditNewSubUnits((prev) =>
                                  prev.map((item) =>
                                    item.key === su.key
                                      ? {
                                          ...item,
                                          subSubUnits: item.subSubUnits.filter((c) => c.key !== ssu.key),
                                        }
                                      : item,
                                  ),
                                )
                              }
                              className="rounded-[4px] p-1 text-danger hover:bg-danger-bg"
                            >
                              <Trash size={13} aria-hidden="true" />
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] text-ink-secondary">Kode CC (Otomatis)</label>
                              <input
                                type="text"
                                readOnly
                                value={ssuPreviewCode}
                                className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 font-mono text-xs text-ink-secondary"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] text-ink-secondary">Unit (Read-only)</label>
                              <input
                                type="text"
                                readOnly
                                value={editOwnName || editTarget.ownName}
                                className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 text-xs text-ink-secondary"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] text-ink-secondary">Sub-unit (Read-only)</label>
                              <input
                                type="text"
                                readOnly
                                value={su.name || "(Isi nama Sub-unit)"}
                                className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 text-xs text-ink-secondary"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-ink">
                                Nama Sub sub-unit <span className="text-danger">*</span>
                              </label>
                              <input
                                type="text"
                                required
                                value={ssu.name}
                                onChange={(e) =>
                                  setEditNewSubUnits((prev) =>
                                    prev.map((item) =>
                                      item.key === su.key
                                        ? {
                                            ...item,
                                            subSubUnits: item.subSubUnits.map((c) =>
                                              c.key === ssu.key ? { ...c, name: e.target.value } : c,
                                            ),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                placeholder={`Nama Sub sub-unit #${sIdx + 1}...`}
                                className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 text-xs text-ink"
                              />
                            </div>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                    );
                  })}
                </div>
                );
              })()}

              {/* Tombol "+ Sub sub-unit" hanya di level SUB_UNIT */}
              {editTarget.levelType === "SUB_UNIT" && editIsActive && (() => {
                const editUsedCodes = new Set(data.costCenters.map((c) => c.code.toUpperCase()));
                return (
                <div className="space-y-3 rounded-[6px] border border-border bg-subtle/30 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">
                      Tambah Sub sub-unit Baru di Bawah &quot;{editOwnName || editTarget.ownName}&quot; (Opsional)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditNewSubSubUnits((prev) => [...prev, { key: makeKey(), name: "" }])
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-[5px] border border-brand bg-brand-subtle px-2.5 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                    >
                      <Plus size={12} weight="bold" aria-hidden="true" />
                      <span>Sub sub-unit</span>
                    </button>
                  </div>
                  {editNewSubSubUnits.map((ssu, idx) => {
                    const ssuPreviewCode = previewChildCode(editTarget.code, ssu.name, editUsedCodes);
                    return (
                    <div key={ssu.key} className="rounded-[5px] border border-border bg-panel p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-ink-secondary">
                          Sub sub-unit Baru #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setEditNewSubSubUnits((prev) => prev.filter((item) => item.key !== ssu.key))
                          }
                          className="rounded-[4px] p-1 text-danger hover:bg-danger-bg"
                        >
                          <Trash size={13} aria-hidden="true" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] text-ink-secondary">Kode CC (Otomatis)</label>
                          <input
                            type="text"
                            readOnly
                            value={ssuPreviewCode}
                            className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 font-mono text-xs text-ink-secondary"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-ink-secondary">Unit (Read-only)</label>
                          <input
                            type="text"
                            readOnly
                            value={editTarget.unitName}
                            className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 text-xs text-ink-secondary"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-ink-secondary">Sub-unit (Read-only)</label>
                          <input
                            type="text"
                            readOnly
                            value={editOwnName || editTarget.ownName}
                            className="h-8 w-full rounded-[4px] border border-border bg-subtle px-2.5 text-xs text-ink-secondary"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-ink">
                            Nama Sub sub-unit <span className="text-danger">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={ssu.name}
                            onChange={(e) =>
                              setEditNewSubSubUnits((prev) =>
                                prev.map((item) =>
                                  item.key === ssu.key ? { ...item, name: e.target.value } : item,
                                ),
                              )
                            }
                            placeholder={`Nama Sub sub-unit baru #${idx + 1}...`}
                            className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 text-xs text-ink"
                          />
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
                );
              })()}

              <div>
                <label htmlFor="ec-notes" className="mb-1 block text-xs font-semibold text-ink">
                  Catatan Perubahan (Opsional)
                </label>
                <input
                  id="ec-notes"
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Alasan pembaruan untuk Finance Head"
                  className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="h-9 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-medium text-ink hover:bg-subtle"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                >
                  {savingEdit ? "Mengajukan..." : "Submit untuk Approval"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DETAIL MATA ANGGARAN PER COST CENTER */}
      {ccDetailTargetId && (() => {
        const cc = ccMap.get(ccDetailTargetId);
        if (!cc) return null;

        const ccRollup = computeBudgetRollupSummary({
          costCenters: data.costCenters as unknown as Parameters<
            typeof computeBudgetRollupSummary
          >[0]["costCenters"],
          budgetAllocations: data.budgetAllocations as unknown as Parameters<
            typeof computeBudgetRollupSummary
          >[0]["budgetAllocations"],
          fiscalYear: impYear,
        });
        let ccNode: BudgetRollupNode | null = null;
        const findNode = (nodes: BudgetRollupNode[]) => {
          for (const n of nodes) {
            if (n.costCenterId === cc.id) {
              ccNode = n;
              return;
            }
            if (n.children.length > 0) findNode(n.children);
            if (ccNode) return;
          }
        };
        findNode(ccRollup.units);

        const resolvedNode = ccNode as BudgetRollupNode | null;
        const ccOwnPagu = resolvedNode?.ownEffectivePagu ?? Math.max(0, Number(cc.paguAmount ?? 0));
        const ccChildrenPagu = resolvedNode?.childrenEffectivePagu ?? 0;
        const ccRollupPagu = resolvedNode?.rollupEffectivePagu ?? ccOwnPagu;
        const ccAvailable = resolvedNode?.rollupEffectiveRemaining ?? 0;

        const ccAllocs = data.budgetAllocations
          .filter((a) => a.costCenterId === cc.id && a.fiscalYear === impYear)
          .sort((a, b) => {
            const rank = (t: string) => (t === "ADHOC" ? 0 : t === "CAPEX" ? 1 : 2);
            const r = rank(a.budgetType) - rank(b.budgetType);
            if (r !== 0) return r;
            return (a.budgetName || "").localeCompare(b.budgetName || "");
          });
        const totalMataAnggaran = ccAllocs.reduce((s, a) => s + a.allocatedAmount, 0);
        const totalSisaOwn = ccAllocs.reduce(
          (s, a) => s + Math.max(0, a.allocatedAmount - a.realizedAmount - a.heldAmount),
          0,
        );
        const hasPendingImportLock = data.budgetImportBatches.some(
          (b) => b.status === "PENDING_APPROVAL" && b.fiscalYear === impYear,
        );
        const levelLabel =
          cc.levelType === "UNIT"
            ? "Unit"
            : cc.levelType === "SUB_UNIT"
              ? "Sub-Unit"
              : "Sub Sub-Unit";

        return (
          <div
            className="calpadia-modal-backdrop fixed inset-0 z-40 flex items-center justify-center bg-ink/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Detail Mata Anggaran ${cc.code}`}
            onClick={() => setCcDetailTargetId(null)}
          >
            <div
              className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[8px] border border-border bg-panel shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-border bg-subtle/40 px-6 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-brand">
                      {cc.code}
                    </span>
                    <span className="rounded-[4px] border border-border bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
                      {levelLabel}
                    </span>
                    <span className="text-xs text-ink-muted">· Tahun {impYear}</span>
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-ink">{cc.name}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setCcDetailTargetId(null)}
                  aria-label="Tutup detail Cost Center"
                  className="rounded-[5px] p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-xs">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-[6px] border border-border bg-subtle/50 p-3">
                    <p className="text-[11px] text-ink-secondary">Pagu Sendiri</p>
                    <p className="mt-1 font-mono text-sm font-bold text-ink tabular-nums-strict">
                      {formatIDR(ccOwnPagu)}
                    </p>
                  </div>
                  <div className="rounded-[6px] border border-border bg-subtle/50 p-3">
                    <p className="text-[11px] text-ink-secondary">Total dari Bawahan</p>
                    <p className="mt-1 font-mono text-sm font-bold text-ink-secondary tabular-nums-strict">
                      {ccChildrenPagu > 0 ? formatIDR(ccChildrenPagu) : "-"}
                    </p>
                  </div>
                  <div className="rounded-[6px] border border-border bg-subtle/50 p-3">
                    <p className="text-[11px] text-ink-secondary">Total Pagu</p>
                    <p className="mt-1 font-mono text-sm font-bold text-ink tabular-nums-strict">
                      {formatIDR(ccRollupPagu)}
                    </p>
                  </div>
                  <div className="rounded-[6px] border border-border bg-subtle/50 p-3">
                    <p className="text-[11px] text-ink-secondary">Sisa Tersedia</p>
                    <p
                      className={`mt-1 font-mono text-sm font-bold tabular-nums-strict ${
                        ccAvailable > 0
                          ? "text-success"
                          : ccAvailable < 0
                            ? "text-danger"
                            : "text-ink-muted"
                      }`}
                    >
                      {formatIDR(ccAvailable)}
                    </p>
                  </div>
                </div>

                {hasPendingImportLock && (
                  <div className="flex items-center gap-2 rounded-[6px] border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning">
                    <WarningCircle size={15} weight="fill" className="shrink-0" aria-hidden="true" />
                    <span>
                      Aksi <strong>Edit</strong> dan <strong>Delete</strong> sementara dikunci karena ada pengajuan Import/Update tahun {impYear} yang menunggu approval Finance Head.
                    </span>
                  </div>
                )}

                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                      Daftar Mata Anggaran ({ccAllocs.length})
                    </h3>
                    <p className="text-[11px] text-ink-muted">
                      Klik ikon <strong className="text-ink">titik tiga (⋮)</strong> untuk Lihat Detail, Edit, atau Delete.
                    </p>
                  </div>

                  {ccAllocs.length === 0 ? (
                    <div className="rounded-[6px] border border-dashed border-border bg-subtle/30 px-4 py-8 text-center text-ink-secondary">
                      Belum ada mata anggaran langsung pada Cost Center ini untuk tahun {impYear}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-[6px] border border-border">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                            <th className="px-4 py-2.5">Tipe Anggaran</th>
                            <th className="px-4 py-2.5">Nama Anggaran</th>
                            <th className="px-4 py-2.5">Kuartal</th>
                            <th className="px-4 py-2.5 text-right">Nilai Mata Anggaran</th>
                            <th className="px-4 py-2.5 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {ccAllocs.map((alloc) => {
                            const remaining = Math.max(
                              0,
                              alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount,
                            );
                            const isPureAdhoc = alloc.budgetType === "ADHOC";
                            const namaAnggaran = isPureAdhoc
                              ? "Ad-hoc"
                              : alloc.budgetName || `Anggaran ${alloc.budgetType} ${alloc.fiscalYear}`;

                            return (
                              <tr key={alloc.id} className="bg-panel transition-colors hover:bg-subtle/40">
                                <td className="px-4 py-3 whitespace-nowrap">
                                  {isPureAdhoc ? (
                                    <span className="inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 font-mono font-semibold text-warning">
                                      AD-HOC
                                    </span>
                                  ) : (
                                    <span className="inline-flex rounded-[4px] bg-brand-subtle px-2 py-0.5 font-mono font-semibold text-brand">
                                      {alloc.budgetType}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-ink">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="font-medium text-ink">{namaAnggaran}</p>
                                    {pendingSubmitPlanByAllocId.has(alloc.id) && (
                                      <span className="inline-flex rounded-[4px] border border-warning/40 bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                        Budget On Hold · Dalam Pembuatan Rencana Belanja
                                      </span>
                                    )}
                                  </div>
                                  {alloc.uid && (
                                    <p className="mt-0.5 font-mono text-[10px] text-ink-muted">
                                      {alloc.uid}
                                    </p>
                                  )}
                                </td>
                                <td className="px-4 py-3 font-mono font-semibold text-ink-secondary whitespace-nowrap">
                                  {isPureAdhoc ? "—" : (alloc.implementationQuarter ?? "Q1")}
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <p className="font-mono font-semibold text-ink tabular-nums-strict">
                                    {formatIDR(alloc.allocatedAmount)}
                                  </p>
                                  <p
                                    className={`mt-0.5 font-mono text-[10px] tabular-nums-strict ${
                                      alloc.heldAmount > 0 || alloc.realizedAmount > 0
                                        ? "font-medium text-success"
                                        : "text-ink-muted"
                                    }`}
                                  >
                                    Sisa Anggaran: {formatIDR(remaining)}
                                  </p>
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    aria-label="Menu aksi mata anggaran"
                                    aria-haspopup="menu"
                                    aria-expanded={openAllocMenu?.alloc.id === alloc.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleAllocMenu(alloc, e.currentTarget);
                                    }}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-border bg-panel text-ink-secondary transition-colors hover:border-border-strong hover:bg-subtle hover:text-ink"
                                  >
                                    <DotsThreeVertical size={16} weight="bold" aria-hidden="true" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-border bg-subtle/40 font-semibold">
                            <td colSpan={3} className="px-4 py-2.5 text-ink-secondary">
                              Total Mata Anggaran Sendiri ({ccAllocs.length} pos)
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <p className="font-mono text-ink tabular-nums-strict">
                                {formatIDR(totalMataAnggaran)}
                              </p>
                              <p className="font-mono text-[10px] font-medium text-success tabular-nums-strict">
                                Sisa Anggaran: {formatIDR(totalSisaOwn)}
                              </p>
                            </td>
                            <td className="px-4 py-2.5" />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end border-t border-border bg-subtle/30 px-6 py-3">
                <button
                  type="button"
                  onClick={() => setCcDetailTargetId(null)}
                  className="h-9 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL DETAIL ANGGARAN PER COST CENTER */}
      {budgetDetailTarget && (() => {
        const cc = ccMap.get(budgetDetailTarget.costCenterId);
        const isAdhocDetail = isAdhocAllocation(budgetDetailTarget);
        const detailBudgetName = isAdhocDetail
          ? "Ad-hoc"
          : budgetDetailTarget.budgetName?.trim() ||
            `${budgetDetailTarget.budgetType} ${budgetDetailTarget.fiscalYear}`;
        const remaining =
          budgetDetailTarget.allocatedAmount -
          budgetDetailTarget.realizedAmount -
          budgetDetailTarget.heldAmount;
        const allSameTypeImportItems = data.budgetImportBatches
          .filter(
            (b) => b.status === "APPROVED" && b.fiscalYear === budgetDetailTarget.fiscalYear && b.items,
          )
          .flatMap((b) =>
            (b.items ?? [])
              .filter(
                (it) =>
                  it.costCenterId === budgetDetailTarget.costCenterId &&
                  it.budgetType === budgetDetailTarget.budgetType,
              )
              .map((it) => ({
                itemName: it.budgetName?.trim() || it.itemName?.trim() || `Alokasi ${it.budgetType}`,
                allocatedBudget: it.allocatedBudget,
                fileName: b.fileName,
              })),
          );
        const exactNameImportItems =
          !isAdhocDetail && budgetDetailTarget.budgetName?.trim()
            ? allSameTypeImportItems.filter(
                (it) =>
                  it.itemName.trim().toLowerCase() ===
                  budgetDetailTarget.budgetName.trim().toLowerCase(),
              )
            : [];
        const relatedImportItems =
          exactNameImportItems.length > 0 ? exactNameImportItems : allSameTypeImportItems;
        const relatedPlans = data.budgetPlans.filter((p) => {
          if (isAdhocDetail) {
            if (p.adhocHoldBreakdown?.some((b) => b.allocationId === budgetDetailTarget.id)) {
              return true;
            }
            if (p.adhocAllocationId === budgetDetailTarget.id) return true;
            if (p.budgetAllocationId === budgetDetailTarget.id) return true;
            return false;
          }
          if (p.budgetAllocationId) {
            return p.budgetAllocationId === budgetDetailTarget.id;
          }
          return (
            p.costCenterId === budgetDetailTarget.costCenterId &&
            p.budgetType === budgetDetailTarget.budgetType &&
            p.plannedYear === budgetDetailTarget.fiscalYear
          );
        });

        const getPlanPortionOnAlloc = (p: BudgetPlan): number => {
          if (p.holdActivated === false || p.status === "CANCELLED" || p.status === "RELEASED") {
            return 0;
          }
          if (isAdhocDetail) {
            return (
              p.adhocHoldBreakdown?.find((b) => b.allocationId === budgetDetailTarget.id)?.amount ??
              (p.adhocHoldAmount ?? 0)
            );
          }
          return typeof p.regularHoldAmount === "number" ? p.regularHoldAmount : p.estimatedAmount;
        };

        const getPrStageBadge = (prStatus?: string | null): string => {
          if (!prStatus) return "Dalam Pembuatan Rencana Belanja";
          switch (prStatus) {
            case "DRAFT":
              return "Draft PR";
            case "WAIT_INTERNAL_APPR":
              return "Menunggu Approval Internal";
            case "WAIT_EPROC_REV":
            case "WAIT_EPROC_REVIEW":
              return "Menunggu Review Tim E-Proc";
            case "WAIT_MATRIX_APPR":
              return "Menunggu Approval Matrix";
            case "NEED_REVISION":
            case "REVISION":
              return "Perlu Revisi PR";
            case "APPROVED":
              return "PR Disetujui";
            case "REJECTED":
              return "PR Ditolak";
            default:
              return prStatus;
          }
        };

        const activeOnHoldPlans = relatedPlans
          .map((p) => ({ plan: p, portion: getPlanPortionOnAlloc(p) }))
          .filter(
            ({ plan, portion }) =>
              plan.status !== "PR_APPROVED" &&
              plan.status !== "CANCELLED" &&
              plan.status !== "RELEASED" &&
              plan.holdActivated !== false &&
              portion > 0,
          );
        const pendingDraftPlans = relatedPlans.filter(
          (p) => p.status === "HOLD_BUDGET_SUBMITTED" && p.holdActivated === false,
        );
        const hasBudgetOnHold =
          budgetDetailTarget.heldAmount > 0 ||
          activeOnHoldPlans.length > 0 ||
          pendingDraftPlans.length > 0;
        const totalOnHoldCount = activeOnHoldPlans.length + pendingDraftPlans.length;

        return (
          <div
            className="calpadia-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-ink/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Detail Anggaran Cost Center"
            onClick={() => setBudgetDetailTarget(null)}
          >
            <div
              className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-brand">
                    {budgetDetailTarget.uid ? `UID ${budgetDetailTarget.uid} · ` : ""}
                    {cc?.code ?? "-"} · {budgetDetailTarget.budgetType} · Tahun {budgetDetailTarget.fiscalYear}
                  </p>
                  <h2 className="mt-0.5 text-base font-semibold text-ink">
                    Detail Anggaran: {cc?.name ?? "-"}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setBudgetDetailTarget(null)}
                  aria-label="Tutup modal detail anggaran"
                  className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className="mt-4 space-y-5">
                <BudgetUtilizationMeter
                  label={`Utilisasi Anggaran ${detailBudgetName}`}
                  limitAmount={budgetDetailTarget.allocatedAmount}
                  baseUsedAmount={budgetDetailTarget.realizedAmount}
                  heldAmount={budgetDetailTarget.heldAmount}
                  baseLabel="Anggaran Terpakai"
                  heldLabel="Budget On Hold"
                  limitLabel="Total Alokasi"
                />

                <dl className="divide-y divide-border rounded-[6px] border border-border bg-subtle/40 px-4 text-xs">
                  {budgetDetailTarget.uid && (
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-ink-secondary">UID Mata Anggaran</dt>
                      <dd className="font-mono font-semibold text-brand">
                        {budgetDetailTarget.uid}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-ink-secondary">Nilai Mata Anggaran Aktif</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums-strict">
                      {formatIDR(budgetDetailTarget.allocatedAmount)}
                    </dd>
                  </div>
                  {hasBudgetOnHold && (
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="flex items-center gap-2 text-ink-secondary">
                        <span>Budget On Hold</span>
                        <span className="rounded-full bg-warning-bg px-2 py-0.5 text-[10px] font-semibold text-warning">
                          {pendingDraftPlans.length > 0 && budgetDetailTarget.heldAmount === 0
                            ? "Dalam Pembuatan Rencana Belanja"
                            : "Sedang dipakai user"}
                        </span>
                      </dt>
                      <dd className="text-right font-mono font-semibold text-warning tabular-nums-strict">
                        <div>{formatIDR(budgetDetailTarget.heldAmount)}</div>
                        {pendingDraftPlans.length > 0 && budgetDetailTarget.heldAmount === 0 && (
                          <div className="text-[10px] font-normal text-ink-muted">
                            Dalam Pembuatan Rencana Belanja
                          </div>
                        )}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-ink-secondary">Anggaran Terpakai</dt>
                    <dd className="font-mono font-semibold text-brand tabular-nums-strict">
                      {formatIDR(budgetDetailTarget.realizedAmount)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <dt className="font-semibold text-ink">Sisa Anggaran Real-Time</dt>
                    <dd
                      className={`font-mono text-base font-semibold tabular-nums-strict ${
                        remaining > 0 ? "text-success" : "text-danger"
                      }`}
                    >
                      {formatIDR(remaining)}
                    </dd>
                  </div>
                </dl>

                {hasBudgetOnHold && (
                  <div className="rounded-[8px] border border-warning/45 bg-warning-bg/35 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/25 pb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
                        <h3 className="font-semibold text-ink">
                          Budget On Hold ({totalOnHoldCount} Pengajuan Aktif)
                        </h3>
                      </div>
                      <span className="font-mono text-xs font-bold text-warning tabular-nums-strict">
                        Total On Hold: {formatIDR(budgetDetailTarget.heldAmount)}
                      </span>
                    </div>

                    {totalOnHoldCount === 0 ? (
                      <p className="mt-2.5 text-ink-secondary">
                        Terdapat dana sebesar{" "}
                        <strong className="font-mono text-ink">
                          {formatIDR(budgetDetailTarget.heldAmount)}
                        </strong>{" "}
                        yang sedang ditahan (On Hold) oleh pengajuan PR aktif.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-2.5">
                        {pendingDraftPlans.map((p) => {
                          const requestorName = p.linkedPr?.createdByName || p.createdByName || "Requestor";
                          return (
                            <div
                              key={`draft-${p.id}`}
                              className="rounded-[6px] border border-warning/45 bg-panel p-3"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-[11px] font-semibold text-brand">
                                      {p.planCode}
                                    </span>
                                    <span className="rounded-[4px] bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                      Dalam Pembuatan Rencana Belanja · Terkunci
                                    </span>
                                  </div>
                                  <p className="mt-1 font-semibold text-ink">
                                    Dipakai untuk: {p.title}
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-ink-secondary">
                                    Sedang menyusun UR &amp; PR. Pengajuan baru pada mata anggaran ini dikunci sementara hingga PR di-submit atau dibatalkan.
                                  </p>
                                  <p className="mt-1 text-[10px] text-ink-muted">
                                    Diajukan oleh <strong className="text-ink-secondary">{requestorName}</strong> · {formatDateTimeID(p.createdAt)}
                                  </p>
                                </div>
                                <div className="text-right whitespace-nowrap">
                                  <p className="text-[10px] font-medium uppercase tracking-wide text-warning">
                                    Menunggu PR
                                  </p>
                                  <p className="font-mono text-xs font-semibold text-ink-secondary tabular-nums-strict">
                                    Plafon {formatIDR(p.estimatedAmount)}
                                  </p>
                                  <p className="text-[10px] text-ink-muted">Belum potong saldo</p>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {activeOnHoldPlans.map(({ plan: p, portion }) => {
                          const purposeTitle = p.linkedPr?.title?.trim() || p.title;
                          const justification = p.linkedPr?.businessJustification?.trim();
                          const requestorName = p.linkedPr?.createdByName || p.createdByName || "Requestor";
                          const stageText = getPrStageBadge(p.linkedPr?.status);

                          return (
                            <div
                              key={p.id}
                              className="rounded-[6px] border border-warning/30 bg-panel p-3"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-[11px] font-semibold text-brand">
                                      {p.linkedPr?.prNumber ?? p.planCode}
                                    </span>
                                    {p.linkedPr?.prNumber && (
                                      <span className="font-mono text-[10px] text-ink-muted">
                                        ({p.planCode})
                                      </span>
                                    )}
                                    <span className="rounded-[4px] bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                      {stageText}
                                    </span>
                                  </div>
                                  <p className="mt-1 font-semibold text-ink">
                                    Dipakai untuk: {purposeTitle}
                                  </p>
                                  {justification && (
                                    <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-secondary">
                                      Keterangan: {justification}
                                    </p>
                                  )}
                                  <p className="mt-1 text-[10px] text-ink-muted">
                                    Diajukan oleh <strong className="text-ink-secondary">{requestorName}</strong>
                                    {p.linkedPr?.deliveryLocation ? ` · Lokasi: ${p.linkedPr.deliveryLocation}` : ""}
                                  </p>
                                </div>
                                <div className="text-right whitespace-nowrap">
                                  <p className="text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                                    On Hold
                                  </p>
                                  <p className="font-mono text-sm font-bold text-warning tabular-nums-strict">
                                    {formatIDR(portion)}
                                  </p>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {(() => {
                  const relatedLedgers = data.budgetLedgerHistories.filter(
                    (l) =>
                      l.budgetAllocationId === budgetDetailTarget.id ||
                      (!l.budgetAllocationId &&
                        cc &&
                        l.costCenterCode === cc.code &&
                        l.budgetType === budgetDetailTarget.budgetType),
                  );

                  const classifiedPlans = relatedPlans
                    .map((p) => {
                      const usedPortion = getPlanPortionOnAlloc(p);
                      const isPlanOnHold =
                        p.status !== "PR_APPROVED" &&
                        p.status !== "CANCELLED" &&
                        p.status !== "RELEASED" &&
                        p.holdActivated !== false &&
                        usedPortion > 0;
                      const isDeferredOnly =
                        p.holdActivated === false && p.status === "HOLD_BUDGET_SUBMITTED";
                      const isApproved = p.status === "PR_APPROVED";
                      const isCancelledOrReleased =
                        p.status === "CANCELLED" || p.status === "RELEASED";
                      return {
                        plan: p,
                        usedPortion,
                        isPlanOnHold,
                        isDeferredOnly,
                        isApproved,
                        isCancelledOrReleased,
                      };
                    })
                    .sort((a, b) => {
                      const aHold = a.isPlanOnHold || a.isDeferredOnly;
                      const bHold = b.isPlanOnHold || b.isDeferredOnly;
                      if (aHold !== bHold) return aHold ? -1 : 1;
                      return b.plan.createdAt.localeCompare(a.plan.createdAt);
                    });

                  const onHoldCount = classifiedPlans.filter(
                    (x) => x.isPlanOnHold || x.isDeferredOnly,
                  ).length;
                  const approvedCount = classifiedPlans.filter((x) => x.isApproved).length;
                  const cancelledCount = classifiedPlans.filter(
                    (x) => x.isCancelledOrReleased,
                  ).length;

                  const filteredPlans = classifiedPlans.filter((x) => {
                    if (budgetDetailUsageFilter === "ON_HOLD") {
                      return x.isPlanOnHold || x.isDeferredOnly;
                    }
                    if (budgetDetailUsageFilter === "APPROVED") return x.isApproved;
                    if (budgetDetailUsageFilter === "CANCELLED") {
                      return x.isCancelledOrReleased;
                    }
                    return true;
                  });

                  const totalMutationCount = relatedImportItems.length + relatedLedgers.length;

                  return (
                    <div className="space-y-3">
                      <div className="flex items-center gap-1 border-b border-border">
                        <button
                          type="button"
                          onClick={() => setBudgetDetailTab("usage")}
                          className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                            budgetDetailTab === "usage"
                              ? "border-brand text-brand"
                              : "border-transparent text-ink-secondary hover:text-ink"
                          }`}
                        >
                          Penggunaan PR ({classifiedPlans.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBudgetDetailTab("mutations")}
                          className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                            budgetDetailTab === "mutations"
                              ? "border-brand text-brand"
                              : "border-transparent text-ink-secondary hover:text-ink"
                          }`}
                        >
                          Riwayat Import &amp; Mutasi ({totalMutationCount})
                        </button>
                      </div>

                      {budgetDetailTab === "usage" ? (
                        <div className="space-y-2.5">
                          {classifiedPlans.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() => setBudgetDetailUsageFilter("ALL")}
                                className={`rounded-[5px] border px-2.5 py-1 font-semibold transition-colors ${
                                  budgetDetailUsageFilter === "ALL"
                                    ? "border-brand bg-brand-subtle text-brand"
                                    : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                                }`}
                              >
                                Semua ({classifiedPlans.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setBudgetDetailUsageFilter("ON_HOLD")}
                                className={`rounded-[5px] border px-2.5 py-1 font-semibold transition-colors ${
                                  budgetDetailUsageFilter === "ON_HOLD"
                                    ? "border-warning bg-warning-bg text-warning"
                                    : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                                }`}
                              >
                                On Hold ({onHoldCount})
                              </button>
                              <button
                                type="button"
                                onClick={() => setBudgetDetailUsageFilter("APPROVED")}
                                className={`rounded-[5px] border px-2.5 py-1 font-semibold transition-colors ${
                                  budgetDetailUsageFilter === "APPROVED"
                                    ? "border-brand bg-brand-subtle text-brand"
                                    : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                                }`}
                              >
                                PR Disetujui ({approvedCount})
                              </button>
                              {cancelledCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setBudgetDetailUsageFilter("CANCELLED")}
                                  className={`rounded-[5px] border px-2.5 py-1 font-semibold transition-colors ${
                                    budgetDetailUsageFilter === "CANCELLED"
                                      ? "border-border-strong bg-subtle text-ink"
                                      : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                                  }`}
                                >
                                  Lainnya / Batal ({cancelledCount})
                                </button>
                              )}
                            </div>
                          )}

                          {filteredPlans.length === 0 ? (
                            <p className="rounded-[6px] border border-border bg-subtle/40 px-3 py-4 text-center text-xs text-ink-muted">
                              {classifiedPlans.length === 0
                                ? "Belum ada penggunaan atau pengajuan PR pada mata anggaran ini."
                                : "Tidak ada data penggunaan PR untuk filter status ini."}
                            </p>
                          ) : (
                            <div className="overflow-x-auto rounded-[6px] border border-border">
                              <table className="w-full border-collapse text-left text-xs">
                                <thead>
                                  <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                    <th className="px-3 py-2">No. PR &amp; Tanggal</th>
                                    <th className="px-3 py-2">Keperluan &amp; Pengaju</th>
                                    <th className="px-3 py-2">Status</th>
                                    <th className="px-3 py-2 text-right">Nominal</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                  {filteredPlans.map(
                                    ({
                                      plan: p,
                                      usedPortion,
                                      isPlanOnHold,
                                      isDeferredOnly,
                                      isApproved,
                                      isCancelledOrReleased,
                                    }) => {
                                      const purposeTitle = p.linkedPr?.title?.trim() || p.title;
                                      const justification =
                                        p.linkedPr?.businessJustification?.trim();
                                      const requestorName =
                                        p.linkedPr?.createdByName || p.createdByName;

                                      const statusBadge = isPlanOnHold ? (
                                        <span className="inline-flex rounded-[4px] bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                          Budget On Hold
                                        </span>
                                      ) : isDeferredOnly ? (
                                        <span className="inline-flex rounded-[4px] border border-warning/40 bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                          Budget On Hold (Draft)
                                        </span>
                                      ) : isApproved ? (
                                        <span className="inline-flex rounded-[4px] bg-brand-subtle px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                                          PR Disetujui
                                        </span>
                                      ) : p.status === "CANCELLED" ? (
                                        <span className="inline-flex rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                                          Dibatalkan
                                        </span>
                                      ) : p.status === "RELEASED" ? (
                                        <span className="inline-flex rounded-[4px] bg-danger-bg px-1.5 py-0.5 text-[10px] font-semibold text-danger">
                                          Dilepas (PR Ditolak)
                                        </span>
                                      ) : (
                                        <span className="inline-flex rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary">
                                          {p.status}
                                        </span>
                                      );

                                      return (
                                        <tr
                                          key={p.id}
                                          className={isPlanOnHold ? "bg-warning-bg/20" : "bg-panel"}
                                        >
                                          <td className="px-3 py-2.5 align-top whitespace-nowrap">
                                            <p className="font-mono font-semibold text-brand">
                                              {p.linkedPr?.prNumber ?? p.planCode}
                                            </p>
                                            {p.linkedPr?.prNumber && (
                                              <p className="font-mono text-[10px] text-ink-muted">
                                                {p.planCode}
                                              </p>
                                            )}
                                            <p className="mt-0.5 text-[10px] text-ink-muted">
                                              {formatDateTimeID(p.createdAt)}
                                            </p>
                                          </td>
                                          <td className="px-3 py-2.5 align-top text-ink">
                                            <p className="font-medium text-ink">{purposeTitle}</p>
                                            {justification && (
                                              <p className="mt-0.5 line-clamp-2 text-[10px] text-ink-secondary">
                                                {justification}
                                              </p>
                                            )}
                                            {requestorName && (
                                              <p className="mt-0.5 text-[10px] text-ink-muted">
                                                Oleh: {requestorName}
                                              </p>
                                            )}
                                          </td>
                                          <td className="px-3 py-2.5 align-top whitespace-nowrap">
                                            <div>{statusBadge}</div>
                                            {isPlanOnHold && p.linkedPr?.status && (
                                              <p className="mt-0.5 text-[10px] text-ink-muted">
                                                {getPrStageBadge(p.linkedPr.status)}
                                              </p>
                                            )}
                                            {isPlanOnHold && !p.linkedPr?.status && p.status === "HOLD_BUDGET_SUBMITTED" && (
                                              <p className="mt-0.5 text-[10px] text-warning">
                                                Dalam Pembuatan Rencana Belanja
                                              </p>
                                            )}
                                            {isDeferredOnly && (
                                              <p className="mt-0.5 text-[10px] text-warning">
                                                Dalam Pembuatan Rencana Belanja
                                              </p>
                                            )}
                                          </td>
                                          <td className="px-3 py-2.5 align-top text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap">
                                            {isCancelledOrReleased ? (
                                              <div className="text-ink-muted line-through">
                                                {formatIDR(p.linkedPr?.estimatedAmount ?? p.estimatedAmount)}
                                              </div>
                                            ) : (
                                              <div
                                                className={
                                                  isPlanOnHold
                                                    ? "text-warning"
                                                    : isApproved
                                                      ? "text-brand"
                                                      : "text-ink-muted"
                                                }
                                              >
                                                {(isPlanOnHold || isApproved) && usedPortion > 0
                                                  ? `-${formatIDR(usedPortion)}`
                                                  : formatIDR(usedPortion)}
                                              </div>
                                            )}
                                            {isDeferredOnly && (
                                              <div className="text-[10px] font-normal text-ink-muted">
                                                Belum memotong saldo
                                              </div>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    },
                                  )}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {relatedLedgers.length > 0 && (
                            <div>
                              <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">
                                Log Mutasi Saldo ({relatedLedgers.length})
                              </h4>
                              <div className="overflow-x-auto rounded-[6px] border border-border">
                                <table className="w-full border-collapse text-left text-xs">
                                  <thead>
                                    <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                      <th className="px-3 py-2">Waktu</th>
                                      <th className="px-3 py-2">Keterangan Mutasi</th>
                                      <th className="px-3 py-2 text-right">Delta</th>
                                      <th className="px-3 py-2 text-right">Saldo Akhir</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border">
                                    {relatedLedgers.slice(0, 20).map((lg) => (
                                      <tr key={lg.id} className="bg-panel">
                                        <td className="px-3 py-2 align-top text-[10px] text-ink-muted whitespace-nowrap">
                                          <div>{formatDateTimeID(lg.createdAt)}</div>
                                          <div className="font-mono text-ink-secondary">
                                            @{lg.actorUsername}
                                          </div>
                                        </td>
                                        <td className="px-3 py-2 align-top text-ink">
                                          <span className="mr-1.5 inline-flex rounded-[3px] bg-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-secondary">
                                            {lg.movementType}
                                          </span>
                                          <span className="text-[11px] text-ink-secondary">
                                            {lg.notes}
                                          </span>
                                        </td>
                                        <td
                                          className={`px-3 py-2 align-top text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap ${
                                            lg.amountDelta > 0
                                              ? "text-success"
                                              : lg.amountDelta < 0
                                                ? "text-warning"
                                                : "text-ink-muted"
                                          }`}
                                        >
                                          {lg.amountDelta > 0
                                            ? `+${formatIDR(lg.amountDelta)}`
                                            : lg.amountDelta < 0
                                              ? `-${formatIDR(Math.abs(lg.amountDelta))}`
                                              : formatIDR(0)}
                                        </td>
                                        <td className="px-3 py-2 align-top text-right font-mono text-ink tabular-nums-strict whitespace-nowrap">
                                          {formatIDR(lg.balanceAfter)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}

                          {relatedImportItems.length > 0 && (
                            <div>
                              <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">
                                Rincian Mata Anggaran (Hasil Import Disetujui)
                              </h4>
                              <div className="overflow-x-auto rounded-[6px] border border-border">
                                <table className="w-full border-collapse text-left text-xs">
                                  <thead>
                                    <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                      <th className="px-3 py-2">Nama Anggaran</th>
                                      <th className="px-3 py-2">Sumber File</th>
                                      <th className="px-3 py-2 text-right">Nominal</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border">
                                    {relatedImportItems.map((it, idx) => (
                                      <tr key={idx}>
                                        <td className="px-3 py-2 font-medium text-ink">
                                          {it.itemName}
                                        </td>
                                        <td className="px-3 py-2 font-mono text-[11px] text-ink-muted">
                                          {it.fileName}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict">
                                          {formatIDR(it.allocatedBudget)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}

                          {relatedLedgers.length === 0 && relatedImportItems.length === 0 && (
                            <p className="rounded-[6px] border border-border bg-subtle/40 px-3 py-4 text-center text-xs text-ink-muted">
                              Belum ada riwayat import atau mutasi saldo pada mata anggaran ini.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="flex justify-end border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setBudgetDetailTarget(null)}
                    className="h-9 rounded-[6px] border border-border-strong bg-panel px-4 text-xs font-medium text-ink hover:bg-subtle"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* DROPDOWN MENU TITIK TIGA POS ANGGARAN (LIHAT DETAIL / EDIT / DELETE) */}
      {openAllocMenu && (() => {
        const hasPendingImportLock = data.budgetImportBatches.some(
          (b) => b.status === "PENDING_APPROVAL" && b.fiscalYear === openAllocMenu.alloc.fiscalYear,
        );
        return (
        <>
          <div
            className="fixed inset-0 z-50"
            onClick={() => setOpenAllocMenu(null)}
            aria-hidden="true"
          />
          <div
            role="menu"
            aria-label="Aksi Mata Anggaran"
            style={{
              top: openAllocMenu.top,
              right: openAllocMenu.right,
              transform: openAllocMenu.openUp ? "translateY(-100%)" : undefined,
            }}
            className="fixed z-[60] w-52 rounded-[8px] border border-border bg-panel p-1 shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = openAllocMenu.alloc;
                setOpenAllocMenu(null);
                setBudgetDetailTab("usage");
                setBudgetDetailUsageFilter("ALL");
                setBudgetDetailTarget(target);
              }}
              className="flex w-full items-center gap-2 rounded-[5px] px-3 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-subtle"
            >
              <Eye size={14} weight="bold" className="text-brand" aria-hidden="true" />
              <span>Lihat Detail</span>
            </button>
            {isFinanceTeam && openAllocMenu.alloc.budgetType !== "ADHOC" && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  disabled={hasPendingImportLock}
                  title={
                    hasPendingImportLock
                      ? "Terkunci sementara karena ada batch Import/Update menunggu approval Finance Head"
                      : undefined
                  }
                  onClick={() => {
                    const target = openAllocMenu.alloc;
                    setOpenAllocMenu(null);
                    openEditAllocModal(target);
                  }}
                  className="flex w-full items-center gap-2 rounded-[5px] px-3 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <PencilSimple size={14} weight="bold" className="text-ink-secondary" aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <div className="my-1 border-t border-border" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={hasPendingImportLock}
                  title={
                    hasPendingImportLock
                      ? "Terkunci sementara karena ada batch Import/Update menunggu approval Finance Head"
                      : undefined
                  }
                  onClick={() => {
                    const target = openAllocMenu.alloc;
                    setOpenAllocMenu(null);
                    setDeleteAllocError(null);
                    setDeleteAllocTarget(target);
                  }}
                  className="flex w-full items-center gap-2 rounded-[5px] px-3 py-2 text-left text-xs font-semibold text-danger transition-colors hover:bg-danger-bg disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Trash size={14} weight="bold" aria-hidden="true" />
                  <span>Delete</span>
                </button>
                {hasPendingImportLock && (
                  <p className="px-3 py-1.5 text-[10px] leading-snug text-warning">
                    Terkunci: menunggu approval batch Import/Update Excel.
                  </p>
                )}
              </>
            )}
          </div>
        </>
        );
      })()}

      {/* MODAL EDIT MATA ANGGARAN */}
      {editAllocTarget && editAllocTarget.budgetType !== "ADHOC" && (() => {
        const cc = ccMap.get(editAllocTarget.costCenterId);
        const minUsed = editAllocTarget.realizedAmount + editAllocTarget.heldAmount;
        const hasUsage = minUsed > 0;

        return (
          <div
            className="calpadia-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-ink/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Edit Mata Anggaran"
          >
            <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-brand">
                    {editAllocTarget.uid ? `UID ${editAllocTarget.uid} · ` : ""}
                    {cc?.code ?? "-"} · Tahun {editAllocTarget.fiscalYear}
                  </p>
                  <h2 className="mt-0.5 text-base font-semibold text-ink">
                    Edit Mata Anggaran
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {cc?.name ?? "-"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditAllocTarget(null)}
                  aria-label="Tutup modal edit mata anggaran"
                  className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={(e) => void handleEditAllocSubmit(e)} className="mt-4 space-y-4">
                {editAllocError && (
                  <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                    {editAllocError}
                  </div>
                )}

                {hasUsage && (
                  <div className="rounded-[6px] border border-warning/40 bg-warning-bg px-3.5 py-2.5 text-xs text-warning">
                    Mata anggaran ini sudah memiliki Budget Hold / PR aktif ({formatIDR(minUsed)}), sehingga Tipe Anggaran dikunci.
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="edit-alloc-type" className="field-label">
                      Tipe Anggaran <span className="text-danger">*</span>
                    </label>
                    <select
                      id="edit-alloc-type"
                      value={editAllocType}
                      disabled={hasUsage}
                      onChange={(e) => setEditAllocType(e.target.value as "CAPEX" | "OPEX")}
                      className="field-control-sm font-mono disabled:opacity-60"
                    >
                      <option value="CAPEX">CapEx</option>
                      <option value="OPEX">OpEx</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-alloc-quarter" className="field-label">
                      Kuartal <span className="text-danger">*</span>
                    </label>
                    <select
                      id="edit-alloc-quarter"
                      value={editAllocQuarter}
                      onChange={(e) =>
                        setEditAllocQuarter(e.target.value as "Q1" | "Q2" | "Q3" | "Q4")
                      }
                      className="field-control-sm font-mono"
                    >
                      <option value="Q1">Q1</option>
                      <option value="Q2">Q2</option>
                      <option value="Q3">Q3</option>
                      <option value="Q4">Q4</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="edit-alloc-name" className="field-label">
                      Nama Anggaran <span className="text-danger">*</span>
                    </label>
                    <input
                      id="edit-alloc-name"
                      type="text"
                      required
                      value={editAllocName}
                      onChange={(e) => setEditAllocName(e.target.value)}
                      placeholder="Contoh: Pengadaan Server Core"
                      className="field-control-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="edit-alloc-amount" className="field-label">
                    Nilai Mata Anggaran (Rp) <span className="font-normal text-ink-muted">(Terkunci)</span>
                  </label>
                  <input
                    id="edit-alloc-amount"
                    type="text"
                    readOnly
                    disabled
                    value={formatIDR(editAllocTarget.allocatedAmount)}
                    className="field-control-sm cursor-not-allowed bg-subtle/70 font-mono font-semibold text-ink-secondary"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Nilai Mata Anggaran tidak dapat diedit langsung. Gunakan fitur Realokasi Anggaran atau Update Data Anggaran untuk mengubah nominal.
                  </p>
                </div>

                <div className="flex justify-end gap-2 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setEditAllocTarget(null)}
                    className="btn-secondary h-9 px-4 text-xs"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={editAllocSubmitting}
                    className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                  >
                    {editAllocSubmitting ? "Menyimpan..." : "Simpan Perubahan"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL KONFIRMASI DELETE POS ANGGARAN */}
      {deleteAllocTarget && (() => {
        const cc = ccMap.get(deleteAllocTarget.costCenterId);
        const isAdhoc = deleteAllocTarget.budgetType === "ADHOC";
        const hasUsage = deleteAllocTarget.realizedAmount > 0 || deleteAllocTarget.heldAmount > 0;

        return (
          <div
            className="calpadia-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-ink/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Hapus Mata Anggaran"
          >
            <div className="w-full max-w-md rounded-[8px] border border-border bg-panel p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-ink">
                    Hapus Mata Anggaran
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Tindakan ini menghapus mata anggaran dari daftar aktif tahun {deleteAllocTarget.fiscalYear}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteAllocTarget(null)}
                  aria-label="Tutup modal hapus mata anggaran"
                  className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className="mt-4 space-y-3 text-xs">
                {deleteAllocError && (
                  <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-danger">
                    {deleteAllocError}
                  </div>
                )}

                {hasUsage && (
                  <div className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-danger">
                    Mata anggaran ini sudah memiliki Budget Hold aktif ({formatIDR(deleteAllocTarget.heldAmount)}) atau realisasi PR ({formatIDR(deleteAllocTarget.realizedAmount)}), sehingga tidak dapat dihapus.
                  </div>
                )}

                {!hasUsage && deleteAllocTarget.allocatedAmount > 0 && (
                  <div className="rounded-[6px] border border-brand/30 bg-brand-subtle/50 px-3.5 py-2.5 text-ink">
                    Dana sebesar{" "}
                    <span className="font-mono font-semibold text-brand">
                      {formatIDR(deleteAllocTarget.allocatedAmount)}
                    </span>{" "}
                    akan otomatis dipindahkan ke kantong <strong className="text-warning">Ad-hoc</strong> milik{" "}
                    <span className="font-mono font-semibold">{cc?.code ?? "Cost Center ini"}</span> (Total Pagu tetap).
                  </div>
                )}

                <dl className="divide-y divide-border rounded-[6px] border border-border bg-subtle/40 px-3.5">
                  {deleteAllocTarget.uid && (
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-ink-secondary">UID Mata Anggaran</dt>
                      <dd className="font-mono font-semibold text-brand">{deleteAllocTarget.uid}</dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-ink-secondary">Cost Center</dt>
                    <dd className="font-mono font-semibold text-ink">{cc?.code ?? "-"}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-ink-secondary">Tipe</dt>
                    <dd className="font-mono font-semibold text-ink">
                      {isAdhoc ? "AD-HOC" : deleteAllocTarget.budgetType}
                    </dd>
                  </div>
                  {!isAdhoc && (
                    <>
                      <div className="flex items-center justify-between gap-4 py-2">
                        <dt className="text-ink-secondary">Nama Anggaran</dt>
                        <dd className="text-right font-semibold text-ink">
                          {deleteAllocTarget.budgetName}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-ink-secondary">Kuartal</dt>
                        <dd className="font-mono font-semibold text-ink">
                          {deleteAllocTarget.implementationQuarter ?? "Q1"}
                        </dd>
                      </div>
                    </>
                  )}
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-ink-secondary">Nilai Mata Anggaran</dt>
                    <dd className="font-mono font-semibold text-brand tabular-nums-strict">
                      {formatIDR(deleteAllocTarget.allocatedAmount)}
                    </dd>
                  </div>
                </dl>

                <div className="flex justify-end gap-2 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setDeleteAllocTarget(null)}
                    className="btn-secondary h-9 px-4 text-xs"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={deleteAllocSubmitting || hasUsage}
                    onClick={() => void handleDeleteAllocConfirm()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-danger px-4 text-xs font-semibold text-white transition-colors hover:bg-danger/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash size={14} weight="bold" aria-hidden="true" />
                    <span>{deleteAllocSubmitting ? "Menghapus..." : "Hapus Mata Anggaran"}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL ANGGARAN BARU (DARI SISA POS LAIN) */}
      {manualModalOpen && (() => {
        const selectedNewPosCc = usableCostCenters.find((c) => c.id === newPosTargetCcId) ?? null;
        const eligibleNewPosSources = getEligibleReallocSourcesForTarget({
          yr: manualYear,
          targetCc: selectedNewPosCc,
        });
        const ownAdhocRemainingForManual = eligibleNewPosSources
          .filter((item) => item.isOwnCc && item.isAdhoc)
          .reduce((sum, item) => sum + item.remaining, 0);
        const newPosTargetCcOptions: SearchableCcOption[] = usableCostCenters.map((cc) => ({
          id: cc.id,
          code: cc.code,
          name: cc.name,
          levelType: cc.levelType,
        }));
        const handleNewPosTargetCcChange = (nextCcId: string) => {
          setNewPosTargetCcId(nextCcId);
          const nextCc = usableCostCenters.find((c) => c.id === nextCcId) ?? null;
          const nextSources = getEligibleReallocSourcesForTarget({
            yr: manualYear,
            targetCc: nextCc,
          });
          const firstValidId = nextSources[0]?.alloc.id ?? "";
          setNewPosSources([
            {
              key: makeKey(),
              sourceAllocationId: firstValidId,
              amount: "",
            },
          ]);
        };
        const handleManualYearChange = (rawValue: string) => {
          const d = rawValue.replace(/\D/g, "").slice(0, 4);
          const nextYr = d ? Number(d) : 0;
          setManualYear(nextYr);
          if (d.length === 4) {
            const nextEligible = getEligibleReallocSourcesForTarget({
              yr: nextYr,
              targetCc: selectedNewPosCc,
            });
            setNewPosSources([
              {
                key: makeKey(),
                sourceAllocationId: nextEligible[0]?.alloc.id ?? "",
                amount: "",
              },
            ]);
          }
        };
        const totalNewPosTransfer = newPosSources.reduce(
          (sum, s) => sum + (Number.isFinite(Number(s.amount)) ? Math.max(0, Number(s.amount)) : 0),
          0,
        );

        return (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Anggaran Baru"
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Anggaran Baru
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Buat anggaran CapEx/OpEx baru dengan mengutamakan Sisa Ad-hoc sendiri terlebih dahulu, lalu sumber lain (Ad-hoc/CapEx/OpEx) dalam 1 lingkup Unit/Divisi (Total Pagu 1 Perusahaan tetap). Wajib approval Finance Head.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                aria-label="Tutup modal anggaran baru"
                className="text-ink-muted hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={(e) => void handleManualBudgetSubmit(e)} className="mt-4 space-y-4">
              {manualError && (
                <div className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                  {manualError}
                </div>
              )}

              <div className="w-36">
                <label htmlFor="manual-year" className="field-label">
                  Tahun Fiskal <span className="text-danger">*</span>
                </label>
                <input
                  id="manual-year"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={manualYear ? String(manualYear) : ""}
                  onChange={(e) => handleManualYearChange(e.target.value)}
                  className="field-control-sm font-mono"
                />
              </div>

              <div className="rounded-[6px] border border-brand/30 bg-brand-subtle/30 p-3.5 space-y-3">
                <p className="text-xs font-semibold text-brand">
                  1. Anggaran Baru (Menerima {formatIDR(totalNewPosTransfer)})
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <label className="field-label">Cost Center Tujuan *</label>
                    <SearchableCostCenterSelect
                      value={newPosTargetCcId}
                      options={newPosTargetCcOptions}
                      onChange={handleNewPosTargetCcChange}
                      placeholder="Pilih Cost Center tujuan..."
                      emptyMessage="Cost Center tujuan tidak ditemukan."
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="field-label">Tipe *</label>
                    <select
                      value={newPosType}
                      onChange={(e) => setNewPosType(e.target.value as "CAPEX" | "OPEX")}
                      className="field-control-sm font-mono"
                    >
                      <option value="CAPEX">CapEx</option>
                      <option value="OPEX">OpEx</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="field-label">Kuartal *</label>
                    <select
                      value={newPosQuarter}
                      onChange={(e) =>
                        setNewPosQuarter(e.target.value as "Q1" | "Q2" | "Q3" | "Q4")
                      }
                      className="field-control-sm font-mono"
                    >
                      <option value="Q1">Q1</option>
                      <option value="Q2">Q2</option>
                      <option value="Q3">Q3</option>
                      <option value="Q4">Q4</option>
                    </select>
                  </div>
                  <div className="sm:col-span-6">
                    <label className="field-label">Nama Anggaran Baru *</label>
                    <input
                      type="text"
                      required
                      value={newPosName}
                      onChange={(e) => setNewPosName(e.target.value)}
                      placeholder="Contoh: Tambahan Server Infra"
                      className="field-control-sm"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <label className="field-label">Alasan / Catatan (Opsional)</label>
                    <input
                      type="text"
                      value={newPosNotes}
                      onChange={(e) => setNewPosNotes(e.target.value)}
                      placeholder="Contoh: Tambah anggaran baru dari sisa pos 1 lingkup"
                      className="field-control-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    2. Mata Anggaran Sumber (Prioritas Ad-hoc Sendiri → Ad-hoc / CapEx / OpEx 1 Lingkup {selectedNewPosCc?.unitName ?? "-"} · Sisa &gt; 0)
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const usedMap = new Map<string, number>();
                      for (const r of newPosSources) {
                        if (!r.sourceAllocationId) continue;
                        const amt = Number.isFinite(Number(r.amount))
                          ? Math.max(0, Number(r.amount))
                          : 0;
                        usedMap.set(
                          r.sourceAllocationId,
                          (usedMap.get(r.sourceAllocationId) ?? 0) + amt,
                        );
                      }
                      const nextAvailable = eligibleNewPosSources.find(
                        (item) => item.remaining - (usedMap.get(item.alloc.id) ?? 0) > 0,
                      );
                      setNewPosSources((prev) => [
                        ...prev,
                        {
                          key: makeKey(),
                          sourceAllocationId: nextAvailable?.alloc.id ?? "",
                          amount: "",
                        },
                      ]);
                    }}
                    className="btn-secondary h-8 px-3 text-xs"
                  >
                    <Plus size={14} weight="bold" aria-hidden="true" />
                    <span>Tambah Mata Anggaran Sumber</span>
                  </button>
                </div>

                {ownAdhocRemainingForManual > 0 && selectedNewPosCc && (
                  <div className="rounded-[6px] border border-warning/40 bg-warning-bg px-3 py-2 text-[11px] text-warning">
                    <strong>Prioritas #1 (Ad-hoc Sendiri):</strong> {selectedNewPosCc.code} ({selectedNewPosCc.ownName}) memiliki Sisa Ad-hoc sendiri sebesar{" "}
                    <span className="font-mono font-semibold">{formatIDR(ownAdhocRemainingForManual)}</span>. Wajib dihabiskan terlebih dahulu sebelum memotong sumber anggaran lain.
                  </div>
                )}

                {newPosSources.map((src, idx) => {
                  const usedByOtherRows = new Map<string, number>();
                  for (const r of newPosSources) {
                    if (r.key === src.key || !r.sourceAllocationId) continue;
                    const amt = Number.isFinite(Number(r.amount))
                      ? Math.max(0, Number(r.amount))
                      : 0;
                    usedByOtherRows.set(
                      r.sourceAllocationId,
                      (usedByOtherRows.get(r.sourceAllocationId) ?? 0) + amt,
                    );
                  }
                  const rowAllocOptions: SearchableCcOption[] = eligibleNewPosSources
                    .map(({ alloc, cc, remaining, pendingOut, isAdhoc, isOwnCc }) => {
                      const remLeft = Math.max(
                        0,
                        remaining - (usedByOtherRows.get(alloc.id) ?? 0),
                      );
                      return { alloc, cc, remLeft, pendingOut, isAdhoc, isOwnCc };
                    })
                    .filter((item) => item.remLeft > 0)
                    .map(({ alloc, cc, remLeft, pendingOut, isAdhoc, isOwnCc }) => ({
                      id: alloc.id,
                      code: isAdhoc
                        ? isOwnCc
                          ? `${cc.code} · AD-HOC (Prioritas #1)`
                          : `${cc.code} · AD-HOC`
                        : `${cc.code} · ${alloc.budgetType}`,
                      name: isAdhoc
                        ? isOwnCc
                          ? `Ad-hoc Sendiri (${cc.ownName})`
                          : `Ad-hoc 1 Lingkup (${cc.ownName})`
                        : `${alloc.budgetName} (${cc.ownName} · ${alloc.implementationQuarter ?? "Q1"})`,
                      levelType: cc.levelType,
                      sublabel:
                        pendingOut > 0
                          ? `Sisa ${formatIDR(remLeft)} (pending ${formatIDR(pendingOut)})`
                          : `Sisa ${formatIDR(remLeft)}`,
                    }));
                  const chosen = eligibleNewPosSources.find(
                    (item) => item.alloc.id === src.sourceAllocationId,
                  );
                  const chosenRem = chosen
                    ? Math.max(
                        0,
                        chosen.remaining - (usedByOtherRows.get(chosen.alloc.id) ?? 0),
                      )
                    : 0;
                  const amtNum = Number(src.amount || 0);
                  const overSource = chosen && amtNum > chosenRem;

                  return (
                    <div
                      key={src.key}
                      className="rounded-[6px] border border-border bg-subtle/40 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
                        <span>Sumber #{idx + 1}</span>
                        {newPosSources.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setNewPosSources((prev) =>
                                prev.filter((r) => r.key !== src.key),
                              )
                            }
                            className="inline-flex items-center gap-1 text-danger hover:underline"
                          >
                            <Trash size={13} aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                        <div className="sm:col-span-8">
                          <label className="field-label">Mata Anggaran Sumber *</label>
                          <SearchableCostCenterSelect
                            value={src.sourceAllocationId}
                            options={rowAllocOptions}
                            onChange={(nextAllocId) =>
                              setNewPosSources((prev) =>
                                prev.map((r) =>
                                  r.key === src.key
                                    ? { ...r, sourceAllocationId: nextAllocId }
                                    : r,
                                ),
                              )
                            }
                            placeholder="Cari Ad-hoc atau mata anggaran CapEx/OpEx sumber..."
                            emptyMessage={`Tidak ada sisa Ad-hoc atau mata anggaran CapEx/OpEx tersedia dalam 1 lingkup ${selectedNewPosCc?.unitName ?? "Unit ini"}.`}
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="field-label">Nominal Diambil (Rp) *</label>
                          <NominalInput
                            required
                            value={src.amount}
                            onValueChange={(v) =>
                              setNewPosSources((prev) =>
                                prev.map((r) =>
                                  r.key === src.key ? { ...r, amount: v } : r,
                                ),
                              )
                            }
                            placeholder="Contoh: 100.000.000"
                            className="field-control-sm font-mono"
                          />
                          {overSource && (
                            <p className="mt-1 text-[11px] font-semibold text-danger">
                              Melebihi Sisa Tersedia ({formatIDR(chosenRem)})
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <div className="text-xs text-ink-secondary">
                  Total Dipindahkan:{" "}
                  <span className="font-mono text-sm font-semibold text-brand tabular-nums-strict">
                    {formatIDR(totalNewPosTransfer)}
                  </span>{" "}
                  <span className="rounded-[4px] bg-success-bg px-1.5 py-0.5 text-[10px] font-semibold text-success">
                    Total Perusahaan Tetap
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setManualModalOpen(false)}
                    className="btn-secondary h-9 px-4 text-xs"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={manualSubmitting || totalNewPosTransfer <= 0}
                    className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                  >
                    {manualSubmitting
                      ? "Mengirim..."
                      : "Submit Anggaran Baru ke Finance Head"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* MODAL REALOKASI ANGGARAN CAPEX/OPEX (PRIORITAS AD-HOC SENDIRI -> 1 LINGKUP UNIT/DIVISI) */}
      {budgetReallocOpen && (() => {
        const selectedTargetCc = usableCostCenters.find((c) => c.id === budgetReallocTargetCcId) ?? null;
        const targetRegularAllocs = selectedTargetCc
          ? data.budgetAllocations.filter(
              (a) =>
                a.costCenterId === selectedTargetCc.id &&
                a.fiscalYear === budgetReallocYear &&
                !isAdhocAllocation(a),
            )
          : [];
        const targetAdhocAlloc = selectedTargetCc
          ? (data.budgetAllocations.find(
              (a) =>
                a.costCenterId === selectedTargetCc.id &&
                a.fiscalYear === budgetReallocYear &&
                isAdhocAllocation(a),
            ) ?? null)
          : null;
        const targetAdhocOptionValue = targetAdhocAlloc?.id ?? "__TARGET_ADHOC__";
        const targetAdhocRemaining = targetAdhocAlloc
          ? Math.max(
              0,
              targetAdhocAlloc.allocatedAmount -
                targetAdhocAlloc.realizedAmount -
                targetAdhocAlloc.heldAmount,
            )
          : 0;
        const isSelectedTargetAdhoc =
          budgetReallocTargetAllocId === "__TARGET_ADHOC__" ||
          Boolean(targetAdhocAlloc && budgetReallocTargetAllocId === targetAdhocAlloc.id);

        const excludeTargetAllocId =
          budgetReallocTargetAllocId === "__TARGET_ADHOC__"
            ? targetAdhocAlloc?.id
            : budgetReallocTargetAllocId;

        const eligibleSourceAllocs = getEligibleReallocSourcesForTarget({
          yr: budgetReallocYear,
          targetCc: selectedTargetCc,
          excludeAllocId: excludeTargetAllocId,
        }).filter((item) => !(isSelectedTargetAdhoc && item.isOwnCc && item.isAdhoc));
        const ownAdhocRemainingForRealloc = isSelectedTargetAdhoc
          ? 0
          : eligibleSourceAllocs
              .filter((item) => item.isOwnCc && item.isAdhoc)
              .reduce((sum, item) => sum + item.remaining, 0);

        const targetCcOptions: SearchableCcOption[] = usableCostCenters.map((cc) => ({
          id: cc.id,
          code: cc.code,
          name: cc.name,
          levelType: cc.levelType,
        }));

        const handleBudgetTargetCcChange = (nextCcId: string) => {
          setBudgetReallocTargetCcId(nextCcId);
          const nextCc = usableCostCenters.find((c) => c.id === nextCcId) ?? null;
          const nextTargetAllocs = nextCc
            ? data.budgetAllocations.filter(
                (a) =>
                  a.costCenterId === nextCc.id &&
                  a.fiscalYear === budgetReallocYear &&
                  !isAdhocAllocation(a),
              )
            : [];
          const nextTargetAdhoc = nextCc
            ? data.budgetAllocations.find(
                (a) =>
                  a.costCenterId === nextCc.id &&
                  a.fiscalYear === budgetReallocYear &&
                  isAdhocAllocation(a),
              )
            : null;
          const nextAllocId = nextTargetAllocs[0]?.id ?? nextTargetAdhoc?.id ?? "__TARGET_ADHOC__";
          setBudgetReallocTargetAllocId(nextAllocId);

          const nextIsAdhocTarget =
            nextAllocId === "__TARGET_ADHOC__" ||
            Boolean(nextTargetAdhoc && nextAllocId === nextTargetAdhoc.id);
          const nextSources = getEligibleReallocSourcesForTarget({
            yr: budgetReallocYear,
            targetCc: nextCc,
            excludeAllocId: nextAllocId === "__TARGET_ADHOC__" ? nextTargetAdhoc?.id : nextAllocId,
          }).filter((item) => !(nextIsAdhocTarget && item.isOwnCc && item.isAdhoc));
          setBudgetReallocSources([
            {
              key: makeKey(),
              sourceAllocationId: nextSources[0]?.alloc.id ?? "",
              amount: "",
            },
          ]);
        };

        const handleBudgetReallocYearChange = (rawValue: string) => {
          const d = rawValue.replace(/\D/g, "").slice(0, 4);
          const nextYr = d ? Number(d) : 0;
          setBudgetReallocYear(nextYr);
          if (d.length === 4) {
            const nextTargetAllocs = selectedTargetCc
              ? data.budgetAllocations.filter(
                  (a) =>
                    a.costCenterId === selectedTargetCc.id &&
                    a.fiscalYear === nextYr &&
                    !isAdhocAllocation(a),
                )
              : [];
            const nextTargetAllocId = nextTargetAllocs[0]?.id ?? "";
            setBudgetReallocTargetAllocId(nextTargetAllocId);
            const nextEligibleSrc = getEligibleReallocSourcesForTarget({
              yr: nextYr,
              targetCc: selectedTargetCc,
              excludeAllocId: nextTargetAllocId,
            });
            setBudgetReallocSources([
              {
                key: makeKey(),
                sourceAllocationId: nextEligibleSrc[0]?.alloc.id ?? "",
                amount: "",
              },
            ]);
          }
        };

        const totalBudgetTransfer = budgetReallocSources.reduce(
          (sum, s) => sum + (Number.isFinite(Number(s.amount)) ? Math.max(0, Number(s.amount)) : 0),
          0,
        );

        return (
          <div
            className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Realokasi Anggaran CapEx / OpEx"
          >
            <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-ink">
                    Realokasi Anggaran CapEx / OpEx (Total Perusahaan Tetap)
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Pindahkan sisa anggaran dengan mengutamakan Sisa Ad-hoc sendiri terlebih dahulu, lalu Ad-hoc / mata anggaran CapEx/OpEx dalam 1 lingkup Unit/Divisi (Total Pagu 1 Perusahaan tetap). Wajib approval Finance Head.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBudgetReallocOpen(false)}
                  aria-label="Tutup modal realokasi anggaran"
                  className="text-ink-muted hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={(e) => void handleBudgetReallocSubmit(e)} className="mt-4 space-y-4">
                {budgetReallocError && (
                  <div className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                    {budgetReallocError}
                  </div>
                )}

                <div className="w-40">
                  <label htmlFor="budget-realloc-year" className="field-label">
                    Tahun Fiskal *
                  </label>
                  <input
                    id="budget-realloc-year"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={budgetReallocYear ? String(budgetReallocYear) : ""}
                    onChange={(e) => handleBudgetReallocYearChange(e.target.value)}
                    className="field-control-sm font-mono"
                  />
                </div>

                {/* 1. Anggaran Tujuan */}
                <div className="rounded-[6px] border border-brand/30 bg-brand-subtle/30 p-3.5 space-y-3">
                  <p className="text-xs font-semibold text-brand">
                    1. Anggaran Tujuan (Menerima {formatIDR(totalBudgetTransfer)})
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <label className="field-label">Cost Center Tujuan *</label>
                      <SearchableCostCenterSelect
                        value={budgetReallocTargetCcId}
                        options={targetCcOptions}
                        onChange={handleBudgetTargetCcChange}
                        placeholder="Pilih Cost Center tujuan..."
                        emptyMessage="Cost Center tujuan tidak ditemukan."
                      />
                    </div>

                    <div className="sm:col-span-6">
                      <label className="field-label">Mata Anggaran Tujuan *</label>
                      <SearchableCostCenterSelect
                        value={budgetReallocTargetAllocId}
                        options={[
                          ...targetRegularAllocs.map((a) => ({
                            id: a.id,
                            code: `${a.budgetType} · ${a.implementationQuarter ?? "Q1"}`,
                            name: a.budgetName,
                            badgeLabel: a.uid ?? a.budgetType,
                            sublabel: `Sisa ${formatIDR(Math.max(0, a.allocatedAmount - a.realizedAmount - a.heldAmount))}`,
                          })),
                          ...(selectedTargetCc
                            ? [
                                {
                                  id: targetAdhocOptionValue,
                                  code: "AD-HOC",
                                  name: "Ad-hoc",
                                  badgeLabel: targetAdhocAlloc?.uid ?? "Baru",
                                  sublabel: `Sisa ${formatIDR(targetAdhocRemaining)}`,
                                },
                              ]
                            : []),
                        ]}
                        onChange={(nextAllocId) => {
                          setBudgetReallocTargetAllocId(nextAllocId);
                          const nextIsAdhocTarget =
                            nextAllocId === "__TARGET_ADHOC__" ||
                            Boolean(targetAdhocAlloc && nextAllocId === targetAdhocAlloc.id);
                          const nextPool = getEligibleReallocSourcesForTarget({
                            yr: budgetReallocYear,
                            targetCc: selectedTargetCc,
                            excludeAllocId:
                              nextAllocId === "__TARGET_ADHOC__" ? targetAdhocAlloc?.id : nextAllocId,
                          }).filter((item) => !(nextIsAdhocTarget && item.isOwnCc && item.isAdhoc));
                          const fallbackSrc = nextPool[0]?.alloc.id ?? "";
                          setBudgetReallocSources((prev) =>
                            prev.map((row) =>
                              row.sourceAllocationId === nextAllocId ||
                              (nextIsAdhocTarget &&
                                targetAdhocAlloc &&
                                row.sourceAllocationId === targetAdhocAlloc.id)
                                ? { ...row, sourceAllocationId: fallbackSrc }
                                : row,
                            ),
                          );
                        }}
                        placeholder="Pilih Mata Anggaran tujuan..."
                        searchPlaceholder="Cari nama mata anggaran atau Ad-hoc..."
                        emptyMessage="Mata anggaran tujuan tidak ditemukan."
                      />
                    </div>

                    <div className="sm:col-span-12">
                      <label className="field-label">Alasan / Catatan Realokasi (Opsional)</label>
                      <input
                        type="text"
                        value={budgetReallocNotes}
                        onChange={(e) => setBudgetReallocNotes(e.target.value)}
                        placeholder="Contoh: Tambah anggaran CapEx Server dari sisa mata anggaran 1 lingkup"
                        className="field-control-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Mata Anggaran Sumber (Prioritas Ad-hoc Sendiri -> 1 Lingkup) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink">
                      2. Mata Anggaran Sumber (Prioritas Ad-hoc Sendiri → Ad-hoc / CapEx / OpEx 1 Lingkup {selectedTargetCc?.unitName ?? "-"} · Sisa &gt; 0)
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const usedMap = new Map<string, number>();
                        for (const r of budgetReallocSources) {
                          if (!r.sourceAllocationId) continue;
                          const amt = Number.isFinite(Number(r.amount)) ? Math.max(0, Number(r.amount)) : 0;
                          usedMap.set(r.sourceAllocationId, (usedMap.get(r.sourceAllocationId) ?? 0) + amt);
                        }
                        const nextAvailable = eligibleSourceAllocs.find(
                          (item) => item.remaining - (usedMap.get(item.alloc.id) ?? 0) > 0,
                        );
                        setBudgetReallocSources((prev) => [
                          ...prev,
                          {
                            key: makeKey(),
                            sourceAllocationId: nextAvailable?.alloc.id ?? "",
                            amount: "",
                          },
                        ]);
                      }}
                      className="btn-secondary h-8 px-3 text-xs"
                    >
                      <Plus size={14} weight="bold" aria-hidden="true" />
                      <span>Tambah Mata Anggaran Sumber</span>
                    </button>
                  </div>

                  {ownAdhocRemainingForRealloc > 0 && selectedTargetCc && (
                    <div className="rounded-[6px] border border-warning/40 bg-warning-bg px-3 py-2 text-[11px] text-warning">
                      <strong>Prioritas #1 (Ad-hoc Sendiri):</strong> {selectedTargetCc.code} ({selectedTargetCc.ownName}) memiliki Sisa Ad-hoc sendiri sebesar{" "}
                      <span className="font-mono font-semibold">{formatIDR(ownAdhocRemainingForRealloc)}</span>. Wajib dihabiskan terlebih dahulu sebelum memotong sumber anggaran lain.
                    </div>
                  )}

                  {budgetReallocSources.map((src, idx) => {
                    const usedByOtherRows = new Map<string, number>();
                    for (const r of budgetReallocSources) {
                      if (r.key === src.key || !r.sourceAllocationId) continue;
                      const amt = Number.isFinite(Number(r.amount)) ? Math.max(0, Number(r.amount)) : 0;
                      usedByOtherRows.set(
                        r.sourceAllocationId,
                        (usedByOtherRows.get(r.sourceAllocationId) ?? 0) + amt,
                      );
                    }
                    const rowAllocOptions: SearchableCcOption[] = eligibleSourceAllocs
                      .map(({ alloc, cc, remaining, pendingOut, isAdhoc, isOwnCc }) => {
                        const remLeft = Math.max(0, remaining - (usedByOtherRows.get(alloc.id) ?? 0));
                        return { alloc, cc, remLeft, pendingOut, isAdhoc, isOwnCc };
                      })
                      .filter((item) => item.remLeft > 0)
                      .map(({ alloc, cc, remLeft, pendingOut, isAdhoc, isOwnCc }) => ({
                        id: alloc.id,
                        code: isAdhoc
                          ? isOwnCc
                            ? `${cc.code} · AD-HOC (Prioritas #1)`
                            : `${cc.code} · AD-HOC`
                          : `${cc.code} · ${alloc.budgetType}`,
                        name: isAdhoc
                          ? isOwnCc
                            ? `Ad-hoc Sendiri (${cc.ownName})`
                            : `Ad-hoc 1 Lingkup (${cc.ownName})`
                          : `${alloc.budgetName} (${cc.ownName} · ${alloc.implementationQuarter ?? "Q1"})`,
                        levelType: cc.levelType,
                        sublabel:
                          pendingOut > 0
                            ? `Sisa ${formatIDR(remLeft)} (pending ${formatIDR(pendingOut)})`
                            : `Sisa ${formatIDR(remLeft)}`,
                      }));
                    const chosen = eligibleSourceAllocs.find(
                      (item) => item.alloc.id === src.sourceAllocationId,
                    );
                    const chosenRem = chosen
                      ? Math.max(0, chosen.remaining - (usedByOtherRows.get(chosen.alloc.id) ?? 0))
                      : 0;
                    const amtNum = Number(src.amount || 0);
                    const overSource = chosen && amtNum > chosenRem;

                    return (
                      <div
                        key={src.key}
                        className="rounded-[6px] border border-border bg-subtle/40 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
                          <span>Sumber #{idx + 1}</span>
                          {budgetReallocSources.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setBudgetReallocSources((prev) =>
                                  prev.filter((r) => r.key !== src.key),
                                )
                              }
                              className="inline-flex items-center gap-1 text-danger hover:underline"
                            >
                              <Trash size={13} aria-hidden="true" />
                              <span>Hapus</span>
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                          <div className="sm:col-span-8">
                            <label className="field-label">Mata Anggaran Sumber *</label>
                            <SearchableCostCenterSelect
                              value={src.sourceAllocationId}
                              options={rowAllocOptions}
                              onChange={(nextAllocId) =>
                                setBudgetReallocSources((prev) =>
                                  prev.map((r) =>
                                    r.key === src.key
                                      ? { ...r, sourceAllocationId: nextAllocId }
                                      : r,
                                  ),
                                )
                              }
                              placeholder="Cari Ad-hoc atau mata anggaran CapEx/OpEx sumber..."
                              emptyMessage={`Tidak ada sisa Ad-hoc atau mata anggaran CapEx/OpEx tersedia dalam 1 lingkup ${selectedTargetCc?.unitName ?? "Unit ini"}.`}
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="field-label">Nominal Diambil (Rp) *</label>
                            <NominalInput
                              required
                              value={src.amount}
                              onValueChange={(v) =>
                                setBudgetReallocSources((prev) =>
                                  prev.map((r) =>
                                    r.key === src.key ? { ...r, amount: v } : r,
                                  ),
                                )
                              }
                              placeholder="Contoh: 100.000.000"
                              className="field-control-sm font-mono"
                            />
                            {overSource && (
                              <p className="mt-1 text-[11px] font-semibold text-danger">
                                Melebihi Sisa Tersedia ({formatIDR(chosenRem)})
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                  <div className="text-xs text-ink-secondary">
                    Total Dipindahkan:{" "}
                    <span className="font-mono text-sm font-semibold text-brand tabular-nums-strict">
                      {formatIDR(totalBudgetTransfer)}
                    </span>{" "}
                    <span className="rounded-[4px] bg-success-bg px-1.5 py-0.5 text-[10px] font-semibold text-success">
                      Total Perusahaan Tetap
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBudgetReallocOpen(false)}
                      className="btn-secondary h-9 px-4 text-xs"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={budgetReallocSubmitting || totalBudgetTransfer <= 0}
                      className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                    >
                      {budgetReallocSubmitting
                        ? "Mengirim..."
                        : "Submit Realokasi Anggaran ke Finance Head"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
