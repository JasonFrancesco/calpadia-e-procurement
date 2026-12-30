import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { BrandLogo } from "@/components/shell/brand-logo";
import { NotificationBell } from "@/components/shell/notification-bell";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { VendorLogoutButton } from "@/components/modules/vendor/vendor-logout-button";
import { VendorPrequalPanel } from "@/components/modules/vendor/vendor-prequal-panel";
import { getCurrentSession } from "@/lib/session";
import { readStore } from "@/lib/store";

export const metadata: Metadata = {
  title: "Profil Vendor | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function VendorProfilePage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }
  if (session.accountType !== "VENDOR") {
    redirect("/dashboard");
  }

  const data = await readStore();
  const vendor = data.vendors.find((v) => v.userId === session.id);

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="flex h-16 items-center justify-between border-b border-sidebar-border bg-sidebar px-4 lg:px-8">
        <BrandLogo onDarkSurface />
        <div className="flex items-center gap-2.5">
          <NotificationBell />
          <ThemeToggle />
          <VendorLogoutButton />
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-8">
        <div className="border-b border-border pb-4">
          <h1 className="text-2xl font-semibold text-ink">Profil &amp; Legalitas Vendor</h1>
          <p className="mt-1 text-sm text-ink-secondary">Informasi akun dan dokumen legalitas penyedia terdaftar.</p>
        </div>

        {!vendor ? (
          <section className="rounded-[6px] border border-border bg-panel p-6 text-sm text-ink-secondary">
            Data profil vendor belum terhubung dengan akun ini. Hubungi Tim E-Proc.
          </section>
        ) : (
          <section className="space-y-6 rounded-[6px] border border-border bg-panel p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
              <div>
                <h2 className="text-lg font-semibold text-ink">
                  {vendor.businessEntityType} {vendor.companyName}
                </h2>
                <p className="font-mono text-xs text-brand">Kode Vendor: {vendor.vendorCode}</p>
              </div>
              <span className="inline-flex rounded-[4px] bg-success-bg px-2.5 py-1 text-xs font-semibold text-success">
                {vendor.status}
              </span>
            </div>

            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold text-ink-muted">Email Terdaftar</dt>
                <dd className="mt-0.5 font-mono text-ink">{vendor.email}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-muted">PIC</dt>
                <dd className="mt-0.5 text-ink">
                  {vendor.picName} ({vendor.picTitle}) - {vendor.picPhone}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-muted">NIB &amp; NPWP</dt>
                <dd className="mt-0.5 font-mono text-xs text-ink">NIB: {vendor.nib}</dd>
                <dd className="font-mono text-xs text-ink">NPWP: {vendor.npwp}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-muted">Alamat</dt>
                <dd className="mt-0.5 text-ink">
                  {vendor.address}, {vendor.city}, {vendor.province}
                </dd>
              </div>
            </dl>

            <div className="border-t border-border pt-4">
              <h3 className="text-xs font-semibold text-ink-muted">Dokumen Legalitas Terverifikasi</h3>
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
            </div>
          </section>
        )}

        {vendor && <VendorPrequalPanel />}
      </main>
    </div>
  );
}
