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
      {/* Sisi Kiri (50%): Panel Brand Eksekutif Calpadia Navy (pola Ramp / Stripe) */}
      <aside className="calpadia-hero-surface relative hidden flex-col justify-between overflow-hidden p-10 text-white lg:col-span-6 lg:flex xl:p-14">
        <div
          aria-hidden="true"
          className="calpadia-aurora-float pointer-events-none absolute -top-28 left-1/2 h-[360px] w-[540px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(82,174,240,0.22)_0%,rgba(13,102,171,0.08)_48%,transparent_72%)] blur-2xl"
        />
        <div className="relative z-10 flex items-center justify-between">
          <BrandLogo onDarkSurface />
          <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-[#C5D0E6]">
            Portal Internal
          </span>
        </div>

        <div className="relative z-10 my-auto max-w-lg space-y-8 py-10">
          <div className="calpadia-page-enter space-y-4">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight text-white xl:text-4xl">
              Pengadaan internal lebih tertib, transparan, dan terkendali.
            </h1>
            <p className="text-sm leading-relaxed text-[#B6C3DC]">
              Satu ruang kerja terpadu untuk pengelolaan anggaran, katalog harga, permintaan pengadaan, penyusunan HPS, dan validasi penyedia Calpadia.
            </p>
          </div>

          <ul className="calpadia-stagger space-y-4 border-t border-white/10 pt-7">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="group flex items-start gap-3.5 transition-transform duration-150 hover:translate-x-1">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-white/15 bg-white/8 text-[#7EC4F8] transition-colors duration-150 group-hover:border-[#7EC4F8]/40 group-hover:bg-white/12">
                    <Icon size={17} weight="duotone" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#9DB0D1]">{item.desc}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-5 text-xs text-[#8DA0C4]">
          <span>Calpadia Sistem Integrasi</span>
          <span>E-Procurement</span>
        </div>
      </aside>

      {/* Sisi Kanan (50%): Form Login Fokus Bersih */}
      <section className="flex flex-col justify-between bg-panel lg:col-span-6">
        <header className="flex h-16 items-center justify-between border-b border-border px-5 lg:border-b-0 lg:px-10">
          <div className="lg:hidden">
            <BrandLogo />
          </div>
          <div className="hidden lg:block" />
          <ThemeToggle />
        </header>

        <main className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center px-6 py-8">
          <div className="mb-7">
            <h2 className="text-2xl font-semibold tracking-tight text-ink">
              Masuk ke Akun
            </h2>
            <p className="mt-1.5 text-sm text-ink-secondary">
              Silakan masuk dengan akun internal perusahaan atau akun vendor Anda.
            </p>
          </div>

          <LoginForm />
        </main>

        <footer className="px-6 py-4 text-center text-xs text-ink-muted lg:text-left lg:px-10">
          Calpadia Sistem Integrasi - Portal E-Procurement
        </footer>
      </section>
    </div>
  );
}
