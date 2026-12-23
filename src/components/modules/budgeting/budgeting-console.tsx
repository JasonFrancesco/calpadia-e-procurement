"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowsLeftRight,
  CaretDown,
  CaretRight,
  CheckCircle,
  DownloadSimple,
  FileText,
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
import {
  computeBudgetRollupSummary,
  computeCostCenterAvailablePagu,
  evaluateBudgetUsageWithAdhoc,
  isAdhocAllocation,
  isAdhocBudgetName,
  isEligibleReallocationSource,
  validateBudgetItemsAgainstPagu,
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
  regularHoldAmount?: number;
  adhocHoldAmount?: number;
  usesAdhoc?: boolean;
  adhocApprovalStage?: "PR" | null;
  plannedQuarter: "Q1" | "Q2" | "Q3" | "Q4";
  plannedYear: number;
  status: string;
  cancelReason: string | null;
  createdAt: string;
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
  fiscalYear: number;
  sources: {
    sourceAllocationId: string;
    sourceCostCenterCode: string;
    sourceCostCenterName: string;
    sourceBudgetName: string;
    sourceBudgetType: "CAPEX" | "OPEX";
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
    pendingDeactivationIds: string[];
    usableCostCenterIds: string[];
  };
}

interface BudgetPreview {
  fiscalYear: number;
  fileName: string;
  totalRows: number;
  totalAnnualAmount: number;
  totalAllocatedAmount: number;
  items: {
    costCenterCode: string;
    costCenterName: string;
    budgetName?: string;
    budgetType: string;
    implementationQuarter?: "Q1" | "Q2" | "Q3" | "Q4";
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
  levelType: CostCenterLevelType;
  sublabel?: string;
}

function SearchableCostCenterSelect({
  value,
  options,
  onChange,
  placeholder = "Pilih Cost Center...",
  emptyMessage = "Tidak ada Cost Center yang sesuai.",
}: {
  value: string;
  options: SearchableCcOption[];
  onChange: (id: string) => void;
  placeholder?: string;
  emptyMessage?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selected = options.find((o) => o.id === value);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter(
        (o) =>
          o.code.toLowerCase().includes(q) ||
          o.name.toLowerCase().includes(q) ||
          (o.sublabel ?? "").toLowerCase().includes(q),
      )
    : options;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="field-control-sm flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="truncate">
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

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-[6px] border border-border-strong bg-panel shadow-lg">
          <div className="border-b border-border bg-subtle/60 p-2">
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari kode atau nama Cost Center..."
              className="h-8 w-full rounded-[5px] border border-border-strong bg-panel px-2.5 text-xs text-ink focus:border-brand focus:outline-none"
            />
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-border/50">
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs text-ink-muted">{emptyMessage}</div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.id === value;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onChange(opt.id);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-subtle ${
                      isSelected ? "bg-brand-subtle/60 font-semibold text-brand" : "text-ink"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate">
                        <span className="font-mono font-semibold">{opt.code}</span> — {opt.name}
                      </p>
                      {opt.sublabel && (
                        <p className="text-[11px] font-mono text-ink-secondary">{opt.sublabel}</p>
                      )}
                    </div>
                    <span className="shrink-0 rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
                      {LEVEL_BADGE[opt.levelType]}
                    </span>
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
  const [planEstimate, setPlanEstimate] = useState("");
  const [planStartDate, setPlanStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [planEndDate, setPlanEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [submittingPlan, setSubmittingPlan] = useState(false);

  // Bagian E: Pembatalan Budget Hold Modal
  const [cancelTarget, setCancelTarget] = useState<BudgetPlan | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  // Pengaturan Total Pagu Anggaran Perusahaan
  const [companyPaguModalOpen, setCompanyPaguModalOpen] = useState(false);
  const [companyPaguInput, setCompanyPaguInput] = useState("");
  const [companyPaguError, setCompanyPaguError] = useState<string | null>(null);
  const [savingCompanyPagu, setSavingCompanyPagu] = useState(false);

  // Bagian A: Import Cost Center Modal
  const [importCcModalOpen, setImportCcModalOpen] = useState(false);
  const [ccFile, setCcFile] = useState<File | null>(null);
  const [ccPreview, setCcPreview] = useState<CostCenterImportPreviewRow[] | null>(null);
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
  const [impYear, setImpYear] = useState(new Date().getFullYear());
  const [impFile, setImpFile] = useState<File | null>(null);
  const [impPreview, setImpPreview] = useState<BudgetPreview | null>(null);
  const [impRowErrors, setImpRowErrors] = useState<ImportRowError[]>([]);
  const [impFormError, setImpFormError] = useState<string | null>(null);
  const [impSubmitting, setImpSubmitting] = useState(false);
  const [impTypeFilter, setImpTypeFilter] = useState<"ALL" | "CAPEX" | "OPEX" | "ADHOC">("ALL");
  const [budgetDetailTarget, setBudgetDetailTarget] = useState<BudgetAllocation | null>(null);
  const [resettingDemo, setResettingDemo] = useState(false);

  // Bagian C2: Input Anggaran Manual via Form (1 atau banyak baris sekaligus -> approval Finance Head)
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualYear, setManualYear] = useState(new Date().getFullYear());
  const [manualRows, setManualRows] = useState<
    {
      key: string;
      costCenterId: string;
      budgetType: "CAPEX" | "OPEX";
      budgetName: string;
      implementationQuarter: "Q1" | "Q2" | "Q3" | "Q4";
      amount: string;
    }[]
  >([]);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSubmitting, setManualSubmitting] = useState(false);

  // Bagian C4: Anggaran Ad-hoc (1 Cost Center = 1 Ad-hoc, tanpa Tipe Anggaran, Kuartal & Nama Anggaran)
  const [adhocModalOpen, setAdhocModalOpen] = useState(false);
  const [adhocYear, setAdhocYear] = useState(new Date().getFullYear());
  const [adhocCcId, setAdhocCcId] = useState("");
  const [adhocAmount, setAdhocAmount] = useState("");
  const [adhocError, setAdhocError] = useState<string | null>(null);
  const [adhocSubmitting, setAdhocSubmitting] = useState(false);

  // Bagian C3: Realokasi / Transfer Anggaran (Zero-Sum: Total Perusahaan Tetap)
  const [reallocModalOpen, setReallocModalOpen] = useState(false);
  const [reallocYear, setReallocYear] = useState(new Date().getFullYear());
  const [reallocSources, setReallocSources] = useState<
    { key: string; sourceCostCenterId: string; amount: string }[]
  >([]);
  const [reallocTargetCcId, setReallocTargetCcId] = useState("");
  const [reallocTargetType, setReallocTargetType] = useState<"CAPEX" | "OPEX">("CAPEX");
  const [reallocTargetName, setReallocTargetName] = useState("");
  const [reallocTargetQuarter, setReallocTargetQuarter] = useState<"Q1" | "Q2" | "Q3" | "Q4">("Q1");
  const [reallocNotes, setReallocNotes] = useState("");
  const [reallocError, setReallocError] = useState<string | null>(null);
  const [reallocSubmitting, setReallocSubmitting] = useState(false);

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
        setAdhocModalOpen(false);
        setCompanyPaguModalOpen(false);
        setReallocModalOpen(false);
        setBudgetDetailTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
  const pendingDeactSet = new Set(data.meta.pendingDeactivationIds);
  const usableSet = new Set(data.meta.usableCostCenterIds);
  const usableCostCenters = data.costCenters.filter((c) => usableSet.has(c.id));

  // Ringkasan saldo per CapEx & OpEx untuk CC terpilih (pisahkan Pos Reguler Excel vs Kantong Ad-hoc Unit Induk)
  const selectedCcObj = ccMap.get(selectedCcId);
  const selectedRootUnitCc = selectedCcObj
    ? selectedCcObj.levelType === "UNIT"
      ? selectedCcObj
      : data.costCenters.find(
          (u) =>
            u.levelType === "UNIT" &&
            u.approvalStatus === "ACTIVE" &&
            u.unitName.trim().toLowerCase() === selectedCcObj.unitName.trim().toLowerCase(),
        )
    : undefined;
  const opexAllocs = data.budgetAllocations.filter(
    (a) => a.costCenterId === selectedCcId && a.fiscalYear === selectedYear && a.budgetType === "OPEX",
  );
  const capexAllocs = data.budgetAllocations.filter(
    (a) => a.costCenterId === selectedCcId && a.fiscalYear === selectedYear && a.budgetType === "CAPEX",
  );
  const universalAdhocAllocs = selectedRootUnitCc
    ? data.budgetAllocations.filter(
        (a) =>
          a.costCenterId === selectedRootUnitCc.id &&
          a.fiscalYear === selectedYear &&
          a.budgetType === "ADHOC",
      )
    : [];
  const opexRegularAllocs = opexAllocs.filter((a) => !isAdhocBudgetName(a.budgetName));
  const opexAdhocAllocs = [
    ...universalAdhocAllocs,
    ...opexAllocs.filter((a) => isAdhocBudgetName(a.budgetName)),
  ];
  const capexRegularAllocs = capexAllocs.filter((a) => !isAdhocBudgetName(a.budgetName));
  const capexAdhocAllocs = [
    ...universalAdhocAllocs,
    ...capexAllocs.filter((a) => isAdhocBudgetName(a.budgetName)),
  ];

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

  const effectiveAllocId =
    selectedAllocId === "ADHOC_ONLY" && activeAdhocAllocs.length > 0
      ? "ADHOC_ONLY"
      : activeRegularAllocs.some((a) => a.id === selectedAllocId)
        ? selectedAllocId
        : (activeRegularAllocs[0]?.id ?? (activeAdhocAllocs.length > 0 ? "ADHOC_ONLY" : ""));

  const isAdhocOnlySelection = effectiveAllocId === "ADHOC_ONLY";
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

  const estNumber = Number(planEstimate || 0);
  const planEval = evaluateBudgetUsageWithAdhoc({
    estimatedAmount: estNumber,
    mode: isAdhocOnlySelection ? "ADHOC_ONLY" : "REGULAR",
    regularRemaining: selectedRegularAlloc
      ? Math.max(0, selectedRegularAlloc.allocatedAmount - selectedRegularAlloc.realizedAmount - selectedRegularAlloc.heldAmount)
      : 0,
    adhocRemaining: activeAdhocRemaining,
  });
  const isHardBlocked =
    !effectiveAllocId || !selectedCcId || (estNumber > 0 && planEval.hardBlocked);

  // Handlers
  const handleSubmitPlan = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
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
          estimatedAmount: Number(planEstimate),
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
      setPlanEstimate("");
      setNotice({ type: "ok", text: json.message ?? "Budget Hold berhasil diterapkan." });
      await loadOverview();
    } catch {
      setNotice({ type: "err", text: "Gangguan jaringan saat mengirim pengajuan budget." });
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
      setCcImportError("Pilih file template Excel (.xlsx) atau CSV (.csv) terlebih dahulu.");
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
      };
      if (!json.ok) {
        setCcImportError(json.error ?? "Validasi file import gagal.");
        setCcRowErrors(json.rowErrors ?? []);
        setCcPreview(null);
        return;
      }
      if (mode === "preview") {
        setCcPreview(json.preview ?? []);
        return;
      }
      setCcPreview(null);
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

  const openCompanyPaguModal = () => {
    const currentVal = data.companyBudgetCeilings?.[String(rollupYear)] ?? 0;
    setCompanyPaguInput(currentVal > 0 ? String(currentVal) : "");
    setCompanyPaguError(null);
    setCompanyPaguModalOpen(true);
  };

  const handleSaveCompanyPagu = async (e: FormEvent) => {
    e.preventDefault();
    setCompanyPaguError(null);
    setNotice(null);
    const val = Number(companyPaguInput);
    if (!Number.isFinite(val) || val < 0) {
      setCompanyPaguError("Masukkan nominal Total Pagu Perusahaan yang valid (>= 0).");
      return;
    }
    setSavingCompanyPagu(true);
    try {
      const res = await fetch("/api/budgeting/company-pagu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fiscalYear: rollupYear, totalPagu: val }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setCompanyPaguError(json.error ?? "Gagal menyimpan Total Pagu Anggaran Perusahaan.");
        return;
      }
      setCompanyPaguModalOpen(false);
      setNotice({ type: "ok", text: json.message ?? "Total Pagu Perusahaan diperbarui." });
      await loadOverview();
    } catch {
      setCompanyPaguError("Gangguan jaringan saat menyimpan Total Pagu Perusahaan.");
    } finally {
      setSavingCompanyPagu(false);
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

  // Bagian C: Import Anggaran Modal (1x import untuk semua Cost Center berstatus Aktif)
  const openImportBudgetModal = () => {
    setImpModalOpen(true);
    setImpFile(null);
    setImpPreview(null);
    setImpRowErrors([]);
    setImpFormError(null);
  };

  const openManualBudgetModal = () => {
    setManualYear(impYear);
    setManualError(null);
    const defaultCcId = usableCostCenters[0]?.id ?? "";
    setManualRows([
      {
        key: makeKey(),
        costCenterId: defaultCcId,
        budgetType: "CAPEX",
        budgetName: "",
        implementationQuarter: "Q1",
        amount: "",
      },
    ]);
    setManualModalOpen(true);
  };

  const handleManualBudgetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setManualError(null);
    setNotice(null);
    if (manualRows.length === 0) {
      setManualError("Minimal harus ada 1 baris anggaran.");
      return;
    }
    const payloadItems = [];
    for (let i = 0; i < manualRows.length; i++) {
      const r = manualRows[i];
      const num = Number(r.amount);
      if (!r.costCenterId) {
        setManualError(`Baris #${i + 1}: Pilih Cost Center terlebih dahulu.`);
        return;
      }
      if (r.budgetName.trim().length < 2) {
        setManualError(`Baris #${i + 1}: Nama Anggaran wajib diisi (min. 2 karakter).`);
        return;
      }
      if (!Number.isFinite(num) || num <= 0) {
        setManualError(`Baris #${i + 1}: Nominal wajib angka lebih dari 0.`);
        return;
      }
      payloadItems.push({
        costCenterId: r.costCenterId,
        budgetType: r.budgetType,
        budgetName: r.budgetName.trim(),
        implementationQuarter: r.implementationQuarter,
        amount: num,
      });
    }

    setManualSubmitting(true);
    try {
      const res = await fetch("/api/budgeting/imports/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fiscalYear: manualYear,
          items: payloadItems,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setManualError(json.error ?? "Gagal mengirim input anggaran manual.");
        return;
      }
      setManualModalOpen(false);
      setTab("imports");
      setNotice({
        type: "ok",
        text: json.message ?? "Input anggaran manual dikirim ke List Approval Finance Head.",
      });
      await loadOverview();
    } catch {
      setManualError("Gangguan jaringan saat mengirim input anggaran manual.");
    } finally {
      setManualSubmitting(false);
    }
  };

  const openAdhocModal = () => {
    const yr = impYear;
    const ccWithAdhoc = new Set(
      data.budgetAllocations
        .filter((a) => a.fiscalYear === yr && isAdhocAllocation(a))
        .map((a) => a.costCenterId),
    );
    const availableUnits = usableCostCenters.filter(
      (c) =>
        c.levelType === "UNIT" &&
        !ccWithAdhoc.has(c.id) &&
        computeCostCenterAvailablePagu({
          costCenter: c,
          allocations: data.budgetAllocations,
          fiscalYear: yr,
          excludeAdhoc: true,
        }) > 0,
    );
    setAdhocYear(yr);
    setAdhocCcId(availableUnits[0]?.id ?? "");
    setAdhocAmount("");
    setAdhocError(null);
    setAdhocModalOpen(true);
  };

  const handleAdhocSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAdhocError(null);
    setNotice(null);
    if (!adhocCcId) {
      setAdhocError("Pilih Cost Center terlebih dahulu.");
      return;
    }
    const amt = Number(adhocAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setAdhocError("Nominal Anggaran Ad-hoc wajib lebih dari 0.");
      return;
    }
    setAdhocSubmitting(true);
    try {
      const res = await fetch("/api/budgeting/adhoc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fiscalYear: adhocYear,
          costCenterId: adhocCcId,
          amount: amt,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setAdhocError(json.error ?? "Gagal mengirim pengajuan Anggaran Ad-hoc.");
        return;
      }
      setAdhocModalOpen(false);
      setTab("imports");
      setNotice({
        type: "ok",
        text: json.message ?? "Pengajuan Anggaran Ad-hoc dikirim ke List Approval Finance Head.",
      });
      await loadOverview();
    } catch {
      setAdhocError("Gangguan jaringan saat mengirim pengajuan Anggaran Ad-hoc.");
    } finally {
      setAdhocSubmitting(false);
    }
  };

  const openReallocModal = (preselectedTargetCcId?: string) => {
    const yr = impYear;
    const remByCc = new Map<string, number>();
    for (const c of data.costCenters) {
      const rem = computeCostCenterAvailablePagu({
        costCenter: c,
        allocations: data.budgetAllocations,
        fiscalYear: yr,
      });
      if (rem > 0) remByCc.set(c.id, rem);
    }
    const defaultTarget =
      (preselectedTargetCcId
        ? usableCostCenters.find((c) => c.id === preselectedTargetCcId)
        : undefined) ?? usableCostCenters[0];
    const eligibleSameUnitCcs = defaultTarget
      ? data.costCenters.filter(
          (c) =>
            isEligibleReallocationSource(c, defaultTarget) &&
            (remByCc.get(c.id) ?? 0) > 0,
        )
      : [];
    setReallocYear(yr);
    setReallocError(null);
    setReallocTargetCcId(defaultTarget?.id ?? "");
    setReallocSources([
      {
        key: makeKey(),
        sourceCostCenterId: eligibleSameUnitCcs[0]?.id ?? "",
        amount: "",
      },
    ]);
    setReallocTargetType("CAPEX");
    setReallocTargetName("");
    setReallocTargetQuarter("Q1");
    setReallocNotes("");
    setReallocModalOpen(true);
  };

  const handleReallocSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setReallocError(null);
    setNotice(null);
    if (reallocSources.length === 0) {
      setReallocError("Minimal pilih 1 Cost Center sumber.");
      return;
    }
    const payloadSources = [];
    for (let i = 0; i < reallocSources.length; i++) {
      const s = reallocSources[i];
      const amt = Number(s.amount);
      if (!s.sourceCostCenterId) {
        setReallocError(`Sumber #${i + 1}: Pilih Cost Center sumber terlebih dahulu.`);
        return;
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        setReallocError(`Sumber #${i + 1}: Nominal pemotongan wajib lebih dari 0.`);
        return;
      }
      payloadSources.push({ sourceCostCenterId: s.sourceCostCenterId, amount: amt });
    }
    if (!reallocTargetCcId) {
      setReallocError("Pilih Cost Center tujuan terlebih dahulu.");
      return;
    }

    setReallocSubmitting(true);
    try {
      const res = await fetch("/api/budgeting/reallocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fiscalYear: reallocYear,
          sources: payloadSources,
          targetCostCenterId: reallocTargetCcId,
          targetBudgetType: reallocTargetType,
          targetQuarter: reallocTargetQuarter,
          notes: reallocNotes.trim(),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setReallocError(json.error ?? "Gagal mengirim pengajuan realokasi pagu.");
        return;
      }
      setReallocModalOpen(false);
      setTab("cost-centers");
      setNotice({
        type: "ok",
        text: json.message ?? "Pengajuan Realokasi Pagu dikirim ke List Approval Finance Head.",
      });
      await loadOverview();
    } catch {
      setReallocError("Gangguan jaringan saat mengirim pengajuan realokasi.");
    } finally {
      setReallocSubmitting(false);
    }
  };

  const handleBudgetImport = async (mode: "preview" | "submit") => {
    if (!impFile) {
      setImpFormError("Pilih file Excel (.xlsx) atau CSV anggaran terlebih dahulu.");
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
            ? [{ id: "monitoring" as const, label: "Ajukan Budget" }]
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
  const companyPlafon = data.companyBudgetCeilings?.[String(rollupYear)] ?? 0;
  const totalDistributedPagu = data.costCenters
    .filter((c) => c.approvalStatus === "ACTIVE")
    .reduce((sum, c) => sum + Math.max(0, Number(c.paguAmount ?? 0)), 0);
  const totalCompanyBudgetShown = Math.max(companyRollup.companyAllocated, totalDistributedPagu);
  const remainingCompanyPagu = Math.max(0, companyPlafon - totalDistributedPagu);

  const companyRollupSection = (
    <section className="surface-card overflow-hidden">
      <div className="space-y-3 border-b border-border bg-subtle/50 px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-ink">
              {showMasterActions
                ? `Master Cost Center & Ringkasan Anggaran (Tahun ${rollupYear})`
                : `Ringkasan Anggaran Perusahaan & Per Unit (Tahun ${rollupYear})`}
            </h2>
            <p className="text-xs text-ink-secondary">
              Total anggaran tiap Unit otomatis dihitung dari anggaran sendiri ditambah seluruh Sub-unit &amp; Sub sub-unit di bawahnya.
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-start gap-6 text-right">
            <div>
              <div className="flex items-center justify-end gap-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  Total Pagu Anggaran Perusahaan
                </p>
                {showMasterActions && isFinanceTeam && (
                  <button
                    type="button"
                    onClick={openCompanyPaguModal}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-border-strong bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-brand hover:bg-brand-subtle"
                  >
                    <PencilSimple size={11} aria-hidden="true" />
                    <span>Atur</span>
                  </button>
                )}
              </div>
              <p className="font-mono text-xl font-bold text-success tabular-nums-strict">
                <AnimatedIDR value={remainingCompanyPagu} />
              </p>
              {companyPlafon > 0 && (
                <p className="font-mono text-[10px] text-ink-muted tabular-nums-strict">
                  Plafon Awal: {formatIDR(companyPlafon)}
                </p>
              )}
            </div>
            <div className="border-l border-border pl-6">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                Total Anggaran Perusahaan ({companyRollup.unitCount} Unit)
              </p>
              <p className="font-mono text-xl font-bold text-brand tabular-nums-strict">
                <AnimatedIDR value={totalCompanyBudgetShown} />
              </p>
            </div>
          </div>
        </div>
        {showMasterActions && (
          <div className="flex flex-wrap items-center gap-2">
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
            {isFinanceTeam && (
              <>
                <button
                  type="button"
                  disabled={totalCompanyBudgetShown <= 0 || activeCostCenterCount === 0}
                  title={
                    totalCompanyBudgetShown > 0
                      ? "Pindahkan Sisa Pagu dari Cost Center sumber ke Cost Center tujuan (Total Perusahaan tetap)"
                      : "Belum ada pagu aktif yang bisa direalokasikan"
                  }
                  onClick={() => openReallocModal()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ArrowsLeftRight size={14} weight="bold" aria-hidden="true" />
                  <span>Realokasi Pagu</span>
                </button>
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

      <div className="calpadia-stagger grid grid-cols-2 gap-3 border-b border-border bg-panel px-5 py-3.5 text-xs sm:grid-cols-4">
        <div>
          <p className="text-ink-muted">Total CapEx</p>
          <p className="mt-0.5 font-mono font-semibold text-ink tabular-nums-strict">
            <AnimatedIDR value={companyRollup.companyCapexAllocated} />
          </p>
        </div>
        <div>
          <p className="text-ink-muted">Total OpEx</p>
          <p className="mt-0.5 font-mono font-semibold text-ink tabular-nums-strict">
            <AnimatedIDR value={companyRollup.companyOpexAllocated} />
          </p>
        </div>
        <div>
          <p className="text-ink-muted">Sedang Di-hold (Pengajuan)</p>
          <p className="mt-0.5 font-mono font-semibold text-warning tabular-nums-strict">
            <AnimatedIDR value={companyRollup.companyHeld} />
          </p>
        </div>
        <div>
          <p className="text-ink-muted">Total Sisa Tersedia</p>
          <p className="mt-0.5 font-mono font-semibold text-success tabular-nums-strict">
            <AnimatedIDR value={companyRollup.companyRemaining} />
          </p>
        </div>
      </div>

      {masterHierarchyRows.length === 0 ? (
        <div className="p-8 text-center text-sm text-ink-secondary">
          Belum ada data Master Cost Center. Klik &quot;Tambah Cost Center&quot; atau lakukan Import CSV/Excel di atas.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                <th className="px-4 py-2.5 align-top">Unit / Sub-unit / Sub sub-unit</th>
                <th className="px-4 py-2.5 text-right align-top">
                  <div>Anggaran Sendiri</div>
                  <div className="text-[10px] font-normal text-ink-muted">Khusus level ini</div>
                </th>
                <th className="px-4 py-2.5 text-right align-top">
                  <div>Total dari Bawahan</div>
                  <div className="text-[10px] font-normal text-ink-muted">Sub-unit di bawahnya</div>
                </th>
                <th className="px-4 py-2.5 text-right align-top">
                  <div>Total Anggaran</div>
                  <div className="text-[10px] font-normal text-ink-muted">Sendiri + Bawahan</div>
                </th>
                <th className="px-4 py-2.5 text-right align-top">
                  <div>Sisa Tersedia</div>
                  <div className="text-[10px] font-normal text-ink-muted">Belum terpakai / di-hold</div>
                </th>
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
                const ownAllocated = node?.ownAllocated ?? 0;
                const childrenAllocated = node?.childrenAllocated ?? 0;
                const rollupAllocated = node?.rollupAllocated ?? 0;
                const rollupRemaining = node?.rollupRemaining ?? 0;
                const hasPendingEdit = pendingEditSet.has(cc.id);
                const hasPendingAncestor = pendingAncestorEditSet.has(cc.id);
                const hasPendingDeact = pendingDeactSet.has(cc.id);
                const editDisabled =
                  cc.approvalStatus !== "ACTIVE" || hasPendingEdit || hasPendingAncestor;
                const hasChildren = childCount > 0;
                const isExpanded = expandedCcIds.has(cc.id);
                const childCountLabel =
                  cc.levelType === "UNIT"
                    ? `${childCount} sub-unit`
                    : `${childCount} sub sub-unit`;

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
                        <span className="rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                          {LEVEL_BADGE[cc.levelType]}
                        </span>
                        {hasChildren && (
                          <span className="rounded-full bg-brand-subtle px-2 py-0.5 text-[10px] font-semibold text-brand">
                            {childCountLabel}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums-strict whitespace-nowrap">
                      {formatIDR(ownAllocated)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums-strict text-ink-secondary whitespace-nowrap">
                      {childCount > 0 ? formatIDR(childrenAllocated) : "-"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                      {formatIDR(rollupAllocated)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-success tabular-nums-strict whitespace-nowrap">
                      {formatIDR(rollupRemaining)}
                    </td>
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
                                      : hasPendingEdit || hasPendingAncestor
                                        ? "Ada usulan edit yang sedang menunggu approval"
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
    <div className="mx-auto max-w-6xl space-y-6">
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
                      Tambahkan Cost Center (Unit / Sub-unit / Sub sub-unit) via Form atau Import CSV/Excel. Kode CC dibuat otomatis oleh sistem dan dikirim ke Finance Head.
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
                      <label htmlFor="mon-cc" className="field-label">Cost Center Aktif</label>
                      <select
                        id="mon-cc"
                        value={selectedCcId}
                        onChange={(e) => setSelectedCcId(e.target.value)}
                        className="field-control-sm"
                      >
                        {usableCostCenters.map((cc) => (
                          <option key={cc.id} value={cc.id}>
                            {cc.code} — {cc.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <label htmlFor="mon-year" className="field-label">Tahun Fiskal</label>
                      <input
                        id="mon-year"
                        type="number"
                        value={selectedYear}
                        onChange={(e) => setSelectedYear(Number(e.target.value))}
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
                              return (
                                <tr
                                  key={a.id}
                                  onClick={() => setSelectedAllocId(a.id)}
                                  className={`cursor-pointer transition-colors ${
                                    isSelected ? "bg-brand-subtle/60" : "hover:bg-subtle/50"
                                  }`}
                                >
                                  <td className="px-3 py-2 font-medium text-ink">
                                    <div className="flex items-center gap-1.5">
                                      <span>{a.budgetName}</span>
                                      {isSelected && (
                                        <span className="rounded-[4px] bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-brand-fg">
                                          Aktif
                                        </span>
                                      )}
                                    </div>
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
                            {activeAdhocAllocs.length > 0 && (
                              <tr
                                onClick={() => setSelectedAllocId("ADHOC_ONLY")}
                                className={`cursor-pointer transition-colors ${
                                  isAdhocOnlySelection
                                    ? "bg-warning-bg/80"
                                    : "bg-warning-bg/30 hover:bg-warning-bg/60"
                                }`}
                              >
                                <td className="px-3 py-2 font-semibold text-warning">
                                  <div className="flex items-center gap-1.5">
                                    <span>Anggaran Ad-hoc {selectedType}</span>
                                    <span className="rounded-[4px] bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                      Approval di PR
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3 py-2 text-center font-mono text-ink-muted">-</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums-strict text-ink-secondary whitespace-nowrap">
                                  {formatIDR(activeAdhocAllocated)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict text-warning whitespace-nowrap">
                                  {formatIDR(activeAdhocRemaining)}
                                </td>
                              </tr>
                            )}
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
                        label={`Utilisasi Alokasi ${selectedType} ${selectedYear}`}
                        limitAmount={allocatedAmt}
                        baseUsedAmount={realizedAmt}
                        heldAmount={heldAmt}
                        incomingAmount={estNumber > 0 ? estNumber : 0}
                        baseLabel="Realisasi"
                        heldLabel="Budget Hold Aktif"
                        incomingLabel="Simulasi Pengajuan Baru"
                        limitLabel="Alokasi"
                      />
                      <dl className="ledger-rule divide-y divide-border text-sm">
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-ink-secondary">Anggaran Tahunan</dt>
                          <dd className="tabular-nums-strict font-mono font-medium text-ink">{formatIDR(annualAmt)}</dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-ink-secondary">Alokasi Anggaran</dt>
                          <dd className="tabular-nums-strict font-mono font-medium text-ink">{formatIDR(allocatedAmt)}</dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-ink-secondary">Realisasi</dt>
                          <dd className="tabular-nums-strict font-mono text-ink-secondary">{formatIDR(realizedAmt)}</dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-ink-secondary">Total Budget Hold Aktif</dt>
                          <dd className="tabular-nums-strict font-mono font-medium text-warning">{formatIDR(heldAmt)}</dd>
                        </div>
                        <div className="flex items-center justify-between bg-subtle/60 px-2 py-3">
                          <dt className="font-semibold text-ink">Sisa Anggaran (Alokasi − Realisasi − Hold)</dt>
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
                    <h2 className="text-base font-semibold text-ink">Ajukan Penggunaan Budget</h2>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      Pilih Nama Anggaran dari tabel Excel. Nominal melebihi pos Excel dapat mengambil Sisa Ad-hoc (approval di tahap PR).
                    </p>
                  </div>
                  <span className="page-eyebrow shrink-0">{selectedType} {selectedYear}</span>
                </div>
                <form onSubmit={handleSubmitPlan} className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="bp-alloc" className="field-label">
                      Nama Anggaran (dari Tabel Excel) <span className="text-danger">*</span>
                    </label>
                    <select
                      id="bp-alloc"
                      value={effectiveAllocId}
                      onChange={(e) => setSelectedAllocId(e.target.value)}
                      className="field-control"
                      disabled={activeRegularAllocs.length === 0 && activeAdhocAllocs.length === 0}
                    >
                      {activeRegularAllocs.length === 0 && activeAdhocAllocs.length === 0 && (
                        <option value="">Belum ada pos anggaran aktif</option>
                      )}
                      {activeRegularAllocs.map((a) => {
                        const rem = Math.max(0, a.allocatedAmount - a.realizedAmount - a.heldAmount);
                        return (
                          <option key={a.id} value={a.id}>
                            {a.budgetName} ({a.implementationQuarter ?? "Q1"}) — Sisa {formatIDR(rem)}
                          </option>
                        );
                      })}
                      {activeAdhocAllocs.length > 0 && (
                        <option value="ADHOC_ONLY">
                          Belanja Ad-hoc (Di luar rencana Excel) — Sisa Ad-hoc {formatIDR(activeAdhocRemaining)}
                        </option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="bp-title" className="field-label">
                      Judul / Keterangan Pengajuan <span className="text-danger">*</span>
                    </label>
                    <input
                      id="bp-title"
                      type="text"
                      required
                      value={planTitle}
                      onChange={(e) => setPlanTitle(e.target.value)}
                      placeholder="Contoh: Pengadaan Perangkat Jaringan Q1"
                      className="field-control placeholder:text-ink-muted"
                    />
                  </div>

                  <div>
                    <label htmlFor="bp-est" className="field-label">
                      Estimasi Nominal (Rp) <span className="text-danger">*</span>
                    </label>
                    <input
                      id="bp-est"
                      type="number"
                      min={1}
                      required
                      value={planEstimate}
                      onChange={(e) => setPlanEstimate(e.target.value)}
                      placeholder="Masukkan nominal tanpa titik"
                      className="field-control font-mono placeholder:font-sans placeholder:text-ink-muted"
                    />
                    {estNumber > 0 && (
                      <p className="field-hint font-mono text-brand">
                        Terbaca: {formatIDR(estNumber)}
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
                        value={planStartDate}
                        onChange={(e) => setPlanStartDate(e.target.value)}
                        className="field-control"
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
                        value={planEndDate}
                        onChange={(e) => setPlanEndDate(e.target.value)}
                        className="field-control"
                      />
                    </div>
                  </div>

                  <div
                    className={`transition-colors duration-200 ${
                      isHardBlocked
                        ? "rounded-[4px] border border-danger/50 bg-danger-bg p-3 text-xs text-danger"
                        : estNumber > 0 && planEval.usesAdhoc
                          ? "rounded-[4px] border border-warning/50 bg-warning-bg p-3 text-xs text-warning"
                          : "rounded-[4px] border border-success/40 bg-success-bg p-3 text-xs text-success"
                    }`}
                  >
                    <div className="flex justify-between font-semibold">
                      <span>
                        {isAdhocOnlySelection
                          ? `Sisa Ad-hoc (${selectedType}):`
                          : `Sisa Pos Excel (${selectedType}):`}
                      </span>
                      <span className="font-mono">{formatIDR(remainingAmt)}</span>
                    </div>
                    {!isAdhocOnlySelection && activeAdhocAllocs.length > 0 && (
                      <div className="mt-1 flex justify-between text-[11px] opacity-90">
                        <span>Sisa Cadangan Ad-hoc ({selectedType}):</span>
                        <span className="font-mono font-semibold">{formatIDR(activeAdhocRemaining)}</span>
                      </div>
                    )}
                    {estNumber > 0 && planEval.hardBlocked && effectiveAllocId && (
                      <p className="mt-1.5 font-semibold">
                        HARD BLOCK: Estimasi nominal melebihi batas anggaran tersedia sebesar{" "}
                        {formatIDR(planEval.shortfall)}. Pengajuan tidak dapat disimpan.
                      </p>
                    )}
                    {estNumber > 0 && !planEval.hardBlocked && planEval.usesAdhoc && (
                      <p className="mt-1.5 font-semibold">
                        {isAdhocOnlySelection
                          ? `Menggunakan Anggaran Ad-hoc sebesar ${formatIDR(planEval.adhocHoldAmount)}. Approval penggunaan Ad-hoc akan diproses di tahap PR.`
                          : `Melebihi pos Excel: mengambil ${formatIDR(planEval.regularHoldAmount)} dari pos Excel + ${formatIDR(planEval.adhocHoldAmount)} dari Sisa Ad-hoc. Approval Ad-hoc diproses di tahap PR.`}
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
                    disabled={submittingPlan || !effectiveAllocId || (estNumber > 0 && planEval.hardBlocked)}
                    className="h-10 w-full rounded-[6px] bg-brand px-4 text-sm font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                  >
                    {submittingPlan
                      ? "Memproses Budget Hold..."
                      : estNumber > 0 && !planEval.hardBlocked && planEval.usesAdhoc
                        ? "Submit Pengajuan (Dengan Ad-hoc · Approval PR)"
                        : "Submit Pengajuan Budget"}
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
              Tanpa approval: pengajuan berstatus &quot;Dalam Pengajuan Budget&quot; dapat dibatalkan untuk melepaskan Budget Hold ke Sisa Anggaran jenis yang sama (CapEx / OpEx).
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
                      Belum ada pengajuan Budget Hold. Ajukan penggunaan budget pada tab Monitoring &amp; Ajukan Budget.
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
                              Pos Anggaran: <span className="font-medium text-ink-secondary">{plan.budgetName}</span>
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
                          {formatIDR(plan.estimatedAmount)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={
                              plan.status === "HOLD_BUDGET_SUBMITTED"
                                ? "inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning"
                                : plan.status === "CANCELLED"
                                  ? "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger"
                                  : "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success"
                            }
                          >
                            {plan.status === "HOLD_BUDGET_SUBMITTED"
                              ? "Dalam Pengajuan Budget"
                              : plan.status === "CANCELLED"
                                ? "Dibatalkan"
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

      {/* TAB 3: MASTER COST CENTER & REALOKASI ANGGARAN (BAGIAN A, A2, B, C3) */}
      {activeTab === "cost-centers" && (
        <div className="space-y-6">
          {companyRollupSection}

          {/* Riwayat Realokasi / Transfer Anggaran */}
          {(data.budgetReallocations ?? []).length > 0 && (
            <section className="rounded-[6px] border border-border bg-panel">
              <div className="border-b border-border px-5 py-3.5">
                <h2 className="text-sm font-semibold text-ink">
                  Riwayat Realokasi Pagu (Total Perusahaan Tetap)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                      <th className="px-4 py-2.5">Kode</th>
                      <th className="px-4 py-2.5">Cost Center Sumber</th>
                      <th className="px-4 py-2.5">Tujuan Penerima</th>
                      <th className="px-4 py-2.5 text-right">Nominal Transfer</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(data.budgetReallocations ?? []).map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-mono font-semibold text-brand whitespace-nowrap">
                          {r.reallocationCode}
                        </td>
                        <td className="px-4 py-3 text-ink-secondary">
                          {r.sources.map((s, idx) => (
                            <div key={`${s.sourceAllocationId}-${idx}`}>
                              <span className="font-mono font-semibold text-ink">{s.sourceCostCenterCode}</span>{" "}
                              ({s.sourceCostCenterName}):{" "}
                              <span className="font-mono text-danger">-{formatIDR(s.amount)}</span>
                            </div>
                          ))}
                        </td>
                        <td className="px-4 py-3 text-ink">
                          <span className="font-mono font-semibold text-brand">{r.targetCostCenterCode}</span>{" "}
                          — {r.targetBudgetName} ({r.targetBudgetType} · {r.targetQuarter})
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
          )}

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
                            ? `Import CSV/Excel (${b.sourceFileName ?? "-"})`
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

            // Kumpulkan nama pos anggaran dari batch import yang disetujui untuk tahun terpilih
            const importItemsByKey = new Map<
              string,
              { itemName: string; allocatedBudget: number; fileName: string }[]
            >();
            for (const b of data.budgetImportBatches) {
              if (b.status !== "APPROVED" || b.fiscalYear !== impYear || !b.items) continue;
              for (const it of b.items) {
                const key = `${it.costCenterId}::${it.budgetType}`;
                const list = importItemsByKey.get(key) ?? [];
                list.push({
                  itemName: it.itemName?.trim() || `Alokasi ${it.budgetType}`,
                  allocatedBudget: it.allocatedBudget,
                  fileName: b.fileName,
                });
                importItemsByKey.set(key, list);
              }
            }

            const yearAllocs = data.budgetAllocations.filter((a) => a.fiscalYear === impYear);
            const capexCount = yearAllocs.filter((a) => a.budgetType === "CAPEX").length;
            const opexCount = yearAllocs.filter((a) => a.budgetType === "OPEX").length;
            const adhocCount = yearAllocs.filter((a) => isAdhocAllocation(a)).length;
            const filteredAllocs =
              impTypeFilter === "ALL"
                ? yearAllocs
                : impTypeFilter === "ADHOC"
                  ? yearAllocs.filter((a) => isAdhocAllocation(a))
                  : yearAllocs.filter((a) => a.budgetType === impTypeFilter);

            return (
              <section className="surface-card overflow-hidden">
                <div className="space-y-3 border-b border-border bg-subtle/50 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-ink">
                        Data Anggaran per Cost Center ({impYear})
                      </h2>
                      <p className="text-xs text-ink-secondary">
                        Menampilkan data anggaran aktif sesuai format template Excel beserta sisa anggaran real-time. Klik <strong className="text-ink">&quot;Lihat Detail&quot;</strong> untuk rincian alokasi, hold, dan mutasi.
                      </p>
                    </div>
                    {isFinanceTeam && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={activeCostCenterCount === 0}
                          title={
                            activeCostCenterCount > 0
                              ? "Import Data Anggaran untuk seluruh unit / Cost Center Aktif sekaligus"
                              : "Minimal harus ada 1 Cost Center berstatus Aktif sebelum import anggaran"
                          }
                          onClick={openImportBudgetModal}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-brand bg-brand-subtle px-3 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <UploadSimple size={14} weight="bold" aria-hidden="true" />
                          <span>Import Data Anggaran</span>
                        </button>
                        <button
                          type="button"
                          disabled={activeCostCenterCount === 0}
                          title={
                            activeCostCenterCount > 0
                              ? "Tambah Anggaran Ad-hoc (1 Cost Center = 1 Ad-hoc)"
                              : "Minimal harus ada 1 Cost Center berstatus Aktif"
                          }
                          onClick={openAdhocModal}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-warning/50 bg-warning-bg px-3 text-xs font-semibold text-warning hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Plus size={14} weight="bold" aria-hidden="true" />
                          <span>Anggaran Ad-hoc</span>
                        </button>
                        <button
                          type="button"
                          disabled={activeCostCenterCount === 0}
                          title={
                            activeCostCenterCount > 0
                              ? "Input Data Anggaran secara manual melalui form"
                              : "Minimal harus ada 1 Cost Center berstatus Aktif sebelum input anggaran"
                          }
                          onClick={openManualBudgetModal}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-brand px-3 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Plus size={14} weight="bold" aria-hidden="true" />
                          <span>Input Anggaran Manual</span>
                        </button>
                      </div>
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
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                        <th className="px-4 py-2.5">Kode CC</th>
                        <th className="px-4 py-2.5">Nama Unit</th>
                        <th className="px-4 py-2.5">Tipe Anggaran</th>
                        <th className="px-4 py-2.5">Nama Anggaran</th>
                        <th className="px-4 py-2.5">Kuartal</th>
                        <th className="px-4 py-2.5 text-right">Nominal / Sisa Anggaran</th>
                        <th className="px-4 py-2.5 text-right">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredAllocs.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                            Belum ada data anggaran aktif untuk tahun {impYear}. Gunakan tombol &quot;Import Data Anggaran&quot; di kanan atas.
                          </td>
                        </tr>
                      ) : (
                        filteredAllocs.map((alloc) => {
                          const cc = ccMap.get(alloc.costCenterId);
                          const remaining =
                            alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount;
                          const isPureAdhoc = alloc.budgetType === "ADHOC";
                          const namaAnggaranSummary = isPureAdhoc
                            ? "—"
                            : alloc.budgetName || `Anggaran ${alloc.budgetType} ${alloc.fiscalYear}`;

                          return (
                            <tr key={alloc.id} className="hover:bg-subtle/40">
                              <td className="px-4 py-2.5 font-mono font-semibold text-ink whitespace-nowrap">
                                {cc?.code ?? "-"}
                              </td>
                              <td className="px-4 py-2.5 font-medium text-ink">
                                {cc?.name ?? "-"}
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap">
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
                              <td className="px-4 py-2.5 text-ink max-w-[240px] truncate" title={namaAnggaranSummary}>
                                {namaAnggaranSummary}
                              </td>
                              <td className="px-4 py-2.5 font-mono font-semibold text-ink-secondary whitespace-nowrap">
                                {isPureAdhoc ? "—" : (alloc.implementationQuarter ?? "Q1")}
                              </td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <p
                                  className={`font-mono font-semibold tabular-nums-strict ${
                                    remaining > 0 ? "text-success" : "text-danger"
                                  }`}
                                >
                                  Sisa: {formatIDR(remaining)}
                                </p>
                                <p className="font-mono text-[10px] text-ink-muted tabular-nums-strict">
                                  Total: {formatIDR(alloc.allocatedAmount)} · Hold: {formatIDR(alloc.heldAmount)}
                                </p>
                              </td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setBudgetDetailTarget(alloc)}
                                  className="inline-flex h-7 items-center rounded-[5px] border border-brand bg-brand-subtle px-2.5 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                                >
                                  Lihat Detail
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

      {/* MODAL IMPORT DATA ANGGARAN (1x Import merangkap seluruh unit / Cost Center Aktif) */}
      {impModalOpen && (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Import Data Anggaran"
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Import Data Anggaran (Semua Unit / Cost Center Aktif)
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Satu kali import merangkap seluruh Cost Center berstatus Aktif ({activeCostCenterCount} unit). Data yang disubmit berstatus Menunggu Approval Finance Head.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImpModalOpen(false)}
                aria-label="Tutup modal Import Data Anggaran"
                className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Step 1: Link unduh template (Excel/CSV dengan auto-generate Kode CC & Nama Unit) */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-border bg-subtle/50 px-4 py-3">
                <div className="text-xs space-y-1">
                  <p className="font-semibold text-ink">
                    1. Unduh Template Data Anggaran (Excel / CSV)
                  </p>
                  <p className="text-ink-secondary">
                    Kolom template: <code className="font-mono">Kode CC</code> (Dropdown dari Master Data Cost Center),{" "}
                    <code className="font-mono">Nama Unit</code> (otomatis),{" "}
                    <code className="font-mono">Tipe Anggaran</code> (Capex / Opex),{" "}
                    <code className="font-mono">Nama Anggaran</code>,{" "}
                    <code className="font-mono">Kuartal Implementasi</code> (Q1–Q4), dan{" "}
                    <code className="font-mono">Nominal</code>.
                  </p>
                  <p className="text-ink-muted">
                    Contoh: <code className="font-mono">CC-01, IT, Capex, Pengadaan Server, Q2, 1000000000</code>. 1 Sub sub-unit dapat memiliki banyak Nama Anggaran (baris kosong otomatis dilewati).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/api/templates/budget?format=xlsx"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle"
                  >
                    <DownloadSimple size={15} aria-hidden="true" />
                    <span>Unduh Template Excel (.xlsx)</span>
                  </a>
                  <a
                    href="/api/templates/budget?format=csv"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle"
                  >
                    <DownloadSimple size={15} aria-hidden="true" />
                    <span>Unduh Template CSV (.csv)</span>
                  </a>
                </div>
              </div>

              {/* Step 2: Pilih Tahun Anggaran dan file import, lalu klik Upload */}
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="modal-imp-year" className="mb-1 block text-xs font-semibold text-ink">
                    Tahun Anggaran
                  </label>
                  <input
                    id="modal-imp-year"
                    type="number"
                    value={impYear}
                    onChange={(e) => setImpYear(Number(e.target.value))}
                    className="h-9 w-28 rounded-[4px] border border-border-strong bg-panel px-3 font-mono text-xs text-ink"
                  />
                </div>
                <div className="flex-1 min-w-[220px]">
                  <label htmlFor="modal-imp-file" className="mb-1 block text-xs font-semibold text-ink">
                    File Import Anggaran (Excel/CSV, maks. 5 MB)
                  </label>
                  <input
                    id="modal-imp-file"
                    type="file"
                    accept=".xlsx,.csv"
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
                    </div>
                    <button
                      type="button"
                      disabled={impSubmitting}
                      onClick={() => void handleBudgetImport("submit")}
                      className="h-9 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                    >
                      {impSubmitting ? "Mengirim..." : "Submit untuk Approval"}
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
                          <th className="px-3 py-2 text-right">Nominal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-panel">
                        {impPreview.items.map((it, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-mono font-semibold text-ink whitespace-nowrap">
                              {it.costCenterCode}
                            </td>
                            <td className="px-3 py-2 text-ink">{it.costCenterName}</td>
                            <td className="px-3 py-2 font-mono text-brand">{it.budgetType}</td>
                            <td className="px-3 py-2 text-ink">{it.budgetName ?? it.itemName ?? "-"}</td>
                            <td className="px-3 py-2 font-mono text-ink-secondary">{it.implementationQuarter ?? "Q1"}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap">
                              {formatIDR(it.allocatedBudget)}
                            </td>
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
                  Import Cost Center (CSV / Excel)
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Hanya untuk Cost Center baru. Template tidak memiliki kolom kode &amp; nama (kolom:{" "}
                  <code className="font-mono">unit</code> wajib,{" "}
                  <code className="font-mono">sub_unit</code>,{" "}
                  <code className="font-mono">sub_sub_unit</code>,{" "}
                  <code className="font-mono">pagu_anggaran</code> &amp;{" "}
                  <code className="font-mono">adhoc</code> opsional). Kode CC dibuat otomatis oleh sistem.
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
              {/* Link Unduh Template CSV / Excel */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-border bg-subtle/50 px-4 py-3">
                <div className="text-xs">
                  <p className="font-semibold text-ink">1. Unduh Template Import Cost Center</p>
                  <p className="text-ink-secondary">
                    Format CSV atau Excel tanpa kolom kode &amp; nama (maks. 5 MB).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/api/templates/cost-center?format=xlsx"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle"
                  >
                    <DownloadSimple size={15} aria-hidden="true" />
                    <span>Unduh Template Excel (.xlsx)</span>
                  </a>
                  <a
                    href="/api/templates/cost-center?format=csv"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle"
                  >
                    <DownloadSimple size={15} aria-hidden="true" />
                    <span>Unduh Template CSV (.csv)</span>
                  </a>
                </div>
              </div>

              {/* Pilih File & Upload */}
              <div className="space-y-2">
                <label htmlFor="modal-cc-file" className="block text-xs font-semibold text-ink">
                  2. Pilih File Template yang Sudah Diisi, lalu Klik &quot;Upload&quot;
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    id="modal-cc-file"
                    type="file"
                    accept=".xlsx,.csv"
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
                    <p className="text-xs font-semibold text-ink">
                      3. Review Preview Data Import ({ccPreview.length} Cost Center baru — belum tersimpan)
                    </p>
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
                          <tr key={r.rowNo}>
                            <td className="px-3 py-2 font-mono font-semibold text-brand">{r.previewCode}</td>
                            <td className="px-3 py-2 font-medium text-ink">{r.fullName}</td>
                            <td className="px-3 py-2 text-ink-secondary">{LEVEL_BADGE[r.levelType]}</td>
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
                  <div className="sm:col-span-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="add-unit-pagu" className="mb-1 block text-xs font-semibold text-ink">
                        Pagu Anggaran Unit (Rp)
                      </label>
                      <input
                        id="add-unit-pagu"
                        type="number"
                        min={0}
                        value={addUnitPagu}
                        onChange={(e) => setAddUnitPagu(e.target.value)}
                        placeholder="Contoh: 1000000000"
                        className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 font-mono text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="add-unit-adhoc" className="mb-1 block text-xs font-semibold text-ink">
                        Anggaran Ad-hoc Unit (Rp · Opsional)
                      </label>
                      <input
                        id="add-unit-adhoc"
                        type="number"
                        min={0}
                        value={addUnitAdhoc}
                        onChange={(e) => setAddUnitAdhoc(e.target.value)}
                        placeholder="Contoh: 200000000 (opsional, <= Pagu Unit)"
                        className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 font-mono text-sm text-ink"
                      />
                      {Number(addUnitAdhoc || 0) > 0 &&
                        Number(addUnitAdhoc || 0) > Number(addUnitPagu || 0) && (
                          <p className="mt-1 text-[11px] font-semibold text-danger">
                            HARD BLOCK: Ad-hoc tidak boleh melebihi Pagu Anggaran Unit.
                          </p>
                        )}
                    </div>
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
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-[11px] font-semibold text-ink">
                          Pagu Anggaran Sub-unit (Rp)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={su.paguAmount ?? ""}
                          onChange={(e) =>
                            setAddSubUnits((prev) =>
                              prev.map((item) =>
                                item.key === su.key ? { ...item, paguAmount: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="Contoh: 500000000"
                          className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink"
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
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] font-semibold text-ink">
                                Pagu Anggaran Sub sub-unit (Rp)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={ssu.paguAmount ?? ""}
                                onChange={(e) =>
                                  setAddSubUnits((prev) =>
                                    prev.map((item) =>
                                      item.key === su.key
                                        ? {
                                            ...item,
                                            subSubUnits: item.subSubUnits.map((c) =>
                                              c.key === ssu.key
                                                ? { ...c, paguAmount: e.target.value }
                                                : c,
                                            ),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                placeholder="Contoh: 250000000"
                                className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink"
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                <div>
                  <label htmlFor="ec-pagu" className="mb-1 block text-xs font-semibold text-ink-secondary">
                    Pagu Anggaran (Read-only · Ubah via Realokasi Pagu)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="ec-pagu"
                      type="text"
                      readOnly
                      value={formatIDR(Number(editPaguAmount || 0))}
                      className="h-9 flex-1 rounded-[4px] border border-border bg-subtle px-3 font-mono text-sm font-semibold text-ink-secondary"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = editTarget.id;
                        setEditTarget(null);
                        openReallocModal(targetId);
                      }}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[5px] border border-brand bg-brand-subtle px-3 text-xs font-semibold text-brand hover:bg-brand hover:text-brand-fg"
                    >
                      <ArrowsLeftRight size={14} weight="bold" aria-hidden="true" />
                      <span>Realokasi Pagu</span>
                    </button>
                  </div>
                </div>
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
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] font-semibold text-ink">
                            Pagu Anggaran Sub-unit (Rp)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={su.paguAmount ?? ""}
                            onChange={(e) =>
                              setEditNewSubUnits((prev) =>
                                prev.map((item) =>
                                  item.key === su.key ? { ...item, paguAmount: e.target.value } : item,
                                ),
                              )
                            }
                            placeholder="Contoh: 500000000"
                            className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink"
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
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] font-semibold text-ink">
                                Pagu Anggaran Sub sub-unit (Rp)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={ssu.paguAmount ?? ""}
                                onChange={(e) =>
                                  setEditNewSubUnits((prev) =>
                                    prev.map((item) =>
                                      item.key === su.key
                                        ? {
                                            ...item,
                                            subSubUnits: item.subSubUnits.map((c) =>
                                              c.key === ssu.key
                                                ? { ...c, paguAmount: e.target.value }
                                                : c,
                                            ),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                placeholder="Contoh: 250000000"
                                className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink"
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
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-semibold text-ink">
                            Pagu Anggaran Sub sub-unit (Rp)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={ssu.paguAmount ?? ""}
                            onChange={(e) =>
                              setEditNewSubSubUnits((prev) =>
                                prev.map((item) =>
                                  item.key === ssu.key
                                    ? { ...item, paguAmount: e.target.value }
                                    : item,
                                ),
                              )
                            }
                            placeholder="Contoh: 250000000"
                            className="h-8 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink"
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

      {/* MODAL DETAIL ANGGARAN PER COST CENTER */}
      {budgetDetailTarget && (() => {
        const cc = ccMap.get(budgetDetailTarget.costCenterId);
        const remaining =
          budgetDetailTarget.allocatedAmount -
          budgetDetailTarget.realizedAmount -
          budgetDetailTarget.heldAmount;
        const relatedImportItems = data.budgetImportBatches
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
                itemName: it.itemName?.trim() || `Alokasi ${it.budgetType}`,
                allocatedBudget: it.allocatedBudget,
                fileName: b.fileName,
              })),
          );
        const relatedPlans = data.budgetPlans.filter(
          (p) =>
            p.costCenterId === budgetDetailTarget.costCenterId &&
            p.budgetType === budgetDetailTarget.budgetType &&
            p.plannedYear === budgetDetailTarget.fiscalYear,
        );

        return (
          <div
            className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Detail Anggaran Cost Center"
          >
            <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-lg">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-brand">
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
                  label={`Utilisasi Anggaran ${budgetDetailTarget.budgetType} ${budgetDetailTarget.fiscalYear}`}
                  limitAmount={budgetDetailTarget.allocatedAmount}
                  baseUsedAmount={budgetDetailTarget.realizedAmount}
                  heldAmount={budgetDetailTarget.heldAmount}
                  baseLabel="Realisasi"
                  heldLabel="Budget Hold Aktif"
                  limitLabel="Total Alokasi"
                />

                <dl className="divide-y divide-border rounded-[6px] border border-border bg-subtle/40 px-4 text-xs">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-ink-secondary">Anggaran Tahunan</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums-strict">
                      {formatIDR(budgetDetailTarget.annualAmount)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-ink-secondary">Alokasi Anggaran Aktif</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums-strict">
                      {formatIDR(budgetDetailTarget.allocatedAmount)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-ink-secondary">Realisasi</dt>
                    <dd className="font-mono text-ink-secondary tabular-nums-strict">
                      {formatIDR(budgetDetailTarget.realizedAmount)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-ink-secondary">Total Budget Hold Aktif</dt>
                    <dd className="font-mono font-semibold text-warning tabular-nums-strict">
                      {formatIDR(budgetDetailTarget.heldAmount)}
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

                {relatedImportItems.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-xs font-semibold text-ink">
                      Rincian Pos Anggaran (Hasil Import Disetujui)
                    </h3>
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
                              <td className="px-3 py-2 font-medium text-ink">{it.itemName}</td>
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

                <div>
                  <h3 className="mb-2 text-xs font-semibold text-ink">
                    Daftar Pengajuan Budget Hold ({relatedPlans.length})
                  </h3>
                  {relatedPlans.length === 0 ? (
                    <p className="rounded-[6px] border border-border bg-subtle/40 px-3 py-3 text-xs text-ink-muted">
                      Belum ada pengajuan Budget Hold pada Cost Center dan tipe anggaran ini.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-[6px] border border-border">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                            <th className="px-3 py-2">Kode</th>
                            <th className="px-3 py-2">Judul Rencana Belanja</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2 text-right">Nominal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {relatedPlans.map((p) => (
                            <tr key={p.id}>
                              <td className="px-3 py-2 font-mono font-semibold text-brand whitespace-nowrap">
                                {p.planCode}
                              </td>
                              <td className="px-3 py-2 text-ink">{p.title}</td>
                              <td className="px-3 py-2 whitespace-nowrap text-ink-secondary">
                                {p.status}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap">
                                {formatIDR(p.estimatedAmount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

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

      {/* MODAL INPUT DATA ANGGARAN MANUAL */}
      {manualModalOpen && (() => {
        const manualIncomingForPagu = manualRows
          .filter((r) => r.costCenterId && Number(r.amount) > 0)
          .map((r) => ({
            costCenterId: r.costCenterId,
            budgetType: r.budgetType,
            budgetName: r.budgetName.trim() || `Pos ${r.key}`,
            implementationQuarter: r.implementationQuarter,
            allocatedBudget: Number(r.amount),
          }));
        const manualPaguViolations = validateBudgetItemsAgainstPagu({
          fiscalYear: manualYear,
          costCenters: data.costCenters,
          existingAllocations: data.budgetAllocations,
          incomingItems: manualIncomingForPagu,
        });
        const manualHardBlocked = manualPaguViolations.length > 0;

        return (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Input Data Anggaran Manual"
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Input Data Anggaran Manual
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Tambahkan satu atau beberapa pos anggaran secara manual. Total nominal per Cost Center tidak boleh melebihi Pagu Anggaran Cost Center (Hard Block). Semua baris dikirim sebagai 1 batch ke List Approval Finance Head.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                aria-label="Tutup modal input anggaran manual"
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

              {manualHardBlocked && (
                <div
                  role="alert"
                  className="rounded-[6px] border border-danger bg-danger-bg px-3.5 py-2.5 text-xs text-danger space-y-1"
                >
                  <p className="font-semibold">
                    HARD BLOCK: Total anggaran melebihi Pagu Anggaran Cost Center
                  </p>
                  {manualPaguViolations.map((v) => (
                    <p key={v.costCenterId}>
                      • <span className="font-mono font-semibold">{v.costCenterCode}</span> ({v.costCenterName}): Total menjadi{" "}
                      <span className="font-mono font-semibold">{formatIDR(v.projectedTotal)}</span> melebihi Pagu{" "}
                      <span className="font-mono font-semibold">{formatIDR(v.paguAmount)}</span> (lebih{" "}
                      <span className="font-mono font-semibold">{formatIDR(v.excessAmount)}</span>).
                    </p>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="w-40">
                  <label htmlFor="manual-year" className="field-label">
                    Tahun Fiskal <span className="text-danger">*</span>
                  </label>
                  <input
                    id="manual-year"
                    type="number"
                    min={2020}
                    max={2100}
                    required
                    value={manualYear}
                    onChange={(e) => setManualYear(Number(e.target.value))}
                    className="field-control-sm font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setManualRows((prev) => [
                      ...prev,
                      {
                        key: makeKey(),
                        costCenterId: usableCostCenters[0]?.id ?? "",
                        budgetType: "CAPEX",
                        budgetName: "",
                        implementationQuarter: "Q1",
                        amount: "",
                      },
                    ])
                  }
                  className="btn-secondary h-9 px-3 text-xs"
                >
                  <Plus size={14} weight="bold" aria-hidden="true" />
                  <span>Tambah Baris Anggaran</span>
                </button>
              </div>

              <div className="space-y-3">
                {manualRows.map((row, idx) => (
                  <div
                    key={row.key}
                    className="rounded-[6px] border border-border bg-subtle/40 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
                      <span>Pos Anggaran #{idx + 1}</span>
                      {manualRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setManualRows((prev) => prev.filter((r) => r.key !== row.key))
                          }
                          className="inline-flex items-center gap-1 text-danger hover:underline"
                        >
                          <Trash size={13} aria-hidden="true" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <label className="field-label">Cost Center Aktif *</label>
                        <select
                          value={row.costCenterId}
                          onChange={(e) =>
                            setManualRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key ? { ...r, costCenterId: e.target.value } : r,
                              ),
                            )
                          }
                          className="field-control-sm"
                          required
                        >
                          {usableCostCenters.map((cc) => (
                            <option key={cc.id} value={cc.id}>
                              {cc.code} — {cc.name} (Pagu {formatIDR(cc.paguAmount ?? 0)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="field-label">Tipe *</label>
                        <select
                          value={row.budgetType}
                          onChange={(e) =>
                            setManualRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key
                                  ? { ...r, budgetType: e.target.value as "CAPEX" | "OPEX" }
                                  : r,
                              ),
                            )
                          }
                          className="field-control-sm font-mono"
                        >
                          <option value="CAPEX">CapEx</option>
                          <option value="OPEX">OpEx</option>
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="field-label">Kuartal *</label>
                        <select
                          value={row.implementationQuarter}
                          onChange={(e) =>
                            setManualRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key
                                  ? {
                                      ...r,
                                      implementationQuarter: e.target.value as
                                        | "Q1"
                                        | "Q2"
                                        | "Q3"
                                        | "Q4",
                                    }
                                  : r,
                              ),
                            )
                          }
                          className="field-control-sm font-mono"
                        >
                          <option value="Q1">Q1</option>
                          <option value="Q2">Q2</option>
                          <option value="Q3">Q3</option>
                          <option value="Q4">Q4</option>
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="field-label">Nominal (Rp) *</label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={row.amount}
                          onChange={(e) =>
                            setManualRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key ? { ...r, amount: e.target.value } : r,
                              ),
                            )
                          }
                          placeholder="Contoh: 500000000"
                          className="field-control-sm font-mono"
                        />
                      </div>

                      <div className="sm:col-span-12">
                        <label className="field-label">Nama Anggaran *</label>
                        <input
                          type="text"
                          required
                          value={row.budgetName}
                          onChange={(e) =>
                            setManualRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key ? { ...r, budgetName: e.target.value } : r,
                              ),
                            )
                          }
                          placeholder="Contoh: Pengadaan Server Core atau Ad-hoc CapEx"
                          className="field-control-sm"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <div className="text-xs text-ink-secondary">
                  Total Batch ({manualRows.length} baris):{" "}
                  <span className="font-mono text-sm font-semibold text-brand tabular-nums-strict">
                    {formatIDR(
                      manualRows.reduce(
                        (sum, r) => sum + (Number.isFinite(Number(r.amount)) ? Math.max(0, Number(r.amount)) : 0),
                        0,
                      ),
                    )}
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
                    disabled={manualSubmitting || manualHardBlocked}
                    className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                  >
                    {manualSubmitting ? "Mengirim..." : "Submit ke Approval Finance Head"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* MODAL ATUR TOTAL PAGU ANGGARAN PERUSAHAAN */}
      {companyPaguModalOpen && (
        <div
          className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Atur Total Pagu Anggaran Perusahaan"
        >
          <div className="w-full max-w-md rounded-[8px] border border-border bg-panel p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Atur Total Pagu Anggaran Perusahaan ({rollupYear})
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Plafon anggaran perusahaan yang akan dibagi ke seluruh Unit, Sub-unit, dan Sub sub-unit.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompanyPaguModalOpen(false)}
                aria-label="Tutup modal pagu perusahaan"
                className="text-ink-muted hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveCompanyPagu(e)} className="mt-4 space-y-4">
              {companyPaguError && (
                <div className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                  {companyPaguError}
                </div>
              )}
              <div>
                <label htmlFor="company-pagu-input" className="field-label">
                  Plafon Total Pagu Perusahaan (Rp) *
                </label>
                <input
                  id="company-pagu-input"
                  type="number"
                  min={0}
                  required
                  value={companyPaguInput}
                  onChange={(e) => setCompanyPaguInput(e.target.value)}
                  placeholder="Contoh: 20000000000"
                  className="field-control-sm font-mono"
                />
                {totalDistributedPagu > 0 && (
                  <p className="mt-1 text-[11px] text-ink-secondary">
                    Sudah dibagikan ke Cost Center:{" "}
                    <span className="font-mono font-semibold text-ink">
                      {formatIDR(totalDistributedPagu)}
                    </span>
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setCompanyPaguModalOpen(false)}
                  className="btn-secondary h-9 px-4 text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingCompanyPagu}
                  className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                >
                  {savingCompanyPagu ? "Menyimpan..." : "Simpan Pagu Perusahaan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL INPUT ANGGARAN AD-HOC (Level Unit, 1 Unit = 1 Ad-hoc, Budget Checking <= Sisa Pagu Unit, Zero-Sum) */}
      {adhocModalOpen && (() => {
        const ccWithActiveAdhoc = new Set(
          data.budgetAllocations
            .filter((a) => a.fiscalYear === adhocYear && isAdhocAllocation(a))
            .map((a) => a.costCenterId),
        );
        const ccWithPendingAdhoc = new Set(
          data.budgetImportBatches
            .filter((b) => b.status === "PENDING_APPROVAL" && b.fiscalYear === adhocYear)
            .flatMap((b) => (b.items ?? []).filter((it) => isAdhocAllocation(it)).map((it) => it.costCenterId)),
        );
        const unitRegularRemByCc = new Map<string, number>();
        for (const c of data.costCenters) {
          if (c.levelType !== "UNIT") continue;
          const rem = computeCostCenterAvailablePagu({
            costCenter: c,
            allocations: data.budgetAllocations,
            fiscalYear: adhocYear,
            excludeAdhoc: true,
          });
          if (rem > 0) unitRegularRemByCc.set(c.id, rem);
        }
        const eligibleAdhocUnits = usableCostCenters.filter(
          (c) =>
            c.levelType === "UNIT" &&
            !ccWithActiveAdhoc.has(c.id) &&
            !ccWithPendingAdhoc.has(c.id) &&
            (unitRegularRemByCc.get(c.id) ?? 0) > 0,
        );
        const adhocCcOptions: SearchableCcOption[] = eligibleAdhocUnits.map((cc) => ({
          id: cc.id,
          code: cc.code,
          name: cc.name,
          levelType: cc.levelType,
          sublabel: `Sisa Pagu Unit ${formatIDR(unitRegularRemByCc.get(cc.id) ?? 0)}`,
        }));
        const chosenUnitRem = adhocCcId ? (unitRegularRemByCc.get(adhocCcId) ?? 0) : 0;
        const adhocAmtNum = Number(adhocAmount || 0);
        const isOverUnitPagu = adhocAmtNum > 0 && adhocAmtNum > chosenUnitRem;

        return (
          <div
            className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Tambah Anggaran Ad-hoc Unit"
          >
            <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-ink">Anggaran Ad-hoc (Level Unit)</h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Disisihkan dari Sisa Pagu Sendiri Unit (maks. 1 Ad-hoc per Unit, Total Pagu Unit tetap) dan dapat dipakai bersama oleh seluruh Sub-unit &amp; Sub sub-unit di bawahnya. Wajib approval Finance Head.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAdhocModalOpen(false)}
                  aria-label="Tutup modal anggaran Ad-hoc"
                  className="text-ink-muted hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={(e) => void handleAdhocSubmit(e)} className="mt-4 space-y-4">
                {adhocError && (
                  <div className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                    {adhocError}
                  </div>
                )}

                <div className="w-40">
                  <label htmlFor="adhoc-year" className="field-label">
                    Tahun Fiskal *
                  </label>
                  <input
                    id="adhoc-year"
                    type="number"
                    min={2020}
                    max={2100}
                    required
                    value={adhocYear}
                    onChange={(e) => setAdhocYear(Number(e.target.value))}
                    className="field-control-sm font-mono"
                  />
                </div>

                <div>
                  <label className="field-label">Unit (Level Unit dengan Sisa Pagu &gt; 0) *</label>
                  <SearchableCostCenterSelect
                    value={adhocCcId}
                    options={adhocCcOptions}
                    onChange={(nextId) => setAdhocCcId(nextId)}
                    placeholder="Pilih Unit yang memiliki Sisa Pagu..."
                    emptyMessage={`Tidak ada Unit (belum punya Ad-hoc) dengan Sisa Pagu Sendiri > 0 pada tahun ${adhocYear}.`}
                  />
                </div>

                <div>
                  <label htmlFor="adhoc-amount" className="field-label">
                    Nominal Ad-hoc (Rp) *
                  </label>
                  <input
                    id="adhoc-amount"
                    type="number"
                    min={1}
                    max={chosenUnitRem > 0 ? chosenUnitRem : undefined}
                    required
                    value={adhocAmount}
                    onChange={(e) => setAdhocAmount(e.target.value)}
                    placeholder="Contoh: 500000000"
                    className="field-control-sm font-mono"
                  />
                  {isOverUnitPagu && (
                    <p className="mt-1 text-xs font-semibold text-danger">
                      Melebihi Sisa Pagu Sendiri Unit ({formatIDR(chosenUnitRem)}). Dana Ad-hoc tidak boleh melebihi pagu Unit.
                    </p>
                  )}
                  {adhocCcId && adhocAmtNum > 0 && !isOverUnitPagu && (
                    <div className="mt-2 rounded-[6px] border border-border bg-subtle/60 px-3 py-2 text-[11px] text-ink-secondary">
                      Pagu Reguler Unit: <span className="font-mono font-semibold text-ink">{formatIDR(chosenUnitRem)}</span>{" "}
                      → <span className="font-mono font-semibold text-ink">{formatIDR(chosenUnitRem - adhocAmtNum)}</span> ·{" "}
                      Ad-hoc Unit (untuk Unit &amp; anak-anaknya):{" "}
                      <span className="font-mono font-semibold text-warning">{formatIDR(adhocAmtNum)}</span>{" "}
                      <span className="rounded-[4px] bg-success-bg px-1.5 py-0.5 text-[10px] font-semibold text-success">
                        Total Unit Tetap
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setAdhocModalOpen(false)}
                    className="btn-secondary h-9 px-4 text-xs"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={adhocSubmitting || !adhocCcId || adhocAmtNum <= 0 || isOverUnitPagu}
                    className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                  >
                    {adhocSubmitting ? "Mengirim..." : "Submit Ad-hoc ke Finance Head"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL REALOKASI / TRANSFER ANGGARAN (ZERO-SUM: TOTAL PERUSAHAAN TETAP) */}
      {reallocModalOpen && (() => {
        const remByCc = new Map<string, number>();
        for (const c of data.costCenters) {
          const rem = computeCostCenterAvailablePagu({
            costCenter: c,
            allocations: data.budgetAllocations,
            fiscalYear: reallocYear,
          });
          if (rem > 0) remByCc.set(c.id, rem);
        }
        const selectedTargetCc = usableCostCenters.find((c) => c.id === reallocTargetCcId) ?? null;
        const targetLevelType = selectedTargetCc?.levelType ?? null;
        const targetLevelLabel = targetLevelType ? LEVEL_BADGE[targetLevelType] : "-";

        const eligibleSourceCcs = data.costCenters
          .filter(
            (c) =>
              (remByCc.get(c.id) ?? 0) > 0 &&
              (!selectedTargetCc || isEligibleReallocationSource(c, selectedTargetCc)),
          )
          .map((c) => ({
            cc: c,
            remaining: remByCc.get(c.id) ?? 0,
          }));

        const targetOptions: SearchableCcOption[] = usableCostCenters.map((cc) => ({
          id: cc.id,
          code: cc.code,
          name: cc.name,
          levelType: cc.levelType,
        }));

        const sourceOptions: SearchableCcOption[] = eligibleSourceCcs.map(({ cc, remaining }) => ({
          id: cc.id,
          code: cc.code,
          name: cc.name,
          levelType: cc.levelType,
          sublabel: `Sisa ${formatIDR(remaining)}`,
        }));

        const handleTargetCcChange = (nextTargetId: string) => {
          setReallocTargetCcId(nextTargetId);
          const nextTarget = usableCostCenters.find((c) => c.id === nextTargetId);
          if (!nextTarget) return;
          const validSources = data.costCenters.filter(
            (c) =>
              isEligibleReallocationSource(c, nextTarget) &&
              (remByCc.get(c.id) ?? 0) > 0,
          );
          const validIdSet = new Set(validSources.map((c) => c.id));
          setReallocSources((prev) =>
            prev.map((row) =>
              validIdSet.has(row.sourceCostCenterId)
                ? row
                : { ...row, sourceCostCenterId: validSources[0]?.id ?? "" },
            ),
          );
        };

        const totalTransfer = reallocSources.reduce(
          (sum, s) => sum + (Number.isFinite(Number(s.amount)) ? Math.max(0, Number(s.amount)) : 0),
          0,
        );

        const sourceRuleLabel =
          targetLevelType === "UNIT"
            ? "Unit lain (setingkat) atau Sub-unit di bawahnya (1 lingkup)"
            : targetLevelType === "SUB_UNIT"
              ? "Sub-unit selevel (1 Unit), Unit induknya (1 tingkat di atas), atau Sub sub-unit di bawahnya (1 lingkup)"
              : targetLevelType === "SUB_SUB_UNIT"
                ? "Sub sub-unit selevel (1 lingkup) atau Sub-unit induknya (1 tingkat di atas)"
                : "Cost Center sumber";

        return (
          <div
            className="calpadia-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Realokasi Pagu Antar Cost Center"
          >
            <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-ink">
                    Realokasi Pagu (Total Perusahaan Tetap)
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Tentukan Cost Center tujuan terlebih dahulu, lalu pilih satu atau beberapa Cost Center sumber yang memiliki anggaran sendiri (Sisa Tersedia &gt; 0) sesuai lingkup level tanpa mengubah Total Anggaran Perusahaan. Wajib approval Finance Head.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReallocModalOpen(false)}
                  aria-label="Tutup modal realokasi pagu"
                  className="text-ink-muted hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={(e) => void handleReallocSubmit(e)} className="mt-4 space-y-4">
                {reallocError && (
                  <div className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                    {reallocError}
                  </div>
                )}

                <div className="w-40">
                  <label htmlFor="realloc-year" className="field-label">
                    Tahun Fiskal *
                  </label>
                  <input
                    id="realloc-year"
                    type="number"
                    min={2020}
                    max={2100}
                    required
                    value={reallocYear}
                    onChange={(e) => setReallocYear(Number(e.target.value))}
                    className="field-control-sm font-mono"
                  />
                </div>

                {/* 1. Tujuan Penerima Realokasi */}
                <div className="rounded-[6px] border border-brand/30 bg-brand-subtle/30 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-brand">
                      1. Cost Center Tujuan (Menerima {formatIDR(totalTransfer)})
                    </p>
                    {selectedTargetCc && (
                      <span className="rounded-[4px] bg-brand-subtle px-2 py-0.5 text-[11px] font-semibold text-brand">
                        Level: {targetLevelLabel}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <label className="field-label">Cost Center Tujuan *</label>
                      <SearchableCostCenterSelect
                        value={reallocTargetCcId}
                        options={targetOptions}
                        onChange={handleTargetCcChange}
                        placeholder="Pilih Cost Center tujuan..."
                        emptyMessage="Cost Center tujuan tidak ditemukan."
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="field-label">Tipe Anggaran *</label>
                      <select
                        value={reallocTargetType}
                        onChange={(e) => setReallocTargetType(e.target.value as "CAPEX" | "OPEX")}
                        className="field-control-sm font-mono"
                      >
                        <option value="CAPEX">CapEx</option>
                        <option value="OPEX">OpEx</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="field-label">Kuartal *</label>
                      <select
                        value={reallocTargetQuarter}
                        onChange={(e) =>
                          setReallocTargetQuarter(e.target.value as "Q1" | "Q2" | "Q3" | "Q4")
                        }
                        className="field-control-sm font-mono"
                      >
                        <option value="Q1">Q1</option>
                        <option value="Q2">Q2</option>
                        <option value="Q3">Q3</option>
                        <option value="Q4">Q4</option>
                      </select>
                    </div>
                    <div className="sm:col-span-12">
                      <label className="field-label">Alasan / Catatan Realokasi (Opsional)</label>
                      <input
                        type="text"
                        value={reallocNotes}
                        onChange={(e) => setReallocNotes(e.target.value)}
                        placeholder="Contoh: Alokasi untuk pembentukan unit baru"
                        className="field-control-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Daftar Cost Center Sumber Pemotongan */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink">
                      2. Sumber Pemotongan — {sourceRuleLabel} (Anggaran Sendiri &gt; 0)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setReallocSources((prev) => [
                          ...prev,
                          {
                            key: makeKey(),
                            sourceCostCenterId: eligibleSourceCcs[0]?.cc.id ?? "",
                            amount: "",
                          },
                        ])
                      }
                      className="btn-secondary h-8 px-3 text-xs"
                    >
                      <Plus size={14} weight="bold" aria-hidden="true" />
                      <span>Tambah Cost Center Sumber</span>
                    </button>
                  </div>
                  {reallocSources.map((src, idx) => {
                    const chosen = eligibleSourceCcs.find((item) => item.cc.id === src.sourceCostCenterId);
                    const chosenRem = chosen?.remaining ?? 0;
                    const amtNum = Number(src.amount || 0);
                    const overSource = chosen && amtNum > chosenRem;

                    return (
                      <div
                        key={src.key}
                        className="rounded-[6px] border border-border bg-subtle/40 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
                          <span>Sumber #{idx + 1}</span>
                          {reallocSources.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setReallocSources((prev) => prev.filter((r) => r.key !== src.key))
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
                            <label className="field-label">
                              Cost Center Sumber *
                            </label>
                            <SearchableCostCenterSelect
                              value={src.sourceCostCenterId}
                              options={sourceOptions}
                              onChange={(nextId) =>
                                setReallocSources((prev) =>
                                  prev.map((r) =>
                                    r.key === src.key ? { ...r, sourceCostCenterId: nextId } : r,
                                  ),
                                )
                              }
                              placeholder="Pilih Cost Center sumber..."
                              emptyMessage={`Tidak ada Cost Center sumber (${sourceRuleLabel}) yang memiliki anggaran sendiri (Sisa Tersedia > 0).`}
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="field-label">Nominal Diambil (Rp) *</label>
                            <input
                              type="number"
                              min={1}
                              required
                              value={src.amount}
                              onChange={(e) =>
                                setReallocSources((prev) =>
                                  prev.map((r) =>
                                    r.key === src.key ? { ...r, amount: e.target.value } : r,
                                  ),
                                )
                              }
                              placeholder="Contoh: 250000000"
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
                      {formatIDR(totalTransfer)}
                    </span>{" "}
                    <span className="rounded-[4px] bg-success-bg px-1.5 py-0.5 text-[10px] font-semibold text-success">
                      Total Perusahaan Tetap
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReallocModalOpen(false)}
                      className="btn-secondary h-9 px-4 text-xs"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={reallocSubmitting || totalTransfer <= 0}
                      className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                    >
                      {reallocSubmitting ? "Mengirim..." : "Submit Realokasi ke Finance Head"}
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
