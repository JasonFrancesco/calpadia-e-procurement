"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowLeft, CheckCircle, PaperPlaneTilt, WarningCircle } from "@phosphor-icons/react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import {
  INDONESIA_REGIONS,
  VENDOR_ENTITY_TYPES,
  VENDOR_KBLI_CATEGORIES,
} from "@/config/vendor-options";

export default function VendorRegisterPage() {
  const [companyName, setCompanyName] = useState("");
  const [businessEntityType, setBusinessEntityType] = useState("PT");
  const [categories, setCategories] = useState<string[]>([VENDOR_KBLI_CATEGORIES[0]]);
  const [address, setAddress] = useState("");
  const [province, setProvince] = useState(INDONESIA_REGIONS[0].province);
  const [city, setCity] = useState(INDONESIA_REGIONS[0].cities[0].city);
  const [postalCode, setPostalCode] = useState(INDONESIA_REGIONS[0].cities[0].postalCodes[0]);
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [picName, setPicName] = useState("");
  const [picTitle, setPicTitle] = useState("");
  const [picPhone, setPicPhone] = useState("");
  const [email, setEmail] = useState("");
  const [nib, setNib] = useState("");
  const [npwp, setNpwp] = useState("");
  const [deedNumber, setDeedNumber] = useState("");
  const [deedDate, setDeedDate] = useState("");
  const [notaryName, setNotaryName] = useState("");

  const [fileNib, setFileNib] = useState<File | null>(null);
  const [fileNpwp, setFileNpwp] = useState<File | null>(null);
  const [fileDeed, setFileDeed] = useState<File | null>(null);
  const [fileQuals, setFileQuals] = useState<File[]>([]);

  const selectedProvObj =
    INDONESIA_REGIONS.find((r) => r.province === province) ?? INDONESIA_REGIONS[0];
  const selectedCityObj =
    selectedProvObj.cities.find((c) => c.city === city) ?? selectedProvObj.cities[0];

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const fd = new FormData();
      fd.set("companyName", companyName);
      fd.set("businessEntityType", businessEntityType);
      fd.set("categories", categories.join(","));
      fd.set("address", address);
      fd.set("city", city);
      fd.set("province", province);
      fd.set("postalCode", postalCode);
      fd.set("phone", phone);
      fd.set("website", website);
      fd.set("picName", picName);
      fd.set("picTitle", picTitle);
      fd.set("picPhone", picPhone);
      fd.set("email", email);
      fd.set("nib", nib);
      fd.set("npwp", npwp);
      fd.set("deedNumber", deedNumber);
      fd.set("deedDate", deedDate);
      fd.set("notaryName", notaryName);
      if (fileNib) fd.set("fileNib", fileNib);
      if (fileNpwp) fd.set("fileNpwp", fileNpwp);
      if (fileDeed) fd.set("fileDeed", fileDeed);
      for (const f of fileQuals) {
        fd.append("fileQualification", f);
      }

      const res = await fetch("/api/vendor/register", { method: "POST", body: fd });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        fieldErrors?: Record<string, string[]>;
        message?: string;
      };

      if (!json.ok) {
        setFormError(json.error ?? "Gagal mengirim registrasi vendor.");
        if (json.fieldErrors) setFieldErrors(json.fieldErrors);
        return;
      }

      setSubmittedMsg(
        json.message ??
          "Registrasi vendor berhasil dikirim. Status verifikasi akan dikirim ke email Anda.",
      );
    } catch {
      setFormError("Gagal menghubungi server. Coba beberapa saat lagi.");
    } finally {
      setSubmitting(false);
    }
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
        <div className="mb-6 border-b border-border pb-5">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Registrasi Calon Penyedia (Vendor)
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-secondary">
            Lengkapi data perusahaan, kontak PIC, legalitas, dan unggah dokumen kualifikasi (maksimal 5 MB per file).
            Informasi status verifikasi dan link revisi dikirimkan ke email resmi Anda.
          </p>
        </div>

        {submittedMsg ? (
          <section className="surface-card border-t-[3px] border-t-success p-7">
            <div className="flex items-start gap-3.5">
              <CheckCircle size={26} weight="fill" className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
              <div className="space-y-3">
                <h2 className="text-lg font-semibold text-ink">Registrasi Berhasil Diterima</h2>
                <p className="text-sm leading-relaxed text-ink-secondary">{submittedMsg}</p>
                <p className="text-xs text-ink-muted">
                  Email terdaftar: <span className="font-mono font-semibold text-ink">{email}</span>
                </p>
                <div className="pt-2">
                  <Link href="/login" className="btn-primary h-10 px-5 text-sm">
                    Kembali ke Halaman Login
                  </Link>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[6px] border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger"
              >
                <WarningCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {/* Seksi 01: Data Perusahaan */}
            <section className="surface-card p-6">
              <div className="mb-5 flex items-center gap-3 border-b border-border pb-3">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-brand-subtle font-mono text-xs font-semibold text-brand">
                  01
                </span>
                <div>
                  <h2 className="text-base font-semibold text-ink">Data Perusahaan</h2>
                  <p className="text-xs text-ink-muted">Identitas resmi badan usaha, bidang layanan, dan alamat domisili.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-12">
                <div className="sm:col-span-8">
                  <label htmlFor="vr-company" className="field-label">
                    Nama Perusahaan <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-company"
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Masukkan nama resmi perusahaan"
                    className="field-control placeholder:text-ink-muted"
                  />
                  {fieldErrors.companyName?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.companyName[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-4">
                  <label htmlFor="vr-entity" className="field-label">
                    Bentuk Badan Usaha <span className="text-danger">*</span>
                  </label>
                  <select
                    id="vr-entity"
                    value={businessEntityType}
                    onChange={(e) => setBusinessEntityType(e.target.value)}
                    className="field-control"
                  >
                    {VENDOR_ENTITY_TYPES.map((ent) => (
                      <option key={ent} value={ent}>
                        {ent}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-12">
                  <fieldset>
                    <legend className="field-label">
                      Kategori Usaha (KBLI) (pilih minimal 1) <span className="text-danger">*</span>
                    </legend>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {VENDOR_KBLI_CATEGORIES.map((cat) => {
                        const checked = categories.includes(cat);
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
                                if (e.target.checked) setCategories((p) => [...p, cat]);
                                else setCategories((p) => p.filter((c) => c !== cat));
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

                <div className="sm:col-span-12">
                  <label htmlFor="vr-address" className="field-label">
                    Alamat Lengkap Perusahaan <span className="text-danger">*</span>
                  </label>
                  <textarea
                    id="vr-address"
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Jalan, nomor gedung, kelurahan, kecamatan"
                    className="field-textarea placeholder:text-ink-muted"
                  />
                  {fieldErrors.address?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.address[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-4">
                  <label htmlFor="vr-prov" className="field-label">
                    Provinsi <span className="text-danger">*</span>
                  </label>
                  <select
                    id="vr-prov"
                    value={province}
                    onChange={(e) => {
                      const nextProv = e.target.value;
                      setProvince(nextProv);
                      const found = INDONESIA_REGIONS.find((r) => r.province === nextProv);
                      const firstCity = found?.cities[0];
                      setCity(firstCity?.city ?? "");
                      setPostalCode(firstCity?.postalCodes[0] ?? "");
                    }}
                    className="field-control"
                  >
                    {INDONESIA_REGIONS.map((r) => (
                      <option key={r.province} value={r.province}>
                        {r.province}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.province?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.province[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-4">
                  <label htmlFor="vr-city" className="field-label">
                    Kota / Kabupaten <span className="text-danger">*</span>
                  </label>
                  <select
                    id="vr-city"
                    value={city}
                    onChange={(e) => {
                      const nextCity = e.target.value;
                      setCity(nextCity);
                      const foundCity = selectedProvObj.cities.find((c) => c.city === nextCity);
                      setPostalCode(foundCity?.postalCodes[0] ?? "");
                    }}
                    className="field-control"
                  >
                    {selectedProvObj.cities.map((c) => (
                      <option key={c.city} value={c.city}>
                        {c.city}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.city?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.city[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-4">
                  <label htmlFor="vr-postal" className="field-label">
                    Kode Pos <span className="text-danger">*</span>
                  </label>
                  <select
                    id="vr-postal"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="field-control font-mono"
                  >
                    {selectedCityObj.postalCodes.map((pc) => (
                      <option key={pc} value={pc}>
                        {pc}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.postalCode?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.postalCode[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-6">
                  <label htmlFor="vr-phone" className="field-label">
                    Nomor Telepon Perusahaan <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Contoh: 0215550100"
                    className="field-control font-mono placeholder:font-sans placeholder:text-ink-muted"
                  />
                  {fieldErrors.phone?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.phone[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-6">
                  <label htmlFor="vr-website" className="field-label">
                    Website Perusahaan (Opsional)
                  </label>
                  <input
                    id="vr-website"
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://perusahaan.co.id"
                    className="field-control placeholder:text-ink-muted"
                  />
                </div>
              </div>
            </section>

            {/* Seksi 02: Kontak PIC & Email */}
            <section className="surface-card p-6">
              <div className="mb-5 flex items-center gap-3 border-b border-border pb-3">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-brand-subtle font-mono text-xs font-semibold text-brand">
                  02
                </span>
                <div>
                  <h2 className="text-base font-semibold text-ink">Kontak PIC &amp; Email Resmi</h2>
                  <p className="text-xs text-ink-muted">Email resmi menjadi identitas unik penerima notifikasi verifikasi dan aktivasi akun.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label htmlFor="vr-pic-name" className="field-label">
                    Nama Lengkap PIC <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-pic-name"
                    type="text"
                    value={picName}
                    onChange={(e) => setPicName(e.target.value)}
                    placeholder="Nama penanggung jawab"
                    className="field-control placeholder:text-ink-muted"
                  />
                  {fieldErrors.picName?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.picName[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-6">
                  <label htmlFor="vr-pic-title" className="field-label">
                    Jabatan PIC <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-pic-title"
                    type="text"
                    value={picTitle}
                    onChange={(e) => setPicTitle(e.target.value)}
                    placeholder="Contoh: Account Manager"
                    className="field-control placeholder:text-ink-muted"
                  />
                  {fieldErrors.picTitle?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.picTitle[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-7">
                  <label htmlFor="vr-email" className="field-label">
                    Email Perusahaan / PIC (Unik) <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="email@perusahaan.co.id"
                    className="field-control placeholder:text-ink-muted"
                  />
                  {fieldErrors.email?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.email[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-5">
                  <label htmlFor="vr-pic-phone" className="field-label">
                    No. HP PIC <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-pic-phone"
                    type="text"
                    value={picPhone}
                    onChange={(e) => setPicPhone(e.target.value)}
                    placeholder="Contoh: 081200001111"
                    className="field-control font-mono placeholder:font-sans placeholder:text-ink-muted"
                  />
                  {fieldErrors.picPhone?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.picPhone[0]}</p>
                  )}
                </div>
              </div>
            </section>

            {/* Seksi 03: Legalitas */}
            <section className="surface-card p-6">
              <div className="mb-5 flex items-center gap-3 border-b border-border pb-3">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-brand-subtle font-mono text-xs font-semibold text-brand">
                  03
                </span>
                <div>
                  <h2 className="text-base font-semibold text-ink">Data Legalitas Perusahaan</h2>
                  <p className="text-xs text-ink-muted">Nomor NIB dan NPWP divalidasi keunikannya terhadap database vendor terdaftar.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label htmlFor="vr-nib" className="field-label">
                    Nomor NIB (13 digit) <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-nib"
                    type="text"
                    maxLength={13}
                    value={nib}
                    onChange={(e) => setNib(e.target.value.replace(/\D/g, ""))}
                    placeholder="Masukkan 13 digit NIB"
                    className="field-control font-mono placeholder:font-sans placeholder:text-ink-muted"
                  />
                  {fieldErrors.nib?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.nib[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-6">
                  <label htmlFor="vr-npwp" className="field-label">
                    Nomor NPWP (15 atau 16 digit) <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-npwp"
                    type="text"
                    maxLength={20}
                    value={npwp}
                    onChange={(e) => setNpwp(e.target.value)}
                    placeholder="Masukkan 15 atau 16 digit NPWP"
                    className="field-control font-mono placeholder:font-sans placeholder:text-ink-muted"
                  />
                  {fieldErrors.npwp?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.npwp[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-7">
                  <label htmlFor="vr-deed-no" className="field-label">
                    Nomor Akta Pendirian / Perubahan <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-deed-no"
                    type="text"
                    value={deedNumber}
                    onChange={(e) => setDeedNumber(e.target.value)}
                    placeholder="Masukkan nomor akta notaris"
                    className="field-control placeholder:text-ink-muted"
                  />
                  {fieldErrors.deedNumber?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.deedNumber[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-5">
                  <label htmlFor="vr-deed-date" className="field-label">
                    Tanggal Akta Pendirian <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-deed-date"
                    type="date"
                    value={deedDate}
                    onChange={(e) => setDeedDate(e.target.value)}
                    className="field-control"
                  />
                  {fieldErrors.deedDate?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.deedDate[0]}</p>
                  )}
                </div>

                <div className="sm:col-span-12">
                  <label htmlFor="vr-notary" className="field-label">
                    Nama Notaris (Opsional)
                  </label>
                  <input
                    id="vr-notary"
                    type="text"
                    value={notaryName}
                    onChange={(e) => setNotaryName(e.target.value)}
                    placeholder="Nama notaris penerbit akta pendirian"
                    className="field-control placeholder:text-ink-muted"
                  />
                </div>
              </div>
            </section>

            {/* Seksi 04: Upload Dokumen */}
            <section className="surface-card p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-brand-subtle font-mono text-xs font-semibold text-brand">
                    04
                  </span>
                  <div>
                    <h2 className="text-base font-semibold text-ink">Upload Dokumen Kualifikasi</h2>
                    <p className="text-xs text-ink-muted">Unggah scan dokumen legalitas yang jelas dan terbaca.</p>
                  </div>
                </div>
                <span className="font-mono text-xs text-ink-muted">File PDF, maks. 5 MB per file</span>
              </div>

              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="vr-file-nib" className="field-label">
                    Dokumen NIB (PDF, maks. 5 MB) <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-file-nib"
                    type="file"
                    accept=".pdf"
                    onChange={(e) => setFileNib(e.target.files?.[0] ?? null)}
                    className="field-file-box"
                  />
                  {fieldErrors.fileNib?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.fileNib[0]}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="vr-file-npwp" className="field-label">
                    Dokumen NPWP (PDF, maks. 5 MB) <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-file-npwp"
                    type="file"
                    accept=".pdf"
                    onChange={(e) => setFileNpwp(e.target.files?.[0] ?? null)}
                    className="field-file-box"
                  />
                  {fieldErrors.fileNpwp?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.fileNpwp[0]}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="vr-file-deed" className="field-label">
                    Dokumen Akta Pendirian (PDF, maks. 5 MB) <span className="text-danger">*</span>
                  </label>
                  <input
                    id="vr-file-deed"
                    type="file"
                    accept=".pdf"
                    onChange={(e) => setFileDeed(e.target.files?.[0] ?? null)}
                    className="field-file-box"
                  />
                  {fieldErrors.fileDeed?.[0] && (
                    <p className="mt-1 text-xs text-danger">{fieldErrors.fileDeed[0]}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="vr-file-qual" className="field-label">
                    Dokumen Kualifikasi Lainnya (Opsional, PDF, boleh lebih dari 1 file)
                  </label>
                  <input
                    id="vr-file-qual"
                    type="file"
                    multiple
                    accept=".pdf"
                    onChange={(e) => setFileQuals(Array.from(e.target.files ?? []))}
                    className="field-file-box"
                  />
                  {fileQuals.length > 0 && (
                    <p className="mt-1 text-xs text-ink-secondary">
                      {fileQuals.length} file dipilih: {fileQuals.map((f) => f.name).join(", ")}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* Footer Aksi */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-border bg-panel px-5 py-4">
              <p className="text-xs text-ink-muted">
                Kolom bertanda <span className="font-semibold text-danger">*</span> wajib diisi sebelum pengajuan dikirim.
              </p>
              <div className="flex items-center gap-3">
                <Link href="/login" className="btn-secondary h-10 px-4 text-sm">
                  Batal
                </Link>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary h-10 px-5 text-sm disabled:opacity-60"
                >
                  <PaperPlaneTilt size={16} weight="bold" aria-hidden="true" />
                  <span>{submitting ? "Memvalidasi & Mengirim..." : "Submit Registrasi"}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
