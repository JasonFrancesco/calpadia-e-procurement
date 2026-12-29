import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Prohibit } from "@phosphor-icons/react/dist/ssr";
import { getCurrentSession } from "@/lib/session";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "403 Forbidden — Modul Pengadaan | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function ProcurementForbiddenPage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }
  if (session.accountType === "VENDOR") {
    redirect("/vendor/profile");
  }

  return (
    <div className="mx-auto flex min-h-[65vh] max-w-xl items-center justify-center px-4 py-12">
      <section className="surface-card w-full p-8 text-center">
        <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full border border-danger/30 bg-danger-bg text-danger">
          <Prohibit size={28} weight="duotone" aria-hidden="true" />
        </div>
        <p className="mt-4 font-mono text-xs font-bold tracking-widest uppercase text-danger">
          403 Forbidden
        </p>
        <h1 className="mt-1 text-xl font-bold tracking-tight text-ink">
          Modul Pengadaan (Seleksi Vendor) Belum Tersedia
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
          PR dengan metode <strong className="text-ink">Pengadaan Terbuka</strong> harus melalui tahap{" "}
          <strong className="text-ink">Seleksi Vendor</strong> di Modul Pengadaan terlebih dahulu sebelum masuk ke penyusunan HPS. Saat ini akses ke Modul Pengadaan masih dibatasi karena modul belum tersedia.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link href="/pr" className="btn-primary h-10 px-4 text-xs">
            <ArrowLeft size={15} weight="bold" aria-hidden="true" />
            <span>Kembali ke Purchase Requisition</span>
          </Link>
          <Link href="/dashboard" className="btn-secondary h-10 px-4 text-xs">
            <span>Ke Dashboard</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
