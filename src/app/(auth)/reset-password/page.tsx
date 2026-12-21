"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { CheckCircle, Eye, EyeSlash, WarningCircle } from "@phosphor-icons/react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { ThemeToggle } from "@/components/shell/theme-toggle";

interface TokenInfo {
  purpose: "FORGOT_PASSWORD" | "VENDOR_ACTIVATION";
  username: string;
  email: string;
  fullName: string;
}

function ResetPasswordFormInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token") ?? "";

  const [checking, setChecking] = useState(true);
  const [tokenInfo, setTokenInfo] = useState<TokenInfo | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function verify() {
      if (!token) {
        setTokenError("Link atur password tidak valid atau tidak memiliki token.");
        setChecking(false);
        return;
      }
      try {
        const res = await fetch(
          `/api/auth/reset-password?token=${encodeURIComponent(token)}`,
          { cache: "no-store" },
        );
        const data = (await res.json()) as {
          ok: boolean;
          error?: string;
        } & Partial<TokenInfo>;
        if (!active) return;
        if (!data.ok) {
          setTokenError(data.error ?? "Link sudah tidak berlaku.");
        } else {
          setTokenInfo({
            purpose: data.purpose ?? "FORGOT_PASSWORD",
            username: data.username ?? "",
            email: data.email ?? "",
            fullName: data.fullName ?? "",
          });
        }
      } catch {
        if (active) setTokenError("Gagal memeriksa validitas link. Coba muat ulang halaman.");
      } finally {
        if (active) setChecking(false);
      }
    }
    void verify();
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword, confirmPassword }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        fieldErrors?: Record<string, string[]>;
        message?: string;
      };
      if (!data.ok) {
        setError(data.error ?? "Password belum sesuai ketentuan.");
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        return;
      }
      setDoneMessage(data.message ?? "Password berhasil disimpan.");
      setTimeout(() => router.push("/login"), 1800);
    } catch {
      setError("Gagal menghubungi server. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return <p className="text-sm text-ink-secondary">Memeriksa validitas tautan atur password...</p>;
  }

  if (tokenError) {
    return (
      <div className="space-y-4">
        <div role="alert" className="flex items-start gap-2.5 rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-3 text-sm text-danger">
          <WarningCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{tokenError}</span>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/forgot-password"
            className="inline-flex h-10 items-center rounded-[6px] bg-brand px-4 text-sm font-semibold text-brand-fg hover:bg-brand-hover"
          >
            Minta Link Baru
          </Link>
          <Link
            href="/login"
            className="inline-flex h-10 items-center rounded-[6px] border border-border-strong bg-panel px-4 text-sm font-medium text-ink hover:bg-subtle"
          >
            Kembali ke Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {tokenInfo && (
        <div className="rounded-[4px] border border-border bg-subtle px-3.5 py-2.5 text-xs">
          <p className="font-semibold text-ink">
            {tokenInfo.purpose === "VENDOR_ACTIVATION"
              ? "Aktivasi Akun Vendor Baru"
              : "Pengaturan Ulang Password"}
          </p>
          <p className="mt-0.5 font-mono text-ink-secondary">
            {tokenInfo.username} ({tokenInfo.email})
          </p>
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-3 text-sm text-danger">
          <WarningCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {doneMessage && (
        <div role="status" className="flex items-start gap-2 rounded-[6px] border border-success/40 bg-success-bg px-3.5 py-3 text-sm text-success">
          <CheckCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{doneMessage} Mengarahkan ke halaman Login...</span>
        </div>
      )}

      <div>
        <label htmlFor="rp-new" className="mb-1.5 block text-xs font-semibold text-ink">
          Password Baru
        </label>
        <div className="relative">
          <input
            id="rp-new"
            type={showNew ? "text" : "password"}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimal 8 karakter (huruf besar, kecil, angka, simbol)"
            className="h-10 w-full rounded-[4px] border border-border-strong bg-panel pr-11 pl-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand"
          />
          <button
            type="button"
            onClick={() => setShowNew((p) => !p)}
            aria-label={showNew ? "Sembunyikan password baru" : "Tampilkan password baru"}
            className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-[4px] text-ink-secondary hover:bg-subtle"
          >
            {showNew ? <EyeSlash size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
        {fieldErrors.newPassword?.map((msg) => (
          <p key={msg} className="mt-1 text-xs text-danger">{msg}</p>
        ))}
      </div>

      <div>
        <label htmlFor="rp-confirm" className="mb-1.5 block text-xs font-semibold text-ink">
          Konfirmasi Password Baru
        </label>
        <div className="relative">
          <input
            id="rp-confirm"
            type={showConfirm ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Ketik ulang password baru Anda"
            className="h-10 w-full rounded-[4px] border border-border-strong bg-panel pr-11 pl-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand"
          />
          <button
            type="button"
            onClick={() => setShowConfirm((p) => !p)}
            aria-label={showConfirm ? "Sembunyikan konfirmasi password" : "Tampilkan konfirmasi password"}
            className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-[4px] text-ink-secondary hover:bg-subtle"
          >
            {showConfirm ? <EyeSlash size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
        {fieldErrors.confirmPassword?.[0] && (
          <p className="mt-1 text-xs text-danger">{fieldErrors.confirmPassword[0]}</p>
        )}
      </div>

      <button
        type="submit"
        disabled={submitting || Boolean(doneMessage)}
        className="h-11 w-full rounded-[6px] bg-brand px-4 text-sm font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-60"
      >
        {submitting ? "Menyimpan password..." : "Simpan Password"}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="flex h-16 items-center justify-between border-b border-sidebar-border bg-sidebar px-4 lg:px-8">
        <Link href="/login" aria-label="Kembali ke halaman Login">
          <BrandLogo onDarkSurface />
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-lg flex-1 items-center px-4 py-10">
        <section className="surface-card w-full border-t-[3px] border-t-brand p-6 sm:p-7">
          <div className="mb-5 border-b border-border pb-4">
            <h1 className="text-xl font-semibold text-ink">Atur Password Baru</h1>
            <p className="mt-1 text-xs text-ink-secondary">
              Link ini hanya berlaku satu kali dan akan langsung dinonaktifkan setelah password tersimpan.
            </p>
          </div>
          <Suspense fallback={<p className="text-sm text-ink-secondary">Memuat halaman...</p>}>
            <ResetPasswordFormInner />
          </Suspense>
        </section>
      </main>
    </div>
  );
}
