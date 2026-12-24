import type { Metadata } from "next";
import {
  CheckCircle,
  CurrencyCircleDollar,
  ShieldCheck,
} from "@phosphor-icons/react/dist/ssr";
import { BrandLogo } from "@/components/shell/brand-logo";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { LoginForm } from "@/components/modules/auth/login-form";

export const metadata: Metadata = {
  title: "Login | E-Procurement Calpadia",
};

const HIGHLIGHTS = [
  {
    icon: CurrencyCircleDollar,
    title: "Kontrol Anggaran & Budget Hold Real-Time",
    desc: "Pantau sisa anggaran Cost Center dan kunci dana sejak pengajuan rencana belanja.",
  },
  {
    icon: CheckCircle,
    title: "Persetujuan Berjenjang Terpusat",
    desc: "Alur review PR, HPS, dan persetujuan anggaran dalam satu kotak masuk yang terstruktur.",
  },
  {
    icon: ShieldCheck,
    title: "Katalog Harga & Validasi Vendor Terverifikasi",
    desc: "Riwayat harga pasar permanen, penguncian HPS, dan verifikasi legalitas penyedia.",
  },
];

export default function LoginPage() {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-canvas text-ink lg:grid-cols-12">
      {/* Sisi Kiri (50%): Panel Minimalis Airy (pola Mercury / Ramp) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-border bg-subtle p-10 text-ink lg:col-span-6 lg:flex xl:p-14">
        <div
          aria-hidden="true"
          className="calpadia-aurora-float pointer-events-none absolute -top-24 -left-24 h-[380px] w-[480px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(37,99,235,0.14)_0%,transparent_70%)] blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -bottom-20 h-[340px] w-[420px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(5,150,105,0.10)_0%,transparent_70%)] blur-2xl"
        />
        <div className="relative z-10 flex items-center justify-between">
          <BrandLogo />
          <span className="rounded-full border border-border bg-panel px-3 py-1 text-xs font-semibold text-ink-secondary shadow-2xs">
            Portal Internal
          </span>
        </div>

        <div className="relative z-10 my-auto max-w-lg space-y-8 py-10">
          <div className="calpadia-page-enter space-y-4">
            <span className="page-eyebrow">Calpadia E-Procurement</span>
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-ink xl:text-4xl">
              Pengadaan internal lebih tertib, transparan, dan terkendali.
            </h1>
            <p className="text-sm leading-relaxed text-ink-secondary">
              Satu ruang kerja terpadu untuk pengelolaan anggaran, katalog harga, permintaan pengadaan, penyusunan HPS, dan validasi penyedia Calpadia.
            </p>
          </div>

          <ul className="calpadia-stagger space-y-3 pt-2">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.title}
                  className="surface-card group flex items-start gap-3.5 p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-brand/35"
                >
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] bg-brand-subtle text-brand">
                    <Icon size={18} weight="duotone" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">{item.desc}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-border pt-5 text-xs text-ink-muted">
          <span>Calpadia Sistem Integrasi</span>
          <span>E-Procurement</span>
        </div>
      </aside>

      {/* Sisi Kanan (50%): Form Login Fokus Bersih */}
      <section className="flex flex-col justify-between bg-canvas lg:col-span-6">
        <header className="flex h-16 items-center justify-between border-b border-border bg-panel/80 px-5 backdrop-blur-sm lg:border-b-0 lg:bg-transparent lg:px-10">
          <div className="lg:hidden">
            <BrandLogo />
          </div>
          <div className="hidden lg:block" />
          <ThemeToggle />
        </header>

        <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-6 py-8">
          <div className="surface-card p-7 sm:p-8">
            <div className="mb-7">
              <span className="page-eyebrow mb-3">Akses Terverifikasi</span>
              <h2 className="text-2xl font-bold tracking-tight text-ink">
                Masuk ke Akun
              </h2>
              <p className="mt-1.5 text-sm text-ink-secondary">
                Silakan masuk dengan akun internal perusahaan atau akun vendor Anda.
              </p>
            </div>

            <LoginForm />
          </div>
        </main>

        <footer className="px-6 py-4 text-center text-xs text-ink-muted lg:text-left lg:px-10">
          Calpadia Sistem Integrasi - Portal E-Procurement
        </footer>
      </section>
    </div>
  );
}
