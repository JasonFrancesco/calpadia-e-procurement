"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle,
  Clock,
  DownloadSimple,
  FileText,
  LockSimple,
  MagnifyingGlass,
  Plus,
  Stamp,
  Trash,
  UsersThree,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  buildCombinedEvaluationMatrix,
  DEFAULT_WEIGHT_COMPOSITION,
  PREQUAL_REQUIREMENT_PRESETS,
  PROCUREMENT_STATUS_LABEL,
  getProcurementSection,
} from "@/lib/domain/procurement-shared";
import { ProcurementPhase2Panel } from "@/components/modules/procurement/procurement-phase2-panel";
import { formatDateTimeID, formatIDR } from "@/lib/format";
import type {
  ProcurementCriterionRecord,
  ProcurementDocRequirementRecord,
  ProcurementEvalMatrixRowRecord,
  ProcurementFormulationRecord,
  ProcurementPackageRecord,
  ProcurementPackageStatus,
} from "@/lib/store";

interface EnrichedPrDetail {
  id: string;
  prNumber: string;
  title: string;
  costCenterLabel: string;
  orgUnitLabel: string;
  budgetType: string;
  estimatedAmount: number;
  budgetHoldAmount: number;
  procurementMethod: string | null;
  isOpen: boolean;
  specification: string;
  volumeDescription: string;
  needStartDate: string;
  needEndDate: string;
  businessJustification: string;
  attachments: { id: string; docType: string; originalName: string }[];
  approvedAt: string | null;
  createdByName: string;
}

interface HpsSummary {
  id: string;
  hpsNumber: string | null;
  status: string;
  totalHpsAmount: number;
  isApprovedLocked: boolean;
  stampApprovedAt: string | null;
}

interface EnrichedPackage extends ProcurementPackageRecord {
  prDetail: EnrichedPrDetail | null;
  hpsSummary: HpsSummary | null;
  counts: {
    totalParticipants: number;
    submittedCount: number;
    passedCount: number;
    failedCount: number;
  };
}

interface EligiblePr {
  id: string;
  prNumber: string;
  title: string;
  budgetType: string;
  estimatedAmount: number;
  budgetHoldAmount: number;
  procurementMethod: string | null;
  isOpen: boolean;
  costCenterLabel: string;
  createdByName: string;
  approvedAt: string | null;
  hpsStatus: string;
}

interface ActiveVendorOption {
  id: string;
  vendorCode: string;
  companyName: string;
  businessEntityType: string;
  categories: string[];
  city: string;
  province: string;
  email: string;
  status: string;
  documentCount: number;
}

interface OfficerOption {
  id: string;
  username: string;
  fullName: string;
  email: string;
  jobLevel: string;
}

function statusBadgeClass(status: ProcurementPackageStatus): string {
  switch (status) {
    case "SIAP_UNDANG_VENDOR":
    case "SHORTLIST_DITETAPKAN":
      return "bg-success-bg text-success";
    case "REVISI_FORMULASI":
    case "REVISI_DOKUMEN":
    case "PRAKUALIFIKASI_ULANG":
    case "REVISI_ADDENDUM":
    case "REVISI_DOKUMEN_PERSIAPAN":
      return "bg-danger-bg text-danger";
    case "MENUNGGU_APPROVAL_FORMULASI":
    case "MENUNGGU_APPROVAL_USER":
    case "MENUNGGU_REVIEW_KELENGKAPAN":
    case "MENUNGGU_APPROVAL_ADDENDUM":
    case "PENAWARAN_DITUTUP":
      return "bg-warning-bg text-warning";
    default:
      return "bg-brand-subtle text-brand";
  }
}

function defaultTomorrowLocalInput(): string {
  const d = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T17:00`;
}

function todayDateInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function clientBuildMatrix(f: ProcurementFormulationRecord): ProcurementEvalMatrixRowRecord[] {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const rows: ProcurementEvalMatrixRowRecord[] = [];
  for (const c of f.criteria) {
    if (c.subCriteria.length === 0) {
      rows.push({
        id: `${c.id}::_`,
        criterionId: c.id,
        criterionName: c.name.trim(),
        subCriterionId: null,
        subCriterionName: null,
        effectiveWeight: round2(c.weight),
        scaleMin: f.scaleMin,
        scaleMax: f.scaleMax,
      });
    } else {
      for (const s of c.subCriteria) {
        rows.push({
          id: `${c.id}::${s.id}`,
          criterionId: c.id,
          criterionName: c.name.trim(),
          subCriterionId: s.id,
          subCriterionName: s.name.trim(),
          effectiveWeight: round2((c.weight * s.weight) / 100),
          scaleMin: f.scaleMin,
          scaleMax: f.scaleMax,
        });
      }
    }
  }
  return rows;
}

function CleanNumberInput({
  id,
  value,
  onChange,
  disabled,
  min = 0,
  max,
  placeholder = "0",
  className = "field-control-sm font-mono",
}: {
  id?: string;
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  min?: number;
  max?: number;
  placeholder?: string;
  className?: string;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      disabled={disabled}
      placeholder={placeholder}
      value={focused ? draft : String(value)}
      onFocus={() => {
        setFocused(true);
        setDraft(value === 0 ? "" : String(value));
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = draft.trim();
        if (trimmed === "") {
          onChange(0);
          setDraft("0");
          return;
        }
        let num = Number(trimmed);
        if (!Number.isFinite(num)) num = 0;
        if (typeof min === "number" && num < min) num = min;
        if (typeof max === "number" && num > max) num = max;
        onChange(num);
        setDraft(String(num));
      }}
      onChange={(e) => {
        let raw = e.target.value.replace(",", ".").replace(/[^0-9.]/g, "");
        const dotIdx = raw.indexOf(".");
        if (dotIdx !== -1) {
          raw = raw.slice(0, dotIdx + 1) + raw.slice(dotIdx + 1).replace(/\./g, "");
        }
        // Hilangkan angka 0 di depan saat user mengetik angka (mis. "05" -> "5"), tetap izinkan "0" atau "0.5"
        if (/^0\d/.test(raw)) {
          raw = raw.replace(/^0+/, "") || "0";
        }
        setDraft(raw);
        if (raw === "" || raw === ".") {
          onChange(0);
          return;
        }
        const num = Number(raw);
        if (Number.isFinite(num)) {
          onChange(num);
        }
      }}
      className={className}
    />
  );
}

export function ProcurementConsole() {
  const [packages, setPackages] = useState<EnrichedPackage[]>([]);
  const [eligiblePrs, setEligiblePrs] = useState<EligiblePr[]>([]);
  const [activeVendors, setActiveVendors] = useState<ActiveVendorOption[]>([]);
  const [officerCandidates, setOfficerCandidates] = useState<OfficerOption[]>([]);
  const [minPassedVendors, setMinPassedVendors] = useState(1);
  const [minBidsDirect, setMinBidsDirect] = useState(1);
  const [minBidsIndirect, setMinBidsIndirect] = useState(2);
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // List filter & selection
  const [sectionFilter, setSectionFilter] = useState<"ALL" | "A" | "B" | "C" | "D" | "E" | "F" | "DONE">("ALL");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"A" | "B" | "C" | "DEF" | "HISTORY">("A");
  const [showPrDetail, setShowPrDetail] = useState(true);

  // Bagian A state
  const [vendorSearch, setVendorSearch] = useState("");
  const [vendorCategoryFilter, setVendorCategoryFilter] = useState("ALL");
  const [selectedVendorIds, setSelectedVendorIds] = useState<string[]>([]);
  const [reqs, setReqs] = useState<ProcurementDocRequirementRecord[]>([]);
  const [customReqName, setCustomReqName] = useState("");
  const [customReqDesc, setCustomReqDesc] = useState("");
  const [customReqMandatory, setCustomReqMandatory] = useState(true);
  const [registrationDate, setRegistrationDate] = useState(todayDateInput);
  const [uploadDeadline, setUploadDeadline] = useState(defaultTomorrowLocalInput);
  const [evalDrafts, setEvalDrafts] = useState<Record<string, { result: "LOLOS" | "GUGUR"; notes: string }>>({});
  const [repeatReason, setRepeatReason] = useState("");

  // Bagian B state (Komposisi Bobot Admin/Teknis/Harga + Formulasi Admin & Teknis masing-masing 100%)
  const [rksFile, setRksFile] = useState<File | null>(null);
  const [kakFile, setKakFile] = useState<File | null>(null);
  const [weightAdminPct, setWeightAdminPct] = useState<number>(DEFAULT_WEIGHT_COMPOSITION.adminWeight);
  const [weightTechPct, setWeightTechPct] = useState<number>(DEFAULT_WEIGHT_COMPOSITION.techWeight);
  const [weightPricePct, setWeightPricePct] = useState<number>(DEFAULT_WEIGHT_COMPOSITION.priceWeight);
  const [adminScaleMin, setAdminScaleMin] = useState(0);
  const [adminScaleMax, setAdminScaleMax] = useState(100);
  const [adminCriteria, setAdminCriteria] = useState<ProcurementCriterionRecord[]>([]);
  const [scaleMin, setScaleMin] = useState(1);
  const [scaleMax, setScaleMax] = useState(5);
  const [criteria, setCriteria] = useState<ProcurementCriterionRecord[]>([]);
  const [formChangeNotes, setFormChangeNotes] = useState("");

  // Bagian C state
  const [poOfficerId, setPoOfficerId] = useState("");
  const [finalRksFile, setFinalRksFile] = useState<File | null>(null);
  const [finalKakFile, setFinalKakFile] = useState<File | null>(null);
  const [adminEvalMatrix, setAdminEvalMatrix] = useState<ProcurementEvalMatrixRowRecord[]>([]);
  const [evalMatrix, setEvalMatrix] = useState<ProcurementEvalMatrixRowRecord[]>([]);
  const [minAdminScore, setMinAdminScore] = useState<string>("");
  const [minShortlistScore, setMinShortlistScore] = useState<string>("");
  const [finalChangeNotes, setFinalChangeNotes] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/procurement", { cache: "no-store" });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        packages?: EnrichedPackage[];
        eligiblePrs?: EligiblePr[];
        activeVendors?: ActiveVendorOption[];
        officerCandidates?: OfficerOption[];
        minPassedVendors?: number;
        minBidsDirect?: number;
        minBidsIndirect?: number;
        userRoles?: string[];
        currentUserId?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error ?? "Gagal memuat data Modul Pengadaan.");
        return;
      }
      setPackages(json.packages ?? []);
      setEligiblePrs(json.eligiblePrs ?? []);
      setActiveVendors(json.activeVendors ?? []);
      setOfficerCandidates(json.officerCandidates ?? []);
      setMinPassedVendors(json.minPassedVendors ?? 1);
      setMinBidsDirect(json.minBidsDirect ?? 1);
      setMinBidsIndirect(json.minBidsIndirect ?? 2);
      setUserRoles(json.userRoles ?? []);
      setCurrentUserId(json.currentUserId ?? "");
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const isEproc = userRoles.includes("SUPER_ADMIN") || userRoles.includes("EPROC_TEAM");
  const isProcurementOfficer = userRoles.includes("PROCUREMENT_OFFICER");
  const isSuperAdmin = userRoles.includes("SUPER_ADMIN");

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packages.filter((p) => {
      const sec = getProcurementSection(p.status);
      if (sectionFilter !== "ALL" && sec !== sectionFilter) return false;
      if (!q) return true;
      return (
        p.packageNo.toLowerCase().includes(q) ||
        p.prNumber.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.requestorName.toLowerCase().includes(q)
      );
    });
  }, [packages, sectionFilter, search]);

  const activePkg =
    filteredPackages.find((p) => p.id === selectedId) ?? filteredPackages[0] ?? null;

  // Sinkronkan form state saat paket terpilih berubah
  useEffect(() => {
    if (!activePkg) return;
    const sec = getProcurementSection(activePkg.status);
    setDetailTab(sec === "D" || sec === "E" || sec === "F" || sec === "DONE" ? "DEF" : sec);

    // Bagian A defaults
    setSelectedVendorIds([]);
    setReqs(
      activePkg.requirements.length > 0
        ? activePkg.requirements
        : PREQUAL_REQUIREMENT_PRESETS.slice(0, 3).map((p, i) => ({
            id: `preset-${i}`,
            ...p,
          })),
    );
    setRegistrationDate(activePkg.registrationDate ?? todayDateInput());
    setUploadDeadline(defaultTomorrowLocalInput());
    setRepeatReason("");

    // Bagian B defaults (Komposisi Bobot + Admin & Teknis)
    setRksFile(null);
    setKakFile(null);
    setFormChangeNotes("");
    const wc = activePkg.weightComposition ?? DEFAULT_WEIGHT_COMPOSITION;
    setWeightAdminPct(wc.adminWeight);
    setWeightTechPct(wc.techWeight);
    setWeightPricePct(wc.priceWeight);
    if (activePkg.adminFormulation) {
      setAdminScaleMin(activePkg.adminFormulation.scaleMin);
      setAdminScaleMax(activePkg.adminFormulation.scaleMax);
      setAdminCriteria(activePkg.adminFormulation.criteria);
    } else {
      setAdminScaleMin(0);
      setAdminScaleMax(100);
      setAdminCriteria([
        {
          id: crypto.randomUUID(),
          name: "Kelengkapan Dokumen Legalitas & Administrasi",
          description: "Kesesuaian NIB, NPWP, akta, dan surat pernyataan peserta",
          weight: 60,
          subCriteria: [],
        },
        {
          id: crypto.randomUUID(),
          name: "Kepatuhan Format & Masa Berlaku Penawaran",
          description: "Surat penawaran bermeterai, tanda tangan pejabat berwenang, masa berlaku sesuai RFP/RFQ",
          weight: 40,
          subCriteria: [],
        },
      ]);
    }
    if (activePkg.formulation) {
      setScaleMin(activePkg.formulation.scaleMin);
      setScaleMax(activePkg.formulation.scaleMax);
      setCriteria(activePkg.formulation.criteria);
    } else {
      setScaleMin(1);
      setScaleMax(5);
      setCriteria([
        {
          id: crypto.randomUUID(),
          name: "Kesesuaian Spesifikasi Teknis",
          description: "Kesesuaian barang/jasa dengan KAK",
          weight: 50,
          subCriteria: [],
        },
        {
          id: crypto.randomUUID(),
          name: "Pengalaman & Kapabilitas Penyedia",
          description: "Track record proyek sejenis dan tim pelaksana",
          weight: 30,
          subCriteria: [],
        },
        {
          id: crypto.randomUUID(),
          name: "Jadwal Pelaksanaan & Garansi",
          description: "Komitmen SLA, waktu pengiriman, dan purna jual",
          weight: 20,
          subCriteria: [],
        },
      ]);
    }

    // Bagian C defaults
    setPoOfficerId(activePkg.procurementOfficerId ?? officerCandidates[0]?.id ?? "");
    setFinalRksFile(null);
    setFinalKakFile(null);
    setFinalChangeNotes("");
    setAdminEvalMatrix(
      (activePkg.adminEvaluationMatrix ?? []).length > 0
        ? (activePkg.adminEvaluationMatrix ?? [])
        : activePkg.adminFormulation
          ? clientBuildMatrix(activePkg.adminFormulation)
          : [],
    );
    setEvalMatrix(
      activePkg.evaluationMatrix.length > 0
        ? activePkg.evaluationMatrix
        : activePkg.formulation
          ? clientBuildMatrix(activePkg.formulation)
          : [],
    );
    setMinAdminScore(
      activePkg.minAdminScore !== null && activePkg.minAdminScore !== undefined
        ? String(activePkg.minAdminScore)
        : "",
    );
    setMinShortlistScore(
      activePkg.minShortlistScore !== null ? String(activePkg.minShortlistScore) : "",
    );
  }, [activePkg?.id, activePkg?.status, activePkg?.updatedAt, officerCandidates]);

  const allVendorCategories = useMemo(() => {
    const set = new Set<string>();
    for (const v of activeVendors) {
      for (const c of v.categories) set.add(c);
    }
    return Array.from(set).sort();
  }, [activeVendors]);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    return activeVendors.filter((v) => {
      if (vendorCategoryFilter !== "ALL" && !v.categories.includes(vendorCategoryFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        v.companyName.toLowerCase().includes(q) ||
        v.vendorCode.toLowerCase().includes(q) ||
        v.city.toLowerCase().includes(q) ||
        v.categories.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [activeVendors, vendorSearch, vendorCategoryFilter]);

  const toggleVendor = (vid: string) => {
    setSelectedVendorIds((prev) =>
      prev.includes(vid) ? prev.filter((x) => x !== vid) : [...prev, vid],
    );
  };

  // --- API Helpers ---
  const handleCreatePackage = async (prId: string) => {
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch("/api/procurement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prId }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        message?: string;
        package?: { id: string };
      };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal membuka paket pengadaan." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Paket pengadaan berhasil dibuka." });
      if (json.package?.id) setSelectedId(json.package.id);
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const postJsonAction = async (pkgId: string, payload: Record<string, unknown>) => {
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/procurement/${pkgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal memproses aksi pengadaan." });
        return false;
      }
      setNotice({ type: "ok", text: json.message ?? "Berhasil disimpan." });
      await loadData();
      return true;
    } finally {
      setBusy(false);
    }
  };

  const adminScaleError = useMemo(() => {
    if (!Number.isFinite(adminScaleMin) || adminScaleMin < 0 || adminScaleMin > 100) {
      return "Skala minimum administrasi harus antara 0 sampai 100.";
    }
    if (!Number.isFinite(adminScaleMax) || adminScaleMax < 0 || adminScaleMax > 100) {
      return "Skala maksimum administrasi harus antara 0 sampai 100.";
    }
    if (adminScaleMin >= adminScaleMax) {
      return `Skala minimum (${adminScaleMin}) harus lebih kecil dari skala maksimum (${adminScaleMax}).`;
    }
    return null;
  }, [adminScaleMin, adminScaleMax]);

  const techScaleError = useMemo(() => {
    if (!Number.isFinite(scaleMin) || scaleMin < 0 || scaleMin > 100) {
      return "Skala minimum teknis harus antara 0 sampai 100.";
    }
    if (!Number.isFinite(scaleMax) || scaleMax < 0 || scaleMax > 100) {
      return "Skala maksimum teknis harus antara 0 sampai 100.";
    }
    if (scaleMin >= scaleMax) {
      return `Skala minimum (${scaleMin}) harus lebih kecil dari skala maksimum (${scaleMax}).`;
    }
    return null;
  }, [scaleMin, scaleMax]);

  const handleSubmitFormulation = async (saveDraft: boolean) => {
    if (!activePkg) return;
    setNotice(null);
    if (!saveDraft) {
      if (adminScaleError) {
        setNotice({ type: "err", text: adminScaleError });
        return;
      }
      if (techScaleError) {
        setNotice({ type: "err", text: techScaleError });
        return;
      }
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("action", "SUBMIT_FORMULATION");
      fd.set("saveDraft", String(saveDraft));
      fd.set("changeNotes", formChangeNotes);
      fd.set(
        "weightComposition",
        JSON.stringify({
          adminWeight: weightAdminPct,
          techWeight: weightTechPct,
          priceWeight: weightPricePct,
        }),
      );
      fd.set(
        "adminFormulation",
        JSON.stringify({
          criteria: adminCriteria,
          scaleMin: adminScaleMin,
          scaleMax: adminScaleMax,
        }),
      );
      fd.set("formulation", JSON.stringify({ criteria, scaleMin, scaleMax }));
      if (rksFile) fd.set("rksFile", rksFile);
      if (kakFile) fd.set("kakFile", kakFile);

      const res = await fetch(`/api/procurement/${activePkg.id}`, {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Validasi RKS, KAK & formulasi gagal." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Berhasil." });
      setRksFile(null);
      setKakFile(null);
      setFormChangeNotes("");
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitFinalization = async (saveDraft: boolean) => {
    if (!activePkg) return;
    setNotice(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("action", "SUBMIT_FINALIZATION");
      fd.set("saveDraft", String(saveDraft));
      fd.set("changeNotes", finalChangeNotes);
      fd.set(
        "weightComposition",
        JSON.stringify({
          adminWeight: weightAdminPct,
          techWeight: weightTechPct,
          priceWeight: weightPricePct,
        }),
      );
      fd.set("adminEvaluationMatrix", JSON.stringify(adminEvalMatrix));
      fd.set("minAdminScore", minAdminScore);
      fd.set("evaluationMatrix", JSON.stringify(evalMatrix));
      fd.set("minShortlistScore", minShortlistScore);
      if (finalRksFile) fd.set("finalRksFile", finalRksFile);
      if (finalKakFile) fd.set("finalKakFile", finalKakFile);

      const res = await fetch(`/api/procurement/${activePkg.id}`, {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Validasi finalisasi dokumen gagal." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Berhasil." });
      setFinalRksFile(null);
      setFinalKakFile(null);
      setFinalChangeNotes("");
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  // --- Criteria helpers (Bagian B: Komposisi Bobot + Admin & Teknis) ---
  const totalCompositionWeight = useMemo(
    () =>
      Math.round(
        ((Number(weightAdminPct) || 0) +
          (Number(weightTechPct) || 0) +
          (Number(weightPricePct) || 0)) *
          100,
      ) / 100,
    [weightAdminPct, weightTechPct, weightPricePct],
  );

  const bagianBCombinedMatrix = useMemo(() => {
    const adminM = clientBuildMatrix({
      criteria: adminCriteria,
      scaleMin: adminScaleMin,
      scaleMax: adminScaleMax,
    });
    const techM = clientBuildMatrix({
      criteria,
      scaleMin,
      scaleMax,
    });
    return buildCombinedEvaluationMatrix({
      weightComposition: {
        adminWeight: Number(weightAdminPct) || 0,
        techWeight: Number(weightTechPct) || 0,
        priceWeight: Number(weightPricePct) || 0,
      },
      adminMatrix: adminM,
      techMatrix: techM,
    });
  }, [
    adminCriteria,
    adminScaleMin,
    adminScaleMax,
    criteria,
    scaleMin,
    scaleMax,
    weightAdminPct,
    weightTechPct,
    weightPricePct,
  ]);

  const bagianCCombinedMatrix = useMemo(
    () =>
      buildCombinedEvaluationMatrix({
        weightComposition: {
          adminWeight: Number(weightAdminPct) || 0,
          techWeight: Number(weightTechPct) || 0,
          priceWeight: Number(weightPricePct) || 0,
        },
        adminMatrix: adminEvalMatrix,
        techMatrix: evalMatrix,
      }),
    [weightAdminPct, weightTechPct, weightPricePct, adminEvalMatrix, evalMatrix],
  );

  const totalAdminWeight = useMemo(
    () => Math.round(adminCriteria.reduce((s, c) => s + (Number(c.weight) || 0), 0) * 100) / 100,
    [adminCriteria],
  );
  const addAdminCriterion = () => {
    setAdminCriteria((prev) => [
      ...prev,
      { id: crypto.randomUUID(), name: "", description: "", weight: 0, subCriteria: [] },
    ]);
  };
  const updateAdminCriterion = (
    cid: string,
    patch: Partial<Pick<ProcurementCriterionRecord, "name" | "description" | "weight">>,
  ) => {
    setAdminCriteria((prev) => prev.map((c) => (c.id === cid ? { ...c, ...patch } : c)));
  };
  const removeAdminCriterion = (cid: string) => {
    setAdminCriteria((prev) => prev.filter((c) => c.id !== cid));
  };

  const totalWeight = useMemo(
    () => Math.round(criteria.reduce((s, c) => s + (Number(c.weight) || 0), 0) * 100) / 100,
    [criteria],
  );

  const addCriterion = () => {
    setCriteria((prev) => [
      ...prev,
      { id: crypto.randomUUID(), name: "", description: "", weight: 0, subCriteria: [] },
    ]);
  };

  const updateCriterion = (cid: string, patch: Partial<ProcurementCriterionRecord>) => {
    setCriteria((prev) => prev.map((c) => (c.id === cid ? { ...c, ...patch } : c)));
  };

  const removeCriterion = (cid: string) => {
    setCriteria((prev) => prev.filter((c) => c.id !== cid));
  };

  const addSubCriterion = (cid: string) => {
    setCriteria((prev) =>
      prev.map((c) =>
        c.id === cid
          ? {
              ...c,
              subCriteria: [
                ...c.subCriteria,
                { id: crypto.randomUUID(), name: "", weight: c.subCriteria.length === 0 ? 100 : 0 },
              ],
            }
          : c,
      ),
    );
  };

  const updateSubCriterion = (
    cid: string,
    sid: string,
    patch: { name?: string; weight?: number },
  ) => {
    setCriteria((prev) =>
      prev.map((c) =>
        c.id === cid
          ? {
              ...c,
              subCriteria: c.subCriteria.map((s) => (s.id === sid ? { ...s, ...patch } : s)),
            }
          : c,
      ),
    );
  };

  const removeSubCriterion = (cid: string, sid: string) => {
    setCriteria((prev) =>
      prev.map((c) =>
        c.id === cid
          ? { ...c, subCriteria: c.subCriteria.filter((s) => s.id !== sid) }
          : c,
      ),
    );
  };

  const sectionCounts = useMemo(() => {
    const c = { ALL: packages.length, A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, DONE: 0 };
    for (const p of packages) {
      c[getProcurementSection(p.status)] += 1;
    }
    return c;
  }, [packages]);

  if (loading) {
    return <p className="text-sm text-ink-secondary">Memuat Modul Pengadaan...</p>;
  }
  if (error) {
    return (
      <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-5 text-sm text-danger">
        {error}
      </div>
    );
  }

  const canEditBagianB =
    activePkg &&
    (activePkg.status === "PENYUSUNAN_DOKUMEN" || activePkg.status === "REVISI_FORMULASI") &&
    (isSuperAdmin || activePkg.requestorUserId === currentUserId);

  const canEditBagianC =
    activePkg &&
    (activePkg.status === "FINALISASI_DOKUMEN" || activePkg.status === "REVISI_DOKUMEN") &&
    (isSuperAdmin ||
      (activePkg.procurementOfficerId
        ? activePkg.procurementOfficerId === currentUserId
        : isProcurementOfficer));

  const currentRoundParticipants = activePkg
    ? activePkg.participants.filter((p) => p.round === activePkg.prequalRound)
    : [];

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="border-b border-border pb-4">
        <p className="page-eyebrow">Pengadaan · End-to-End (Bagian A–F)</p>
        <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-ink">
          Modul Pengadaan
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Seleksi Vendor &amp; Prakualifikasi (A), RKS/KAK &amp; Formulasi Admin/Teknis (B), Finalisasi Dokumen (C), Undang Vendor &amp; Aanwijzing (D), Penerimaan Penawaran (E), hingga Evaluasi &amp; Shortlist (F).
        </p>
      </div>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Total Paket", value: sectionCounts.ALL, tone: "text-ink" },
          { label: "A · Seleksi Vendor", value: sectionCounts.A, tone: "text-brand" },
          { label: "B–C · Dokumen & Matriks", value: sectionCounts.B + sectionCounts.C, tone: "text-warning" },
          { label: "D · Undang & Aanwijzing", value: sectionCounts.D, tone: "text-brand" },
          { label: "E–F · Penawaran & Evaluasi", value: sectionCounts.E + sectionCounts.F, tone: "text-warning" },
          { label: "Shortlist Ditetapkan", value: sectionCounts.DONE, tone: "text-success" },
        ].map((kpi) => (
          <div key={kpi.label} className="surface-card px-4 py-3">
            <p className="text-[11px] font-semibold text-ink-muted">{kpi.label}</p>
            <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums-strict ${kpi.tone}`}>
              {kpi.value}
            </p>
          </div>
        ))}
      </section>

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

      {/* PR Disetujui Siap Dibuka Paket Pengadaan (Step 1) */}
      {isEproc && eligiblePrs.length > 0 && (
        <section className="surface-card overflow-hidden border-l-[3px] border-l-brand">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-subtle/60 px-4 py-2.5">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                PR Disetujui — Siap Dibuka Paket Pengadaan ({eligiblePrs.length})
              </h2>
              <p className="text-xs text-ink-secondary">
                Pilih PR yang telah disetujui final (Budget Hold: PR Disetujui) untuk memulai proses pengadaan.
              </p>
            </div>
          </div>
          <ul className="divide-y divide-border">
            {eligiblePrs.map((pr) => (
              <li
                key={pr.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-brand">{pr.prNumber}</span>
                    <span
                      className={
                        pr.isOpen
                          ? "rounded-[4px] bg-brand-subtle px-1.5 py-0.5 text-[10px] font-semibold text-brand"
                          : "rounded-[4px] bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary"
                      }
                    >
                      {pr.isOpen ? "Pengadaan Terbuka" : "Pengadaan Tertutup"}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted">{pr.budgetType}</span>
                  </div>
                  <p className="mt-0.5 font-semibold text-ink">{pr.title}</p>
                  <p className="text-[11px] text-ink-secondary">
                    {pr.costCenterLabel} · Requestor: {pr.createdByName} · Estimasi:{" "}
                    <span className="font-mono font-semibold text-ink">
                      {formatIDR(pr.estimatedAmount)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCreatePackage(pr.id)}
                  className="btn-primary h-9 px-3.5 text-xs disabled:opacity-50"
                >
                  <Plus size={14} weight="bold" aria-hidden="true" />
                  <span>Buka Paket Pengadaan</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Filter Tabs & Search */}
      <div className="space-y-3">
        <div role="tablist" aria-label="Filter tahap pengadaan" className="tab-strip">
          {(
            [
              { id: "ALL", label: `Semua (${sectionCounts.ALL})` },
              { id: "A", label: `A · Seleksi (${sectionCounts.A})` },
              { id: "B", label: `B · RKS & Formulasi (${sectionCounts.B})` },
              { id: "C", label: `C · Finalisasi (${sectionCounts.C})` },
              { id: "D", label: `D · Undangan (${sectionCounts.D})` },
              { id: "E", label: `E · Penawaran (${sectionCounts.E})` },
              { id: "F", label: `F · Evaluasi (${sectionCounts.F})` },
              { id: "DONE", label: `Shortlist (${sectionCounts.DONE})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={sectionFilter === t.id}
              onClick={() => setSectionFilter(t.id)}
              className="tab-btn"
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative max-w-md">
          <MagnifyingGlass
            size={15}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Cari paket pengadaan"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor paket, No. PR, judul, atau requestor..."
            className="field-control-sm pl-9"
          />
        </div>
      </div>

      {/* Master-Detail Split Pane */}
      {filteredPackages.length === 0 ? (
        <section className="surface-card flex flex-col items-center justify-center px-6 py-14 text-center">
          <UsersThree size={36} weight="duotone" className="text-ink-muted" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-ink">
            Belum ada paket pengadaan pada filter ini
          </h2>
          <p className="mt-1 max-w-md text-xs text-ink-secondary">
            {isEproc
              ? "Buka paket pengadaan dari PR yang telah disetujui pada panel di atas."
              : "Paket pengadaan akan muncul di sini setelah Tim E-Proc membuka paket dari PR yang disetujui."}
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* LEFT: Package Queue (4 cols) */}
          <section className="surface-card overflow-hidden lg:col-span-4">
            <div className="flex items-center justify-between border-b border-border bg-subtle px-4 py-2.5 text-xs font-semibold text-ink-secondary">
              <span>Daftar Paket Pengadaan</span>
              <span className="font-mono">{filteredPackages.length} paket</span>
            </div>
            <ul className="max-h-[75vh] divide-y divide-border overflow-y-auto">
              {filteredPackages.map((pkg) => {
                const isSelected = activePkg?.id === pkg.id;
                return (
                  <li key={pkg.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(pkg.id)}
                      className={`relative block w-full px-4 py-3.5 text-left transition-colors ${
                        isSelected ? "bg-brand-subtle/80" : "bg-panel hover:bg-subtle/70"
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
                          {pkg.packageNo}
                        </span>
                        <span
                          className={`rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold ${statusBadgeClass(pkg.status)}`}
                        >
                          {PROCUREMENT_STATUS_LABEL[pkg.status]}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm font-semibold text-ink">
                        {pkg.title}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-ink-secondary">
                        <span>
                          <span className="font-mono">{pkg.prNumber}</span> ·{" "}
                          {pkg.isOpen ? "Terbuka" : "Tertutup"}
                        </span>
                        {pkg.prDetail && (
                          <span className="font-mono font-semibold text-ink tabular-nums-strict">
                            {formatIDR(pkg.prDetail.estimatedAmount)}
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* RIGHT: Package Detail Workspace (8 cols) */}
          {activePkg && (
            <section className="surface-card overflow-hidden border-t-[3px] border-t-brand lg:col-span-8">
              {/* Top Package Header */}
              <div className="border-b border-border bg-subtle/50 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-brand">
                        {activePkg.packageNo}
                      </span>
                      <span className="font-mono text-xs text-ink-muted">
                        / {activePkg.prNumber}
                      </span>
                      <span
                        className={`rounded-[4px] px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(activePkg.status)}`}
                      >
                        {PROCUREMENT_STATUS_LABEL[activePkg.status]}
                      </span>
                    </div>
                    <h2 className="mt-1 text-lg font-semibold text-ink">{activePkg.title}</h2>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      Metode:{" "}
                      <strong className="text-ink">
                        {activePkg.isOpen ? "Pengadaan Terbuka (Prakualifikasi)" : "Pengadaan Tertutup"}
                      </strong>{" "}
                      · Requestor: <strong className="text-ink">{activePkg.requestorName}</strong>
                    </p>
                  </div>
                  {activePkg.prDetail && (
                    <div className="text-right">
                      <p className="text-[11px] font-semibold text-ink-muted">Estimasi PR</p>
                      <p className="font-mono text-lg font-semibold text-ink tabular-nums-strict">
                        {formatIDR(activePkg.prDetail.estimatedAmount)}
                      </p>
                    </div>
                  )}
                </div>

                {/* 7-Stage End-to-End Progress Indicator (Bagian A–F & Shortlist) */}
                <div className="mt-4 grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4 lg:grid-cols-7">
                  {(
                    [
                      { key: "A", label: "A. Seleksi" },
                      { key: "B", label: "B. Formulasi" },
                      { key: "C", label: "C. Finalisasi" },
                      { key: "D", label: "D. Undangan" },
                      { key: "E", label: "E. Penawaran" },
                      { key: "F", label: "F. Evaluasi" },
                      { key: "DONE", label: "Shortlist" },
                    ] as const
                  ).map((step, idx) => {
                    const order = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5, DONE: 6 };
                    const curIdx = order[getProcurementSection(activePkg.status)];
                    const done = idx < curIdx || (idx === 6 && curIdx === 6);
                    const current = idx === curIdx && curIdx < 6;
                    return (
                      <div
                        key={step.key}
                        className={`rounded-[5px] border px-2 py-1.5 text-center font-medium ${
                          done
                            ? "border-success/40 bg-success-bg text-success"
                            : current
                              ? "border-brand/50 bg-brand-subtle text-brand font-semibold"
                              : "border-border bg-panel text-ink-muted"
                        }`}
                      >
                        {step.label}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-5 p-5">
                {/* Step 2: Detail Paket dari PR (Read-Only) */}
                {activePkg.prDetail && (
                  <div className="rounded-[6px] border border-border bg-subtle/40">
                    <button
                      type="button"
                      onClick={() => setShowPrDetail((s) => !s)}
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-ink"
                    >
                      <span>Detail Paket dari PR (Read-Only)</span>
                      <span className="text-brand">{showPrDetail ? "Sembunyikan" : "Tampilkan"}</span>
                    </button>
                    {showPrDetail && (
                      <div className="space-y-3 border-t border-border px-4 py-3 text-xs">
                        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <dt className="text-[11px] font-semibold text-ink-muted">No. PR &amp; Jenis</dt>
                            <dd className="mt-0.5 font-mono text-ink">
                              {activePkg.prDetail.prNumber} ({activePkg.prDetail.budgetType})
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[11px] font-semibold text-ink-muted">Cost Center</dt>
                            <dd className="mt-0.5 text-ink">{activePkg.prDetail.costCenterLabel}</dd>
                          </div>
                          <div>
                            <dt className="text-[11px] font-semibold text-ink-muted">Status HPS</dt>
                            <dd className="mt-0.5">
                              {activePkg.hpsSummary?.isApprovedLocked ? (
                                <span className="inline-flex items-center gap-1 rounded-[4px] bg-success-bg px-2 py-0.5 font-mono text-[11px] font-semibold text-success">
                                  <LockSimple size={12} aria-hidden="true" />
                                  {activePkg.hpsSummary.hpsNumber} (Disetujui)
                                </span>
                              ) : (
                                <Link
                                  href="/hps"
                                  className="inline-flex items-center gap-1 rounded-[4px] bg-warning-bg px-2 py-0.5 text-[11px] font-semibold text-warning hover:underline"
                                >
                                  {activePkg.hpsSummary
                                    ? `HPS: ${activePkg.hpsSummary.status}`
                                    : "HPS Belum Disusun"}{" "}
                                  → Buka HPS
                                </Link>
                              )}
                            </dd>
                          </div>
                        </dl>
                        <div>
                          <p className="text-[11px] font-semibold text-ink-muted">Justifikasi Bisnis</p>
                          <p className="mt-0.5 text-ink">{activePkg.prDetail.businessJustification}</p>
                        </div>
                        {activePkg.prDetail.attachments.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-ink-muted">Lampiran PR</p>
                            <div className="mt-1 flex flex-wrap gap-2">
                              {activePkg.prDetail.attachments.map((att) => (
                                <a
                                  key={att.id}
                                  href={`/api/files/${att.id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-panel px-2.5 py-1 text-[11px] font-medium text-brand hover:underline"
                                >
                                  <FileText size={12} aria-hidden="true" />
                                  {att.originalName}
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Inner Section Tabs */}
                <div role="tablist" className="tab-strip">
                  {(
                    [
                      { id: "A", label: "Bagian A · Seleksi Vendor" },
                      { id: "B", label: "Bagian B · RKS, KAK & Formulasi" },
                      { id: "C", label: "Bagian C · Finalisasi Dokumen" },
                      { id: "DEF", label: "Bagian D–F · Undangan, Penawaran & Shortlist" },
                      { id: "HISTORY", label: `Riwayat (${activePkg.history.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={detailTab === t.id}
                      onClick={() => setDetailTab(t.id)}
                      className="tab-btn"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* ========================================================= */}
                {/* BAGIAN A: SELEKSI VENDOR & PRAKUALIFIKASI                 */}
                {/* ========================================================= */}
                {detailTab === "A" && (
                  <div className="space-y-4 text-xs">
                    {/* A1. Pengadaan Tertutup — Step 3a & 3b */}
                    {!activePkg.isOpen && activePkg.status === "SELEKSI_VENDOR" && (
                      <div className="space-y-4">
                        <div className="rounded-[6px] border border-border bg-subtle/50 p-3.5">
                          <p className="font-semibold text-ink">
                            Pengadaan Tertutup — Pilih Vendor Langsung (Tanpa Prakualifikasi)
                          </p>
                          <p className="mt-0.5 text-ink-secondary">
                            Cari dan pilih vendor aktif yang relevan dari database vendor, lalu simpan untuk langsung melanjutkan ke Bagian B (Penyusunan RKS &amp; KAK).
                          </p>
                        </div>

                        {isEproc ? (
                          <>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                              <input
                                type="search"
                                value={vendorSearch}
                                onChange={(e) => setVendorSearch(e.target.value)}
                                placeholder="Cari nama perusahaan, kode vendor, atau kota..."
                                className="field-control-sm sm:col-span-7"
                              />
                              <select
                                value={vendorCategoryFilter}
                                onChange={(e) => setVendorCategoryFilter(e.target.value)}
                                className="field-control-sm sm:col-span-5"
                              >
                                <option value="ALL">Semua Bidang Usaha</option>
                                {allVendorCategories.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="max-h-64 overflow-y-auto rounded-[6px] border border-border">
                              {filteredVendors.length === 0 ? (
                                <p className="p-4 text-center text-ink-secondary">
                                  Tidak ada vendor aktif yang sesuai filter.
                                </p>
                              ) : (
                                <ul className="divide-y divide-border">
                                  {filteredVendors.map((v) => {
                                    const checked = selectedVendorIds.includes(v.id);
                                    return (
                                      <li key={v.id} className="flex items-start gap-3 px-3.5 py-2.5 hover:bg-subtle/60">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => toggleVendor(v.id)}
                                          className="mt-0.5 h-4 w-4 accent-brand"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <p className="font-semibold text-ink">
                                            {v.businessEntityType} {v.companyName}{" "}
                                            <span className="font-mono text-[11px] text-brand">
                                              ({v.vendorCode})
                                            </span>
                                          </p>
                                          <p className="text-[11px] text-ink-secondary">
                                            {v.categories.join(", ") || "Tanpa kategori"} · {v.city}, {v.province} · {v.documentCount} dok legalitas
                                          </p>
                                        </div>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>

                            <div className="flex items-center justify-between">
                              <span className="text-ink-secondary">
                                Terpilih: <strong className="text-ink">{selectedVendorIds.length}</strong> vendor
                              </span>
                              <button
                                type="button"
                                disabled={busy || selectedVendorIds.length === 0}
                                onClick={() =>
                                  void postJsonAction(activePkg.id, {
                                    action: "SELECT_CLOSED_VENDORS",
                                    vendorIds: selectedVendorIds,
                                  })
                                }
                                className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                              >
                                Simpan Daftar Vendor Terpilih
                              </button>
                            </div>
                          </>
                        ) : (
                          <p className="text-ink-secondary">
                            Menunggu Tim E-Proc memilih daftar vendor untuk pengadaan tertutup ini.
                          </p>
                        )}
                      </div>
                    )}

                    {/* A2. Pengadaan Terbuka — Step 4, 5, 6 (Konfigurasi & Kirim RFI / Prakualifikasi) */}
                    {activePkg.isOpen &&
                      (activePkg.status === "SELEKSI_VENDOR" ||
                        activePkg.status === "PRAKUALIFIKASI_ULANG") && (
                        <div className="space-y-4">
                          {activePkg.status === "PRAKUALIFIKASI_ULANG" &&
                            activePkg.prequalRounds[0] && (
                              <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-3.5 text-danger">
                                <p className="font-semibold">
                                  Prakualifikasi Ulang — Putaran #{activePkg.prequalRound}
                                </p>
                                <p className="mt-0.5">
                                  Putaran #{activePkg.prequalRounds[0].round}:{" "}
                                  {activePkg.prequalRounds[0].reason}
                                </p>
                              </div>
                            )}

                          {isEproc ? (
                            <>
                              <div className="space-y-2.5 rounded-[6px] border border-border p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h3 className="text-sm font-semibold text-ink">
                                    1. Dokumen Legalitas &amp; Kualifikasi Persyaratan
                                  </h3>
                                  <span className="text-[11px] text-ink-muted">
                                    Minimal 1 dokumen wajib
                                  </span>
                                </div>

                                <div className="flex flex-wrap gap-1.5">
                                  {PREQUAL_REQUIREMENT_PRESETS.map((preset) => {
                                    const exists = reqs.some(
                                      (r) => r.name.toLowerCase() === preset.name.toLowerCase(),
                                    );
                                    return (
                                      <button
                                        key={preset.name}
                                        type="button"
                                        disabled={exists}
                                        onClick={() =>
                                          setReqs((prev) => [
                                            ...prev,
                                            { id: crypto.randomUUID(), ...preset },
                                          ])
                                        }
                                        className="rounded-[4px] border border-border bg-subtle px-2 py-1 text-[11px] font-medium text-ink hover:bg-brand-subtle disabled:opacity-40"
                                      >
                                        + {preset.name}
                                      </button>
                                    );
                                  })}
                                </div>

                                <ul className="divide-y divide-border rounded-[6px] border border-border">
                                  {reqs.map((r) => (
                                    <li
                                      key={r.id}
                                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                                    >
                                      <div>
                                        <span className="font-semibold text-ink">{r.name}</span>
                                        {r.description && (
                                          <p className="text-[11px] text-ink-secondary">
                                            {r.description}
                                          </p>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setReqs((prev) =>
                                              prev.map((x) =>
                                                x.id === r.id
                                                  ? { ...x, isMandatory: !x.isMandatory }
                                                  : x,
                                              ),
                                            )
                                          }
                                          className={
                                            r.isMandatory
                                              ? "rounded-[4px] bg-danger-bg px-2 py-0.5 text-[10px] font-semibold text-danger"
                                              : "rounded-[4px] bg-subtle px-2 py-0.5 text-[10px] font-semibold text-ink-muted"
                                          }
                                        >
                                          {r.isMandatory ? "Wajib" : "Opsional"}
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={`Hapus ${r.name}`}
                                          onClick={() =>
                                            setReqs((prev) => prev.filter((x) => x.id !== r.id))
                                          }
                                          className="text-ink-muted hover:text-danger"
                                        >
                                          <Trash size={14} aria-hidden="true" />
                                        </button>
                                      </div>
                                    </li>
                                  ))}
                                </ul>

                                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-12">
                                  <input
                                    type="text"
                                    value={customReqName}
                                    onChange={(e) => setCustomReqName(e.target.value)}
                                    placeholder="Tambah dokumen lain (mis. Sertifikat K3)"
                                    className="field-control-sm sm:col-span-5"
                                  />
                                  <input
                                    type="text"
                                    value={customReqDesc}
                                    onChange={(e) => setCustomReqDesc(e.target.value)}
                                    placeholder="Keterangan singkat (opsional)"
                                    className="field-control-sm sm:col-span-4"
                                  />
                                  <label className="flex items-center gap-1.5 text-[11px] sm:col-span-1">
                                    <input
                                      type="checkbox"
                                      checked={customReqMandatory}
                                      onChange={(e) => setCustomReqMandatory(e.target.checked)}
                                    />
                                    Wajib
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!customReqName.trim()) return;
                                      setReqs((prev) => [
                                        ...prev,
                                        {
                                          id: crypto.randomUUID(),
                                          name: customReqName.trim(),
                                          description: customReqDesc.trim(),
                                          isMandatory: customReqMandatory,
                                        },
                                      ]);
                                      setCustomReqName("");
                                      setCustomReqDesc("");
                                    }}
                                    className="btn-secondary h-8 px-2.5 text-xs sm:col-span-2"
                                  >
                                    Tambah
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-3 rounded-[6px] border border-border p-4 sm:grid-cols-2">
                                <div>
                                  <label htmlFor="reg-date" className="field-label">
                                    Tanggal Pendaftaran
                                  </label>
                                  <input
                                    id="reg-date"
                                    type="date"
                                    value={registrationDate}
                                    onChange={(e) => setRegistrationDate(e.target.value)}
                                    className="field-control-sm"
                                  />
                                </div>
                                <div>
                                  <label htmlFor="upload-deadline" className="field-label">
                                    Batas Waktu Upload Dokumen (WIB)
                                  </label>
                                  <input
                                    id="upload-deadline"
                                    type="datetime-local"
                                    value={uploadDeadline}
                                    onChange={(e) => setUploadDeadline(e.target.value)}
                                    className="field-control-sm"
                                  />
                                </div>
                              </div>

                              <div className="space-y-2.5 rounded-[6px] border border-border p-4">
                                <h3 className="text-sm font-semibold text-ink">
                                  2. Undang Vendor Relevan (Pengumuman Terbuka)
                                </h3>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                  <input
                                    type="search"
                                    value={vendorSearch}
                                    onChange={(e) => setVendorSearch(e.target.value)}
                                    placeholder="Cari vendor aktif..."
                                    className="field-control-sm sm:col-span-7"
                                  />
                                  <select
                                    value={vendorCategoryFilter}
                                    onChange={(e) => setVendorCategoryFilter(e.target.value)}
                                    className="field-control-sm sm:col-span-5"
                                  >
                                    <option value="ALL">Semua Bidang Usaha</option>
                                    {allVendorCategories.map((cat) => (
                                      <option key={cat} value={cat}>
                                        {cat}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="max-h-48 overflow-y-auto rounded-[6px] border border-border">
                                  <ul className="divide-y divide-border">
                                    {filteredVendors.map((v) => (
                                      <li key={v.id} className="flex items-start gap-2.5 px-3 py-2">
                                        <input
                                          type="checkbox"
                                          checked={selectedVendorIds.includes(v.id)}
                                          onChange={() => toggleVendor(v.id)}
                                          className="mt-0.5 h-4 w-4 accent-brand"
                                        />
                                        <div>
                                          <p className="font-semibold text-ink">
                                            {v.businessEntityType} {v.companyName}{" "}
                                            <span className="font-mono text-[11px] text-brand">
                                              ({v.vendorCode})
                                            </span>
                                          </p>
                                          <p className="text-[11px] text-ink-secondary">
                                            {v.categories.join(", ") || "-"} · {v.city}
                                          </p>
                                        </div>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              </div>

                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void postJsonAction(activePkg.id, {
                                      action: "START_PREQUAL",
                                      requirements: reqs,
                                      registrationDate,
                                      uploadDeadline: new Date(uploadDeadline).toISOString(),
                                      vendorIds: selectedVendorIds,
                                    })
                                  }
                                  className="btn-primary h-9 px-5 text-xs disabled:opacity-50"
                                >
                                  Kirim Permintaan RFI &amp; Prakualifikasi
                                </button>
                              </div>
                            </>
                          ) : (
                            <p className="text-ink-secondary">
                              Menunggu Tim E-Proc menentukan persyaratan dokumen dan menerbitkan RFI &amp; Prakualifikasi.
                            </p>
                          )}
                        </div>
                      )}

                    {/* A3. Pengadaan Terbuka — Status PRAKUALIFIKASI (Step 10-15) */}
                    {activePkg.isOpen && activePkg.status === "PRAKUALIFIKASI" && (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-border bg-subtle/50 p-3.5">
                          <div>
                            <p className="font-semibold text-ink">
                              Prakualifikasi Putaran #{activePkg.prequalRound} ·{" "}
                              {activePkg.uploadClosedAt ? "Upload Ditutup" : "Upload Dibuka"}
                            </p>
                            <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-ink-secondary">
                              <Clock size={12} aria-hidden="true" />
                              Batas Upload:{" "}
                              {activePkg.uploadDeadline
                                ? formatDateTimeID(activePkg.uploadDeadline)
                                : "-"}
                            </p>
                          </div>
                          {isEproc && !activePkg.uploadClosedAt && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void postJsonAction(activePkg.id, {
                                  action: "CLOSE_PREQUAL_UPLOAD",
                                })
                              }
                              className="btn-warning h-8 px-3 text-xs disabled:opacity-50"
                            >
                              Tutup Upload Sekarang
                            </button>
                          )}
                        </div>

                        {/* Daftar Peserta & Evaluasi */}
                        <div className="space-y-2">
                          <p className="font-semibold text-ink">
                            Peserta Putaran #{activePkg.prequalRound} ({currentRoundParticipants.length})
                          </p>
                          {currentRoundParticipants.length === 0 ? (
                            <p className="rounded-[6px] border border-border p-4 text-ink-secondary">
                              Belum ada vendor yang diundang atau mendaftar pada putaran ini.
                            </p>
                          ) : (
                            <div className="space-y-3">
                              {currentRoundParticipants.map((part) => {
                                const draft = evalDrafts[part.id] ?? {
                                  result: part.result === "GUGUR" ? "GUGUR" : "LOLOS",
                                  notes: part.resultNotes ?? "",
                                };
                                return (
                                  <div
                                    key={part.id}
                                    className="space-y-2.5 rounded-[6px] border border-border bg-panel p-3.5"
                                  >
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                      <div>
                                        <p className="font-semibold text-ink">
                                          {part.companyName}{" "}
                                          <span className="font-mono text-[11px] text-brand">
                                            ({part.vendorCode})
                                          </span>
                                        </p>
                                        <p className="text-[11px] text-ink-secondary">
                                          Sumber:{" "}
                                          {part.source === "INVITED" ? "Diundang" : "Pengumuman"}{" "}
                                          ·{" "}
                                          {part.submittedAt
                                            ? `Submit: ${formatDateTimeID(part.submittedAt)}`
                                            : "Belum submit dokumen"}
                                        </p>
                                      </div>
                                      <span
                                        className={
                                          part.result === "LOLOS"
                                            ? "rounded-[4px] bg-success-bg px-2 py-0.5 text-[10px] font-semibold text-success"
                                            : part.result === "GUGUR"
                                              ? "rounded-[4px] bg-danger-bg px-2 py-0.5 text-[10px] font-semibold text-danger"
                                              : "rounded-[4px] bg-warning-bg px-2 py-0.5 text-[10px] font-semibold text-warning"
                                        }
                                      >
                                        {part.result === "LOLOS"
                                          ? "Lolos Prakualifikasi"
                                          : part.result === "GUGUR"
                                            ? part.autoDisqualified
                                              ? "Gugur Otomatis"
                                              : "Gugur"
                                            : "Menunggu Penilaian"}
                                      </span>
                                    </div>

                                    {part.documents.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {part.documents.map((d) => (
                                          <a
                                            key={d.file.id}
                                            href={`/api/files/${d.file.id}`}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-subtle px-2 py-1 text-[11px] text-brand hover:underline"
                                          >
                                            <FileText size={12} aria-hidden="true" />
                                            {d.requirementName}: {d.file.originalName}
                                          </a>
                                        ))}
                                      </div>
                                    )}

                                    {part.resultNotes && (
                                      <p className="text-[11px] text-ink-secondary">
                                        Catatan: <strong className="text-ink">{part.resultNotes}</strong>
                                      </p>
                                    )}

                                    {isEproc && part.submittedAt && (
                                      <div className="grid grid-cols-1 gap-2 border-t border-border pt-2.5 sm:grid-cols-12">
                                        <select
                                          value={draft.result}
                                          onChange={(e) =>
                                            setEvalDrafts((prev) => ({
                                              ...prev,
                                              [part.id]: {
                                                ...draft,
                                                result: e.target.value as "LOLOS" | "GUGUR",
                                              },
                                            }))
                                          }
                                          className="field-control-sm sm:col-span-3"
                                        >
                                          <option value="LOLOS">Lolos Seleksi</option>
                                          <option value="GUGUR">Gugur</option>
                                        </select>
                                        <input
                                          type="text"
                                          value={draft.notes}
                                          onChange={(e) =>
                                            setEvalDrafts((prev) => ({
                                              ...prev,
                                              [part.id]: { ...draft, notes: e.target.value },
                                            }))
                                          }
                                          placeholder={
                                            draft.result === "GUGUR"
                                              ? "Alasan gugur (wajib diisi)"
                                              : "Catatan penilaian (opsional)"
                                          }
                                          className="field-control-sm sm:col-span-6"
                                        />
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            void postJsonAction(activePkg.id, {
                                              action: "EVALUATE_VENDOR",
                                              participantId: part.id,
                                              result: draft.result,
                                              notes: draft.notes,
                                            })
                                          }
                                          className="btn-secondary h-8 px-3 text-xs sm:col-span-3 disabled:opacity-50"
                                        >
                                          Simpan Penilaian
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Step 14-16: Tetapkan Hasil Prakualifikasi */}
                        {isEproc && (
                          <div className="space-y-3 rounded-[6px] border border-border bg-subtle/60 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-semibold text-ink">
                                  Penetapan Hasil Prakualifikasi
                                </p>
                                <p className="text-[11px] text-ink-secondary">
                                  Vendor Lolos:{" "}
                                  <strong className="font-mono text-ink">
                                    {activePkg.counts.passedCount}
                                  </strong>{" "}
                                  / Minimum dipersyaratkan:{" "}
                                  <strong className="font-mono text-ink">{minPassedVendors}</strong>
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void postJsonAction(activePkg.id, {
                                    action: "FINALIZE_PREQUAL",
                                    repeatReason,
                                  })
                                }
                                className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                              >
                                {activePkg.counts.passedCount >= minPassedVendors
                                  ? "Selesaikan Prakualifikasi → Penyusunan Dokumen"
                                  : "Prakualifikasi Ulang (Belum Memenuhi Minimum)"}
                              </button>
                            </div>
                            {activePkg.counts.passedCount < minPassedVendors && (
                              <input
                                type="text"
                                value={repeatReason}
                                onChange={(e) => setRepeatReason(e.target.value)}
                                placeholder="Catatan / alasan prakualifikasi ulang (opsional)..."
                                className="field-control-sm"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* A4. Ringkasan Vendor Lolos / Terpilih (Bagian A sudah selesai) */}
                    {getProcurementSection(activePkg.status) !== "A" && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between rounded-[6px] border border-success/40 bg-success-bg px-3.5 py-2.5 text-success">
                          <span className="font-semibold">
                            Tahap Seleksi Vendor Selesai ({activePkg.isOpen ? "Prakualifikasi" : "Tertutup"})
                          </span>
                          {activePkg.vendorSelectionCompletedAt && (
                            <span className="font-mono text-[11px]">
                              {formatDateTimeID(activePkg.vendorSelectionCompletedAt)}
                            </span>
                          )}
                        </div>
                        <div className="overflow-x-auto rounded-[6px] border border-border">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                <th className="px-3 py-2">Vendor</th>
                                <th className="px-3 py-2">Sumber</th>
                                <th className="px-3 py-2">Status</th>
                                <th className="px-3 py-2">Catatan</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {activePkg.participants
                                .filter((p) => p.round === activePkg.prequalRound)
                                .map((p) => (
                                  <tr key={p.id}>
                                    <td className="px-3 py-2">
                                      <span className="font-semibold text-ink">{p.companyName}</span>
                                      <div className="font-mono text-[11px] text-brand">
                                        {p.vendorCode}
                                      </div>
                                    </td>
                                    <td className="px-3 py-2 text-ink-secondary">{p.source}</td>
                                    <td className="px-3 py-2">
                                      <span
                                        className={
                                          p.result === "LOLOS"
                                            ? "rounded-[4px] bg-success-bg px-2 py-0.5 text-[10px] font-semibold text-success"
                                            : "rounded-[4px] bg-danger-bg px-2 py-0.5 text-[10px] font-semibold text-danger"
                                        }
                                      >
                                        {p.result}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2 text-ink-secondary">
                                      {p.resultNotes ?? "-"}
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

                {/* ========================================================= */}
                {/* BAGIAN B: PENYUSUNAN RKS, KAK & FORMULASI PENILAIAN TEKNIS */}
                {/* ========================================================= */}
                {detailTab === "B" && (
                  <div className="space-y-4 text-xs">
                    {getProcurementSection(activePkg.status) === "A" ? (
                      <p className="rounded-[6px] border border-border bg-subtle/50 p-4 text-ink-secondary">
                        Bagian B akan terbuka otomatis setelah tahap Seleksi Vendor &amp; Prakualifikasi (Bagian A) selesai.
                      </p>
                    ) : (
                      <>
                        {activePkg.status === "REVISI_FORMULASI" && activePkg.lastRevisionNotes && (
                          <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-3.5 text-danger">
                            <p className="font-semibold">
                              Perlu Revisi Formulasi / RKS &amp; KAK ({activePkg.lastRevisionByName ?? "Approver"})
                            </p>
                            <p className="mt-0.5">{activePkg.lastRevisionNotes}</p>
                          </div>
                        )}

                        {activePkg.status === "MENUNGGU_APPROVAL_FORMULASI" && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-warning/40 bg-warning-bg p-3.5 text-warning">
                            <span>
                              RKS, KAK &amp; Formulasi v{activePkg.formulationVersion} sedang menunggu persetujuan Approver di List Approval.
                            </span>
                            <Link href="/approvals" className="font-semibold underline">
                              Buka List Approval →
                            </Link>
                          </div>
                        )}

                        {activePkg.formulationLocked && (
                          <div className="flex items-center gap-2 rounded-[6px] border border-success/40 bg-success-bg px-3.5 py-2.5 text-success">
                            <LockSimple size={15} aria-hidden="true" />
                            <span className="font-semibold">
                              Formulasi Penilaian Teknis v{activePkg.formulationVersion} Disetujui &amp; Terkunci.
                            </span>
                          </div>
                        )}

                        {/* Template Download & Upload RKS / KAK (Step 17) */}
                        <div className="space-y-3 rounded-[6px] border border-border p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-ink">
                              1. Dokumen RKS &amp; KAK
                            </h3>
                            <div className="flex flex-wrap gap-2">
                              <a
                                href="/api/templates/rks"
                                className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-subtle px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-brand-subtle"
                              >
                                <DownloadSimple size={13} aria-hidden="true" />
                                Template RKS (.docx)
                              </a>
                              <a
                                href="/api/templates/kak"
                                className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-subtle px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-brand-subtle"
                              >
                                <DownloadSimple size={13} aria-hidden="true" />
                                Template KAK (.docx)
                              </a>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5 rounded-[6px] border border-border bg-subtle/40 p-3">
                              <p className="font-semibold text-ink">Dokumen RKS</p>
                              {activePkg.rksFile ? (
                                <a
                                  href={`/api/files/${activePkg.rksFile.id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-brand hover:underline"
                                >
                                  <FileText size={13} aria-hidden="true" />
                                  {activePkg.rksFile.originalName}
                                </a>
                              ) : (
                                <p className="text-ink-muted">Belum diunggah</p>
                              )}
                              {canEditBagianB && (
                                <input
                                  type="file"
                                  accept=".pdf,.docx,.doc,.xlsx,.csv,.jpg,.jpeg,.png"
                                  onChange={(e) => setRksFile(e.target.files?.[0] ?? null)}
                                  className="mt-1 block w-full text-[11px]"
                                />
                              )}
                            </div>

                            <div className="space-y-1.5 rounded-[6px] border border-border bg-subtle/40 p-3">
                              <p className="font-semibold text-ink">Dokumen KAK</p>
                              {activePkg.kakFile ? (
                                <a
                                  href={`/api/files/${activePkg.kakFile.id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-brand hover:underline"
                                >
                                  <FileText size={13} aria-hidden="true" />
                                  {activePkg.kakFile.originalName}
                                </a>
                              ) : (
                                <p className="text-ink-muted">Belum diunggah</p>
                              )}
                              {canEditBagianB && (
                                <input
                                  type="file"
                                  accept=".pdf,.docx,.doc,.xlsx,.csv,.jpg,.jpeg,.png"
                                  onChange={(e) => setKakFile(e.target.files?.[0] ?? null)}
                                  className="mt-1 block w-full text-[11px]"
                                />
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Komposisi Bobot Utama: Administrasi, Teknis & Harga (Total = 100%) */}
                        <div className="space-y-3 rounded-[6px] border border-brand/30 bg-brand-subtle/20 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-semibold text-ink">
                                2. Komposisi Bobot Evaluasi (Administrasi, Teknis &amp; Harga)
                              </h3>
                              <p className="text-[11px] text-ink-secondary">
                                Tentukan porsi bobot masing-masing komponen (total harus 100%) yang otomatis dikonversi menjadi Matriks Evaluasi Gabungan.
                              </p>
                            </div>
                            <span
                              className={`rounded-[4px] px-2.5 py-1 font-mono text-[11px] font-semibold ${
                                Math.abs(totalCompositionWeight - 100) < 0.001
                                  ? "bg-success-bg text-success"
                                  : "bg-danger-bg text-danger"
                              }`}
                            >
                              Total Komposisi: {totalCompositionWeight}% / 100%
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label htmlFor="b-weight-admin" className="field-label">
                                Bobot Administrasi (%)
                              </label>
                              <CleanNumberInput
                                id="b-weight-admin"
                                min={0}
                                max={100}
                                disabled={!canEditBagianB}
                                value={weightAdminPct}
                                onChange={setWeightAdminPct}
                                className="field-control-sm font-mono font-semibold"
                              />
                            </div>
                            <div>
                              <label htmlFor="b-weight-tech" className="field-label">
                                Bobot Teknis (%)
                              </label>
                              <CleanNumberInput
                                id="b-weight-tech"
                                min={0}
                                max={100}
                                disabled={!canEditBagianB}
                                value={weightTechPct}
                                onChange={setWeightTechPct}
                                className="field-control-sm font-mono font-semibold"
                              />
                            </div>
                            <div>
                              <label htmlFor="b-weight-price" className="field-label">
                                Bobot Harga (%)
                              </label>
                              <CleanNumberInput
                                id="b-weight-price"
                                min={0}
                                max={100}
                                disabled={!canEditBagianB}
                                value={weightPricePct}
                                onChange={setWeightPricePct}
                                className="field-control-sm font-mono font-semibold"
                              />
                            </div>
                          </div>

                          {canEditBagianB && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="text-ink-muted">Preset cepat:</span>
                              {[
                                { label: "20 / 50 / 30", a: 20, t: 50, p: 30 },
                                { label: "10 / 60 / 30", a: 10, t: 60, p: 30 },
                                { label: "0 / 70 / 30", a: 0, t: 70, p: 30 },
                                { label: "15 / 55 / 30", a: 15, t: 55, p: 30 },
                              ].map((pr) => (
                                <button
                                  key={pr.label}
                                  type="button"
                                  onClick={() => {
                                    setWeightAdminPct(pr.a);
                                    setWeightTechPct(pr.t);
                                    setWeightPricePct(pr.p);
                                  }}
                                  className="rounded-[4px] border border-border bg-panel px-2 py-0.5 font-mono text-[11px] font-medium text-ink-secondary hover:border-brand hover:text-brand"
                                >
                                  {pr.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Parameter Skoring Administrasi (Step 17 & 19: Total Bobot Admin 100%) */}
                        <div className="space-y-3 rounded-[6px] border border-border p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-ink">
                              2a. Formulasi Penilaian Administrasi
                            </h3>
                            <span
                              className={`rounded-[4px] px-2.5 py-1 font-mono text-[11px] font-semibold ${
                                Math.abs(totalAdminWeight - 100) < 0.001
                                  ? "bg-success-bg text-success"
                                  : "bg-danger-bg text-danger"
                              }`}
                            >
                              Total Bobot Admin: {totalAdminWeight}% / 100%
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            <div className="grid grid-cols-2 gap-3 max-w-xs">
                              <div>
                                <label htmlFor="admin-scale-min" className="field-label">
                                  Skala Min Admin (0–100)
                                </label>
                                <CleanNumberInput
                                  id="admin-scale-min"
                                  min={0}
                                  max={100}
                                  disabled={!canEditBagianB}
                                  value={adminScaleMin}
                                  onChange={setAdminScaleMin}
                                  className={`field-control-sm font-mono ${adminScaleError ? "border-danger" : ""}`}
                                />
                              </div>
                              <div>
                                <label htmlFor="admin-scale-max" className="field-label">
                                  Skala Maks Admin (0–100)
                                </label>
                                <CleanNumberInput
                                  id="admin-scale-max"
                                  min={0}
                                  max={100}
                                  disabled={!canEditBagianB}
                                  value={adminScaleMax}
                                  onChange={setAdminScaleMax}
                                  className={`field-control-sm font-mono ${adminScaleError ? "border-danger" : ""}`}
                                />
                              </div>
                            </div>
                            {adminScaleError && (
                              <p role="alert" className="text-[11px] font-medium text-danger">
                                {adminScaleError}
                              </p>
                            )}
                          </div>

                          <div className="space-y-2">
                            {adminCriteria.map((c, idx) => (
                              <div
                                key={c.id}
                                className="grid grid-cols-1 gap-2 rounded-[5px] border border-border bg-subtle/30 p-2.5 sm:grid-cols-12"
                              >
                                <div className="sm:col-span-5">
                                  <input
                                    type="text"
                                    disabled={!canEditBagianB}
                                    value={c.name}
                                    onChange={(e) =>
                                      updateAdminCriterion(c.id, { name: e.target.value })
                                    }
                                    placeholder={`Kriteria Admin #${idx + 1}`}
                                    className="field-control-sm"
                                  />
                                </div>
                                <div className="sm:col-span-4">
                                  <input
                                    type="text"
                                    disabled={!canEditBagianB}
                                    value={c.description}
                                    onChange={(e) =>
                                      updateAdminCriterion(c.id, { description: e.target.value })
                                    }
                                    placeholder="Keterangan singkat..."
                                    className="field-control-sm"
                                  />
                                </div>
                                <div className="flex items-center gap-1.5 sm:col-span-3">
                                  <CleanNumberInput
                                    min={0}
                                    max={100}
                                    disabled={!canEditBagianB}
                                    value={c.weight}
                                    onChange={(val) =>
                                      updateAdminCriterion(c.id, {
                                        weight: val,
                                      })
                                    }
                                    className="field-control-sm font-mono"
                                  />
                                  <span className="text-[11px] font-semibold text-ink-muted">%</span>
                                  {canEditBagianB && adminCriteria.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => removeAdminCriterion(c.id)}
                                      className="rounded-[4px] p-1 text-danger hover:bg-danger-bg"
                                      aria-label="Hapus kriteria admin"
                                    >
                                      <Trash size={14} aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                            {canEditBagianB && (
                              <button
                                type="button"
                                onClick={addAdminCriterion}
                                className="btn-secondary h-7 px-2.5 text-[11px]"
                              >
                                + Tambah Kriteria Admin
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Parameter Skoring Teknis (Step 17 & 19: Total Bobot Teknis 100%) */}
                        <div className="space-y-3 rounded-[6px] border border-border p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-ink">
                              2b. Formulasi Penilaian Teknis
                            </h3>
                            <span
                              className={`rounded-[4px] px-2.5 py-1 font-mono text-[11px] font-semibold ${
                                Math.abs(totalWeight - 100) < 0.001
                                  ? "bg-success-bg text-success"
                                  : "bg-danger-bg text-danger"
                              }`}
                            >
                              Total Bobot: {totalWeight}% / 100%
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            <div className="grid grid-cols-2 gap-3 max-w-xs">
                              <div>
                                <label htmlFor="scale-min" className="field-label">
                                  Skala Minimum (0–100)
                                </label>
                                <CleanNumberInput
                                  id="scale-min"
                                  min={0}
                                  max={100}
                                  disabled={!canEditBagianB}
                                  value={scaleMin}
                                  onChange={setScaleMin}
                                  className={`field-control-sm font-mono ${techScaleError ? "border-danger" : ""}`}
                                />
                              </div>
                              <div>
                                <label htmlFor="scale-max" className="field-label">
                                  Skala Maksimum (0–100)
                                </label>
                                <CleanNumberInput
                                  id="scale-max"
                                  min={0}
                                  max={100}
                                  disabled={!canEditBagianB}
                                  value={scaleMax}
                                  onChange={setScaleMax}
                                  className={`field-control-sm font-mono ${techScaleError ? "border-danger" : ""}`}
                                />
                              </div>
                            </div>
                            {techScaleError && (
                              <p role="alert" className="text-[11px] font-medium text-danger">
                                {techScaleError}
                              </p>
                            )}
                          </div>

                          <div className="space-y-3">
                            {criteria.map((c, idx) => {
                              const subSum =
                                Math.round(
                                  c.subCriteria.reduce((s, x) => s + (Number(x.weight) || 0), 0) *
                                    100,
                                ) / 100;
                              return (
                                <div
                                  key={c.id}
                                  className="space-y-2 rounded-[6px] border border-border bg-subtle/40 p-3"
                                >
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                    <input
                                      type="text"
                                      disabled={!canEditBagianB}
                                      value={c.name}
                                      onChange={(e) =>
                                        updateCriterion(c.id, { name: e.target.value })
                                      }
                                      placeholder={`Nama Kriteria #${idx + 1}`}
                                      className="field-control-sm sm:col-span-5"
                                    />
                                    <input
                                      type="text"
                                      disabled={!canEditBagianB}
                                      value={c.description}
                                      onChange={(e) =>
                                        updateCriterion(c.id, { description: e.target.value })
                                      }
                                      placeholder="Deskripsi singkat"
                                      className="field-control-sm sm:col-span-4"
                                    />
                                    <div className="flex items-center gap-1.5 sm:col-span-3">
                                      <CleanNumberInput
                                        min={0}
                                        max={100}
                                        disabled={!canEditBagianB}
                                        value={c.weight}
                                        onChange={(val) =>
                                          updateCriterion(c.id, { weight: val })
                                        }
                                        className="field-control-sm font-mono text-right"
                                      />
                                      <span className="font-mono text-ink-muted">%</span>
                                      {canEditBagianB && (
                                        <button
                                          type="button"
                                          aria-label="Hapus kriteria"
                                          onClick={() => removeCriterion(c.id)}
                                          className="text-ink-muted hover:text-danger"
                                        >
                                          <Trash size={15} aria-hidden="true" />
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {/* Sub-Kriteria */}
                                  {c.subCriteria.length > 0 && (
                                    <div className="space-y-1.5 border-l-2 border-border pl-3">
                                      <div className="flex items-center justify-between text-[11px]">
                                        <span className="font-semibold text-ink-muted">
                                          Sub-Kriteria (total harus 100%)
                                        </span>
                                        <span
                                          className={
                                            Math.abs(subSum - 100) < 0.001
                                              ? "font-mono text-success"
                                              : "font-mono text-danger"
                                          }
                                        >
                                          {subSum}%
                                        </span>
                                      </div>
                                      {c.subCriteria.map((s) => (
                                        <div key={s.id} className="flex items-center gap-2">
                                          <input
                                            type="text"
                                            disabled={!canEditBagianB}
                                            value={s.name}
                                            onChange={(e) =>
                                              updateSubCriterion(c.id, s.id, {
                                                name: e.target.value,
                                              })
                                            }
                                            placeholder="Nama sub-kriteria"
                                            className="field-control-sm flex-1"
                                          />
                                          <CleanNumberInput
                                            min={0}
                                            max={100}
                                            disabled={!canEditBagianB}
                                            value={s.weight}
                                            onChange={(val) =>
                                              updateSubCriterion(c.id, s.id, {
                                                weight: val,
                                              })
                                            }
                                            className="field-control-sm w-20 font-mono text-right"
                                          />
                                          <span className="font-mono text-ink-muted">%</span>
                                          {canEditBagianB && (
                                            <button
                                              type="button"
                                              aria-label="Hapus sub-kriteria"
                                              onClick={() => removeSubCriterion(c.id, s.id)}
                                              className="text-ink-muted hover:text-danger"
                                            >
                                              <Trash size={14} aria-hidden="true" />
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  {canEditBagianB && (
                                    <button
                                      type="button"
                                      onClick={() => addSubCriterion(c.id)}
                                      className="text-[11px] font-semibold text-brand hover:underline"
                                    >
                                      + Tambah Sub-Kriteria
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Pratinjau Matriks Evaluasi Gabungan (Administrasi + Teknis + Harga) */}
                          <div className="space-y-2 rounded-[6px] border border-border bg-subtle/25 p-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-ink">
                                Pratinjau Matriks Evaluasi Gabungan (Admin {weightAdminPct}% · Teknis {weightTechPct}% · Harga {weightPricePct}%)
                              </p>
                              <span className="font-mono text-[11px] font-semibold text-brand">
                                Total Bobot Efektif:{" "}
                                {Math.round(
                                  bagianBCombinedMatrix.reduce((s, r) => s + r.effectiveWeight, 0) * 100,
                                ) / 100}
                                %
                              </span>
                            </div>
                            <div className="overflow-x-auto rounded-[6px] border border-border bg-panel">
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
                                  {bagianBCombinedMatrix.map((row) => (
                                    <tr key={row.id}>
                                      <td className="px-3 py-1.5 whitespace-nowrap">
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
                                      <td className="px-3 py-1.5 text-ink">
                                        <span className="font-medium">{row.criterionName}</span>
                                        {row.subCriterionName && (
                                          <span className="text-ink-secondary"> · {row.subCriterionName}</span>
                                        )}
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono text-ink-secondary">
                                        {row.internalWeight}%
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                                        {row.effectiveWeight}%
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono text-ink-secondary">
                                        {row.scaleMin}–{row.scaleMax}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>

                          {canEditBagianB && (
                            <div className="space-y-3 pt-1">
                              <button
                                type="button"
                                onClick={addCriterion}
                                className="btn-secondary h-8 px-3 text-xs"
                              >
                                <Plus size={13} aria-hidden="true" />
                                <span>Tambah Kriteria</span>
                              </button>

                              <div>
                                <label htmlFor="form-notes" className="field-label">
                                  Catatan Perubahan / Pengajuan (Opsional)
                                </label>
                                <input
                                  id="form-notes"
                                  type="text"
                                  value={formChangeNotes}
                                  onChange={(e) => setFormChangeNotes(e.target.value)}
                                  placeholder="Mis. Versi awal RKS, KAK dan bobot penilaian teknis"
                                  className="field-control-sm"
                                />
                              </div>

                              <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSubmitFormulation(true)}
                                  className="btn-secondary h-9 px-4 text-xs disabled:opacity-50"
                                >
                                  Simpan Draft
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSubmitFormulation(false)}
                                  className="btn-primary h-9 px-5 text-xs disabled:opacity-50"
                                >
                                  Ajukan Approval
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* ========================================================= */}
                {/* BAGIAN C: FINALISASI DOKUMEN PERSIAPAN PENGADAAN          */}
                {/* ========================================================= */}
                {detailTab === "C" && (
                  <div className="space-y-4 text-xs">
                    {getProcurementSection(activePkg.status) === "A" ||
                    getProcurementSection(activePkg.status) === "B" ? (
                      <p className="rounded-[6px] border border-border bg-subtle/50 p-4 text-ink-secondary">
                        Bagian C akan terbuka setelah Formulasi Penilaian Teknis, RKS &amp; KAK (Bagian B) disetujui oleh Approver.
                      </p>
                    ) : (
                      <>
                        {activePkg.status === "SIAP_UNDANG_VENDOR" && (
                          <div className="approval-stamp flex flex-wrap items-center justify-between gap-2 px-4 py-3 font-mono text-xs">
                            <span className="flex items-center gap-2 font-semibold">
                              <Stamp size={16} aria-hidden="true" />
                              DOKUMEN PERSIAPAN FINAL &amp; TERKUNCI — SIAP UNDANG VENDOR
                            </span>
                            {activePkg.documentsLockedAt && (
                              <span>{formatDateTimeID(activePkg.documentsLockedAt)}</span>
                            )}
                          </div>
                        )}

                        {activePkg.status === "REVISI_DOKUMEN" && activePkg.lastRevisionNotes && (
                          <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-3.5 text-danger">
                            <p className="font-semibold">
                              Revisi Dokumen Persiapan ({activePkg.lastRevisionByName ?? "Reviewer"})
                            </p>
                            <p className="mt-0.5">{activePkg.lastRevisionNotes}</p>
                          </div>
                        )}

                        {(activePkg.status === "MENUNGGU_APPROVAL_USER" ||
                          activePkg.status === "MENUNGGU_REVIEW_KELENGKAPAN") && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-warning/40 bg-warning-bg p-3.5 text-warning">
                            <span>
                              {activePkg.status === "MENUNGGU_APPROVAL_USER"
                                ? "Menunggu konfirmasi kesesuaian kebutuhan oleh Requestor di List Approval."
                                : "Menunggu review kelengkapan & kesesuaian dokumen oleh Approver di List Approval."}
                            </span>
                            <Link href="/approvals" className="font-semibold underline">
                              Buka List Approval →
                            </Link>
                          </div>
                        )}

                        {/* Step 25-26: Penunjukan Procurement Officer (PO) */}
                        <div className="space-y-3 rounded-[6px] border border-border p-4">
                          <h3 className="text-sm font-semibold text-ink">
                            1. Penunjukan Procurement Officer (PO)
                          </h3>
                          {activePkg.procurementOfficerId ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[5px] bg-subtle/60 px-3 py-2">
                              <span>
                                Procurement Officer:{" "}
                                <strong className="text-ink">
                                  {activePkg.procurementOfficerName}
                                </strong>
                              </span>
                              {activePkg.poAssignedAt && (
                                <span className="font-mono text-[11px] text-ink-muted">
                                  Ditugaskan {formatDateTimeID(activePkg.poAssignedAt)}
                                </span>
                              )}
                            </div>
                          ) : (
                            <>
                              {!activePkg.hpsSummary?.isApprovedLocked ? (
                                <div className="rounded-[6px] border border-warning/40 bg-warning-bg p-3 text-warning">
                                  <p className="font-semibold">
                                    Prasyarat HPS Belum Terpenuhi
                                  </p>
                                  <p className="mt-0.5">
                                    HPS untuk PR {activePkg.prNumber} harus sudah disetujui dan terkunci di Repository HPS sebelum menunjuk Procurement Officer.
                                  </p>
                                  <Link
                                    href="/hps"
                                    className="mt-2 inline-flex items-center gap-1 font-semibold underline"
                                  >
                                    Buka Repository HPS <ArrowRight size={12} aria-hidden="true" />
                                  </Link>
                                </div>
                              ) : isEproc ? (
                                <div className="flex flex-wrap items-end gap-2">
                                  <div className="min-w-[220px] flex-1">
                                    <label htmlFor="po-select" className="field-label">
                                      Pilih Procurement Officer (PO)
                                    </label>
                                    <select
                                      id="po-select"
                                      value={poOfficerId}
                                      onChange={(e) => setPoOfficerId(e.target.value)}
                                      className="field-control-sm"
                                    >
                                      {officerCandidates.map((u) => (
                                        <option key={u.id} value={u.id}>
                                          {u.fullName} (@{u.username})
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={busy || !poOfficerId}
                                    onClick={() =>
                                      void postJsonAction(activePkg.id, {
                                        action: "ASSIGN_PO",
                                        procurementOfficerId: poOfficerId,
                                      })
                                    }
                                    className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                                  >
                                    Tunjuk Procurement Officer
                                  </button>
                                </div>
                              ) : (
                                <p className="text-ink-secondary">
                                  {isProcurementOfficer
                                    ? "Anda login sebagai Procurement Officer (PO) dan dapat langsung memfinalisasi RKS, KAK, dan Matriks Evaluasi pada bagian di bawah."
                                    : "Menunggu Tim E-Proc menunjuk Procurement Officer."}
                                </p>
                              )}
                            </>
                          )}
                        </div>

                        {/* Step 27-31: Finalisasi RKS, KAK, Matriks Evaluasi & Nilai Minimum Shortlist */}
                        {(activePkg.procurementOfficerId || isProcurementOfficer || isSuperAdmin) && (
                          <div className="space-y-4 rounded-[6px] border border-border p-4">
                            <h3 className="text-sm font-semibold text-ink">
                              2. Finalisasi Dokumen RKS, KAK &amp; Matriks Evaluasi
                            </h3>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5 rounded-[6px] border border-border bg-subtle/40 p-3">
                                <p className="font-semibold text-ink">RKS Final</p>
                                {(activePkg.finalRksFile ?? activePkg.rksFile) ? (
                                  <a
                                    href={`/api/files/${(activePkg.finalRksFile ?? activePkg.rksFile)!.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-brand hover:underline"
                                  >
                                    <FileText size={13} aria-hidden="true" />
                                    {(activePkg.finalRksFile ?? activePkg.rksFile)!.originalName}
                                  </a>
                                ) : (
                                  <p className="text-ink-muted">Belum tersedia</p>
                                )}
                                {canEditBagianC && (
                                  <input
                                    type="file"
                                    accept=".pdf,.docx,.doc,.xlsx,.csv,.jpg,.jpeg,.png"
                                    onChange={(e) => setFinalRksFile(e.target.files?.[0] ?? null)}
                                    className="mt-1 block w-full text-[11px]"
                                  />
                                )}
                              </div>

                              <div className="space-y-1.5 rounded-[6px] border border-border bg-subtle/40 p-3">
                                <p className="font-semibold text-ink">KAK Final</p>
                                {(activePkg.finalKakFile ?? activePkg.kakFile) ? (
                                  <a
                                    href={`/api/files/${(activePkg.finalKakFile ?? activePkg.kakFile)!.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-brand hover:underline"
                                  >
                                    <FileText size={13} aria-hidden="true" />
                                    {(activePkg.finalKakFile ?? activePkg.kakFile)!.originalName}
                                  </a>
                                ) : (
                                  <p className="text-ink-muted">Belum tersedia</p>
                                )}
                                {canEditBagianC && (
                                  <input
                                    type="file"
                                    accept=".pdf,.docx,.doc,.xlsx,.csv,.jpg,.jpeg,.png"
                                    onChange={(e) => setFinalKakFile(e.target.files?.[0] ?? null)}
                                    className="mt-1 block w-full text-[11px]"
                                  />
                                )}
                              </div>
                            </div>

                            {/* Komposisi Bobot (Admin / Teknis / Harga) & Matriks Evaluasi Gabungan */}
                            <div className="space-y-3 rounded-[6px] border border-brand/30 bg-brand-subtle/20 p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="font-semibold text-ink">
                                    Komposisi Bobot Penilaian (Administrasi, Teknis &amp; Harga)
                                  </p>
                                  <p className="text-[11px] text-ink-secondary">
                                    Bobot utama ini langsung dikonversi menjadi Matriks Evaluasi Gabungan (Total 100%).
                                  </p>
                                </div>
                                <span
                                  className={`rounded-[4px] px-2.5 py-1 font-mono text-[11px] font-semibold ${
                                    Math.abs(totalCompositionWeight - 100) < 0.001
                                      ? "bg-success-bg text-success"
                                      : "bg-danger-bg text-danger"
                                  }`}
                                >
                                  Total: {totalCompositionWeight}% / 100%
                                </span>
                              </div>
                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div>
                                  <label htmlFor="c-weight-admin" className="field-label">
                                    Bobot Administrasi (%)
                                  </label>
                                  <CleanNumberInput
                                    id="c-weight-admin"
                                    min={0}
                                    max={100}
                                    disabled={!canEditBagianC}
                                    value={weightAdminPct}
                                    onChange={setWeightAdminPct}
                                    className="field-control-sm font-mono font-semibold"
                                  />
                                </div>
                                <div>
                                  <label htmlFor="c-weight-tech" className="field-label">
                                    Bobot Teknis (%)
                                  </label>
                                  <CleanNumberInput
                                    id="c-weight-tech"
                                    min={0}
                                    max={100}
                                    disabled={!canEditBagianC}
                                    value={weightTechPct}
                                    onChange={setWeightTechPct}
                                    className="field-control-sm font-mono font-semibold"
                                  />
                                </div>
                                <div>
                                  <label htmlFor="c-weight-price" className="field-label">
                                    Bobot Harga (%)
                                  </label>
                                  <CleanNumberInput
                                    id="c-weight-price"
                                    min={0}
                                    max={100}
                                    disabled={!canEditBagianC}
                                    value={weightPricePct}
                                    onChange={setWeightPricePct}
                                    className="field-control-sm font-mono font-semibold"
                                  />
                                </div>
                              </div>

                              {/* Tabel Matriks Evaluasi Gabungan Final */}
                              <div className="space-y-1.5 pt-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="font-semibold text-ink">
                                    Matriks Evaluasi Gabungan (Administrasi + Teknis + Harga)
                                  </p>
                                  <span className="font-mono text-[11px] font-semibold text-brand">
                                    Admin {weightAdminPct}% + Teknis {weightTechPct}% + Harga {weightPricePct}% = {totalCompositionWeight}%
                                  </span>
                                </div>
                                <div className="overflow-x-auto rounded-[6px] border border-border bg-panel">
                                  <table className="w-full border-collapse text-left text-xs">
                                    <thead>
                                      <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                        <th className="px-3 py-2">Kategori</th>
                                        <th className="px-3 py-2">Kriteria</th>
                                        <th className="px-3 py-2">Sub-Kriteria</th>
                                        <th className="px-3 py-2 text-right">Bobot Internal</th>
                                        <th className="px-3 py-2 text-right">Bobot Efektif</th>
                                        <th className="px-3 py-2 text-right">Skala</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                      {bagianCCombinedMatrix.map((row) => (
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
                                          <td className="px-3 py-2 font-medium text-ink">
                                            {row.criterionName}
                                          </td>
                                          <td className="px-3 py-2 text-ink-secondary">
                                            {row.subCriterionName ?? "-"}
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
                                    <tfoot>
                                      <tr className="border-t border-border bg-subtle/70 font-semibold text-ink">
                                        <td colSpan={4} className="px-3 py-2 text-right">
                                          Total Bobot Matriks Evaluasi Gabungan
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono text-brand tabular-nums-strict">
                                          {Math.round(
                                            bagianCCombinedMatrix.reduce((s, r) => s + r.effectiveWeight, 0) * 100,
                                          ) / 100}
                                          %
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono text-ink-secondary">
                                          0–100
                                        </td>
                                      </tr>
                                    </tfoot>
                                  </table>
                                </div>
                              </div>
                            </div>

                            {/* Matriks Evaluasi Administrasi (Step 26-27) */}
                            {activePkg.adminFormulation && (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="font-semibold text-ink">
                                    Matriks Evaluasi Administrasi (Konversi Formulasi Admin)
                                  </p>
                                  {canEditBagianC && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setAdminEvalMatrix(
                                          clientBuildMatrix(activePkg.adminFormulation!),
                                        )
                                      }
                                      className="btn-secondary h-7 px-2.5 text-[11px]"
                                    >
                                      Sinkronkan Matriks Admin
                                    </button>
                                  )}
                                </div>
                                <div className="overflow-x-auto rounded-[6px] border border-border">
                                  <table className="w-full border-collapse text-left text-xs">
                                    <thead>
                                      <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                                        <th className="px-3 py-2">Kriteria Admin</th>
                                        <th className="px-3 py-2">Sub-Kriteria</th>
                                        <th className="px-3 py-2 text-right">Bobot Efektif</th>
                                        <th className="px-3 py-2 text-right">Skala</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                      {adminEvalMatrix.map((row) => (
                                        <tr key={row.id}>
                                          <td className="px-3 py-2 font-medium text-ink">
                                            {row.criterionName}
                                          </td>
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

                            {/* Matriks Evaluasi Teknis */}
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-semibold text-ink">
                                  Matriks Evaluasi Teknis (Konversi Formulasi Terkunci)
                                </p>
                                {canEditBagianC && activePkg.formulation && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEvalMatrix(clientBuildMatrix(activePkg.formulation!))
                                    }
                                    className="btn-secondary h-7 px-2.5 text-[11px]"
                                  >
                                    Sinkronkan dari Formulasi
                                  </button>
                                )}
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
                                    {evalMatrix.map((row) => (
                                      <tr key={row.id}>
                                        <td className="px-3 py-2 font-medium text-ink">
                                          {row.criterionName}
                                        </td>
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

                            {/* Nilai Minimum Admin & Teknis Lolos Shortlist (Step 28-29) */}
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <div>
                                <label htmlFor="min-admin-score" className="field-label">
                                  Nilai Min. Admin (Rentang{" "}
                                  {activePkg.adminFormulation?.scaleMin ?? 0} –{" "}
                                  {activePkg.adminFormulation?.scaleMax ?? 100})
                                </label>
                                <input
                                  id="min-admin-score"
                                  type="number"
                                  step="0.1"
                                  disabled={!canEditBagianC}
                                  value={minAdminScore}
                                  onChange={(e) => setMinAdminScore(e.target.value)}
                                  placeholder="Mis. 75"
                                  className="field-control-sm font-mono"
                                />
                              </div>
                              <div>
                                <label htmlFor="min-shortlist" className="field-label">
                                  Nilai Min. Teknis Shortlist (Rentang{" "}
                                  {activePkg.formulation?.scaleMin ?? 0} –{" "}
                                  {activePkg.formulation?.scaleMax ?? 100})
                                </label>
                                <input
                                  id="min-shortlist"
                                  type="number"
                                  step="0.1"
                                  disabled={!canEditBagianC}
                                  value={minShortlistScore}
                                  onChange={(e) => setMinShortlistScore(e.target.value)}
                                  placeholder="Mis. 3.5"
                                  className="field-control-sm font-mono"
                                />
                              </div>
                              {canEditBagianC && (
                                <div>
                                  <label htmlFor="final-notes" className="field-label">
                                    Catatan Finalisasi / Perubahan
                                  </label>
                                  <input
                                    id="final-notes"
                                    type="text"
                                    value={finalChangeNotes}
                                    onChange={(e) => setFinalChangeNotes(e.target.value)}
                                    placeholder="Ringkasan perubahan finalisasi dokumen..."
                                    className="field-control-sm"
                                  />
                                </div>
                              )}
                            </div>

                            {canEditBagianC && (
                              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSubmitFinalization(true)}
                                  className="btn-secondary h-9 px-4 text-xs disabled:opacity-50"
                                >
                                  Simpan Draft
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSubmitFinalization(false)}
                                  className="btn-primary h-9 px-5 text-xs disabled:opacity-50"
                                >
                                  Submit ke Requestor
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* ========================================================= */}
                {/* BAGIAN D, E, F: UNDANG VENDOR, PENAWARAN & SHORTLIST      */}
                {/* ========================================================= */}
                {detailTab === "DEF" && (
                  <div className="space-y-4">
                    {!activePkg.documentsLocked &&
                    getProcurementSection(activePkg.status) !== "D" &&
                    getProcurementSection(activePkg.status) !== "E" &&
                    getProcurementSection(activePkg.status) !== "F" &&
                    getProcurementSection(activePkg.status) !== "DONE" ? (
                      <p className="rounded-[6px] border border-border bg-subtle/50 p-4 text-xs text-ink-secondary">
                        Bagian D–F (Undang Vendor, Aanwijzing, Penerimaan Penawaran &amp; Shortlist) akan terbuka otomatis setelah Dokumen Persiapan (Bagian C) disetujui &amp; dikunci oleh Approver.
                      </p>
                    ) : (
                      <ProcurementPhase2Panel
                        pkg={activePkg}
                        isEproc={isEproc}
                        isRequestor={isSuperAdmin || activePkg.requestorUserId === currentUserId}
                        minBidsDirect={minBidsDirect}
                        minBidsIndirect={minBidsIndirect}
                        onRefresh={loadData}
                        onNotice={(n) => setNotice(n)}
                      />
                    )}
                  </div>
                )}

                {/* ========================================================= */}
                {/* RIWAYAT & VERSI                                           */}
                {/* ========================================================= */}
                {detailTab === "HISTORY" && (
                  <div className="space-y-4 text-xs">
                    {activePkg.docVersions.length > 0 && (
                      <div>
                        <p className="mb-1.5 font-semibold text-ink">
                          Riwayat Versi Dokumen ({activePkg.docVersions.length})
                        </p>
                        <ul className="divide-y divide-border rounded-[6px] border border-border">
                          {activePkg.docVersions.map((ver) => (
                            <li key={ver.id} className="px-3.5 py-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono font-semibold text-brand">
                                  {ver.stage} v{ver.versionNo} · {ver.submittedByName}
                                </span>
                                <span className="text-[11px] text-ink-muted">
                                  {formatDateTimeID(ver.submittedAt)}
                                </span>
                              </div>
                              <p className="mt-0.5 text-ink-secondary">{ver.changeNotes}</p>
                              {ver.outcome !== "PENDING" && (
                                <p
                                  className={`mt-0.5 text-[11px] ${
                                    ver.outcome === "APPROVED" ? "text-success" : "text-danger"
                                  }`}
                                >
                                  {ver.outcome} oleh {ver.outcomeByName ?? "-"}
                                  {ver.outcomeNotes ? `: ${ver.outcomeNotes}` : ""}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div>
                      <p className="mb-1.5 font-semibold text-ink">Log Aktivitas Paket</p>
                      <ul className="divide-y divide-border rounded-[6px] border border-border">
                        {activePkg.history.map((h) => (
                          <li key={h.id} className="px-3.5 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-ink">
                                {h.actorName} ·{" "}
                                <span className="font-mono text-[11px] text-brand">{h.action}</span>
                              </span>
                              <span className="font-mono text-[11px] text-ink-muted">
                                {formatDateTimeID(h.at)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-ink-secondary">{h.notes}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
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
