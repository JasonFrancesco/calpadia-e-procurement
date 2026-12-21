"use client";

import Link from "next/link";
import { use, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  CheckCircle,
  FileText,
  LockSimple,
  PaperPlaneTilt,
  WarningCircle,
} from "@phosphor-icons/react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import {
  VENDOR_REVISION_FIELD_GROUPS,
  formatRevisionFieldLabel,
} from "@/config/vendor-revision-fields";
import { formatDateTimeID } from "@/lib/format";

const BUSINESS_CATEGORIES = [
  "IT & Infrastruktur",
  "Konstruksi & Sipil",
  "ATK & Perlengkapan Kantor",
  "Jasa Konsultansi",
  "Logistik & Transportasi",
  "Pemeliharaan Gedung",
];

interface RevisionDocItem {
  id: string;
  docType: "NIB" | "NPWP" | "DEED" | "QUALIFICATION";
  originalName: string;
  revisionNo: number;
}

interface RevisionRegData {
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
  documents?: RevisionDocItem[];
}

export default function VendorRevisionPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  // Tahap 1: Gerbang Kredensial Sementara (berlaku 7 hari dari email revisi)
  const [tempUsername, setTempUsername] = useState("");
  const [tempPassword, setTempPassword] = useState("");
  const [authenticating, setAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Tahap 2: Form Registrasi Lengkap Berisi Data Sebelumnya + Highlight Revisi
  const [reg, setReg] = useState<RevisionRegData | null>(null);
  const [revisionNote, setRevisionNote] = useState("");
  const [highlightedFields, setHighlightedFields] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  const [fileNib, setFileNib] = useState<File | null>(null);
  const [fileNpwp, setFileNpwp] = useState<File | null>(null);
  const [fileDeed, setFileDeed] = useState<File | null>(null);
  const [fileQual, setFileQual] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [submitDone, setSubmitDone] = useState<string | null>(null);

  const handleUnlockRevision = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthenticating(true);
    try {
      const res = await fetch(`/api/vendor/revision/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tempUsername, tempPassword }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        registration?: RevisionRegData;
        revisionNote?: string;
        highlightedFields?: string[];
        expiresAt?: string;
      };
      if (!json.ok || !json.registration) {
        setAuthError(json.error ?? "Kredensial sementara tidak valid.");
        return;
      }
      setReg(json.registration);
      setRevisionNote(json.revisionNote ?? "");
      setHighlightedFields(json.highlightedFields ?? []);
      setExpiresAt(json.expiresAt ?? null);
    } catch {
      setAuthError("Gagal menghubungi server.");
    } finally {
      setAuthenticating(false);
    }
  };

  const handleResubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reg) return;
    setSubmitError(null);
    setFieldErrors({});
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("tempUsername", tempUsername);
      fd.set("tempPassword", tempPassword);
      fd.set("companyName", reg.companyName);
      fd.set("businessEntityType", reg.businessEntityType);
      fd.set("categories", reg.categories.join(","));
      fd.set("address", reg.address);
      fd.set("city", reg.city);
      fd.set("province", reg.province);
      fd.set("phone", reg.phone);
      fd.set("picName", reg.picName);
      fd.set("picTitle", reg.picTitle);
      fd.set("picPhone", reg.picPhone);
      fd.set("nib", reg.nib);
      fd.set("npwp", reg.npwp);
      fd.set("deedNumber", reg.deedNumber);
      fd.set("deedDate", reg.deedDate);
      if (fileNib) fd.set("fileNib", fileNib);
      if (fileNpwp) fd.set("fileNpwp", fileNpwp);
      if (fileDeed) fd.set("fileDeed", fileDeed);
      if (fileQual) fd.set("fileQualification", fileQual);

      const res = await fetch(`/api/vendor/revision/${encodeURIComponent(token)}`, {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        fieldErrors?: Record<string, string[]>;
        message?: string;
      };
      if (!json.ok) {
        setSubmitError(json.error ?? "Gagal mengirim ulang revisi.");
        if (json.fieldErrors) setFieldErrors(json.fieldErrors);
        return;
      }
      setSubmitDone(
        json.message ?? "Perbaikan data registrasi berhasil dikirim ulang untuk verifikasi Tim E-Proc.",
      );
    } catch {
      setSubmitError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  };

  const isFieldFlagged = (fieldKey: string, legacySection: string) =>
    highlightedFields.includes(fieldKey) || highlightedFields.includes(legacySection);

  const countFlaggedInGroup = (groupKey: string) => {
    const group = VENDOR_REVISION_FIELD_GROUPS.find((g) => g.groupKey === groupKey);
    if (!group) return 0;
    if (highlightedFields.includes(group.legacySectionName)) return group.fields.length;
    return group.fields.filter((f) => highlightedFields.includes(f.key)).length;
  };

  const isHighlighted = (groupKey: string) => countFlaggedInGroup(groupKey) > 0;

  const fieldBoxClass = (fieldKey: string, legacySection: string, baseCols: string) =>
    isFieldFlagged(fieldKey, legacySection)
      ? `${baseCols} rounded-[8px] border-2 border-warning bg-warning-bg/55 p-3`
      : baseCols;

  const renderRevisionBadge = (fieldKey: string, legacySection: string) =>
    isFieldFlagged(fieldKey, legacySection) ? (
      <span className="ml-2 inline-flex rounded-[4px] bg-warning px-1.5 py-0.5 text-[10px] font-semibold text-white">
        Perlu Revisi
      </span>
    ) : null;

  const latestDocByType = (docType: RevisionDocItem["docType"]) => {
    const matches = (reg?.documents ?? []).filter((d) => d.docType === docType);
    return matches[matches.length - 1] ?? null;
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="flex h-16 items-center justify-between border-b border-sidebar-border bg-sidebar px-4 lg:px-8">
        <Link href="/login" aria-label="Kembali ke halaman Login">
          <BrandLogo onDarkSurface />
        </Link>
        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-sidebar-border bg-sidebar-hover px-3 text-xs font-medium text-sidebar-text hover:text-white"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Kembali ke Login</span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 lg:px-6">
        {submitDone ? (
          <section className="surface-card border-t-[3px] border-t-success p-7">
            <div className="flex items-start gap-3.5">
              <CheckCircle size={26} weight="fill" className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
              <div className="space-y-3">
                <h1 className="text-lg font-semibold text-ink">Revisi Berhasil Dikirim Ulang</h1>
                <p className="text-sm leading-relaxed text-ink-secondary">{submitDone}</p>
                <div className="pt-2">
                  <Link href="/login" className="btn-primary h-10 px-5 text-sm">
                    Kembali ke Halaman Login
                  </Link>
                </div>
              </div>
            </div>
          </section>
        ) : !reg ? (
          <section className="surface-card mx-auto max-w-lg border-t-[3px] border-t-brand p-6 sm:p-7">
            <h1 className="text-xl font-semibold text-ink">Akses Revisi Registrasi Vendor</h1>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              Masukkan username dan password sementara yang dikirim melalui email permintaan revisi (masa berlaku 7 hari).
            </p>

            <form onSubmit={handleUnlockRevision} className="mt-5 space-y-4">
              {authError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-3 text-sm text-danger"
                >
                  <WarningCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}

              <div>
                <label htmlFor="rev-user" className="field-label">
                  Username Sementara <span className="text-danger">*</span>
                </label>
                <input
                  id="rev-user"
                  type="text"
                  required
                  value={tempUsername}
                  onChange={(e) => setTempUsername(e.target.value)}
                  placeholder="Salin username sementara dari email"
                  className="field-control font-mono placeholder:font-sans placeholder:text-ink-muted"
                />
              </div>

              <div>
                <label htmlFor="rev-pass" className="field-label">
                  Password Sementara <span className="text-danger">*</span>
                </label>
                <input
                  id="rev-pass"
                  type="password"
                  required
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  placeholder="Salin password sementara dari email"
                  className="field-control font-mono placeholder:font-sans placeholder:text-ink-muted"
                />
              </div>

              <button
                type="submit"
                disabled={authenticating}
                className="btn-primary h-10 w-full px-4 text-sm disabled:opacity-60"
              >
                {authenticating ? "Memverifikasi..." : "Buka Form Revisi"}
              </button>
            </form>
          </section>
        ) : (
          <form onSubmit={handleResubmit} noValidate className="space-y-6">
            <div className="border-b border-border pb-5">
              <h1 className="text-2xl font-semibold tracking-tight text-ink">
                Revisi Registrasi Calon Penyedia (Vendor)
              </h1>
              <p className="mt-1 text-sm text-ink-secondary">
                Data pendaftaran sebelumnya telah dimuat otomatis. Perbaiki bagian yang ditandai oleh Tim E-Proc lalu kirim ulang untuk verifikasi.
              </p>
              {expiresAt && (
                <p className="mt-1.5 text-xs text-ink-muted">
                  Batas masa berlaku link revisi:{" "}
                  <span className="font-mono font-semibold text-ink">{formatDateTimeID(expiresAt)}</span>
                </p>
              )}
            </div>

            {/* Banner Catatan Revisi Tim E-Proc */}
            <div
              role="note"
              className="rounded-[10px] border-2 border-warning/60 bg-warning-bg p-5 text-sm"
            >
              <div className="flex items-start gap-3">
                <WarningCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                <div className="space-y-2">
                  <p className="font-semibold text-warning">Catatan Revisi dari Tim E-Proc</p>
                  <p className="whitespace-pre-wrap text-ink">{revisionNote || "-"}</p>
                  {highlightedFields.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-xs font-medium text-ink-secondary">Field wajib diperbaiki:</span>
                      {highlightedFields.map((fieldKey) => (
                        <span
                          key={fieldKey}
                          className="rounded-[5px] bg-warning px-2 py-0.5 text-xs font-semibold text-white"
                        >
                          {formatRevisionFieldLabel(fieldKey)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[8px] border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger"
              >
                <WarningCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Seksi 01: Data Perusahaan */}
            <section
              className={
                isHighlighted("company")
                  ? "surface-card border-2 border-warning p-6"
                  : "surface-card p-6"
              }
            >
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-3">
                  <span
                    className={
                      isHighlighted("company")
                        ? "inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-warning font-mono text-xs font-semibold text-white"
                        : "inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-brand-subtle font-mono text-xs font-semibold text-brand"
                    }
                  >
                    01
                  </span>
                  <div>
                    <h2 className="text-base font-semibold text-ink">Data Perusahaan</h2>
                    <p className="text-xs text-ink-muted">Identitas badan usaha, bidang layanan, dan alamat domisili.</p>
                  </div>
                </div>
                {isHighlighted("company") && (
                  <span className="rounded-[5px] bg-warning-bg px-2.5 py-1 text-xs font-semibold text-warning">
                    {countFlaggedInGroup("company")} field perlu direvisi
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-12">
                <div className={fieldBoxClass("companyName", "Data Perusahaan", "sm:col-span-8")}>
                  <label htmlFor="r-company" className="field-label">
                    Nama Perusahaan <span className="text-danger">*</span>
                    {renderRevisionBadge("companyName", "Data Perusahaan")}
                  </label>
                  <input
                    id="r-company"
                    type="text"
                    value={reg.companyName}
                    onChange={(e) => setReg({ ...reg, companyName: e.target.value })}
                    className="field-control"
                  />
                  {fieldErrors.companyName?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.companyName[0]}</p>
                  )}
                </div>

                <div className={fieldBoxClass("businessEntityType", "Data Perusahaan", "sm:col-span-4")}>
                  <label htmlFor="r-entity" className="field-label">
                    Bentuk Badan Usaha <span className="text-danger">*</span>
                    {renderRevisionBadge("businessEntityType", "Data Perusahaan")}
                  </label>
                  <select
                    id="r-entity"
                    value={reg.businessEntityType}
                    onChange={(e) => setReg({ ...reg, businessEntityType: e.target.value })}
                    className="field-control"
                  >
                    <option value="PT">PT</option>
                    <option value="CV">CV</option>
                    <option value="Firma">Firma</option>
                    <option value="Koperasi">Koperasi</option>
                    <option value="Perorangan">Perorangan</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>

                <div className={fieldBoxClass("categories", "Data Perusahaan", "sm:col-span-12")}>
                  <fieldset>
                    <legend className="field-label">
                      Bidang Usaha (pilih minimal 1) <span className="text-danger">*</span>
                      {renderRevisionBadge("categories", "Data Perusahaan")}
                    </legend>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {BUSINESS_CATEGORIES.map((cat) => {
                        const checked = reg.categories.includes(cat);
                        return (
                          <label
                            key={cat}
                            className={
                              checked
                                ? "flex items-center gap-2.5 rounded-[6px] border border-brand bg-brand-subtle px-3 py-2 text-xs font-semibold text-brand"
                                : "flex items-center gap-2.5 rounded-[6px] border border-border bg-subtle px-3 py-2 text-xs text-ink-secondary hover:border-border-strong"
                            }
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...reg.categories, cat]
                                  : reg.categories.filter((c) => c !== cat);
                                setReg({ ...reg, categories: next });
                              }}
                            />
                            <span>{cat}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                  {fieldErrors.categories?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.categories[0]}</p>
                  )}
                </div>

                <div className={fieldBoxClass("address", "Data Perusahaan", "sm:col-span-12")}>
                  <label htmlFor="r-addr" className="field-label">
                    Alamat Lengkap Perusahaan <span className="text-danger">*</span>
                    {renderRevisionBadge("address", "Data Perusahaan")}
                  </label>
                  <textarea
                    id="r-addr"
                    rows={2}
                    value={reg.address}
                    onChange={(e) => setReg({ ...reg, address: e.target.value })}
                    className="field-textarea"
                  />
                  {fieldErrors.address?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.address[0]}</p>
                  )}
                </div>

                <div className={fieldBoxClass("city", "Data Perusahaan", "sm:col-span-4")}>
                  <label htmlFor="r-city" className="field-label">
                    Kota / Kabupaten <span className="text-danger">*</span>
                    {renderRevisionBadge("city", "Data Perusahaan")}
                  </label>
                  <input
                    id="r-city"
                    type="text"
                    value={reg.city}
                    onChange={(e) => setReg({ ...reg, city: e.target.value })}
                    className="field-control"
                  />
                  {fieldErrors.city?.[0] && <p className="mt-1 text-xs text-danger">{fieldErrors.city[0]}</p>}
                </div>

                <div className={fieldBoxClass("province", "Data Perusahaan", "sm:col-span-4")}>
                  <label htmlFor="r-prov" className="field-label">
                    Provinsi <span className="text-danger">*</span>
                    {renderRevisionBadge("province", "Data Perusahaan")}
                  </label>
                  <input
                    id="r-prov"
                    type="text"
                    value={reg.province}
                    onChange={(e) => setReg({ ...reg, province: e.target.value })}
                    className="field-control"
                  />
                  {fieldErrors.province?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.province[0]}</p>
                  )}
                </div>

                <div className={fieldBoxClass("phone", "Data Perusahaan", "sm:col-span-4")}>
                  <label htmlFor="r-phone" className="field-label">
                    Telepon Kantor <span className="text-danger">*</span>
                    {renderRevisionBadge("phone", "Data Perusahaan")}
                  </label>
                  <input
                    id="r-phone"
                    type="text"
                    value={reg.phone}
                    onChange={(e) => setReg({ ...reg, phone: e.target.value })}
                    className="field-control font-mono"
                  />
                  {fieldErrors.phone?.[0] && <p className="mt-1 text-xs text-danger">{fieldErrors.phone[0]}</p>}
                </div>
              </div>
            </section>

            {/* Seksi 02: Kontak PIC & Email Resmi (Email Read-Only) */}
            <section
              className={
                isHighlighted("pic")
                  ? "surface-card border-2 border-warning p-6"
                  : "surface-card p-6"
              }
            >
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-3">
                  <span
                    className={
                      isHighlighted("pic")
                        ? "inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-warning font-mono text-xs font-semibold text-white"
                        : "inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-brand-subtle font-mono text-xs font-semibold text-brand"
                    }
                  >
                    02
                  </span>
                  <div>
                    <h2 className="text-base font-semibold text-ink">Kontak PIC &amp; Email Resmi</h2>
                    <p className="text-xs text-ink-muted">Alamat email terdaftar dikunci (read-only) selama proses revisi.</p>
                  </div>
                </div>
                {isHighlighted("pic") && (
                  <span className="rounded-[5px] bg-warning-bg px-2.5 py-1 text-xs font-semibold text-warning">
                    {countFlaggedInGroup("pic")} field perlu direvisi
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-12">
                <div className={fieldBoxClass("picName", "Kontak PIC", "sm:col-span-6")}>
                  <label htmlFor="r-pic" className="field-label">
                    Nama Lengkap PIC <span className="text-danger">*</span>
                    {renderRevisionBadge("picName", "Kontak PIC")}
                  </label>
                  <input
                    id="r-pic"
                    type="text"
                    value={reg.picName}
                    onChange={(e) => setReg({ ...reg, picName: e.target.value })}
                    className="field-control"
                  />
                  {fieldErrors.picName?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.picName[0]}</p>
                  )}
                </div>

                <div className={fieldBoxClass("picTitle", "Kontak PIC", "sm:col-span-6")}>
                  <label htmlFor="r-pic-title" className="field-label">
                    Jabatan PIC <span className="text-danger">*</span>
                    {renderRevisionBadge("picTitle", "Kontak PIC")}
                  </label>
                  <input
                    id="r-pic-title"
                    type="text"
                    value={reg.picTitle}
                    onChange={(e) => setReg({ ...reg, picTitle: e.target.value })}
                    className="field-control"
                  />
                  {fieldErrors.picTitle?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.picTitle[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-7">
                  <label htmlFor="r-email" className="field-label">
                    <span className="inline-flex items-center gap-1.5">
                      <LockSimple size={13} className="text-ink-muted" aria-hidden="true" />
                      Email Perusahaan / PIC (Read-Only)
                    </span>
                  </label>
                  <input
                    id="r-email"
                    type="email"
                    value={reg.email}
                    readOnly
                    disabled
                    className="field-control border-border bg-subtle font-mono text-ink-muted"
                  />
                </div>

                <div className={fieldBoxClass("picPhone", "Kontak PIC", "sm:col-span-5")}>
                  <label htmlFor="r-pic-phone" className="field-label">
                    No. HP PIC <span className="text-danger">*</span>
                    {renderRevisionBadge("picPhone", "Kontak PIC")}
                  </label>
                  <input
                    id="r-pic-phone"
                    type="text"
                    value={reg.picPhone}
                    onChange={(e) => setReg({ ...reg, picPhone: e.target.value })}
                    className="field-control font-mono"
                  />
                  {fieldErrors.picPhone?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.picPhone[0]}</p>
                  )}
                </div>
              </div>
            </section>

            {/* Seksi 03: Data Legalitas */}
            <section
              className={
                isHighlighted("legal")
                  ? "surface-card border-2 border-warning p-6"
                  : "surface-card p-6"
              }
            >
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-3">
                  <span
                    className={
                      isHighlighted("legal")
                        ? "inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-warning font-mono text-xs font-semibold text-white"
                        : "inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-brand-subtle font-mono text-xs font-semibold text-brand"
                    }
                  >
                    03
                  </span>
                  <div>
                    <h2 className="text-base font-semibold text-ink">Data Legalitas Perusahaan</h2>
                    <p className="text-xs text-ink-muted">Perbarui nomor NIB, NPWP, atau Akta bila diperlukan.</p>
                  </div>
                </div>
                {isHighlighted("legal") && (
                  <span className="rounded-[5px] bg-warning-bg px-2.5 py-1 text-xs font-semibold text-warning">
                    {countFlaggedInGroup("legal")} field perlu direvisi
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-12">
                <div className={fieldBoxClass("nib", "Legalitas (NIB/NPWP/Akta)", "sm:col-span-6")}>
                  <label htmlFor="r-nib" className="field-label">
                    Nomor NIB (13 digit) <span className="text-danger">*</span>
                    {renderRevisionBadge("nib", "Legalitas (NIB/NPWP/Akta)")}
                  </label>
                  <input
                    id="r-nib"
                    type="text"
                    maxLength={13}
                    value={reg.nib}
                    onChange={(e) => setReg({ ...reg, nib: e.target.value.replace(/\D/g, "") })}
                    className="field-control font-mono"
                  />
                  {fieldErrors.nib?.[0] && <p className="mt-1 text-xs text-danger">{fieldErrors.nib[0]}</p>}
                </div>

                <div className={fieldBoxClass("npwp", "Legalitas (NIB/NPWP/Akta)", "sm:col-span-6")}>
                  <label htmlFor="r-npwp" className="field-label">
                    Nomor NPWP (15 atau 16 digit) <span className="text-danger">*</span>
                    {renderRevisionBadge("npwp", "Legalitas (NIB/NPWP/Akta)")}
                  </label>
                  <input
                    id="r-npwp"
                    type="text"
                    maxLength={20}
                    value={reg.npwp}
                    onChange={(e) => setReg({ ...reg, npwp: e.target.value })}
                    className="field-control font-mono"
                  />
                  {fieldErrors.npwp?.[0] && <p className="mt-1 text-xs text-danger">{fieldErrors.npwp[0]}</p>}
                </div>

                <div className={fieldBoxClass("deedNumber", "Legalitas (NIB/NPWP/Akta)", "sm:col-span-7")}>
                  <label htmlFor="r-deed" className="field-label">
                    Nomor Akta Pendirian / Perubahan <span className="text-danger">*</span>
                    {renderRevisionBadge("deedNumber", "Legalitas (NIB/NPWP/Akta)")}
                  </label>
                  <input
                    id="r-deed"
                    type="text"
                    value={reg.deedNumber}
                    onChange={(e) => setReg({ ...reg, deedNumber: e.target.value })}
                    className="field-control"
                  />
                  {fieldErrors.deedNumber?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.deedNumber[0]}</p>
                  )}
                </div>

                <div className={fieldBoxClass("deedDate", "Legalitas (NIB/NPWP/Akta)", "sm:col-span-5")}>
                  <label htmlFor="r-date" className="field-label">
                    Tanggal Akta <span className="text-danger">*</span>
                    {renderRevisionBadge("deedDate", "Legalitas (NIB/NPWP/Akta)")}
                  </label>
                  <input
                    id="r-date"
                    type="date"
                    value={reg.deedDate}
                    onChange={(e) => setReg({ ...reg, deedDate: e.target.value })}
                    className="field-control"
                  />
                  {fieldErrors.deedDate?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.deedDate[0]}</p>
                  )}
                </div>
              </div>
            </section>

            {/* Seksi 04: Unggah Ulang Dokumen Kualifikasi */}
            <section
              className={
                isHighlighted("documents")
                  ? "surface-card border-2 border-warning p-6"
                  : "surface-card p-6"
              }
            >
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-3">
                  <span
                    className={
                      isHighlighted("documents")
                        ? "inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-warning font-mono text-xs font-semibold text-white"
                        : "inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-brand-subtle font-mono text-xs font-semibold text-brand"
                    }
                  >
                    04
                  </span>
                  <div>
                    <h2 className="text-base font-semibold text-ink">Dokumen Kualifikasi</h2>
                    <p className="text-xs text-ink-muted">
                      Unggah file pengganti hanya jika perlu diperbaiki (PDF / JPG / PNG, maks. 5 MB per file).
                    </p>
                  </div>
                </div>
                {isHighlighted("documents") && (
                  <span className="rounded-[5px] bg-warning-bg px-2.5 py-1 text-xs font-semibold text-warning">
                    {countFlaggedInGroup("documents")} dokumen perlu direvisi
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                {(
                  [
                    {
                      id: "r-fnib",
                      fieldKey: "fileNib",
                      label: "Salinan NIB",
                      docType: "NIB" as const,
                      accept: ".pdf,.jpg,.jpeg,.png",
                      onChange: setFileNib,
                    },
                    {
                      id: "r-fnpwp",
                      fieldKey: "fileNpwp",
                      label: "Salinan NPWP",
                      docType: "NPWP" as const,
                      accept: ".pdf,.jpg,.jpeg,.png",
                      onChange: setFileNpwp,
                    },
                    {
                      id: "r-fdeed",
                      fieldKey: "fileDeed",
                      label: "Salinan Akta Perusahaan (PDF)",
                      docType: "DEED" as const,
                      accept: ".pdf",
                      onChange: setFileDeed,
                    },
                    {
                      id: "r-fqual",
                      fieldKey: "fileQualification",
                      label: "Dokumen Kualifikasi Pendukung",
                      docType: "QUALIFICATION" as const,
                      accept: ".pdf,.jpg,.jpeg,.png",
                      onChange: setFileQual,
                    },
                  ] as const
                ).map((field) => {
                  const prevDoc = latestDocByType(field.docType);
                  return (
                    <div
                      key={field.id}
                      className={fieldBoxClass(field.fieldKey, "Dokumen Kualifikasi", "")}
                    >
                      <label htmlFor={field.id} className="field-label">
                        {field.label}
                        {renderRevisionBadge(field.fieldKey, "Dokumen Kualifikasi")}
                      </label>
                      {prevDoc && (
                        <p className="mb-1.5 inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-secondary">
                          <FileText size={13} className="text-brand" aria-hidden="true" />
                          Sebelumnya: <span className="font-semibold text-ink">{prevDoc.originalName}</span>
                        </p>
                      )}
                      <input
                        id={field.id}
                        type="file"
                        accept={field.accept}
                        onChange={(e) => field.onChange(e.target.files?.[0] ?? null)}
                        className="field-file-box"
                      />
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Footer Submit Revisi */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-border bg-panel px-5 py-4">
              <p className="text-xs text-ink-muted">
                Setelah dikirim ulang, status registrasi kembali menjadi{" "}
                <strong className="text-ink">Menunggu Verifikasi Tim E-Proc</strong>.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary h-10 px-5 text-sm disabled:opacity-60"
              >
                <PaperPlaneTilt size={16} weight="bold" aria-hidden="true" />
                <span>{submitting ? "Mengirim Ulang..." : "Submit Ulang Revisi"}</span>
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
