"use client";

export const TAB_SESSION_STORAGE_KEY = "calpadia_tab_session";

export function getTabSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(TAB_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveTabSessionToken(token: string | null | undefined): void {
  if (typeof window === "undefined") return;
  try {
    if (token && token.trim().length > 0) {
      window.sessionStorage.setItem(TAB_SESSION_STORAGE_KEY, token.trim());
    }
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

export function clearTabSessionToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TAB_SESSION_STORAGE_KEY);
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

export async function syncTabSessionToCookie(token?: string | null): Promise<void> {
  const effective = token ?? getTabSessionToken();
  if (!effective) return;
  try {
    await fetch("/api/auth/tab-session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-tab-session": effective,
      },
      body: JSON.stringify({ tabToken: effective }),
      cache: "no-store",
      keepalive: true,
    });
  } catch {
    // Abaikan gangguan jaringan sementara saat sinkronisasi tab
  }
}
