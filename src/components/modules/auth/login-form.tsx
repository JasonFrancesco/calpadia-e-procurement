"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowsClockwise,
  Eye,
  EyeSlash,
  SignIn,
  WarningCircle,
} from "@phosphor-icons/react";
import { triggerLoginTransition } from "@/components/shell/login-transition-overlay";
import { saveTabSessionToken } from "@/lib/tab-session";

interface CaptchaData {
  token: string;
  svg: string;
}

const QUICK_ROLE_ACCOUNTS = [
  { id: "superadmin", label: "Super Admin", username: "superadmin", password: "CalpadiaAdmin#2026" },
  { id: "eproc", label: "Tim E-Proc", username: "eproc.officer", password: "CalpadiaEproc#2026" },
  { id: "po", label: "Procurement Officer", username: "procurement.officer", password: "CalpadiaPo#2026" },
  { id: "finance", label: "Tim Finance", username: "finance.staff", password: "CalpadiaFin#2026" },
  { id: "finhead", label: "Finance Head", username: "finance.head", password: "CalpadiaHead#2026" },
  { id: "requestor-it", label: "Requestor IT", username: "requestor.it", password: "CalpadiaIt#2026" },
  { id: "approver-mgr", label: "Approver Mgr", username: "approver.mgr", password: "CalpadiaAppr#2026" },
  { id: "approver-dir", label: "Approver Dir", username: "approver.dir", password: "CalpadiaDir#2026" },
  { id: "qs", label: "Penyusun HPS", username: "qs.hps", password: "CalpadiaQs#2026" },
] as const;

const QUICK_VENDOR_ACCOUNTS = [
  {
    id: "vendor-1",
    label: "Vendor 1 · PT Nusantara Solusi TI",
    username: "vendor.nusantara",
    password: "CalpadiaVnd1#2026",
  },
  {
    id: "vendor-2",
    label: "Vendor 2 · PT Prima Infrastruktur",
    username: "vendor.prima",
    password: "CalpadiaVnd2#2026",
  },
] as const;

export function LoginForm() {
  const router = useRouter();
  const captchaInputRef = useRef<HTMLInputElement>(null);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [captchaInput, setCaptchaInput] = useState("");
  const [captcha, setCaptcha] = useState<CaptchaData | null>(null);
  const [captchaLoading, setCaptchaLoading] = useState(true);
  const [captchaError, setCaptchaError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    setCaptchaError(null);
    try {
      const res = await fetch("/api/captcha", { cache: "no-store" });
      if (!res.ok) throw new Error("Gagal memuat captcha.");
      const data = (await res.json()) as CaptchaData;
      setCaptcha(data);
      setCaptchaInput("");
    } catch {
      setCaptchaError("Kode captcha gagal dimuat. Klik Muat Ulang.");
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCaptcha();
  }, [loadCaptcha]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const localErrors: Record<string, string[]> = {};
    if (!username.trim()) localErrors.username = ["Username wajib diisi."];
    if (!password) localErrors.password = ["Password wajib diisi."];

    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          password,
          captchaInput: captchaInput.trim(),
          captchaToken: captcha?.token ?? "",
        }),
      });

      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        code?: string;
        fieldErrors?: Record<string, string[]>;
        redirectTo?: string;
        requiresPasswordSetup?: boolean;
        tabToken?: string;
        user?: {
          fullName: string;
          roles: string[];
          orgUnitName?: string | null;
        };
      };

      if (!data.ok) {
        setFormError(data.error ?? "Login gagal. Silakan periksa kembali data Anda.");
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        await loadCaptcha();
        return;
      }

      if (data.tabToken) {
        saveTabSessionToken(data.tabToken);
      }

      if (!data.requiresPasswordSetup) {
        triggerLoginTransition({
          fullName: data.user?.fullName ?? username.trim(),
          roles: data.user?.roles ?? [],
          orgUnitName: data.user?.orgUnitName ?? null,
        });
      }

      router.push(data.redirectTo ?? "/dashboard");
      router.refresh();
    } catch {
      setFormError("Tidak dapat terhubung ke server aplikasi. Coba beberapa saat lagi.");
      await loadCaptcha();
    } finally {
      setSubmitting(false);
    }
  };

  const applyRolePreset = (preset: { id: string; username: string; password: string }) => {
    setSelectedPreset(preset.id);
    setUsername(preset.username);
    setPassword(preset.password);
    setFormError(null);
    setFieldErrors({});
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {/* Tab Pilih Cepat Role (Auto-fill Username & Password) */}
      <div>
        <p className="mb-2 text-xs font-semibold text-ink-secondary">
          Pilih Cepat Role Akun
        </p>
        <div
          role="group"
          aria-label="Pilih cepat role akun untuk mengisi otomatis"
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
        >
          {QUICK_ROLE_ACCOUNTS.map((preset) => {
            const active = selectedPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyRolePreset(preset)}
                className={
                  active
                    ? "rounded-[7px] border border-brand bg-brand-subtle px-2 py-1.5 text-center text-[11px] font-semibold text-brand transition-colors duration-150"
                    : "rounded-[7px] border border-border bg-subtle px-2 py-1.5 text-center text-[11px] font-medium text-ink-secondary transition-colors duration-150 hover:border-border-strong hover:text-ink"
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <p className="mt-2.5 mb-1.5 text-[11px] font-semibold text-ink-secondary">
          Akses Langsung Akun Vendor (Portal Penyedia)
        </p>
        <div
          role="group"
          aria-label="Pilih cepat akun vendor demo"
          className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
        >
          {QUICK_VENDOR_ACCOUNTS.map((preset) => {
            const active = selectedPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyRolePreset(preset)}
                className={
                  active
                    ? "rounded-[7px] border border-success bg-success-bg px-2.5 py-1.5 text-center text-[11px] font-semibold text-success transition-colors duration-150"
                    : "rounded-[7px] border border-border bg-subtle px-2.5 py-1.5 text-center text-[11px] font-medium text-ink-secondary transition-colors duration-150 hover:border-success/60 hover:text-ink"
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[6px] border border-danger/40 bg-danger-bg px-3.5 py-3 text-sm text-danger"
        >
          <WarningCircle size={18} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      <div>
        <label htmlFor="login-username" className="field-label">
          Username <span className="text-danger">*</span>
        </label>
        <input
          id="login-username"
          name="username"
          type="text"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Masukkan username akun Anda"
          aria-invalid={Boolean(fieldErrors.username)}
          className="field-control placeholder:text-ink-muted"
        />
        {fieldErrors.username?.[0] && (
          <p className="mt-1 text-xs text-danger">{fieldErrors.username[0]}</p>
        )}
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor="login-password" className="text-xs font-semibold text-ink">
            Password <span className="text-danger">*</span>
          </label>
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-brand hover:underline"
          >
            Lupa Password?
          </Link>
        </div>
        <div className="relative">
          <input
            id="login-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Masukkan password Anda"
            aria-invalid={Boolean(fieldErrors.password)}
            className="field-control pr-11 placeholder:text-ink-muted"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
            aria-pressed={showPassword}
            className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-[5px] text-ink-secondary hover:bg-subtle hover:text-ink"
          >
            {showPassword ? (
              <EyeSlash size={18} weight="regular" aria-hidden="true" />
            ) : (
              <Eye size={18} weight="regular" aria-hidden="true" />
            )}
          </button>
        </div>
        {fieldErrors.password?.[0] && (
          <p className="mt-1 text-xs text-danger">{fieldErrors.password[0]}</p>
        )}
      </div>

      {/* Verifikasi Captcha tersusun rapi dalam satu kotak terpadu */}
      <div className="rounded-[6px] border border-border bg-subtle p-3.5">
        <label htmlFor="login-captcha" className="field-label">
          Verifikasi Captcha{" "}
          <span className="font-normal text-ink-muted">
            (Wajib untuk Vendor publik · bypass untuk role &amp; vendor demo)
          </span>
        </label>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-center">
          <div className="flex items-center gap-2 sm:col-span-7">
            <div className="flex h-11 flex-1 items-center justify-center overflow-hidden rounded-[6px] border border-border bg-panel">
              {captchaLoading ? (
                <span className="text-xs text-ink-muted">Memuat...</span>
              ) : captchaError ? (
                <span className="px-2 text-xs text-danger">{captchaError}</span>
              ) : captcha ? (
                <div
                  className="h-11 w-full px-1"
                  dangerouslySetInnerHTML={{ __html: captcha.svg }}
                />
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => void loadCaptcha()}
              disabled={captchaLoading}
              aria-label="Muat ulang kode captcha"
              title="Muat ulang captcha"
              className="btn-secondary h-11 w-11 shrink-0 p-0 disabled:opacity-60"
            >
              <ArrowsClockwise size={17} weight="regular" aria-hidden="true" />
            </button>
          </div>
          <div className="sm:col-span-5">
            <input
              ref={captchaInputRef}
              id="login-captcha"
              name="captchaInput"
              type="text"
              autoComplete="off"
              value={captchaInput}
              onChange={(e) => setCaptchaInput(e.target.value.toUpperCase())}
              placeholder="6 karakter"
              aria-invalid={Boolean(fieldErrors.captchaInput)}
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
        className="btn-primary h-11 w-full px-4 text-sm disabled:opacity-60"
      >
        <SignIn size={17} weight="bold" aria-hidden="true" />
        <span>{submitting ? "Memeriksa kredensial..." : "Masuk ke Portal"}</span>
      </button>

      <div className="border-t border-border pt-4">
        <p className="mb-2.5 text-center text-xs text-ink-secondary">
          Belum memiliki akun penyedia (vendor) di sistem E-Procurement?
        </p>
        <Link
          href="/vendor-register"
          className="btn-secondary h-10 w-full px-4 text-sm"
        >
          Registrasi Calon Vendor
        </Link>
      </div>
    </form>
  );
}
