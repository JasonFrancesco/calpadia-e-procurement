"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Buildings,
  CheckCircle,
  ClipboardText,
  FileText,
  SealCheck,
} from "@phosphor-icons/react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { NotificationBell } from "@/components/shell/notification-bell";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { VendorLogoutButton } from "@/components/modules/vendor/vendor-logout-button";
import { VendorPrequalPanel } from "@/components/modules/vendor/vendor-prequal-panel";

export interface VendorProfileSnapshot {
  id: string;
  vendorCode: string;
  companyName: string;
  businessEntityType: string;
  categories: string[];
  address: string;
  city: string;
  province: string;
  postalCode?: string;
  phone: string;
  website?: string;
  picName: string;
  picTitle: string;
  picPhone: string;
  email: string;
  nib: string;
  npwp: string;
  deedNumber: string;
  deedDate: string;
  notaryName?: string;
  status: "ACTIVE" | "SUSPENDED" | "BLACKLISTED";
  documents: {
    id: string;
    docType: string;
    originalName: string;
  }[];
}

interface VendorPortalWorkspaceProps {
  initialVendor: VendorProfileSnapshot | null;
}

export function VendorPortalWorkspace({ initialVendor }: VendorPortalWorkspaceProps) {
  const router = useRouter();
  const [vendor, setVendor] = useState<VendorProfileSnapshot | null>(initialVendor);
  const [activeTab, setActiveTab] = useState<"procurement" | "profile">("procurement");

  // Refresh dari /api/vendor/profile agar selalu mengikuti x-tab-session per-tab browser
  useEffect(() => {
    let active = true;
    fetch("/api/vendor/profile", { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          router.replace("/login");
          return null;
        }
        if (res.status === 403) {
          router.replace("/dashboard");
          return null;
        }
        return res.ok ? res.json() : null;
      })
      .then((json: { ok?: boolean; vendor?: VendorProfileSnapshot } | null) => {
        if (active && json?.ok && json.vendor) {
          setVendor(json.vendor);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [router]);

  const displayName = vendor
    ? `${vendor.businessEntityType} ${vendor.companyName}`
    : "Portal Penyedia";

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-sidebar-border bg-sidebar px-4 lg:px-8">
        <div className="flex items-center gap-4">
          <BrandLogo onDarkSurface />
          {vendor && (
            <div className="hidden items-center gap-2 rounded-[6px] border border-white/10 bg-white/5 px-3 py-1 text-xs sm:flex">
              <span className="font-semibold text-white">{displayName}</span>
              <span className="font-mono text-[11px] text-sidebar-muted">
                · {vendor.vendorCode}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          <NotificationBell />
          <ThemeToggle />
          <VendorLogoutButton />
        </div>
      </header>

      <main className="w-full flex-1 space-y-5 px-4 py-6 lg:px-8">
        {/* Header Ringkas & Tab Navigasi Portal Penyedia */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="page-eyebrow">Portal Penyedia · E-Procurement Calpadia</p>
            <h1 className="mt-1 text-2xl font-semibold text-ink">{displayName}</h1>
            <p className="mt-0.5 text-sm text-ink-secondary">
              {vendor ? (
                <>
                  Kode Vendor:{" "}
                  <span className="font-mono font-semibold text-brand">{vendor.vendorCode}</span> ·
                  PIC: <span className="text-ink">{vendor.picName}</span> ({vendor.picTitle})
                </>
              ) : (
                "Kelola keikutsertaan pengadaan, penawaran sealed-bid, dan legalitas perusahaan Anda."
              )}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Navigasi Portal Penyedia"
            className="inline-flex rounded-[7px] border border-border bg-subtle p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "procurement"}
              onClick={() => setActiveTab("procurement")}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === "procurement"
                  ? "bg-panel text-brand shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              <ClipboardText size={15} weight={activeTab === "procurement" ? "fill" : "regular"} aria-hidden="true" />
              <span>Pengadaan &amp; Penawaran</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "profile"}
              onClick={() => setActiveTab("profile")}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === "profile"
                  ? "bg-panel text-brand shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              <Buildings size={15} weight={activeTab === "profile" ? "fill" : "regular"} aria-hidden="true" />
              <span>Profil &amp; Legalitas</span>
            </button>
          </div>
        </div>

        {!vendor ? (
          <section className="rounded-[6px] border border-border bg-panel p-6 text-sm text-ink-secondary">
            Data profil vendor belum terhubung dengan akun ini. Hubungi Tim E-Proc.
          </section>
        ) : activeTab === "procurement" ? (
          <div className="space-y-5">
            {/* Panduan Ringkas Tahapan Vendor sesuai Flow Pengadaan */}
            <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  step: "Bagian A",
                  title: "Prakualifikasi",
                  desc: "Lihat pengumuman terbuka / undangan, daftar & unggah dokumen persyaratan prakualifikasi.",
                },
                {
                  step: "Bagian D",
                  title: "Undangan, Minat, Q&A & Aanwijzing",
                  desc: "Unduh RFP/RFQ & RKS/KAK, konfirmasi minat, ajukan Q&A, cek Berita Acara & Addendum.",
                },
                {
                  step: "Bagian E",
                  title: "Upload Penawaran Sealed-Bid",
                  desc: "Unggah dokumen Administrasi, Teknis & Harga (terenkripsi hash SHA-256) + opsi hardcopy.",
                },
                {
                  step: "Bagian F",
                  title: "Klarifikasi & Hasil Shortlist",
                  desc: "Jawab permintaan klarifikasi administrasi (Step 56a) dan pantau penetapan Shortlist.",
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="rounded-[6px] border border-border bg-panel p-3.5"
                >
                  <div className="flex items-center gap-1.5">
                    <SealCheck size={14} weight="fill" className="text-brand" aria-hidden="true" />
                    <span className="font-mono text-[11px] font-semibold text-brand">
                      {card.step}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-ink">{card.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-secondary">
                    {card.desc}
                  </p>
                </div>
              ))}
            </section>

            <VendorPrequalPanel />
          </div>
        ) : (
          <section className="space-y-6 rounded-[6px] border border-border bg-panel p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
              <div>
                <h2 className="text-lg font-semibold text-ink">{displayName}</h2>
                <p className="font-mono text-xs text-brand">Kode Vendor: {vendor.vendorCode}</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-[4px] bg-success-bg px-2.5 py-1 text-xs font-semibold text-success">
                <CheckCircle size={14} weight="fill" aria-hidden="true" />
                {vendor.status}
              </span>
            </div>

            {vendor.categories.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-ink-muted">Kategori Bidang Usaha</h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {vendor.categories.map((cat) => (
                    <span
                      key={cat}
                      className="rounded-[4px] border border-brand/30 bg-brand-subtle px-2.5 py-1 text-xs font-medium text-brand"
                    >
                      {cat}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold text-ink-muted">Email Terdaftar</dt>
                <dd className="mt-0.5 font-mono text-xs text-ink">{vendor.email}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-muted">PIC Penyedia</dt>
                <dd className="mt-0.5 text-ink">
                  {vendor.picName} ({vendor.picTitle}) · {vendor.picPhone}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-muted">Telepon &amp; Website</dt>
                <dd className="mt-0.5 text-ink">
                  {vendor.phone}
                  {vendor.website ? ` · ${vendor.website}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-muted">NIB &amp; NPWP</dt>
                <dd className="mt-0.5 font-mono text-xs text-ink">NIB: {vendor.nib}</dd>
                <dd className="font-mono text-xs text-ink">NPWP: {vendor.npwp}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-muted">Akta Pendirian</dt>
                <dd className="mt-0.5 font-mono text-xs text-ink">{vendor.deedNumber}</dd>
                <dd className="text-xs text-ink-secondary">
                  Tanggal: {vendor.deedDate}
                  {vendor.notaryName ? ` · Notaris: ${vendor.notaryName}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-muted">Alamat Perusahaan</dt>
                <dd className="mt-0.5 text-ink">
                  {vendor.address}, {vendor.city}, {vendor.province}
                  {vendor.postalCode ? ` ${vendor.postalCode}` : ""}
                </dd>
              </div>
            </dl>

            <div className="border-t border-border pt-4">
              <h3 className="text-xs font-semibold text-ink-muted">Dokumen Legalitas Terverifikasi</h3>
              {vendor.documents.length === 0 ? (
                <p className="mt-2 flex items-center gap-2 text-xs text-ink-secondary">
                  <FileText size={15} aria-hidden="true" />
                  <span>
                    Akun penyedia aktif terverifikasi (siap mengikuti seluruh tahapan pengadaan).
                  </span>
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-border text-xs">
                  {vendor.documents.map((doc) => (
                    <li key={doc.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <span className="font-mono font-semibold text-brand">{doc.docType}</span>
                        <span className="ml-2 text-ink">{doc.originalName}</span>
                      </div>
                      <a
                        href={`/api/files/${doc.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-brand hover:underline"
                      >
                        Unduh / Lihat
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
