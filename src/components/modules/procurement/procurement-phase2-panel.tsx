"use client";

import { useState } from "react";
import {
  ArrowRight,
  ChatCircleText,
  CheckCircle,
  Clock,
  DownloadSimple,
  FileText,
  LockSimple,
  LockSimpleOpen,
  PaperPlaneTilt,
  SealCheck,
  UsersThree,
  WarningCircle,
} from "@phosphor-icons/react";
import { formatDateTimeID, formatIDR } from "@/lib/format";
import type {
  ProcurementBidRecord,
  ProcurementPackageRecord,
  ProcurementParticipantRecord,
} from "@/lib/store";

interface Phase2Props {
  pkg: ProcurementPackageRecord;
  isEproc: boolean;
  isRequestor: boolean;
  minBidsDirect: number;
  minBidsIndirect: number;
  onRefresh: () => Promise<void>;
  onNotice: (n: { type: "ok" | "err"; text: string }) => void;
}

function futureLocalInput(daysAhead: number, hour = 17): string {
  const d = new Date(Date.now() + daysAhead * 86400000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
}

export function ProcurementPhase2Panel({
  pkg,
  isEproc,
  isRequestor,
  minBidsDirect,
  minBidsIndirect,
  onRefresh,
  onNotice,
}: Phase2Props) {
  const cycle = pkg.procurementCycle && pkg.procurementCycle >= 1 ? pkg.procurementCycle : 1;
  const eligibleFromA: ProcurementParticipantRecord[] = (() => {
    const seen = new Set<string>();
    const out: ProcurementParticipantRecord[] = [];
    for (const p of pkg.participants) {
      if (p.result !== "LOLOS") continue;
      if (pkg.isOpen && p.round !== pkg.prequalRound) continue;
      if (seen.has(p.vendorId)) continue;
      seen.add(p.vendorId);
      out.push(p);
    }
    return out;
  })();

  const invitations = (pkg.invitedVendors ?? []).filter((i) => i.cycleNo === cycle);
  const qaItems = (pkg.qaBoard ?? []).filter((q) => q.cycleNo === cycle);
  const bids = (pkg.bids ?? []).filter((b) => b.cycleNo === cycle);
  const minRequired =
    pkg.procurementMethodType === "LANGSUNG" ? minBidsDirect : minBidsIndirect;

  // Bagian D state (Step 37-40)
  const [methodType, setMethodType] = useState<"TIDAK_LANGSUNG" | "LANGSUNG">(
    pkg.procurementMethodType ?? "TIDAK_LANGSUNG",
  );
  const [selectedVendorIds, setSelectedVendorIds] = useState<string[]>(() =>
    eligibleFromA.map((p) => p.vendorId),
  );
  const [rfpFile, setRfpFile] = useState<File | null>(null);
  const [interestDeadline, setInterestDeadline] = useState(futureLocalInput(2));
  const [qaStartAt, setQaStartAt] = useState(futureLocalInput(1, 9));
  const [qaEndAt, setQaEndAt] = useState(futureLocalInput(3, 17));
  const [onsiteAt, setOnsiteAt] = useState("");
  const [onsiteLocation, setOnsiteLocation] = useState("");
  const [bidDeadline, setBidDeadline] = useState(futureLocalInput(5));
  const [adminOpenAt, setAdminOpenAt] = useState(futureLocalInput(6, 10));
  const [techOpenAt, setTechOpenAt] = useState(futureLocalInput(7, 10));
  const [priceOpenAt, setPriceOpenAt] = useState(futureLocalInput(8, 10));

  // Q&A + Aanwijzing + Addendum state
  const [qaAnswers, setQaAnswers] = useState<Record<string, string>>({});
  const [onsiteNotes, setOnsiteNotes] = useState(pkg.aanwijzingOnsite?.notes ?? "");
  const [minutesSummary, setMinutesSummary] = useState(pkg.aanwijzingMinutes?.summary ?? "");
  const [minutesFile, setMinutesFile] = useState<File | null>(null);
  const [showAddendumForm, setShowAddendumForm] = useState(pkg.status === "REVISI_ADDENDUM");
  const [addendumNotes, setAddendumNotes] = useState(pkg.addendumNotes ?? "");
  const [addendumRksFile, setAddendumRksFile] = useState<File | null>(null);
  const [addendumKakFile, setAddendumKakFile] = useState<File | null>(null);
  const [addBidDeadline, setAddBidDeadline] = useState(futureLocalInput(6));
  const [addAdminOpenAt, setAddAdminOpenAt] = useState(futureLocalInput(7, 10));
  const [addTechOpenAt, setAddTechOpenAt] = useState(futureLocalInput(8, 10));
  const [addPriceOpenAt, setAddPriceOpenAt] = useState(futureLocalInput(9, 10));

  // Bagian F evaluation inputs per bid
  const [adminScores, setAdminScores] = useState<Record<string, string>>({});
  const [adminNotesMap, setAdminNotesMap] = useState<Record<string, string>>({});
  const [clarDeadlines, setClarDeadlines] = useState<Record<string, string>>({});
  const [techNotesMap, setTechNotesMap] = useState<Record<string, string>>({});
  const [priceNotesMap, setPriceNotesMap] = useState<Record<string, string>>({});
  const [prepRevReason, setPrepRevReason] = useState("");
  const [prepRevDoneNotes, setPrepRevDoneNotes] = useState("");
  const [shortlistNotes, setShortlistNotes] = useState("");

  const [busy, setBusy] = useState<string | null>(null);

  const postJson = async (key: string, payload: Record<string, unknown>) => {
    setBusy(key);
    try {
      const res = await fetch(`/api/procurement/${pkg.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        onNotice({ type: "err", text: json.error ?? "Gagal memproses aksi." });
        return;
      }
      onNotice({ type: "ok", text: json.message ?? "Berhasil disimpan." });
      await onRefresh();
    } finally {
      setBusy(null);
    }
  };

  const postForm = async (key: string, fd: FormData) => {
    setBusy(key);
    try {
      const res = await fetch(`/api/procurement/${pkg.id}`, {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        onNotice({ type: "err", text: json.error ?? "Gagal memproses aksi." });
        return;
      }
      onNotice({ type: "ok", text: json.message ?? "Berhasil disimpan." });
      await onRefresh();
    } finally {
      setBusy(null);
    }
  };

  const toggleVendorSelection = (vendorId: string) => {
    setSelectedVendorIds((prev) =>
      prev.includes(vendorId) ? prev.filter((id) => id !== vendorId) : [...prev, vendorId],
    );
  };

  const handleSendInvitation = async () => {
    const fd = new FormData();
    fd.set("action", "SEND_INVITATION");
    fd.set("procurementMethodType", methodType);
    fd.set("vendorIds", JSON.stringify(selectedVendorIds));
    if (rfpFile) fd.set("rfpRfqFile", rfpFile);
    if (methodType === "TIDAK_LANGSUNG") {
      fd.set("interestDeadline", interestDeadline);
      fd.set("qaStartAt", qaStartAt);
      fd.set("qaEndAt", qaEndAt);
      if (onsiteAt) fd.set("onsiteAanwijzingAt", onsiteAt);
      if (onsiteLocation) fd.set("onsiteLocation", onsiteLocation);
    }
    fd.set("bidDeadline", bidDeadline);
    fd.set("adminOpenAt", adminOpenAt);
    fd.set("techOpenAt", techOpenAt);
    fd.set("priceOpenAt", priceOpenAt);
    await postForm("SEND_INVITATION", fd);
  };

  const handlePublishMinutes = async () => {
    const fd = new FormData();
    fd.set("action", "PUBLISH_AANWIJZING_MINUTES");
    fd.set("summary", minutesSummary);
    if (minutesFile) fd.set("minutesFile", minutesFile);
    await postForm("PUBLISH_MINUTES", fd);
  };

  const handleSubmitAddendum = async () => {
    const fd = new FormData();
    fd.set("action", "SUBMIT_ADDENDUM");
    fd.set("addendumNotes", addendumNotes);
    if (addendumRksFile) fd.set("addendumRksFile", addendumRksFile);
    if (addendumKakFile) fd.set("addendumKakFile", addendumKakFile);
    fd.set("bidDeadline", addBidDeadline);
    fd.set("adminOpenAt", addAdminOpenAt);
    fd.set("techOpenAt", addTechOpenAt);
    fd.set("priceOpenAt", addPriceOpenAt);
    await postForm("SUBMIT_ADDENDUM", fd);
  };

  const adminPassedBids = bids.filter((b) => b.adminStatus === "LOLOS");
  const techPassedBids = adminPassedBids.filter((b) => b.techStatus === "LENGKAP");
  const qualifiedBids = techPassedBids.filter((b) => b.priceStatus === "LENGKAP");
  const minAdminScore = pkg.minAdminScore ?? pkg.adminFormulation?.scaleMin ?? 0;

  return (
    <div className="space-y-5">
      {/* ===================================================================== */}
      {/* BAGIAN D — UNDANG VENDOR & AANWIJZING (Step 37–46c)                   */}
      {/* ===================================================================== */}
      <section className="rounded-[6px] border border-border bg-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-brand">
              Bagian D · Undang Vendor &amp; Aanwijzing (Siklus #{cycle})
            </p>
            <h3 className="text-sm font-semibold text-ink">
              Metode Pengadaan, Dokumen RFP/RFQ, Q&amp;A Board, Berita Acara &amp; Addendum
            </h3>
          </div>
          {pkg.procurementMethodType && (
            <span className="rounded-[4px] bg-brand-subtle px-2.5 py-1 text-[11px] font-semibold text-brand">
              Metode: {pkg.procurementMethodType === "LANGSUNG" ? "Penunjukan Langsung" : "Tidak Langsung (Tender)"}
            </span>
          )}
        </div>

        {/* Step 37-40: Form Pilih Metode & Kirim Undangan */}
        {pkg.status === "SIAP_UNDANG_VENDOR" && (
          isEproc ? (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setMethodType("TIDAK_LANGSUNG")}
                  className={`rounded-[6px] border p-3.5 text-left transition-colors ${
                    methodType === "TIDAK_LANGSUNG"
                      ? "border-brand bg-brand-subtle/60"
                      : "border-border bg-subtle/40 hover:bg-subtle"
                  }`}
                >
                  <p className="font-semibold text-ink">Tidak Langsung (Tender / Seleksi)</p>
                  <p className="mt-1 text-[11px] text-ink-secondary">
                    Susun RFP/RFQ, kirim undangan + Q&amp;A Board, Aanwijzing, Berita Acara &amp; opsional Addendum (min. {minBidsIndirect} penawaran).
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setMethodType("LANGSUNG")}
                  className={`rounded-[6px] border p-3.5 text-left transition-colors ${
                    methodType === "LANGSUNG"
                      ? "border-brand bg-brand-subtle/60"
                      : "border-border bg-subtle/40 hover:bg-subtle"
                  }`}
                >
                  <p className="font-semibold text-ink">Penunjukan Langsung (Step 37a → 47)</p>
                  <p className="mt-1 text-[11px] text-ink-secondary">
                    Langsung membuka Penerimaan Penawaran Admin, Teknis &amp; Harga tanpa Q&amp;A/Aanwijzing (min. {minBidsDirect} penawaran).
                  </p>
                </button>
              </div>

              {/* Konfirmasi Peserta dari Bagian A */}
              <div className="rounded-[6px] border border-border bg-subtle/40 p-3.5 space-y-2">
                <p className="font-semibold text-ink">
                  Peserta Vendor dari Bagian A ({selectedVendorIds.length}/{eligibleFromA.length} dipilih)
                </p>
                {eligibleFromA.length === 0 ? (
                  <p className="text-danger">Belum ada vendor lolos dari Bagian A.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {eligibleFromA.map((v) => {
                      const checked = selectedVendorIds.includes(v.vendorId);
                      return (
                        <label
                          key={v.vendorId}
                          className={`flex cursor-pointer items-center gap-2.5 rounded-[5px] border px-3 py-2 ${
                            checked ? "border-brand bg-panel" : "border-border bg-panel/60"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleVendorSelection(v.vendorId)}
                            className="h-4 w-4 accent-brand"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-ink">{v.companyName}</p>
                            <p className="font-mono text-[10px] text-ink-muted">
                              {v.vendorCode} · {v.email}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Upload RFP/RFQ (Wajib untuk Tidak Langsung, Opsional untuk Langsung) */}
              <div className="rounded-[6px] border border-border bg-subtle/40 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-ink">
                    Dokumen RFP / RFQ {methodType === "TIDAK_LANGSUNG" ? <span className="text-danger">*</span> : "(Opsional)"}
                  </p>
                  <a
                    href="/api/templates/rfp-rfq"
                    className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-panel px-2.5 py-1 text-[11px] font-semibold text-brand hover:bg-subtle"
                  >
                    <DownloadSimple size={13} weight="bold" aria-hidden="true" />
                    <span>Download Template RFP/RFQ (.xlsx)</span>
                  </a>
                </div>
                <input
                  type="file"
                  accept=".pdf,.xlsx,.xls,.docx,.doc"
                  onChange={(e) => setRfpFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-ink-secondary file:mr-2.5 file:rounded-[5px] file:border file:border-border file:bg-panel file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink"
                />
                {pkg.rfpRfqFile && !rfpFile && (
                  <p className="text-[11px] text-success">
                    File tersimpan sebelumnya: <span className="font-mono">{pkg.rfpRfqFile.originalName}</span>
                  </p>
                )}
              </div>

              {/* Jadwal Undangan, Q&A & Pembukaan Dokumen */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {methodType === "TIDAK_LANGSUNG" && (
                  <>
                    <div>
                      <label className="field-label">Batas Konfirmasi Minat *</label>
                      <input
                        type="datetime-local"
                        value={interestDeadline}
                        onChange={(e) => setInterestDeadline(e.target.value)}
                        className="field-control"
                      />
                    </div>
                    <div>
                      <label className="field-label">Jadwal Mulai Q&amp;A *</label>
                      <input
                        type="datetime-local"
                        value={qaStartAt}
                        onChange={(e) => setQaStartAt(e.target.value)}
                        className="field-control"
                      />
                    </div>
                    <div>
                      <label className="field-label">Jadwal Selesai Q&amp;A *</label>
                      <input
                        type="datetime-local"
                        value={qaEndAt}
                        onChange={(e) => setQaEndAt(e.target.value)}
                        className="field-control"
                      />
                    </div>
                    <div>
                      <label className="field-label">Aanwijzing Onsite (Opsional)</label>
                      <input
                        type="datetime-local"
                        value={onsiteAt}
                        onChange={(e) => setOnsiteAt(e.target.value)}
                        className="field-control"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="field-label">Lokasi Aanwijzing Onsite (Opsional)</label>
                      <input
                        type="text"
                        value={onsiteLocation}
                        onChange={(e) => setOnsiteLocation(e.target.value)}
                        placeholder="Contoh: Ruang Rapat Lt. 5 Head Office"
                        className="field-control"
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="field-label">Batas Upload Penawaran *</label>
                  <input
                    type="datetime-local"
                    value={bidDeadline}
                    onChange={(e) => setBidDeadline(e.target.value)}
                    className="field-control"
                  />
                </div>
                <div>
                  <label className="field-label">Jadwal Buka Dok. Admin *</label>
                  <input
                    type="datetime-local"
                    value={adminOpenAt}
                    onChange={(e) => setAdminOpenAt(e.target.value)}
                    className="field-control"
                  />
                </div>
                <div>
                  <label className="field-label">Jadwal Buka Dok. Teknis *</label>
                  <input
                    type="datetime-local"
                    value={techOpenAt}
                    onChange={(e) => setTechOpenAt(e.target.value)}
                    className="field-control"
                  />
                </div>
                <div>
                  <label className="field-label">Jadwal Buka Dok. Harga *</label>
                  <input
                    type="datetime-local"
                    value={priceOpenAt}
                    onChange={(e) => setPriceOpenAt(e.target.value)}
                    className="field-control"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={busy === "SEND_INVITATION"}
                  onClick={() => void handleSendInvitation()}
                  className="inline-flex h-9 items-center gap-2 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                >
                  <PaperPlaneTilt size={15} weight="bold" aria-hidden="true" />
                  <span>
                    {busy === "SEND_INVITATION"
                      ? "Mengirim..."
                      : methodType === "LANGSUNG"
                        ? "Tetapkan Penunjukan Langsung & Buka Penawaran"
                        : "Kirim Undangan & Aktifkan Q&A Board"}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-ink-secondary">
              Menunggu Tim E-Proc memilih metode pengadaan &amp; mengirim undangan ke vendor peserta.
            </p>
          )
        )}

        {/* Ringkasan Undangan & Konfirmasi Minat (ketika sudah dikirim) */}
        {pkg.status !== "SIAP_UNDANG_VENDOR" && invitations.length > 0 && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-[6px] border border-border bg-subtle/40 p-3">
                <p className="text-[11px] text-ink-secondary">Dokumen Undangan</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {pkg.rfpRfqFile && (
                    <a
                      href={`/api/files/${pkg.rfpRfqFile.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-panel px-2 py-1 text-[11px] font-medium text-brand hover:underline"
                    >
                      <FileText size={12} aria-hidden="true" />
                      <span>RFP/RFQ</span>
                    </a>
                  )}
                  {pkg.finalRksFile && (
                    <a
                      href={`/api/files/${pkg.finalRksFile.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-panel px-2 py-1 text-[11px] font-medium text-brand hover:underline"
                    >
                      <FileText size={12} aria-hidden="true" />
                      <span>RKS {pkg.addendumApprovedAt ? `(Add. v${pkg.addendumVersion})` : "Final"}</span>
                    </a>
                  )}
                  {pkg.finalKakFile && (
                    <a
                      href={`/api/files/${pkg.finalKakFile.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-panel px-2 py-1 text-[11px] font-medium text-brand hover:underline"
                    >
                      <FileText size={12} aria-hidden="true" />
                      <span>KAK {pkg.addendumApprovedAt ? `(Add. v${pkg.addendumVersion})` : "Final"}</span>
                    </a>
                  )}
                </div>
              </div>
              <div className="rounded-[6px] border border-border bg-subtle/40 p-3">
                <p className="text-[11px] text-ink-secondary">Batas Upload Penawaran</p>
                <p className="mt-1 font-mono font-semibold text-ink">
                  {pkg.invitationSchedule?.bidDeadline
                    ? formatDateTimeID(pkg.invitationSchedule.bidDeadline)
                    : "-"}
                </p>
                {pkg.invitationSchedule?.interestDeadline && (
                  <p className="mt-0.5 text-[10px] text-ink-muted">
                    Konfirmasi minat s.d. {formatDateTimeID(pkg.invitationSchedule.interestDeadline)}
                  </p>
                )}
              </div>
              <div className="rounded-[6px] border border-border bg-subtle/40 p-3">
                <p className="text-[11px] text-ink-secondary">Status Peserta Diundang</p>
                <p className="mt-1 font-semibold text-ink">
                  {invitations.filter((i) => i.interestStatus === "BERMINAT").length} Berminat ·{" "}
                  {invitations.filter((i) => i.interestStatus === "PENDING").length} Menunggu ·{" "}
                  {invitations.filter((i) => i.interestStatus === "TIDAK_BERPARTISIPASI").length} Tidak Ikut
                </p>
              </div>
            </div>

            {/* Tabel Konfirmasi Minat Vendor (Step 41-42a) */}
            <div className="overflow-x-auto rounded-[6px] border border-border">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                    <th className="px-3 py-2">Vendor Diundang</th>
                    <th className="px-3 py-2">Konfirmasi Minat</th>
                    <th className="px-3 py-2">Waktu / Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-3 py-2">
                        <p className="font-semibold text-ink">{inv.companyName}</p>
                        <p className="font-mono text-[10px] text-ink-muted">{inv.vendorCode}</p>
                      </td>
                      <td className="px-3 py-2">
                        {inv.interestStatus === "BERMINAT" ? (
                          <span className="rounded-[4px] bg-success-bg px-2 py-0.5 text-[10px] font-semibold text-success">
                            Berminat
                          </span>
                        ) : inv.interestStatus === "TIDAK_BERPARTISIPASI" ? (
                          <span className="rounded-[4px] bg-danger-bg px-2 py-0.5 text-[10px] font-semibold text-danger">
                            Tidak Berpartisipasi
                          </span>
                        ) : (
                          <span className="rounded-[4px] bg-warning-bg px-2 py-0.5 text-[10px] font-semibold text-warning">
                            Menunggu Konfirmasi
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-ink-secondary">
                        {inv.respondedAt ? formatDateTimeID(inv.respondedAt) : "Belum merespons"}
                        {inv.declineReason ? ` — ${inv.declineReason}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Q&A Board + Aanwijzing Onsite (Step 43-44a) */}
            {pkg.procurementMethodType === "TIDAK_LANGSUNG" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-[6px] border border-border bg-subtle/30 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-ink">
                    <ChatCircleText size={15} weight="duotone" className="text-brand" aria-hidden="true" />
                    <span>Q&amp;A Board ({qaItems.length})</span>
                  </div>
                  {qaItems.length === 0 ? (
                    <p className="text-[11px] text-ink-muted">Belum ada pertanyaan dari vendor.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {qaItems.map((q) => (
                        <div key={q.id} className="rounded-[5px] border border-border bg-panel p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] text-ink-muted">
                            <span className="font-semibold text-ink">{q.vendorName}</span>
                            <span>{formatDateTimeID(q.askedAt)}</span>
                          </div>
                          <p className="text-ink">{q.question}</p>
                          {q.answer ? (
                            <div className="rounded-[4px] bg-brand-subtle/40 p-2 text-[11px]">
                              <p className="font-semibold text-brand">
                                Jawaban ({q.answeredByName}):
                              </p>
                              <p className="mt-0.5 text-ink">{q.answer}</p>
                            </div>
                          ) : isEproc ? (
                            <div className="flex gap-2 pt-1">
                              <input
                                type="text"
                                value={qaAnswers[q.id] ?? ""}
                                onChange={(e) =>
                                  setQaAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                                }
                                placeholder="Tulis jawaban resmi Tim E-Proc..."
                                className="field-control h-8 flex-1 text-xs"
                              />
                              <button
                                type="button"
                                disabled={busy === `QA_${q.id}`}
                                onClick={() =>
                                  void postJson(`QA_${q.id}`, {
                                    action: "ANSWER_QA",
                                    qaId: q.id,
                                    answer: qaAnswers[q.id] ?? "",
                                  })
                                }
                                className="h-8 rounded-[5px] bg-brand px-3 text-[11px] font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                              >
                                Jawab
                              </button>
                            </div>
                          ) : (
                            <p className="text-[10px] italic text-ink-muted">Menunggu jawaban Tim E-Proc.</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Aanwijzing Onsite (Step 44 & 44a) + Berita Acara (Step 45) */}
                <div className="space-y-3">
                  <div className="rounded-[6px] border border-border bg-subtle/30 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">Aanwijzing Onsite (Opsional · Step 44a)</span>
                      {pkg.aanwijzingOnsite?.requestorAttended ? (
                        <span className="rounded-[4px] bg-success-bg px-2 py-0.5 text-[10px] font-semibold text-success">
                          Requestor Hadir
                        </span>
                      ) : isRequestor && pkg.status === "UNDANGAN_TERKIRIM" ? (
                        <button
                          type="button"
                          disabled={busy === "REQ_ATTEND"}
                          onClick={() =>
                            void postJson("REQ_ATTEND", { action: "REQUESTOR_ATTEND_AANWIJZING" })
                          }
                          className="rounded-[4px] bg-brand px-2.5 py-1 text-[10px] font-semibold text-brand-fg hover:bg-brand-hover"
                        >
                          Konfirmasi Hadir Onsite
                        </button>
                      ) : null}
                    </div>
                    {isEproc && pkg.status === "UNDANGAN_TERKIRIM" && (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={onsiteNotes}
                          onChange={(e) => setOnsiteNotes(e.target.value)}
                          placeholder="Catatan pelaksanaan aanwijzing onsite (opsional)..."
                          className="w-full rounded-[5px] border border-border bg-panel p-2 text-xs text-ink"
                        />
                        <button
                          type="button"
                          disabled={busy === "ONSITE"}
                          onClick={() =>
                            void postJson("ONSITE", {
                              action: "RECORD_ONSITE_AANWIJZING",
                              location: pkg.invitationSchedule?.onsiteLocation ?? "",
                              notes: onsiteNotes,
                            })
                          }
                          className="h-7 rounded-[5px] border border-border-strong bg-panel px-2.5 text-[11px] font-semibold text-ink hover:bg-subtle"
                        >
                          Simpan Catatan Onsite
                        </button>
                      </div>
                    )}
                    {pkg.aanwijzingOnsite?.notes && (
                      <p className="text-[11px] text-ink-secondary">{pkg.aanwijzingOnsite.notes}</p>
                    )}
                  </div>

                  {/* Step 45: Berita Acara Hasil Aanwijzing */}
                  <div className="rounded-[6px] border border-border bg-subtle/30 p-3.5 space-y-2">
                    <p className="font-semibold text-ink">Step 45 · Berita Acara Hasil Aanwijzing</p>
                    {pkg.aanwijzingMinutes ? (
                      <div className="space-y-1.5 rounded-[5px] border border-success/40 bg-success-bg/30 p-2.5">
                        <p className="text-[11px] font-semibold text-success">
                          Terbit oleh {pkg.aanwijzingMinutes.publishedByName} ·{" "}
                          {formatDateTimeID(pkg.aanwijzingMinutes.publishedAt)}
                        </p>
                        <p className="whitespace-pre-wrap text-ink">{pkg.aanwijzingMinutes.summary}</p>
                        {pkg.aanwijzingMinutes.file && (
                          <a
                            href={`/api/files/${pkg.aanwijzingMinutes.file.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
                          >
                            <DownloadSimple size={12} aria-hidden="true" />
                            <span>{pkg.aanwijzingMinutes.file.originalName}</span>
                          </a>
                        )}
                      </div>
                    ) : isEproc && pkg.status === "UNDANGAN_TERKIRIM" ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={minutesSummary}
                          onChange={(e) => setMinutesSummary(e.target.value)}
                          placeholder="Tulis ringkasan Berita Acara Hasil Aanwijzing..."
                          className="w-full rounded-[5px] border border-border bg-panel p-2 text-xs text-ink"
                        />
                        <input
                          type="file"
                          onChange={(e) => setMinutesFile(e.target.files?.[0] ?? null)}
                          className="block w-full text-[11px] text-ink-secondary file:mr-2 file:rounded-[4px] file:border file:border-border file:bg-panel file:px-2.5 file:py-1 file:text-[11px] file:font-semibold"
                        />
                        <button
                          type="button"
                          disabled={busy === "PUBLISH_MINUTES"}
                          onClick={() => void handlePublishMinutes()}
                          className="h-8 rounded-[5px] bg-brand px-3 text-[11px] font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                        >
                          {busy === "PUBLISH_MINUTES" ? "Menerbitkan..." : "Terbitkan Berita Acara Aanwijzing"}
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-ink-muted">Belum diterbitkan.</p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Step 46–46c: Keputusan Addendum vs Langsung Penerimaan Penawaran */}
            {isEproc &&
              ((pkg.status === "UNDANGAN_TERKIRIM" && Boolean(pkg.aanwijzingMinutes)) ||
                pkg.status === "REVISI_ADDENDUM") && (
                <div className="rounded-[6px] border border-brand/40 bg-brand-subtle/25 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">
                        Step 46 · Apakah RKS/KAK Berubah (Perlu Addendum)?
                      </p>
                      <p className="text-[11px] text-ink-secondary">
                        Jika tidak perlu addendum, langsung buka Penerimaan Penawaran. Jika perlu, ajukan Addendum ke List Approval.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {pkg.status === "UNDANGAN_TERKIRIM" && (
                        <button
                          type="button"
                          disabled={busy === "SKIP_ADDENDUM"}
                          onClick={() =>
                            void postJson("SKIP_ADDENDUM", { action: "SKIP_ADDENDUM_TO_BIDDING" })
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-[5px] bg-success px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                        >
                          <ArrowRight size={13} weight="bold" aria-hidden="true" />
                          <span>Tidak Perlu Addendum → Buka Penawaran</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowAddendumForm((v) => !v)}
                        className="h-8 rounded-[5px] border border-brand bg-panel px-3 text-xs font-semibold text-brand hover:bg-brand-subtle"
                      >
                        {showAddendumForm ? "Tutup Form Addendum" : "Ya, Susun Addendum RKS/KAK"}
                      </button>
                    </div>
                  </div>

                  {pkg.status === "REVISI_ADDENDUM" && pkg.lastRevisionNotes && (
                    <div className="rounded-[5px] border border-danger/40 bg-danger-bg p-2.5 text-xs text-danger">
                      <strong>Catatan Revisi Approver:</strong> {pkg.lastRevisionNotes}
                    </div>
                  )}

                  {showAddendumForm && (
                    <div className="space-y-3 rounded-[6px] border border-border bg-panel p-3.5">
                      <div>
                        <label className="field-label">Uraian Perubahan Addendum *</label>
                        <textarea
                          rows={2}
                          value={addendumNotes}
                          onChange={(e) => setAddendumNotes(e.target.value)}
                          placeholder="Jelaskan pasal RKS/KAK yang berubah hasil aanwijzing..."
                          className="w-full rounded-[5px] border border-border bg-panel p-2 text-xs text-ink"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="field-label">Upload Addendum RKS</label>
                          <input
                            type="file"
                            onChange={(e) => setAddendumRksFile(e.target.files?.[0] ?? null)}
                            className="block w-full text-xs text-ink-secondary"
                          />
                        </div>
                        <div>
                          <label className="field-label">Upload Addendum KAK</label>
                          <input
                            type="file"
                            onChange={(e) => setAddendumKakFile(e.target.files?.[0] ?? null)}
                            className="block w-full text-xs text-ink-secondary"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <label className="field-label">Penyesuaian Batas Upload</label>
                          <input
                            type="datetime-local"
                            value={addBidDeadline}
                            onChange={(e) => setAddBidDeadline(e.target.value)}
                            className="field-control"
                          />
                        </div>
                        <div>
                          <label className="field-label">Buka Admin Baru</label>
                          <input
                            type="datetime-local"
                            value={addAdminOpenAt}
                            onChange={(e) => setAddAdminOpenAt(e.target.value)}
                            className="field-control"
                          />
                        </div>
                        <div>
                          <label className="field-label">Buka Teknis Baru</label>
                          <input
                            type="datetime-local"
                            value={addTechOpenAt}
                            onChange={(e) => setAddTechOpenAt(e.target.value)}
                            className="field-control"
                          />
                        </div>
                        <div>
                          <label className="field-label">Buka Harga Baru</label>
                          <input
                            type="datetime-local"
                            value={addPriceOpenAt}
                            onChange={(e) => setAddPriceOpenAt(e.target.value)}
                            className="field-control"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={busy === "SUBMIT_ADDENDUM"}
                          onClick={() => void handleSubmitAddendum()}
                          className="h-8 rounded-[5px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                        >
                          {busy === "SUBMIT_ADDENDUM" ? "Mengajukan..." : "Ajukan Approval Addendum"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            {pkg.status === "MENUNGGU_APPROVAL_ADDENDUM" && (
              <div className="flex items-center gap-2 rounded-[6px] border border-warning/40 bg-warning-bg p-3 text-xs text-warning">
                <Clock size={16} weight="fill" aria-hidden="true" />
                <span>
                  Addendum RKS/KAK v{pkg.addendumVersion ?? 1} sedang menunggu persetujuan Approver di menu{" "}
                  <strong>List Approval</strong> (Step 46b).
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* BAGIAN E — PENERIMAAN PENAWARAN (Step 47–51)                          */}
      {/* ===================================================================== */}
      {(pkg.status === "PENERIMAAN_PENAWARAN" ||
        pkg.status === "PENAWARAN_DITUTUP" ||
        pkg.status === "EVALUASI_ADMIN" ||
        pkg.status === "EVALUASI_TEKNIS" ||
        pkg.status === "EVALUASI_HARGA" ||
        pkg.status === "REVISI_DOKUMEN_PERSIAPAN" ||
        pkg.status === "SHORTLIST_DITETAPKAN") && (
        <section className="rounded-[6px] border border-border bg-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-brand">
                Bagian E · Penerimaan Penawaran (Terenkripsi / Sealed-Bid)
              </p>
              <h3 className="text-sm font-semibold text-ink">
                Penawaran Masuk Siklus #{cycle}: {bids.length} Vendor (Minimum Metode: {minRequired})
              </h3>
            </div>
            {isEproc && pkg.status === "PENERIMAAN_PENAWARAN" && (
              <button
                type="button"
                disabled={busy === "CLOSE_BID"}
                onClick={() =>
                  void postJson("CLOSE_BID", { action: "CLOSE_BID_SUBMISSION" })
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-[5px] bg-warning px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                <LockSimple size={14} weight="bold" aria-hidden="true" />
                <span>{busy === "CLOSE_BID" ? "Menutup..." : "Tutup Penerimaan Penawaran (Step 51)"}</span>
              </button>
            )}
          </div>

          {bids.length === 0 ? (
            <p className="rounded-[6px] border border-dashed border-border bg-subtle/40 p-4 text-xs text-ink-secondary">
              Belum ada vendor yang mengunggah penawaran pada siklus #{cycle}. Vendor mengunggah penawaran Admin, Teknis &amp; Harga melalui Portal Vendor.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-[6px] border border-border">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                    <th className="px-3 py-2">Vendor</th>
                    <th className="px-3 py-2">Waktu Submit &amp; Seal</th>
                    <th className="px-3 py-2">Dok. Admin</th>
                    <th className="px-3 py-2">Dok. Teknis</th>
                    <th className="px-3 py-2">Dok. Harga</th>
                    <th className="px-3 py-2">Hardcopy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {bids.map((b) => (
                    <tr key={b.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-ink">{b.companyName}</p>
                        <p className="font-mono text-[10px] text-ink-muted">{b.vendorCode}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="text-ink">{formatDateTimeID(b.submittedAt)}</p>
                        <p className="font-mono text-[10px] text-ink-muted">
                          SHA-256: {b.sealedHash.slice(0, 12)}...
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        {pkg.adminOpenedAt ? (
                          <a
                            href={`/api/files/${b.adminDoc.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                          >
                            <LockSimpleOpen size={12} aria-hidden="true" />
                            <span>Unduh Admin</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-ink-muted">
                            <LockSimple size={12} aria-hidden="true" />
                            <span>Terkunci</span>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {pkg.techOpenedAt && b.adminStatus === "LOLOS" ? (
                          <a
                            href={`/api/files/${b.techDoc.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                          >
                            <LockSimpleOpen size={12} aria-hidden="true" />
                            <span>Unduh Teknis</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-ink-muted">
                            <LockSimple size={12} aria-hidden="true" />
                            <span>Terkunci</span>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {pkg.priceOpenedAt && b.adminStatus === "LOLOS" && b.techStatus === "LENGKAP" ? (
                          <div>
                            <a
                              href={`/api/files/${b.priceDoc.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                            >
                              <LockSimpleOpen size={12} aria-hidden="true" />
                              <span>Unduh Harga</span>
                            </a>
                            {b.quotedPrice !== null && (
                              <p className="font-mono text-[10px] font-semibold text-ink">
                                {formatIDR(b.quotedPrice)}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-ink-muted">
                            <LockSimple size={12} aria-hidden="true" />
                            <span>Terkunci</span>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-ink-secondary">
                        {b.hardcopySent ? (
                          <span className="rounded-[4px] bg-success-bg px-1.5 py-0.5 text-[10px] font-semibold text-success">
                            Dikirim{b.hardcopyNotes ? ` (${b.hardcopyNotes})` : ""}
                          </span>
                        ) : (
                          <span className="text-[10px] text-ink-muted">Tidak / Opsional</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* BAGIAN F — EVALUASI & SHORTLIST (Step 52–63)                          */}
      {/* ===================================================================== */}
      {(pkg.status === "PENAWARAN_DITUTUP" ||
        pkg.status === "EVALUASI_ADMIN" ||
        pkg.status === "EVALUASI_TEKNIS" ||
        pkg.status === "EVALUASI_HARGA" ||
        pkg.status === "REVISI_DOKUMEN_PERSIAPAN" ||
        pkg.status === "SHORTLIST_DITETAPKAN") && (
        <section className="rounded-[6px] border border-border bg-panel p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-brand">
                Bagian F · Evaluasi Berjenjang &amp; Penetapan Shortlist (Step 52–63)
              </p>
              <h3 className="text-sm font-semibold text-ink">
                Cek Minimum → Admin (+ Klarifikasi) → Kelengkapan Teknis → Kelengkapan Harga → Shortlist
              </h3>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded-[4px] bg-subtle px-2 py-0.5 font-mono text-ink-secondary">
                Min. Skor Admin: <strong>{minAdminScore}</strong>
              </span>
              <span className="rounded-[4px] bg-subtle px-2 py-0.5 font-mono text-ink-secondary">
                Min. Peserta Metode: <strong>{minRequired}</strong>
              </span>
            </div>
          </div>

          {/* Step 52 & 53: Penawaran Ditutup -> Cek Minimum & Buka Dokumen Admin */}
          {pkg.status === "PENAWARAN_DITUTUP" && isEproc && (
            <div className="rounded-[6px] border border-border bg-subtle/40 p-4 space-y-3">
              {bids.length >= minRequired ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-success">
                      Step 52 Terpenuhi: {bids.length} penawaran masuk (min. {minRequired}).
                    </p>
                    <p className="text-[11px] text-ink-secondary">
                      Buka segel dokumen Administrasi sesuai jadwal untuk memulai pemeriksaan administrasi.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy === "OPEN_ADMIN"}
                    onClick={() =>
                      void postJson("OPEN_ADMIN", { action: "CHECK_MIN_BIDS_AND_OPEN_ADMIN" })
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                  >
                    <LockSimpleOpen size={15} weight="bold" aria-hidden="true" />
                    <span>Buka Dokumen Administrasi (Step 53)</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-start gap-2 text-danger">
                    <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
                    <p>
                      <strong>Step 52 Tidak Terpenuhi:</strong> Penawaran masuk ({bids.length}) kurang dari minimum metode ({minRequired}). Lanjut ke <strong>Fase Revisi Dokumen Persiapan Pengadaan</strong>.
                    </p>
                  </div>
                  <input
                    type="text"
                    value={prepRevReason}
                    onChange={(e) => setPrepRevReason(e.target.value)}
                    placeholder="Alasan / catatan masuk Fase Revisi Dokumen Persiapan..."
                    className="field-control"
                  />
                  <button
                    type="button"
                    disabled={busy === "PREP_REV_52"}
                    onClick={() =>
                      void postJson("PREP_REV_52", {
                        action: "CHECK_MIN_BIDS_AND_OPEN_ADMIN",
                        triggerPrepRevision: true,
                        reason: prepRevReason,
                      })
                    }
                    className="h-8 rounded-[5px] bg-danger px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    Lanjut ke Fase Revisi Dokumen Persiapan (Step 52)
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Step 54–56b: Evaluasi Administrasi + Klarifikasi */}
          {pkg.status === "EVALUASI_ADMIN" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-ink">
                  Step 54–56 · Evaluasi Administrasi ({adminPassedBids.length}/{bids.length} Lolos Admin)
                </p>
                {isEproc && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy === "OPEN_TECH"}
                      onClick={() => void postJson("OPEN_TECH", { action: "OPEN_TECH_DOCS" })}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[5px] bg-brand px-3 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                    >
                      <LockSimpleOpen size={13} weight="bold" aria-hidden="true" />
                      <span>Buka Dokumen Teknis (Step 57)</span>
                    </button>
                    {adminPassedBids.length < minRequired &&
                      bids.every((b) => b.adminStatus === "LOLOS" || b.adminStatus === "GUGUR") && (
                        <button
                          type="button"
                          disabled={busy === "REV_ADMIN_0"}
                          onClick={() =>
                            void postJson("REV_ADMIN_0", {
                              action: "ESTABLISH_SHORTLIST",
                              triggerPrepRevision: true,
                              notes: "Peserta lolos administrasi kurang dari minimum metode.",
                            })
                          }
                          className="h-8 rounded-[5px] bg-danger px-3 text-xs font-semibold text-white"
                        >
                          Lanjut ke Fase Revisi Dokumen Persiapan
                        </button>
                      )}
                  </div>
                )}
              </div>

              {bids.map((b: ProcurementBidRecord) => {
                const scoreVal = adminScores[b.id] ?? (b.adminScore !== null ? String(b.adminScore) : "");
                const scoreNum = scoreVal.trim() !== "" ? Number(scoreVal) : Number.NaN;
                const belowMin = Number.isFinite(scoreNum) && scoreNum < minAdminScore;

                return (
                  <div key={b.id} className="rounded-[6px] border border-border bg-subtle/30 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink">{b.companyName}</p>
                        <a
                          href={`/api/files/${b.adminDoc.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline"
                        >
                          <DownloadSimple size={12} aria-hidden="true" />
                          <span>{b.adminDoc.originalName}</span>
                        </a>
                      </div>
                      <span
                        className={`rounded-[4px] px-2 py-0.5 text-[10px] font-semibold ${
                          b.adminStatus === "LOLOS"
                            ? "bg-success-bg text-success"
                            : b.adminStatus === "GUGUR"
                              ? "bg-danger-bg text-danger"
                              : b.adminStatus === "KLARIFIKASI"
                                ? "bg-warning-bg text-warning"
                                : "bg-subtle text-ink-secondary"
                        }`}
                      >
                        {b.adminStatus}
                        {b.adminScore !== null ? ` (Skor: ${b.adminScore})` : ""}
                      </span>
                    </div>

                    {b.clarifications.length > 0 && (
                      <div className="space-y-1.5 rounded-[5px] border border-warning/35 bg-warning-bg/25 p-2.5 text-[11px]">
                        <p className="font-semibold text-warning">Riwayat Klarifikasi Administrasi:</p>
                        {b.clarifications.map((c) => (
                          <div key={c.id} className="border-t border-warning/20 pt-1.5">
                            <p className="text-ink">
                              <strong>Permintaan:</strong> {c.requestNotes} (batas: {formatDateTimeID(c.deadline)})
                            </p>
                            {c.respondedAt ? (
                              <p className="mt-0.5 text-success">
                                <strong>Tanggapan Vendor ({formatDateTimeID(c.respondedAt)}):</strong> {c.responseText}
                                {c.responseFile && (
                                  <>
                                    {" · "}
                                    <a
                                      href={`/api/files/${c.responseFile.id}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="font-semibold text-brand underline"
                                    >
                                      {c.responseFile.originalName}
                                    </a>
                                  </>
                                )}
                              </p>
                            ) : (
                              <p className="italic text-ink-muted">Menunggu tanggapan vendor...</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {isEproc && b.adminStatus !== "GUGUR" && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            step="0.01"
                            value={scoreVal}
                            onChange={(e) =>
                              setAdminScores((prev) => ({ ...prev, [b.id]: e.target.value }))
                            }
                            placeholder={`Skor (min ${minAdminScore})`}
                            className="field-control h-8 font-mono text-xs"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <input
                            type="text"
                            value={adminNotesMap[b.id] ?? b.adminNotes ?? ""}
                            onChange={(e) =>
                              setAdminNotesMap((prev) => ({ ...prev, [b.id]: e.target.value }))
                            }
                            placeholder="Catatan evaluasi / poin klarifikasi / alasan gugur..."
                            className="field-control h-8 text-xs"
                          />
                        </div>
                        {belowMin ? (
                          <>
                            <div className="sm:col-span-2">
                              <input
                                type="datetime-local"
                                value={clarDeadlines[b.id] ?? futureLocalInput(2)}
                                onChange={(e) =>
                                  setClarDeadlines((prev) => ({ ...prev, [b.id]: e.target.value }))
                                }
                                className="field-control h-8 text-[11px]"
                              />
                            </div>
                            <div className="flex gap-1.5 sm:col-span-3">
                              <button
                                type="button"
                                disabled={busy === `ADM_CL_${b.id}`}
                                onClick={() =>
                                  void postJson(`ADM_CL_${b.id}`, {
                                    action: "EVALUATE_BID_ADMIN",
                                    bidId: b.id,
                                    adminScore: scoreNum,
                                    notes: adminNotesMap[b.id] ?? "",
                                    failAction: "KLARIFIKASI",
                                    clarificationDeadline: clarDeadlines[b.id] ?? futureLocalInput(2),
                                  })
                                }
                                className="h-8 flex-1 rounded-[5px] bg-warning px-2 text-[11px] font-semibold text-white"
                              >
                                Klarifikasi
                              </button>
                              <button
                                type="button"
                                disabled={busy === `ADM_GG_${b.id}`}
                                onClick={() =>
                                  void postJson(`ADM_GG_${b.id}`, {
                                    action: "EVALUATE_BID_ADMIN",
                                    bidId: b.id,
                                    adminScore: scoreNum,
                                    notes: adminNotesMap[b.id] ?? "",
                                    failAction: "GUGUR",
                                  })
                                }
                                className="h-8 flex-1 rounded-[5px] bg-danger px-2 text-[11px] font-semibold text-white"
                              >
                                Gugur
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="sm:col-span-5 flex justify-end">
                            <button
                              type="button"
                              disabled={busy === `ADM_OK_${b.id}` || !Number.isFinite(scoreNum)}
                              onClick={() =>
                                void postJson(`ADM_OK_${b.id}`, {
                                  action: "EVALUATE_BID_ADMIN",
                                  bidId: b.id,
                                  adminScore: scoreNum,
                                  notes: adminNotesMap[b.id] ?? "",
                                })
                              }
                              className="h-8 rounded-[5px] bg-success px-3 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                            >
                              Simpan Nilai (Lolos Admin)
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Step 57–58a: Pemeriksaan Kelengkapan Dokumen Teknis */}
          {pkg.status === "EVALUASI_TEKNIS" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-ink">
                  Step 57–58 · Kelengkapan Dokumen Teknis ({techPassedBids.length}/{adminPassedBids.length} Lengkap)
                </p>
                {isEproc && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy === "OPEN_PRICE"}
                      onClick={() => void postJson("OPEN_PRICE", { action: "OPEN_PRICE_DOCS" })}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[5px] bg-brand px-3 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                    >
                      <LockSimpleOpen size={13} weight="bold" aria-hidden="true" />
                      <span>Buka Dokumen Harga (Step 59)</span>
                    </button>
                    {techPassedBids.length < minRequired &&
                      adminPassedBids.every((b) => b.techStatus !== "PENDING") && (
                        <button
                          type="button"
                          disabled={busy === "REV_TECH_0"}
                          onClick={() =>
                            void postJson("REV_TECH_0", {
                              action: "ESTABLISH_SHORTLIST",
                              triggerPrepRevision: true,
                              notes: "Peserta lolos kelengkapan teknis kurang dari minimum metode.",
                            })
                          }
                          className="h-8 rounded-[5px] bg-danger px-3 text-xs font-semibold text-white"
                        >
                          Lanjut ke Fase Revisi Dokumen Persiapan
                        </button>
                      )}
                  </div>
                )}
              </div>

              {adminPassedBids.map((b) => (
                <div key={b.id} className="rounded-[6px] border border-border bg-subtle/30 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">{b.companyName}</p>
                      <a
                        href={`/api/files/${b.techDoc.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline"
                      >
                        <DownloadSimple size={12} aria-hidden="true" />
                        <span>{b.techDoc.originalName}</span>
                      </a>
                    </div>
                    <span
                      className={`rounded-[4px] px-2 py-0.5 text-[10px] font-semibold ${
                        b.techStatus === "LENGKAP"
                          ? "bg-success-bg text-success"
                          : b.techStatus === "GUGUR"
                            ? "bg-danger-bg text-danger"
                            : "bg-subtle text-ink-secondary"
                      }`}
                    >
                      {b.techStatus}
                    </span>
                  </div>
                  {isEproc && (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={techNotesMap[b.id] ?? b.techNotes ?? ""}
                        onChange={(e) =>
                          setTechNotesMap((prev) => ({ ...prev, [b.id]: e.target.value }))
                        }
                        placeholder="Catatan pemeriksaan teknis / alasan gugur..."
                        className="field-control h-8 flex-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy === `T_OK_${b.id}`}
                        onClick={() =>
                          void postJson(`T_OK_${b.id}`, {
                            action: "EVALUATE_BID_TECH",
                            bidId: b.id,
                            result: "LENGKAP",
                            notes: techNotesMap[b.id] ?? "",
                          })
                        }
                        className="h-8 rounded-[5px] bg-success px-3 text-[11px] font-semibold text-white"
                      >
                        Lengkap
                      </button>
                      <button
                        type="button"
                        disabled={busy === `T_GG_${b.id}`}
                        onClick={() =>
                          void postJson(`T_GG_${b.id}`, {
                            action: "EVALUATE_BID_TECH",
                            bidId: b.id,
                            result: "GUGUR",
                            notes: techNotesMap[b.id] ?? "",
                          })
                        }
                        className="h-8 rounded-[5px] bg-danger px-3 text-[11px] font-semibold text-white"
                      >
                        Gugur
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Step 59–63: Pemeriksaan Kelengkapan Dokumen Harga & Penetapan Shortlist */}
          {pkg.status === "EVALUASI_HARGA" && (
            <div className="space-y-3">
              <p className="font-semibold text-ink">
                Step 59–62 · Kelengkapan Dokumen Harga &amp; Penetapan Shortlist ({qualifiedBids.length}/{techPassedBids.length} Lolos Lengkap)
              </p>

              {techPassedBids.map((b) => (
                <div key={b.id} className="rounded-[6px] border border-border bg-subtle/30 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">{b.companyName}</p>
                      <div className="flex flex-wrap items-center gap-3">
                        <a
                          href={`/api/files/${b.priceDoc.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline"
                        >
                          <DownloadSimple size={12} aria-hidden="true" />
                          <span>{b.priceDoc.originalName}</span>
                        </a>
                        {b.quotedPrice !== null && (
                          <span className="font-mono text-[11px] font-semibold text-ink">
                            Penawaran: {formatIDR(b.quotedPrice)}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`rounded-[4px] px-2 py-0.5 text-[10px] font-semibold ${
                        b.priceStatus === "LENGKAP"
                          ? "bg-success-bg text-success"
                          : b.priceStatus === "GUGUR"
                            ? "bg-danger-bg text-danger"
                            : "bg-subtle text-ink-secondary"
                      }`}
                    >
                      {b.priceStatus}
                    </span>
                  </div>
                  {isEproc && (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={priceNotesMap[b.id] ?? b.priceNotes ?? ""}
                        onChange={(e) =>
                          setPriceNotesMap((prev) => ({ ...prev, [b.id]: e.target.value }))
                        }
                        placeholder="Catatan dokumen harga / alasan gugur..."
                        className="field-control h-8 flex-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy === `P_OK_${b.id}`}
                        onClick={() =>
                          void postJson(`P_OK_${b.id}`, {
                            action: "EVALUATE_BID_PRICE",
                            bidId: b.id,
                            result: "LENGKAP",
                            notes: priceNotesMap[b.id] ?? "",
                          })
                        }
                        className="h-8 rounded-[5px] bg-success px-3 text-[11px] font-semibold text-white"
                      >
                        Lengkap
                      </button>
                      <button
                        type="button"
                        disabled={busy === `P_GG_${b.id}`}
                        onClick={() =>
                          void postJson(`P_GG_${b.id}`, {
                            action: "EVALUATE_BID_PRICE",
                            bidId: b.id,
                            result: "GUGUR",
                            notes: priceNotesMap[b.id] ?? "",
                          })
                        }
                        className="h-8 rounded-[5px] bg-danger px-3 text-[11px] font-semibold text-white"
                      >
                        Gugur
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {isEproc && techPassedBids.every((b) => b.priceStatus !== "PENDING") && (
                <div className="rounded-[6px] border border-brand/40 bg-brand-subtle/25 p-4 space-y-2.5">
                  {qualifiedBids.length >= minRequired ? (
                    <>
                      <p className="font-semibold text-success">
                        Step 61 Terpenuhi: {qualifiedBids.length} peserta lolos lengkap (min. {minRequired}). Siap tetapkan Shortlist!
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={shortlistNotes}
                          onChange={(e) => setShortlistNotes(e.target.value)}
                          placeholder="Catatan penetapan shortlist (opsional)..."
                          className="field-control h-9 flex-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy === "SHORTLIST"}
                          onClick={() =>
                            void postJson("SHORTLIST", {
                              action: "ESTABLISH_SHORTLIST",
                              notes: shortlistNotes,
                            })
                          }
                          className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-success px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                        >
                          <SealCheck size={15} weight="bold" aria-hidden="true" />
                          <span>Tetapkan Shortlist (Step 62–63)</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-danger">
                        Step 61 Tidak Terpenuhi: Peserta lolos lengkap ({qualifiedBids.length}) kurang dari minimum metode ({minRequired}).
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={prepRevReason}
                          onChange={(e) => setPrepRevReason(e.target.value)}
                          placeholder="Alasan masuk Fase Revisi Dokumen Persiapan..."
                          className="field-control h-9 flex-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy === "PREP_REV_61"}
                          onClick={() =>
                            void postJson("PREP_REV_61", {
                              action: "ESTABLISH_SHORTLIST",
                              triggerPrepRevision: true,
                              notes: prepRevReason,
                            })
                          }
                          className="h-9 rounded-[6px] bg-danger px-4 text-xs font-semibold text-white"
                        >
                          Lanjut ke Fase Revisi Dokumen Persiapan (Step 61)
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Fase Revisi Dokumen Persiapan Pengadaan -> Loop kembali ke Step 37 */}
          {pkg.status === "REVISI_DOKUMEN_PERSIAPAN" && (
            <div className="rounded-[6px] border border-danger/40 bg-danger-bg/30 p-4 space-y-3">
              <div className="flex items-start gap-2 text-danger">
                <WarningCircle size={18} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Fase Revisi Dokumen Persiapan Pengadaan</p>
                  <p className="mt-0.5 text-ink-secondary">
                    {pkg.prepRevisionHistory?.[0]?.reason ??
                      "Jumlah penawaran / peserta lolos belum memenuhi minimum sesuai metode."}
                  </p>
                </div>
              </div>
              {isEproc && (
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={prepRevDoneNotes}
                    onChange={(e) => setPrepRevDoneNotes(e.target.value)}
                    placeholder="Catat hasil revisi dokumen persiapan sebelum mengulang undangan..."
                    className="field-control h-9 flex-1 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy === "DONE_PREP_REV"}
                    onClick={() =>
                      void postJson("DONE_PREP_REV", {
                        action: "COMPLETE_PREP_REVISION",
                        notes: prepRevDoneNotes,
                      })
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50"
                  >
                    <ArrowRight size={14} weight="bold" aria-hidden="true" />
                    <span>Selesai Revisi → Kembali ke Step 37 (Siap Undang Vendor)</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Step 63 — END: Shortlist Ditetapkan */}
          {pkg.status === "SHORTLIST_DITETAPKAN" && (
            <div className="rounded-[8px] border border-success/50 bg-success-bg/35 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-success">
                  <CheckCircle size={20} weight="fill" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold text-ink">
                      Shortlist Ditetapkan — Lanjut ke Tahap Penilaian Teknis
                    </p>
                    <p className="text-[11px] text-ink-secondary">
                      Ditetapkan oleh {pkg.shortlistEstablishedByName ?? "-"} pada{" "}
                      {pkg.shortlistEstablishedAt ? formatDateTimeID(pkg.shortlistEstablishedAt) : "-"}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-success px-3 py-1 text-[11px] font-bold text-white">
                  <UsersThree size={14} weight="bold" aria-hidden="true" />
                  <span>{bids.filter((b) => b.shortlisted).length} Vendor Shortlist</span>
                </span>
              </div>
              {pkg.shortlistNotes && (
                <p className="text-xs text-ink-secondary">Catatan: {pkg.shortlistNotes}</p>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {bids
                  .filter((b) => b.shortlisted)
                  .map((b) => (
                    <div
                      key={b.id}
                      className="rounded-[6px] border border-success/40 bg-panel p-3 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-semibold text-ink">{b.companyName}</p>
                        <p className="font-mono text-[10px] text-ink-muted">
                          {b.vendorCode} · Skor Admin: {b.adminScore ?? "-"}
                        </p>
                      </div>
                      {b.quotedPrice !== null && (
                        <p className="font-mono text-xs font-bold text-brand">
                          {formatIDR(b.quotedPrice)}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
