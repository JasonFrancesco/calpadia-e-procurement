"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowsClockwise, CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { ThemeToggle } from "@/components/shell/theme-toggle";

interface CaptchaData {
  token: string;
  svg: string;
}

export default function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState("");
  const [captchaInput, setCaptchaInput] = useState("");
  const [captcha, setCaptcha] = useState<CaptchaData | null>(null);
  const [captchaLoading, setCaptchaLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [devNote, setDevNote] = useState<string | null>(null);

  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    try {
      const res = await fetch("/api/captcha", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as CaptchaData;
        setCaptcha(data);
        setCaptchaInput("");
      }
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCaptcha();
  }, [loadCaptcha]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSuccessMsg(null);

    const local: Record<string, string[]> = {};
    if (!identifier.trim()) local.identifier = ["Username atau email wajib diisi."];
    if (!captchaInput.trim()) local.captchaInput = ["Kode captcha wajib diisi."];
    if (Object.keys(local).length > 0) {
      setFieldErrors(local);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          captchaInput: captchaInput.trim(),
          captchaToken: captcha?.token ?? "",
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        fieldErrors?: Record<string, string[]>;
        message?: string;
        devPreviewNote?: string;
      };

      if (!data.ok) {
        setError(data.error ?? "Permintaan gagal diproses.");
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        await loadCaptcha();
        return;
      }

      setSuccessMsg(data.message ?? "Tautan atur ulang password telah dikirimkan.");
      setDevNote(data.devPreviewNote ?? null);
      await loadCaptcha();
    } catch {
      setError("Terjadi gangguan jaringan. Coba beberapa saat lagi.");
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
        <ThemeToggle />
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 items-center px-4 py-10">
        <section className="surface-card w-full border-t-[3px] border-t-brand p-6 sm:p-7">
          <div className="border-b border-border pb-4">
            <h1 className="text-xl font-semibold text-ink">Lupa Password</h1>
            <p className="mt-1 text-xs text-ink-secondary">
              Masukkan username atau email terdaftar untuk menerima tautan atur password sekali pakai.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-3 text-sm text-danger">
                <WarningCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div role="status" className="flex items-start gap-2 rounded-[6px] border border-success/40 bg-success-bg px-3.5 py-3 text-sm text-success">
                <CheckCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
                <div>
                  <p>{successMsg}</p>
                  {devNote && <p className="mt-1 text-xs text-ink-secondary">{devNote}</p>}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="fp-identifier" className="mb-1.5 block text-xs font-semibold text-ink">
                Username atau Email Terdaftar
              </label>
              <input
                id="fp-identifier"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="nama.pengguna atau nama@perusahaan.co.id"
                className="h-10 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand"
              />
              {fieldErrors.identifier?.[0] && (
                <p className="mt-1 text-xs text-danger">{fieldErrors.identifier[0]}</p>
              )}
            </div>

            <div className="rounded-[6px] border border-border bg-subtle p-3.5">
              <label htmlFor="fp-captcha" className="field-label">
                Verifikasi Captcha <span className="text-danger">*</span>
              </label>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-center">
                <div className="flex items-center gap-2 sm:col-span-7">
                  <div className="flex h-11 flex-1 items-center justify-center overflow-hidden rounded-[6px] border border-border bg-panel">
                    {captchaLoading ? (
                      <span className="text-xs text-ink-muted">Memuat...</span>
                    ) : captcha ? (
                      <div className="h-11 w-full px-1" dangerouslySetInnerHTML={{ __html: captcha.svg }} />
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadCaptcha()}
                    aria-label="Muat ulang kode captcha"
                    title="Muat ulang captcha"
                    className="btn-secondary h-11 w-11 shrink-0 p-0"
                  >
                    <ArrowsClockwise size={17} aria-hidden="true" />
                  </button>
                </div>
                <div className="sm:col-span-5">
                  <input
                    id="fp-captcha"
                    type="text"
                    value={captchaInput}
                    onChange={(e) => setCaptchaInput(e.target.value.toUpperCase())}
                    placeholder="6 karakter"
                    className="h-11 w-full rounded-[6px] border border-border-strong bg-panel px-3 text-center font-mono text-sm font-semibold tracking-widest text-ink placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-ink-muted"
                  />
                </div>
              </div>
              {fieldErrors.captchaInput?.[0] && (
                <p className="mt-1.5 text-xs text-danger">{fieldErrors.captchaInput[0]}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || captchaLoading}
              className="h-11 w-full rounded-[6px] bg-brand px-4 text-sm font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-60"
            >
              {submitting ? "Mengirim tautan..." : "Kirim Link Atur Password"}
            </button>

            <div className="pt-2 text-center">
              <Link href="/login" className="text-xs font-medium text-brand hover:underline">
                Kembali ke Halaman Login
              </Link>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
