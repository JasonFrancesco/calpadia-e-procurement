"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  getTabSessionToken,
  saveTabSessionToken,
  syncTabSessionToCookie,
} from "@/lib/tab-session";

const AUTH_PUBLIC_PREFIXES = [
  "/login",
  "/register-vendor",
  "/forgot-password",
  "/reset-password",
];

function isPublicAuthPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return AUTH_PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function TabSessionBootstrap() {
  const pathname = usePathname();

  useEffect(() => {
    if (isPublicAuthPath(pathname)) return;

    const existing = getTabSessionToken();
    if (existing) {
      void syncTabSessionToCookie(existing);
      return;
    }

    // Tab baru yang langsung membuka halaman internal (mis. Ctrl+Click) akan mengunci token sesinya sendiri
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/auth/tab-session", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { ok?: boolean; tabToken?: string };
        if (json.ok && json.tabToken && !cancelled) {
          saveTabSessionToken(json.tabToken);
        }
      } catch {
        // Abaikan gangguan jaringan sementara
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pathname]);

  useEffect(() => {
    if (isPublicAuthPath(pathname)) return;

    const handleActivate = () => {
      if (document.hidden) return;
      const token = getTabSessionToken();
      if (token) {
        void syncTabSessionToCookie(token, true);
      }
    };

    window.addEventListener("focus", handleActivate);
    document.addEventListener("visibilitychange", handleActivate);
    return () => {
      window.removeEventListener("focus", handleActivate);
      document.removeEventListener("visibilitychange", handleActivate);
    };
  }, [pathname]);

  return null;
}
