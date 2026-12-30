"use client";

import { useState } from "react";
import { clearTabSessionToken } from "@/lib/tab-session";

export function VendorLogoutButton() {
  const [loading, setLoading] = useState(false);

  const handleLogout = async () => {
    setLoading(true);
    try {
      clearTabSessionToken();
      await fetch("/api/auth/logout", { method: "POST" });
      window.location.assign("/login");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleLogout()}
      disabled={loading}
      className="inline-flex h-9 items-center rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-60"
    >
      {loading ? "Keluar..." : "Keluar"}
    </button>
  );
}
