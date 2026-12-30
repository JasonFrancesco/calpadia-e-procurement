"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { CheckCircle, CircleNotch, ShieldCheck } from "@phosphor-icons/react";

export interface LoginTransitionPayload {
  fullName: string;
  roles: string[];
  orgUnitName?: string | null;
}

const EVENT_NAME = "calpadia:login-transition";

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  FINANCE_TEAM: "Tim Finance",
  FINANCE_HEAD: "Finance Head",
  EPROC_TEAM: "Tim E-Procurement",
  PROCUREMENT_OFFICER: "Procurement Officer",
  REQUESTOR: "Requestor",
  APPROVER_MANAGER: "Approver Manager",
  APPROVER_DIRECTOR: "Approver Director",
  APPROVER_UNIT: "Approver Unit",
  HPS_CREATOR: "Penyusun HPS",
  VENDOR: "Portal Vendor",
};

const BOOT_STEPS = [
  "Verifikasi sesi & keamanan akun",
  "Memuat hak akses & modul kerja",
  "Menyiapkan ruang kerja Calpadia",
] as const;

export function triggerLoginTransition(payload: LoginTransitionPayload): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<LoginTransitionPayload>(EVENT_NAME, { detail: payload }));
}

type Phase = "idle" | "entering" | "exiting";

export function LoginTransitionOverlay() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<Phase>("idle");
  const [payload, setPayload] = useState<LoginTransitionPayload | null>(null);
  const [stepIndex, setStepIndex] = useState(0);

  const minElapsedRef = useRef(false);
  const routeChangedRef = useRef(false);
  const startPathRef = useRef<string | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  const beginExit = () => {
    setPhase((prev) => {
      if (prev !== "entering") return prev;
      const doneTimer = window.setTimeout(() => {
        setPhase("idle");
        setPayload(null);
        setStepIndex(0);
      }, 560);
      timersRef.current.push(doneTimer);
      return "exiting";
    });
  };

  useEffect(() => {
    const onTrigger = (event: Event) => {
      const custom = event as CustomEvent<LoginTransitionPayload>;
      clearTimers();

      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      setPayload(custom.detail);
      setStepIndex(0);
      setPhase("entering");
      minElapsedRef.current = false;
      routeChangedRef.current = false;
      startPathRef.current = window.location.pathname;

      if (reducedMotion) {
        setStepIndex(BOOT_STEPS.length);
        minElapsedRef.current = true;
        const quickTimer = window.setTimeout(() => beginExit(), 350);
        timersRef.current.push(quickTimer);
        return;
      }

      timersRef.current.push(
        window.setTimeout(() => setStepIndex(1), 320),
        window.setTimeout(() => setStepIndex(2), 680),
        window.setTimeout(() => setStepIndex(3), 1020),
        window.setTimeout(() => {
          minElapsedRef.current = true;
          if (routeChangedRef.current) {
            beginExit();
          }
        }, 1220),
        // Safety guard: never stay stuck even if navigation is slow or same route
        window.setTimeout(() => {
          beginExit();
        }, 2600),
      );
    };

    window.addEventListener(EVENT_NAME, onTrigger);
    return () => {
      window.removeEventListener(EVENT_NAME, onTrigger);
      clearTimers();
    };
  }, []);

  useEffect(() => {
    if (phase !== "entering") return;
    if (startPathRef.current && pathname !== startPathRef.current) {
      routeChangedRef.current = true;
      if (minElapsedRef.current) {
        beginExit();
      }
    }
  }, [pathname, phase]);

  if (phase === "idle" || !payload) return null;

  const displayRoles =
    payload.roles.length > 0
      ? payload.roles.map((r) => ROLE_LABELS[r] ?? r).slice(0, 2)
      : ["Pengguna Terverifikasi"];

  const progressPct =
    stepIndex === 0 ? 18 : stepIndex === 1 ? 52 : stepIndex === 2 ? 84 : 100;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Selamat datang ${payload.fullName}, membuka ruang kerja Calpadia`}
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-[#0B1222] text-white ${
        phase === "exiting" ? "calpadia-curtain-exit" : "calpadia-curtain-enter"
      }`}
    >
      {/* Ambient Brand Aurora Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/2 h-[420px] w-[680px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(13,102,171,0.42)_0%,rgba(82,174,240,0.12)_45%,transparent_72%)] blur-2xl calpadia-aurora-float"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-36 right-1/4 h-[340px] w-[520px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(251,156,14,0.22)_0%,rgba(13,102,171,0.1)_48%,transparent_72%)] blur-2xl"
      />

      {/* Subtle Executive Grid Texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #FFFFFF 1px, transparent 1px), linear-gradient(to bottom, #FFFFFF 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      {/* Centerpiece Welcome Card */}
      <div
        className={`relative z-10 mx-4 w-full max-w-md rounded-2xl border border-white/12 bg-[#131B2E]/80 p-7 shadow-[0_28px_80px_-16px_rgba(0,0,0,0.65)] backdrop-blur-xl transition-all duration-500 ${
          phase === "exiting" ? "-translate-y-4 scale-[0.97] opacity-0" : "translate-y-0 scale-100 opacity-100"
        }`}
      >
        {/* Logo Emblem with Shimmer Sweep & Halo Pulse */}
        <div className="flex flex-col items-center text-center">
          <div className="relative mb-5 flex items-center justify-center">
            <span
              aria-hidden="true"
              className="calpadia-ring-pulse absolute inset-0 rounded-2xl border border-[#52AEF0]/45"
            />
            <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-white/[0.06] px-5 py-3.5 shadow-inner">
              <img
                src="/brand/calpadia-logo-dark.png"
                alt="Logo Calpadia"
                width={148}
                height={42}
                className="relative z-10 h-8 w-auto object-contain"
              />
              <span
                aria-hidden="true"
                className="calpadia-shimmer-sweep pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 skew-x-[-20deg] bg-gradient-to-r from-transparent via-white/25 to-transparent"
              />
            </div>
          </div>

          {/* Verified Pill */}
          <div className="calpadia-fade-up inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-[11px] font-semibold tracking-wide text-emerald-300">
            <ShieldCheck size={14} weight="fill" aria-hidden="true" />
            <span>AKSES TERVERIFIKASI</span>
          </div>

          {/* Greeting */}
          <h1
            className="calpadia-fade-up mt-3.5 text-xl font-semibold tracking-tight text-white"
            style={{ animationDelay: "70ms" }}
          >
            Selamat datang, {payload.fullName}
          </h1>

          {/* Role & Unit Pills */}
          <div
            className="calpadia-fade-up mt-2 flex flex-wrap items-center justify-center gap-1.5"
            style={{ animationDelay: "130ms" }}
          >
            {displayRoles.map((roleLabel) => (
              <span
                key={roleLabel}
                className="rounded-md border border-[#52AEF0]/30 bg-[#0D66AB]/25 px-2.5 py-0.5 text-[11px] font-medium text-[#9CD3FA]"
              >
                {roleLabel}
              </span>
            ))}
            {payload.orgUnitName && (
              <span className="rounded-md border border-white/12 bg-white/6 px-2.5 py-0.5 text-[11px] text-[#C5D0E6]">
                {payload.orgUnitName}
              </span>
            )}
          </div>
        </div>

        {/* 3-Step Workspace Boot Checklist */}
        <ul className="mt-6 space-y-2.5 border-t border-white/10 pt-5 text-xs">
          {BOOT_STEPS.map((label, idx) => {
            const done = stepIndex > idx;
            const active = stepIndex === idx;
            return (
              <li
                key={label}
                className={`flex items-center gap-2.5 transition-opacity duration-200 ${
                  done || active ? "opacity-100" : "opacity-40"
                }`}
              >
                {done ? (
                  <CheckCircle
                    size={16}
                    weight="fill"
                    className="shrink-0 text-emerald-400"
                    aria-hidden="true"
                  />
                ) : active ? (
                  <CircleNotch
                    size={16}
                    weight="bold"
                    className="shrink-0 animate-spin text-[#52AEF0]"
                    aria-hidden="true"
                  />
                ) : (
                  <span className="inline-block h-4 w-4 shrink-0 rounded-full border border-white/25" />
                )}
                <span className={done ? "text-white" : active ? "text-[#D9E6FA]" : "text-[#8DA0C4]"}>
                  {label}
                </span>
              </li>
            );
          })}
        </ul>

        {/* Sleek Gradient Progress Track */}
        <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#0D66AB] via-[#52AEF0] to-[#FB9C0E] transition-all duration-300 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Bottom Brand Footer */}
      <p className="pointer-events-none absolute bottom-6 text-[11px] tracking-widest uppercase text-[#7F91B2]/80">
        Calpadia E-Procurement Workspace
      </p>
    </div>
  );
}
