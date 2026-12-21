"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle, DownloadSimple, WarningCircle } from "@phosphor-icons/react";
import {
  VENDOR_REVISION_FIELD_GROUPS,
  formatRevisionFieldLabel,
} from "@/config/vendor-revision-fields";
import { formatDateTimeID } from "@/lib/format";

interface VendorDoc {
  id: string;
  docType: string;
  originalName: string;
  sizeBytes: number;
  revisionNo: number;
}

interface VendorReview {
  id: string;
  reviewerName: string;
  decision: string;
  highlightedFields: string[];
  notes: string;
  reviewedAt: string;
}

interface VendorReg {
  id: string;
  companyName: string;
  businessEntityType: string;
  categories: string[];
  address: string;
  city: string;
  province: string;
  phone: string;
  picName: string;
  picTitle: string;
  picPhone: string;
  email: string;
  nib: string;
  npwp: string;
  deedNumber: string;
  deedDate: string;
  status: "WAITING_VERIFICATION" | "NEED_REVISION" | "APPROVED" | "REJECTED";
  submissionCount: number;
  documents: VendorDoc[];
  reviews: VendorReview[];
  createdAt: string;
}

interface ActiveVendor {
  id: string;
  vendorCode: string;
  companyName: string;
  businessEntityType: string;
  categories: string[];
  email: string;
  nib: string;
  npwp: string;
  status: string;
  createdAt: string;
}

function statusLabel(status: VendorReg["status"]) {
  switch (status) {
    case "WAITING_VERIFICATION":
      return { text: "Menunggu Verifikasi", cls: "bg-warning-bg text-warning" };
    case "NEED_REVISION":
      return { text: "Perlu Revisi", cls: "bg-warning-bg text-warning" };
    case "APPROVED":
      return { text: "Disetujui", cls: "bg-success-bg text-success" };
    case "REJECTED":
      return { text: "Ditolak", cls: "bg-danger-bg text-danger" };
  }
}

export function VendorManagementConsole() {
  const [tab, setTab] = useState<"registrations" | "active">("registrations");
  const [registrations, setRegistrations] = useState<VendorReg[]>([]);
  const [vendors, setVendors] = useState<ActiveVendor[]>([]);
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Decision panel states
  const [decisionMode, setDecisionMode] = useState<"APPROVED" | "NEED_REVISION" | "REJECTED" | null>(null);
  const [highlightedFields, setHighlightedFields] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/vendor/registrations", { cache: "no-store" });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        userRoles?: string[];
        registrations?: VendorReg[];
        vendors?: ActiveVendor[];
      };
      if (!res.ok || !json.ok) {
        setError(json.error ?? "Gagal memuat data vendor.");
        return;
      }
      setUserRoles(json.userRoles ?? []);
      setRegistrations(json.registrations ?? []);
      setVendors(json.vendors ?? []);
    } catch {
      setError("Tidak dapat menghubungi server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selected = registrations.find((r) => r.id === selectedId) ?? null;
  const isSuperAdmin = userRoles.includes("SUPER_ADMIN");

  const handleAdminDeleteVendorRecord = async (
    entityType: "VENDOR" | "VENDOR_REGISTRATION",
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
      setNotice({ type: "err", text: j.error ?? "Gagal menghapus data vendor." });
      return;
    }
    setSelectedId(null);
    setNotice({ type: "ok", text: j.message ?? "Data vendor berhasil dihapus." });
    await loadData();
  };

  const handleAdminEditVendor = async (v: ActiveVendor) => {
    const nextName = window.prompt(`Ubah Nama Perusahaan (${v.vendorCode}):`, v.companyName);
    if (nextName === null) return;
    const nextStatus = window.prompt(
      `Ubah Status Vendor (ACTIVE / SUSPENDED / BLACKLISTED):`,
      v.status,
    );
    if (nextStatus === null) return;
    setNotice(null);
    const res = await fetch("/api/admin/records", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entityType: "VENDOR",
        id: v.id,
        payload: {
          companyName: nextName.trim() || v.companyName,
          status: nextStatus.trim().toUpperCase(),
        },
      }),
    });
    const j = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !j.ok) {
      setNotice({ type: "err", text: j.error ?? "Gagal mengubah data vendor." });
      return;
    }
    setNotice({ type: "ok", text: j.message ?? "Data vendor diperbarui." });
    await loadData();
  };

  const filteredRegs = registrations.filter((r) => {
    const matchStatus = statusFilter === "ALL" || r.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      r.companyName.toLowerCase().includes(q) ||
      r.nib.includes(q) ||
      r.npwp.includes(q) ||
      r.email.toLowerCase().includes(q);
    return matchStatus && matchQ;
  });

  const handleSubmitDecision = async () => {
    if (!selected || !decisionMode) return;
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/vendor/registrations/${selected.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: decisionMode,
          notes,
          highlightedFields,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal memproses keputusan." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Keputusan verifikasi tersimpan." });
      setDecisionMode(null);
      setHighlightedFields([]);
      setNotes("");
      await loadData();
    } catch {
      setNotice({ type: "err", text: "Gagal terhubung ke server." });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-ink-secondary">Memuat data registrasi dan vendor aktif...</p>;
  }

  if (error) {
    return (
      <div className="rounded-[6px] border border-danger/40 bg-danger-bg p-5 text-sm text-danger">
        <p className="font-semibold">Gagal Memuat Data Vendor</p>
        <p className="mt-1">{error}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Vendor Management &amp; Validasi Registrasi
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Review pendaftaran calon vendor oleh Tim E-Proc serta pengelolaan database penyedia aktif.
        </p>
      </div>

      {notice && (
        <div
          role={notice.type === "err" ? "alert" : "status"}
          className={
            notice.type === "err"
              ? "flex items-center gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger"
              : "flex items-center gap-2 rounded-[6px] border border-success/40 bg-success-bg px-4 py-3 text-sm text-success"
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

      <div role="tablist" className="tab-strip">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "registrations"}
          onClick={() => setTab("registrations")}
          className="tab-btn"
        >
          Validasi Registrasi ({registrations.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "active"}
          onClick={() => setTab("active")}
          className="tab-btn"
        >
          Database Vendor Aktif ({vendors.length})
        </button>
      </div>

      {tab === "registrations" ? (
        <div className="space-y-6">
          {/* Filter Bar Berlabel */}
          <div className="surface-card grid grid-cols-1 gap-4 p-4 sm:grid-cols-12">
            <div className="sm:col-span-8">
              <label htmlFor="vm-search" className="field-label">Pencarian Calon Vendor</label>
              <input
                id="vm-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama perusahaan, NIB, NPWP, atau email..."
                className="field-control-sm placeholder:text-ink-muted"
              />
            </div>
            <div className="sm:col-span-4">
              <label htmlFor="vm-status" className="field-label">Status Registrasi</label>
              <select
                id="vm-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="field-control-sm"
              >
                <option value="ALL">Semua Status</option>
                <option value="WAITING_VERIFICATION">Menunggu Verifikasi</option>
                <option value="NEED_REVISION">Perlu Revisi</option>
                <option value="APPROVED">Disetujui</option>
                <option value="REJECTED">Ditolak</option>
              </select>
            </div>
          </div>

          {/* Table */}
          <section className="surface-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                    <th className="px-4 py-2.5">Tanggal Submit</th>
                    <th className="px-4 py-2.5">Perusahaan</th>
                    <th className="px-4 py-2.5">NIB / NPWP</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredRegs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-sm text-ink-secondary">
                        Belum ada pendaftaran vendor yang masuk. Calon penyedia dapat mendaftar melalui tombol Registrasi Vendor di halaman Login (/vendor-register).
                      </td>
                    </tr>
                  ) : (
                    filteredRegs.map((reg) => {
                      const badge = statusLabel(reg.status);
                      return (
                        <tr
                          key={reg.id}
                          className={selectedId === reg.id ? "bg-brand-subtle/60" : "hover:bg-subtle/60"}
                        >
                          <td className="px-4 py-3 font-mono text-xs text-ink-secondary whitespace-nowrap">
                            {formatDateTimeID(reg.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-ink">
                              {reg.businessEntityType} {reg.companyName}
                            </p>
                            <p className="text-xs text-ink-muted">{reg.email}</p>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-ink-secondary">
                            <div>NIB: {reg.nib}</div>
                            <div>NPWP: {reg.npwp}</div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`inline-flex rounded-[4px] px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>
                              {badge.text}
                            </span>
                            {reg.submissionCount > 1 && (
                              <span className="ml-1.5 font-mono text-[11px] text-ink-muted">
                                (Rev #{reg.submissionCount})
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedId(reg.id);
                                  setDecisionMode(null);
                                  setHighlightedFields([]);
                                  setNotes("");
                                }}
                                className="text-xs font-semibold text-brand hover:underline"
                              >
                                {reg.status === "WAITING_VERIFICATION" ? "Review" : "Detail"}
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleAdminDeleteVendorRecord(
                                      "VENDOR_REGISTRATION",
                                      reg.id,
                                      `Registrasi ${reg.companyName}`,
                                    )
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

          {/* Split-Pane Detail & Panel Keputusan Tim E-Proc (DESIGN.md RHYTHM 2) */}
          {selected && (
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-5 rounded-[6px] border border-border bg-panel p-5 lg:col-span-8">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
                  <div>
                    <h2 className="text-lg font-semibold text-ink">
                      {selected.businessEntityType} {selected.companyName}
                    </h2>
                    <p className="text-xs text-ink-secondary">
                      Bidang usaha: {selected.categories.join(", ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="text-xs font-medium text-ink-secondary hover:text-ink"
                  >
                    Tutup Detail
                  </button>
                </div>

                <dl className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="font-semibold text-ink-muted">Alamat</dt>
                    <dd className="mt-0.5 text-ink">
                      {selected.address}, {selected.city}, {selected.province}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-ink-muted">Kontak PIC</dt>
                    <dd className="mt-0.5 text-ink">
                      {selected.picName} ({selected.picTitle}) - {selected.picPhone}
                    </dd>
                    <dd className="font-mono text-ink-secondary">{selected.email}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-ink-muted">NIB &amp; NPWP</dt>
                    <dd className="mt-0.5 font-mono text-ink">NIB: {selected.nib}</dd>
                    <dd className="font-mono text-ink">NPWP: {selected.npwp}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-ink-muted">Akta Perusahaan</dt>
                    <dd className="mt-0.5 text-ink">
                      No. {selected.deedNumber} (Tanggal: {selected.deedDate})
                    </dd>
                  </div>
                </dl>

                <div className="border-t border-border pt-4">
                  <h3 className="text-xs font-semibold text-ink-muted">Dokumen Legalitas Terunggah</h3>
                  <ul className="mt-2 divide-y divide-border text-xs">
                    {selected.documents.map((doc) => (
                      <li key={doc.id} className="flex items-center justify-between py-2">
                        <div>
                          <span className="font-mono font-semibold text-brand">{doc.docType}</span>
                          <span className="ml-2 text-ink">{doc.originalName}</span>
                          <span className="ml-2 text-ink-muted">
                            ({Math.max(1, Math.round(doc.sizeBytes / 1024))} KB, Rev #{doc.revisionNo})
                          </span>
                        </div>
                        <a
                          href={`/api/files/${doc.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
                        >
                          <DownloadSimple size={14} aria-hidden="true" />
                          <span>Lihat</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>

                {selected.reviews.length > 0 && (
                  <div className="border-t border-border pt-4">
                    <h3 className="text-xs font-semibold text-ink-muted">Riwayat Review</h3>
                    <ul className="mt-2 space-y-2 text-xs">
                      {selected.reviews.map((rev) => (
                        <li key={rev.id} className="rounded-[4px] border border-border bg-subtle p-3">
                          <div className="flex justify-between font-semibold text-ink">
                            <span>{rev.decision} oleh {rev.reviewerName}</span>
                            <span className="font-mono font-normal text-ink-muted">
                              {formatDateTimeID(rev.reviewedAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-ink-secondary">{rev.notes}</p>
                          {rev.highlightedFields && rev.highlightedFields.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {rev.highlightedFields.map((f) => (
                                <span
                                  key={f}
                                  className="rounded-[4px] bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning"
                                >
                                  {formatRevisionFieldLabel(f)}
                                </span>
                              ))}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Panel Kanan Sticky: Keputusan Tim E-Proc */}
              <aside className="h-fit rounded-[6px] border border-border bg-panel p-5 lg:sticky lg:top-6 lg:col-span-4">
                <h3 className="text-sm font-semibold text-ink">Panel Keputusan Verifikasi</h3>
                {selected.status !== "WAITING_VERIFICATION" ? (
                  <p className="mt-2 text-xs text-ink-secondary">
                    Registrasi ini sudah diproses dengan status{" "}
                    <span className="font-semibold text-ink">{statusLabel(selected.status).text}</span>.
                  </p>
                ) : (
                  <div className="mt-4 space-y-4">
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setDecisionMode("APPROVED")}
                        className={
                          decisionMode === "APPROVED"
                            ? "h-9 rounded-[4px] bg-success px-2 text-xs font-semibold text-white"
                            : "h-9 rounded-[4px] border border-border-strong bg-panel px-2 text-xs font-semibold text-success hover:bg-success-bg"
                        }
                      >
                        Setujui
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecisionMode("NEED_REVISION")}
                        className={
                          decisionMode === "NEED_REVISION"
                            ? "h-9 rounded-[4px] bg-warning px-2 text-xs font-semibold text-white"
                            : "h-9 rounded-[4px] border border-border-strong bg-panel px-2 text-xs font-semibold text-warning hover:bg-warning-bg"
                        }
                      >
                        Revisi
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecisionMode("REJECTED")}
                        className={
                          decisionMode === "REJECTED"
                            ? "h-9 rounded-[4px] bg-danger px-2 text-xs font-semibold text-white"
                            : "h-9 rounded-[4px] border border-border-strong bg-panel px-2 text-xs font-semibold text-danger hover:bg-danger-bg"
                        }
                      >
                        Tolak
                      </button>
                    </div>

                    {decisionMode === "NEED_REVISION" && (
                      <div className="space-y-3 rounded-[8px] border border-border bg-subtle/60 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-ink">
                            Checklist Field yang Perlu Direvisi
                          </p>
                          <span className="rounded-[4px] bg-warning-bg px-2 py-0.5 font-mono text-[11px] font-semibold text-warning">
                            {highlightedFields.length} dipilih
                          </span>
                        </div>
                        <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
                          {VENDOR_REVISION_FIELD_GROUPS.map((group) => {
                            const groupKeys = group.fields.map((f) => f.key);
                            const allSelected = groupKeys.every((k) =>
                              highlightedFields.includes(k),
                            );
                            return (
                              <fieldset
                                key={group.groupKey}
                                className="space-y-1.5 rounded-[6px] border border-border bg-panel p-2.5"
                              >
                                <div className="flex items-center justify-between border-b border-border pb-1.5">
                                  <legend className="text-[11px] font-semibold text-ink">
                                    {group.groupLabel}
                                  </legend>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (allSelected) {
                                        setHighlightedFields((prev) =>
                                          prev.filter((x) => !groupKeys.includes(x)),
                                        );
                                      } else {
                                        setHighlightedFields((prev) =>
                                          Array.from(new Set([...prev, ...groupKeys])),
                                        );
                                      }
                                    }}
                                    className="text-[10px] font-semibold text-brand hover:underline"
                                  >
                                    {allSelected ? "Hapus Semua" : "Pilih Semua"}
                                  </button>
                                </div>
                                <div className="grid grid-cols-1 gap-1 pt-0.5">
                                  {group.fields.map((field) => {
                                    const checked = highlightedFields.includes(field.key);
                                    return (
                                      <label
                                        key={field.key}
                                        className={
                                          checked
                                            ? "flex items-center gap-2 rounded-[4px] bg-warning-bg/70 px-2 py-1 text-xs font-semibold text-warning"
                                            : "flex items-center gap-2 rounded-[4px] px-2 py-1 text-xs text-ink-secondary hover:bg-subtle"
                                        }
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={(e) => {
                                            if (e.target.checked) {
                                              setHighlightedFields((p) => [...p, field.key]);
                                            } else {
                                              setHighlightedFields((p) =>
                                                p.filter((x) => x !== field.key),
                                              );
                                            }
                                          }}
                                        />
                                        <span>{field.label}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </fieldset>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {decisionMode && (
                      <div>
                        <label htmlFor="verif-notes" className="mb-1 block text-xs font-semibold text-ink">
                          {decisionMode === "APPROVED"
                            ? "Catatan Persetujuan (Opsional)"
                            : decisionMode === "NEED_REVISION"
                              ? "Penjelasan Revisi (Wajib, min 10 karakter)"
                              : "Alasan Penolakan (Wajib, min 10 karakter)"}
                        </label>
                        <textarea
                          id="verif-notes"
                          rows={4}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Tuliskan catatan jelas untuk dikirim ke email vendor..."
                          className="w-full rounded-[4px] border border-border-strong bg-panel p-2.5 text-xs text-ink placeholder:text-ink-muted"
                        />
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleSubmitDecision()}
                          className="mt-3 h-10 w-full rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-60"
                        >
                          {submitting ? "Memproses..." : `Konfirmasi ${decisionMode}`}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </aside>
            </section>
          )}
        </div>
      ) : (
        <section className="rounded-[6px] border border-border bg-panel">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                  <th className="px-4 py-2.5">Kode Vendor</th>
                  <th className="px-4 py-2.5">Perusahaan</th>
                  <th className="px-4 py-2.5">NIB / NPWP</th>
                  <th className="px-4 py-2.5">Bidang Usaha</th>
                  <th className="px-4 py-2.5">Status</th>
                  {isSuperAdmin && <th className="px-4 py-2.5 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {vendors.length === 0 ? (
                  <tr>
                    <td colSpan={isSuperAdmin ? 6 : 5} className="px-4 py-10 text-center text-sm text-ink-secondary">
                      Belum ada vendor aktif. Setujui pendaftar pada tab Validasi Registrasi untuk menerbitkan akun vendor.
                    </td>
                  </tr>
                ) : (
                  vendors.map((v) => (
                    <tr key={v.id}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-brand">
                        {v.vendorCode}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">
                          {v.businessEntityType} {v.companyName}
                        </p>
                        <p className="text-xs text-ink-muted">{v.email}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-ink-secondary">
                        <div>{v.nib}</div>
                        <div>{v.npwp}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-ink-secondary">
                        {v.categories.join(", ")}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success">
                          {v.status}
                        </span>
                      </td>
                      {isSuperAdmin && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => void handleAdminEditVendor(v)}
                              className="text-xs font-semibold text-brand hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleAdminDeleteVendorRecord(
                                  "VENDOR",
                                  v.id,
                                  `Vendor ${v.vendorCode} (${v.companyName})`,
                                )
                              }
                              className="text-xs font-semibold text-danger hover:underline"
                            >
                              Hapus
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
