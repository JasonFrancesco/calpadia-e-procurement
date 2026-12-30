"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ChatCircleText,
  CheckCircle,
  Clock,
  DownloadSimple,
  FileArrowUp,
  FileText,
  LockSimple,
  PaperPlaneTilt,
  SealCheck,
  WarningCircle,
} from "@phosphor-icons/react";
import { formatDateTimeID, formatIDR } from "@/lib/format";

interface PrequalRequirement {
  id: string;
  name: string;
  description: string;
  isMandatory: boolean;
}

interface FileSnap {
  id: string;
  originalName: string;
  uploadedAt?: string;
}

interface SubmittedDoc {
  requirementId: string;
  requirementName: string;
  file: FileSnap;
}

interface ParticipantInfo {
  id: string;
  round: number;
  source: "INVITED" | "ANNOUNCEMENT" | "DIRECT";
  submittedAt: string | null;
  documents: SubmittedDoc[];
  result: "PENDING" | "LOLOS" | "GUGUR";
  resultNotes: string | null;
  autoDisqualified: boolean;
  evaluatedAt: string | null;
}

interface InvitationInfo {
  id: string;
  cycleNo: number;
  invitedAt: string;
  interestStatus: "PENDING" | "BERMINAT" | "TIDAK_BERPARTISIPASI";
  respondedAt: string | null;
  declineReason: string | null;
}

interface QaItem {
  id: string;
  vendorName: string;
  question: string;
  askedAt: string;
  answer: string | null;
  answeredByName: string | null;
  answeredAt: string | null;
}

interface ClarificationItem {
  id: string;
  requestedAt: string;
  requestedByName: string;
  requestNotes: string;
  deadline: string;
  responseText: string | null;
  responseFile: FileSnap | null;
  respondedAt: string | null;
}

interface BidInfo {
  id: string;
  submittedAt: string;
  adminDoc: FileSnap;
  techDoc: FileSnap;
  priceDoc: FileSnap;
  quotedPrice: number | null;
  hardcopySent: boolean;
  hardcopyNotes: string | null;
  sealedHash: string;
  adminStatus: "PENDING" | "KLARIFIKASI" | "LOLOS" | "GUGUR";
  adminScore: number | null;
  adminNotes: string | null;
  clarifications: ClarificationItem[];
  techStatus: "PENDING" | "LENGKAP" | "GUGUR";
  techNotes: string | null;
  priceStatus: "PENDING" | "LENGKAP" | "GUGUR";
  priceNotes: string | null;
  shortlisted: boolean;
}

interface VendorPackageItem {
  id: string;
  packageNo: string;
  prNumber: string;
  title: string;
  isOpen: boolean;
  status: string;
  prequalRound: number;
  procurementCycle: number;
  procurementMethodType: "LANGSUNG" | "TIDAK_LANGSUNG" | null;
  registrationDate: string | null;
  uploadDeadline: string | null;
  uploadClosed: boolean;
  requirements: PrequalRequirement[];
  estimatedAmount: number | null;
  specification: string;
  currentParticipant: ParticipantInfo | null;
  pastParticipations: ParticipantInfo[];
  invitationSchedule: {
    interestDeadline: string | null;
    qaStartAt: string | null;
    qaEndAt: string | null;
    onsiteAanwijzingAt: string | null;
    onsiteLocation: string | null;
    bidDeadline: string;
    adminOpenAt: string;
    techOpenAt: string;
    priceOpenAt: string;
  } | null;
  interestClosed: boolean;
  bidClosed: boolean;
  currentInvitation: InvitationInfo | null;
  rfpRfqFile: FileSnap | null;
  finalRksFile: FileSnap | null;
  finalKakFile: FileSnap | null;
  aanwijzingMinutes: {
    publishedAt: string;
    publishedByName: string;
    summary: string;
    file: FileSnap | null;
  } | null;
  addendumVersion: number;
  addendumNotes: string | null;
  addendumApprovedAt: string | null;
  qaBoard: QaItem[];
  currentBid: BidInfo | null;
}

export function VendorPrequalPanel() {
  const [packages, setPackages] = useState<VendorPackageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [filesByPkg, setFilesByPkg] = useState<Record<string, Record<string, File | null>>>({});
  const [declineReasonByPkg, setDeclineReasonByPkg] = useState<Record<string, string>>({});
  const [qaInputByPkg, setQaInputByPkg] = useState<Record<string, string>>({});

  // Bid upload states per package
  const [bidAdminByPkg, setBidAdminByPkg] = useState<Record<string, File | null>>({});
  const [bidTechByPkg, setBidTechByPkg] = useState<Record<string, File | null>>({});
  const [bidPriceByPkg, setBidPriceByPkg] = useState<Record<string, File | null>>({});
  const [quotedPriceByPkg, setQuotedPriceByPkg] = useState<Record<string, string>>({});
  const [hardcopySentByPkg, setHardcopySentByPkg] = useState<Record<string, boolean>>({});
  const [hardcopyNotesByPkg, setHardcopyNotesByPkg] = useState<Record<string, string>>({});

  // Clarification reply states per package
  const [clarTextByPkg, setClarTextByPkg] = useState<Record<string, string>>({});
  const [clarFileByPkg, setClarFileByPkg] = useState<Record<string, File | null>>({});

  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/vendor/procurement", { cache: "no-store" });
      const json = (await res.json()) as { ok: boolean; packages?: VendorPackageItem[] };
      if (res.ok && json.ok) {
        setPackages(json.packages ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const setPrequalFile = (pkgId: string, reqId: string, file: File | null) => {
    setFilesByPkg((prev) => ({
      ...prev,
      [pkgId]: { ...(prev[pkgId] ?? {}), [reqId]: file },
    }));
  };

  const handleSubmitPrequal = async (pkg: VendorPackageItem) => {
    setNotice(null);
    setBusyKey(`PREQ_${pkg.id}`);
    try {
      const fd = new FormData();
      fd.set("action", "PREQUAL");
      fd.set("packageId", pkg.id);
      const selected = filesByPkg[pkg.id] ?? {};
      for (const req of pkg.requirements) {
        const file = selected[req.id];
        if (file) fd.set(`doc_${req.id}`, file);
      }
      const res = await fetch("/api/vendor/procurement", { method: "POST", body: fd });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal mengirim dokumen prakualifikasi." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Dokumen prakualifikasi berhasil di-submit." });
      setFilesByPkg((prev) => {
        const next = { ...prev };
        delete next[pkg.id];
        return next;
      });
      await loadData();
    } finally {
      setBusyKey(null);
    }
  };

  const postVendorJson = async (key: string, payload: Record<string, unknown>) => {
    setNotice(null);
    setBusyKey(key);
    try {
      const res = await fetch("/api/vendor/procurement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal memproses aksi." });
        return false;
      }
      setNotice({ type: "ok", text: json.message ?? "Berhasil disimpan." });
      await loadData();
      return true;
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitBid = async (pkg: VendorPackageItem) => {
    setNotice(null);
    setBusyKey(`BID_${pkg.id}`);
    try {
      const fd = new FormData();
      fd.set("action", "SUBMIT_BID");
      fd.set("packageId", pkg.id);
      if (bidAdminByPkg[pkg.id]) fd.set("adminDoc", bidAdminByPkg[pkg.id]!);
      if (bidTechByPkg[pkg.id]) fd.set("techDoc", bidTechByPkg[pkg.id]!);
      if (bidPriceByPkg[pkg.id]) fd.set("priceDoc", bidPriceByPkg[pkg.id]!);
      if (quotedPriceByPkg[pkg.id]?.trim()) fd.set("quotedPrice", quotedPriceByPkg[pkg.id].trim());
      fd.set("hardcopySent", String(Boolean(hardcopySentByPkg[pkg.id])));
      if (hardcopyNotesByPkg[pkg.id]?.trim()) fd.set("hardcopyNotes", hardcopyNotesByPkg[pkg.id].trim());

      const res = await fetch("/api/vendor/procurement", { method: "POST", body: fd });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal mengirim penawaran." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Penawaran berhasil dienkripsi & disimpan." });
      await loadData();
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitClarification = async (pkg: VendorPackageItem) => {
    setNotice(null);
    setBusyKey(`CLAR_${pkg.id}`);
    try {
      const fd = new FormData();
      fd.set("action", "SUBMIT_CLARIFICATION");
      fd.set("packageId", pkg.id);
      fd.set("responseText", clarTextByPkg[pkg.id] ?? "");
      if (clarFileByPkg[pkg.id]) fd.set("responseFile", clarFileByPkg[pkg.id]!);

      const res = await fetch("/api/vendor/procurement", { method: "POST", body: fd });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal mengirim klarifikasi." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Klarifikasi terkirim ke Tim E-Proc." });
      setClarTextByPkg((prev) => ({ ...prev, [pkg.id]: "" }));
      setClarFileByPkg((prev) => ({ ...prev, [pkg.id]: null }));
      await loadData();
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="space-y-4 rounded-[6px] border border-border bg-panel p-6">
      <div className="border-b border-border pb-3">
        <h2 className="text-lg font-semibold text-ink">
          Portal Pengadaan Vendor (Prakualifikasi, Undangan, Q&amp;A, Penawaran &amp; Klarifikasi)
        </h2>
        <p className="mt-0.5 text-xs text-ink-secondary">
          Kelola seluruh tahapan pengadaan Anda: upload dokumen RFI/Prakualifikasi, konfirmasi minat undangan, Q&amp;A Board, submit penawaran terenkripsi (Admin, Teknis &amp; Harga), serta klarifikasi administrasi.
        </p>
      </div>

      {notice && (
        <div
          role={notice.type === "err" ? "alert" : "status"}
          className={
            notice.type === "err"
              ? "flex items-center gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-2.5 text-xs text-danger"
              : "flex items-center gap-2 rounded-[6px] border border-success/40 bg-success-bg px-3.5 py-2.5 text-xs text-success"
          }
        >
          {notice.type === "err" ? (
            <WarningCircle size={16} weight="fill" aria-hidden="true" />
          ) : (
            <CheckCircle size={16} weight="fill" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-ink-secondary">Memuat paket pengadaan vendor...</p>
      ) : packages.length === 0 ? (
        <p className="rounded-[6px] border border-border bg-subtle/50 p-4 text-xs text-ink-secondary">
          Belum ada paket prakualifikasi atau undangan pengadaan untuk akun vendor Anda saat ini.
        </p>
      ) : (
        <div className="space-y-5">
          {packages.map((pkg) => {
            const part = pkg.currentParticipant;
            const inv = pkg.currentInvitation;
            const bid = pkg.currentBid;
            const canUploadPrequal = pkg.isOpen && pkg.status === "PRAKUALIFIKASI" && !pkg.uploadClosed;
            const submittedMap = new Map((part?.documents ?? []).map((d) => [d.requirementId, d]));
            const canConfirmInterest =
              Boolean(inv) &&
              (pkg.status === "UNDANGAN_TERKIRIM" || pkg.status === "PENERIMAAN_PENAWARAN") &&
              !pkg.interestClosed &&
              inv?.interestStatus === "PENDING";
            const canAskQa =
              inv?.interestStatus === "BERMINAT" &&
              (pkg.status === "UNDANGAN_TERKIRIM" ||
                pkg.status === "MENUNGGU_APPROVAL_ADDENDUM" ||
                pkg.status === "REVISI_ADDENDUM");
            const canSubmitBid =
              pkg.status === "PENERIMAAN_PENAWARAN" &&
              !pkg.bidClosed &&
              Boolean(inv) &&
              (pkg.procurementMethodType === "LANGSUNG" || inv?.interestStatus === "BERMINAT");
            const openClarification =
              bid?.adminStatus === "KLARIFIKASI"
                ? [...(bid.clarifications ?? [])].reverse().find((c) => !c.respondedAt) ?? null
                : null;

            return (
              <div
                key={pkg.id}
                className="space-y-4 rounded-[8px] border border-border bg-subtle/35 p-4 text-xs"
              >
                {/* Header Paket */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
                  <div>
                    <p className="font-mono text-xs font-semibold text-brand">
                      {pkg.packageNo} · {pkg.prNumber}
                      {pkg.procurementCycle > 1 ? ` · Siklus #${pkg.procurementCycle}` : ""}
                    </p>
                    <h3 className="mt-0.5 text-sm font-semibold text-ink">{pkg.title}</h3>
                    {pkg.estimatedAmount !== null && (
                      <p className="mt-0.5 font-mono text-xs text-ink-secondary">
                        Estimasi Paket: {formatIDR(pkg.estimatedAmount)}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {bid?.shortlisted ? (
                      <span className="inline-flex items-center gap-1 rounded-[4px] bg-success px-2.5 py-1 text-[11px] font-semibold text-white">
                        <SealCheck size={13} weight="fill" aria-hidden="true" />
                        Shortlist Ditetapkan
                      </span>
                    ) : bid?.adminStatus === "GUGUR" ||
                      bid?.techStatus === "GUGUR" ||
                      bid?.priceStatus === "GUGUR" ? (
                      <span className="rounded-[4px] bg-danger-bg px-2.5 py-1 text-[11px] font-semibold text-danger">
                        Gugur Evaluasi
                      </span>
                    ) : bid?.adminStatus === "KLARIFIKASI" ? (
                      <span className="rounded-[4px] bg-warning-bg px-2.5 py-1 text-[11px] font-semibold text-warning">
                        Perlu Klarifikasi Admin
                      </span>
                    ) : bid ? (
                      <span className="rounded-[4px] bg-brand-subtle px-2.5 py-1 text-[11px] font-semibold text-brand">
                        Penawaran Terkirim (Sealed)
                      </span>
                    ) : inv?.interestStatus === "TIDAK_BERPARTISIPASI" ? (
                      <span className="rounded-[4px] bg-danger-bg px-2.5 py-1 text-[11px] font-semibold text-danger">
                        Tidak Berpartisipasi
                      </span>
                    ) : inv?.interestStatus === "BERMINAT" ? (
                      <span className="rounded-[4px] bg-success-bg px-2.5 py-1 text-[11px] font-semibold text-success">
                        Berminat · Aktif
                      </span>
                    ) : part?.result === "LOLOS" ? (
                      <span className="rounded-[4px] bg-success-bg px-2.5 py-1 text-[11px] font-semibold text-success">
                        Lolos Prakualifikasi
                      </span>
                    ) : part?.result === "GUGUR" ? (
                      <span className="rounded-[4px] bg-danger-bg px-2.5 py-1 text-[11px] font-semibold text-danger">
                        Gugur Prakualifikasi
                      </span>
                    ) : (
                      <span className="rounded-[4px] bg-subtle px-2.5 py-1 text-[11px] font-semibold text-ink-secondary">
                        {pkg.status}
                      </span>
                    )}
                  </div>
                </div>

                {/* BAGIAN A: PRAKUALIFIKASI */}
                {pkg.isOpen && (pkg.status === "PRAKUALIFIKASI" || part) && !inv && (
                  <div className="space-y-3 rounded-[6px] border border-border bg-panel p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-ink">
                        Bagian A · Dokumen Persyaratan RFI &amp; Prakualifikasi (Putaran #{pkg.prequalRound})
                      </p>
                      {pkg.uploadDeadline && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-ink-secondary">
                          <Clock size={12} aria-hidden="true" />
                          Batas Upload: {formatDateTimeID(pkg.uploadDeadline)}
                        </span>
                      )}
                    </div>

                    {part?.result === "GUGUR" && part.resultNotes && (
                      <div className="rounded-[5px] border border-danger/40 bg-danger-bg p-2.5 text-danger">
                        <strong>Alasan Gugur Prakualifikasi:</strong> {part.resultNotes}
                      </div>
                    )}

                    {canUploadPrequal && (
                      <>
                        <div className="space-y-2">
                          {pkg.requirements.map((req) => {
                            const existing = submittedMap.get(req.id);
                            return (
                              <div
                                key={req.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-[5px] border border-border bg-subtle/40 p-2.5"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="font-semibold text-ink">
                                    {req.name}{" "}
                                    {req.isMandatory ? (
                                      <span className="text-danger">*Wajib</span>
                                    ) : (
                                      <span className="text-ink-muted">(Opsional)</span>
                                    )}
                                  </p>
                                  {req.description && (
                                    <p className="text-[11px] text-ink-secondary">{req.description}</p>
                                  )}
                                  {existing && (
                                    <p className="mt-0.5 text-[10px] text-success">
                                      Tersimpan: {existing.file.originalName}
                                    </p>
                                  )}
                                </div>
                                <input
                                  type="file"
                                  onChange={(e) =>
                                    setPrequalFile(pkg.id, req.id, e.target.files?.[0] ?? null)
                                  }
                                  className="block max-w-[230px] text-[11px] text-ink-secondary file:mr-2 file:rounded-[4px] file:border file:border-border file:bg-panel file:px-2 file:py-1 file:text-[11px] file:font-semibold"
                                />
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={busyKey === `PREQ_${pkg.id}`}
                            onClick={() => void handleSubmitPrequal(pkg)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[5px] bg-brand px-3.5 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                          >
                            <FileArrowUp size={14} weight="bold" aria-hidden="true" />
                            <span>
                              {busyKey === `PREQ_${pkg.id}` ? "Mengunggah..." : "Submit Prakualifikasi"}
                            </span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* BAGIAN D: UNDANGAN, DOKUMEN TENDER, KONFIRMASI MINAT & Q&A BOARD */}
                {inv && (
                  <div className="space-y-3 rounded-[6px] border border-border bg-panel p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-ink">
                        Bagian D · Undangan Pengadaan, Dokumen RKS/KAK/RFP-RFQ &amp; Q&amp;A Board
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {pkg.rfpRfqFile && (
                          <a
                            href={`/api/files/${pkg.rfpRfqFile.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-subtle px-2 py-1 text-[11px] font-semibold text-brand hover:underline"
                          >
                            <DownloadSimple size={12} aria-hidden="true" />
                            <span>RFP/RFQ</span>
                          </a>
                        )}
                        {pkg.finalRksFile && (
                          <a
                            href={`/api/files/${pkg.finalRksFile.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-subtle px-2 py-1 text-[11px] font-semibold text-brand hover:underline"
                          >
                            <DownloadSimple size={12} aria-hidden="true" />
                            <span>RKS {pkg.addendumApprovedAt ? `(Add. v${pkg.addendumVersion})` : ""}</span>
                          </a>
                        )}
                        {pkg.finalKakFile && (
                          <a
                            href={`/api/files/${pkg.finalKakFile.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-subtle px-2 py-1 text-[11px] font-semibold text-brand hover:underline"
                          >
                            <DownloadSimple size={12} aria-hidden="true" />
                            <span>KAK {pkg.addendumApprovedAt ? `(Add. v${pkg.addendumVersion})` : ""}</span>
                          </a>
                        )}
                      </div>
                    </div>

                    {pkg.addendumApprovedAt && pkg.addendumNotes && (
                      <div className="rounded-[5px] border border-brand/35 bg-brand-subtle/30 p-2.5 text-[11px]">
                        <p className="font-semibold text-brand">
                          Addendum RKS/KAK v{pkg.addendumVersion} Diterbitkan ({formatDateTimeID(pkg.addendumApprovedAt)}):
                        </p>
                        <p className="mt-0.5 text-ink">{pkg.addendumNotes}</p>
                      </div>
                    )}

                    {pkg.aanwijzingMinutes && (
                      <div className="rounded-[5px] border border-success/35 bg-success-bg/25 p-2.5 text-[11px]">
                        <p className="font-semibold text-success">
                          Berita Acara Aanwijzing ({formatDateTimeID(pkg.aanwijzingMinutes.publishedAt)}):
                        </p>
                        <p className="mt-0.5 whitespace-pre-wrap text-ink">{pkg.aanwijzingMinutes.summary}</p>
                        {pkg.aanwijzingMinutes.file && (
                          <a
                            href={`/api/files/${pkg.aanwijzingMinutes.file.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-flex items-center gap-1 font-semibold text-brand hover:underline"
                          >
                            <FileText size={12} aria-hidden="true" />
                            <span>{pkg.aanwijzingMinutes.file.originalName}</span>
                          </a>
                        )}
                      </div>
                    )}

                    {/* Step 42: Konfirmasi Minat */}
                    {canConfirmInterest && (
                      <div className="rounded-[5px] border border-warning/45 bg-warning-bg/35 p-3 space-y-2">
                        <p className="font-semibold text-ink">
                          Step 42 · Konfirmasi Minat Mengikuti Pengadaan
                          {pkg.invitationSchedule?.interestDeadline
                            ? ` (Batas: ${formatDateTimeID(pkg.invitationSchedule.interestDeadline)})`
                            : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyKey === `INT_YES_${pkg.id}`}
                            onClick={() =>
                              void postVendorJson(`INT_YES_${pkg.id}`, {
                                action: "CONFIRM_INTEREST",
                                packageId: pkg.id,
                                decision: "BERMINAT",
                              })
                            }
                            className="h-8 rounded-[5px] bg-success px-3.5 text-xs font-semibold text-white hover:opacity-90"
                          >
                            Ya, Berminat Mengikuti
                          </button>
                          <input
                            type="text"
                            value={declineReasonByPkg[pkg.id] ?? ""}
                            onChange={(e) =>
                              setDeclineReasonByPkg((prev) => ({
                                ...prev,
                                [pkg.id]: e.target.value,
                              }))
                            }
                            placeholder="Alasan menolak (jika tidak ikut)..."
                            className="field-control h-8 flex-1 text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyKey === `INT_NO_${pkg.id}`}
                            onClick={() =>
                              void postVendorJson(`INT_NO_${pkg.id}`, {
                                action: "CONFIRM_INTEREST",
                                packageId: pkg.id,
                                decision: "TIDAK_BERPARTISIPASI",
                                declineReason: declineReasonByPkg[pkg.id] ?? "",
                              })
                            }
                            className="h-8 rounded-[5px] border border-danger text-danger px-3 text-xs font-semibold hover:bg-danger-bg"
                          >
                            Tidak Berpartisipasi
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Step 43: Q&A Board */}
                    {(canAskQa || pkg.qaBoard.length > 0) && (
                      <div className="space-y-2 border-t border-border pt-2.5">
                        <p className="flex items-center gap-1.5 font-semibold text-ink">
                          <ChatCircleText size={14} className="text-brand" aria-hidden="true" />
                          <span>Q&amp;A Board Aanwijzing ({pkg.qaBoard.length})</span>
                        </p>
                        {pkg.qaBoard.map((q) => (
                          <div key={q.id} className="rounded-[5px] border border-border bg-subtle/40 p-2">
                            <p className="font-medium text-ink">
                              Q ({q.vendorName}): {q.question}
                            </p>
                            {q.answer ? (
                              <p className="mt-1 text-brand">
                                <strong>A ({q.answeredByName}):</strong> {q.answer}
                              </p>
                            ) : (
                              <p className="mt-0.5 italic text-ink-muted">Menunggu jawaban Tim E-Proc...</p>
                            )}
                          </div>
                        ))}
                        {canAskQa && (
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={qaInputByPkg[pkg.id] ?? ""}
                              onChange={(e) =>
                                setQaInputByPkg((prev) => ({ ...prev, [pkg.id]: e.target.value }))
                              }
                              placeholder="Ajukan pertanyaan terkait RKS, KAK, atau RFP/RFQ (opsional)..."
                              className="field-control h-8 flex-1 text-xs"
                            />
                            <button
                              type="button"
                              disabled={busyKey === `ASK_QA_${pkg.id}`}
                              onClick={async () => {
                                const ok = await postVendorJson(`ASK_QA_${pkg.id}`, {
                                  action: "ASK_QA",
                                  packageId: pkg.id,
                                  question: qaInputByPkg[pkg.id] ?? "",
                                });
                                if (ok) setQaInputByPkg((prev) => ({ ...prev, [pkg.id]: "" }));
                              }}
                              className="h-8 rounded-[5px] bg-brand px-3 text-xs font-semibold text-brand-fg"
                            >
                              Kirim Pertanyaan
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* BAGIAN E: UPLOAD & SUBMIT PENAWARAN (Step 47–50) */}
                {(canSubmitBid || bid) && (
                  <div className="space-y-3 rounded-[6px] border border-border bg-panel p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 font-semibold text-ink">
                        <LockSimple size={14} className="text-brand" aria-hidden="true" />
                        <span>Bagian E · Penawaran Terenkripsi (Admin, Teknis &amp; Harga)</span>
                      </p>
                      {pkg.invitationSchedule?.bidDeadline && (
                        <span className="text-[11px] text-ink-secondary">
                          Batas Upload: <strong>{formatDateTimeID(pkg.invitationSchedule.bidDeadline)}</strong>
                        </span>
                      )}
                    </div>

                    {bid && (
                      <div className="rounded-[5px] border border-success/40 bg-success-bg/25 p-2.5 text-[11px] space-y-1">
                        <p className="font-semibold text-success">
                          Penawaran Tersimpan &amp; Terenkripsi ({formatDateTimeID(bid.submittedAt)})
                        </p>
                        <p className="font-mono text-[10px] text-ink-muted">
                          Seal SHA-256: {bid.sealedHash.slice(0, 20)}...
                        </p>
                        <div className="flex flex-wrap gap-3 pt-0.5">
                          <a href={`/api/files/${bid.adminDoc.id}`} target="_blank" rel="noreferrer" className="text-brand underline">
                            Admin: {bid.adminDoc.originalName}
                          </a>
                          <a href={`/api/files/${bid.techDoc.id}`} target="_blank" rel="noreferrer" className="text-brand underline">
                            Teknis: {bid.techDoc.originalName}
                          </a>
                          <a href={`/api/files/${bid.priceDoc.id}`} target="_blank" rel="noreferrer" className="text-brand underline">
                            Harga: {bid.priceDoc.originalName}
                          </a>
                        </div>
                      </div>
                    )}

                    {canSubmitBid && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          <div className="rounded-[5px] border border-border bg-subtle/40 p-2.5">
                            <p className="font-semibold text-ink">1. Penawaran Admin *</p>
                            <input
                              type="file"
                              onChange={(e) =>
                                setBidAdminByPkg((prev) => ({
                                  ...prev,
                                  [pkg.id]: e.target.files?.[0] ?? null,
                                }))
                              }
                              className="mt-1 block w-full text-[11px]"
                            />
                          </div>
                          <div className="rounded-[5px] border border-border bg-subtle/40 p-2.5">
                            <p className="font-semibold text-ink">2. Penawaran Teknis *</p>
                            <input
                              type="file"
                              onChange={(e) =>
                                setBidTechByPkg((prev) => ({
                                  ...prev,
                                  [pkg.id]: e.target.files?.[0] ?? null,
                                }))
                              }
                              className="mt-1 block w-full text-[11px]"
                            />
                          </div>
                          <div className="rounded-[5px] border border-border bg-subtle/40 p-2.5">
                            <p className="font-semibold text-ink">3. Penawaran Harga *</p>
                            <input
                              type="file"
                              onChange={(e) =>
                                setBidPriceByPkg((prev) => ({
                                  ...prev,
                                  [pkg.id]: e.target.files?.[0] ?? null,
                                }))
                              }
                              className="mt-1 block w-full text-[11px]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          <div>
                            <label className="field-label">Total Harga Penawaran (Rp, Opsional)</label>
                            <input
                              type="number"
                              value={quotedPriceByPkg[pkg.id] ?? (bid?.quotedPrice ? String(bid.quotedPrice) : "")}
                              onChange={(e) =>
                                setQuotedPriceByPkg((prev) => ({ ...prev, [pkg.id]: e.target.value }))
                              }
                              placeholder="Terkunci sampai buka harga"
                              className="field-control h-8 font-mono text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-2 pt-5">
                            <input
                              id={`hc-${pkg.id}`}
                              type="checkbox"
                              checked={Boolean(hardcopySentByPkg[pkg.id] ?? bid?.hardcopySent)}
                              onChange={(e) =>
                                setHardcopySentByPkg((prev) => ({ ...prev, [pkg.id]: e.target.checked }))
                              }
                              className="h-4 w-4 accent-brand"
                            />
                            <label htmlFor={`hc-${pkg.id}`} className="text-xs text-ink">
                              Kirim Hardcopy (Amplop) — Step 48
                            </label>
                          </div>
                          <div>
                            <label className="field-label">No. Resi / Catatan Hardcopy</label>
                            <input
                              type="text"
                              value={hardcopyNotesByPkg[pkg.id] ?? bid?.hardcopyNotes ?? ""}
                              onChange={(e) =>
                                setHardcopyNotesByPkg((prev) => ({ ...prev, [pkg.id]: e.target.value }))
                              }
                              placeholder="Opsional..."
                              className="field-control h-8 text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={busyKey === `BID_${pkg.id}`}
                            onClick={() => void handleSubmitBid(pkg)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[5px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                          >
                            <PaperPlaneTilt size={14} weight="bold" aria-hidden="true" />
                            <span>
                              {busyKey === `BID_${pkg.id}`
                                ? "Mengenkripsi & Mengirim..."
                                : bid
                                  ? "Perbarui Penawaran"
                                  : "Submit Penawaran"}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* BAGIAN F: PERMINTAAN KLARIFIKASI ADMIN (Step 56a) & HASIL EVALUASI */}
                {bid && (
                  <div className="space-y-2.5">
                    {openClarification && (
                      <div className="rounded-[6px] border border-warning/60 bg-warning-bg/40 p-3.5 space-y-2.5">
                        <div>
                          <p className="font-semibold text-warning">
                            Step 56a · Permintaan Klarifikasi Administrasi (Batas: {formatDateTimeID(openClarification.deadline)})
                          </p>
                          <p className="mt-0.5 text-ink">
                            <strong>Catatan Tim E-Proc:</strong> {openClarification.requestNotes}
                          </p>
                          <p className="mt-0.5 text-[11px] text-ink-secondary">
                            Kirim klarifikasi sebelum batas waktu (tanpa mengubah substansi atau harga penawaran).
                          </p>
                        </div>
                        <textarea
                          rows={2}
                          value={clarTextByPkg[pkg.id] ?? ""}
                          onChange={(e) =>
                            setClarTextByPkg((prev) => ({ ...prev, [pkg.id]: e.target.value }))
                          }
                          placeholder="Tulis penjelasan / klarifikasi administrasi..."
                          className="w-full rounded-[5px] border border-border bg-panel p-2 text-xs text-ink"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <input
                            type="file"
                            onChange={(e) =>
                              setClarFileByPkg((prev) => ({
                                ...prev,
                                [pkg.id]: e.target.files?.[0] ?? null,
                              }))
                            }
                            className="text-[11px] text-ink-secondary"
                          />
                          <button
                            type="button"
                            disabled={busyKey === `CLAR_${pkg.id}`}
                            onClick={() => void handleSubmitClarification(pkg)}
                            className="h-8 rounded-[5px] bg-warning px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                          >
                            {busyKey === `CLAR_${pkg.id}` ? "Mengirim..." : "Kirim Klarifikasi"}
                          </button>
                        </div>
                      </div>
                    )}

                    {(bid.adminStatus === "GUGUR" ||
                      bid.techStatus === "GUGUR" ||
                      bid.priceStatus === "GUGUR") && (
                      <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-3 text-danger">
                        <p className="font-semibold">Informasi Hasil Evaluasi: Gugur</p>
                        <p className="mt-0.5">
                          Alasan:{" "}
                          {bid.adminStatus === "GUGUR"
                            ? bid.adminNotes
                            : bid.techStatus === "GUGUR"
                              ? bid.techNotes
                              : bid.priceNotes}
                        </p>
                      </div>
                    )}

                    {bid.shortlisted && (
                      <div className="rounded-[6px] border border-success/50 bg-success-bg/40 p-3 text-success">
                        <p className="font-semibold">
                          Selamat! Anda masuk SHORTLIST peserta lolos dan berlanjut ke Tahap Penilaian Teknis.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
