"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CaretDown,
  CaretRight,
  CheckCircle,
  FileText,
  LockSimple,
  MagnifyingGlass,
  Paperclip,
  Plus,
  Stamp,
  Trash,
  UserCheck,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { BudgetUtilizationMeter } from "@/components/ui/procurement-visuals";
import { formatDateTimeID, formatIDR } from "@/lib/format";

interface ApprovedPrRow {
  id: string;
  prNumber: string | null;
  title: string;
  budgetType: string;
  estimatedAmount: number;
  budgetHoldAmount: number;
  procurementMethod: string | null;
  costCenterLabel: string;
  orgUnitLabel: string;
  approvedAt: string | null;
  createdByName: string;
  hpsId: string | null;
  hpsNumber: string | null;
  hpsStatus: string;
  assignedQsName: string | null;
  hpsDueDate: string | null;
  totalHpsAmount: number | null;
  isPermanentlyLocked: boolean;
}

interface HpsItemRow {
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

interface PrReferenceItemRow {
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
  isCatalogActive: boolean | null;
}

interface HpsDocumentRow {
  id: string;
  prId: string;
  prNumber: string;
  prTitle: string;
  prCreatedByName: string;
  prDivisionName: string;
  prDeliveryLocation: string;
  prEstimatedAmount: number;
  prBudgetHoldAmount: number;
  prBudgetType: string;
  prProcurementMethod: string | null;
  prSpecification: string;
  prUserRequirement: {
    itemSource: "CATALOG" | "NON_CATALOG" | null;
    itemName: string;
    specification: string;
    volumeDescription: string;
    neededDate: string;
    needStartDate: string;
    needEndDate: string;
    businessJustification: string;
  };
  prItems: PrReferenceItemRow[];
  prAttachments: { id: string; docType: string; originalName: string }[];
  costCenterLabel: string;
  orgUnitLabel: string;
  hpsNumber: string | null;
  assignedQsUserId: string;
  assignedQsName: string;
  assignedByEprocName: string;
  dueDate: string;
  assignmentNotes: string;
  sourceTemplateId: string | null;
  currentVersion: number;
  totalHpsAmount: number;
  status: "ASSIGNED" | "DRAFT" | "WAIT_APPROVAL" | "REVISION" | "APPROVED_LOCKED";
  items: HpsItemRow[];
  approvalSteps: {
    id: string;
    levelOrder: number;
    requiredJobLevel: string;
    decision: string;
    decidedByName: string | null;
    notes: string | null;
    decidedAt: string | null;
  }[];
  lastRejectNotes: string | null;
  lastRejectedByName: string | null;
  stampApproverName: string | null;
  stampApprovedAt: string | null;
  isPermanentlyLocked: boolean;
}

interface HpsTemplateRow {
  id: string;
  sourceHpsId: string;
  sourceHpsNumber: string;
  templateName: string;
  hasInactiveItems?: boolean;
  items: {
    catalogItemId: string;
    itemCode: string;
    itemName: string;
    uom: string;
    defaultQuantity: number;
    isCatalogActive?: boolean;
  }[];
  createdAt: string;
}

interface QsUserOption {
  id: string;
  username: string;
  fullName: string;
  email: string;
}

interface ActiveCatalogOption {
  id: string;
  itemCode: string;
  name: string;
  itemKind: string;
  category: string;
  uom: string;
  currentPriceVersion: number;
  materialCost: number;
  serviceCost: number;
  marginCost: number;
  taxCost: number;
  unitPrice: number;
  analysisFileId: string;
  analysisFileName: string;
}

const HPS_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  UNASSIGNED: { label: "Belum Ditugaskan", cls: "bg-subtle text-ink-secondary" },
  ASSIGNED: { label: "Ditugaskan ke QS", cls: "bg-brand-subtle text-brand" },
  DRAFT: { label: "Draft HPS", cls: "bg-subtle text-ink-secondary" },
  WAIT_APPROVAL: { label: "Menunggu Approval", cls: "bg-warning-bg text-warning" },
  REVISION: { label: "Revisi (Reset Level 1)", cls: "bg-danger-bg text-danger" },
  APPROVED_LOCKED: { label: "Disetujui - Terkunci", cls: "bg-success-bg text-success" },
};

const PROCUREMENT_METHOD_LABEL: Record<string, string> = {
  OPEN: "Pengadaan Terbuka",
  CLOSED: "Pengadaan Tertutup",
  DIRECT_APPOINTMENT: "Penunjukan Langsung",
  RFQ: "RFQ",
  E_BIDDING: "E-Bidding",
  REVERSE_AUCTION: "Reverse Auction",
};

const ATTACHMENT_DOC_TYPE_LABEL: Record<string, string> = {
  KAK_DRAFT: "KAK / Spesifikasi",
  JUSTIFICATION: "Justifikasi",
  SUPPORTING: "Lampiran Pendukung",
};

export function HpsConsole() {
  const [tab, setTab] = useState<"pengadaan" | "templates">("pengadaan");
  const [approvedPrs, setApprovedPrs] = useState<ApprovedPrRow[]>([]);
  const [hpsDocs, setHpsDocs] = useState<HpsDocumentRow[]>([]);
  const [templates, setTemplates] = useState<HpsTemplateRow[]>([]);
  const [qsUsers, setQsUsers] = useState<QsUserOption[]>([]);
  const [activeCatalog, setActiveCatalog] = useState<ActiveCatalogOption[]>([]);
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const isSuperAdmin = userRoles.includes("SUPER_ADMIN");

  const handleAdminDeleteHps = async (
    entityType: "HPS_DOCUMENT" | "HPS_TEMPLATE",
    id: string,
    label: string,
  ) => {
    if (!window.confirm(`Hapus ${label}?`)) return;
    setNotice(null);
    const res = await fetch("/api/admin/records", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityType, id }),
    });
    const j = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !j.ok) {
      setNotice({ type: "err", text: j.error ?? "Gagal menghapus data HPS." });
      return;
    }
    if (entityType === "HPS_DOCUMENT") setActiveHpsId(null);
    setNotice({ type: "ok", text: j.message ?? "Data HPS berhasil dihapus." });
    await loadData();
  };

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err" | "warn"; text: string } | null>(null);

  // Modal Penugasan QS (Tim E-Proc)
  const [assignPr, setAssignPr] = useState<ApprovedPrRow | null>(null);
  const [qsUserId, setQsUserId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [assignNotes, setAssignNotes] = useState("");
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);

  // Workspace HPS (SCR-24)
  const workspaceRef = useRef<HTMLElement>(null);
  const [activeHpsId, setActiveHpsId] = useState<string | null>(null);
  const [showUrPrRef, setShowUrPrRef] = useState(true);
  const [startMode, setStartMode] = useState<"blank" | "template" | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [draftItems, setDraftItems] = useState<HpsItemRow[]>([]);
  const [sourceTemplateId, setSourceTemplateId] = useState<string | null>(null);
  const [hpsRowErrors, setHpsRowErrors] = useState<
    { index: number; itemCode: string; message: string }[]
  >([]);
  const [savingHps, setSavingHps] = useState(false);

  // Modal Active Catalog Picker (Strict Catalog-Only)
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");

  const canAssignQs = userRoles.includes("EPROC_TEAM") || userRoles.includes("SUPER_ADMIN");
  const canEditHps = userRoles.includes("HPS_QS") || userRoles.includes("SUPER_ADMIN");
  const isQsOnly =
    userRoles.includes("HPS_QS") &&
    !userRoles.includes("SUPER_ADMIN") &&
    !userRoles.includes("EPROC_TEAM") &&
    !userRoles.includes("APPROVER") &&
    !userRoles.includes("REQUESTOR");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/hps", { cache: "no-store" });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        approvedPrs?: ApprovedPrRow[];
        hpsDocuments?: HpsDocumentRow[];
        hpsTemplates?: HpsTemplateRow[];
        qsUsers?: QsUserOption[];
        activeCatalogItems?: ActiveCatalogOption[];
        userRoles?: string[];
      };
      if (!res.ok || !json.ok) {
        setError(json.error ?? "Gagal memuat data Repository HPS.");
        return;
      }
      setApprovedPrs(json.approvedPrs ?? []);
      setHpsDocs(json.hpsDocuments ?? []);
      setTemplates(json.hpsTemplates ?? []);
      setQsUsers(json.qsUsers ?? []);
      setActiveCatalog(json.activeCatalogItems ?? []);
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
        setAssignPr(null);
        setShowCatalogModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openWorkspace = (hpsId: string) => {
    const doc = hpsDocs.find((d) => d.id === hpsId);
    if (!doc) return;
    setActiveHpsId(doc.id);
    setDraftItems(doc.items);
    setSourceTemplateId(doc.sourceTemplateId);
    setSelectedTemplateId(doc.sourceTemplateId ?? templates[0]?.id ?? "");
    // FSD Steps 11-12: bila baru ditugaskan / draft masih kosong, tampilkan referensi UR & PR terbuka penuh + pilihan cara memulai
    if (
      canEditHps &&
      !doc.isPermanentlyLocked &&
      doc.status !== "WAIT_APPROVAL" &&
      doc.items.length === 0
    ) {
      setStartMode(null);
      setShowUrPrRef(true);
    } else {
      setStartMode(doc.sourceTemplateId ? "template" : "blank");
      setShowUrPrRef(true);
    }
    setHpsRowErrors([]);
    setNotice(null);
    window.setTimeout(() => {
      workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  };

  const activeHps = hpsDocs.find((d) => d.id === activeHpsId) ?? null;

  const handleAssignQs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignPr) return;
    setNotice(null);
    setAssignError(null);
    setAssigning(true);
    try {
      const res = await fetch("/api/hps/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prId: assignPr.id,
          assignedQsUserId: qsUserId,
          dueDate,
          assignmentNotes: assignNotes,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setAssignError(json.error ?? "Gagal menugaskan Penyusun HPS.");
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Penugasan QS tersimpan." });
      setAssignPr(null);
      setAssignNotes("");
      setAssignError(null);
      await loadData();
    } finally {
      setAssigning(false);
    }
  };

  const applyTemplateToWorkspace = async (templateId: string) => {
    if (!templateId) return;
    setNotice(null);
    const res = await fetch(`/api/hps/templates/${templateId}/apply`, { cache: "no-store" });
    const json = (await res.json()) as {
      ok: boolean;
      error?: string;
      items?: HpsItemRow[];
      inactiveCount?: number;
      template?: { templateName: string };
    };
    if (!res.ok || !json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal memuat Template HPS." });
      return;
    }
    setDraftItems(json.items ?? []);
    setSourceTemplateId(templateId);
    setStartMode("template");
    setShowUrPrRef(false);
    setNotice({
      type: (json.inactiveCount ?? 0) > 0 ? "warn" : "ok",
      text:
        (json.inactiveCount ?? 0) > 0
          ? `Template dimuat dengan harga Katalog terbaru. Terdapat ${json.inactiveCount} item NONAKTIF (ditandai merah) yang harus dihapus sebelum Submit.`
          : `Template "${json.template?.templateName ?? ""}" dimuat dengan harga terbaru dari Repository Katalog.`,
    });
  };

  const addCatalogItemToHps = (cat: ActiveCatalogOption) => {
    setDraftItems((prev) => {
      const existsIdx = prev.findIndex((p) => p.catalogItemId === cat.id);
      if (existsIdx >= 0) {
        return prev.map((row, idx) =>
          idx === existsIdx
            ? {
                ...row,
                quantity: row.quantity + 1,
                subtotalAmount: Math.round((row.quantity + 1) * row.snapshotUnitPrice),
              }
            : row,
        );
      }
      return [
        ...prev,
        {
          id: `hps-it-${Date.now()}-${Math.random()}`,
          catalogItemId: cat.id,
          catalogItemCode: cat.itemCode,
          catalogItemName: cat.name,
          uom: cat.uom,
          catalogPriceVersion: cat.currentPriceVersion,
          quantity: 1,
          snapshotMaterialCost: cat.materialCost,
          snapshotServiceCost: cat.serviceCost,
          snapshotMarginCost: cat.marginCost,
          snapshotTaxCost: cat.taxCost,
          snapshotUnitPrice: cat.unitPrice,
          subtotalAmount: cat.unitPrice,
          snapshotAnalysisFileId: cat.analysisFileId,
          snapshotAnalysisFileName: cat.analysisFileName,
          flaggedInactive: false,
        },
      ];
    });
    setShowCatalogModal(false);
  };

  const updateItemQty = (idx: number, qty: number) => {
    const safeQty = Math.max(0, Number.isFinite(qty) ? qty : 0);
    setHpsRowErrors((prev) => prev.filter((e) => e.index !== idx));
    setDraftItems((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              quantity: safeQty,
              subtotalAmount: Math.round(safeQty * row.snapshotUnitPrice),
            }
          : row,
      ),
    );
  };

  const saveOrSubmitHps = async (mode: "draft" | "submit") => {
    if (!activeHps) return;
    setNotice(null);
    setHpsRowErrors([]);
    setSavingHps(true);
    try {
      const res = await fetch(`/api/hps/${activeHps.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          sourceTemplateId,
          items: draftItems.map((it) => ({
            catalogItemId: it.catalogItemId,
            quantity: it.quantity,
          })),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        rowErrors?: { index: number; itemCode: string; message: string }[];
        draftSaved?: boolean;
        warning?: string | null;
        message?: string;
        hps?: HpsDocumentRow;
      };
      if (!res.ok || !json.ok) {
        setHpsRowErrors(json.rowErrors ?? []);
        setNotice({ type: "err", text: json.error ?? "Gagal memproses HPS." });
        if (json.draftSaved) {
          await loadData();
        }
        return;
      }
      setNotice({
        type: json.warning ? "warn" : "ok",
        text: json.warning ?? json.message ?? "HPS berhasil disimpan.",
      });
      await loadData();
      if (mode === "submit") {
        setActiveHpsId(null);
      }
    } finally {
      setSavingHps(false);
    }
  };

  const totalDraftHps = draftItems.reduce((sum, it) => sum + it.subtotalAmount, 0);
  const hasInactiveInDraft = draftItems.some((it) => it.flaggedInactive);
  const exceedsPrEstimate = activeHps ? totalDraftHps > activeHps.prEstimatedAmount : false;

  const filteredCatalog = activeCatalog.filter((c) => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.itemCode.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q)
    );
  });

  if (loading) return <p className="text-sm text-ink-secondary">Memuat Repository HPS...</p>;
  if (error) {
    return (
      <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-5 text-sm text-danger">
        {error}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Repository HPS</h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Penugasan Penyusun HPS (QS), penyusunan HPS 100% dari Repository Katalog Aktif, Hard Block Budget Hold, penguncian permanen dengan Stamp Sistem, dan Template HPS tanpa harga.
        </p>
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

      {/* Tabs SCR-23 */}
      <div role="tablist" aria-label="Tab Repository HPS" className="tab-strip">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "pengadaan"}
          onClick={() => setTab("pengadaan")}
          className="tab-btn"
        >
          {isQsOnly
            ? `Daftar Tugas Penyusunan HPS (${approvedPrs.length})`
            : `Daftar Pengadaan / PR Disetujui (${approvedPrs.length})`}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "templates"}
          onClick={() => setTab("templates")}
          className="tab-btn"
        >
          Template HPS ({templates.length})
        </button>
      </div>

      {tab === "pengadaan" ? (
        <section className="surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                  <th className="px-4 py-2.5">No. PR &amp; HPS</th>
                  <th className="px-4 py-2.5">Nama Paket &amp; Cost Center</th>
                  <th className="px-4 py-2.5">Tipe</th>
                  <th className="px-4 py-2.5 text-right">Estimasi PR / Budget Hold</th>
                  <th className="px-4 py-2.5">Penyusun (QS) &amp; Batas</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {approvedPrs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-ink-secondary">
                      Belum ada PR berstatus Disetujui (APPROVED). Selesaikan alur persetujuan PR terlebih dahulu.
                    </td>
                  </tr>
                ) : (
                  approvedPrs.map((pr) => {
                    const badge = HPS_STATUS_BADGE[pr.hpsStatus] ?? HPS_STATUS_BADGE.UNASSIGNED;
                    return (
                      <tr
                        key={pr.id}
                        className={activeHpsId === pr.hpsId ? "bg-brand-subtle/60" : "hover:bg-subtle/60"}
                      >
                        <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                          <div className="font-semibold text-brand">{pr.prNumber}</div>
                          {pr.hpsNumber && (
                            <div className="text-[11px] font-semibold text-success">{pr.hpsNumber}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{pr.title}</p>
                          <p className="font-mono text-[11px] text-ink-muted">
                            {pr.costCenterLabel}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex rounded-[4px] bg-brand-subtle px-2 py-0.5 font-mono text-xs font-semibold text-brand">
                            {pr.budgetType === "CAPEX" ? "CapEx" : "OpEx"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums-strict whitespace-nowrap">
                          <div className="font-semibold text-ink">PR: {formatIDR(pr.estimatedAmount)}</div>
                          <div className="text-[11px] text-ink-muted">
                            Hold: {formatIDR(pr.budgetHoldAmount)}
                          </div>
                          {pr.totalHpsAmount !== null && pr.totalHpsAmount > 0 && (
                            <div className="text-[11px] font-semibold text-brand">
                              HPS: {formatIDR(pr.totalHpsAmount)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-ink-secondary">
                          <div>{pr.assignedQsName ?? "-"}</div>
                          {pr.hpsDueDate && (
                            <div className="font-mono text-[11px]">Batas: {pr.hpsDueDate}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-flex rounded-[4px] px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {!pr.hpsId ? (
                            canAssignQs ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setAssignPr(pr);
                                  setQsUserId(qsUsers[0]?.id ?? "");
                                  const nextWeek = new Date(Date.now() + 7 * 86400000)
                                    .toISOString()
                                    .slice(0, 10);
                                  setDueDate(nextWeek);
                                  setAssignNotes("");
                                  setAssignError(null);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                              >
                                <UserCheck size={14} aria-hidden="true" />
                                Tugaskan Penyusun HPS
                              </button>
                            ) : (
                              <span className="text-xs text-ink-muted">Menunggu Tim E-Proc</span>
                            )
                          ) : (
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => openWorkspace(pr.hpsId!)}
                                className="text-xs font-semibold text-brand hover:underline"
                              >
                                {pr.isPermanentlyLocked
                                  ? "Lihat HPS Terkunci"
                                  : isQsOnly
                                    ? pr.hpsStatus === "REVISION"
                                      ? "Revisi HPS"
                                      : "Susun HPS"
                                    : "Buka Workspace HPS"}
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleAdminDeleteHps(
                                      "HPS_DOCUMENT",
                                      pr.hpsId!,
                                      `Dokumen HPS ${pr.hpsNumber ?? pr.prNumber}`,
                                    )
                                  }
                                  className="text-xs font-semibold text-danger hover:underline"
                                >
                                  Hapus
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="rounded-[6px] border border-border bg-panel">
          <div className="border-b border-border px-5 py-3 text-xs text-ink-secondary">
            Template HPS dibentuk otomatis saat dokumen HPS dikunci permanen dan hanya menyimpan daftar item katalog beserta kuantitas default (tanpa menyalin harga).
          </div>
          {templates.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-ink-secondary">
              Belum ada Template HPS tersimpan. Template akan muncul otomatis setelah ada HPS yang disetujui final dan dikunci.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {templates.map((tpl) => (
                <li key={tpl.id} className="space-y-2 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-xs font-semibold text-brand">
                          Sumber: {tpl.sourceHpsNumber}
                        </p>
                        {tpl.hasInactiveItems && (
                          <span className="inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-[10px] font-semibold text-danger">
                            Memuat Item Katalog Nonaktif
                          </span>
                        )}
                      </div>
                      <h2 className="text-sm font-semibold text-ink">{tpl.templateName}</h2>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-ink-muted">
                        {formatDateTimeID(tpl.createdAt)}
                      </span>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleAdminDeleteHps(
                              "HPS_TEMPLATE",
                              tpl.id,
                              `Template HPS "${tpl.templateName}"`,
                            )
                          }
                          className="text-xs font-semibold text-danger hover:underline"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                          <th className="px-3 py-1.5">Kode Katalog</th>
                          <th className="px-3 py-1.5">Nama Item</th>
                          <th className="px-3 py-1.5 text-right">Kuantitas Default</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {tpl.items.map((it, idx) => (
                          <tr
                            key={idx}
                            className={it.isCatalogActive === false ? "bg-danger-bg/50" : undefined}
                          >
                            <td className="px-3 py-1.5 font-mono text-brand">{it.itemCode}</td>
                            <td className="px-3 py-1.5 text-ink">
                              <span>{it.itemName}</span>
                              {it.isCatalogActive === false && (
                                <span className="ml-2 inline-flex rounded-[4px] bg-danger px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                  Nonaktif
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums-strict">
                              {it.defaultQuantity} {it.uom}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Workspace Penyusunan / Read-Only HPS (SCR-24) */}
      {activeHps && (
        <section ref={workspaceRef} className="space-y-5 rounded-[6px] border border-border bg-panel p-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-mono text-xs text-brand">
                  {activeHps.prNumber} / Versi v{activeHps.currentVersion} / QS: {activeHps.assignedQsName}
                </p>
                <span
                  className={`inline-flex rounded-[4px] px-2 py-0.5 text-[11px] font-semibold ${
                    activeHps.status === "ASSIGNED"
                      ? HPS_STATUS_BADGE.DRAFT.cls
                      : (HPS_STATUS_BADGE[activeHps.status]?.cls ?? "bg-subtle text-ink-secondary")
                  }`}
                >
                  {activeHps.status === "ASSIGNED"
                    ? "Draft"
                    : (HPS_STATUS_BADGE[activeHps.status]?.label ?? activeHps.status)}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-semibold text-ink">{activeHps.prTitle}</h2>
              <p className="text-xs text-ink-secondary">
                {activeHps.costCenterLabel} | Batas waktu: <span className="font-mono">{activeHps.dueDate}</span>
                {activeHps.assignmentNotes ? ` | Catatan: ${activeHps.assignmentNotes}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {activeHps.isPermanentlyLocked && activeHps.hpsNumber && (
                <div className="approval-stamp px-3 py-2 text-right font-mono text-[11px] leading-tight">
                  <div className="flex items-center justify-end gap-1 font-semibold">
                    <Stamp size={14} weight="bold" aria-hidden="true" />
                    {activeHps.hpsNumber}
                  </div>
                  <div>APPROVER: {activeHps.stampApproverName}</div>
                  <div>{activeHps.stampApprovedAt}</div>
                </div>
              )}
              <button
                type="button"
                onClick={() => setActiveHpsId(null)}
                className="text-xs font-medium text-ink-secondary hover:text-ink"
              >
                Tutup Workspace
              </button>
            </div>
          </div>

          {/* Header PR Read-Only (FSD Step 11) */}
          <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-border bg-subtle/60 p-3.5 text-xs sm:grid-cols-5">
            <div>
              <p className="text-[11px] font-semibold text-ink-muted">No. PR</p>
              <p className="mt-0.5 font-mono font-semibold text-brand">{activeHps.prNumber}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11px] font-semibold text-ink-muted">Cost Center &amp; Tipe</p>
              <p className="mt-0.5 font-medium text-ink">
                {activeHps.costCenterLabel}{" "}
                <span className="ml-1 rounded-[4px] bg-brand-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand">
                  {activeHps.prBudgetType === "CAPEX" ? "CapEx" : "OpEx"}
                </span>
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-ink-muted">Estimasi PR</p>
              <p className="mt-0.5 font-mono font-semibold text-ink tabular-nums-strict">
                {formatIDR(activeHps.prEstimatedAmount)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-ink-muted">Budget Hold</p>
              <p className="mt-0.5 font-mono font-semibold text-success tabular-nums-strict">
                {formatIDR(activeHps.prBudgetHoldAmount)}
              </p>
            </div>
          </div>

          {activeHps.isPermanentlyLocked && (
            <div className="flex items-center gap-2 rounded-[4px] border border-success/40 bg-success-bg px-3.5 py-2.5 text-xs font-semibold text-success">
              <LockSimple size={16} weight="fill" aria-hidden="true" />
              Dokumen HPS berstatus Disetujui - Terkunci (permanen read-only) dan otomatis tersimpan sebagai Template HPS tanpa harga.
            </div>
          )}

          {activeHps.status === "REVISION" && activeHps.lastRejectNotes && (
            <div className="rounded-[4px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
              Ditolak oleh {activeHps.lastRejectedByName}: {activeHps.lastRejectNotes}. Saat Anda submit ulang, approval dimulai kembali dari Level 1.
            </div>
          )}

          {/* Panel Referensi Dokumen UR & PR (Read-Only) */}
          {(() => {
            const isChoosingStart =
              canEditHps &&
              !activeHps.isPermanentlyLocked &&
              activeHps.status !== "WAIT_APPROVAL" &&
              startMode === null;
            const refExpanded = isChoosingStart ? true : showUrPrRef;
            const prItems = activeHps.prItems ?? [];
            const prItemTotal = prItems.reduce((sum, it) => sum + (it.subtotal ?? 0), 0);
            const neededDateDisplay =
              activeHps.prUserRequirement?.needStartDate ||
              activeHps.prUserRequirement?.neededDate ||
              "-";
            const expectedEndDateDisplay =
              activeHps.prUserRequirement?.needEndDate || "-";
            const methodLabel = activeHps.prProcurementMethod
              ? (PROCUREMENT_METHOD_LABEL[activeHps.prProcurementMethod] ??
                  activeHps.prProcurementMethod)
              : "-";

            return (
              <div className="overflow-hidden rounded-[8px] border border-border bg-panel">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-subtle/70 px-4 py-3">
                  <div className="flex items-center gap-2">
                    {!isChoosingStart && (
                      <button
                        type="button"
                        onClick={() => setShowUrPrRef((v) => !v)}
                        aria-expanded={refExpanded}
                        aria-label="Toggle Referensi Dokumen UR & PR"
                        className="rounded-[4px] p-0.5 text-ink-secondary hover:bg-subtle hover:text-ink"
                      >
                        {refExpanded ? (
                          <CaretDown size={15} weight="bold" />
                        ) : (
                          <CaretRight size={15} weight="bold" />
                        )}
                      </button>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-ink">
                          Referensi Dokumen UR &amp; PR (Read-Only)
                        </h3>
                        <span className="rounded-[4px] bg-brand-subtle px-2 py-0.5 font-mono text-[10px] font-semibold text-brand">
                          {prItems.length > 0 ? `${prItems.length} item kebutuhan` : "1 item kebutuhan"}
                        </span>
                      </div>
                      {!refExpanded && (
                        <p className="mt-0.5 text-[11px] text-ink-secondary">
                          Pemohon: {activeHps.prCreatedByName} | Dibutuhkan: {neededDateDisplay}
                          {activeHps.prDeliveryLocation
                            ? ` | Lokasi: ${activeHps.prDeliveryLocation}`
                            : ""}
                        </p>
                      )}
                    </div>
                  </div>

                  {!isChoosingStart && (
                    <button
                      type="button"
                      onClick={() => setShowUrPrRef((v) => !v)}
                      className="text-xs font-semibold text-brand hover:underline"
                    >
                      {refExpanded ? "Sembunyikan Detail UR & PR" : "Tampilkan Detail UR & PR"}
                    </button>
                  )}
                </div>

                {refExpanded && (
                  <div className="space-y-4 p-4 text-xs">
                    {/* A. Informasi PR & Pengiriman */}
                    <div className="grid grid-cols-1 gap-3 rounded-[6px] border border-border bg-subtle/40 p-3 sm:grid-cols-2 lg:grid-cols-5">
                      <div>
                        <p className="text-[11px] font-semibold text-ink-muted">Pemohon (Requestor)</p>
                        <p className="mt-0.5 font-medium text-ink">{activeHps.prCreatedByName || "-"}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold text-ink-muted">Metode Pengadaan</p>
                        <p className="mt-0.5 font-medium text-ink">{methodLabel}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold text-ink-muted">
                          Ekspektasi Pengadaan Dimulai
                        </p>
                        <p className="mt-0.5 font-mono font-medium text-ink">{neededDateDisplay}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold text-ink-muted">
                          Ekspektasi Pemenang Selesai
                        </p>
                        <p className="mt-0.5 font-mono font-medium text-ink">
                          {expectedEndDateDisplay}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold text-ink-muted">
                          Lokasi Pengiriman / Pelaksanaan
                        </p>
                        <p className="mt-0.5 font-medium text-ink">
                          {activeHps.prDeliveryLocation || "-"}
                        </p>
                      </div>
                    </div>

                    {/* B. User Requirement (UR) & Lampiran */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      <div className="rounded-[6px] border border-border bg-subtle/30 p-3 md:col-span-2">
                        <p className="text-[11px] font-semibold text-ink-muted">
                          Latar Belakang / Justifikasi Bisnis (UR)
                        </p>
                        <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink">
                          {activeHps.prUserRequirement?.businessJustification || "-"}
                        </p>
                      </div>

                      <div className="rounded-[6px] border border-border bg-subtle/30 p-3">
                        <p className="text-[11px] font-semibold text-ink-muted">
                          Lampiran Pendukung UR &amp; PR ({activeHps.prAttachments.length})
                        </p>
                        {activeHps.prAttachments.length === 0 ? (
                          <p className="mt-1.5 text-[11px] text-ink-secondary">
                            Tidak ada lampiran pendukung.
                          </p>
                        ) : (
                          <ul className="mt-1.5 space-y-1.5">
                            {activeHps.prAttachments.map((att) => (
                              <li key={att.id} className="flex items-start gap-1.5">
                                <Paperclip
                                  size={13}
                                  className="mt-0.5 shrink-0 text-brand"
                                  aria-hidden="true"
                                />
                                <div className="min-w-0">
                                  <a
                                    href={`/api/files/${att.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block truncate font-medium text-brand hover:underline"
                                    title={att.originalName}
                                  >
                                    {att.originalName}
                                  </a>
                                  <span className="text-[10px] text-ink-muted">
                                    {ATTACHMENT_DOC_TYPE_LABEL[att.docType] ?? att.docType}
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>

                    {/* C. Daftar Item Kebutuhan (UR & PR) */}
                    <div>
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">
                        Daftar Item Kebutuhan dari UR &amp; PR
                      </p>
                      <div className="overflow-x-auto rounded-[6px] border border-border">
                        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                              <th className="w-9 px-3 py-2 text-center">#</th>
                              <th className="w-28 px-3 py-2">Sumber</th>
                              <th className="px-3 py-2">Nama Barang / Jasa &amp; Spesifikasi</th>
                              <th className="w-28 px-3 py-2 text-right">Qty &amp; Satuan</th>
                              <th className="w-36 px-3 py-2 text-right">Est. Harga Satuan (PR)</th>
                              <th className="w-36 px-3 py-2 text-right">Subtotal (PR)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {prItems.length > 0 ? (
                              prItems.map((item, idx) => (
                                <tr key={item.id} className="hover:bg-subtle/40">
                                  <td className="px-3 py-2 text-center font-mono text-ink-muted">
                                    {idx + 1}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span
                                      className={
                                        item.source === "CATALOG"
                                          ? "inline-flex rounded-[4px] bg-brand-subtle px-2 py-0.5 text-[10px] font-semibold text-brand"
                                          : "inline-flex rounded-[4px] bg-subtle px-2 py-0.5 text-[10px] font-semibold text-ink-secondary"
                                      }
                                    >
                                      {item.source === "CATALOG" ? "Katalog" : "Non-Katalog"}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-semibold text-ink">{item.itemName}</span>
                                      {item.source === "CATALOG" && item.itemCode && (
                                        <span className="font-mono text-[10px] font-semibold text-brand">
                                          ({item.itemCode})
                                        </span>
                                      )}
                                      {item.source === "CATALOG" && item.isCatalogActive === true && (
                                        <span className="rounded-[4px] bg-success-bg px-1.5 py-0.5 text-[10px] font-semibold text-success">
                                          Katalog Aktif
                                        </span>
                                      )}
                                      {item.source === "CATALOG" && item.isCatalogActive === false && (
                                        <span className="rounded-[4px] bg-danger-bg px-1.5 py-0.5 text-[10px] font-semibold text-danger">
                                          Katalog Nonaktif
                                        </span>
                                      )}
                                    </div>
                                    {item.specificationNote && (
                                      <p className="mt-0.5 whitespace-pre-wrap text-[11px] text-ink-secondary">
                                        {item.specificationNote}
                                      </p>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums-strict whitespace-nowrap text-ink">
                                    {item.quantity} {item.uom}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums-strict whitespace-nowrap text-ink-secondary">
                                    {item.unitPrice > 0 ? formatIDR(item.unitPrice) : "-"}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap text-ink">
                                    {item.subtotal > 0 ? formatIDR(item.subtotal) : "-"}
                                  </td>
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <td className="px-3 py-2 text-center font-mono text-ink-muted">1</td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  <span className="inline-flex rounded-[4px] bg-subtle px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
                                    {activeHps.prUserRequirement?.itemSource === "CATALOG"
                                      ? "Katalog"
                                      : "Non-Katalog"}
                                  </span>
                                </td>
                                <td className="px-3 py-2">
                                  <p className="font-semibold text-ink">
                                    {activeHps.prUserRequirement?.itemName || activeHps.prTitle}
                                  </p>
                                  <p className="mt-0.5 whitespace-pre-wrap text-[11px] text-ink-secondary">
                                    {activeHps.prUserRequirement?.specification ||
                                      activeHps.prSpecification ||
                                      "-"}
                                  </p>
                                </td>
                                <td className="px-3 py-2 text-right font-mono whitespace-nowrap text-ink">
                                  {activeHps.prUserRequirement?.volumeDescription || "-"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono text-ink-secondary">-</td>
                                <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums-strict whitespace-nowrap text-ink">
                                  {formatIDR(activeHps.prEstimatedAmount)}
                                </td>
                              </tr>
                            )}
                          </tbody>
                          <tfoot>
                            <tr className="border-t border-border bg-subtle/60 font-semibold">
                              <td colSpan={5} className="px-3 py-2 text-right text-ink-secondary">
                                Total Estimasi Nilai PR
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums-strict text-brand whitespace-nowrap">
                                {formatIDR(prItemTotal > 0 ? prItemTotal : activeHps.prEstimatedAmount)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* FSD Steps 11-13: Pilihan Cara Memulai (HPS Kosong vs Template HPS) */}
          {canEditHps &&
          !activeHps.isPermanentlyLocked &&
          activeHps.status !== "WAIT_APPROVAL" &&
          startMode === null ? (
            <div className="space-y-4 rounded-[8px] border border-brand/30 bg-subtle/40 p-5">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  Pilih Cara Memulai Penyusunan HPS
                </h3>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Tentukan apakah Anda ingin menyusun dari tabel HPS kosong atau menyalin item &amp; kuantitas dari Template HPS (hasil HPS terkunci sebelumnya).
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col justify-between rounded-[8px] border border-border bg-panel p-4">
                  <div>
                    <p className="font-mono text-[11px] font-semibold text-brand">OPSI 1</p>
                    <h4 className="mt-1 text-sm font-semibold text-ink">HPS Kosong</h4>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      Menampilkan tabel item kosong. Anda dapat mencari dan memilih item satu per satu dari Repository Katalog Aktif, lalu mengisi kuantitas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftItems([]);
                      setSourceTemplateId(null);
                      setHpsRowErrors([]);
                      setStartMode("blank");
                      setShowUrPrRef(false);
                    }}
                    className="btn-primary mt-4 h-9 w-full px-3 text-xs"
                  >
                    Mulai dari HPS Kosong
                  </button>
                </div>

                <div className="flex flex-col justify-between rounded-[8px] border border-border bg-panel p-4">
                  <div>
                    <p className="font-mono text-[11px] font-semibold text-brand">OPSI 2</p>
                    <h4 className="mt-1 text-sm font-semibold text-ink">
                      Gunakan Template HPS ({templates.length} tersedia)
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      Menyalin item dan kuantitas dari HPS terkunci sebelumnya. Harga ditarik ulang otomatis dari Katalog terkini; item katalog nonaktif ditandai merah agar dihapus sebelum submit.
                    </p>
                    {templates.length > 0 ? (
                      <select
                        aria-label="Pilih Template HPS"
                        value={selectedTemplateId || templates[0]?.id || ""}
                        onChange={(e) => setSelectedTemplateId(e.target.value)}
                        className="mt-3 h-9 w-full rounded-[6px] border border-border-strong bg-panel px-2.5 text-xs text-ink"
                      >
                        {templates.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.sourceHpsNumber} - {tpl.templateName} ({tpl.items.length} item)
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="mt-3 rounded-[6px] border border-border bg-subtle px-3 py-2 text-[11px] text-ink-secondary">
                        Belum ada Template HPS tersimpan. Template otomatis tersedia setelah ada dokumen HPS yang berstatus Disetujui - Terkunci.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={templates.length === 0}
                    onClick={() => {
                      const targetId = selectedTemplateId || templates[0]?.id;
                      if (targetId) {
                        setHpsRowErrors([]);
                        void applyTemplateToWorkspace(targetId);
                      }
                    }}
                    className="btn-secondary mt-4 h-9 w-full px-3 text-xs disabled:opacity-50"
                  >
                    Gunakan Template HPS
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Toolbar QS: Picker Katalog Aktif + Ganti Cara Memulai (FSD Steps 13-14) */}
              {canEditHps &&
                !activeHps.isPermanentlyLocked &&
                activeHps.status !== "WAIT_APPROVAL" && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-border bg-subtle/60 p-3.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCatalogSearch("");
                          setShowCatalogModal(true);
                        }}
                        className="btn-primary h-9 px-3.5 text-xs"
                      >
                        <Plus size={15} weight="bold" aria-hidden="true" />
                        Cari &amp; Pilih Item Katalog Aktif ({activeCatalog.length})
                      </button>

                      {templates.length > 0 && (
                        <select
                          aria-label="Muat ulang dari Template HPS"
                          value={sourceTemplateId ?? ""}
                          onChange={(e) => {
                            if (e.target.value) {
                              setHpsRowErrors([]);
                              void applyTemplateToWorkspace(e.target.value);
                            }
                          }}
                          className="h-9 rounded-[6px] border border-border-strong bg-panel px-2.5 text-xs text-ink"
                        >
                          <option value="">Salin dari Template HPS...</option>
                          {templates.map((tpl) => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.sourceHpsNumber} - {tpl.templateName}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() => setStartMode(null)}
                        className="h-9 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
                      >
                        Ubah Cara Memulai
                      </button>
                    </div>
                    <span className="font-mono text-[11px] text-ink-secondary">
                      100% Katalog Aktif / Harga Satuan Terkunci
                    </span>
                  </div>
                )}

          {/* Tabel Item HPS */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                  <th className="px-3 py-2">Item Katalog &amp; Versi Harga</th>
                  <th className="px-3 py-2 text-right">Rincian Harga Satuan (Read-Only)</th>
                  <th className="px-3 py-2">Analisa Pasar</th>
                  <th className="w-28 px-3 py-2 text-right">Kuantitas</th>
                  <th className="px-3 py-2 text-right">Subtotal</th>
                  {!activeHps.isPermanentlyLocked && activeHps.status !== "WAIT_APPROVAL" && (
                    <th className="w-10 px-3 py-2" />
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {draftItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-ink-secondary">
                      Belum ada item HPS. Pilih item dari Repository Katalog Aktif atau muat Template HPS.
                    </td>
                  </tr>
                ) : (
                  draftItems.map((it, idx) => {
                    const rowErrs = hpsRowErrors.filter((e) => e.index === idx);
                    const hasRowErr = it.flaggedInactive || rowErrs.length > 0;
                    return (
                    <tr
                      key={it.id}
                      className={hasRowErr ? "bg-danger-bg/60" : "hover:bg-subtle/50"}
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-brand">{it.catalogItemCode}</span>
                          <span className="rounded-[4px] bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                            v{it.catalogPriceVersion}
                          </span>
                        </div>
                        <p className="font-semibold text-ink">{it.catalogItemName}</p>
                        {it.flaggedInactive && (
                          <span className="mt-1 inline-flex rounded-[4px] bg-danger px-2 py-0.5 text-[10px] font-semibold text-white">
                            ITEM NONAKTIF - HARUS DIHAPUS
                          </span>
                        )}
                        {rowErrs.map((re, reIdx) => (
                          <p key={reIdx} className="mt-1 text-[11px] font-semibold text-danger">
                            {re.message}
                          </p>
                        ))}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums-strict">
                        <div className="font-semibold text-ink">
                          {formatIDR(it.snapshotUnitPrice)} / {it.uom}
                        </div>
                        <div className="text-[10px] text-ink-muted">
                          Mat {formatIDR(it.snapshotMaterialCost)} + Jasa {formatIDR(it.snapshotServiceCost)} + Mgn{" "}
                          {formatIDR(it.snapshotMarginCost)} + Pjk {formatIDR(it.snapshotTaxCost)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {it.snapshotAnalysisFileId ? (
                          <a
                            href={`/api/files/${it.snapshotAnalysisFileId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-brand hover:underline"
                          >
                            <FileText size={13} aria-hidden="true" />
                            {it.snapshotAnalysisFileName}
                          </a>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {canEditHps &&
                        !activeHps.isPermanentlyLocked &&
                        activeHps.status !== "WAIT_APPROVAL" ? (
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`Kuantitas ${it.catalogItemCode}`}
                            value={it.quantity ? String(it.quantity) : ""}
                            onChange={(e) => {
                              const d = e.target.value.replace(/\D/g, "");
                              updateItemQty(idx, d ? Number(d) : 0);
                            }}
                            className="h-8 w-20 rounded-[4px] border border-border-strong bg-panel px-2 text-right font-mono text-xs text-ink"
                          />
                        ) : (
                          <span className="font-mono tabular-nums-strict">
                            {it.quantity} {it.uom}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                        {formatIDR(it.subtotalAmount)}
                      </td>
                      {!activeHps.isPermanentlyLocked && activeHps.status !== "WAIT_APPROVAL" && (
                        <td className="px-3 py-2.5 text-right">
                          {canEditHps && (
                            <button
                              type="button"
                              aria-label={`Hapus item ${it.catalogItemCode}`}
                              onClick={() =>
                                setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="rounded-[4px] p-1 text-danger hover:bg-danger-bg"
                            >
                              <Trash size={14} />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Sticky Footer Perbandingan Total HPS vs Estimasi PR (Budget Hold) */}
          <div className="space-y-3">
            <BudgetUtilizationMeter
              label={`Perbandingan Total HPS terhadap Estimasi PR (${activeHps.prNumber})`}
              limitAmount={activeHps.prEstimatedAmount}
              incomingAmount={totalDraftHps}
              incomingLabel="Total HPS"
              limitLabel="Estimasi PR"
            />
            <div
              className={
                exceedsPrEstimate || hasInactiveInDraft
                  ? "rounded-[6px] border border-danger/50 bg-danger-bg p-4 text-xs"
                  : "rounded-[6px] border border-border bg-subtle p-4 text-xs"
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-ink">
                    Total HPS:{" "}
                    <span className="font-mono text-sm font-semibold tabular-nums-strict">
                      {formatIDR(totalDraftHps)}
                    </span>{" "}
                    | Estimasi PR (Budget Hold):{" "}
                    <span className="font-mono text-sm font-semibold tabular-nums-strict">
                      {formatIDR(activeHps.prEstimatedAmount)}
                    </span>
                  </p>
                  {exceedsPrEstimate && (
                    <p className="font-semibold text-danger">
                      HARD BLOCK: Total HPS melebihi Estimasi PR sebesar{" "}
                      {formatIDR(totalDraftHps - activeHps.prEstimatedAmount)}. Submit HPS diblokir.
                    </p>
                  )}
                  {hasInactiveInDraft && (
                    <p className="font-semibold text-danger">
                      Hapus seluruh item berstatus NONAKTIF sebelum Submit HPS.
                    </p>
                  )}
                </div>

                {canEditHps &&
                  !activeHps.isPermanentlyLocked &&
                  activeHps.status !== "WAIT_APPROVAL" && (
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        disabled={savingHps}
                        onClick={() => void saveOrSubmitHps("draft")}
                        className="btn-secondary h-9 px-4 text-xs disabled:opacity-50"
                      >
                        Simpan Draft
                      </button>
                      <button
                        type="button"
                        disabled={savingHps}
                        onClick={() => void saveOrSubmitHps("submit")}
                        className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
                      >
                        Submit HPS
                      </button>
                    </div>
                  )}
              </div>
            </div>
          </div>
            </>
          )}

          {/* Jenjang Approval Tetap HPS */}
          {activeHps.approvalSteps.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold text-ink">Status Jenjang Approval HPS (Fixed Matrix)</h3>
              <ul className="divide-y divide-border rounded-[4px] border border-border text-xs">
                {activeHps.approvalSteps.map((step) => (
                  <li key={step.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div>
                      <span className="font-mono font-semibold text-ink">
                        Level {step.levelOrder} ({step.requiredJobLevel})
                      </span>
                      {step.decidedByName && (
                        <span className="ml-2 text-ink-secondary">{step.decidedByName}</span>
                      )}
                      {step.notes && <p className="text-[11px] text-ink-muted">{step.notes}</p>}
                    </div>
                    <span
                      className={
                        step.decision === "APPROVED"
                          ? "rounded-[4px] bg-success-bg px-2 py-0.5 font-semibold text-success"
                          : step.decision === "REJECTED"
                            ? "rounded-[4px] bg-danger-bg px-2 py-0.5 font-semibold text-danger"
                            : "rounded-[4px] bg-warning-bg px-2 py-0.5 font-semibold text-warning"
                      }
                    >
                      {step.decision}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Modal Penugasan Penyusun HPS (Tim E-Proc) */}
      {assignPr && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="assign-qs-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <form
            onSubmit={handleAssignQs}
            className="w-full max-w-lg space-y-4 rounded-[6px] border border-border bg-panel p-5"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <p className="font-mono text-xs text-brand">{assignPr.prNumber}</p>
                <h2 id="assign-qs-title" className="text-base font-semibold text-ink">
                  Tugaskan Penyusun HPS (QS)
                </h2>
              </div>
              <button
                type="button"
                aria-label="Tutup modal penugasan QS"
                onClick={() => setAssignPr(null)}
                className="rounded-[4px] p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-[6px] border border-border bg-subtle/60 p-3 text-xs space-y-1">
              <p className="font-semibold text-ink">{assignPr.title}</p>
              <p className="text-ink-secondary">
                {assignPr.costCenterLabel} ({assignPr.budgetType})
              </p>
              <p className="font-mono text-ink">
                Estimasi PR / Budget Hold:{" "}
                <strong className="text-brand">{formatIDR(assignPr.estimatedAmount)}</strong>
              </p>
            </div>

            {assignError && (
              <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                {assignError}
              </div>
            )}

            <div>
              <label htmlFor="qs-select" className="mb-1 block text-xs font-semibold text-ink">
                Penyusun HPS (Role HPS_QS) *
              </label>
              <select
                id="qs-select"
                required
                value={qsUserId}
                onChange={(e) => setQsUserId(e.target.value)}
                className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink"
              >
                {qsUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.username})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="qs-due" className="mb-1 block text-xs font-semibold text-ink">
                Batas Waktu Penyusunan *
              </label>
              <input
                id="qs-due"
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink"
              />
            </div>

            <div>
              <label htmlFor="qs-notes" className="mb-1 block text-xs font-semibold text-ink">
                Catatan Penugasan (Opsional)
              </label>
              <textarea
                id="qs-notes"
                rows={3}
                value={assignNotes}
                onChange={(e) => setAssignNotes(e.target.value)}
                placeholder="Instruksi khusus untuk penyusunan HPS..."
                className="w-full rounded-[4px] border border-border-strong bg-panel p-2.5 text-xs text-ink"
              />
            </div>

            <div className="flex justify-end gap-2.5 border-t border-border pt-3">
              <button
                type="button"
                onClick={() => setAssignPr(null)}
                className="btn-secondary h-9 px-3.5 text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={assigning || !qsUserId}
                className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
              >
                Simpan Penugasan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Active Catalog Picker */}
      {showCatalogModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="catalog-picker-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-[6px] border border-border bg-panel p-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 id="catalog-picker-title" className="text-base font-semibold text-ink">
                  Pilih Item dari Repository Katalog Aktif
                </h2>
                <p className="text-xs text-ink-secondary">
                  Hanya item berstatus Aktif yang tampil. Harga satuan ditarik otomatis dan terkunci.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal pilih item katalog"
                onClick={() => setShowCatalogModal(false)}
                className="rounded-[4px] p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            <div className="relative mt-4">
              <MagnifyingGlass
                size={15}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Cari item katalog aktif"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Cari kode item, nama, atau kategori..."
                className="h-9 w-full rounded-[4px] border border-border-strong bg-panel pr-3 pl-9 text-xs text-ink"
              />
            </div>

            {filteredCatalog.length === 0 ? (
              <p className="py-8 text-center text-sm text-ink-secondary">
                Tidak ada item katalog aktif yang cocok. Tambahkan item terlebih dahulu di Repository Katalog.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border">
                {filteredCatalog.map((cat) => (
                  <li key={cat.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-mono text-xs font-semibold text-brand">
                        {cat.itemCode} (v{cat.currentPriceVersion}) / {cat.category}
                      </p>
                      <p className="text-sm font-semibold text-ink">{cat.name}</p>
                      <p className="font-mono text-xs text-ink-secondary tabular-nums-strict">
                        {formatIDR(cat.unitPrice)} / {cat.uom}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => addCatalogItemToHps(cat)}
                      className="btn-primary h-8 px-3 text-xs"
                    >
                      Tambahkan
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
